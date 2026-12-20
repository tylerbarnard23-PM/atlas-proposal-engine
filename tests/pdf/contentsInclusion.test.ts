import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { Account, ClientProfile, Holding, ProposalSection, Recommendation } from "@/domain/types";
import type { SecurityClassification } from "@/domain/classification";
import { DEFAULT_PROPOSAL_SECTIONS } from "@/engines/proposalEngine";
import { clientTopicFindings, contentsInclusion } from "@/engines/pdfDocuments";

// Final usability task 8a, controller rulings round, item 3: Deliver › Contents says what a version approved now prints.
// A section the concise rule leaves out shows as not included, with a one-line reason; a kept one says why it is kept.
// Pure: the same findings the template reads. Fictional households.

const T = "2026-12-16T12:00:00.000Z";
const client = (p: Partial<ClientProfile> = {}) => ({ reportingCountry: "US", taxResidency: "US", countryOfResidence: "US", proposalOutputCurrency: "USD", ...p }) as ClientProfile;
const acct = (p: Partial<Account> = {}): Account => ({ id: "a1", name: "Fictional Brokerage", type: "brokerage", baseCurrency: "USD", country: "US", taxTreatment: { value: "taxable", reviewedAt: T }, createdAt: T, updatedAt: T, ...p });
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
const evidence = (h: Holding): SecurityClassification => ({
  key: `holding:${h.id}`,
  securityType: "etf",
  assetClass: h.assetClass,
  issuerCountry: "US",
  currency: "USD",
  provenance: { status: "advisor_entered", source: "advisor", reviewedBy: "advisor", reviewedAt: T },
  corrections: [{ at: T, field: "currency", from: undefined, to: "USD", reason: "Fictional." }],
});

const sections = (): ProposalSection[] => DEFAULT_PROPOSAL_SECTIONS.map((s) => ({ ...s }));
const findings = (p: { holdings?: Holding[]; records?: SecurityClassification[] | "all"; accounts?: Account[]; approved?: Recommendation[]; client?: ClientProfile } = {}) => {
  const holdings = p.holdings ?? [hold(), hold({ id: "c", assetClass: "cash", costBasis: undefined })];
  return clientTopicFindings({
    client: p.client ?? client(),
    accounts: p.accounts ?? [acct()],
    holdings,
    proposedHoldings: holdings,
    approved: p.approved ?? [],
    classifications: p.records === "all" ? holdings.map(evidence) : (p.records ?? []),
  });
};
const row = (r: ReturnType<typeof contentsInclusion>, key: string) => r.sections.find((s) => s.key === key)!;
const topic = (r: ReturnType<typeof contentsInclusion>, key: string) => r.topics.find((s) => s.key === key)!;

describe("contentsInclusion: the sections", () => {
  it("the exposure pages, left out when every holding is shown to be in USD and the US", () => {
    const r = contentsInclusion(sections(), findings({ records: "all" }));
    for (const key of ["currency_exposure", "country_exposure"]) {
      expect(row(r, key)).toEqual({ key, included: false, reason: "Not included: no holdings outside USD and US (each confirmed); its note prints on Current Portfolio" });
    }
    expect(row(r, "current_portfolio")).toEqual({ key: "current_portfolio", included: true, reason: null });
    expect(row(r, "disclosures")).toEqual({ key: "disclosures", included: true, reason: null });
  });

  it("kept, with the reason: a default isn't evidence, a value outside the base, or no Current Portfolio to carry the note", () => {
    expect(row(contentsInclusion(sections(), findings()), "currency_exposure")).toEqual({
      key: "currency_exposure",
      included: true,
      reason: "Kept: some holdings' currency or country isn't confirmed on a security record",
    });
    const gb = [hold({ country: "GB" })];
    expect(row(contentsInclusion(sections(), findings({ holdings: gb, records: "all" })), "country_exposure").reason).toBe("Kept: some holdings are outside USD or US");
    expect(row(contentsInclusion(sections(), findings({ client: client({ taxResidency: "GB" }), records: "all" })), "country_exposure").reason).toBe("Kept: the client's residence or tax residency is outside US");
    expect(row(contentsInclusion(sections(), findings({ accounts: [acct({ baseCurrency: "CAD" })], records: "all" })), "country_exposure").reason).toBe("Kept: an account is outside USD or US");
    expect(row(contentsInclusion(sections(), findings({ holdings: [], records: [] })), "country_exposure").reason).toBe("Kept: no holdings are recorded");
    const noCurrent = sections().map((s) => (s.key === "current_portfolio" ? { ...s, enabled: false } : s));
    expect(row(contentsInclusion(noCurrent, findings({ records: "all" })), "currency_exposure")).toEqual({
      key: "currency_exposure",
      included: true,
      reason: "Kept: Current Portfolio, where its note would print, isn't included",
    });
  });

  it("a section the advisor turned off is not included, with no reason; every other section is included", () => {
    const off = sections().map((s) => (s.key === "country_exposure" || s.key === "fee_analysis" ? { ...s, enabled: false } : s));
    const r = contentsInclusion(off, findings());
    expect(row(r, "country_exposure")).toEqual({ key: "country_exposure", included: false, reason: null });
    expect(row(r, "fee_analysis")).toEqual({ key: "fee_analysis", included: false, reason: null });
    expect(r.sections.map((s) => s.key)).toEqual(off.map((s) => s.key));
    // The compliance appendix is off by default: not included, no reason. Every other enabled section is included.
    expect(row(r, "appendix_compliance")).toEqual({ key: "appendix_compliance", included: false, reason: null });
    const on = off.filter((s) => s.enabled && s.key !== "currency_exposure").map((s) => s.key);
    expect(r.sections.filter((s) => on.includes(s.key)).every((s) => s.included && s.reason === null)).toBe(true);
  });
});

describe("contentsInclusion: the three topics printed inside sections", () => {
  it("each says whether its lines print, and why", () => {
    const concise = contentsInclusion(sections(), findings({ records: "all" }));
    expect(topic(concise, "crossBorder")).toMatchObject({ included: false, reason: "Not included: no holdings outside USD and US (each confirmed)" });
    expect(topic(concise, "manualValues")).toMatchObject({ included: false, reason: "Not included: every value has a recorded source and none is a manual valuation" });
    expect(topic(concise, "taxLossHarvest")).toMatchObject({ included: false, reason: "Not included: no taxable holding is below its cost basis and no action harvests a loss" });
    // Fix round 1: each names exactly what is left out, and says what still prints.
    expect(concise.topics.map((t) => t.label)).toEqual([
      "Cross-border review steps in Proposed Portfolio and the implementation plan",
      "The manually valued count (Risk and Data Sources pages) and the refresh step in the implementation plan",
      "The tax-loss harvesting line in Proposed Portfolio",
    ]);
    expect(concise.topics.map((t) => t.stillPrints)).toEqual([
      "The country exposure note, the Tax caveat and any Cross-Border Considerations disclosure still print.",
      "The Assumptions line on manually valued holdings still prints.",
      "The Tax caveat still prints.",
    ]);
  });

  it("manual values: a manual valuation, or a value with no recorded source", () => {
    const manual = findings({ holdings: [hold({ valuationSource: { kind: "manual_valuation", confidence: "medium" } })] });
    expect(topic(contentsInclusion(sections(), manual), "manualValues")).toMatchObject({ included: true, reason: "Kept: some values are manual valuations" });
    const mock = findings({ holdings: [hold({ valuationSource: { kind: "mock", confidence: "low" } })] });
    expect(topic(contentsInclusion(sections(), mock), "manualValues")).toMatchObject({ included: true, reason: "Kept: some values have no recorded source" });
  });

  it("harvesting: an approved harvest, a loss, a gain or loss not known, or a tax treatment not recorded", () => {
    const harvest = findings({ approved: [{ id: "r", type: "tax_loss_harvest", approvedByAdvisor: true } as Recommendation] });
    expect(topic(contentsInclusion(sections(), harvest), "taxLossHarvest").reason).toBe("Kept: an approved action is a tax-loss harvest");
    expect(topic(contentsInclusion(sections(), findings({ holdings: [hold({ costBasis: 150_000 })] })), "taxLossHarvest").reason).toBe("Kept: a holding in a taxable account is below its cost basis");
    expect(topic(contentsInclusion(sections(), findings({ holdings: [hold({ costBasis: undefined })] })), "taxLossHarvest").reason).toBe("Kept: some taxable holdings' gain or loss isn't known");
    expect(topic(contentsInclusion(sections(), findings({ accounts: [acct({ taxTreatment: undefined })] })), "taxLossHarvest").reason).toBe("Kept: some accounts' tax treatment isn't recorded");
    // A known loss outranks an unknown elsewhere.
    const mixed = findings({ holdings: [hold({ id: "x", costBasis: undefined }), hold({ costBasis: 150_000 })] });
    expect(topic(contentsInclusion(sections(), mixed), "taxLossHarvest").reason).toBe("Kept: a holding in a taxable account is below its cost basis");
  });

  it("final review F3: no holdings recorded is unknown, so harvesting is kept (as cross-border and manual values are)", () => {
    const none = findings({ holdings: [], records: [] });
    expect(none.taxLossHarvest).toEqual({ evidence: "unknown", applies: true, reason: "Kept: no holdings are recorded" });
    expect(topic(contentsInclusion(sections(), none), "taxLossHarvest")).toMatchObject({ included: true, reason: "Kept: no holdings are recorded" });
    // The three topics agree on it.
    expect([none.crossBorder.evidence, none.manualValues.evidence, none.taxLossHarvest.evidence]).toEqual(["unknown", "unknown", "unknown"]);
    // An approved harvest still reads as present, holdings or none.
    const harvest = findings({ holdings: [], records: [], approved: [{ id: "r", type: "tax_loss_harvest", approvedByAdvisor: true } as Recommendation] });
    expect(harvest.taxLossHarvest).toMatchObject({ evidence: "present", reason: "Kept: an approved action is a tax-loss harvest" });
  });
});

describe("Deliver › Contents shows it", () => {
  it("the page computes it from the same findings, over the evaluator's proposed holdings and the store's records", () => {
    const src = readFileSync("src/app/proposal-builder/page.tsx", "utf8");
    expect(src).toMatch(/contentsInclusion\(/);
    expect(src).toMatch(/clientTopicFindings\(/);
    expect(src).toMatch(/applyRecommendationsToProposed\(/);
    expect(src).toMatch(/s\.classifications/);
    // Fix round 1: a left-out topic says what still prints.
    expect(src).toMatch(/\.stillPrints/);
    // And the in-browser preview reads the store's records too.
    expect(readFileSync("src/app/proposal-pdf/[id]/page.tsx", "utf8")).toMatch(/classifications=\{classifications\}/);
  });
});
