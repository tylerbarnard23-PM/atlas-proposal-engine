import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { Holding } from "@/domain/types";
import { unrealizedGainLoss } from "@/engines/taxFacts";
import { taxLossHarvestApplies } from "@/engines/pdfDocuments";

// Final usability task 8a, controller rulings round, item 4: one unrealised gain-or-loss figure. The value used (the
// resolver's) less the recorded cost basis, in the holding's own currency; unknown whenever the records don't give it.
// The concise client PDF's harvest rule reads only this figure. Fictional holdings.

const T = "2026-12-16T12:00:00.000Z";
const hold = (p: Partial<Holding> = {}): Holding =>
  ({
    id: "h1",
    accountId: "a1",
    assetName: "Fictional Fund",
    assetClass: "equity",
    currency: "USD",
    country: "US",
    nativeMarketValue: 100_000,
    costBasis: 60_000,
    valuationDate: "2026-11-30",
    valuationSource: { kind: "statement", asOf: "2026-11-30", confidence: "high" },
    advisorVerification: "advisor_reviewed",
    dataQuality: [],
    createdAt: T,
    updatedAt: T,
    ...p,
  }) as Holding;

describe("unrealizedGainLoss", () => {
  it("the value used less the recorded basis, in the holding's currency, to the cent", () => {
    expect(unrealizedGainLoss(hold())).toEqual({ status: "known", amount: 40_000, currency: "USD" });
    expect(unrealizedGainLoss(hold({ costBasis: 100_000.01 }))).toEqual({ status: "known", amount: -0.01, currency: "USD" });
    expect(unrealizedGainLoss(hold({ costBasis: 100_000 }))).toEqual({ status: "known", amount: 0, currency: "USD" });
    // The basis is read as every reader reads it (cents), and the value is the one the resolver uses.
    expect(unrealizedGainLoss(hold({ costBasis: 59_999.996 }))).toEqual({ status: "known", amount: 40_000, currency: "USD" });
    const approved = hold({ proposalApprovedValue: { amount: 90_000, currency: "USD", source: { kind: "statement", confidence: "high" } } as never });
    expect(unrealizedGainLoss(approved)).toEqual({ status: "known", amount: 30_000, currency: "USD" });
  });

  it("unknown when the basis isn't recorded or is Unknown", () => {
    expect(unrealizedGainLoss(hold({ costBasis: undefined }))).toEqual({ status: "unknown", reason: "basis_not_recorded" });
    expect(unrealizedGainLoss(hold({ costBasis: undefined, costBasisUnknown: { recordedAt: T } }))).toEqual({ status: "unknown", reason: "basis_unknown" });
  });

  it("unknown when the value used is in another currency or not a number", () => {
    const eur = hold({ proposalApprovedValue: { amount: 100_000, currency: "EUR", source: { kind: "statement", confidence: "high" } } as never });
    expect(unrealizedGainLoss(eur)).toEqual({ status: "unknown", reason: "value_in_other_currency" });
    expect(unrealizedGainLoss(hold({ nativeMarketValue: Number.NaN }))).toEqual({ status: "unknown", reason: "value_not_finite" });
  });

  it("unknown when a figure recorded on the holding disagrees with it about gain or loss; an agreeing one changes nothing", () => {
    expect(unrealizedGainLoss(hold({ unrealizedGainLoss: -10 }))).toEqual({ status: "unknown", reason: "recorded_figure_disagrees" });
    expect(unrealizedGainLoss(hold({ costBasis: 120_000, unrealizedGainLoss: 5 }))).toEqual({ status: "unknown", reason: "recorded_figure_disagrees" });
    expect(unrealizedGainLoss(hold({ unrealizedGainLoss: 39_000 }))).toEqual({ status: "known", amount: 40_000, currency: "USD" });
  });
});

describe("the harvest rule reads that one figure", () => {
  const acct = { id: "a1", name: "Fictional Brokerage", type: "brokerage", baseCurrency: "USD", country: "US", taxTreatment: { value: "taxable", reviewedAt: T }, createdAt: T, updatedAt: T } as never;
  it("a loss, or no known figure, keeps it; a known gain or zero leaves it out", () => {
    const applies = (h: Holding) => taxLossHarvestApplies({ accounts: [acct], holdings: [h], approved: [] });
    expect(applies(hold())).toBe(false);
    expect(applies(hold({ costBasis: 100_000 }))).toBe(false);
    expect(applies(hold({ costBasis: 100_000.01 }))).toBe(true);
    expect(applies(hold({ unrealizedGainLoss: -10 }))).toBe(true);
    expect(applies(hold({ costBasis: undefined }))).toBe(true);
  });

  it("compares no value with a basis itself: it calls unrealizedGainLoss", () => {
    const src = readFileSync("src/engines/pdfDocuments.ts", "utf8");
    expect(src).toMatch(/import \{[^}]*\bunrealizedGainLoss\b[^}]*\} from "\.\/taxFacts"/);
    expect(src).toMatch(/unrealizedGainLoss\(h\)/);
    expect(src).not.toMatch(/basis\.amount/);
    expect(src).not.toMatch(/resolveValuation\([^)]*\)\.amount/);
  });
});
