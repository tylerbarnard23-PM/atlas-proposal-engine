import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import type { Recommendation } from "@/domain/types";
import { ACC, BONDS, CASH, EQUITY, NOW, account, holding, load, portfolio, store, textOf, type M } from "./support/allocationFixture";

// Recommendation builder: Keep current or Move toward my model, compared on the same scope, model and funding rules
// (RECOMMENDATION_KEEP_OR_MOVE.md). Shares the fixture and helpers of recommendationBuilder.test.ts. Recommendation builder (#128's second slice). The editor shows current value, proposed value, net change and
// the account supplying the cash beside the action, from the one engine simulation; the saved card and the PDF
// print the same text. A reasoned Keep current can be approved and issued; one without a reason, or beside
// approved changes, can't. Fictional one-account portfolio: USD 500,000, of which USD 25,000 is cash.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

const storage = vi.hoisted(() => {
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
  return s;
});

beforeEach(() => {
  vi.resetModules();
  storage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const T = "2026-11-27T12:00:00Z";
const rec = (id: string, patch: Partial<Recommendation>): Recommendation => ({
  id,
  title: id,
  type: "increase",
  currency: "USD",
  rationale: "Fictional rationale.",
  priority: "medium",
  status: "draft",
  includeInPdf: true,
  approvedByAdvisor: false,
  createdAt: T,
  updatedAt: T,
  ...patch,
});
const buyBonds = (id: string, amount: number, approved = false) =>
  rec(id, { title: `Add ${amount.toLocaleString("en-US")} to the core bond fund`, relatedHoldingId: BONDS, relatedAccountId: ACC, actionAmount: amount, actionAmountUnit: "amount", approvedByAdvisor: approved, status: approved ? "approved" : "draft" });

async function engines() {
  return {
    ...(await import("@/engines/keepOrMove")),
    KeepOrMovePanel: (await import("@/components/recommendations/KeepOrMovePanel")).KeepOrMovePanel,
    ...(await import("@/engines/recommendationPreview")),
    ...(await import("@/engines/complianceEngine")),
    ...(await import("@/engines/keepCurrent")),
    ...(await import("@/engines/bulkApproval")),
    ...(await import("@/components/recommendations/recEffect")),
    RecPreview: (await import("@/components/recommendations/RecPreview")).RecPreview,
  };
}


function compare(m: M, e: Awaited<ReturnType<typeof engines>>) {
  const s = store(m);
  return e.compareKeepAndMove({ holdings: m.normalizeHoldings(s.holdings, s.fxRates, "USD"), accounts: s.accounts, recommendations: s.recommendations, draft: s.workingDraft, fx: { reportingCurrency: "USD", rates: s.fxRates, now: NOW } });
}
function model(m: M) {
  store(m).setDraftTarget("equity", 60);
  store(m).setDraftTarget("fixed_income", 30);
  store(m).setDraftTarget("cash", 10);
}
function inDraft(m: M, r: Recommendation) {
  store(m).upsertRecommendation(r);
  store(m).setDraftMember(r.id, true);
}

const trim = (amount: number) => rec("rec_trim", { type: "reduce", title: `Trim ${amount.toLocaleString("en-US")} from the equity fund`, relatedHoldingId: EQUITY, relatedAccountId: ACC, actionAmount: amount, actionAmountUnit: "amount" });
const panelText = (m: M, e: Awaited<ReturnType<typeof engines>>, approvedNow = "Approved now: nothing yet.") =>
  textOf(m.renderToStaticMarkup(React.createElement(e.KeepOrMovePanel, { data: compare(m, e), approvedNow, onKeepCurrent: () => {} })));

describe("Keep current or Move toward my model, on the same rules", () => {
  it("a draft that reaches the model: both sides on the same scope and model; Keep is today's mix, Move is the desk's result", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    model(m);
    inDraft(m, trim(50_000));
    inDraft(m, buyBonds("rec_bonds", 25_000));
    const c = compare(m, e);
    expect(c.hasModel).toBe(true);
    expect(c.scope).toEqual({ chosen: true, accounts: [{ id: ACC, name: "Fictional Taxable Account" }] });
    const weights = (side: typeof c.keep) => side.rows.map((r) => [r.assetClass, r.pct, r.targetPct]);
    expect(weights(c.keep)).toEqual([["equity", 70, 60], ["fixed_income", 25, 30], ["cash", 5, 10]]);
    expect(weights(c.move)).toEqual([["equity", 60, 60], ["fixed_income", 30, 30], ["cash", 10, 10]]);
    expect([c.keep.offModel, c.move.offModel]).toEqual([10, 0]);
    expect(c.keep.actions).toEqual([]);
    expect(c.move.actions.map((a) => a.id)).toEqual(["rec_trim", "rec_bonds"]);
    expect(c.keep.cash.map((x) => [x.before, x.after])).toEqual([[25_000, 25_000]]);
    expect(c.move.cash.map((x) => [x.before, x.after])).toEqual([[25_000, 50_000]]);
    expect([c.keep.funded, c.move.funded]).toEqual([true, true]);

    // Move is exactly the Allocation desk's draft result; Keep is the same draft with no actions.
    const s = store(m);
    const desk = m.evaluateDesk({ holdings: m.normalizeHoldings(s.holdings, s.fxRates, "USD"), accounts: s.accounts, recommendations: s.recommendations, draft: s.workingDraft, fx: { reportingCurrency: "USD", rates: s.fxRates, now: NOW }, view: "draft" });
    expect(c.move.rows.map((r) => r.pct)).toEqual(desk.rows.map((r) => r.proposedPct));
    expect(c.move.cash.map((x) => x.after)).toEqual(desk.cash.map((x) => x.proposed));

    const text = panelText(m, e);
    expect(text).toContain("Same scope and funding rules on both sides: Fictional Taxable Account.");
    expect(text).toContain("Keep current No actions. Asset class Weight Model Equity 70.0% 60.0% Fixed Income 25.0% 30.0% Cash & Equivalents 5.0% 10.0% Off your model: 10.0 percentage points Cash: Fictional Taxable Account $25,000.00 Funding: nothing to fund.");
    expect(text).toContain("Move toward my model 2 actions: Trim 50,000 from the equity fund; Add 25,000 to the core bond fund");
    expect(text).toContain("Off your model: 0.0 percentage points Cash: Fictional Taxable Account $25,000.00 → $50,000.00 Funding: funded within each account's cash.");
    // Nothing is saved, approved or applied by the comparison.
    expect(store(m).recommendations.every((r) => !r.approvedByAdvisor)).toBe(true);
  });

  it("an underfunded draft: Move names the account and its shortfall; Keep stays funded", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    model(m);
    inDraft(m, buyBonds("rec_bonds", 40_000));
    const c = compare(m, e);
    expect(c.move.funded).toBe(false);
    expect(c.move.shortfalls.map((x) => [x.accountName, x.shortfall])).toEqual([["Fictional Taxable Account", 15_000]]);
    expect(c.keep.funded).toBe(true);
    // The desk's own weight goes negative with the cash; it's printed with a true minus, beside the shortfall.
    expect(panelText(m, e)).toContain("Cash & Equivalents −3.0% 10.0% Off your model: 13.0 percentage points Cash: Fictional Taxable Account $25,000.00 → −$15,000.00 Fictional Taxable Account short $15,000.00.");
  });

  it("the account's funding rule applies to both sides: a draft that ends below the reserve says so", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    model(m);
    store(m).setAccountFunding(ACC, { cashHoldingId: CASH, reserve: 20_000, reserveCurrency: "USD" });
    inDraft(m, buyBonds("rec_bonds", 10_000));
    const c = compare(m, e);
    expect(c.keep.belowReserve).toEqual([]);
    expect(c.move.belowReserve).toEqual([{ accountId: ACC, accountName: "Fictional Taxable Account", reserve: 20_000, headroom: -5_000, currency: "USD" }]);
    expect(c.move.funded).toBe(false);
    expect(panelText(m, e)).toContain("Fictional Taxable Account's eligible cash ends below its $20,000.00 reserve (−$5,000.00 headroom).");
  });

  it("the advisor's Keep current is started from the panel, and what's approved now is stated", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    model(m);
    let started = 0;
    const html = m.renderToStaticMarkup(React.createElement(e.KeepOrMovePanel, { data: compare(m, e), approvedNow: "Approved now: Keep current.", onKeepCurrent: () => started++ }));
    expect(textOf(html)).toContain("Keep current holdings Open the Allocation desk Approved now: Keep current.");
    expect(html).toContain('href="/engagement/proposal/allocation"');
    expect(started).toBe(0);
  });

  it("without a model there's nothing to move toward: no panel", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    inDraft(m, buyBonds("rec_bonds", 20_000));
    expect(compare(m, e).hasModel).toBe(false);
    expect(m.renderToStaticMarkup(React.createElement(e.KeepOrMovePanel, { data: compare(m, e), approvedNow: "", onKeepCurrent: () => {} }))).toBe("");
  });
});

describe("what the evaluator couldn't apply, and how complete the model is (owner review of d172a45)", () => {
  it("a purchase with no exchange rate: Move isn't 'funded'; it names the action and why funding can't be verified", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    model(m);
    // EUR 10,000 into the USD bond fund, and no EUR/USD rate on file.
    inDraft(m, rec("rec_eur", { title: "Add EUR 10,000 to the core bond fund", currency: "EUR", relatedHoldingId: BONDS, relatedAccountId: ACC, actionAmount: 10_000, actionAmountUnit: "amount" }));
    const c = compare(m, e);
    expect(c.move.notApplied).toHaveLength(1);
    const [n] = c.move.notApplied;
    expect(n).toMatchObject({ recommendationId: "rec_eur", title: "Add EUR 10,000 to the core bond fund" });
    expect(n.reason).toMatch(/EUR/);
    expect(c.move.fundingStatus).toBe("unverified");
    expect(c.move.funded).toBe(false);
    // Keep current applies nothing, so nothing is unapplied there.
    expect(c.keep).toMatchObject({ notApplied: [], fundingStatus: "funded", funded: true });
    const html = m.renderToStaticMarkup(React.createElement(e.KeepOrMovePanel, { data: c, approvedNow: "", onKeepCurrent: () => {} }));
    const text = textOf(html);
    expect(text).toContain(`Funding can't be verified: “Add EUR 10,000 to the core bond fund” wasn't applied: ${n.reason}`);
    expect(text).not.toContain("funded within each account's cash");
    expect(html).toContain('data-testid="kom-move" data-funded="no" data-funding-status="unverified"');
  });

  it("a complete 100% equity model against a 100% bonds portfolio is 100 points off: the held class's implied target is 0%", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth", undefined, { values: [0, 500_000, 0] });
    store(m).setDraftTarget("equity", 100);
    const c = compare(m, e);
    expect(c.model).toEqual({ kind: "complete", targetSum: 100 });
    const bonds = c.keep.rows.find((r) => r.assetClass === "fixed_income")!;
    const equity = c.keep.rows.find((r) => r.assetClass === "equity")!;
    expect([bonds.pct, bonds.targetPct, bonds.impliedTarget]).toEqual([100, 0, true]);
    expect([equity.pct, equity.targetPct, equity.impliedTarget]).toEqual([0, 100, false]);
    expect(c.keep.offModel).toBe(100);
    expect(c.move.offModel).toBe(100);
    const text = panelText(m, e);
    expect(text).toContain("Fixed Income 100.0% 0.0% (implied)");
    expect(text).toContain("Off your model: 100.0 percentage points");
    expect(text).not.toContain("Partial model");
  });

  it("a partial model is labelled, and the overall distance is withheld", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    store(m).setDraftTarget("equity", 60);
    const c = compare(m, e);
    expect(c.model).toEqual({ kind: "partial", targetSum: 60 });
    expect([c.keep.offModel, c.move.offModel]).toEqual([null, null]);
    // Classes without a target aren't given one.
    expect(c.keep.rows.filter((r) => r.impliedTarget)).toEqual([]);
    const text = panelText(m, e);
    expect(text).toContain("Partial model: targets cover 60.0% of the scope. Classes without a target aren't compared, so the overall distance isn't shown.");
    expect(text).toContain("Equity 70.0% 60.0%");
    expect(text).toContain("Off your model: not shown for a partial model");
  });
});

describe("an in-scope holding with no usable value makes the distance unavailable (owner review of 5e3fbb2)", () => {
  const BOND = "h_unvalued_bond";
  const OUTSIDE = "acc_outside_scope";
  /** A 100% equity model over USD 100 of valued equity, plus a bond: in scope or outside it, valued or not. */
  async function setUp(bond: { valued: boolean; inScope: boolean }) {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth", (s) => {
      const accounts = bond.inScope ? s.accounts : [...s.accounts, account(OUTSIDE, "Fictional Outside Account")];
      const equity = s.holdings.find((h) => h.id === EQUITY)!;
      m.useAtlasStore.setState({
        accounts: accounts as never,
        holdings: [
          { ...equity, nativeMarketValue: 100 },
          // EUR with no EUR/USD rate on file: no usable value in USD.
          holding(BOND, "Fictional Bond", "fixed_income", 100, bond.valued ? {} : { currency: "EUR" }, bond.inScope ? ACC : OUTSIDE),
        ] as never,
      });
    });
    store(m).setDraftScope([ACC]);
    store(m).setDraftTarget("equity", 100);
    return { m, e, c: compare(m, e) };
  }

  it("unvalued bond in scope: both sides say the distance is unavailable until the bond can be valued", async () => {
    const { m, e, c } = await setUp({ valued: false, inScope: true });
    expect(c.model.kind).toBe("complete");
    const reason = "unavailable until Fictional Bond can be valued in USD";
    for (const side of [c.keep, c.move]) {
      expect(side.offModel).toBeNull();
      expect(side.offModelUnavailable).toBe(reason);
    }
    const html = m.renderToStaticMarkup(React.createElement(e.KeepOrMovePanel, { data: c, approvedNow: "", onKeepCurrent: () => {} }));
    const lines = [...html.matchAll(/data-testid="kom-(keep|move)-off-model"[^>]*>([\s\S]*?)<\/div>/g)].map((x) => textOf(x[2]).trim());
    expect(lines).toEqual([`Off your model: ${reason}`, `Off your model: ${reason}`]);
  });

  it("the same bond valued at USD 100: both sides show 50.0 points", async () => {
    const { m, e, c } = await setUp({ valued: true, inScope: true });
    expect([c.keep.offModel, c.move.offModel]).toEqual([50, 50]);
    expect([c.keep.offModelUnavailable, c.move.offModelUnavailable]).toEqual([null, null]);
    const text = textOf(m.renderToStaticMarkup(React.createElement(e.KeepOrMovePanel, { data: c, approvedNow: "", onKeepCurrent: () => {} })));
    expect(text.match(/Off your model: 50\.0 percentage points/g)).toHaveLength(2);
  });

  it("control: an unvalued holding outside the selected scope leaves the distance available", async () => {
    const { c } = await setUp({ valued: false, inScope: false });
    expect(c.scope.accounts.map((a) => a.id)).toEqual([ACC]);
    expect([c.keep.offModel, c.move.offModel]).toEqual([0, 0]);
    expect([c.keep.offModelUnavailable, c.move.offModelUnavailable]).toEqual([null, null]);
  });
});

describe("funding the comparison can't verify (Codex review of 38ae84f)", () => {
  it("a purchase whose linked holding was deleted is listed as not applied, with its reason, and is never 'funded'", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    model(m);
    inDraft(m, buyBonds("rec_bonds", 20_000));
    // Deleting the holding keeps the recommendation and its draft membership (marked for review).
    store(m).removeHolding(BONDS);
    expect(store(m).workingDraft.memberIds).toContain("rec_bonds");
    const c = compare(m, e);
    expect(c.move.notApplied).toEqual([
      { recommendationId: "rec_bonds", title: "Add 20,000 to the core bond fund", reason: `its holding ${BONDS} was removed, so it isn't applied and moves no cash` },
    ]);
    expect(c.move.fundingStatus).toBe("unverified");
    expect(c.move.funded).toBe(false);
    // Nothing was bought: Move's cash is today's.
    expect(c.move.cash.map((x) => [x.before, x.after])).toEqual([[25_000, 25_000]]);
    expect(c.keep).toMatchObject({ notApplied: [], fundingStatus: "funded" });
    const html = m.renderToStaticMarkup(React.createElement(e.KeepOrMovePanel, { data: c, approvedNow: "", onKeepCurrent: () => {} }));
    expect(textOf(html)).toContain(`Funding can't be verified: “Add 20,000 to the core bond fund” wasn't applied: its holding ${BONDS} was removed, so it isn't applied and moves no cash`);
    expect(textOf(html)).not.toContain("funded within each account's cash");
    expect(html).toContain('data-testid="kom-move" data-funded="no" data-funding-status="unverified"');
  });

  const eurReserve = (m: M) =>
    m.useAtlasStore.setState((s) => ({ accounts: s.accounts.map((a) => (a.id === ACC ? { ...a, funding: { cashHoldingId: CASH, reserve: 20_000, reserveCurrency: "EUR" as const } } : a)) }));

  it("a saved EUR 20,000 reserve whose designated cash was removed keeps its EUR label and says why it can't be verified", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    model(m);
    inDraft(m, trim(10_000));
    eurReserve(m);
    store(m).removeHolding(CASH);
    const c = compare(m, e);
    for (const side of [c.keep, c.move]) {
      // Not a measured shortfall: nothing is known to be below the reserve.
      expect(side.belowReserve).toEqual([]);
      expect(side.reserveUnverified).toEqual([{ accountId: ACC, accountName: "Fictional Taxable Account", reserve: 20_000, reserveCurrency: "EUR", reason: "its designated eligible cash was removed" }]);
    }
    // Keep current applies nothing: its funding can't be verified. Move's sale is left out by the evaluator itself (the
    // rule doesn't resolve), with that reason: not funded, and still no claim that cash is below the reserve.
    expect(c.keep.fundingStatus).toBe("unverified");
    expect(c.move.fundingStatus).toBe("not_funded");
    expect(c.move.leftOut).toEqual([{ recommendationIds: ["rec_trim"], reason: `Fictional Taxable Account's eligible cash ${CASH} was removed, so this action can't be funded. Choose its eligible cash again.` }]);
    const text = panelText(m, e);
    expect(text).toContain("Funding can't be verified: Fictional Taxable Account's EUR 20,000.00 reserve can't be checked: its designated eligible cash was removed.");
    expect(text).toContain(`Left out: Fictional Taxable Account's eligible cash ${CASH} was removed, so this action can't be funded. Choose its eligible cash again. Funding can't be verified: Fictional Taxable Account's EUR 20,000.00 reserve can't be checked: its designated eligible cash was removed.`);
    expect(text).not.toContain("$20,000.00 reserve");
    expect(text).not.toContain("ends below");
  });

  it("the same EUR reserve on cash now valued in USD keeps EUR and names both currencies; a USD reserve the cash really falls below is a measured shortfall", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    model(m);
    inDraft(m, buyBonds("rec_bonds", 10_000));
    eurReserve(m);
    const c = compare(m, e);
    for (const side of [c.keep, c.move]) {
      expect(side.belowReserve).toEqual([]);
      expect(side.reserveUnverified).toEqual([{ accountId: ACC, accountName: "Fictional Taxable Account", reserve: 20_000, reserveCurrency: "EUR", reason: "its designated eligible cash is valued in USD, but the reserve was set in EUR" }]);
    }
    expect(c.keep.fundingStatus).toBe("unverified");
    // The evaluator leaves the purchase out until the reserve is restated: not funded, for that reason.
    expect(c.move.fundingStatus).toBe("not_funded");
    expect(c.move.leftOut.map((u) => u.reason)).toEqual([`Fictional Taxable Account's eligible cash ${CASH} is valued in USD, but its reserve was set in EUR, so this action can't be funded. Restate its reserve in the Allocation desk.`]);
    const text = panelText(m, e);
    expect(text).toContain("Fictional Taxable Account's EUR 20,000.00 reserve can't be checked: its designated eligible cash is valued in USD, but the reserve was set in EUR.");
    expect(text).not.toContain("$20,000.00 reserve");

    // Control: a USD 20,000 reserve on the same cash is measured: USD 15,000 left is USD 5,000 below it.
    store(m).setAccountFunding(ACC, { cashHoldingId: CASH, reserve: 20_000, reserveCurrency: "USD" });
    const measured = compare(m, e);
    expect(measured.move.reserveUnverified).toEqual([]);
    expect(measured.move.belowReserve).toEqual([{ accountId: ACC, accountName: "Fictional Taxable Account", reserve: 20_000, headroom: -5_000, currency: "USD" }]);
    expect(measured.move.fundingStatus).toBe("not_funded");
    expect(panelText(m, e)).toContain("Fictional Taxable Account's eligible cash ends below its $20,000.00 reserve (−$5,000.00 headroom).");
  });
});
