import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import type { ApprovedSnapshot, FxRate, Holding, Recommendation } from "@/domain/types";
import { newRecommendation } from "@/engines/recommendationAmounts";
import { ACC, BONDS, CASH, EQUITY, NOW, holding, load, portfolio, runScripted, scripted, store, textOf, type M, approveAndShow } from "./support/allocationFixture";

vi.mock("puppeteer-core", async () => (await import("./support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("./support/fakeChromium")).chromiumPathModule);

// #119, after the re-review of dc85fe6: an action larger than the position it sells from. The shared evaluator must
// leave it out whole, so it frees no cash, through preview, Add, version approval and both final-PDF paths. Fictional
// data: USD 350,000 equity fund, 125,000 bond fund, 25,000 cash. The rebalance-oversale fixtures were approved, and
// their final PDF issued, by aa1c1c2's own code.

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
const LINKED = "Linked replacements applied whole and cash reserves kept";
const BELOW_ZERO = /can't go below zero/;
const EURUSD: FxRate = { base: "USD", quote: "EUR", rate: 0.8, asOf: "2026-11-27T00:00:00.000Z", source: "ECB" };
const LOAN = "h_alloc_loan";

const fixture = (name: string) => fs.readFileSync(path.join(__dirname, "fixtures", "allocation-aa1c1c2", name), "utf8");
const ids = (m: M) => m.DISCLOSURE_LIBRARY.map((d) => d.id);
const action = (m: M, id: string, type: Recommendation["type"], size: Partial<Recommendation>, holdingId = EQUITY): Recommendation => {
  const h = store(m).holdings.find((x) => x.id === holdingId)!;
  return { ...newRecommendation("USD"), id, title: `Fictional ${type} of ${h.assetName}`, type, relatedHoldingId: holdingId, relatedAccountId: h.accountId, rationale: "Fictional.", actionAmountUnit: "amount", ...size };
};
const rebalance = (m: M, amount: number, extra: Partial<Recommendation> = {}, id = "rec_rebalance") => action(m, id, "rebalance", { actionAmount: amount, ...extra });
const approve = (m: M, ...recs: Recommendation[]) => {
  for (const r of recs) store(m).addDraftEdit(r);
  approveAndShow(m, recs.map((r) => r.id));
};
const fx = (m: M) => ({ reportingCurrency: store(m).client.proposalOutputCurrency, rates: store(m).fxRates });
const live = (m: M) => ({ holdings: m.normalizeHoldings(store(m).holdings, store(m).fxRates, fx(m).reportingCurrency), accounts: store(m).accounts, fx: fx(m) });
/** The draft as the shared evaluator leaves it, by holding, and what it left out. */
async function proposed(m: M) {
  const { applyRecommendationsToProposed } = await import("@/engines/proposalEngine");
  const l = live(m);
  const r = applyRecommendationsToProposed(l.holdings, store(m).recommendations.filter((x) => x.approvedByAdvisor), l.accounts, l.fx);
  const value = (id: string) => r.holdings.find((h: Holding) => h.id === id)?.reportingMarketValue;
  return { value, blocked: r.blocked };
}
const failing = (m: M) => m.workspaceReadiness(store(m) as never, NOW).filter((c) => !c.passed).map((c) => c.label);
const detail = (m: M, label: string) => m.workspaceReadiness(store(m) as never, NOW).find((c) => c.label === label)?.detail ?? "";
const addProblems = (m: M, candidates: Recommendation[]) => {
  const s = store(m);
  return m.candidateProblems({ ...live(m), recommendations: s.recommendations, draft: s.workingDraft, candidates }).join(" ");
};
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
async function refused(m: M) {
  expect(failing(m)).toEqual([EXECUTABLE]);
  expect(detail(m, EXECUTABLE)).toMatch(BELOW_ZERO);
  expect(store(m).approveVersion("Fictional approval.")).toEqual({ ok: false, failing: [EXECUTABLE] });
  expect(await postWorkspace(m)).toMatchObject({ status: 422, failing: [EXECUTABLE] });
}
async function issuable(m: M) {
  expect(failing(m)).toEqual([]);
  const v = store(m).approveVersion("Fictional approval.");
  if (!v.ok) throw new Error(v.failing.join("; "));
  // #183: once readiness passes, a final client document is issued only from an approved version (400), never the workspace.
  expect(await postWorkspace(m)).toMatchObject({ status: 400, error: expect.stringMatching(/approved version/) });
  expect(await postVersion(v.snapshot)).toMatchObject({ status: 200 });
}

// ---------------------------------------------------------------------------
describe("an action that would take an investment below zero is left out whole", () => {
  it.each([
    { what: "a -400,000 rebalance", size: { actionAmount: -400_000 } },
    { what: "a -120% rebalance", size: { actionAmount: -120, actionAmountUnit: "percent" as const } },
    { what: "a negative target value", size: { proposedValue: -50_000, actionAmount: undefined } },
  ])("$what of a 350,000 position: no value moves and no cash is freed", async ({ size }) => {
    const m = await load();
    portfolio(m, "growth");
    const r = action(m, "rec_rebalance", "rebalance", size);
    // Preview and Add.
    expect(addProblems(m, [r])).toMatch(BELOW_ZERO);
    const l = live(m);
    expect(m.previewDraftEdit({ ...l, recommendations: [], draft: store(m).workingDraft, candidate: r })).toMatchObject({ applied: false, position: { before: 350_000, after: 350_000 }, cash: [] });
    const { previewRecommendation } = await import("@/engines/recommendationPreview");
    const card = previewRecommendation({ rec: r, holdings: l.holdings, accounts: l.accounts, recommendations: [], fx: l.fx, sourceDocuments: [] });
    expect(card.state).toBe("cannot_apply");
    expect(card.warnings.map((w) => w.message).join(" ")).toMatch(BELOW_ZERO);
    // Approved anyway: version approval and the final PDF refuse it.
    approve(m, r);
    const p = await proposed(m);
    expect([p.value(EQUITY), p.value(CASH)]).toEqual([350_000, 25_000]);
    expect(p.blocked).toHaveLength(1);
    await refused(m);
  });

  it("names the amount entered and the amount held, in the reporting currency", async () => {
    const m = await load();
    portfolio(m, "growth");
    m.useAtlasStore.setState({ client: { ...store(m).client, proposalOutputCurrency: "EUR" }, fxRates: [EURUSD] });
    approve(m, rebalance(m, -400_000));
    const p = await proposed(m);
    expect(p.value(EQUITY)).toBe(280_000);
    expect(p.blocked[0].reason).toContain("Fictional Equity Fund holds EUR 280,000");
    expect(p.blocked[0].reason).toContain("EUR -40,000");
    expect(p.blocked[0].reason).toContain("entered as USD -400,000");
  });

  it("is judged at its place in saved order, after the actions before it", async () => {
    const m = await load();
    portfolio(m, "growth");
    approve(m, action(m, "rec_first_sale", "reduce", { actionAmount: 200_000 }), rebalance(m, -200_000));
    const p = await proposed(m);
    expect(p.value(EQUITY)).toBe(150_000);
    expect(p.value(CASH)).toBe(225_000);
    await refused(m);
  });

  it("is flagged by the card's preview when only the other approved actions make it too large", async () => {
    const m = await load();
    portfolio(m, "growth");
    approve(m, action(m, "rec_first_sale", "reduce", { actionAmount: 200_000 }));
    const { previewRecommendation } = await import("@/engines/recommendationPreview");
    const l = live(m);
    const card = previewRecommendation({ rec: rebalance(m, -200_000), holdings: l.holdings, accounts: l.accounts, recommendations: store(m).recommendations, fx: l.fx, sourceDocuments: [] });
    expect(card.combined).toMatchObject({ applied: false });
    expect(card.warnings.map((w) => w.message).join(" ")).toMatch(BELOW_ZERO);
  });

  it("leaves a linked group out whole", async () => {
    const m = await load();
    portfolio(m, "growth");
    const linked = { groupId: "grp_fictional", legs: 2 };
    approve(m, rebalance(m, -400_000, { linked }), action(m, "rec_buy", "increase", { actionAmount: 400_000, linked }, BONDS));
    const p = await proposed(m);
    expect([p.value(EQUITY), p.value(BONDS), p.value(CASH)]).toEqual([350_000, 125_000, 25_000]);
    expect(failing(m)).toContain(LINKED);
    expect(detail(m, LINKED)).toMatch(BELOW_ZERO);
    expect(store(m).approveVersion("Fictional approval.").ok).toBe(false);
    expect(await postWorkspace(m)).toMatchObject({ status: 422 });
  });
});

describe("what still applies", () => {
  it.each([
    { what: "an exact exit by amount", size: { actionAmount: -350_000 }, equity: 0, cash: 375_000 },
    { what: "an exact exit by percentage", size: { actionAmount: -100, actionAmountUnit: "percent" as const }, equity: 0, cash: 375_000 },
    { what: "a smaller rebalance", size: { actionAmount: -50_000 }, equity: 300_000, cash: 75_000 },
  ])("$what, through version approval and both final-PDF paths", async ({ size, equity, cash }) => {
    const m = await load();
    portfolio(m, "growth");
    approve(m, action(m, "rec_rebalance", "rebalance", size));
    const p = await proposed(m);
    expect([p.value(EQUITY), p.value(CASH), p.blocked]).toEqual([equity, cash, []]);
    await issuable(m);
  });

  it("an exact exit entered in another currency, despite the conversion's rounding", async () => {
    const m = await load();
    portfolio(m, "growth", undefined, { values: [350_000.07, 125_000, 25_000] });
    m.useAtlasStore.setState({ client: { ...store(m).client, proposalOutputCurrency: "EUR" }, fxRates: [{ ...EURUSD, rate: 0.7 }] });
    approve(m, rebalance(m, -350_000.07));
    const p = await proposed(m);
    expect(p.blocked).toEqual([]);
    expect(p.value(EQUITY)).toBe(0);
  });

  it("an amount that only fits after an earlier purchase", async () => {
    const m = await load();
    portfolio(m, "growth");
    approve(m, action(m, "rec_first_buy", "increase", { actionAmount: 20_000 }), rebalance(m, -370_000));
    const p = await proposed(m);
    expect([p.value(EQUITY), p.blocked]).toEqual([0, []]);
  });

  it.each([
    { what: "borrowing more", amount: -50_000, loan: -150_000 },
    { what: "paying some down", amount: 10_000, loan: -90_000 },
  ])("a liability rebalance, $what", async ({ amount, loan }) => {
    const m = await load();
    portfolio(m, "growth");
    m.useAtlasStore.setState({ holdings: [...store(m).holdings, holding(LOAN, "Fictional Loan", "real_estate", -100_000, { assetClass: "liability", isLiability: true, assetType: "loan" }, ACC)] as never });
    approve(m, action(m, "rec_loan", "rebalance", { actionAmount: amount }, LOAN));
    const p = await proposed(m);
    expect([p.value(LOAN), p.blocked]).toEqual([loan, []]);
  });
});

describe("the proceeds of a refused rebalance never fund an allocation purchase", () => {
  const decision = {
    outcome: "propose_changes",
    headline: "Move to bonds",
    rationale: "A fictional move into the core bond fund.",
    client_basis: [{ question: "objectives", supports: "A fictional reason." }],
    proposed_weights: [{ asset_class: "equity", pct: 0 }, { asset_class: "fixed_income", pct: 95 }, { asset_class: "cash", pct: 5 }],
    alternative: { summary: "Keep today's mix." },
    groups: [{ title: "Buy bonds", rationale: "Into the core bond fund.", legs: [{ holding_id: BONDS, change: "increase", amount: 400_000 }], evidence: ["client.objectives"] }],
  };
  const run = (m: M) => runScripted(m, scripted(m, [() => ({ tools: [{ name: "get_portfolio_overview", input: {} }, { name: "get_scope_overview", input: {} }] }), () => ({ tools: [{ name: "propose_allocation", input: decision }] }), () => ({ text: "Decision returned." })]));

  it("a 400,000 bond purchase is unfunded at proposal and Add time", async () => {
    const m = await load();
    portfolio(m, "growth");
    approve(m, rebalance(m, -400_000));
    const r = await run(m);
    expect(r.allocation.groups[0]).toMatchObject({ legIds: [] });
    expect(r.allocation.groups[0].problem).toContain("cash shortfall");
    expect(addProblems(m, [action(m, "rec_bond_buy", "increase", { actionAmount: 400_000 }, BONDS)])).toContain("cash shortfall");
  });

  it("and, already approved, blocks the version and the final PDF", async () => {
    const m = await load();
    portfolio(m, "growth");
    approve(m, rebalance(m, -400_000), action(m, "rec_bond_buy", "increase", { actionAmount: 400_000 }, BONDS));
    const p = await proposed(m);
    expect([p.value(EQUITY), p.value(BONDS), p.value(CASH)]).toEqual([350_000, 525_000, -375_000]);
    expect(failing(m)).toEqual(expect.arrayContaining(["Proposed trades are funded", EXECUTABLE]));
    expect(store(m).approveVersion("Fictional approval.").ok).toBe(false);
    expect(await postWorkspace(m)).toMatchObject({ status: 422 });
  });
});

describe("a version approved under the earlier rule stays on record and is refused for the real reason", () => {
  const frozen = () => JSON.parse(fixture("rebalance-oversale-funds-purchase.version.json")) as ApprovedSnapshot;
  const restored = async (m: M) => {
    const parsed = m.parseBackup(fixture("rebalance-oversale-funds-purchase.backup.json"), { disclosureIds: ids(m) });
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    expect(await store(m).restoreWorkspace(m.restoredState(parsed.backup, { advisor: store(m).advisor, disclosures: store(m).disclosures }, { replaceFirm: true }))).toEqual({ ok: true });
  };

  it("refuses the version aa1c1c2 approved with equity at -50,000, naming the action", async () => {
    await load();
    const v = frozen();
    expect(v.results.proposed.byClass.find((c) => c.assetClass === "equity")?.value).toBe(-50_000);
    const res = await postVersion(v);
    expect(res.status).toBe(422);
    expect((res as { failing?: string[] }).failing).toContain(EXECUTABLE);
  });

  it("restores with that version intact and can be backed up again", async () => {
    const m = await load();
    await restored(m);
    const [v] = store(m).snapshots;
    expect(v.fingerprint).toBe(frozen().fingerprint);
    expect(v.results).toEqual(frozen().results);
    const out = m.exportBackup(store(m) as never, NOW, { disclosureIds: ids(m) });
    if (!out.ok) throw new Error(out.errors.join("; "));
    expect(m.parseBackup(out.text, { disclosureIds: ids(m) }).ok).toBe(true);
  });

  it("but no new version or final PDF can be made from the restored workspace", async () => {
    const m = await load();
    await restored(m);
    expect(failing(m)).toEqual(expect.arrayContaining(["Proposed trades are funded", EXECUTABLE]));
    expect(store(m).approveVersion("Fictional approval.").ok).toBe(false);
    expect(await postWorkspace(m)).toMatchObject({ status: 422 });
  });

  it("is still shown as it was approved, not re-applied under the new rule", async () => {
    const m = await load();
    const props = m.snapshotTemplateProps(frozen(), { variant: "final", presentation: "meeting", timeZone: "UTC" });
    const shown = (p: typeof props) => textOf(m.renderToStaticMarkup(m.ProposalPdfTemplate(p)));
    expect(shown(props)).toContain("-$50.0K");
    // Under today's rule the same inputs would show a different portfolio from the one the version froze.
    expect(shown({ ...props, evaluator: undefined })).not.toContain("-$50.0K");
  });

  it("still rejects a version whose results were altered", async () => {
    const m = await load();
    const v = frozen();
    v.results.proposed.byClass.find((c) => c.assetClass === "equity")!.value = -10_000;
    expect(m.checkSnapshot(v)).toMatchObject({ ok: false, error: expect.stringContaining("don't match its inputs") });
  });
});
