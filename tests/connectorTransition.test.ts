import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { migrate, pgSql, pgliteSql, type Sql } from "@/server/hosted/db";
import type { ConnectorDeps } from "@/server/connector/connector";
import { load, portfolio, store, type M } from "./support/allocationFixture";

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

// Codex's review of 260fbd0, finding 2: migration 0003 is applied before the new code is deployed, and the released
// code keeps running beside it during the deployment, and again after a rollback. The released code doesn't know about
// revisions: these tests replay its writes with its exact SQL (main at 507048f, src/server/connector/connector.ts) on
// the migrated schema, and check that the share's revision history stays true whichever code wrote last. Real consent,
// token, owner and MCP handlers for the new code. PGlite always; a real Postgres too when STRATOVELL_PG_TEST_URL names
// one. Fictional data only; no model is called.

const ORIGIN = "https://stratovell.test";
const CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback";
const RING = `k1:${Buffer.alloc(32, 3).toString("base64")}`;
const T0 = new Date("2026-12-12T12:00:00Z");
const PG_URL = process.env.STRATOVELL_PG_TEST_URL;
const env = { STRATOVELL_CONNECTOR: "1", STRATOVELL_PUBLIC_ORIGIN: ORIGIN, DATABASE_URL: "postgres://synthetic@db.invalid/stratovell", STRATOVELL_CREDENTIAL_KEYS: RING };

let sql: Sql;
let clock = T0;
const deps = (): ConnectorDeps => ({ env, now: () => clock, openSql: async () => sql });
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
  decision: { revision: number; at: string; verified: boolean } | null;
  timeline: Event[];
  revisionMode?: "legacy" | "tracked";
  draftProvenance?: "verified" | "historical" | null;
};
type OwnerBody = { updated?: boolean; revision?: number; code?: string; shares?: Share[]; result?: unknown; draftProvenance?: Share["draftProvenance"] };
type Handle = { grantId: string; key: string; salt: string; token: string };

async function fictional() {
  const m = await load();
  portfolio(m, "cash_and_caution");
  return m;
}
/** What the browser uploads on Share (or on Share the update), masked with the share's salt. */
async function build(m: M, salt?: string) {
  const { copilotRequest } = await import("@/copilot/request");
  const { connectorShare } = await import("@/copilot/connectorInputs");
  const { newShareSalt, shareEngagement } = await import("@/copilot/connectorMask");
  const r = copilotRequest(store(m), "");
  const s = salt ?? newShareSalt();
  const { inputs } = connectorShare(r.snapshot, { salt: s });
  return { salt: s, inputs, body: { inputs, engagement: shareEngagement(r.context, s, false), from_sample: false, share_salt: s } };
}
async function edit(m: M, amount: number) {
  store(m).setDiscoveryAnswer("liquidity", { need: "planned", amount, currency: "USD", timing: "within_1_year" });
  store(m).recordDiscoveryReview();
}
async function register() {
  const reg = await (await C()).handleRegister(new Request(`${ORIGIN}/api/oauth/register`, { method: "POST", body: JSON.stringify({ client_name: "Claude", redirect_uris: [CLAUDE_CB] }) }), deps());
  return ((await reg.json()) as { client_id: string }).client_id;
}
let rpcId = 0;
async function call(token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await (await C()).handleMcp(new Request(`${ORIGIN}/api/mcp`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } }) }), deps());
  const result = ((await res.json()) as { result: { content: { text: string }[]; isError: boolean } }).result;
  return { text: result.content.map((x) => x.text).join("\n"), first: result.content[0].text, isError: result.isError };
}
async function read(token: string) {
  const overview = await call(token, "get_portfolio_overview");
  const scope = await call(token, "get_scope_overview");
  return { brief: (JSON.parse(overview.first) as { client: { client_brief: unknown } }).client.client_brief, scope: JSON.parse(scope.first) as unknown };
}
async function decide(token: string, share_revision: number) {
  const { scriptedAllocationDecision } = await import("@/copilot/testProvider");
  const r = await read(token);
  return call(token, "propose_allocation", { ...scriptedAllocationDecision(r.brief as never, r.scope as never), share_revision });
}
async function owner(body: Record<string, unknown>) {
  const res = await (await C()).handleOwner(new Request(`${ORIGIN}/api/connector`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }), deps());
  return { status: res.status, body: (await res.json()) as OwnerBody };
}
async function view(s: Handle) {
  return (await owner({ action: "list", owner_key: s.key })).body.shares?.find((x) => x.id === s.grantId);
}
async function events(grantId: string) {
  return (await sql.query<{ kind: string; revision: number; detail: string | null }>("select kind, revision, detail from stratovell_connector_events where grant_id = $1 order by id", [grantId])).rows.map((e) => ({ ...e, revision: Number(e.revision) }));
}

/** The new code's share: consent, then the code exchanged for tokens. */
async function newShare(m: M): Promise<Handle> {
  const c = await C();
  const clientId = await register();
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const b = await build(m);
  const key = ownerKey();
  const res = await c.handleAuthorizeDecision(
    new Request(`${ORIGIN}/api/oauth/authorize`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ client_id: clientId, redirect_uri: CLAUDE_CB, code_challenge: challenge, code_challenge_method: "S256", decision: "approve", owner_key: key, ...b.body }) }),
    deps()
  );
  const consent = (await res.json()) as { redirect: string; grantId: string };
  const t = await c.handleToken(new Request(`${ORIGIN}/api/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(consent.redirect).searchParams.get("code")!, code_verifier: verifier, client_id: clientId, redirect_uri: CLAUDE_CB }).toString() }), deps());
  return { grantId: consent.grantId, key, salt: b.salt, token: ((await t.json()) as { access_token: string }).access_token };
}
async function newUpdate(m: M, s: Handle, extra: Record<string, unknown> = {}) {
  return owner({ action: "update", owner_key: s.key, grant_id: s.grantId, ...(await build(m, s.salt)).body, ...extra });
}

// --- The released code (main at 507048f), replayed with its exact SQL ------------------------------------------------

const released = {
  async ring() {
    const { keyRingFrom, seal } = await import("@/server/hosted/crypto");
    const ring = keyRingFrom(RING);
    return (grantId: string, v: unknown, part: string) => JSON.stringify(seal(ring, JSON.stringify(v), `connector:${grantId}`, part));
  },
  /** What validatedShare stores for the engagement: the browser's, with the share's flags. */
  async engagement(b: Awaited<ReturnType<typeof build>>) {
    return { ...b.body.engagement, alternativeName: "Active proposal", fromSample: false, shareSalt: b.salt };
  },
  /** handleAuthorizeDecision's grant insert, and issueTokens' token insert. */
  async share(m: M): Promise<Handle> {
    const { sha256 } = await import("@/server/hosted/crypto");
    const { connectorInputs } = await import("@/copilot/connectorInputs");
    const sealed = await released.ring();
    const b = await build(m);
    const clientId = await register();
    const grantId = `grant_${randomBytes(12).toString("hex")}`;
    const key = ownerKey();
    const now = clock; // the released code dates a share by the application clock (deps.now())
    await sql.transaction(async (tx) => {
      await tx.query(
        "insert into stratovell_connector_grants (id, owner_hash, client_id, redirect_uri, engagement, inputs, calls, draft, created_at, expires_at) values ($1, $2, $3, $4, $5, $6, $7, null, $8, $9)",
        [grantId, sha256(key), clientId, CLAUDE_CB, sealed(grantId, await released.engagement(b), "engagement"), sealed(grantId, connectorInputs(b.inputs as never), "inputs"), sealed(grantId, [], "calls"), now.toISOString(), new Date(now.getTime() + 24 * 3_600_000).toISOString()]
      );
    });
    const token = randomBytes(32).toString("base64url");
    await sql.query("insert into stratovell_connector_tokens (token_hash, grant_id, kind, expires_at) values ($1, $2, 'access', $3), ($4, $2, 'refresh', $5)", [sha256(token), grantId, new Date(now.getTime() + 3_600_000).toISOString(), sha256(randomBytes(32).toString("base64url")), new Date(now.getTime() + 24 * 3_600_000).toISOString()]);
    return { grantId, key, salt: b.salt, token };
  },
  /** handleOwner's update: inputs and engagement replaced, calls and draft cleared, under the row lock. */
  async update(m: M, s: Handle) {
    const { sha256 } = await import("@/server/hosted/crypto");
    const { connectorInputs } = await import("@/copilot/connectorInputs");
    const sealed = await released.ring();
    const b = await build(m, s.salt);
    await sql.transaction(async (tx) => {
      const row = (await tx.query("select engagement from stratovell_connector_grants where id = $1 and owner_hash = $2 for update", [s.grantId, sha256(s.key)])).rows[0];
      expect(row).toBeTruthy();
      await tx.query("update stratovell_connector_grants set inputs = $1, engagement = $2, calls = $3, draft = null where id = $4 and owner_hash = $5", [
        sealed(s.grantId, connectorInputs(b.inputs as never), "inputs"),
        sealed(s.grantId, await released.engagement(b), "engagement"),
        sealed(s.grantId, [], "calls"),
        s.grantId,
        sha256(s.key),
      ]);
    });
  },
  /** handleMcp's tools/call for Claude's two reads: the recorded calls carry no revision. */
  async reads(s: Handle) {
    const sealed = await released.ring();
    await sql.transaction(async (tx) => {
      await tx.query("select inputs, calls, draft, engagement, redirect_uri, created_at, expires_at from stratovell_connector_grants where id = $1 for update", [s.grantId]);
      await tx.query("update stratovell_connector_grants set calls = $1 where id = $2", [sealed(s.grantId, [{ name: "get_portfolio_overview", arguments: {} }, { name: "get_scope_overview", arguments: {} }], "calls"), s.grantId]);
    });
  },
  /** handleMcp's tools/call for propose_allocation: the call recorded, then the draft saved, in one transaction. */
  async propose(s: Handle) {
    const sealed = await released.ring();
    await sql.transaction(async (tx) => {
      await tx.query("select inputs, calls, draft, engagement, redirect_uri, created_at, expires_at from stratovell_connector_grants where id = $1 for update", [s.grantId]);
      await tx.query("update stratovell_connector_grants set calls = $1 where id = $2", [
        sealed(s.grantId, [{ name: "get_portfolio_overview", arguments: {} }, { name: "get_scope_overview", arguments: {} }, { name: "propose_allocation", arguments: { outcome: "maintain_current_mix" } }], "calls"),
        s.grantId,
      ]);
      await tx.query("update stratovell_connector_grants set draft = $1 where id = $2", [sealed(s.grantId, { releasedDraft: true }, "draft"), s.grantId]);
    });
  },
  /** handleOwner's list and draft reads. */
  async list(s: Handle) {
    const { sha256 } = await import("@/server/hosted/crypto");
    return (
      await sql.query<{ id: string; has_draft: boolean }>(
        "select g.id, c.client_name, g.redirect_uri, g.engagement, g.created_at, g.expires_at, (g.draft is not null) as has_draft from stratovell_connector_grants g join stratovell_connector_clients c on c.client_id = g.client_id where g.owner_hash = $1 order by g.created_at desc",
        [sha256(s.key)]
      )
    ).rows;
  },
  async draft(s: Handle) {
    const { open, keyRingFrom, sha256 } = await import("@/server/hosted/crypto");
    const row = (await sql.query<{ draft: unknown }>("select draft, engagement, inputs, expires_at from stratovell_connector_grants where id = $1 and owner_hash = $2", [s.grantId, sha256(s.key)])).rows[0];
    if (!row?.draft) return null;
    const d = typeof row.draft === "string" ? JSON.parse(row.draft) : row.draft;
    return JSON.parse(open(keyRingFrom(RING), d as never, `connector:${s.grantId}`, "draft") ?? "null") as unknown;
  },
};

function transitionCases() {
  it("a share created by the released code after the migration is recorded as an untracked revision 1", async () => {
    const m = await fictional();
    const s = await released.share(m);
    const v = await view(s);
    expect(v!.timeline).toEqual([expect.objectContaining({ kind: "shared", revision: 1, detail: "untracked" })]);
    expect(v).toMatchObject({ revision: 1, contentHash: null, hasDraft: false, decision: null });
    expect(v!.sharedAt).toEqual(expect.any(String));
    // The new code works on it, with the revision required like any other share.
    expect((await decide(s.token, 1)).isError).toBe(false);
    expect(await view(s)).toMatchObject({ hasDraft: true, decision: { revision: 1, verified: true }, revisionMode: "legacy", draftProvenance: "verified" });
  });

  it("an update made by the released code after the migration gets the next revision, recorded as untracked", async () => {
    const m = await fictional();
    const s = await released.share(m);
    await edit(m, 60_000);
    await released.update(m, s);
    const v = await view(s);
    expect(v).toMatchObject({ revision: 2, contentHash: null, hasDraft: false, decision: null });
    expect(v!.timeline.map(({ kind, revision, detail }) => ({ kind, revision, detail }))).toEqual([
      { kind: "shared", revision: 1, detail: "untracked" },
      { kind: "updated", revision: 2, detail: "untracked" },
    ]);
    // A decision for the revision the released code replaced is stale.
    expect((await decide(s.token, 1)).isError).toBe(true);
    expect((await decide(s.token, 2)).isError).toBe(false);
  });

  it("a released-code update after the new code started tracking: the revision still advances, so no tab or conversation can act on the replaced one", async () => {
    const m = await fictional();
    const s = await newShare(m);
    await edit(m, 60_000);
    expect((await newUpdate(m, s, { base_revision: 1, idempotency_key: newKey() })).body.revision).toBe(2);
    expect((await decide(s.token, 2)).isError).toBe(false);
    expect(await view(s)).toMatchObject({ revision: 2, hasDraft: true, decision: { revision: 2, verified: true } });

    await edit(m, 70_000);
    await released.update(m, s);
    const v = await view(s);
    expect(v).toMatchObject({ revision: 3, hasDraft: false, decision: null });
    expect(v!.timeline.at(-1)).toMatchObject({ kind: "updated", revision: 3, detail: "untracked" });
    expect(v).toMatchObject({ revisionMode: "tracked", draftProvenance: null });
    // A tab still based on revision 2 is told it is stale; so is a conversation that read revision 2.
    const stale = await newUpdate(m, s, { base_revision: 2, idempotency_key: newKey() });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: "stale_base", revision: 3 });
    expect((await call(s.token, "propose_allocation", { outcome: "maintain_current_mix", headline: "h", rationale: "r", share_revision: 2 })).isError).toBe(true);
    expect((await events(s.grantId)).filter((e) => e.kind === "updated").map((e) => e.revision)).toEqual([2, 3]);
  });

  it("a proposal submitted through the released code during the transition is refused by the database, and changes nothing", async () => {
    const m = await fictional();
    for (const s of [await released.share(m), await newShare(m)]) {
      const before = await view(s);
      const kept = await events(s.grantId);
      await expect(released.propose(s)).rejects.toThrow(/revision-aware/i);
      expect(await view(s)).toEqual(before);
      expect(await events(s.grantId)).toEqual(kept);
      expect(await released.draft(s)).toBeNull();
    }
  });

  it("the released code's reads don't verify a decision: the new code asks Claude to read through it first", async () => {
    const m = await fictional();
    const s = await newShare(m);
    await released.reads(s);
    const r = await call(s.token, "propose_allocation", { outcome: "maintain_current_mix", headline: "h", rationale: "r", share_revision: 1 });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/no record that update 1's client brief and investment scope were read/);
  });

  it("rollback after revision-aware shares exist: the released code lists and opens them, its updates stay recorded, its proposals are refused; rolling forward again needs a fresh read", async () => {
    const m = await fictional();
    const s = await newShare(m);
    expect((await decide(s.token, 1)).isError).toBe(false);
    const draft = (await owner({ action: "draft", owner_key: s.key, grant_id: s.grantId })).body.result;

    // Rolled back: the released code's own reads still work on the migrated schema.
    expect((await released.list(s)).map((r) => ({ id: r.id, has_draft: r.has_draft }))).toEqual([{ id: s.grantId, has_draft: true }]);
    expect(await released.draft(s)).toEqual(draft);
    // Its update replaces the information and clears the draft; the history records it as an untracked revision.
    await edit(m, 80_000);
    await released.update(m, s);
    await expect(released.propose(s)).rejects.toThrow(/revision-aware/i);
    await released.reads(s);

    // Rolled forward: one consistent history, and Claude has to read the new revision through the new code.
    const v = await view(s);
    expect(v).toMatchObject({ revision: 2, hasDraft: false, decision: null, draftProvenance: null });
    expect(v!.timeline.map(({ kind, revision }) => `${kind}@${revision}`)).toEqual(["shared@1", "retrieved@1", "decided@1", "updated@2"]);
    const unread = await call(s.token, "propose_allocation", { outcome: "maintain_current_mix", headline: "h", rationale: "r", share_revision: 2 });
    expect(unread.text).toMatch(/no record that update 2's/);
    expect((await decide(s.token, 2)).isError).toBe(false);
    expect(await view(s)).toMatchObject({ revision: 2, hasDraft: true, decision: { revision: 2, verified: true }, draftProvenance: "verified" });
  });

  it("the new code's own writes are not mistaken for the released code's", async () => {
    const m = await fictional();
    const s = await newShare(m);
    await edit(m, 60_000);
    await newUpdate(m, s, { base_revision: 1, idempotency_key: newKey() });
    await newUpdate(m, s, { base_revision: 2, idempotency_key: newKey() });
    expect((await decide(s.token, 3)).isError).toBe(false);
    const all = await events(s.grantId);
    expect(all.filter((e) => e.detail === "untracked")).toEqual([]);
    expect(all.filter((e) => e.kind === "shared" || e.kind === "updated").map((e) => e.revision)).toEqual([1, 2, 3]);
  });
}

describe("released and revision-aware code on one database (finding 2), on PGlite", () => {
  let db: PGlite;
  beforeEach(async () => {
    vi.resetModules();
    clock = T0;
    db = new PGlite();
    sql = pgliteSql(db as never);
    await migrate(sql);
  });
  afterEach(async () => {
    await db.close();
  });
  transitionCases();
});

describe.skipIf(!PG_URL)("released and revision-aware code on one database (finding 2), on a real Postgres", { timeout: 60_000 }, () => {
  let admin: Sql;
  let schema: string;
  beforeEach(async () => {
    vi.resetModules();
    clock = T0;
    schema = `stratovell_test_${randomBytes(6).toString("hex")}`;
    admin = await pgSql(PG_URL!);
    await admin.query(`create schema ${schema}`);
    const scoped = new URL(PG_URL!);
    scoped.searchParams.set("options", `-c search_path=${schema}`);
    sql = await pgSql(scoped.toString());
    await migrate(sql);
    if ((await sql.query<{ s: string }>("select current_schema() as s")).rows[0]?.s !== schema) throw new Error("The test schema isn't the connection's search path; refusing to touch anything else.");
  });
  afterEach(async () => {
    await sql.end();
    await admin.query(`drop schema if exists ${schema} cascade`);
    await admin.end();
  });
  transitionCases();
});
