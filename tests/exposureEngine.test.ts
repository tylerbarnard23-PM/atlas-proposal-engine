import { describe, expect, it } from "vitest";
import type { Account, Holding } from "@/domain/types";
import type { SecurityClassification } from "@/domain/classification";
import { normalizeHoldings } from "@/engines/normalizationEngine";
import { evaluateDesk, newWorkingDraft, type DeskResult } from "@/engines/allocationDesk";
import { correctClassification, normalClassificationKey, recordSuggestion, sicIndustry } from "@/engines/securityClassification";
import { evaluateExposure, type ExposureResult } from "@/engines/exposureEngine";

// PR 4 (spec 7.3): one deterministic exposure path over the shared desk evaluator. Fictional securities only.

const NOW = "2026-12-14T12:00:00Z";
const ACC = "acc_exp_taxable";
const account: Account = { id: ACC, name: "Fictional Taxable Account", type: "brokerage", baseCurrency: "USD", country: "US", asOf: "2026-11-30", createdAt: NOW, updatedAt: NOW } as Account;

const holding = (id: string, assetName: string, assetType: Holding["assetType"], assetClass: Holding["assetClass"], value: number, extra: Partial<Holding> = {}): Holding =>
  ({
    id,
    accountId: ACC,
    assetName,
    assetType,
    assetClass,
    currency: "USD",
    // Importers set this to the household's reporting country; it is not an issuer country (ruling R2).
    country: "US",
    nativeMarketValue: value,
    valuationDate: "2026-11-30",
    valuationSource: { kind: "statement", asOf: "2026-11-30", confidence: "high", note: "Fictional exposure fixture" },
    quoteType: "manual",
    priceFreshness: "manual",
    advisorVerification: "advisor_reviewed",
    dataQuality: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...extra,
  }) as Holding;

const HOLDINGS: Holding[] = [
  holding("h_stk", "Zyloquant Computing Corp", "stock", "equity", 100_000, { identifier: { type: "cusip", value: "999000101" } }),
  holding("h_etf", "Brightmere Total Market ETF", "etf", "equity", 200_000, { identifier: { type: "ticker", value: "ZZBM" } }),
  holding("h_bond", "Fictional Corporate Note 2031", "corporate_bond", "fixed_income", 50_000),
  holding("h_cash", "Cash", "cash", "cash", 50_000),
  holding("h_unk", "Unclassified Holdings Co", "stock", "equity", 100_000, { identifier: { type: "ticker", value: "ZZUN" } }),
  holding("h_eur", "Fictional Euro Note", "corporate_bond", "fixed_income", 10_000, { currency: "EUR" }),
];

const verified = (detail: string, date: string) => ({ status: "verified" as const, source: "synthetic_fixture" as const, sourceDetail: detail, effectiveDate: date });

const STOCK: SecurityClassification = {
  key: "cusip:999000101",
  securityType: "stock",
  assetClass: "equity",
  issuerName: "ZYLOQUANT COMPUTING CORP",
  issuerCountry: "US",
  industry: sicIndustry("3571", "ELECTRONIC COMPUTERS")!,
  provenance: verified("SEC EDGAR (fictional fixture)", "2026-11-30"),
  corrections: [],
};
const FUND: SecurityClassification = {
  key: "ticker:ZZBM",
  securityType: "etf",
  assetClass: "equity",
  fund: {
    asOf: "2026-09-30",
    source: "SEC N-PORT, period 2026-09-30",
    method: "holdings",
    coveragePct: 85,
    weights: [
      { dimension: "country", bucket: "US", pct: 60 },
      { dimension: "country", bucket: "GB", pct: 25 },
      { dimension: "currency", bucket: "USD", pct: 70 },
      { dimension: "currency", bucket: "GBP", pct: 15 },
    ],
    topHoldings: [
      { key: "cusip:999000101", name: "ZYLOQUANT COMPUTING CORP", pct: 5 },
      { key: "cusip:999000202", name: "FICTIONAL BANK PLC", pct: 4 },
    ],
  },
  provenance: verified("SEC N-PORT (fictional fixture)", "2026-09-30"),
  corrections: [],
};
const UNKNOWN: SecurityClassification = recordSuggestion(
  { key: "ticker:ZZUN", securityType: "stock", assetClass: "equity", provenance: { status: "unknown", source: "advisor" }, corrections: [] },
  { industry: { scheme: "advisor_category", label: "Software" } },
  NOW
);

function deskOf(holdings: Holding[] = HOLDINGS): DeskResult {
  return evaluateDesk({
    holdings: normalizeHoldings(holdings, [], "USD"),
    accounts: [account],
    recommendations: [],
    draft: newWorkingDraft(NOW, []),
    fx: { reportingCurrency: "USD", rates: [] },
    view: "draft",
  });
}
const exposure = (classifications: SecurityClassification[] = [STOCK, FUND, UNKNOWN], desk = deskOf()) => evaluateExposure({ desk, holdings: HOLDINGS, classifications });
const bucket = (r: ExposureResult, dim: keyof ExposureResult["dimensions"], label: string) => r.dimensions[dim].buckets.find((b) => b.label === label);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("exposure engine (spec 7.3)", () => {
  it("uses the desk's valued totals, and every dimension's buckets add up to them", () => {
    const desk = deskOf();
    const r = exposure(undefined, desk);
    expect(r.totals).toEqual(desk.totals);
    expect(r.totals.current).toBe(500_000);
    for (const d of Object.values(r.dimensions)) {
      expect(sum(d.buckets.map((b) => b.current))).toBeCloseTo(r.totals.current, 6);
      expect(sum(d.buckets.map((b) => b.proposed))).toBeCloseTo(r.totals.proposed, 6);
      for (const b of d.buckets) expect(sum(b.parts.map((p) => p.current))).toBeCloseTo(b.current, 6);
    }
  });

  it("lists an unvalued holding as not valued and keeps it out of every bucket (missing is never zero)", () => {
    const r = exposure();
    expect(r.unvalued).toEqual([{ id: "h_eur", name: "Fictional Euro Note" }]);
    for (const d of Object.values(r.dimensions)) expect(d.gaps.some((g) => g.positionId === "h_eur")).toBe(false);
  });

  it("asset class agrees with the desk's rows to the cent, funds at fund level (ruling R1)", () => {
    const desk = deskOf();
    const r = exposure(undefined, desk);
    for (const row of desk.rows.filter((x) => x.current || x.proposed)) {
      const b = r.dimensions.asset_class.buckets.find((x) => x.id === `class:${row.assetClass}`)!;
      expect([b.current, b.proposed]).toEqual([row.current, row.proposed]);
    }
    const equity = r.dimensions.asset_class.buckets.find((x) => x.id === "class:equity")!;
    expect(equity.parts.find((p) => p.via === "fund_level")?.current).toBe(200_000);
    expect(equity.parts.every((p) => p.basis === "recorded")).toBe(true);
  });

  it("industry: SEC SIC by division for single companies; funds and non-companies are not spread", () => {
    const r = exposure();
    const ind = r.dimensions.industry;
    expect(bucket(r, "industry", "D: Manufacturing")).toMatchObject({ current: 100_000, kind: "known" });
    expect(bucket(r, "industry", "D: Manufacturing")!.parts).toEqual([{ basis: "verified", via: "direct", current: 100_000, proposed: 100_000 }]);
    expect(bucket(r, "industry", "Funds: industry not available")).toMatchObject({ current: 200_000, kind: "not_available" });
    expect(bucket(r, "industry", "Not a single company")).toMatchObject({ current: 100_000, kind: "not_applicable" });
    expect(bucket(r, "industry", "Not available")).toMatchObject({ current: 100_000, kind: "not_available" });
    // Coverage is of single-company holdings: 100,000 classified of 200,000.
    expect(ind.coverage).toEqual({ of: "single_company", current: 50, proposed: 50, untyped: false });
    expect(ind.gaps.map((g) => g.positionId)).toEqual(["h_unk"]);
    // No label anywhere calls SIC a GICS sector.
    expect(JSON.stringify(r)).not.toMatch(/GICS/i);
  });

  it("industry coverage counts a holding with no recorded type, which may be a single company (PR 8 Okafor run)", () => {
    // Statements print no security type. An untyped holding can't be ruled out as a single company, so coverage
    // must not leave it out (the Okafor run read "covers 100%" with Apple, NVIDIA and Microsoft unclassified).
    const untyped = HOLDINGS.map((h) => (h.id === "h_unk" ? h : h.id === "h_bond" ? ({ ...h, assetType: undefined } as Holding) : h));
    untyped.push(holding("h_untyped", "Untyped Holdings Co", undefined as unknown as Holding["assetType"], "equity", 100_000, { identifier: { type: "ticker", value: "ZZNT" } }));
    const r = evaluateExposure({ desk: deskOf(untyped), holdings: untyped, classifications: [STOCK, FUND, UNKNOWN] });
    const ind = r.dimensions.industry;
    // 100,000 classified of 100,000 + 100,000 (h_unk) + 50,000 (untyped bond) + 100,000 (untyped equity).
    expect(ind.coverage.current).toBeCloseTo((100_000 / 350_000) * 100, 6);
    expect(ind.gaps.map((g) => g.positionId).sort()).toEqual(["h_bond", "h_unk", "h_untyped"]);
    // Release review: the base says so, and the wording names both groups (the calculation is unchanged).
    expect(ind.coverage.untyped).toBe(true);
  });

  it("release review: industry coverage wording names the untyped holdings in its base, and only when there are any", async () => {
    const { exposureCoverageText, industryCoverageBase } = await import("@/engines/versionExposure");
    const untyped = HOLDINGS.map((h) => (h.id === "h_bond" ? ({ ...h, assetType: undefined } as Holding) : h));
    const withUntyped = evaluateExposure({ desk: deskOf(untyped), holdings: untyped, classifications: [STOCK, FUND, UNKNOWN] });
    expect(industryCoverageBase(withUntyped.dimensions.industry.coverage)).toBe("single-company holdings and holdings with no recorded security type (any of which may be a single company)");
    expect(exposureCoverageText(withUntyped, "industry")).toBe(
      "Industry data covers 40% today and 40% as proposed, of single-company holdings and holdings with no recorded security type (any of which may be a single company)."
    );
    // Every holding typed: the sentence is exactly as before.
    const typed = exposure();
    expect(typed.dimensions.industry.coverage.untyped).toBe(false);
    expect(exposureCoverageText(typed, "industry")).toBe("Industry data covers 50% of single-company holdings today and 50% as proposed.");
  });

  it("keeps a Claude suggestion apart: listed, never counted, its value stays Not available", () => {
    const r = exposure();
    expect(r.dimensions.industry.suggestions).toEqual([
      { positionId: "h_unk", key: "ticker:ZZUN", name: "Unclassified Holdings Co", label: "Software (advisor category)", current: 100_000, proposed: 100_000 },
    ]);
    expect(bucket(r, "industry", "Software (advisor category)")).toBeUndefined();
    expect(r.dimensions.industry.buckets.flatMap((b) => b.parts).some((p) => (p.basis as string) === "ai_suggested")).toBe(false);
  });

  it("an advisor correction makes the field advisor-entered", () => {
    const corrected = correctClassification(STOCK, "industry", { scheme: "advisor_category", label: "Hardware" }, "Client's business is hardware design", NOW);
    const r = exposure([corrected, FUND, UNKNOWN]);
    expect(bucket(r, "industry", "Hardware (advisor category)")!.parts).toEqual([{ basis: "advisor_entered", via: "direct", current: 100_000, proposed: 100_000 }]);
  });

  it("geography: issuer country and fund look-through only; the household's country on a holding is never used (R2)", () => {
    const r = exposure();
    const us = bucket(r, "geography", "US")!;
    expect(us.parts).toEqual([
      { basis: "verified", via: "direct", current: 100_000, proposed: 100_000 },
      { basis: "verified", via: "look_through", current: 120_000, proposed: 120_000 },
    ]);
    expect(bucket(r, "geography", "GB")!.current).toBe(50_000);
    // The bond (no classification) and ZZUN (status unknown) are not available; so is the fund's uncovered 15%.
    expect(bucket(r, "geography", "Not available")!.current).toBe(50_000 + 100_000 + 30_000);
    expect(bucket(r, "geography", "Cash (no issuer)")).toMatchObject({ current: 50_000, kind: "not_applicable" });
    expect(r.dimensions.geography.gaps.map((g) => g.positionId).sort()).toEqual(["h_bond", "h_unk"]);
  });

  it("currency: denomination for direct holdings, underlying for a fund with currency weights", () => {
    const r = exposure();
    const usd = bucket(r, "currency", "USD")!;
    expect(usd.parts).toEqual([
      { basis: "recorded", via: "direct", current: 300_000, proposed: 300_000 },
      { basis: "verified", via: "look_through", current: 140_000, proposed: 140_000 },
    ]);
    expect(bucket(r, "currency", "GBP")!.current).toBe(30_000);
    expect(bucket(r, "currency", "Not available")!.current).toBe(30_000);
  });

  it("a fund without weights stays whole: fund level in asset class, Not available in geography, denomination only in currency", () => {
    const bare: SecurityClassification = { ...FUND, fund: undefined };
    const r = exposure([STOCK, bare, UNKNOWN]);
    expect(bucket(r, "geography", "Not available")!.current).toBe(50_000 + 100_000 + 200_000);
    const usd = bucket(r, "currency", "USD")!;
    expect(usd.parts).toContainEqual({ basis: "recorded", via: "fund_level", current: 200_000, proposed: 200_000 });
  });

  it("concentration: direct and through-fund parts are separate fields and never summed", () => {
    const r = exposure();
    const stock = r.concentration.find((c) => c.key === "cusip:999000101")!;
    expect(stock.direct).toEqual({ current: 100_000, proposed: 100_000, currentPct: 20, proposedPct: 20 });
    expect(stock.throughFunds.current).toBe(10_000);
    expect(stock.throughFunds.currentPct).toBe(2);
    expect(stock.throughFunds.via).toEqual([{ fund: "Brightmere Total Market ETF", asOf: "2026-09-30", pct: 5 }]);
    expect(Object.keys(stock).sort()).toEqual(["direct", "key", "name", "throughFunds"]);
    const bank = r.concentration.find((c) => c.key === "cusip:999000202")!;
    expect(bank.direct).toEqual({ current: 0, proposed: 0, currentPct: 0, proposedPct: 0 });
    expect(bank.throughFunds.current).toBe(8_000);
  });

  it("through funds: a held fund with no reported holdings leaves every security's exposure unknown, never zero (#161)", () => {
    const noList: SecurityClassification = { ...FUND, fund: { ...FUND.fund!, topHoldings: undefined } };
    const r = exposure([STOCK, noList, UNKNOWN]);
    const stock = r.concentration.find((c) => c.key === "cusip:999000101")!;
    expect(stock.throughFunds.current).toBe(0);
    expect(stock.throughFunds.unreported).toEqual({ current: ["Brightmere Total Market ETF"], proposed: ["Brightmere Total Market ETF"] });
    expect(r.lookThrough).toEqual([{ fund: "Brightmere Total Market ETF", holdings: "not_available" }]);
  });

  it("through funds: a fund's largest-holdings list is partial, so a security it doesn't name is unreported, not none (#161)", () => {
    const r = exposure();
    const stock = r.concentration.find((c) => c.key === "cusip:999000101")!;
    expect(stock.throughFunds.unreported).toEqual({ current: [], proposed: [] });
    const unclassified = r.concentration.find((c) => c.key === "ticker:ZZUN")!;
    expect(unclassified.throughFunds.current).toBe(0);
    expect(unclassified.throughFunds.unreported.current).toEqual(["Brightmere Total Market ETF"]);
    // The fund itself is not something it holds.
    expect(r.concentration.find((c) => c.key === "ticker:ZZBM")!.throughFunds.unreported).toEqual({ current: [], proposed: [] });
    expect(r.lookThrough).toEqual([{ fund: "Brightmere Total Market ETF", holdings: "largest_only" }]);
  });

  it("through funds: a home or a private business can't be held by a fund, so it is never unreported (#161)", () => {
    const home = holding("h_home", "Fictional Primary Residence", "real_estate", "real_estate", 300_000);
    const biz = holding("h_biz", "Fictional Family Business LLC", "business_equity", "private_equity" as Holding["assetClass"], 80_000);
    const held = [...HOLDINGS, home, biz];
    const r = evaluateExposure({ desk: deskOf(held), holdings: held, classifications: [STOCK, FUND, UNKNOWN] });
    for (const id of ["holding:h_home", "holding:h_biz"]) expect(r.concentration.find((c) => c.key === normalClassificationKey(id))!.throughFunds.unreported).toEqual({ current: [], proposed: [] });
  });

  it("through funds: a fund sold in the draft leaves the proposed side known (#161)", () => {
    const desk = structuredClone(deskOf());
    desk.positions.find((p) => p.id === "h_etf")!.proposed = 0;
    desk.positions.find((p) => p.id === "h_cash")!.proposed = 250_000;
    const r = exposure(undefined, desk);
    const stock = r.concentration.find((c) => c.key === "cusip:999000101")!;
    expect([stock.throughFunds.current, stock.throughFunds.proposed]).toEqual([10_000, 0]);
    const unclassified = r.concentration.find((c) => c.key === "ticker:ZZUN")!;
    expect(unclassified.throughFunds.unreported).toEqual({ current: ["Brightmere Total Market ETF"], proposed: [] });
  });

  it("matches a record whose key differs only in casing (the one key rule) (#161)", () => {
    const r = exposure([{ ...STOCK, key: "CUSIP:999000101" }, FUND, UNKNOWN]);
    expect(bucket(r, "industry", "D: Manufacturing")?.current).toBe(100_000);
  });

  it("current versus proposed: deltas in points on each side's own total", () => {
    const desk = structuredClone(deskOf());
    const stk = desk.positions.find((p) => p.id === "h_stk")!;
    const cash = desk.positions.find((p) => p.id === "h_cash")!;
    stk.proposed = 50_000;
    cash.proposed = 100_000;
    const r = exposure(undefined, desk);
    const d = bucket(r, "industry", "D: Manufacturing")!;
    expect([d.current, d.proposed, d.currentPct, d.proposedPct, d.deltaPts]).toEqual([100_000, 50_000, 20, 10, -10]);
  });

  it("names its sources with dates, oldest first", () => {
    expect(exposure().sources).toEqual([
      { label: "SEC N-PORT, period 2026-09-30", asOf: "2026-09-30" },
      { label: "SEC EDGAR (fictional fixture)", asOf: "2026-11-30" },
    ]);
  });

  it("names an advisor's own entries as advisor-entered, dated when reviewed", () => {
    const mine: SecurityClassification = {
      ...STOCK,
      industry: { scheme: "advisor_category", label: "Hardware" },
      provenance: { status: "advisor_entered", source: "advisor", reviewedBy: "advisor", reviewedAt: "2026-12-01T09:00:00Z" },
    };
    expect(exposure([mine, FUND, UNKNOWN]).sources).toEqual([
      { label: "SEC N-PORT, period 2026-09-30", asOf: "2026-09-30" },
      { label: "Advisor-entered", asOf: "2026-12-01T09:00:00Z" },
    ]);
  });

  it("is deterministic: the order of classifications does not matter", () => {
    expect(exposure([UNKNOWN, FUND, STOCK])).toEqual(exposure([STOCK, FUND, UNKNOWN]));
  });
});
