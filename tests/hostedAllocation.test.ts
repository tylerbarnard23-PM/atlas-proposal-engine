import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type Anthropic from "@anthropic-ai/sdk";
import type { MessagesClient } from "@/copilot/agent";
import type { ApprovedSnapshot, Recommendation } from "@/domain/types";
import { migrate, pgliteSql, type Sql } from "@/server/hosted/db";
import type { HostedDeps, HostedInfo } from "@/server/hosted/hosted";
import { ACC, BONDS, EQUITY, load, portfolio, store, textOf, type M } from "./support/allocationFixture";
import { chromium } from "./support/fakeChromium";

vi.mock("puppeteer-core", async () => (await import("./support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("./support/fakeChromium")).chromiumPathModule);
// No browser globals: PGlite would take a `window` for a browser. The workspace store runs in memory.
vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

// #119 on the hosted web app (COPILOT_MODE=hosted): "Prepare allocation proposal" through the real /api/copilot handler,
// the hosted gate (GitHub sign-in, the user's encrypted key, their session and allowance) and the real agent loop.
// Fictional holdings and a fictional brief only; fake keys, a fake GitHub and no network. The "Anthropic client"
// is a recording stand-in that hands each request to the deterministic test provider, so the Claude path runs end to
// end without a model; the isolated test-provider configuration is checked as well.

const HTTPS = "https://stratovell.test";
const LOCAL = "http://hosted.localhost:3975";
const KEY = `sk-ant-api03-SYNTHETIC-ALLOCATION-${"a".repeat(40)}`;
const PRIVATE_NOTE = "PRIVATE-DISCOVERY-NOTE-synthetic-allocation-do-not-send";
const RING = `k1:${Buffer.alloc(32, 9).toString("base64")}`;
const T0 = new Date("2026-12-01T12:00:00Z");
const ALLOWANCE = { minutes: 30, runs: 3, requests: 10, usd: 5 };
const ALLOCATION = "Prepare allocation proposal";

let db: PGlite;
let sql: Sql;
let origin: string;
let env: Record<string, string | undefined>;
let keysUsed: string[];
let providerCalls: { key: string; messages: string; system: string }[];
let testProvider: typeof import("@/copilot/testProvider");

const envFor = (o: string, over: Record<string, string | undefined> = {}) => ({
  COPILOT_MODE: "hosted",
  STRATOVELL_PUBLIC_ORIGIN: o,
  DATABASE_URL: o === LOCAL ? "pglite:" : "postgres://synthetic@db.invalid/stratovell",
  STRATOVELL_CREDENTIAL_KEYS: RING,
  GITHUB_CLIENT_ID: "synthetic-client-id",
  GITHUB_CLIENT_SECRET: "synthetic-client-secret",
  ...over,
});

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (url === "https://github.com/login/oauth/access_token") return Response.json({ access_token: "gho_SYNTHETIC:code-a" });
  if (url === "https://api.github.com/user") return Response.json({ id: 101, login: "advisor-a", via: (init?.headers as Record<string, string>).authorization ? "token" : "none" });
  throw new Error(`unexpected fetch ${url}`);
}

function deps(): HostedDeps {
  return {
    env,
    now: () => T0,
    openSql: async () => sql,
    fetch: fakeFetch as typeof fetch,
    // The user's decrypted key reaches only this factory. The client records what would be sent to Anthropic and
    // answers with the deterministic test provider's own logic: no model and no network.
    // One stand-in per admitted run, as the server makes one client per run (the test provider keeps the brief it read).
    makeClient: (key: string): MessagesClient => {
      keysUsed.push(key);
      const inner = testProvider.createTestProvider();
      return {
        beta: {
          messages: {
            async create(params, options) {
              providerCalls.push({ key, messages: JSON.stringify(params.messages), system: JSON.stringify(params.system ?? "") });
              return inner.beta.messages.create(params, options) as Promise<Anthropic.Beta.BetaMessage>;
            },
          },
        },
      };
    },
  };
}

const post = (p: string, body: unknown, cookie?: string | null) =>
  new Request(origin + p, { method: "POST", headers: { "content-type": "application/json", origin, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const cookieOf = (res: Response, name: RegExp) => res.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => name.test(c.split("=")[0])) ?? null;
const join = (...c: (string | null | undefined)[]) => c.filter(Boolean).join("; ");

async function hostedHandlers() {
  return { ...(await import("@/server/hosted/hosted")), ...(await import("@/copilot/routeHandler")) };
}
async function signIn(): Promise<string> {
  const h = await hostedHandlers();
  const start = await h.handleSignInStart(new Request(`${origin}/api/auth/github/start`), deps());
  const state = new URL(start.headers.get("location")!).searchParams.get("state");
  const cb = await h.handleSignInCallback(new Request(`${origin}/api/auth/github/callback?code=code-a&state=${state}`, { headers: { cookie: cookieOf(start, /stratovell_oauth/)! } }), deps());
  expect(cb.status).toBe(303);
  return cookieOf(cb, /stratovell_auth$/)!;
}
async function connectKey(auth: string) {
  const h = await hostedHandlers();
  const res = await h.handleHostedConnection(post("/api/copilot/hosted/connection", { action: "save", key: KEY }, auth), deps());
  expect(res.status, await res.clone().text()).toBe(200);
}
async function startSession(auth: string): Promise<string> {
  const h = await hostedHandlers();
  const res = await h.handleHostedSession(post("/api/copilot/hosted/session", { action: "start", allowance: ALLOWANCE }, auth), deps());
  expect(res.status, await res.clone().text()).toBe(200);
  return cookieOf(res, /stratovell_live_session/)!;
}
async function status(cookie: string | null): Promise<HostedInfo> {
  const h = await hostedHandlers();
  const res = await h.handleCopilotGet(new Request(`${origin}/api/copilot`, { headers: cookie ? { cookie } : {} }), { ...h.defaultDeps(), env }, deps());
  return ((await res.json()) as { hosted: HostedInfo }).hosted;
}
/** The page's own request body for the allocation action, from the store as the advisor left it. */
async function allocationBody(runAs: "claude" | "test_provider" | "scripted_example", task: "allocation_proposal" | null = "allocation_proposal") {
  const { useAtlasStore } = await import("@/store/useStore");
  const { copilotRequest } = await import("@/copilot/request");
  return { ...copilotRequest(useAtlasStore.getState(), ""), question: ALLOCATION, runAs, ...(task ? { task } : {}) };
}
async function ask(body: unknown, cookie: string | null) {
  const h = await hostedHandlers();
  return h.handleCopilotPost(post("/api/copilot", body, cookie), { ...h.defaultDeps(), env }, deps());
}
type Result = import("@/copilot/agent").CopilotResult & { allocation?: import("@/copilot/tools").AllocationRunView; live?: { session?: { used: { runs: number; requests: number } } } };
const holdingsOf = (m: M) => JSON.stringify(store(m).holdings);

async function pdf(m: M, body: object, variant: "draft" | "final" = "final") {
  const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
  chromium.reset();
  const res = await POST(new Request(`${origin}/api/proposals/p1/generate-pdf?variant=${variant}`, { method: "POST", body: JSON.stringify({ ...body, timeZone: "UTC" }) }), { params: Promise.resolve({ id: "p1" }) });
  const failing = res.status === 200 ? [] : (((await res.json()) as { failing?: string[] }).failing ?? []);
  return { status: res.status, failing, html: chromium.html.join(""), bytes: res.status === 200 ? new Uint8Array(await res.arrayBuffer()) : null };
}
const workspaceBody = (m: M) => {
  const s = store(m);
  return { state: { client: s.client, advisor: s.advisor, accounts: s.accounts, holdings: s.holdings, recommendations: s.recommendations, sections: s.proposal.sections, disclosures: s.disclosures.filter((d) => s.proposal.disclosureIds.includes(d.id)), proposal: s.proposal, fxRates: s.fxRates, sourceDocuments: [], fxConfirmation: null, workingDraft: s.workingDraft, alternatives: s.alternatives } };
};

beforeEach(async () => {
  vi.resetModules();
  chromium.reset();
  db = new PGlite();
  sql = pgliteSql(db as never);
  await migrate(sql);
  origin = HTTPS;
  env = envFor(HTTPS);
  keysUsed = [];
  providerCalls = [];
  testProvider = await import("@/copilot/testProvider");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});
afterEach(async () => {
  vi.useRealTimers();
  await db.close();
});

describe("a signed-out visitor or a stopped session can't spend", () => {
  it("signed out: Prepare allocation proposal is refused (401) before any key or provider is touched; the labelled scripted example still runs, and never as allocation advice", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution");
    const before = holdingsOf(m);
    const info = await status(null);
    expect(info).toMatchObject({ available: true, user: null, session: null });

    const asClaude = await ask(await allocationBody("claude"), null);
    expect(asClaude.status).toBe(401);
    expect(await asClaude.json()).toMatchObject({ code: "sign_in_required" });

    const asScript = await ask(await allocationBody("scripted_example"), null);
    expect(asScript.status).toBe(409);
    expect(await asScript.json()).toMatchObject({ code: "task_unavailable", error: expect.stringMatching(/not the scripted demo\. Nothing ran\./) });

    const demo = await ask(await allocationBody("scripted_example", null), null);
    expect(demo.status).toBe(200);
    const d = (await demo.json()) as Result;
    expect(d.mode).toBe("demo");
    expect(d.allocation).toBeUndefined();
    expect(d.task).toBeUndefined();

    expect(keysUsed).toEqual([]);
    expect(providerCalls).toEqual([]);
    expect(holdingsOf(m)).toBe(before);
  });

  it("signed in with a key but no session, and after Stop: refused before the key is decrypted; nothing is counted", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution");
    const auth = await signIn();
    await connectKey(auth);

    const noSession = await ask(await allocationBody("claude"), auth);
    expect(noSession.status).toBe(403);
    expect(((await noSession.json()) as { code: string }).code).toMatch(/no_session|session/);

    const live = await startSession(auth);
    const h = await hostedHandlers();
    const stop = await h.handleHostedSession(post("/api/copilot/hosted/session", { action: "stop" }, join(auth, live)), deps());
    expect(stop.status).toBe(200);
    const stopped = await ask(await allocationBody("claude"), join(auth, live));
    expect(stopped.status).toBe(403);
    expect(((await stopped.json()) as { code: string }).code).toMatch(/stopped|session/);

    expect(keysUsed).toEqual([]);
    expect(providerCalls).toEqual([]);
    expect((await status(join(auth, live))).session?.used).toMatchObject({ runs: 0, requests: 0, committedUsd: 0 });
  });

  it("from another site: refused (403) before the body is read or anything is spent", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution");
    const auth = await signIn();
    await connectKey(auth);
    const live = await startSession(auth);
    const h = await hostedHandlers();
    const cross = new Request(origin + "/api/copilot", { method: "POST", headers: { "content-type": "application/json", origin: "https://elsewhere.invalid", cookie: join(auth, live) }, body: JSON.stringify(await allocationBody("claude")) });
    const res = await h.handleCopilotPost(cross, { ...h.defaultDeps(), env }, deps());
    expect(res.status).toBe(403);
    expect(keysUsed).toEqual([]);
    expect(providerCalls).toEqual([]);
  });
});

describe("a connected advisor: the explicit allocation task through the hosted gate", () => {
  async function connected() {
    const auth = await signIn();
    await connectKey(auth);
    return join(auth, await startSession(auth));
  }

  it("a proposed mix: the task reaches the agent through the gate as one metered run, with the user's own key; nothing is added or approved; private notes are never sent", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution", (s) => s.setClient({ advisorDiscoveryNotes: PRIVATE_NOTE }));
    const before = holdingsOf(m);
    const cookie = await connected();
    const res = await ask(await allocationBody("claude"), cookie);
    expect(res.status, await res.clone().text()).toBe(200);
    const r = (await res.json()) as Result;
    expect(r.task).toBe("allocation_proposal");
    expect(r.allocation?.outcome).toBe("propose");
    expect(r.allocation?.groups.length).toBeGreaterThan(0);
    expect(r.drafts.every((d) => !d.approvedByAdvisor && !d.includeInPdf && d.status === "needs_review")).toBe(true);
    // The live report is the user's own session, counted once.
    expect(r.live?.session?.used).toMatchObject({ runs: 1 });
    expect(keysUsed).toEqual([KEY]);
    expect(providerCalls.length).toBeGreaterThan(0);
    expect(providerCalls.every((c) => c.key === KEY)).toBe(true);
    // The explicit task instruction travelled with the run; the private discovery note never did.
    const sent = providerCalls.map((c) => c.messages + c.system).join("\n");
    expect(sent).toMatch(/propose_allocation/);
    expect(sent).not.toContain(PRIVATE_NOTE);
    // Preview only: the workspace is untouched until the advisor adds the drafts.
    expect(store(m).recommendations).toEqual([]);
    expect(holdingsOf(m)).toBe(before);
  });

  it("a justified hold: no trade is drafted, and the reason cites the reviewed brief", async () => {
    const m = await load();
    portfolio(m, "growth");
    const res = await ask(await allocationBody("claude"), await connected());
    expect(res.status).toBe(200);
    const r = (await res.json()) as Result;
    expect(r.allocation?.outcome).toBe("maintain");
    expect(r.allocation?.groups).toEqual([]);
    expect(r.drafts.filter((d) => d.relatedHoldingId)).toEqual([]);
    expect(JSON.stringify(r.allocation)).toMatch(/lossWillingness|Nothing in the reviewed brief calls for a change/);
  });

  it("a clarifying question when the brief is missing what decides the mix (ability to absorb losses not discussed): no mix, nothing drafted", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution", (s) => s.setDiscoveryNotDiscussed("lossAbility"));
    const res = await ask(await allocationBody("claude"), await connected());
    expect(res.status).toBe(200);
    const r = (await res.json()) as Result;
    expect(r.allocation?.outcome).toBe("ask");
    expect(r.allocation?.question?.text).toMatch(/Ability to absorb losses/);
    expect(r.allocation?.proposedWeights).toBeNull();
    expect(r.allocation?.addable).toBe(false);
    expect(r.drafts).toEqual([]);
  });

  it("the isolated test-provider configuration (local origin only) answers the same task, labelled as the test provider, never as Claude", async () => {
    origin = LOCAL;
    env = envFor(LOCAL, { COPILOT_LIVE_PROVIDER: "fake" });
    const m = await load();
    portfolio(m, "cash_and_caution");
    const cookie = await connected();
    expect((await status(cookie)).provider).toBe("fake");
    const asClaude = await ask(await allocationBody("claude"), cookie);
    expect(asClaude.status).toBe(409);
    const res = await ask(await allocationBody("test_provider"), cookie);
    expect(res.status).toBe(200);
    const r = (await res.json()) as Result;
    expect(r.allocation?.outcome).toBe("propose");
    expect(r.provider?.requestedModel).toMatch(/test/i);
    expect(r.answer).toMatch(/Test provider \(not a model\)/);
    expect(keysUsed).toEqual([]); // the test provider needs no key
  });
});

describe("a proposed mix, end to end: preview → explicit Add → approval → saved version → final PDF", () => {
  it("the original holdings survive, the final PDF carries the saved version's fingerprint, and a below-zero sale is refused with 422", async () => {
    origin = LOCAL;
    env = envFor(LOCAL, { COPILOT_LIVE_PROVIDER: "fake" });
    const m = await load();
    portfolio(m, "cash_and_caution");
    const original = holdingsOf(m);
    const auth = await signIn();
    const cookie = join(auth, await startSession(auth));

    // 1. Preview: the decision and its drafts come back; nothing is in the workspace yet.
    const res = await ask(await allocationBody("test_provider"), cookie);
    expect(res.status).toBe(200);
    const r = (await res.json()) as Result & { allocation: import("@/copilot/tools").AllocationRunView };
    expect(r.allocation.outcome).toBe("propose");
    expect(store(m).recommendations).toEqual([]);

    // 2. Explicit Add: the strategy and every group's legs, unapproved.
    const groupLegs = r.allocation.groups.flatMap((g) => g.legIds);
    const chosen = r.drafts.filter((d) => d.id === r.allocation.strategyDraftId || groupLegs.includes(d.id));
    const added = store(m).acceptAgentDrafts(chosen, r.context);
    expect(added, JSON.stringify(added)).toMatchObject({ ok: true });
    expect(store(m).recommendations.length).toBe(chosen.length);
    expect(store(m).recommendations.every((x) => !x.approvedByAdvisor && !x.includeInPdf)).toBe(true);
    expect(holdingsOf(m)).toBe(original);

    // 3. Advisor approval, then 4. the saved version.
    store(m).approveAllRecommendations(store(m).recommendations.map((x) => x.id));
    const v = store(m).approveVersion("Fictional approval of the proposed mix.");
    if (!v.ok) throw new Error(v.failing.join("; "));
    expect(store(m).snapshots.map((s: ApprovedSnapshot) => s.id)).toEqual([v.snapshot.id]);
    expect(holdingsOf(m)).toBe(original);

    // 5. The final PDF from the saved version, through the route's own gate: issued, with that version's fingerprint.
    const final = await pdf(m, { snapshot: JSON.parse(JSON.stringify(v.snapshot)) });
    expect(final.status, JSON.stringify(final.failing)).toBe(200);
    expect(textOf(final.html)).toContain(v.snapshot.fingerprint);
    expect(textOf(final.html)).not.toContain("Final PDF can't be issued from this version");
    expect(new TextDecoder().decode(final.bytes!.slice(0, 5))).toBe("%PDF-");
    expect(holdingsOf(m)).toBe(original);

    // The below-zero sale: a USD -400,000 rebalance of the USD 350,000 equity fund that would fund a bond purchase.
    store(m).startNewClient();
    portfolio(m, "cash_and_caution");
    const { newRecommendation } = await import("@/engines/recommendationAmounts");
    const leg = (id: string, type: Recommendation["type"], holdingId: string, amount: number): Recommendation => ({ ...newRecommendation("USD"), id, title: `Fictional ${type}`, type, relatedHoldingId: holdingId, relatedAccountId: ACC, rationale: "Fictional.", actionAmountUnit: "amount", actionAmount: amount });
    const oversale = [leg("rec_oversale", "rebalance", EQUITY, -400_000), leg("rec_funded_buy", "buy", BONDS, 400_000)];
    store(m).addDraftEdit(oversale);
    store(m).approveAllRecommendations(oversale.map((x) => x.id));
    const refused = store(m).approveVersion("Should be refused.");
    expect(refused.ok).toBe(false);
    const workspace = await pdf(m, workspaceBody(m));
    expect(workspace.status).toBe(422);
    expect(workspace.failing).toEqual(expect.arrayContaining(["Approved actions can be carried out as entered"]));
    expect(chromium.launches).toBe(0);
    // A version approved under the earlier rule (fixture approved by aa1c1c2's code) is refused too.
    const archived = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "allocation-aa1c1c2", "rebalance-oversale-funds-purchase.version.json"), "utf8")) as ApprovedSnapshot;
    const old = await pdf(m, { snapshot: archived });
    expect(old.status).toBe(422);
    expect(old.failing).toEqual(expect.arrayContaining(["Approved actions can be carried out as entered"]));
  });
});
