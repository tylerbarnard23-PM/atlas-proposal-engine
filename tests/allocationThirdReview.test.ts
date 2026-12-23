import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import type { ApprovedSnapshot, FxRate, Recommendation } from "@/domain/types";
import { ACC, BONDS, EQUITY, NOW, load, portfolio, prepare, runScripted, scripted, store, type M, approveAndShow } from "./support/allocationFixture";

vi.mock("puppeteer-core", async () => (await import("./support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("./support/fakeChromium")).chromiumPathModule);

// #119, the third independent review of PR #120 (at aa1c1c2): regressions for its three findings, through the real
// store, shared evaluator, snapshot builder, backup parser and final-PDF route. Fictional data; a scripted stand-in
// or the labelled test provider; no provider call. tests/fixtures/allocation-aa1c1c2/ holds versions that head's own
// code approved (and, but for retained-leg-v1, shouldn't have).

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));
vi.hoisted(() => {
  const data = new Map<string, string>();
  const s = {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
  (globalThis as { window?: unknown }).window = { localStorage: s, location: { search: "" } };
});

beforeEach(() => {
  vi.resetModules();
  (globalThis as { window: { localStorage: Storage } }).window.localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const EXECUTABLE = "Approved actions can be carried out as entered";
const ELIGIBLE = "Allocation actions still eligible";
const EQUITY_NAME = "Fictional Equity Fund";
const EURUSD: FxRate = { base: "USD", quote: "EUR", rate: 0.8, asOf: "2026-11-27T00:00:00.000Z", source: "ECB" };

const version = (name: string) => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "allocation-aa1c1c2", name), "utf8")) as ApprovedSnapshot;
const ids = (m: M) => m.DISCLOSURE_LIBRARY.map((d) => d.id);
const edit = (m: M, id: string, kind: "reduce" | "increase" | "exit", amount?: number, holdingId = EQUITY, reportingCurrency = "USD") =>
  m.positionEditRecommendation({ holding: store(m).holdings.find((h) => h.id === holdingId)!, kind, amount, reportingCurrency, id, now: NOW.toISOString() });
const live = (m: M) => {
  const s = store(m);
  return { holdings: m.normalizeHoldings(s.holdings, s.fxRates, s.client.proposalOutputCurrency), accounts: s.accounts, fx: { reportingCurrency: s.client.proposalOutputCurrency, rates: s.fxRates } };
};
const approved = (m: M) => store(m).recommendations.filter((r) => r.approvedByAdvisor);
const failing = (m: M) => m.workspaceReadiness(store(m) as never, NOW).filter((c) => !c.passed).map((c) => c.label);
const detail = (m: M, label: string) => m.workspaceReadiness(store(m) as never, NOW).find((c) => c.label === label)?.detail ?? "";
async function post(body: object) {
  const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
  const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "p1" }) });
  return { status: res.status, ...(res.status === 200 ? {} : ((await res.json()) as { error: string; failing?: string[] })) };
}
const postWorkspace = (m: M) => {
  const s = store(m);
  return post({ state: { client: s.client, advisor: s.advisor, accounts: s.accounts, holdings: s.holdings, recommendations: s.recommendations, sections: s.proposal.sections, disclosures: s.disclosures.filter((d) => s.proposal.disclosureIds.includes(d.id)), proposal: s.proposal, fxRates: s.fxRates, sourceDocuments: [], fxConfirmation: null, workingDraft: s.workingDraft, alternatives: s.alternatives }, timeZone: "UTC" });
};
const postVersion = (v: ApprovedSnapshot) => post({ snapshot: v, timeZone: "UTC" });
const approve = (m: M) => {
  const v = store(m).approveVersion("Fictional approval.");
  if (!v.ok) throw new Error(v.failing.join("; "));
  return v.snapshot;
};
const unapprove = (m: M, recIds: string[]) => {
  for (const r of store(m).recommendations.filter((x) => recIds.includes(x.id))) store(m).upsertRecommendation({ ...r, approvedByAdvisor: false });
};
async function strategyOnly(m: M) {
  const r = await prepare(m);
  const strategy = r.drafts.find((d) => d.id === r.allocation.strategyDraftId)!;
  expect(store(m).acceptAgentDrafts([strategy], r.context)).toMatchObject({ ok: true });
  return strategy;
}

// ---------------------------------------------------------------------------
describe("finding 1: an explicit amount is compared with the evaluator's own FX conversion", () => {
  /** The strategy and the $365,000 sale approved, the $20,000 buy pending, then EUR reporting at USD 1 = EUR 0.80 and a re-review. */
  async function eur(m: M) {
    portfolio(m, "cash_and_caution");
    const strategy = await strategyOnly(m);
    store(m).addDraftEdit(edit(m, "rec_pending_buy", "increase", 20_000));
    store(m).addDraftEdit(edit(m, "rec_big_sale", "reduce", 365_000));
    approveAndShow(m, [strategy.id, "rec_big_sale"]);
    expect(failing(m)).toContain(EXECUTABLE);
    m.useAtlasStore.setState({ client: { ...store(m).client, proposalOutputCurrency: "EUR" }, fxRates: [EURUSD] });
    store(m).reviewAllocationStrategy(strategy.id, "Reviewed in EUR.");
    return strategy;
  }

  it("the USD sale still fails after switching reporting to EUR and re-reviewing: approval and the workspace final PDF are refused", async () => {
    const m = await load();
    await eur(m);
    expect(store(m).recommendations.find((r) => r.id === "rec_big_sale")).toMatchObject({ currency: "USD", actionAmount: 365_000, approvedByAdvisor: true });
    const v = store(m).approveVersion("Should be refused.");
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.failing).toEqual([EXECUTABLE]);
    expect(detail(m, EXECUTABLE)).toMatch(/Selling EUR 292,000 \(entered as USD 365,000\) of Fictional Equity Fund is more than the EUR 280,000 it holds/);
    const res = await postWorkspace(m);
    expect(res.status).toBe(422);
    expect(res.failing).toEqual([EXECUTABLE]);
  });

  it("the version aa1c1c2 approved with it is refused at issuance", async () => {
    await load();
    const res = await postVersion(version("eur-unfunded-sale.version.json"));
    expect(res.status).toBe(422);
    expect(res.failing).toEqual([EXECUTABLE]);
  });

  it("the funded counterpart (the buy approved too) passes, issues from both paths, and leaves EUR 4,000", async () => {
    const m = await load();
    await eur(m);
    approveAndShow(m, ["rec_pending_buy"]);
    expect(failing(m)).toEqual([]);
    // #183: once readiness passes, a final client document is issued only from an approved version (400), never the workspace.
    expect(await postWorkspace(m)).toMatchObject({ status: 400, error: expect.stringMatching(/approved version/) });
    const v = approve(m);
    expect((await postVersion(v)).status).toBe(200);
    expect(v.results.proposed.byClass.find((c) => c.assetClass === "equity")!.value).toBeCloseTo(4_000, 2);
  });

  it("preview and Add compare the same way: USD and EUR amounts, over and exactly at the position", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution");
    m.useAtlasStore.setState({ client: { ...store(m).client, proposalOutputCurrency: "EUR" }, fxRates: [EURUSD] });
    const s = store(m);
    const problems = (r: Recommendation) => m.candidateProblems({ ...live(m), recommendations: s.recommendations, draft: s.workingDraft, candidates: [r] });
    expect(problems(edit(m, "usd_over", "reduce", 365_000)).join(" ")).toMatch(/entered as USD 365,000/);
    expect(problems(edit(m, "usd_all", "reduce", 350_000))).toEqual([]);
    expect(problems(edit(m, "eur_over", "reduce", 292_000, EQUITY, "EUR")).join(" ")).toMatch(/Selling EUR 292,000 of Fictional Equity Fund is more than the EUR 280,000/);
    expect(problems(edit(m, "eur_all", "reduce", 280_000, EQUITY, "EUR"))).toEqual([]);
  });

  it("a sale of more than 100% of a position is refused like any other oversized sale; 100% passes", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution");
    const s = store(m);
    const pct = (n: number): Recommendation => ({ ...edit(m, `pct_${n}`, "reduce", 1), actionAmount: n, actionAmountUnit: "percent" });
    const problems = (r: Recommendation) => m.candidateProblems({ ...live(m), recommendations: s.recommendations, draft: s.workingDraft, candidates: [r] });
    expect(problems(pct(100))).toEqual([]);
    expect(problems(pct(120)).join(" ")).toMatch(/more than the USD 350,000/);
  });
});

// ---------------------------------------------------------------------------
describe("finding 2: the evaluator's per-action amounts and order", () => {
  /** The three actions, saved in the given order, approved, exported, and restored through the backup parser. */
  async function restored(order: ("sale_leg" | "big_sale" | "buy_leg")[], bondSale = 30_000) {
    const source = await load();
    portfolio(source, "growth");
    const linked = { groupId: "grp_mix", legs: 2 };
    const actions = {
      sale_leg: { ...edit(source, "rec_link_sale", "reduce", bondSale, BONDS), linked },
      big_sale: edit(source, "rec_big_sale", "reduce", 365_000),
      buy_leg: { ...edit(source, "rec_link_buy", "increase", 30_000), linked },
    };
    for (const k of order) store(source).addDraftEdit(actions[k]);
    approveAndShow(source, order.map((k) => actions[k].id));
    const exported = source.exportBackup(store(source) as never, NOW, { disclosureIds: ids(source) });
    if (!exported.ok) throw new Error(exported.errors.join("; "));
    vi.resetModules();
    (globalThis as { window: { localStorage: Storage } }).window.localStorage.clear();
    const m = await load();
    const parsed = m.parseBackup(exported.text, { disclosureIds: ids(m) });
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    expect(await store(m).restoreWorkspace(m.restoredState(parsed.backup, { advisor: store(m).advisor, disclosures: store(m).disclosures }, { replaceFirm: true }))).toEqual({ ok: true });
    expect(approved(m).map((r) => r.id)).toEqual(order.map((k) => actions[k].id));
    return m;
  }
  const equityAfter = (m: M) => {
    const { holdings, accounts, fx } = live(m);
    return m.evaluateDesk({ holdings, accounts, fx, recommendations: store(m).recommendations, draft: store(m).workingDraft, view: "approved" }).positions.find((p) => p.id === EQUITY)!.proposed;
  };

  it("linked bond sale, equity sale, linked equity buy: the middle sale fails (the evaluator applies it before the buy)", async () => {
    const m = await restored(["sale_leg", "big_sale", "buy_leg"]);
    // What the evaluator does with this order: the sale is cut to 350,000, then the buy adds 30,000.
    expect(equityAfter(m)).toBe(30_000);
    expect(failing(m)).toContain(EXECUTABLE);
    expect(detail(m, EXECUTABLE)).toMatch(/Selling USD 365,000 of Fictional Equity Fund is more than the USD 350,000 it holds at that point/);
    expect(store(m).approveVersion("Should be refused.").ok).toBe(false);
    const res = await postWorkspace(m);
    expect(res.status).toBe(422);
    expect(res.failing).toContain(EXECUTABLE);
  });

  it("the version aa1c1c2 approved in that order is refused at issuance", async () => {
    await load();
    const res = await postVersion(version("mixed-order-oversale.version.json"));
    expect(res.status).toBe(422);
    expect(res.failing).toContain(EXECUTABLE);
  });

  it("with the linked buy before the sale it is valid, leaves 15,000 of equity, and issues from both paths", async () => {
    const m = await restored(["sale_leg", "buy_leg", "big_sale"]);
    expect(equityAfter(m)).toBe(15_000);
    expect(failing(m)).toEqual([]);
    // #183: once readiness passes, a final client document is issued only from an approved version (400), never the workspace.
    expect(await postWorkspace(m)).toMatchObject({ status: 400, error: expect.stringMatching(/approved version/) });
    expect((await postVersion(approve(m))).status).toBe(200);
  });

  it("linked groups stay all-or-none: an oversized linked sale drops the whole group, so its buy can't fund the later sale", async () => {
    const m = await restored(["sale_leg", "buy_leg", "big_sale"], 200_000);
    expect(failing(m)).toEqual(expect.arrayContaining([EXECUTABLE, "Linked replacements applied whole and cash reserves kept"]));
    expect(detail(m, EXECUTABLE)).toMatch(/more than the USD 350,000/);
    expect((await postWorkspace(m)).status).toBe(422);
  });

  it("preview and Add use the same order", async () => {
    const m = await load();
    portfolio(m, "growth");
    const linked = { groupId: "grp_mix", legs: 2 };
    const sale = { ...edit(m, "rec_link_sale", "reduce", 30_000, BONDS), linked };
    const big = edit(m, "rec_big_sale", "reduce", 365_000);
    const buy = { ...edit(m, "rec_link_buy", "increase", 30_000), linked };
    const s = store(m);
    const problems = (c: Recommendation[]) => m.candidateProblems({ ...live(m), recommendations: s.recommendations, draft: s.workingDraft, candidates: c });
    expect(problems([sale, big, buy]).join(" ")).toMatch(/Selling USD 365,000/);
    expect(problems([sale, buy, big])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
describe("finding 3: approved allocation actions are rechecked against the facts being issued", () => {
  type Leg = { holding_id: string; change: "reduce" | "increase"; amount: number };
  const decision = (legs: Leg[]) => ({
    outcome: "propose_changes",
    headline: "Raise cash for the withdrawal",
    rationale: "The withdrawal falls within a year, so its amount is held in cash.",
    client_basis: [{ question: "liquidity", supports: "A withdrawal within a year should not depend on equities not falling first." }],
    proposed_weights: [{ asset_class: "equity", pct: 60 }, { asset_class: "fixed_income", pct: legs.length > 1 ? 35 : 25 }, { asset_class: "cash", pct: legs.length > 1 ? 5 : 15 }],
    alternative: { summary: "Keep today's mix and sell at the time of the withdrawal." },
    groups: [{ title: "Change", rationale: "From the equity fund.", legs, evidence: ["client.objectives"] }],
  });
  const SINGLE: Leg[] = [{ holding_id: EQUITY, change: "reduce", amount: 50_000 }];
  const LINKED: Leg[] = [{ holding_id: EQUITY, change: "reduce", amount: 50_000 }, { holding_id: BONDS, change: "increase", amount: 50_000 }];
  const run = (m: M, legs: Leg[]) =>
    runScripted(m, scripted(m, [() => ({ tools: [{ name: "get_portfolio_overview", input: {} }, { name: "get_scope_overview", input: {} }] }), () => ({ tools: [{ name: "propose_allocation", input: decision(legs) }] }), () => ({ text: "Decision returned." })]));
  /** The strategy and its legs added, approved and saved as version 1. */
  async function proposed(legs: Leg[]) {
    const m = await load();
    portfolio(m, "cash_and_caution");
    const r = await run(m, legs);
    expect(store(m).acceptAgentDrafts(r.drafts, r.context)).toMatchObject({ ok: true });
    const strategyId = r.allocation.strategyDraftId!;
    const legIds = r.drafts.filter((d) => d.id !== strategyId).map((d) => d.id);
    expect(legIds.length).toBe(legs.length);
    approveAndShow(m, [strategyId, ...legIds]);
    return { m, r, strategyId, legIds, v1: approve(m) };
  }
  const retain = (m: M, names = [EQUITY_NAME]) => {
    store(m).setDiscoveryAnswer("securitiesToRetain", { securities: names });
    store(m).recordDiscoveryReview();
  };
  const lockUp = (m: M, holdingId = EQUITY) => store(m).patchHolding(holdingId, { liquidity: "lockup" });

  const CASES = [
    { name: "single-leg sale, holding then retained", legs: SINGLE, change: (m: M) => retain(m), why: /Fictional Equity Fund is a security the client wants to retain/ },
    { name: "single-leg sale, holding then locked up", legs: SINGLE, change: (m: M) => lockUp(m), why: /Fictional Equity Fund is recorded as a lock-up/ },
    { name: "linked group, sold holding then retained", legs: LINKED, change: (m: M) => retain(m), why: /Fictional Equity Fund is a security the client wants to retain/ },
    { name: "linked group, sold holding then locked up", legs: LINKED, change: (m: M) => lockUp(m), why: /Fictional Equity Fund is recorded as a lock-up/ },
    { name: "linked group, bought holding then locked up", legs: LINKED, change: (m: M) => lockUp(m, BONDS), why: /Fictional Core Bond Fund is recorded as a lock-up: confirm it accepts new investment/ },
  ];

  it.each(CASES)("$name: a re-review doesn't clear it; removing the action does; version 1 reissues from its frozen facts", async ({ legs, change, why }) => {
    const { m, strategyId, legIds, v1 } = await proposed(legs);
    const frozen = JSON.stringify(v1);
    change(m);
    store(m).reviewAllocationStrategy(strategyId, "Reviewed after the change.");
    const v2 = store(m).approveVersion("Should be refused.");
    expect(v2.ok).toBe(false);
    if (!v2.ok) expect(v2.failing).toContain(ELIGIBLE);
    if (!v2.ok) expect(v2.failing).not.toContain("Allocation strategies reviewed against current facts");
    expect(detail(m, ELIGIBLE)).toMatch(why);
    const res = await postWorkspace(m);
    expect(res.status).toBe(422);
    expect(res.failing).toContain(ELIGIBLE);
    // Version 1 is judged on what it froze, and is unchanged.
    expect(m.snapshotReadiness(v1, NOW).filter((c) => !c.passed)).toEqual([]);
    expect((await postVersion(v1)).status).toBe(200);
    expect(JSON.stringify(store(m).snapshots[0])).toBe(frozen);
    // Removing the action (a linked group as a whole) resolves it: the strategy alone can be version 2.
    unapprove(m, legIds);
    expect(failing(m)).toEqual([]);
    // #183: once readiness passes, a final client document is issued only from an approved version (400), never the workspace.
    expect(await postWorkspace(m)).toMatchObject({ status: 400, error: expect.stringMatching(/approved version/) });
    expect((await postVersion(approve(m))).status).toBe(200);
  });

  it("correcting what's recorded and reviewing it again also resolves it", async () => {
    const { m, strategyId } = await proposed(SINGLE);
    retain(m);
    store(m).reviewAllocationStrategy(strategyId, "Reviewed after the change.");
    expect(failing(m)).toEqual([ELIGIBLE]);
    retain(m, []);
    store(m).reviewAllocationStrategy(strategyId, "Retention withdrawn.");
    expect(failing(m)).toEqual([]);
  });

  it("a purchase is rechecked in its own direction: a later restricted investment blocks the bought holding", async () => {
    const { m, strategyId } = await proposed(LINKED);
    m.useAtlasStore.setState({ client: { ...store(m).client, restrictedSecurities: ["Fictional Core Bond Fund"] } });
    store(m).recordDiscoveryReview();
    store(m).reviewAllocationStrategy(strategyId, "Reviewed after the change.");
    expect(failing(m)).toContain(ELIGIBLE);
    expect(detail(m, ELIGIBLE)).toMatch(/Fictional Core Bond Fund is a restricted investment/);
  });

  it("legs approved without the strategy are still rechecked", async () => {
    const { m, strategyId } = await proposed(SINGLE);
    unapprove(m, [strategyId]);
    lockUp(m);
    expect(failing(m)).toEqual([ELIGIBLE]);
    expect((await postWorkspace(m)).status).toBe(422);
  });

  it("the strategy approved without its legs needs only the re-review", async () => {
    const { m, strategyId, legIds, v1 } = await proposed(LINKED);
    unapprove(m, legIds);
    retain(m);
    store(m).reviewAllocationStrategy(strategyId, "Reviewed after the change.");
    expect(failing(m)).toEqual([]);
    expect(m.workspaceReadiness(store(m) as never, NOW).some((c) => c.label === ELIGIBLE)).toBe(false);
    const v2 = approve(m);
    expect((await postVersion(v2)).status).toBe(200);
    expect((await postVersion(v1)).status).toBe(200);
  });

  it.each([{ name: "a single leg", legs: SINGLE }, { name: "a linked group", legs: LINKED }])("a duplicated alternative's copies are still recognised: $name", async ({ legs }) => {
    const { m, strategyId, legIds } = await proposed(legs);
    store(m).duplicateDraft("Copy");
    const copies = store(m).recommendations.filter((r) => store(m).workingDraft.memberIds.includes(r.id));
    unapprove(m, [strategyId, ...legIds]);
    approveAndShow(m, copies.map((r) => r.id));
    retain(m);
    expect(failing(m)).toContain(ELIGIBLE);
  });

  it("the marker survives export and restore", async () => {
    const { m, legIds } = await proposed(SINGLE);
    const exported = m.exportBackup(store(m) as never, NOW, { disclosureIds: ids(m) });
    if (!exported.ok) throw new Error(exported.errors.join("; "));
    const strategy = store(m).recommendations.find((r) => r.allocationStrategy)!.allocationStrategy!;
    for (const b of [exported.backup.engagement, exported.backup.engagement.snapshots[0].inputs]) {
      expect(b.recommendations.find((r: Recommendation) => r.id === legIds[0])).toHaveProperty("allocationLeg", { groupId: strategy.groupIds[0] });
    }
  });

  it("records saved before the marker (aa1c1c2): version 1 reissues, and the version 2 it approved is refused", async () => {
    await load();
    const v1 = version("retained-leg-v1.version.json");
    const v2 = version("retained-leg-v2.version.json");
    expect(v1.inputs.recommendations.some((r) => "allocationLeg" in r)).toBe(false);
    expect((await postVersion(v1)).status).toBe(200);
    const res = await postVersion(v2);
    expect(res.status).toBe(422);
    expect(res.failing).toEqual([ELIGIBLE]);
  });

  it("preview/Add: an earlier proposal can't be added after the change, and a new one refuses the leg", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution");
    const before = await run(m, SINGLE);
    retain(m);
    const add = store(m).acceptAgentDrafts(before.drafts, before.context);
    expect(add.ok).toBe(false);
    if (!add.ok) expect(add.error).toMatch(/workspace changed/i);
    const after = await run(m, SINGLE);
    expect(after.allocation.groups[0].problem).toMatch(/wants to retain/);
    expect(after.drafts.filter((d) => d.relatedHoldingId)).toEqual([]);
  });

  it("an advisor's own action isn't newly gated on retention (unchanged)", async () => {
    const m = await load();
    portfolio(m, "growth");
    store(m).addDraftEdit(edit(m, "rec_manual", "reduce", 50_000));
    approveAndShow(m, ["rec_manual"]);
    retain(m);
    expect(failing(m)).toEqual([]);
    expect(m.workspaceReadiness(store(m) as never, NOW).some((c) => c.label === ELIGIBLE)).toBe(false);
  });

  void ACC;
});
