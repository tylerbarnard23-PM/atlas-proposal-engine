import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { migrate, pgSql, pgliteSql, type Sql } from "@/server/hosted/db";
import type { ConnectorDeps } from "@/server/connector/connector";
import { load, portfolio, store, type M } from "./support/allocationFixture";

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

// Redesign Task 4: revision-aware sharing through "Use in Claude". Every consented share and update has a revision the
// server assigns; Claude's decision names the revision it analyzed, and is accepted only when the client brief and the
// investment scope were read through the share at that same revision. Updates carry the revision they were based on
// and an idempotency key, so a retry never overwrites newer information. Real consent, token, owner and MCP handlers
// on PGlite (always) and on a real Postgres when STRATOVELL_PG_TEST_URL names one (the concurrency cases). Fictional
// data only; no model is called.

const ORIGIN = "https://stratovell.test";
const CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback";
const RING = `k1:${Buffer.alloc(32, 3).toString("base64")}`;
const T0 = new Date("2026-12-12T12:00:00Z");
const PG_URL = process.env.STRATOVELL_PG_TEST_URL;
const env = { STRATOVELL_CONNECTOR: "1", STRATOVELL_PUBLIC_ORIGIN: ORIGIN, DATABASE_URL: "postgres://synthetic@db.invalid/stratovell", STRATOVELL_CREDENTIAL_KEYS: RING };

let db: PGlite | null = null;
let sql: Sql;
let clock = T0;
const deps = (on: Sql = sql): ConnectorDeps => ({ env, now: () => clock, openSql: async () => on });
const C = () => import("@/server/connector/connector");
const ownerKey = () => randomBytes(32).toString("base64url");
const newKey = () => `upd_${randomBytes(12).toString("hex")}`;

type Event = { kind: string; revision: number; at: string; verified?: boolean; detail?: string };
type Share = {
  id: string;
  revision: number;
  sharedAt: string | null;
  contentHash: string | null;
  hasDraft: boolean;
  retrieved: { revision: number; at: string } | null;
  decision: { revision: number; at: string; verified: boolean } | null;
  timeline: Event[];
};
type OwnerBody = {
  updated?: boolean;
  duplicate?: boolean;
  revision?: number;
  latestRevision?: number;
  sharedAt?: string;
  contentHash?: string;
  error?: string;
  code?: string;
  retryable?: boolean;
  stopped?: boolean;
  stoppedAt?: string | null;
  shares?: Share[];
  result?: unknown;
  decision?: Share["decision"];
};

/** What the browser uploads on Share (or on Share the update): masked with the share's salt. */
async function build(m: M, salt?: string) {
  const { copilotRequest } = await import("@/copilot/request");
  const { connectorShare } = await import("@/copilot/connectorInputs");
  const { newShareSalt, shareEngagement } = await import("@/copilot/connectorMask");
  const r = copilotRequest(store(m), "");
  const s = salt ?? newShareSalt();
  const { inputs } = connectorShare(r.snapshot, { salt: s });
  return { salt: s, inputs, body: { inputs, engagement: shareEngagement(r.context, s, false), from_sample: false, share_salt: s } };
}
async function register(on?: Sql) {
  const reg = await (await C()).handleRegister(new Request(`${ORIGIN}/api/oauth/register`, { method: "POST", body: JSON.stringify({ client_name: "Claude", redirect_uris: [CLAUDE_CB] }) }), deps(on));
  return ((await reg.json()) as { client_id: string }).client_id;
}
async function share(m: M, key = ownerKey()) {
  const c = await C();
  const clientId = await register();
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const b = await build(m);
  const res = await c.handleAuthorizeDecision(
    new Request(`${ORIGIN}/api/oauth/authorize`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ client_id: clientId, redirect_uri: CLAUDE_CB, code_challenge: challenge, code_challenge_method: "S256", decision: "approve", owner_key: key, ...b.body }) }),
    deps()
  );
  expect(res.status, await res.clone().text()).toBe(200);
  const consent = (await res.json()) as { redirect: string; grantId: string; revision?: number; contentHash?: string };
  const t = await c.handleToken(new Request(`${ORIGIN}/api/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(consent.redirect).searchParams.get("code")!, code_verifier: verifier, client_id: clientId, redirect_uri: CLAUDE_CB }).toString() }), deps());
  const tokens = (await t.json()) as { access_token: string; refresh_token: string };
  return { grantId: consent.grantId, key, salt: b.salt, clientId, consent, token: tokens.access_token, refresh: tokens.refresh_token };
}
let rpcId = 0;
async function mcp(token: string, method: string, params: Record<string, unknown> = {}, on?: Sql) {
  const res = await (await C()).handleMcp(new Request(`${ORIGIN}/api/mcp`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }) }), deps(on));
  return { status: res.status, body: res.status === 200 ? ((await res.json()) as { result?: Record<string, unknown> }) : null };
}
async function call(token: string, name: string, args: Record<string, unknown> = {}, on?: Sql) {
  const r = await mcp(token, "tools/call", { name, arguments: args }, on);
  if (r.status !== 200) return { status: r.status, text: "", first: "", blocks: [] as string[], isError: true };
  const result = r.body!.result as { content: { text: string }[]; isError: boolean };
  const blocks = result.content.map((x) => x.text);
  return { status: r.status, text: blocks.join("\n"), first: blocks[0], blocks, isError: result.isError };
}
/** Claude's two reads: the client brief and the investment scope. */
async function read(token: string, on?: Sql) {
  const overview = await call(token, "get_portfolio_overview", {}, on);
  const scope = await call(token, "get_scope_overview", {}, on);
  return { overview, scope, brief: (JSON.parse(overview.first) as { client: { client_brief: Record<string, unknown> } }).client.client_brief, scopeData: JSON.parse(scope.first) as Record<string, unknown> };
}
async function decision(r: Awaited<ReturnType<typeof read>>) {
  const { scriptedAllocationDecision } = await import("@/copilot/testProvider");
  return scriptedAllocationDecision(r.brief as never, r.scopeData as never);
}
async function propose(token: string, extra: Record<string, unknown> = {}, on?: Sql) {
  const r = await read(token, on);
  return { ...r, decision: await call(token, "propose_allocation", { ...(await decision(r)), ...extra }, on) };
}
async function owner(body: Record<string, unknown>, on?: Sql) {
  const res = await (await C()).handleOwner(new Request(`${ORIGIN}/api/connector`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }), deps(on));
  return { status: res.status, body: (await res.json()) as OwnerBody };
}
async function view(s: { key: string; grantId: string }, on?: Sql): Promise<Share | undefined> {
  return (await owner({ action: "list", owner_key: s.key }, on)).body.shares?.find((x) => x.id === s.grantId);
}
/** A changed engagement within the same share: the advisor edits the planned withdrawal and reviews it. */
async function edit(m: M, amount: number) {
  store(m).setDiscoveryAnswer("liquidity", { need: "planned", amount, currency: "USD", timing: "within_1_year" });
  store(m).recordDiscoveryReview();
}
async function update(m: M, s: { key: string; grantId: string; salt: string }, extra: Record<string, unknown> = {}, on?: Sql) {
  const b = await build(m, s.salt);
  return owner({ action: "update", owner_key: s.key, grant_id: s.grantId, ...b.body, ...extra }, on);
}

const STALE = (s: number, n: number) =>
  `This decision is for update ${s}, but the advisor's latest update is ${n}. Nothing was saved. Call get_portfolio_overview and get_scope_overview to read update ${n}, then call propose_allocation again with share_revision ${n}.`;
const UNVERIFIED = (n: number) =>
  `Stratovell has no record that update ${n}'s client brief and investment scope were read through this share. Call get_portfolio_overview and get_scope_overview, read the results, then call propose_allocation again with share_revision ${n}.`;

async function fictional() {
  const m = await load();
  portfolio(m, "cash_and_caution");
  return m;
}

describe("on PGlite", () => {
  beforeEach(async () => {
    vi.resetModules();
    clock = T0;
    db = new PGlite();
    sql = pgliteSql(db as never);
    await migrate(sql);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
  });
  afterEach(async () => {
    vi.useRealTimers();
    await db?.close();
    db = null;
  });

  describe("server-controlled revisions", () => {
    it("consent creates revision 1 with a server-computed content hash; each update gets the next revision from the server", async () => {
      const m = await fictional();
      const s = await share(m);
      expect(s.consent.revision).toBe(1);
      expect(s.consent.contentHash).toMatch(/^[0-9a-f]{64}$/);
      const v1 = await view(s);
      expect(v1).toMatchObject({ revision: 1, sharedAt: T0.toISOString(), contentHash: s.consent.contentHash, retrieved: null, decision: null });
      expect(v1!.timeline).toEqual([{ kind: "shared", revision: 1, at: T0.toISOString() }]);

      await edit(m, 60_000);
      clock = new Date(T0.getTime() + 60_000);
      // The browser can't choose the revision: a revision it sends is ignored, the server's is used.
      const u = await update(m, s, { base_revision: 1, idempotency_key: newKey(), revision: 7 });
      expect(u.status, JSON.stringify(u.body)).toBe(200);
      expect(u.body).toMatchObject({ updated: true, revision: 2, sharedAt: clock.toISOString() });
      expect(u.body.contentHash).toMatch(/^[0-9a-f]{64}$/);
      expect(u.body.contentHash).not.toBe(s.consent.contentHash);
      expect(u.body.duplicate).toBeUndefined();
      expect(await view(s)).toMatchObject({ revision: 2, sharedAt: clock.toISOString(), contentHash: u.body.contentHash });
    });

    it("the content hash is the same for the same shared content, whatever the key order the browser sends", async () => {
      const m = await fictional();
      const s = await share(m);
      const b = await build(m, s.salt);
      const reordered = Object.fromEntries(Object.entries(b.body.inputs).reverse());
      const u = await owner({ action: "update", owner_key: s.key, grant_id: s.grantId, ...b.body, inputs: reordered, base_revision: 1, idempotency_key: newKey() });
      expect(u.body).toMatchObject({ updated: true, revision: 2, contentHash: s.consent.contentHash });
    });
  });

  describe("update submission and recovery", () => {
    it("a stale tab: an update based on an older revision is refused with the current revision, and nothing changes", async () => {
      const m = await fictional();
      const s = await share(m);
      await edit(m, 60_000);
      expect((await update(m, s, { base_revision: 1, idempotency_key: newKey() })).body.revision).toBe(2);
      await edit(m, 70_000);
      const stale = await update(m, s, { base_revision: 1, idempotency_key: newKey() });
      expect(stale.status).toBe(409);
      expect(stale.body).toMatchObject({ code: "stale_base", retryable: false, revision: 2 });
      expect(stale.body.error).toMatch(/newer update/i);
      expect((await view(s))!.revision).toBe(2);
      expect((await view(s))!.timeline.filter((e) => e.kind === "updated")).toHaveLength(1);
    });

    it("a lost acknowledgment: retrying the same request returns the original revision as a duplicate and writes nothing", async () => {
      const m = await fictional();
      const s = await share(m);
      await edit(m, 60_000);
      const key = newKey();
      const first = await update(m, s, { base_revision: 1, idempotency_key: key });
      expect(first.body).toMatchObject({ updated: true, revision: 2 });
      clock = new Date(T0.getTime() + 5_000);
      const again = await update(m, s, { base_revision: 1, idempotency_key: key });
      expect(again.status).toBe(200);
      expect(again.body).toMatchObject({ updated: true, duplicate: true, revision: 2, latestRevision: 2, sharedAt: first.body.sharedAt, contentHash: first.body.contentHash });
      expect((await view(s))!.timeline.map((e) => e.kind)).toEqual(["shared", "updated"]);
    });

    it("retrying an earlier update after a newer one never overwrites the newer information", async () => {
      const m = await fictional();
      const s = await share(m);
      await edit(m, 60_000);
      // The first tab's request (the 60,000 withdrawal), kept exactly as sent so it can be retried.
      const first = { action: "update", owner_key: s.key, grant_id: s.grantId, ...(await build(m, s.salt)).body, base_revision: 1, idempotency_key: newKey() };
      const r2 = await owner(first); // its acknowledgment is lost
      await edit(m, 70_000);
      const r3 = await update(m, s, { base_revision: 2, idempotency_key: newKey() });
      expect(r3.body.revision).toBe(3);
      const retry = await owner(first);
      expect(retry.body).toMatchObject({ duplicate: true, revision: 2, latestRevision: 3, contentHash: r2.body.contentHash });
      const v = await view(s);
      expect(v).toMatchObject({ revision: 3, contentHash: r3.body.contentHash });
      // Claude reads revision 3's withdrawal, not the retried one.
      const r = await read(s.token);
      expect(JSON.stringify(r.overview.first)).toMatch(/70,?000/);
      expect(JSON.stringify(r.overview.first)).not.toMatch(/60,?000/);
    });

    it("a conflicting idempotency key: the same key with different content is refused and changes nothing", async () => {
      const m = await fictional();
      const s = await share(m);
      await edit(m, 60_000);
      const key = newKey();
      expect((await update(m, s, { base_revision: 1, idempotency_key: key })).body.revision).toBe(2);
      await edit(m, 90_000);
      const clash = await update(m, s, { base_revision: 2, idempotency_key: key });
      expect(clash.status).toBe(409);
      expect(clash.body).toMatchObject({ code: "key_conflict", retryable: false });
      expect((await view(s))!.revision).toBe(2);
    });

    it("edits during submission: an update that arrives while Claude analyzes makes the earlier decision stale; nothing is saved for it", async () => {
      const m = await fictional();
      const s = await share(m);
      const r = await read(s.token); // Claude reads revision 1
      await edit(m, 60_000);
      expect((await update(m, s, { base_revision: 1, idempotency_key: newKey() })).body.revision).toBe(2);
      const late = await call(s.token, "propose_allocation", { ...(await decision(r)), share_revision: 1 });
      expect(late.isError).toBe(true);
      expect(late.text).toBe(STALE(1, 2));
      expect((await view(s))!).toMatchObject({ hasDraft: false, decision: null });
      // Claude follows the instructions: reads update 2, then decides with share_revision 2.
      const again = await propose(s.token, { share_revision: 2 });
      expect(again.decision.isError, again.decision.text).toBe(false);
      expect((await view(s))!).toMatchObject({ hasDraft: true, decision: { revision: 2, verified: true } });
    });

    it("the update request names neither or both of base_revision and idempotency_key; a malformed key is refused", async () => {
      const m = await fictional();
      const s = await share(m);
      for (const extra of [{ base_revision: 1 }, { idempotency_key: newKey() }, { base_revision: 1, idempotency_key: "short" }, { base_revision: 0, idempotency_key: newKey() }]) {
        const r = await update(m, s, extra);
        expect(r.status, JSON.stringify(extra)).toBe(400);
        expect(r.body).toMatchObject({ code: "invalid", retryable: false });
      }
      expect((await view(s))!.revision).toBe(1);
    });

    it("an update for another engagement is refused with its own code", async () => {
      const m = await fictional();
      const s = await share(m);
      const other = await build(m); // a different masking salt: another share's engagement
      const r = await owner({ action: "update", owner_key: s.key, grant_id: s.grantId, ...other.body, base_revision: 1, idempotency_key: newKey() });
      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({ code: "other_engagement", retryable: false });
    });

    it("the existing frontend's update (no base revision, no key) still saves, gets a revision, and is recorded", async () => {
      const m = await fictional();
      const s = await share(m);
      await edit(m, 60_000);
      const r = await update(m, s);
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ updated: true, revision: 2 });
      expect((await view(s))!.timeline.map((e) => [e.kind, e.revision])).toEqual([
        ["shared", 1],
        ["updated", 2],
      ]);
    });
  });

  describe("Claude's decision names the revision it analyzed", () => {
    it("reads carry the share revision; tools/list asks for share_revision; a verified decision is recorded as verified", async () => {
      const m = await fictional();
      const s = await share(m);
      const list = await mcp(s.token, "tools/list");
      const tool = (list.body!.result!.tools as { name: string; inputSchema: { properties: Record<string, { type: string }>; required?: string[] } }[]).find((t) => t.name === "propose_allocation")!;
      expect(tool.inputSchema.properties.share_revision).toMatchObject({ type: "integer" });
      expect(tool.inputSchema.required).toContain("share_revision");
      // The web path's own tool definition is unchanged.
      const { copilotToolsFor } = await import("@/copilot/tools");
      expect(JSON.stringify(copilotToolsFor("allocation_proposal"))).not.toMatch(/share_revision/);

      const r = await read(s.token);
      for (const res of [r.overview, r.scope]) expect(res.blocks.at(-1)).toBe("Stratovell share revision: 1. When you call propose_allocation, set share_revision to 1.");
      const v = await view(s);
      expect(v!.retrieved).toEqual({ revision: 1, at: T0.toISOString() });

      const d = await call(s.token, "propose_allocation", { ...(await decision(r)), share_revision: 1 });
      expect(d.isError, d.text).toBe(false);
      const after = await view(s);
      expect(after).toMatchObject({ hasDraft: true, decision: { revision: 1, at: T0.toISOString(), verified: true } });
      const draft = await owner({ action: "draft", owner_key: s.key, grant_id: s.grantId });
      expect(draft.body).toMatchObject({ revision: 1, decision: { revision: 1, verified: true } });
    });

    it("a decision for a revision whose brief and scope weren't read through the share is refused as unverified", async () => {
      const m = await fictional();
      const s = await share(m);
      const r = await read(s.token);
      await edit(m, 60_000);
      await update(m, s, { base_revision: 1, idempotency_key: newKey() });
      // Claude learns the new revision number some other way and skips the reads.
      const d = await call(s.token, "propose_allocation", { ...(await decision(r)), share_revision: 2 });
      expect(d.isError).toBe(true);
      expect(d.text).toBe(UNVERIFIED(2));
      // Only the brief read is not enough.
      await call(s.token, "get_portfolio_overview");
      const half = await call(s.token, "propose_allocation", { ...(await decision(r)), share_revision: 2 });
      expect(half.text).toBe(UNVERIFIED(2));
      const v = await view(s);
      expect(v).toMatchObject({ hasDraft: false, decision: null });
      expect(v!.timeline.filter((e) => e.kind === "refused").map((e) => e.detail)).toEqual(["unverified", "unverified"]);
    });

    it("a decision for a future or malformed revision is refused and nothing is recorded as a call", async () => {
      const m = await fictional();
      const s = await share(m);
      const r = await read(s.token);
      expect((await call(s.token, "propose_allocation", { ...(await decision(r)), share_revision: 5 })).text).toBe(STALE(5, 1));
      const bad = await call(s.token, "propose_allocation", { ...(await decision(r)), share_revision: "1" });
      expect(bad.isError).toBe(true);
      expect(bad.text).toMatch(/share_revision must be a whole number/);
      // The refusals didn't use up the share's one decision: a correct one is accepted.
      const ok = await call(s.token, "propose_allocation", { ...(await decision(r)), share_revision: 1 });
      expect(ok.isError, ok.text).toBe(false);
    });

    it("a legacy decision without share_revision is kept but never shown as revision-verified", async () => {
      const m = await fictional();
      const s = await share(m);
      const d = await propose(s.token);
      expect(d.decision.isError, d.decision.text).toBe(false);
      const v = await view(s);
      expect(v).toMatchObject({ hasDraft: true, decision: { revision: 1, verified: false } });
      expect(v!.timeline.at(-1)).toMatchObject({ kind: "decided", revision: 1, verified: false });
      const draft = await owner({ action: "draft", owner_key: s.key, grant_id: s.grantId });
      expect(draft.body.decision).toMatchObject({ revision: 1, verified: false });
    });

    it("multiple conversations through one share: a decision for an older revision never replaces the current one", async () => {
      const m = await fictional();
      const s = await share(m);
      const a = await read(s.token); // conversation A, revision 1
      await edit(m, 60_000);
      await update(m, s, { base_revision: 1, idempotency_key: newKey() });
      const b = await propose(s.token, { share_revision: 2 }); // conversation B, revision 2
      expect(b.decision.isError, b.decision.text).toBe(false);
      const before = await owner({ action: "draft", owner_key: s.key, grant_id: s.grantId });
      const lateA = await call(s.token, "propose_allocation", { ...(await decision(a)), share_revision: 1 });
      expect(lateA.text).toBe(STALE(1, 2));
      const after = await owner({ action: "draft", owner_key: s.key, grant_id: s.grantId });
      expect(after.body.result).toEqual(before.body.result);
      expect(after.body.decision).toMatchObject({ revision: 2, verified: true });
      // A second conversation deciding on the same revision is refused by the existing one-decision rule.
      const again = await propose(s.token, { share_revision: 2 });
      expect(again.decision.isError).toBe(true);
      expect(again.decision.text).toMatch(/already returned/);
      expect((await owner({ action: "draft", owner_key: s.key, grant_id: s.grantId })).body.result).toEqual(before.body.result);
    });

    it("a token refresh keeps the share's revision and the reads already made; the revision never comes from the token", async () => {
      const m = await fictional();
      const s = await share(m);
      const r = await read(s.token);
      const t = await (await C()).handleToken(new Request(`${ORIGIN}/api/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: s.refresh, client_id: s.clientId }).toString() }), deps());
      const fresh = ((await t.json()) as { access_token: string }).access_token;
      expect(fresh).not.toBe(s.token);
      const d = await call(fresh, "propose_allocation", { ...(await decision(r)), share_revision: 1 });
      expect(d.isError, d.text).toBe(false);
      expect((await view(s))!.decision).toMatchObject({ revision: 1, verified: true });
    });

    it("a token issued before an update reads the new revision", async () => {
      const m = await fictional();
      const s = await share(m);
      await read(s.token);
      await edit(m, 60_000);
      await update(m, s, { base_revision: 1, idempotency_key: newKey() });
      const r = await read(s.token);
      expect(r.overview.blocks.at(-1)).toMatch(/share revision: 2\./);
      expect((await view(s))!.retrieved).toMatchObject({ revision: 2 });
    });
  });

  describe("ended shares", () => {
    it("an expired share: updates are refused as ended, and Claude's token no longer works", async () => {
      const m = await fictional();
      const s = await share(m);
      clock = new Date(T0.getTime() + 24 * 3_600_000 + 1_000);
      const u = await update(m, s, { base_revision: 1, idempotency_key: newKey() });
      expect(u.status).toBe(404);
      expect(u.body).toMatchObject({ code: "share_ended", retryable: false });
      expect((await mcp(s.token, "tools/list")).status).toBe(401);
    });

    it("revocation: Stop sharing reports when it stopped; a later update or a retried one is refused as ended", async () => {
      const m = await fictional();
      const s = await share(m);
      await edit(m, 60_000);
      const key = newKey();
      await update(m, s, { base_revision: 1, idempotency_key: key });
      const stop = await owner({ action: "revoke", owner_key: s.key, grant_id: s.grantId });
      expect(stop.body).toEqual({ stopped: true, stoppedAt: T0.toISOString() });
      const retry = await update(m, s, { base_revision: 1, idempotency_key: key });
      expect(retry.status).toBe(404);
      expect(retry.body).toMatchObject({ code: "share_ended" });
      expect((await call(s.token, "get_portfolio_overview")).status).toBe(401);
      expect(await view(s)).toBeUndefined();
    });
  });

  describe("timeline", () => {
    it("records only confirmed server events, in order", async () => {
      const m = await fictional();
      const s = await share(m);
      await read(s.token);
      const r1 = await read(s.token); // a second read of the same revision isn't a second retrieval
      expect((await call(s.token, "propose_allocation", { ...(await decision(r1)), share_revision: 1 })).isError).toBe(false);
      await edit(m, 60_000);
      clock = new Date(T0.getTime() + 60_000);
      await update(m, s, { base_revision: 1, idempotency_key: newKey() });
      // Another conversation still holding update 1 tries to decide on it.
      const stale = await call(s.token, "propose_allocation", { ...(await decision(r1)), share_revision: 1 });
      expect(stale.isError).toBe(true);
      await propose(s.token, { share_revision: 2 });
      const v = await view(s);
      expect(v!.timeline.map((e) => [e.kind, e.revision])).toEqual([
        ["shared", 1],
        ["retrieved", 1],
        ["decided", 1],
        ["updated", 2],
        ["refused", 2],
        ["retrieved", 2],
        ["decided", 2],
      ]);
      expect(v!.timeline.find((e) => e.kind === "refused")!.detail).toBe("stale");
      expect(v!.timeline.filter((e) => e.kind === "decided").map((e) => e.verified)).toEqual([true, true]);
      expect(v!.timeline.map((e) => e.at)).toEqual([...v!.timeline.map((e) => e.at)].sort());
      // No client data in the timeline: kinds, revisions, times and a short reason only.
      expect(JSON.stringify(v!.timeline)).not.toMatch(/60,?000|Okafor|Fictional/);
    });
  });

  describe("migration from 0002", () => {
    it("an existing share keeps its inputs and draft, gets revision 1 and a backfilled shared event; its old reads don't verify a decision", async () => {
      const { MIGRATIONS } = await import("@/server/hosted/migrations");
      const { keyRingFrom, seal, sha256 } = await import("@/server/hosted/crypto");
      const { connectorInputs } = await import("@/copilot/connectorInputs");
      await db!.close();
      db = new PGlite();
      sql = pgliteSql(db as never);
      await sql.query("create table stratovell_schema_migrations (id text primary key, applied_at timestamptz not null default now())");
      for (const mig of MIGRATIONS.filter((x) => x.id === "0001_hosted_claude" || x.id === "0002_connector")) {
        for (const st of mig.statements) await sql.query(st);
        await sql.query("insert into stratovell_schema_migrations (id) values ($1)", [mig.id]);
      }
      // A share made by the released code: sealed inputs and engagement, legacy recorded calls, a returned draft.
      const m = await fictional();
      const b = await build(m);
      const ring = keyRingFrom(RING);
      const gid = "grant_legacy000000000000000";
      const sealed = (v: unknown, part: string) => JSON.stringify(seal(ring, JSON.stringify(v), `connector:${gid}`, part));
      const key = ownerKey();
      const created = new Date(T0.getTime() - 3_600_000);
      await sql.query("insert into stratovell_connector_clients (client_id, client_name, redirect_uris, created_at) values ('mcp_legacy', 'Claude', $1, $2)", [JSON.stringify([CLAUDE_CB]), created.toISOString()]);
      await sql.query(
        "insert into stratovell_connector_grants (id, owner_hash, client_id, redirect_uri, engagement, inputs, calls, draft, created_at, expires_at) values ($1, $2, 'mcp_legacy', $3, $4, $5, $6, $7, $8, $9)",
        [
          gid,
          sha256(key),
          CLAUDE_CB,
          sealed({ ...b.body.engagement, alternativeName: "Active proposal", fromSample: false, shareSalt: b.salt }, "engagement"),
          sealed(connectorInputs(b.inputs as never), "inputs"),
          sealed([{ name: "get_portfolio_overview", arguments: {} }, { name: "get_scope_overview", arguments: {} }], "calls"),
          sealed({ legacyDraft: true }, "draft"),
          created.toISOString(),
          new Date(created.getTime() + 24 * 3_600_000).toISOString(),
        ]
      );
      const token = randomBytes(32).toString("base64url");
      await sql.query("insert into stratovell_connector_tokens (token_hash, grant_id, kind, expires_at) values ($1, $2, 'access', $3)", [sha256(token), gid, new Date(T0.getTime() + 3_600_000).toISOString()]);

      // Until 0003 is applied the connector is unavailable (fails closed), and old data is untouched.
      expect((await owner({ action: "list", owner_key: key })).status).toBe(503);
      expect(await migrate(sql)).toEqual(["0003_share_revision"]);

      const s = { key, grantId: gid };
      const v = await view(s);
      expect(v).toMatchObject({ revision: 1, sharedAt: created.toISOString(), contentHash: null, hasDraft: true, retrieved: null, decision: null });
      expect(v!.timeline).toEqual([{ kind: "shared", revision: 1, at: created.toISOString() }]);
      expect((await owner({ action: "draft", owner_key: key, grant_id: gid })).body).toMatchObject({ result: { legacyDraft: true }, revision: 1, decision: null });
      // Reads recorded before the migration carry no revision, so they can't verify a decision.
      const d = await call(token, "propose_allocation", { outcome: "maintain_current_mix", headline: "h", rationale: "r", share_revision: 1 });
      expect(d.text).toBe(UNVERIFIED(1));
      expect((await owner({ action: "draft", owner_key: key, grant_id: gid })).body.result).toEqual({ legacyDraft: true });
    });
  });
});

// The concurrency cases need two real connections: PGlite has one, and serializes everything.
async function postgresPair(url: string) {
  const schema = `stratovell_test_${randomBytes(6).toString("hex")}`;
  const admin = await pgSql(url);
  await admin.query(`create schema ${schema}`);
  const scoped = new URL(url);
  scoped.searchParams.set("options", `-c search_path=${schema}`);
  const a = await pgSql(scoped.toString());
  const b = await pgSql(scoped.toString());
  const lock = await pgSql(scoped.toString());
  await migrate(a);
  const where = (await a.query<{ s: string }>("select current_schema() as s")).rows[0]?.s;
  if (where !== schema) throw new Error("The test schema isn't the connection's search path; refusing to touch anything else.");
  return {
    a,
    b,
    lock,
    end: async () => {
      await Promise.allSettled([a.end(), b.end(), lock.end()]);
      await admin.query(`drop schema if exists ${schema} cascade`);
      await admin.end();
    },
  };
}

describe.skipIf(!PG_URL)("on a real Postgres (STRATOVELL_PG_TEST_URL): concurrent requests", { timeout: 60_000 }, () => {
  let pair: Awaited<ReturnType<typeof postgresPair>>;
  beforeEach(async () => {
    vi.resetModules();
    clock = T0;
    pair = await postgresPair(PG_URL!);
    sql = pair.a;
  });
  afterEach(async () => {
    await pair.end();
  });
  /**
   * Makes the race real: a third connection holds the share's row while both requests start, so both reach the share
   * before either can commit; then it lets go and they contend. Without this, each request's own validation work can
   * finish its transaction before the other begins, and the race is never exercised.
   */
  async function contend<A, B>(grantId: string, first: () => Promise<A>, second: () => Promise<B>): Promise<[A, B]> {
    let pending: Promise<[A, B]> | null = null;
    await pair.lock.transaction(async (tx) => {
      await tx.query("select id from stratovell_connector_grants where id = $1 for update", [grantId]);
      pending = Promise.all([first(), second()]);
      pending.catch(() => {});
      await new Promise((r) => setTimeout(r, 1_500));
    });
    return pending!;
  }

  it("two tabs update from the same base at once: exactly one is saved, the other is told it is stale", async () => {
    const m = await fictional();
    const s = await share(m);
    await edit(m, 60_000);
    const one = await build(m, s.salt);
    await edit(m, 70_000);
    const two = await build(m, s.salt);
    const [r1, r2] = await contend(
      s.grantId,
      () => owner({ action: "update", owner_key: s.key, grant_id: s.grantId, ...one.body, base_revision: 1, idempotency_key: newKey() }, pair.a),
      () => owner({ action: "update", owner_key: s.key, grant_id: s.grantId, ...two.body, base_revision: 1, idempotency_key: newKey() }, pair.b)
    );
    const codes = [r1, r2].map((r) => (r.body.updated ? "updated" : r.body.code)).sort();
    expect(codes).toEqual(["stale_base", "updated"]);
    const v = await view(s);
    expect(v!.revision).toBe(2);
    expect(v!.timeline.filter((e) => e.kind === "updated")).toHaveLength(1);
  });

  it("the same request sent twice at once (a double click, a retry racing its original): one revision, one duplicate", async () => {
    const m = await fictional();
    const s = await share(m);
    await edit(m, 60_000);
    const b = await build(m, s.salt);
    const key = newKey();
    const body = { action: "update", owner_key: s.key, grant_id: s.grantId, ...b.body, base_revision: 1, idempotency_key: key };
    const [r1, r2] = await contend(s.grantId, () => owner(body, pair.a), () => owner(body, pair.b));
    expect([r1.status, r2.status]).toEqual([200, 200]);
    expect([r1.body.revision, r2.body.revision]).toEqual([2, 2]);
    expect([!!r1.body.duplicate, !!r2.body.duplicate].sort()).toEqual([false, true]);
    expect((await view(s))!.revision).toBe(2);
  });

  it("an update racing Claude's decision: whichever commits first, a saved draft always belongs to the current revision", async () => {
    for (let i = 0; i < 3; i++) {
      const m = await fictional();
      const s = await share(m);
      const r = await read(s.token, pair.a);
      const args = { ...(await decision(r)), share_revision: 1 };
      await edit(m, 60_000 + i);
      const b = await build(m, s.salt);
      const [d, u] = await contend(
        s.grantId,
        () => call(s.token, "propose_allocation", args, pair.a),
        () => owner({ action: "update", owner_key: s.key, grant_id: s.grantId, ...b.body, base_revision: 1, idempotency_key: newKey() }, pair.b)
      );
      expect(u.body).toMatchObject({ updated: true, revision: 2 });
      const v = await view(s);
      expect(v!.revision).toBe(2);
      // Either the decision was refused as stale, or it was saved for revision 1 and then cleared by the update.
      if (d.isError) expect(d.text).toBe(STALE(1, 2));
      expect(v).toMatchObject({ hasDraft: false, decision: null });
    }
  });

  it("Stop sharing racing Claude's decision: the share always ends, and nothing outlives it", async () => {
    const m = await fictional();
    const s = await share(m);
    const r = await read(s.token, pair.a);
    const args = { ...(await decision(r)), share_revision: 1 };
    const [d, stop] = await contend(
      s.grantId,
      () => call(s.token, "propose_allocation", args, pair.a),
      () => owner({ action: "revoke", owner_key: s.key, grant_id: s.grantId }, pair.b)
    );
    expect(stop.body.stopped).toBe(true);
    // The decision was either saved just before the share ended, or refused because it had ended.
    expect(d.status === 401 || d.isError === false || /stopped or has expired/.test(d.text)).toBe(true);
    expect(await view(s)).toBeUndefined();
    for (const table of ["stratovell_connector_events", "stratovell_connector_tokens", "stratovell_connector_codes"])
      expect((await pair.a.query(`select count(*)::int as n from ${table} where grant_id = $1`, [s.grantId])).rows[0]).toEqual({ n: 0 });
  });

  it("Stop sharing racing an update: the share always ends, and the update is either saved before it or refused as ended", async () => {
    const m = await fictional();
    const s = await share(m);
    await edit(m, 60_000);
    const b = await build(m, s.salt);
    const [u, stop] = await contend(
      s.grantId,
      () => owner({ action: "update", owner_key: s.key, grant_id: s.grantId, ...b.body, base_revision: 1, idempotency_key: newKey() }, pair.a),
      () => owner({ action: "revoke", owner_key: s.key, grant_id: s.grantId }, pair.b)
    );
    expect(stop.body.stopped).toBe(true);
    expect(u.body.updated === true || u.body.code === "share_ended").toBe(true);
    expect(await view(s)).toBeUndefined();
    expect((await call(s.token, "get_portfolio_overview", {}, pair.a)).status).toBe(401);
  });
});
