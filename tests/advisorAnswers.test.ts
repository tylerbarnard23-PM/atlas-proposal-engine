import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { migrate, pgliteSql, type Sql } from "@/server/hosted/db";
import type { ConnectorDeps } from "@/server/connector/connector";
import type { ShareEngagement } from "@/copilot/connectorMask";
import { load, store, type M } from "./support/allocationFixture";
import { AAPL, CASH_ID, LIVE_QUESTION, MSFT, NVDA, OKAFOR_ACC, VTI, okafor } from "./support/okaforFixture";

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

// Advisor UX phase 1 (finding 1 of the 4 December 2026 review): Claude's question answered where it is shown. The owner's
// live test, replayed on the fictional Okafor engagement: Claude asks whether Account 1 is taxable and what the cost
// basis is on Holdings 1–4; the advisor answers beside those rows (an answer they know, an unknown cost basis, and a
// fact already on file); the answer is saved to the account and holdings themselves and shared back through the same
// share, where Claude's own tools read it. Real consent, token, owner and MCP handlers on PGlite; no provider call.

const ORIGIN = "https://stratovell.test";
const CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback";
const RING = `k1:${Buffer.alloc(32, 5).toString("base64")}`;
const T0 = new Date("2026-12-04T15:00:00Z");
const env = { STRATOVELL_CONNECTOR: "1", STRATOVELL_PUBLIC_ORIGIN: ORIGIN, DATABASE_URL: "postgres://synthetic@db.invalid/stratovell", STRATOVELL_CREDENTIAL_KEYS: RING };

let db: PGlite;
let sql: Sql;
const deps = (): ConnectorDeps => ({ env, now: () => T0, openSql: async () => sql });
const C = () => import("@/server/connector/connector");
type Result = import("@/copilot/agent").CopilotResult;

async function build(m: M, salt?: string) {
  const { copilotRequest } = await import("@/copilot/request");
  const { connectorShare, connectorPreview } = await import("@/copilot/connectorInputs");
  const { newShareSalt, shareEngagement } = await import("@/copilot/connectorMask");
  const r = copilotRequest(store(m), "");
  const s = salt ?? newShareSalt();
  const { inputs, map } = connectorShare(r.snapshot, { salt: s });
  return { salt: s, inputs, map: map!, preview: connectorPreview(inputs), body: { inputs, engagement: shareEngagement(r.context, s, false), from_sample: false, share_salt: s }, request: r };
}
async function share(m: M) {
  const c = await C();
  const key = randomBytes(32).toString("base64url");
  const reg = await c.handleRegister(new Request(`${ORIGIN}/api/oauth/register`, { method: "POST", body: JSON.stringify({ client_name: "Claude", redirect_uris: [CLAUDE_CB] }) }), deps());
  const clientId = ((await reg.json()) as { client_id: string }).client_id;
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const b = await build(m);
  const res = await c.handleAuthorizeDecision(
    new Request(`${ORIGIN}/api/oauth/authorize`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ client_id: clientId, redirect_uri: CLAUDE_CB, code_challenge: challenge, code_challenge_method: "S256", decision: "approve", owner_key: key, ...b.body }) }),
    deps()
  );
  expect(res.status, await res.clone().text()).toBe(200);
  const { redirect, grantId } = (await res.json()) as { redirect: string; grantId: string };
  const t = await c.handleToken(new Request(`${ORIGIN}/api/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(redirect).searchParams.get("code")!, code_verifier: verifier, client_id: clientId, redirect_uri: CLAUDE_CB }).toString() }), deps());
  return { grantId, key, salt: b.salt, shared: b, token: ((await t.json()) as { access_token: string }).access_token };
}
let rpc = 0;
async function call(token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await (await C()).handleMcp(new Request(`${ORIGIN}/api/mcp`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method: "tools/call", params: { name, arguments: args } }) }), deps());
  const body = (await res.json()) as { result: { content: { text: string }[]; isError: boolean } };
  return { text: body.result.content[0].text, isError: body.result.isError };
}
const json = async (token: string, name: string, args: Record<string, unknown> = {}) => JSON.parse((await call(token, name, args)).text) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
async function owner(body: Record<string, unknown>) {
  const res = await (await C()).handleOwner(new Request(`${ORIGIN}/api/connector`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }), deps());
  return { status: res.status, body: (await res.json()) as { result?: Result | null; engagement?: ShareEngagement; updated?: boolean; error?: string } };
}
/** Claude's ask_question, as in the owner's live test. */
async function ask(token: string, text = LIVE_QUESTION) {
  await call(token, "get_portfolio_overview");
  await call(token, "get_scope_overview");
  const r = await call(token, "propose_allocation", { outcome: "ask_question", headline: "A question before proposing a mix", rationale: "The tax treatment and embedded gains decide how much can be moved without a tax cost.", question: { text, decides: "Whether to rebalance by selling the concentrated positions or by directing new money." } });
  expect(r.isError, r.text).toBe(false);
}
/** The returned draft in this workspace's terms, as Stratovell AI maps it back. */
async function returned(m: M, s: { key: string; grantId: string }) {
  const o = await owner({ action: "draft", owner_key: s.key, grant_id: s.grantId });
  const { unmaskShareResult } = await import("@/copilot/connectorMask");
  const { copilotRequest } = await import("@/copilot/request");
  const r = unmaskShareResult(o.body.result!, o.body.engagement!, copilotRequest(store(m), "").snapshot);
  if (!r.ok) throw new Error(r.error);
  return r.result as Result & { allocation: import("@/copilot/tools").AllocationRunView };
}

beforeEach(async () => {
  vi.resetModules();
  db = new PGlite();
  sql = pgliteSql(db as never);
  await migrate(sql);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});
afterEach(async () => {
  vi.useRealTimers();
  await db.close();
});

describe("the owner's live question on the Okafor engagement, answered where it is shown", () => {
  it("shows the named account and holdings, takes a known answer, an unknown cost basis and keeps a fact on file, then shares the answer through the same share", async () => {
    const m = await load();
    // A fact already on file before anything is shared: Microsoft's cost basis, entered on Accounts & Assets.
    okafor(m, (s) => m.useAtlasStore.setState({ holdings: s.holdings.map((h) => (h.id === MSFT ? { ...h, costBasis: 402_000 } : h)) }));
    const s = await share(m);

    // Nothing is inferred from "brokerage": before the advisor answers, Claude reads the tax treatment as not recorded.
    const before = await json(s.token, "get_scope_overview");
    expect(before.scope_accounts).toEqual([expect.objectContaining({ name: "Account 1", tax_treatment: "not_recorded" })]);
    expect(JSON.stringify(s.shared.inputs.accounts)).not.toMatch(/taxTreatment|Okafor|Harborview|4417/);

    await ask(s.token);
    const r = await returned(m, s);
    const q = r.allocation.question!;
    expect(r.allocation.outcome).toBe("ask");
    // The question names Account 1 and Holdings 1–4; the range is read for the card, while its text stays as written.
    expect(q.about).toEqual({ accountIds: [OKAFOR_ACC], holdingIds: [AAPL, NVDA, MSFT, VTI] });
    expect(q.text).toContain("Holdings 1–4");
    expect(q.text).toContain("Okafor Joint Brokerage");
    expect(r.unresolvedReferences).toEqual(["Holdings 1–4"]);

    // The card's rows: the account, and the four holdings with what is on file.
    const { questionRows } = await import("@/copilot/questionFacts");
    const { costBasisStatus, taxTreatmentStatus } = await import("@/engines/taxFacts");
    const rows = () => questionRows(q.text, q.about, store(m), r.context.scopeAccountIds);
    expect(rows().kinds).toEqual(["account_tax_treatment", "cost_basis"]);
    expect(rows().named).toBe(true);
    expect(rows().accounts.map((a) => a.id)).toEqual([OKAFOR_ACC]);
    expect(rows().holdings.map((h) => h.id)).toEqual([AAPL, NVDA, MSFT, VTI]);
    expect(rows().holdings.map((h) => costBasisStatus(h).status)).toEqual(["not_recorded", "not_recorded", "recorded", "not_recorded"]);
    expect(taxTreatmentStatus(rows().accounts[0]).status).toBe("not_recorded");

    // The advisor answers: taxable (known); Apple's basis (known); NVIDIA's basis unknown; Microsoft's stays on file.
    store(m).recordAccountTaxTreatment(OKAFOR_ACC, "taxable");
    expect(store(m).recordHoldingCostBasis(AAPL, 312_500)).toBe(true);
    expect(store(m).recordHoldingCostBasis(NVDA, "unknown")).toBe(true);
    expect(rows().holdings.map((h) => costBasisStatus(h).status)).toEqual(["recorded", "unknown", "recorded", "not_recorded"]);
    // Saved to the records themselves: Accounts & Assets and every later share read these same values.
    const acc = store(m).accounts.find((a) => a.id === OKAFOR_ACC)!;
    expect(acc.taxTreatment).toEqual({ value: "taxable", reviewedAt: T0.toISOString() });
    expect(acc.type).toBe("brokerage");
    expect(store(m).holdings.find((h) => h.id === AAPL)!.costBasis).toBe(312_500);
    expect(store(m).holdings.find((h) => h.id === NVDA)!.costBasisUnknown).toEqual({ recordedAt: T0.toISOString() });
    expect(store(m).holdings.find((h) => h.id === MSFT)!.costBasis).toBe(402_000);

    // Answering changed the engagement, so the draft is stale and the answer goes back through the same share.
    const { copilotRequest } = await import("@/copilot/request");
    expect(copilotRequest(store(m), "").context.inputRevision).not.toBe(r.context.inputRevision);
    const update = await build(m, s.salt);
    // What will be shared, as the update preview lists it: the values and labels only.
    expect(update.preview.taxFacts).toEqual([
      { label: "Account 1", fact: "Tax treatment", value: "Taxable" },
      { label: "Holding 1", fact: "Cost basis", value: "USD 312,500" },
      { label: "Holding 2", fact: "Cost basis", value: "Unknown (you recorded that it isn't known)" },
      { label: "Holding 3", fact: "Cost basis", value: "USD 402,000" },
    ]);
    expect(update.inputs.accounts[0]).toMatchObject({ name: "Account 1", type: "brokerage", taxTreatment: { value: "taxable", reviewedAt: T0.toISOString() } });
    expect(Object.keys((update.inputs.accounts[0] as { taxTreatment: object }).taxTreatment).sort()).toEqual(["reviewedAt", "value"]);
    expect(JSON.stringify(update.inputs)).not.toMatch(/Okafor|Harborview|4417|Apple|NVIDIA/);
    const sent = await owner({ action: "update", owner_key: s.key, grant_id: s.grantId, ...update.body });
    expect(sent.status, sent.body.error).toBe(200);

    // Claude's own tools now read the answers: no second copy, no retyping.
    const after = await json(s.token, "get_scope_overview");
    expect(after.scope_accounts).toEqual([expect.objectContaining({ name: "Account 1", tax_treatment: "taxable" })]);
    const basis = Object.fromEntries((after.positions as { name: string; cost_basis_status: string; cost_basis: number | null }[]).map((p) => [p.name, [p.cost_basis_status, p.cost_basis]]));
    expect(basis["Holding 1"]).toEqual(["recorded", 312_500]);
    expect(basis["Holding 2"]).toEqual(["unknown", null]);
    expect(basis["Holding 3"]).toEqual(["recorded", 402_000]);
    expect(basis["Holding 4"]).toEqual(["not_recorded", null]);
    expect(after.tax_facts_note).toMatch(/never inferred/i);
    const h2 = await json(s.token, "get_holding", { holding_id: update.inputs.holdings[1].id });
    expect(h2).toMatchObject({ cost_basis_status: "unknown", account_tax_treatment: "taxable" });
  });

  it("an answer Claude asks for that is already on file is shown as on file, and needs nothing typed", async () => {
    const m = await load();
    okafor(m, (s) => {
      s.recordAccountTaxTreatment(OKAFOR_ACC, "tax_deferred");
      m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.id === AAPL ? { ...h, costBasis: 500_000 } : h)) });
    });
    const s = await share(m);
    expect((await json(s.token, "get_scope_overview")).scope_accounts[0].tax_treatment).toBe("tax_deferred");
    await ask(s.token, "Is Account 1 taxable, and what is the cost basis of Holding 1?");
    const r = await returned(m, s);
    const { questionRows } = await import("@/copilot/questionFacts");
    const { costBasisStatus, taxTreatmentStatus } = await import("@/engines/taxFacts");
    const rows = questionRows(r.allocation.question!.text, r.allocation.question!.about, store(m), r.context.scopeAccountIds);
    expect(rows.holdings.map((h) => h.id)).toEqual([AAPL]);
    expect(taxTreatmentStatus(rows.accounts[0])).toMatchObject({ status: "recorded", value: "tax_deferred" });
    expect(costBasisStatus(rows.holdings[0])).toMatchObject({ status: "recorded", amount: 500_000, currency: "USD" });
    // Nothing changed, so the draft isn't stale: the facts were already in what was shared.
    const { copilotRequest } = await import("@/copilot/request");
    expect(copilotRequest(store(m), "").context.inputRevision).toBe(r.context.inputRevision);
  });

  it("a question naming no account or holding shows everything in scope it could be about, never cash", async () => {
    const m = await load();
    okafor(m);
    const s = await share(m);
    await ask(s.token, "What are the unrealized gains across the portfolio, and is this account taxable?");
    const r = await returned(m, s);
    expect(r.allocation.question!.about).toEqual({ accountIds: [], holdingIds: [] });
    const { questionRows } = await import("@/copilot/questionFacts");
    const rows = questionRows(r.allocation.question!.text, r.allocation.question!.about, store(m), r.context.scopeAccountIds);
    expect(rows.named).toBe(false);
    expect(rows.accounts.map((a) => a.id)).toEqual([OKAFOR_ACC]);
    expect(rows.holdings).toHaveLength(7);
    expect(rows.holdings.map((h) => h.id)).not.toContain(CASH_ID);
  });
});

describe("the records behind the answers", () => {
  it("an unknown cost basis and an amount replace each other; invalid amounts change nothing", async () => {
    const m = await load();
    okafor(m);
    expect(store(m).recordHoldingCostBasis(VTI, "unknown")).toBe(true);
    let h = store(m).holdings.find((x) => x.id === VTI)!;
    expect(h.costBasis).toBeUndefined();
    expect(h.costBasisUnknown).toEqual({ recordedAt: T0.toISOString() });
    expect(store(m).recordHoldingCostBasis(VTI, 410_000)).toBe(true);
    h = store(m).holdings.find((x) => x.id === VTI)!;
    expect(h.costBasis).toBe(410_000);
    expect(h.costBasisUnknown).toBeUndefined();
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) expect(store(m).recordHoldingCostBasis(VTI, bad)).toBe(false);
    expect(store(m).recordHoldingCostBasis("h_not_here", 1)).toBe(false);
    expect(store(m).holdings.find((x) => x.id === VTI)!.costBasis).toBe(410_000);
  });

  it("the data-quality flag says when the advisor recorded the cost basis as unknown", async () => {
    const m = await load();
    okafor(m);
    store(m).recordHoldingCostBasis(NVDA, "unknown");
    const { evaluateHoldingQuality } = await import("@/engines/dataQualityEngine");
    const msg = (id: string) => evaluateHoldingQuality(store(m).holdings.find((x) => x.id === id)!).find((i) => i.code === "MISSING_COST_BASIS")?.message;
    expect(msg(NVDA)).toBe("Cost basis recorded as unknown by the advisor.");
    expect(msg(AAPL)).toBe("Cost basis not provided.");
  });

  it("tax treatment and an unknown cost basis survive a backup round trip, and a v10 backup can't carry them", async () => {
    const m = await load();
    okafor(m);
    store(m).recordAccountTaxTreatment(OKAFOR_ACC, "tax_exempt");
    store(m).recordHoldingCostBasis(NVDA, "unknown");
    const ids = { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) };
    const text = m.serializeBackup(m.createBackup(store(m), T0));
    const parsed = m.parseBackup(text, ids);
    expect(parsed.ok, parsed.ok ? "" : parsed.errors.join("; ")).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.backup.engagement.accounts[0].taxTreatment).toEqual({ value: "tax_exempt", reviewedAt: T0.toISOString() });
    expect(parsed.backup.engagement.holdings.find((h) => h.id === NVDA)!.costBasisUnknown).toEqual({ recordedAt: T0.toISOString() });
    const bad = JSON.parse(text);
    bad.engagement.accounts[0].taxTreatment = { value: "probably_taxable", reviewedAt: T0.toISOString() };
    expect(m.parseBackup(JSON.stringify(bad), ids).ok).toBe(false);
  });
});

describe("reading Claude's question", () => {
  it("names the facts it asks about and the labels it names, lists and ranges included", async () => {
    const { questionFactKinds } = await import("@/copilot/questionFacts");
    const { referencedLabels } = await import("@/copilot/shareReferences");
    expect(questionFactKinds(LIVE_QUESTION)).toEqual(["account_tax_treatment", "cost_basis"]);
    expect(questionFactKinds("Is this held in an IRA?")).toEqual(["account_tax_treatment"]);
    expect(questionFactKinds("What did they pay for Holding 2?")).toEqual([]);
    expect(questionFactKinds("When does the client need the withdrawal?")).toEqual([]);
    expect(referencedLabels(LIVE_QUESTION)).toEqual({ Account: [1], Holding: [1, 2, 3, 4] });
    expect(referencedLabels("Holdings 2, 5 and 7, and Account 1")).toEqual({ Account: [1], Holding: [2, 5, 7] });
    expect(referencedLabels("Holdings 1 to 3 or Holding 8")).toEqual({ Account: [], Holding: [1, 2, 3, 8] });
    expect(referencedLabels("holding 3 positions, Holdings 1.5 and 4%")).toEqual({ Account: [], Holding: [] });
    expect(referencedLabels("Holdings 4–1")).toEqual({ Account: [], Holding: [] });
  });

  it("matches a question in this workspace's own names (a run on this page), never a short word", async () => {
    const m = await load();
    okafor(m);
    const { aboutByName } = await import("@/copilot/questionFacts");
    const s = store(m);
    expect(aboutByName("What is the cost basis of Apple Inc. and VTI in the Okafor Joint Brokerage?", s.accounts, s.holdings)).toEqual({ accountIds: [OKAFOR_ACC], holdingIds: [AAPL, VTI] });
    expect(aboutByName("Is it an ira or held in cash?", s.accounts, s.holdings)).toEqual({ accountIds: [], holdingIds: [] });
  });
});

describe("the page around the answer", () => {
  it("the primary step: answer on the card, then share the answer through Use in Claude (or prepare again here)", async () => {
    const { afterResultStep } = await import("@/components/copilot/proposalStep");
    expect(afterResultStep({ question: { text: LIVE_QUESTION, viaConnector: true, answerHere: true } })).toMatchObject({ key: "answer", label: "Answer the question" });
    expect(afterResultStep({ question: { text: LIVE_QUESTION, viaConnector: true, answerHere: true } })!.note).toMatch(/beside the accounts and holdings it names below, or choose Unknown/);
    expect(afterResultStep({ question: { text: LIVE_QUESTION, viaConnector: true, answerHere: true, answered: true } })).toMatchObject({ key: "share_answer", label: "Share answer with Claude" });
    // A question about the brief still leads to Client objectives, as before.
    expect(afterResultStep({ question: { text: "How much will they withdraw?", viaConnector: true } })!.note).toMatch(/Record it in Client objectives/);
  });

  it("the badge describes the connector, never \"Claude is not connected\" while a share is live", async () => {
    const { connectorBadge } = await import("@/components/copilot/proposalStep");
    expect(connectorBadge(null, false).label).toBe("Use in Claude · checking");
    expect(connectorBadge(null, true)).toMatchObject({ label: "Use in Claude · not shared yet", tone: "gold" });
    expect(connectorBadge({ hasDraft: false }, true)).toMatchObject({ label: "Claude connected · engagement shared", tone: "positive" });
    expect(connectorBadge({ hasDraft: true }, true)).toMatchObject({ label: "Claude connected · draft to review", tone: "positive" });
    for (const s of [null, { hasDraft: false }, { hasDraft: true }]) expect(connectorBadge(s, true).label).not.toMatch(/not connected|Scripted/);
  });

  it("holdings read from the Okafor statement show the statement as their source, with its date; the stored price type is unchanged", async () => {
    const m = await load();
    okafor(m);
    const { holdingSourceLabel } = await import("@/components/ui/SourceTag");
    for (const h of store(m).holdings) {
      expect(holdingSourceLabel(h)).toEqual({ kind: "statement", label: "Statement · Nov 30, 2026", asOf: "Nov 30, 2026" });
      expect(h.quoteType).toBe("manual");
    }
    expect(holdingSourceLabel({ quoteType: "manual", valuationSource: { kind: "advisor_entered" } })).toEqual({ kind: "quote", type: "manual" });
    expect(holdingSourceLabel({ quoteType: "eod", valuationSource: { kind: "statement", asOf: "2026-11-30" } })).toEqual({ kind: "quote", type: "eod" });
    expect(holdingSourceLabel({ quoteType: undefined, valuationSource: { kind: "statement" } })).toEqual({ kind: "statement", label: "Statement", asOf: null });
  });
});
