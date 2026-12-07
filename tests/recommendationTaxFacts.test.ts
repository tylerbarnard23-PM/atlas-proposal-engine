import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import type { Recommendation } from "@/domain/types";
import { ACC, BONDS, CASH, EQUITY, NOW, account, holding, load, portfolio, store, textOf, type M } from "./support/allocationFixture";

// Recommendation builder: missing tax facts beside each action that sells a holding (RECOMMENDATION_TAX_FACTS.md).
// Shares the fixture and helpers of recommendationBuilder.test.ts. Recommendation builder (#128's second slice). The editor shows current value, proposed value, net change and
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
    ...(await import("@/engines/actionTaxFacts")),
    ...(await import("@/engines/recommendationPreview")),
    ...(await import("@/engines/complianceEngine")),
    ...(await import("@/engines/keepCurrent")),
    ...(await import("@/engines/bulkApproval")),
    ...(await import("@/components/recommendations/recEffect")),
    RecPreview: (await import("@/components/recommendations/RecPreview")).RecPreview,
  };
}

/** The editor's preview of `r`, as the Recommendations page computes it. */
function previewOf(m: M, e: Awaited<ReturnType<typeof engines>>, r: Recommendation) {
  const s = store(m);
  return e.previewRecommendation({ rec: r, holdings: m.normalizeHoldings(s.holdings, s.fxRates, "USD"), recommendations: s.recommendations, accounts: s.accounts, fx: { reportingCurrency: "USD", rates: s.fxRates, now: NOW }, sourceDocuments: s.sourceDocuments });
}
const panel = (m: M, e: Awaited<ReturnType<typeof engines>>, r: Recommendation) => textOf(m.renderToStaticMarkup(React.createElement(e.RecPreview, { preview: previewOf(m, e, r) })));
function readiness(m: M, e: Awaited<ReturnType<typeof engines>>) {
  const s = store(m);
  return e.evaluateWorkspaceReadiness({ ...s, drafts: [s.workingDraft, ...s.alternatives], sourceDocuments: s.sourceDocuments.map(m.forReadiness), now: NOW } as never);
}
const check = (checks: { code: string; passed: boolean; detail?: string }[], code: string) => checks.find((c) => c.code === code);
function issued(m: M, note: string) {
  const v = store(m).approveVersion(note);
  if (!v.ok) throw new Error(v.failing.join("; "));
  return textOf(m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, m.snapshotTemplateProps(v.snapshot, { variant: "final", presentation: "issued", timeZone: "UTC" }) as never)));
}


const sale = (id: string, patch: Partial<Recommendation> = {}) =>
  rec(id, { type: "reduce", title: "Trim the equity fund", relatedHoldingId: EQUITY, relatedAccountId: ACC, actionAmount: 30_000, actionAmountUnit: "amount", ...patch });
function factsOf(m: M, e: Awaited<ReturnType<typeof engines>>, r: Recommendation) {
  const s = store(m);
  return e.actionTaxFacts(r, { holdings: m.normalizeHoldings(s.holdings, s.fxRates, "USD"), accounts: s.accounts, preview: previewOf(m, e, r) });
}
const texts = (fs: { text: string }[]) => fs.map((f) => f.text);

describe("missing tax facts beside each affected action", () => {
  it("a sale in an account with neither fact recorded: both are shown, in the editor's preview, before approval", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    const r = sale("rec_sale");
    expect(factsOf(m, e, r)).toEqual([
      { kind: "tax_treatment", status: "not_recorded", accountId: ACC, text: "Fictional Taxable Account's tax treatment isn't recorded." },
      { kind: "cost_basis", status: "not_recorded", accountId: ACC, holdingId: EQUITY, text: "Fictional Equity Fund's cost basis isn't recorded." },
    ]);
    const s = store(m);
    const html = m.renderToStaticMarkup(React.createElement(e.RecPreview, { preview: previewOf(m, e, r), taxFacts: factsOf(m, e, r) }));
    expect(textOf(html)).toContain(
      "Tax facts this sale turns on: Fictional Taxable Account's tax treatment isn't recorded. Fictional Equity Fund's cost basis isn't recorded. Record in Accounts & Assets"
    );
    expect(html).toContain('href="/accounts-assets"');
    // Information only: no readiness check is added, and nothing was saved.
    expect(readiness(m, e).filter((c) => /tax/i.test(c.code))).toEqual([]);
    expect(s.recommendations).toEqual([]);
  });

  it("recorded facts clear the note: a taxable account then needs only the cost basis", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    const r = sale("rec_sale");
    store(m).recordAccountTaxTreatment(ACC, "taxable");
    expect(texts(factsOf(m, e, r))).toEqual(["Fictional Equity Fund's cost basis isn't recorded."]);
    expect(store(m).recordHoldingCostBasis(EQUITY, 280_000)).toBe(true);
    expect(factsOf(m, e, r)).toEqual([]);
    expect(e.describeTaxFacts([])).toBeNull();
    expect(textOf(m.renderToStaticMarkup(React.createElement(e.RecPreview, { preview: previewOf(m, e, r), taxFacts: [] })))).not.toContain("Tax facts");
  });

  it("an advisor's Unknown is said as their answer, apart from 'not recorded'", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    store(m).recordAccountTaxTreatment(ACC, "unknown");
    store(m).recordHoldingCostBasis(EQUITY, "unknown");
    expect(factsOf(m, e, sale("rec_sale")).map((f) => [f.kind, f.status, f.text])).toEqual([
      ["tax_treatment", "unknown", "Fictional Taxable Account's tax treatment is recorded as Unknown."],
      ["cost_basis", "unknown", "Fictional Equity Fund's cost basis is recorded as Unknown."],
    ]);
  });

  it("a tax-deferred or tax-exempt account: the cost basis doesn't matter to a sale inside it", async () => {
    for (const value of ["tax_deferred", "tax_exempt"] as const) {
      const m = await load();
      const e = await engines();
      portfolio(m, "growth");
      store(m).recordAccountTaxTreatment(ACC, value);
      expect(factsOf(m, e, sale("rec_sale"))).toEqual([]);
    }
  });

  it("only actions that sell a holding: purchases, cash, advisory and Keep current never are; a tax-loss harvest is", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    expect(factsOf(m, e, buyBonds("rec_buy", 20_000))).toEqual([]);
    expect(factsOf(m, e, rec("rec_cash", { type: "reduce", relatedHoldingId: CASH, relatedAccountId: ACC, actionAmount: 5_000, actionAmountUnit: "amount" }))).toEqual([]);
    expect(factsOf(m, e, rec("rec_adv", { type: "custom", title: "Advisory only" }))).toEqual([]);
    expect(factsOf(m, e, e.keepCurrentDraft(rec("rec_keep", {})))).toEqual([]);
    // Same exposure, so the value doesn't move, but the lot is still sold.
    const harvest = rec("rec_tlh", { type: "tax_loss_harvest", title: "Harvest the equity fund's loss", relatedHoldingId: EQUITY, relatedAccountId: ACC });
    expect(previewOf(m, e, harvest).allocationNeutral).toBe(true);
    expect(texts(factsOf(m, e, harvest))).toHaveLength(2);
    // A target below today's value sells, whatever its type label says.
    expect(texts(factsOf(m, e, rec("rec_target", { type: "rebalance", relatedHoldingId: EQUITY, relatedAccountId: ACC, proposedValue: 300_000 })))).toHaveLength(2);
    expect(factsOf(m, e, rec("rec_up", { type: "rebalance", relatedHoldingId: EQUITY, relatedAccountId: ACC, proposedValue: 360_000 }))).toEqual([]);
  });
});
