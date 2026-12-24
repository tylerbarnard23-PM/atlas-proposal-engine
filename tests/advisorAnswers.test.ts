import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { migrate, pgliteSql, type Sql } from "@/server/hosted/db";
import type { ConnectorDeps } from "@/server/connector/connector";
import type { ShareEngagement } from "@/copilot/connectorMask";
import * as React from "react";
import { ACC, CASH, EQUITY, NOW, account, holding, load, portfolio, prepare, store, textOf, type M, approveAndShow } from "./support/allocationFixture";
import { AAPL, CASH_ID, LIVE_QUESTION, MSFT, NVDA, OKAFOR_ACC, VTI, okafor } from "./support/okaforFixture";
import { shareRevisionIn } from "./support/shareRevision";

// The revision contract: every owner update names the revision it was based on and its request key.
const newKey = () => `upd_${randomBytes(12).toString("hex")}`;

vi.mock("puppeteer-core", async () => (await import("./support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("./support/fakeChromium")).chromiumPathModule);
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
// What must never reach a share: the fictional client's names, custodian, account number and security names.
// The account number is checked as the number itself, not as any four digits inside a masked id.
const ACCOUNT_NUMBER = /(?<![0-9a-f])4417(?![0-9a-f])/;
const NAMED_IN_ACCOUNTS = new RegExp(`taxTreatment|Okafor|Harborview|${ACCOUNT_NUMBER.source}`);
const NAMED = new RegExp(`Okafor|Harborview|${ACCOUNT_NUMBER.source}|Apple|NVIDIA`);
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
  return { text: body.result.content[0].text, all: body.result.content.map((x) => x.text).join("\n"), isError: body.result.isError };
}
const json = async (token: string, name: string, args: Record<string, unknown> = {}) => JSON.parse((await call(token, name, args)).text) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
async function owner(body: Record<string, unknown>) {
  const res = await (await C()).handleOwner(new Request(`${ORIGIN}/api/connector`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }), deps());
  return { status: res.status, body: (await res.json()) as { result?: Result | null; engagement?: ShareEngagement; index?: import("@/copilot/connectorInputs").ShareIndex; updated?: boolean; error?: string } };
}
/** Claude's ask_question, as in the owner's live test. */
async function ask(token: string, text = LIVE_QUESTION) {
  await call(token, "get_portfolio_overview");
  const scope = await call(token, "get_scope_overview");
  const r = await call(token, "propose_allocation", { share_revision: shareRevisionIn(scope.all), outcome: "ask_question", headline: "A question before proposing a mix", rationale: "The tax treatment and embedded gains decide how much can be moved without a tax cost.", question: { text, decides: "Whether to rebalance by selling the concentrated positions or by directing new money." } });
  expect(r.isError, r.text).toBe(false);
}
/** The returned draft in this workspace's terms, as Stratovell AI maps it back (with the share's own index, as the page does). */
async function returned(m: M, s: { key: string; grantId: string }, opts: { withoutIndex?: boolean } = {}) {
  const o = await owner({ action: "draft", owner_key: s.key, grant_id: s.grantId });
  const { unmaskShareResult } = await import("@/copilot/connectorMask");
  const { copilotRequest } = await import("@/copilot/request");
  expect(o.body.index).toBeDefined();
  const r = unmaskShareResult(o.body.result!, o.body.engagement!, copilotRequest(store(m), "").snapshot, opts.withoutIndex ? null : o.body.index);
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
    expect(JSON.stringify(s.shared.inputs.accounts)).not.toMatch(NAMED_IN_ACCOUNTS);

    await ask(s.token);
    const r = await returned(m, s);
    const q = r.allocation.question!;
    expect(r.allocation.outcome).toBe("ask");
    // The question names Account 1 and Holdings 1–4; the range is read for the card, while its text stays as written.
    expect(q.about).toMatchObject({ accountIds: [OKAFOR_ACC], holdingIds: [AAPL, NVDA, MSFT, VTI] });
    expect(q.about!.unresolved).toBeUndefined();
    // What Claude had when it asked: nothing recorded, except Microsoft's basis on file.
    expect(q.about!.factsWhenAsked).toMatchObject({ [OKAFOR_ACC]: null, [AAPL]: null, [MSFT]: "USD 402000.00" });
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
    // The answers are what changed from what Claude had: Microsoft's basis, on file all along, isn't one of them.
    const { answeredRows } = await import("@/copilot/questionFacts");
    expect(answeredRows(rows(), q.about!.factsWhenAsked).map((a) => a.id)).toEqual([OKAFOR_ACC, AAPL, NVDA]);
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
    expect(JSON.stringify(update.inputs)).not.toMatch(NAMED);
    const sent = await owner({ action: "update", owner_key: s.key, grant_id: s.grantId, ...update.body, base_revision: 1, idempotency_key: newKey() });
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
    expect(r.allocation.question!.about).toMatchObject({ accountIds: [], holdingIds: [] });
    expect(r.allocation.question!.about!.unresolved).toBeUndefined();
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
    const { questionReferences } = await import("@/copilot/shareReferences");
    expect(questionFactKinds(LIVE_QUESTION)).toEqual(["account_tax_treatment", "cost_basis"]);
    expect(questionFactKinds("Is Account 1 tax-deferred?")).toEqual(["account_tax_treatment"]);
    expect(questionFactKinds("What did they pay for Holding 2?")).toEqual([]);
    expect(questionFactKinds("When does the client need the withdrawal?")).toEqual([]);
    const refs = (t: string) => questionReferences(t).map((r) => [r.written, r.family, r.numbers, r.clear]);
    expect(refs(LIVE_QUESTION)).toEqual([["Account 1", "Account", [1], true], ["Holdings 1–4", "Holding", [1, 2, 3, 4], true]]);
    expect(refs("Holdings 2, 5 and 7, and Account 1")).toEqual([["Holdings 2, 5 and 7", "Holding", [2, 5, 7], true], ["Account 1", "Account", [1], true]]);
    expect(refs("Holdings 1 to 3 or Holding 8")).toEqual([["Holdings 1 to 3", "Holding", [1, 2, 3], true], ["Holding 8", "Holding", [8], true]]);
    // Codex's review of 54743d3 (finding 1): what can't be read whole is reported as unclear, never skipped.
    expect(refs("Holdings 1.5 and 4%")).toEqual([["Holdings 1.5 and 4%", "Holding", [], false]]);
    expect(refs("Holdings 4–1")).toEqual([["Holdings 4–1", "Holding", [], false]]);
    expect(refs("the basis on holding 3")).toEqual([["holding 3", "Holding", [3], true]]);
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
    expect(afterResultStep({ question: { text: LIVE_QUESTION, viaConnector: true, answerHere: true, answered: true } })).toMatchObject({ key: "share", label: null });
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

// Codex's review of 54743d3: one regression group per finding, on the fictional Okafor engagement (and the fictional
// allocation portfolio for the strategy and the PDF). Real consent, owner and MCP handlers on PGlite; no provider call.
describe("Codex's review of 54743d3", () => {
  /** The Okafor engagement with its first four holdings only, as in Codex's check. */
  const four = (m: M) => okafor(m, () => m.useAtlasStore.setState({ holdings: store(m).holdings.slice(0, 4) }));
  const rowsOf = async (m: M, r: Awaited<ReturnType<typeof returned>>) => (await import("@/copilot/questionFacts")).questionRows(r.allocation.question!.text, r.allocation.question!.about, store(m), r.context.scopeAccountIds);

  describe("finding 1: a question's references are resolved against the original share, never guessed", () => {
    it("\u201cWhat is the cost basis of Holding 99?\u201d names a holding that wasn't shared: no rows, and the card names it", async () => {
      const m = await load();
      four(m);
      const s = await share(m);
      await ask(s.token, "What is the cost basis of Holding 99?");
      const r = await returned(m, s);
      expect(r.allocation.question!.about!.unresolved).toEqual([{ written: "Holding 99", missing: ["Holding 99"] }]);
      const rows = await rowsOf(m, r);
      expect([rows.accounts.length, rows.holdings.length]).toEqual([0, 0]);
      const { clarification } = await import("@/copilot/questionFacts");
      expect(clarification(rows.unresolved)).toBe("Claude's question names \u201cHolding 99\u201d, and Holding 99 wasn't in what you shared, so nothing is offered to edit here until it's clear.");
    });

    it("\u201cHoldings 2 and 99\u201d withholds every edit (NVIDIA included) instead of dropping 99", async () => {
      const m = await load();
      four(m);
      const s = await share(m);
      await ask(s.token, "What is the cost basis of Holdings 2 and 99?");
      const r = await returned(m, s);
      expect(r.allocation.question!.about).toMatchObject({ holdingIds: [], unresolved: [{ written: "Holdings 2 and 99", missing: ["Holding 99"] }] });
      const rows = await rowsOf(m, r);
      expect(rows.holdings).toEqual([]);
      expect(rows.unresolved).toHaveLength(1);
      // A phrase that can't be read whole is clarified too, not skipped.
      const { questionRows } = await import("@/copilot/questionFacts");
      expect(questionRows("What is the cost basis of Holdings 1.5?", { accountIds: [], holdingIds: [], unresolved: [{ written: "Holdings 1.5", missing: [] }] }, store(m), [OKAFOR_ACC]).holdings).toEqual([]);
      // A run on this page has no share to resolve a label against, so a labelled question is clarified as well.
      expect(questionRows("What is the cost basis of Holding 2?", { accountIds: [], holdingIds: [] }, store(m), [OKAFOR_ACC])).toMatchObject({ holdings: [], unresolved: [{ written: "Holding 2", missing: [] }] });
    });

    it("reopening a share after the holdings are reordered still reads Holding 2 as NVIDIA, the holding shared as Holding 2", async () => {
      const m = await load();
      four(m);
      const s = await share(m);
      await ask(s.token, "What is the cost basis of Holding 2?");
      // The advisor reorders the holdings after sharing: by today's order, Holding 2 would be Microsoft.
      m.useAtlasStore.setState({ holdings: [...store(m).holdings].reverse() });
      const r = await returned(m, s);
      expect(r.allocation.question!.about).toMatchObject({ accountIds: [], holdingIds: [NVDA] });
      expect(r.allocation.question!.text).toBe("What is the cost basis of NVIDIA Corporation?");
      expect((await rowsOf(m, r)).holdings.map((h) => h.id)).toEqual([NVDA]);
      // Without the share's index (the old behaviour), the same reopening would have picked the wrong holding.
      const old = await returned(m, s, { withoutIndex: true });
      expect(old.allocation.question!.text).toBe("What is the cost basis of Microsoft Corporation?");
    });

    it("\u201cHolding #2\u201d is Holding 2, and \u201cHolding #2 and Holding 4\u201d is both, resolved by the share", async () => {
      const m = await load();
      four(m);
      const s = await share(m);
      await ask(s.token, "What is the cost basis of Holding #2?");
      let r = await returned(m, s);
      expect(r.allocation.question!.about).toMatchObject({ accountIds: [], holdingIds: [NVDA] });
      expect(r.allocation.question!.about!.unresolved).toBeUndefined();
      expect(r.allocation.question!.text).toBe("What is the cost basis of NVIDIA Corporation?");
      expect((await rowsOf(m, r)).holdings.map((h) => h.id)).toEqual([NVDA]);
      // A second share (one decision per share) for the list in Codex's check.
      const s2 = await share(m);
      await ask(s2.token, "What is the cost basis of Holding #2 and Holding 4?");
      r = await returned(m, s2);
      expect(r.allocation.question!.about).toMatchObject({ holdingIds: [NVDA, VTI] });
      expect(r.allocation.question!.about!.unresolved).toBeUndefined();
      const rows = await rowsOf(m, r);
      expect([rows.named, rows.holdings.map((h) => h.id)]).toEqual([true, [NVDA, VTI]]);
    });

    it("an unresolvable numbered reference (\u201cposition 3\u201d, \u201c#3\u201d, \u201cHolding #9\u201d) withholds every row; a general question still shows all holdings", async () => {
      const m = await load();
      four(m);
      const { clarification, questionRows } = await import("@/copilot/questionFacts");
      for (const [text, unresolved] of [
        ["What is the cost basis of position 3?", [{ written: "position 3", missing: [] }]],
        ["What is the cost basis of #3 and Holding 1?", [{ written: "#3", missing: [] }]],
        ["What is the cost basis of Holding #9?", [{ written: "Holding #9", missing: ["Holding 9"] }]],
      ] as const) {
        const s = await share(m);
        await ask(s.token, text);
        const r = await returned(m, s);
        expect(r.allocation.question!.about!.unresolved, text).toEqual(unresolved);
        const rows = await rowsOf(m, r);
        expect([rows.accounts.length, rows.holdings.length], text).toEqual([0, 0]);
        expect(clarification(rows.unresolved)).toContain(`\u201c${unresolved[0].written}\u201d`);
      }
      // A genuinely general question, numbers and all, still shows every holding in scope.
      const s = await share(m);
      await ask(s.token, "What are the unrealized gains across the portfolio before the $500,000 move in 2027?");
      const r = await returned(m, s);
      const rows = await rowsOf(m, r);
      expect([rows.named, rows.unresolved, rows.holdings.map((h) => h.id)]).toEqual([false, [], [AAPL, NVDA, MSFT, VTI]]);
      // A run on this page: a numbered reference it can't resolve is clarified too.
      expect(questionRows("What is the cost basis of lot 2?", { accountIds: [], holdingIds: [] }, store(m), [OKAFOR_ACC]).unresolved).toEqual([{ written: "lot 2", missing: [] }]);
    });

    it("the share's index holds share-scoped IDs, labels and the facts as shared, nothing identifying", async () => {
      const m = await load();
      four(m);
      const s = await share(m);
      const o = await owner({ action: "draft", owner_key: s.key, grant_id: s.grantId });
      expect(o.body.index!.holdings.map((h) => h.label)).toEqual(["Holding 1", "Holding 2", "Holding 3", "Holding 4"]);
      expect(o.body.index!.holdings.every((h) => /^h_[0-9a-f]{16}$/.test(h.id))).toBe(true);
      expect(JSON.stringify(o.body.index)).not.toMatch(/Okafor|Harborview|Apple|NVIDIA|h_okafor|acc_okafor/);
      // Another browser's key reads nothing.
      expect((await owner({ action: "draft", owner_key: randomBytes(32).toString("base64url"), grant_id: s.grantId })).status).toBe(404);
    });
  });

  describe("finding 2: a strategy needs re-review when an in-scope tax fact changes", () => {
    async function approvedHold(m: M) {
      const r = await prepare(m);
      store(m).acceptAgentDrafts(r.drafts, r.context);
      approveAndShow(m, store(m).recommendations.map((x) => x.id));
      const v1 = store(m).approveVersion("Fictional first version.");
      if (!v1.ok) throw new Error(v1.failing.join("; "));
      return { id: r.allocation.strategyDraftId!, v1: v1.snapshot };
    }
    const blocked = (m: M) => {
      expect(store(m).approveVersion("Should need a re-review.").ok).toBe(false);
      return m.workspaceReadiness(store(m) as never, NOW).find((c) => c.code === "allocation_current")!;
    };

    it("correcting the account's tax treatment after a strategy was added blocks a new version until re-review; version 1 and its reprint are kept", async () => {
      const m = await load();
      portfolio(m, "growth");
      const { id, v1 } = await approvedHold(m);
      const frozen = JSON.stringify(v1);
      expect(store(m).recommendations.find((r) => r.id === id)!.allocationStrategy!.basis.material!.tax).toEqual(expect.any(String));
      store(m).recordAccountTaxTreatment(ACC, "tax_exempt");
      expect(blocked(m).detail).toMatch(/tax facts in its scope/);
      store(m).reviewAllocationStrategy(id, "Fictional re-review: the account is tax-exempt; the hold stands.");
      const v2 = store(m).approveVersion("After re-review.");
      expect(v2.ok).toBe(true);
      expect(JSON.stringify(store(m).snapshots.find((x) => x.id === v1.id))).toBe(frozen);
      // Version 1 still issues as approved: its frozen inputs are judged on its own record.
      expect(m.snapshotReadiness(v1, NOW).filter((c) => !c.passed).map((c) => c.label)).toEqual([]);
    });

    it("a changed in-scope cost basis needs re-review; confirming the same treatment again, or cash, doesn't", async () => {
      const m = await load();
      portfolio(m, "growth", (s) => s.recordAccountTaxTreatment(ACC, "taxable"));
      const { id } = await approvedHold(m);
      // The same treatment confirmed again later (a new review date) isn't a change.
      vi.setSystemTime(new Date(NOW.getTime() + 3_600_000));
      store(m).recordAccountTaxTreatment(ACC, "taxable");
      store(m).recordHoldingCostBasis(CASH, 25_000);
      const s = store(m);
      const { strategiesNeedingReview } = await import("@/engines/allocationBasis");
      expect(strategiesNeedingReview({ ...s, reportingCurrency: "USD", drafts: [s.workingDraft, ...s.alternatives] } as never)).toEqual([]);
      store(m).recordHoldingCostBasis(EQUITY, 280_000);
      expect(blocked(m).detail).toMatch(/tax facts in its scope/);
      store(m).reviewAllocationStrategy(id, "Fictional re-review after the cost basis was corrected.");
      store(m).recordHoldingCostBasis(EQUITY, "unknown");
      expect(blocked(m).detail).toMatch(/tax facts in its scope/);
    });

    it("a legacy working strategy with no tax baseline needs one re-review before a new version; a historical version without one still issues and reprints", async () => {
      const m = await load();
      portfolio(m, "growth");
      const { id, v1 } = await approvedHold(m);
      const legacy = <T extends { allocationStrategy?: import("@/domain/types").AllocationStrategy }>(r: T): T => {
        const st = r.allocationStrategy;
        if (!st?.basis.material) return r;
        const { tax: _t, ...material } = st.basis.material;
        void _t;
        return { ...r, allocationStrategy: { ...st, basis: { ...st.basis, material }, ...(st.reviews ? { reviews: st.reviews.map(({ material: { tax: _r, ...rest }, ...x }) => (void _r, { ...x, material: rest })) } : {}) } };
      };
      // The working strategy as recorded before the tax fingerprint existed. Nothing else changes.
      m.useAtlasStore.setState({ recommendations: store(m).recommendations.map((r) => (r.id === id ? legacy(r) : r)) });
      const { LEGACY_TAX, strategiesNeedingReview } = await import("@/engines/allocationBasis");
      expect(blocked(m).detail).toContain(LEGACY_TAX);
      // Exactly one re-review: it records the current basis, tax facts included, and clears it for good.
      store(m).reviewAllocationStrategy(id, "Fictional re-review: recording the tax facts.");
      expect(store(m).recommendations.find((r) => r.id === id)!.allocationStrategy!.reviews!.at(-1)!.material.tax).toEqual(expect.any(String));
      expect(store(m).approveVersion("After one re-review.").ok).toBe(true);
      expect(store(m).approveVersion("Again, nothing changed.").ok).toBe(true);
      // A historical version approved from a strategy with no tax baseline: issuance and reprint are unchanged.
      const { snapshotFingerprint } = await import("@/engines/snapshotRecord");
      const base = { ...v1, inputs: { ...v1.inputs, recommendations: v1.inputs.recommendations.map(legacy) } };
      const historical = { ...base, fingerprint: snapshotFingerprint(base) };
      expect(historical.inputs.recommendations.some((r) => r.allocationStrategy && r.allocationStrategy.basis.material!.tax === undefined)).toBe(true);
      expect(m.snapshotReadiness(historical, NOW).filter((c) => !c.passed).map((c) => c.label)).toEqual([]);
      const i = historical.inputs;
      expect(strategiesNeedingReview({ ...i, reportingCurrency: "USD", drafts: [] } as never, { frozen: true })).toEqual([]);
      const html = (x: typeof historical) => m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, m.snapshotTemplateProps(x, { variant: "final", presentation: "issued", issuedAt: NOW.toISOString(), timeZone: "UTC" }) as never));
      expect(html(historical)).toBe(html({ ...v1, fingerprint: historical.fingerprint }));
      const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
      const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify({ snapshot: historical, timeZone: "UTC" }) }), { params: Promise.resolve({ id: "p1" }) });
      expect(res.status).toBe(200);
    });
  });

  describe("finding 3: a new PDF names the account accurately; an older version reprints as approved", () => {
    it("a new version prints \u201cBrokerage \u00b7 Tax-exempt\u201d; the same version without the marker (approved before) prints \u201cTaxable Brokerage\u201d, otherwise byte for byte", async () => {
      const m = await load();
      portfolio(m, "growth", (s) => s.recordAccountTaxTreatment(ACC, "tax_exempt"));
      const r = await prepare(m);
      store(m).acceptAgentDrafts(r.drafts, r.context);
      approveAndShow(m, store(m).recommendations.map((x) => x.id));
      const made = store(m).approveVersion("Fictional version.");
      if (!made.ok) throw new Error(made.failing.join("; "));
      const v = made.snapshot;
      expect(v.inputs.accountWording).toBe("type-and-tax-v1");
      // The same version as one approved before this change: no marker, its own fingerprint.
      const { snapshotFingerprint } = await import("@/engines/snapshotRecord");
      const { accountWording: _w, ...inputs } = v.inputs;
      void _w;
      const older = { ...v, inputs } as typeof v;
      older.fingerprint = snapshotFingerprint(older);
      const html = (x: typeof v) => m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, m.snapshotTemplateProps(x, { variant: "final", presentation: "issued", issuedAt: NOW.toISOString(), timeZone: "UTC" }) as never));
      const fresh = html(v);
      const reprint = html(older);
      const row = (t: string) => textOf(t).match(/Fictional Taxable Account (Brokerage \u00b7 Tax-exempt|Taxable Brokerage) /)?.[1];
      expect(row(fresh)).toBe("Brokerage \u00b7 Tax-exempt");
      expect(row(reprint)).toBe("Taxable Brokerage");
      expect(fresh.replaceAll(v.fingerprint, older.fingerprint).replace("Brokerage \u00b7 Tax-exempt", "Taxable Brokerage")).toBe(reprint);
      // Both are valid versions to the final-PDF route; the older one matches the workspace without reporting a change.
      const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
      for (const snapshot of [v, older]) {
        const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify({ snapshot, timeZone: "UTC" }) }), { params: Promise.resolve({ id: "p1" }) });
        expect(res.status).toBe(200);
      }
      expect(m.snapshotStatus(older, store(m) as never, NOW)).toEqual({ kind: "matches" });
      expect(m.snapshotStatus(v, store(m) as never, NOW)).toEqual({ kind: "matches" });
      // A backup carries the marker byte for byte.
      const ids = { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) };
      const parsed = m.parseBackup(m.serializeBackup(m.createBackup(store(m), NOW)), ids);
      if (!parsed.ok) throw new Error(parsed.errors.join("; "));
      expect(JSON.stringify(parsed.backup.engagement.snapshots.find((x) => x.id === v.id))).toBe(JSON.stringify(v));
    });

    it("a workspace draft from the final-PDF route uses the type and the recorded treatment, and nothing inferred when none is recorded", async () => {
      const { accountTypeAndTax } = await import("@/engines/taxFacts");
      expect(accountTypeAndTax({ type: "brokerage" })).toBe("Brokerage");
      expect(accountTypeAndTax({ type: "brokerage", taxTreatment: { value: "unknown", reviewedAt: NOW.toISOString() } })).toBe("Brokerage");
      expect(accountTypeAndTax({ type: "brokerage", taxTreatment: { value: "taxable", reviewedAt: NOW.toISOString() } })).toBe("Brokerage \u00b7 Taxable");
      expect(accountTypeAndTax({ type: "ira_roth", taxTreatment: { value: "tax_exempt", reviewedAt: NOW.toISOString() } })).toBe("IRA \u2014 Roth \u00b7 Tax-exempt");
      const src = (await import("node:fs")).readFileSync("src/app/api/proposals/[id]/generate-pdf/route.ts", "utf8");
      // PR 2 adds the current overall risk assessment beside the brief
      expect(src).toMatch(/clientBrief, riskAssessment, accountWording: ACCOUNT_WORDING, deliveryLayout: DELIVERY_LAYOUT, holdingCurrencyLabels: HOLDING_CURRENCY_LABELS, recordLayout: RECORD_LAYOUT, clientSections: CLIENT_SECTIONS, clientWording: CLIENT_WORDING \}/);
    });
  });

  describe("finding 4: the card opens for what Claude asks, and Share answer follows an actual answer", () => {
    it("a retirement or withdrawal question stays on the discovery path; account types don't open the tax selector", async () => {
      const { questionFactKinds, questionAsksBrief } = await import("@/copilot/questionFacts");
      const { afterResultStep } = await import("@/components/copilot/proposalStep");
      const q = "When will you retire and begin withdrawals from the IRA?";
      expect(questionFactKinds(q)).toEqual([]);
      expect(afterResultStep({ question: { text: q, viaConnector: true } })!.note).toMatch(/Record it in Client objectives/);
      for (const t of ["Is the Roth account large enough?", "How much is in the 401(k) and the pension?", "Would a sale create taxable income or capital gains this year?", "Is the bond's income tax-free income?"]) expect(questionFactKinds(t), t).toEqual([]);
      // A question that asks both: the tax rows on the card, and a link to Client objectives for the rest.
      const mixed = "Is the IRA tax-deferred, and when will they retire?";
      expect(questionFactKinds(mixed)).toEqual(["account_tax_treatment"]);
      expect(questionAsksBrief(mixed)).toBe(true);
      expect(questionAsksBrief(LIVE_QUESTION)).toBe(false);
    });

    it("an unrelated edit makes the draft stale but answers nothing; recording the asked fact does, and the same value as shared doesn't", async () => {
      const m = await load();
      okafor(m, (s) => s.recordAccountTaxTreatment(OKAFOR_ACC, "unknown"));
      const s = await share(m);
      await ask(s.token, "Is Account 1 taxable, and what is the cost basis of Holding 1?");
      const r = await returned(m, s);
      const { answeredRows } = await import("@/copilot/questionFacts");
      const answered = async () => answeredRows(await rowsOf(m, r), r.allocation.question!.about!.factsWhenAsked).map((a) => a.id);
      // An unrelated edit (a value correction on another holding): stale, but nothing answered, so no Share answer.
      m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.id === VTI ? { ...h, nativeMarketValue: 570_000 } : h)) });
      const { copilotRequest } = await import("@/copilot/request");
      expect(copilotRequest(store(m), "").context.inputRevision).not.toBe(r.context.inputRevision);
      expect(await answered()).toEqual([]);
      // Unknown again (what Claude already had) isn't an answer either.
      vi.setSystemTime(new Date(T0.getTime() + 60_000));
      store(m).recordAccountTaxTreatment(OKAFOR_ACC, "unknown");
      expect(await answered()).toEqual([]);
      store(m).recordHoldingCostBasis(AAPL, 0);
      expect(await answered()).toEqual([AAPL]);
      store(m).recordAccountTaxTreatment(OKAFOR_ACC, "taxable");
      expect(await answered()).toEqual([OKAFOR_ACC, AAPL]);
    });

    it("the step: Share answer only when answered; a question it can't resolve asks for clarification", async () => {
      const { afterResultStep } = await import("@/components/copilot/proposalStep");
      expect(afterResultStep({ question: { text: LIVE_QUESTION, viaConnector: true, answerHere: true, answered: false } })).toMatchObject({ key: "answer" });
      expect(afterResultStep({ question: { text: "What is the cost basis of Holding 99?", viaConnector: true, answerHere: true, unclear: true } })).toMatchObject({
        key: "answer",
        label: "See what needs clarifying",
        note: expect.stringMatching(/return to the same Claude conversation and ask which one it means/),
      });
      const src = (await import("node:fs")).readFileSync("src/components/copilot/CopilotWorkspace.tsx", "utf8");
      expect(src).toMatch(/const answeredForShare = answeredHere && !!fromShare;/);
      expect(src).not.toMatch(/answerHere && stale && !!fromShare/);
    });
  });

  describe("one cost-basis precision rule: whole cents, for entry and every comparison", () => {
    it("entry, the record, what Claude had, the answer check and the strategy fingerprint all use the same cents", async () => {
      const { parseCostBasisInput, validCostBasis, costBasisCents } = await import("@/engines/taxFacts");
      expect(parseCostBasisInput("10.005")).toBeNull();
      expect(parseCostBasisInput("312,500.555")).toBeNull();
      expect(parseCostBasisInput("10.5")).toBe(10.5);
      expect(parseCostBasisInput("10.05")).toBe(10.05);
      for (const ok of [0, 10.05, 0.1 + 0.2, 1_234_567.89, 312_500]) expect(validCostBasis(ok), String(ok)).toBe(true);
      for (const bad of [100.004, 0.001, 10.005]) expect(validCostBasis(bad), String(bad)).toBe(false);
      expect(costBasisCents(0.1 + 0.2)).toBe(30);
      const m = await load();
      // An import stored a sub-cent amount: it is compared at its cents value.
      okafor(m, () => m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.id === AAPL ? { ...h, costBasis: 100.004 } : h)) }));
      expect(store(m).recordHoldingCostBasis(NVDA, 100.004)).toBe(false);
      const { holdingFact, answeredRows, factsOf } = await import("@/copilot/questionFacts");
      const holding = (id: string) => store(m).holdings.find((h) => h.id === id)!;
      expect(holdingFact(holding(AAPL))).toBe("USD 100.00");
      const asked = factsOf(store(m));
      const rows = () => ({ accounts: [], holdings: [holding(AAPL)] });
      const { materialBasis } = await import("@/engines/allocationBasis");
      const fp = () => materialBasis({ client: store(m).client, accounts: store(m).accounts, holdings: store(m).holdings, fxRates: [], reportingCurrency: "USD" }, [OKAFOR_ACC], [OKAFOR_ACC]).tax;
      const before = fp();
      // Re-entered at the recorded precision: the same fact, not an answer, and no material change.
      expect(store(m).recordHoldingCostBasis(AAPL, parseCostBasisInput("100")!)).toBe(true);
      expect(answeredRows(rows(), asked)).toEqual([]);
      expect(fp()).toBe(before);
      // One cent more is both an answer and a material change.
      expect(store(m).recordHoldingCostBasis(AAPL, parseCostBasisInput("100.01")!)).toBe(true);
      expect(answeredRows(rows(), asked)).toEqual([{ kind: "cost_basis", id: AAPL }]);
      expect(fp()).not.toBe(before);
      // The share index reports the same value as the answer check.
      const { shareIndex } = await import("@/copilot/connectorInputs");
      expect(shareIndex({ accounts: [], holdings: [holding(AAPL)], recommendations: [] }).holdings[0].fact).toBe("USD 100.01");
      // Add holding (Accounts & Assets and the Import Center) read entry with the same parser.
      const fs = await import("node:fs");
      for (const f of ["src/app/accounts-assets/page.tsx", "src/app/import-center/page.tsx"]) {
        const src = fs.readFileSync(f, "utf8");
        expect(src, f).toMatch(/parseCostBasisInput\(costBasis\)/);
        expect(src, f).not.toMatch(/costBasis \? Number\(costBasis\)/);
      }
    });
  });

  describe("finding 5: a cost basis entry is read strictly", () => {
    it("\u201c,\u201d and \u201c1,50\u201d are invalid; zero, Unknown and an invalid entry stay distinct", async () => {
      const { parseCostBasisInput } = await import("@/engines/taxFacts");
      for (const bad of [",", "1,50", "1,5000", ",500", "-5", "1e6", "", " ", "USD 5", "12a", "1.2.3", "1,500,00"]) expect(parseCostBasisInput(bad), bad).toBeNull();
      expect(parseCostBasisInput("0")).toBe(0);
      expect(parseCostBasisInput("1,500")).toBe(1500);
      expect(parseCostBasisInput(" 312,500 ")).toBe(312_500);
      expect(parseCostBasisInput("312500.50")).toBe(312_500.5);
      expect(parseCostBasisInput("1,250,000.75")).toBe(1_250_000.75);
      const m = await load();
      okafor(m);
      // Zero is recorded as zero; Unknown is a separate answer; an invalid entry never reaches the record.
      expect(store(m).recordHoldingCostBasis(AAPL, parseCostBasisInput("0")!)).toBe(true);
      expect(store(m).holdings.find((h) => h.id === AAPL)).toMatchObject({ costBasis: 0 });
      expect(store(m).holdings.find((h) => h.id === AAPL)!.costBasisUnknown).toBeUndefined();
      store(m).recordHoldingCostBasis(NVDA, "unknown");
      expect(store(m).holdings.find((h) => h.id === NVDA)!.costBasis).toBeUndefined();
      const src = (await import("node:fs")).readFileSync("src/components/engagement/FactRows.tsx", "utf8");
      expect(src).toMatch(/parseCostBasisInput\(entry\)/);
      expect(src).not.toMatch(/Number\(text/);
    });
  });
});

// Codex's re-review of 06b9e91: compact references, named holdings that are ambiguous or missing, and one cents value
// for a cost basis everywhere it is read, with the forms and the store refusing the same writes.
describe("Codex's re-review of 06b9e91", () => {
  const four = (m: M) => okafor(m, () => m.useAtlasStore.setState({ holdings: store(m).holdings.slice(0, 4) }));
  const rowsOf = async (m: M, r: Awaited<ReturnType<typeof returned>>) => (await import("@/copilot/questionFacts")).questionRows(r.allocation.question!.text, r.allocation.question!.about, store(m), r.context.scopeAccountIds);
  const IRA = "acc_okafor_rollover_ira";
  const IRA_VTI = "h_okafor_ira_vti";
  const IRA_TDF = "h_okafor_ira_tdf";
  /** A second fictional account holding VTI again and a fund held nowhere else. */
  const withIra = (m: M) =>
    m.useAtlasStore.setState({
      accounts: [...store(m).accounts, account(IRA, "Okafor Rollover IRA")] as never,
      holdings: [
        ...store(m).holdings,
        holding(IRA_VTI, "Vanguard Total Stock Market ETF", "equity", 120_000, { identifier: { type: "ticker", value: "VTI" } }, IRA),
        holding(IRA_TDF, "Fictional Target Date 2045 Fund", "equity", 80_000, {}, IRA),
      ] as never,
    });

  describe("finding 1: compact references resolve against the original share; anything ambiguous or missing is asked first", () => {
    it("“Holding#2” is the holding shared as Holding 2, even after the holdings are reordered", async () => {
      const m = await load();
      four(m);
      const s = await share(m);
      await ask(s.token, "What is the cost basis of Holding#2?");
      m.useAtlasStore.setState({ holdings: [...store(m).holdings].reverse() });
      let r = await returned(m, s);
      expect(r.allocation.question!.about).toMatchObject({ accountIds: [], holdingIds: [NVDA] });
      expect(r.allocation.question!.about!.unresolved).toBeUndefined();
      expect(r.allocation.question!.text).toBe("What is the cost basis of NVIDIA Corporation?");
      const rows = await rowsOf(m, r);
      expect([rows.named, rows.holdings.map((h) => h.id)]).toEqual([true, [NVDA]]);
      // Shared again in today's (reversed) order, "Holding#2 and Holding#4" are that share's 2 and 4, whatever comes next.
      const s2 = await share(m);
      await ask(s2.token, "What is the cost basis of Holding#2 and Holding#4?");
      m.useAtlasStore.setState({ holdings: [...store(m).holdings].reverse() });
      r = await returned(m, s2);
      expect(r.allocation.question!.about).toMatchObject({ holdingIds: [MSFT, AAPL] });
      expect(r.allocation.question!.text).toBe("What is the cost basis of Microsoft Corporation and Apple Inc.?");
    });

    it("“Holding#2 and Holding#9”, “position#3” and “Stock#3” show no editable rows until clarified", async () => {
      const m = await load();
      four(m);
      const { clarification } = await import("@/copilot/questionFacts");
      for (const [text, unresolved, says] of [
        ["What is the cost basis of Holding#2 and Holding#9?", [{ written: "Holding#9", missing: ["Holding 9"] }], "Holding 9 wasn't in what you shared"],
        ["What is the cost basis of position#3?", [{ written: "position#3", missing: [] }], "can't tell exactly"],
        ["What is the cost basis of Stock#3?", [{ written: "#3", missing: [] }], "can't tell exactly"],
      ] as const) {
        const s = await share(m);
        await ask(s.token, text);
        const r = await returned(m, s);
        expect(r.allocation.question!.about!.unresolved, text).toEqual(unresolved);
        const rows = await rowsOf(m, r);
        expect([rows.accounts.length, rows.holdings.length], text).toEqual([0, 0]);
        expect(clarification(rows.unresolved), text).toContain(says);
      }
    });

    it("a named holding that matches more than one, or one outside the proposal's scope, is asked about before any row is shown", async () => {
      const m = await load();
      okafor(m);
      withIra(m);
      const { clarification, questionRows } = await import("@/copilot/questionFacts");
      const page = { accountIds: [], holdingIds: [] };
      const both = [OKAFOR_ACC, IRA];
      // "VTI" is held in both accounts: ambiguous, so nothing to edit, and the card says why.
      let rows = questionRows("What is the cost basis of VTI?", page, store(m), both);
      expect([rows.holdings, rows.unresolved]).toEqual([[], [{ written: "VTI", missing: [], reason: "ambiguous" }]]);
      expect(clarification(rows.unresolved)).toBe("Claude's question names “VTI”, and that matches more than one account or holding here, and Stratovell can't tell which one Claude means, so nothing is offered to edit here until it's clear.");
      rows = questionRows("What is the cost basis of Vanguard Total Stock Market ETF and Apple Inc.?", page, store(m), both);
      expect([rows.holdings.length, rows.unresolved]).toEqual([0, [{ written: "Vanguard Total Stock Market ETF", missing: [], reason: "ambiguous" }]]);
      // Naming the account settles it.
      rows = questionRows("What is the cost basis of VTI in the Okafor Rollover IRA?", page, store(m), both);
      expect([rows.unresolved, rows.holdings.map((h) => h.id)]).toEqual([[], [IRA_VTI]]);
      // A holding outside the proposal's scope is reported, not skipped (it used to fall back to every holding in scope).
      rows = questionRows("What is the cost basis of the Fictional Target Date 2045 Fund?", page, store(m), [OKAFOR_ACC]);
      expect([rows.holdings, rows.unresolved]).toEqual([[], [{ written: "Fictional Target Date 2045 Fund", missing: [], reason: "out_of_scope" }]]);
      expect(clarification(rows.unresolved)).toContain("that isn't in this proposal's scope");
      // A unique name resolves as before; a question naming nothing still shows everything in scope.
      expect(questionRows("What is the cost basis of Apple Inc.?", page, store(m), both).holdings.map((h) => h.id)).toEqual([AAPL]);
      rows = questionRows("What are the unrealized gains across the portfolio?", page, store(m), [OKAFOR_ACC]);
      expect([rows.named, rows.unresolved, rows.holdings.length]).toEqual([false, [], 7]);
    });
  });

  describe("finding 2: one cents value for a cost basis everywhere it is read; the raw record and historical PDFs are kept", () => {
    it("an imported 100.004 is USD 100.00 on the card, the consent preview, Claude's tool and the share's index; the stored record keeps 100.004", async () => {
      const m = await load();
      four(m);
      m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.id === AAPL ? { ...h, costBasis: 100.004 } : h)) });
      const { costBasisStatus } = await import("@/engines/taxFacts");
      const { holdingFact } = await import("@/copilot/questionFacts");
      const aapl = () => store(m).holdings.find((h) => h.id === AAPL)!;
      // The answer card reads costBasisStatus (shown) and holdingFact (compared).
      expect(costBasisStatus(aapl()).amount).toBe(100);
      expect(holdingFact(aapl())).toBe("USD 100.00");
      const s = await share(m);
      // What is shared and what the consent page summarises.
      expect(s.shared.inputs.holdings[0].costBasis).toBe(100);
      expect(s.shared.preview.taxFacts).toContainEqual({ label: "Holding 1", fact: "Cost basis", value: "USD 100" });
      // Claude's tools read the same value.
      expect(await json(s.token, "get_holding", { holding_id: s.shared.inputs.holdings[0].id })).toMatchObject({ cost_basis: 100, cost_basis_currency: "USD", cost_basis_status: "recorded" });
      const scope = await json(s.token, "get_scope_overview");
      expect((scope.positions as { holding_id: string; cost_basis: number | null }[]).find((p) => p.holding_id === s.shared.inputs.holdings[0].id)!.cost_basis).toBe(100);
      // The share's index (what Claude had when it asked).
      const o = await owner({ action: "draft", owner_key: s.key, grant_id: s.grantId });
      expect(o.body.index!.holdings[0].fact).toBe("USD 100.00");
      // The raw import is unchanged in the store.
      expect(aapl().costBasis).toBe(100.004);
      // A value already in cents is shared unchanged, and sharing twice (as the server applies it) changes nothing.
      const { connectorInputs } = await import("@/copilot/connectorInputs");
      const again = connectorInputs(s.shared.inputs as never);
      expect(again.holdings[0].costBasis).toBe(100);
    });

    it("the re-review check compares the same cents: re-recording 100 is no change, 100.01 is; the approved version keeps the raw record and reprints byte for byte", async () => {
      const m = await load();
      portfolio(m, "growth", (s) => s.recordAccountTaxTreatment(ACC, "taxable"));
      m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.id === EQUITY ? { ...h, costBasis: 280_000.004 } : h)) });
      const r = await prepare(m);
      store(m).acceptAgentDrafts(r.drafts, r.context);
      approveAndShow(m, store(m).recommendations.map((x) => x.id));
      const made = store(m).approveVersion("Fictional version from an imported cost basis.");
      if (!made.ok) throw new Error(made.failing.join("; "));
      const v1 = made.snapshot;
      expect(v1.inputs.holdings.find((h) => h.id === EQUITY)!.costBasis).toBe(280_000.004);
      const html = () => m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, m.snapshotTemplateProps(store(m).snapshots.find((x) => x.id === v1.id)!, { variant: "final", presentation: "issued", issuedAt: NOW.toISOString(), timeZone: "UTC" }) as never));
      const printed = html();
      const frozen = JSON.stringify(v1);
      const { strategiesNeedingReview } = await import("@/engines/allocationBasis");
      const needing = () => {
        const s = store(m);
        return strategiesNeedingReview({ ...s, reportingCurrency: "USD", drafts: [s.workingDraft, ...s.alternatives] } as never);
      };
      expect(needing()).toEqual([]);
      // The advisor confirms the amount at its cents value: the same fact, no re-review.
      expect(store(m).recordHoldingCostBasis(EQUITY, 280_000)).toBe(true);
      expect(needing()).toEqual([]);
      expect(store(m).approveVersion("Same cents.").ok).toBe(true);
      // One cent more is a change that needs a re-review.
      expect(store(m).recordHoldingCostBasis(EQUITY, 280_000.01)).toBe(true);
      expect(needing()).toHaveLength(1);
      // Version 1 is untouched: its frozen record keeps the raw import and reprints byte for byte, and the route accepts it.
      expect(JSON.stringify(store(m).snapshots.find((x) => x.id === v1.id))).toBe(frozen);
      expect(html()).toBe(printed);
      expect(m.snapshotReadiness(v1, NOW).filter((c) => !c.passed).map((c) => c.label)).toEqual([]);
      const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
      const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify({ snapshot: v1, timeZone: "UTC" }) }), { params: Promise.resolve({ id: "p1" }) });
      expect(res.status).toBe(200);
    });

    it("the forms and the store refuse the same writes; an import's raw amount, left unchanged, is kept", async () => {
      const m = await load();
      four(m);
      m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.id === AAPL ? { ...h, costBasis: 100.004 } : h)) });
      const aapl = () => store(m).holdings.find((h) => h.id === AAPL)!;
      const fresh = (id: string, costBasis: number) => ({ ...aapl(), id, costBasis });
      // A new holding: the same rule as Add holding.
      expect(store(m).upsertHolding(fresh("h_new_bad", 10.005))).toBe(false);
      expect(store(m).holdings.some((h) => h.id === "h_new_bad")).toBe(false);
      expect(store(m).upsertHolding(fresh("h_new_neg", -5))).toBe(false);
      expect(store(m).upsertHolding(fresh("h_new_ok", 10.05))).toBe(true);
      // A changed amount on an existing holding, through either write.
      expect(store(m).upsertHolding({ ...aapl(), costBasis: 50.555 })).toBe(false);
      expect(store(m).patchHolding(AAPL, { costBasis: 0.001 })).toBe(false);
      expect(store(m).patchHolding(AAPL, { costBasis: Number.NaN })).toBe(false);
      expect(aapl().costBasis).toBe(100.004);
      // An unrelated edit, or an Undo that writes the record back, keeps the raw import.
      expect(store(m).patchHolding(AAPL, { advisorVerification: "advisor_reviewed" })).toBe(true);
      expect(store(m).upsertHolding({ ...aapl(), assetName: "Apple Inc." })).toBe(true);
      expect(aapl().costBasis).toBe(100.004);
      // A valid amount, or clearing it, is written.
      expect(store(m).patchHolding(AAPL, { costBasis: 100.01 })).toBe(true);
      expect(aapl().costBasis).toBe(100.01);
      expect(store(m).patchHolding(AAPL, { costBasis: undefined })).toBe(true);
      // The forms read entry with the same rule and refuse an invalid amount before it reaches the store.
      const { parseCostBasisInput, validCostBasis } = await import("@/engines/taxFacts");
      for (const typed of ["10.005", "50.555", "-5", "0.001"]) expect(parseCostBasisInput(typed), typed).toBeNull();
      for (const n of [10.005, 50.555, -5, 0.001]) expect(validCostBasis(n), String(n)).toBe(false);
      const fs = await import("node:fs");
      for (const f of ["src/app/accounts-assets/page.tsx", "src/app/import-center/page.tsx"]) expect(fs.readFileSync(f, "utf8"), f).toMatch(/basis === null/);
    });
  });
});

// Codex's re-review of ae608a8: value-review Undo restores only what its action changed, an investment's name, ticker
// and named account are read together, and the cents rule refuses a sub-cent amount at any size, on every store write.
describe("Codex's re-review of ae608a8", () => {
  const four = (m: M) => okafor(m, () => m.useAtlasStore.setState({ holdings: store(m).holdings.slice(0, 4) }));
  describe("finding 1: value-review Undo restores only the fields its action changed", () => {
    // The component's own steps (ValueReviewTable): remember the fields, correct the value, and Undo, through the store.
    async function correctThenAnswerThenUndo(original: number) {
      const m = await load();
      okafor(m, () => m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.id === AAPL ? { ...h, costBasis: original } : h)) }));
      const { rememberBefore, valueCorrection, undoReview, CORRECTION_FIELDS } = await import("@/engines/valueReview");
      const aapl = () => store(m).holdings.find((h) => h.id === AAPL)!;
      const before = aapl();
      let remembered = new Map<string, ReturnType<typeof rememberBefore>>([[AAPL, rememberBefore(undefined, before, CORRECTION_FIELDS)]]);
      expect(store(m).patchHolding(AAPL, valueCorrection(900_000, "Corrected by advisor from $879,320.00", "2026-12-05"))).toBe(true);
      expect(aapl()).toMatchObject({ nativeMarketValue: 900_000, quoteType: "advisor_entered", costBasis: original });
      // Later, on Stratovell AI, the advisor answers Claude's question with a new basis.
      expect(store(m).recordHoldingCostBasis(AAPL, parseFloat("150.00"))).toBe(true);
      const undone = undoReview(remembered, [AAPL], store(m).patchHolding);
      remembered = undone.remaining;
      expect(undone.restored).toEqual([AAPL]);
      expect(remembered.has(AAPL)).toBe(false);
      return { before, after: aapl() };
    }

    for (const original of [100.0, 100.004]) {
      it(`original basis ${original.toFixed(original === 100 ? 2 : 3)}: correct the value, record 150.00, Undo; the original valuation and the 150.00 basis both survive`, async () => {
        const { before, after } = await correctThenAnswerThenUndo(original);
        for (const f of ["nativeMarketValue", "valuationSource", "quoteType", "priceFreshness", "advisorVerification", "proposalApprovedValue"] as const) expect(after[f], f).toEqual(before[f]);
        expect(after.costBasis).toBe(150);
        expect(after.costBasisUnknown).toBeUndefined();
      });
    }

    it("an Undo whose restore fails stays available; Confirm then Correct is undone in full", async () => {
      const m = await load();
      okafor(m);
      const { rememberBefore, valueCorrection, undoReview, CONFIRM_FIELDS, CORRECTION_FIELDS } = await import("@/engines/valueReview");
      const nvda = () => store(m).holdings.find((h) => h.id === NVDA)!;
      const before = nvda();
      // Confirm first, then correct: the earliest value of each field is what Undo puts back.
      let rec = rememberBefore(undefined, nvda(), CONFIRM_FIELDS);
      store(m).setHoldingsVerification([NVDA], "advisor_approved");
      rec = rememberBefore(rec, nvda(), CORRECTION_FIELDS);
      store(m).patchHolding(NVDA, valueCorrection(700_000, "Corrected", "2026-12-05"));
      expect(rec.advisorVerification).toBe(before.advisorVerification);
      // A restore that fails (here, refused) keeps the record; trying again succeeds.
      const remembered = new Map<string, typeof rec>([[NVDA, rec]]);
      const failed = undoReview(remembered, [NVDA], () => false);
      expect([failed.restored, failed.remaining.has(NVDA)]).toEqual([[], true]);
      const done = undoReview(failed.remaining, [NVDA], store(m).patchHolding);
      expect([done.restored, done.remaining.has(NVDA)]).toEqual([[NVDA], false]);
      expect(nvda()).toMatchObject({ nativeMarketValue: before.nativeMarketValue, advisorVerification: before.advisorVerification, quoteType: before.quoteType, valuationSource: before.valuationSource });
      // The component uses exactly these steps: field-scoped patches, never a whole-record write.
      const src = (await import("node:fs")).readFileSync("src/components/review/ValueReviewTable.tsx", "utf8");
      expect(src).toMatch(/remember\(\[h\.id\], CORRECTION_FIELDS\)/);
      expect(src).toMatch(/remember\(ids, CONFIRM_FIELDS\)/);
      expect(src).toMatch(/patchHolding\(h\.id, valueCorrection\(/);
      expect(src).toMatch(/undoReview\(snapshots, ids, patchHolding\)/);
      expect(src).not.toMatch(/upsertHolding/);
    });
  });

  describe("finding 2: the investment's name, ticker and named account are read together", () => {
    const IRA = "acc_okafor_rollover_ira";
    const IRA_VTI = "h_okafor_ira_vti";
    const withIra = (m: M) =>
      m.useAtlasStore.setState({
        accounts: [...store(m).accounts, account(IRA, "Okafor Rollover IRA")] as never,
        holdings: [...store(m).holdings, holding(IRA_VTI, "Vanguard Total Stock Market ETF", "equity", 120_000, { identifier: { type: "ticker", value: "VTI" } }, IRA)] as never,
      });

    it("“Vanguard Total Stock Market ETF (VTI) in the Joint Brokerage” offers only the joint account's VTI", async () => {
      const m = await load();
      okafor(m);
      withIra(m);
      const { aboutByName, questionRows } = await import("@/copilot/questionFacts");
      const both = [OKAFOR_ACC, IRA];
      const page = { accountIds: [], holdingIds: [] };
      for (const q of [
        "What is the cost basis of Vanguard Total Stock Market ETF (VTI) in the Joint Brokerage?",
        "What is the cost basis of Vanguard Total Stock Market ETF (VTI) in the Okafor Joint Brokerage?",
        "What is the cost basis of VTI in the Joint Brokerage?",
      ]) {
        const rows = questionRows(q, page, store(m), both);
        expect([rows.unresolved, rows.holdings.map((h) => h.id)], q).toEqual([[], [VTI]]);
      }
      expect(aboutByName("What is the cost basis of Vanguard Total Stock Market ETF (VTI) in the Joint Brokerage?", store(m).accounts, store(m).holdings)).toEqual({ accountIds: [OKAFOR_ACC], holdingIds: [VTI] });
      // Both accounts named: both holdings, one per account.
      expect(questionRows("What is the cost basis of VTI in the Joint Brokerage and the Rollover IRA?", page, store(m), both).holdings.map((h) => h.id)).toEqual([VTI, IRA_VTI]);
    });

    it("a genuinely ambiguous question asks for clarification", async () => {
      const m = await load();
      okafor(m);
      withIra(m);
      const { clarification, questionRows } = await import("@/copilot/questionFacts");
      const both = [OKAFOR_ACC, IRA];
      const page = { accountIds: [], holdingIds: [] };
      for (const q of [
        "What is the cost basis of Vanguard Total Stock Market ETF (VTI)?",
        "What is the cost basis of VTI?",
        "What is the cost basis of VTI in the Okafor accounts?",
      ]) {
        const rows = questionRows(q, page, store(m), both);
        expect([rows.holdings.length, rows.accounts.length], q).toEqual([0, 0]);
        expect(rows.unresolved.map((u) => u.reason), q).toEqual(["ambiguous"]);
        expect(clarification(rows.unresolved), q).toContain("matches more than one account or holding");
      }
      // Two accounts with the same words: "the Joint Brokerage" no longer names one, so VTI stays ambiguous.
      m.useAtlasStore.setState({ accounts: store(m).accounts.map((a) => (a.id === IRA ? { ...a, name: "Adeyemi Joint Brokerage" } : a)) });
      expect(questionRows("What is the cost basis of VTI in the Joint Brokerage?", page, store(m), both).unresolved.map((u) => u.reason)).toEqual(["ambiguous"]);
    });
  });

  describe("finding 3: 500000.004 is refused on every advisor store write; 500000.00 and 500000.01 are accepted", () => {
    it("the rule itself, and the entry forms", async () => {
      const { validCostBasis, parseCostBasisInput } = await import("@/engines/taxFacts");
      for (const bad of [500_000.004, 500_000.005, 100.004, 1_000_000_000.004, 0.004]) expect(validCostBasis(bad), String(bad)).toBe(false);
      for (const ok of [500_000, 500_000.0, 500_000.01, 0.1 + 0.2, 1_234_567.89, 99_999_999.99, 123_456_789_012.34]) expect(validCostBasis(ok), String(ok)).toBe(true);
      expect(parseCostBasisInput("500000.004")).toBeNull();
      expect(parseCostBasisInput("500,000.00")).toBe(500_000);
      expect(parseCostBasisInput("500000.01")).toBe(500_000.01);
    });

    it("recordHoldingCostBasis, upsertHolding, patchHolding and setHoldings refuse a new or changed 500000.004, accept 500000.00 and 500000.01, and keep an unchanged raw import", async () => {
      const m = await load();
      four(m);
      const aapl = () => store(m).holdings.find((h) => h.id === AAPL)!;
      const nvda = () => store(m).holdings.find((h) => h.id === NVDA)!;
      const BAD = 500_000.004;
      // A new amount, through each write.
      expect(store(m).recordHoldingCostBasis(AAPL, BAD)).toBe(false);
      expect(store(m).upsertHolding({ ...aapl(), costBasis: BAD })).toBe(false);
      expect(store(m).upsertHolding({ ...aapl(), id: "h_new", costBasis: BAD })).toBe(false);
      expect(store(m).patchHolding(AAPL, { costBasis: BAD })).toBe(false);
      expect(store(m).setHoldings(store(m).holdings.map((h) => (h.id === AAPL ? { ...h, costBasis: BAD } : h)))).toBe(false);
      expect([aapl().costBasis, store(m).holdings.some((h) => h.id === "h_new")]).toEqual([undefined, false]);
      // Valid amounts, through each write.
      expect(store(m).recordHoldingCostBasis(AAPL, 500_000.0)).toBe(true);
      expect(store(m).patchHolding(AAPL, { costBasis: 500_000.01 })).toBe(true);
      expect(store(m).upsertHolding({ ...aapl(), costBasis: 500_000 })).toBe(true);
      expect(store(m).setHoldings(store(m).holdings.map((h) => (h.id === AAPL ? { ...h, costBasis: 500_000.01 } : h)))).toBe(true);
      expect(aapl().costBasis).toBe(500_000.01);
      // A changed amount, from a valid one to 500000.004, through each write.
      expect(store(m).recordHoldingCostBasis(AAPL, BAD)).toBe(false);
      expect(store(m).upsertHolding({ ...aapl(), costBasis: BAD })).toBe(false);
      expect(store(m).patchHolding(AAPL, { costBasis: BAD })).toBe(false);
      expect(store(m).setHoldings(store(m).holdings.map((h) => (h.id === AAPL ? { ...h, costBasis: BAD } : h)))).toBe(false);
      expect(aapl().costBasis).toBe(500_000.01);
      // An import stored 500000.004 (raw): unrelated edits, through each write, keep it unchanged.
      m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.id === NVDA ? { ...h, costBasis: BAD } : h)) });
      expect(store(m).patchHolding(NVDA, { advisorVerification: "advisor_reviewed" })).toBe(true);
      expect(store(m).upsertHolding({ ...nvda(), assetName: "NVIDIA Corporation" })).toBe(true);
      expect(store(m).setHoldings(store(m).holdings.map((h) => (h.id === NVDA ? { ...h, quoteType: "advisor_entered" } : h)))).toBe(true);
      store(m).setHoldingsVerification([NVDA], "advisor_approved");
      expect(nvda().costBasis).toBe(BAD);
    });
  });

});

describe("Codex's re-review of 63e6c4f", () => {
  describe("an account named in a question constrains only the investment it qualifies", () => {
    const IRA = "acc_okafor_rollover_ira";
    const IRA_VTI = "h_okafor_ira_vti";
    const BND = "h_okafor_joint_bnd";
    const IRA_BND = "h_okafor_ira_bnd";
    const bnd = (id: string, acc: string) => holding(id, "Vanguard Total Bond Market ETF", "fixed_income", 50_000, { identifier: { type: "ticker", value: "BND" } }, acc);
    /** A second fictional account: VTI again, and BND in either account or both. */
    const withIra = (m: M, bndIn: string[] = [OKAFOR_ACC, IRA]) =>
      m.useAtlasStore.setState({
        accounts: [...store(m).accounts, account(IRA, "Okafor Rollover IRA")] as never,
        holdings: [
          ...store(m).holdings,
          holding(IRA_VTI, "Vanguard Total Stock Market ETF", "equity", 120_000, { identifier: { type: "ticker", value: "VTI" } }, IRA),
          ...(bndIn.includes(OKAFOR_ACC) ? [bnd(BND, OKAFOR_ACC)] : []),
          ...(bndIn.includes(IRA) ? [bnd(IRA_BND, IRA)] : []),
        ] as never,
      });
    const both = [OKAFOR_ACC, IRA];
    const page = { accountIds: [], holdingIds: [] };

    it("reproduced failure 1: “Apple Inc. in the Rollover IRA” shows no editable rows and asks, since the IRA holds no Apple", async () => {
      const m = await load();
      okafor(m);
      withIra(m);
      const { aboutByName, clarification, questionRows } = await import("@/copilot/questionFacts");
      for (const [q, written] of [
        ["What is the cost basis of Apple Inc. in the Rollover IRA?", "Apple Inc. in the Rollover IRA"],
        ["What is the cost basis of Apple Inc. in the Okafor Rollover IRA?", "Apple Inc. in the Okafor Rollover IRA"],
        ["What is the cost basis of the Rollover IRA's Apple Inc.?", "Rollover IRA's Apple Inc"],
        ["What is the cost basis of Apple Inc. in the Joint Brokerage and the Rollover IRA?", "Apple Inc. in the Joint Brokerage and the Rollover IRA"],
      ] as const) {
        const rows = questionRows(q, page, store(m), both);
        expect([rows.holdings, rows.accounts, rows.unresolved], q).toEqual([[], [], [{ written, missing: [], reason: "not_in_account" }]]);
        expect(clarification(rows.unresolved), q).toBe(`Claude's question names “${written}”, and that investment isn't held in every account named with it, so nothing is offered to edit here until it's clear.`);
      }
      // The tax question about the same pairing is clarified too, not answered for the IRA alone.
      expect(questionRows("Is Apple Inc. in the Rollover IRA taxable?", page, store(m), both).accounts).toEqual([]);
      // Where the account does hold it, it resolves.
      expect(aboutByName("What is the cost basis of Apple Inc. in the Joint Brokerage?", store(m).accounts, store(m).holdings)).toEqual({ accountIds: [OKAFOR_ACC], holdingIds: [AAPL] });
    });

    it("reproduced failure 2: “VTI in the Joint Brokerage and BND in the Rollover IRA” offers exactly those two positions", async () => {
      const m = await load();
      okafor(m);
      withIra(m);
      const { aboutByName, questionRows } = await import("@/copilot/questionFacts");
      for (const q of [
        "What is the cost basis of VTI in the Joint Brokerage and BND in the Rollover IRA?",
        "What is the cost basis of the Vanguard Total Stock Market ETF (VTI) held in the Okafor Joint Brokerage, and of the Vanguard Total Bond Market ETF (BND) in the Okafor Rollover IRA?",
        "What is the cost basis of the Joint Brokerage's VTI and the Rollover IRA's BND?",
      ]) {
        const rows = questionRows(q, page, store(m), both);
        expect([rows.unresolved, rows.holdings.map((h) => h.id)], q).toEqual([[], [VTI, IRA_BND]]);
        expect(rows.holdings.map((h) => `${h.identifier?.value} ${store(m).accounts.find((a) => a.id === h.accountId)!.name}`), q).toEqual(["VTI Okafor Joint Brokerage", "BND Okafor Rollover IRA"]);
      }
      expect(aboutByName("What is the cost basis of VTI in the Joint Brokerage and BND in the Rollover IRA?", store(m).accounts, store(m).holdings)).toEqual({ accountIds: [OKAFOR_ACC, IRA], holdingIds: [VTI, IRA_BND] });
      // The other way round is the other two.
      expect(questionRows("What is the cost basis of BND in the Joint Brokerage and VTI in the Rollover IRA?", page, store(m), both).holdings.map((h) => h.id)).toEqual([BND, IRA_VTI]);
    });

    it("a pairing whose account doesn't hold the investment, or that isn't clear, asks before any row is shown", async () => {
      const m = await load();
      okafor(m);
      withIra(m, [OKAFOR_ACC]);
      const { clarification, questionRows } = await import("@/copilot/questionFacts");
      // BND only in the joint account: "BND in the Rollover IRA" isn't held there, so neither position is offered.
      let rows = questionRows("What is the cost basis of VTI in the Joint Brokerage and BND in the Rollover IRA?", page, store(m), both);
      expect([rows.holdings, rows.unresolved]).toEqual([[], [{ written: "BND in the Rollover IRA", missing: [], reason: "not_in_account" }]]);
      expect(clarification(rows.unresolved)).toContain("that investment isn't held in every account named with it");
      // BND in both accounts: an investment no account is written with is ambiguous; an account named elsewhere in the
      // question no longer narrows it.
      const m2 = await load();
      okafor(m2);
      withIra(m2);
      for (const q of [
        "What is the cost basis of VTI and BND?",
        "What is the cost basis of VTI in the Joint Brokerage and BND?",
        "What is the cost basis of BND, and of VTI in the Joint Brokerage?",
        "In the Joint Brokerage, what is the cost basis of VTI?",
        "What is the cost basis of VTI in the Joint Brokerage? And BND?",
      ]) {
        rows = questionRows(q, page, store(m2), both);
        expect([rows.holdings.length, rows.accounts.length], q).toEqual([0, 0]);
        expect(rows.unresolved.length, q).toBeGreaterThan(0);
        expect(rows.unresolved.every((u) => u.reason === "ambiguous"), q).toBe(true);
      }
      // Both investments, one account written after the two of them: each is the one in that account.
      for (const q of ["What is the cost basis of VTI and BND in the Rollover IRA?", "What is the cost basis of VTI/BND in the Rollover IRA?"]) {
        expect(questionRows(q, page, store(m2), both).holdings.map((h) => h.id), q).toEqual([IRA_VTI, IRA_BND]);
      }
      // A slash list with no account names both, so it is asked about rather than read as naming nothing.
      expect(questionRows("What is the cost basis of VTI/BND?", page, store(m2), both).unresolved.map((u) => u.written)).toEqual(["VTI", "BND"]);
      // A list sharing an account that holds only one of them is clarified as a whole.
      rows = questionRows("What is the cost basis of Apple Inc. and VTI in the Rollover IRA?", page, store(m2), both);
      expect([rows.holdings, rows.unresolved]).toEqual([[], [{ written: "Apple Inc. and VTI in the Rollover IRA", missing: [], reason: "not_in_account" }]]);
    });

    it("the valid case is kept: VTI in both accounts, asked for explicitly", async () => {
      const m = await load();
      okafor(m);
      withIra(m);
      const { aboutByName, questionRows } = await import("@/copilot/questionFacts");
      for (const q of [
        "What is the cost basis of VTI in both accounts?",
        "What is the cost basis of VTI in both of the client's accounts?",
        "What is the cost basis of VTI in the Joint Brokerage and the Rollover IRA?",
        "What is the cost basis of VTI in both the Joint Brokerage and the Rollover IRA?",
        "What is the cost basis of VTI in the Joint Brokerage and in the Rollover IRA?",
        "What is the cost basis of VTI in the Joint Brokerage and VTI in the Rollover IRA?",
      ]) {
        const rows = questionRows(q, page, store(m), both);
        expect([rows.unresolved, rows.holdings.map((h) => h.id)], q).toEqual([[], [VTI, IRA_VTI]]);
      }
      // Kept from earlier rounds.
      expect(aboutByName("What is the cost basis of Apple Inc. and VTI in the Okafor Joint Brokerage?", store(m).accounts, store(m).holdings)).toEqual({ accountIds: [OKAFOR_ACC], holdingIds: [AAPL, VTI] });
      expect(questionRows("What is the cost basis of VTI in the Okafor Rollover IRA?", page, store(m), both).holdings.map((h) => h.id)).toEqual([IRA_VTI]);
      // "Both" means two: with VTI in a third account it is ambiguous.
      m.useAtlasStore.setState({
        accounts: [...store(m).accounts, account("acc_okafor_trust", "Okafor Family Trust")] as never,
        holdings: [...store(m).holdings, holding("h_okafor_trust_vti", "Vanguard Total Stock Market ETF", "equity", 10_000, { identifier: { type: "ticker", value: "VTI" } }, "acc_okafor_trust")] as never,
      });
      expect(questionRows("What is the cost basis of VTI in both accounts?", page, store(m), [...both, "acc_okafor_trust"]).unresolved.map((u) => u.reason)).toEqual(["ambiguous"]);
    });

    it("the share's labels are held to the same constraint: “Holding N in Account M” must be in that account", async () => {
      const m = await load();
      okafor(m, (s) => {
        withIra(m);
        s.setDraftScope(both);
      });
      const s = await share(m);
      const labelOf = Object.fromEntries(Object.entries(s.shared.map.refs).map(([l, id]) => [id, l]));
      const [joint, ira, vtiJoint, bndIra] = [labelOf[OKAFOR_ACC], labelOf[IRA], labelOf[VTI], labelOf[IRA_BND]];
      expect([joint, ira, vtiJoint, bndIra].every(Boolean)).toBe(true);
      const { clarification } = await import("@/copilot/questionFacts");
      // Paired as held: those two, nothing unresolved.
      await ask(s.token, `What is the cost basis of ${vtiJoint} in ${joint} and ${bndIra} in ${ira}?`);
      let r = await returned(m, s);
      expect(r.allocation.question!.about).toMatchObject({ holdingIds: [VTI, IRA_BND] });
      expect(r.allocation.question!.about!.unresolved).toBeUndefined();
      // Paired against what is held: clarified, no rows (shared again, in the same order: one decision per share).
      const s2 = await share(m);
      expect(s2.shared.map.refs).toEqual(s.shared.map.refs);
      await ask(s2.token, `What is the cost basis of ${vtiJoint} in ${ira}?`);
      r = await returned(m, s2);
      expect(r.allocation.question!.about!.unresolved).toEqual([{ written: `${vtiJoint} in ${ira}`, missing: [], reason: "not_in_account" }]);
      const rows = (await import("@/copilot/questionFacts")).questionRows(r.allocation.question!.text, r.allocation.question!.about, store(m), r.context.scopeAccountIds);
      expect([rows.accounts.length, rows.holdings.length]).toEqual([0, 0]);
      expect(clarification(rows.unresolved)).toContain("that investment isn't held in every account named with it");
    });
  });
});

describe("Codex's re-review of 17ea818", () => {
  describe("a numbered holding is checked against every account written with it, as shared", () => {
    const IRA = "acc_okafor_rollover_ira";
    const IRA_VTI = "h_okafor_ira_vti";
    const IRA_BND = "h_okafor_ira_bnd";
    /** The joint account as shared, plus a fictional IRA holding VTI and BND; both accounts in scope. */
    const twoAccounts = async () => {
      const m = await load();
      okafor(m, (s) => {
        m.useAtlasStore.setState({
          accounts: [...store(m).accounts, account(IRA, "Okafor Rollover IRA")] as never,
          holdings: [
            ...store(m).holdings,
            holding(IRA_VTI, "Vanguard Total Stock Market ETF", "equity", 120_000, { identifier: { type: "ticker", value: "VTI" } }, IRA),
            holding(IRA_BND, "Vanguard Total Bond Market ETF", "fixed_income", 45_000, { identifier: { type: "ticker", value: "BND" } }, IRA),
          ] as never,
        });
        s.setDraftScope([OKAFOR_ACC, IRA]);
      });
      return m;
    };
    /** One question through a fresh share (one decision per share), as Stratovell AI maps it back. */
    const askedThrough = async (m: M, text: (l: Record<string, string>) => string) => {
      const s = await share(m);
      const label = Object.fromEntries(Object.entries(s.shared.map.refs).map(([l, id]) => [id, l]));
      await ask(s.token, text(label));
      const r = await returned(m, s);
      const { questionRows } = await import("@/copilot/questionFacts");
      const rows = questionRows(r.allocation.question!.text, r.allocation.question!.about, store(m), r.context.scopeAccountIds);
      return { about: r.allocation.question!.about!, rows, label };
    };
    const num = (l: string) => l.split(" ")[1];

    it("“Holding 1 in Account 1 and Account 2” and “Holding 1 in both accounts” ask, with zero editable rows", async () => {
      const m = await twoAccounts();
      const { clarification } = await import("@/copilot/questionFacts");
      for (const phrase of [
        (l: Record<string, string>) => `${l[AAPL]} in ${l[OKAFOR_ACC]} and ${l[IRA]}`,
        (l: Record<string, string>) => `${l[AAPL]} in Accounts ${num(l[OKAFOR_ACC])} and ${num(l[IRA])}`,
        (l: Record<string, string>) => `${l[AAPL]} in both accounts`,
        (l: Record<string, string>) => `${l[AAPL]} in all accounts`,
        (l: Record<string, string>) => `${l[AAPL]} and ${l[VTI]} in ${l[OKAFOR_ACC]} and ${l[IRA]}`,
      ]) {
        const { about, rows, label } = await askedThrough(m, (l) => `What is the cost basis of ${phrase(l)}?`);
        const written = phrase(label);
        expect(about.unresolved, written).toEqual([{ written, missing: [], reason: "not_in_account" }]);
        expect([rows.accounts.length, rows.holdings.length], written).toEqual([0, 0]);
        expect(clarification(rows.unresolved), written).toBe(`Claude's question names \u201c${written}\u201d, and that investment isn't held in every account named with it, so nothing is offered to edit here until it's clear.`);
      }
    });

    it("valid pairs are kept, “Holding 1 in Account 1 and Holding 2 in Account 2” included", async () => {
      const m = await twoAccounts();
      for (const [phrase, ids] of [
        [(l: Record<string, string>) => `${l[AAPL]} in ${l[OKAFOR_ACC]} and ${l[IRA_BND]} in ${l[IRA]}`, [AAPL, IRA_BND]],
        [(l: Record<string, string>) => `${l[VTI]} and ${l[IRA_VTI]} in both accounts`, [VTI, IRA_VTI]],
        [(l: Record<string, string>) => `${l[VTI]} and ${l[IRA_VTI]} in ${l[OKAFOR_ACC]} and ${l[IRA]}`, [VTI, IRA_VTI]],
        [(l: Record<string, string>) => `${l[AAPL]} in ${l[OKAFOR_ACC]}`, [AAPL]],
      ] as const) {
        const { about, rows, label } = await askedThrough(m, (l) => `What is the cost basis of ${phrase(l)}?`);
        expect(about.unresolved, phrase(label)).toBeUndefined();
        expect(rows.holdings.map((h) => h.id), phrase(label)).toEqual(ids);
      }
    });

    it("the pairing is the one shared, even after the holding moves to another account here", async () => {
      const m = await twoAccounts();
      const s = await share(m);
      const label = Object.fromEntries(Object.entries(s.shared.map.refs).map(([l, id]) => [id, l]));
      // After the share, Apple is moved to the IRA here: the question is still read against what was shared.
      m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.id === AAPL ? { ...h, accountId: IRA } : h)) });
      await ask(s.token, `What is the cost basis of ${label[AAPL]} in ${label[IRA]}?`);
      let r = await returned(m, s);
      expect(r.allocation.question!.about!.unresolved).toEqual([{ written: `${label[AAPL]} in ${label[IRA]}`, missing: [], reason: "not_in_account" }]);
      const s2 = await share(m);
      const label2 = Object.fromEntries(Object.entries(s2.shared.map.refs).map(([l, id]) => [id, l]));
      // Shared again after the move, the IRA is where it was shared.
      await ask(s2.token, `What is the cost basis of ${label2[AAPL]} in ${label2[IRA]}?`);
      r = await returned(m, s2);
      expect(r.allocation.question!.about!.unresolved).toBeUndefined();
      expect(r.allocation.question!.about!.holdingIds).toEqual([AAPL]);
    });
  });
});

describe("the privacy check on what is shared", () => {
  it("finds the account number as written, but not four digits inside a salted masked id", () => {
    // Masked ids are salted hashes, so a random salt can put these digits inside one (CI on main, 20 Dec).
    for (const id of ["h_8d4e754542914417", "h_80ab12f4417f389a", "client_44171a2b3c4d5e6f"]) expect(JSON.stringify({ id })).not.toMatch(NAMED);
    for (const leak of ["•••• 4417", "XXXX-4417", "Account 4417", "4417"]) expect(JSON.stringify({ leak })).toMatch(NAMED);
    expect(JSON.stringify({ name: "Okafor Joint Brokerage" })).toMatch(NAMED);
  });
});
