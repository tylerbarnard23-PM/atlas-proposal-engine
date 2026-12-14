import { describe, expect, it } from "vitest";
import type { SecurityClassification } from "@/domain/classification";
import {
  acceptSuggestion,
  classificationKey,
  classificationProblems,
  correctClassification,
  fundBreakdown,
  industryLabel,
  mergeSourceUpdate,
  recordSuggestion,
  sicIndustry,
} from "@/engines/securityClassification";

// Fictional securities only (spec 7.2). Nothing here is a real issuer's data.
const AT = "2026-12-14T10:00:00.000Z";
const stock = (over: Partial<SecurityClassification> = {}): SecurityClassification => ({
  key: "ticker:ZZQT",
  securityType: "stock",
  assetClass: "equity",
  issuerName: "Quartzline Instruments Inc. (fictional)",
  issuerCountry: "US",
  currency: "USD",
  industry: sicIndustry("3571", "ELECTRONIC COMPUTERS")!,
  provenance: { status: "verified", source: "synthetic_fixture", sourceDetail: "SEC EDGAR shape, fictional issuer", effectiveDate: "2026-12-01" },
  corrections: [],
  ...over,
});
const etf = (over: Partial<SecurityClassification> = {}): SecurityClassification => ({
  key: "ticker:ZZBM",
  securityType: "etf",
  assetClass: "equity",
  currency: "USD",
  fund: {
    asOf: "2026-09-30",
    source: "N-PORT (fictional fixture)",
    method: "holdings",
    coveragePct: 92,
    weights: [
      { dimension: "country", bucket: "US", pct: 80 },
      { dimension: "country", bucket: "CA", pct: 12 },
    ],
  },
  provenance: { status: "verified", source: "synthetic_fixture", effectiveDate: "2026-09-30" },
  corrections: [],
  ...over,
});

describe("classification key", () => {
  it("uses the identifier as on the statement, normalised, or the holding id when there is none", () => {
    expect(classificationKey({ id: "h1", identifier: { type: "ticker", value: " zzqt " } })).toBe("ticker:ZZQT");
    expect(classificationKey({ id: "h1", identifier: { type: "isin", value: "us0000000001" } })).toBe("isin:US0000000001");
    expect(classificationKey({ id: "h1" })).toBe("holding:h1");
  });
});

describe("SEC SIC as published", () => {
  it("keeps EDGAR's code and description, with the SIC manual's division and the two-digit major group", () => {
    expect(sicIndustry("3571", "ELECTRONIC COMPUTERS")).toEqual({
      scheme: "sec_sic",
      code: "3571",
      label: "ELECTRONIC COMPUTERS",
      division: "D: Manufacturing",
      majorGroup: "35",
    });
    expect(sicIndustry("6022", "STATE COMMERCIAL BANKS")?.division).toBe("H: Finance, Insurance, and Real Estate");
    expect(sicIndustry("7372", "SERVICES-PREPACKAGED SOFTWARE")?.division).toBe("I: Services");
  });
  it("refuses a code that is not four digits, or a missing description, rather than guessing", () => {
    expect(sicIndustry("357", "ELECTRONIC COMPUTERS")).toBeNull();
    expect(sicIndustry("ABCD", "X")).toBeNull();
    expect(sicIndustry("3571", "")).toBeNull();
  });
  it("labels the scheme and never says GICS or sector", () => {
    const labels = [industryLabel(sicIndustry("3571", "ELECTRONIC COMPUTERS")!), industryLabel({ scheme: "advisor_category", label: "Semiconductors and hardware" })];
    expect(labels).toEqual(["Industry (SEC SIC 3571): ELECTRONIC COMPUTERS", "Advisor category: Semiconductors and hardware"]);
    for (const l of labels) expect(l).not.toMatch(/gics|sector/i);
  });
});

describe("validation rules (spec 7.1)", () => {
  it("accepts a sourced single-company stock and a fund with partial weights", () => {
    expect(classificationProblems(stock())).toEqual([]);
    expect(classificationProblems(etf())).toEqual([]);
  });
  it("rule 1: refuses an industry on a fund, bond, cash or private holding", () => {
    const ind = sicIndustry("3571", "ELECTRONIC COMPUTERS")!;
    for (const securityType of ["etf", "mutual_fund", "corporate_bond", "cash", "private_equity"] as const) {
      expect(classificationProblems(stock({ securityType, industry: ind })).join()).toMatch(/industry/i);
    }
    expect(classificationProblems(stock({ securityType: "reit", assetClass: "real_estate" }))).toEqual([]);
  });
  it("rule 3: fund weights need a source and date, and stay within the coverage", () => {
    const over = etf({ fund: { ...etf().fund!, weights: [{ dimension: "country", bucket: "US", pct: 95 }] } });
    expect(classificationProblems(over).join()).toMatch(/coverage/i);
    expect(classificationProblems(etf({ fund: { ...etf().fund!, asOf: "" } })).join()).toMatch(/date/i);
    expect(classificationProblems(etf({ fund: { ...etf().fund!, coveragePct: 120 } })).join()).toMatch(/coverage/i);
    expect(classificationProblems(etf({ fund: { ...etf().fund!, weights: [{ dimension: "country", bucket: "US", pct: -1 }] } })).join()).toMatch(/weight/i);
  });
  it("rule 3: the uncovered rest is 'Not available', never zero and never 'Other'", () => {
    expect(fundBreakdown(etf().fund!, "country")).toEqual([
      { bucket: "US", pct: 80 },
      { bucket: "CA", pct: 12 },
      { bucket: "Not available", pct: 8 },
    ]);
    expect(fundBreakdown(etf().fund!, "currency")).toEqual([{ bucket: "Not available", pct: 100 }]);
  });
  it("rule 4: a record can't claim AI as a verified source", () => {
    expect(classificationProblems(stock({ provenance: { status: "verified", source: "claude" } })).join()).toMatch(/suggest/i);
  });
});

describe("AI suggestions stay apart until the advisor accepts them (rule 4)", () => {
  it("stores a suggestion in its own unverified tier without touching the record", () => {
    const base = stock({ industry: undefined });
    const s = recordSuggestion(base, { industry: { scheme: "advisor_category", label: "Instruments" } }, AT);
    expect(s.industry).toBeUndefined();
    expect(s.suggestion).toEqual({ fields: { industry: { scheme: "advisor_category", label: "Instruments" } }, provenance: { status: "ai_suggested", source: "claude" }, at: AT });
    expect(classificationProblems(s)).toEqual([]);
  });
  it("refuses a suggested industry on a fund", () => {
    expect(() => recordSuggestion(etf(), { industry: { scheme: "advisor_category", label: "Tech" } }, AT)).toThrow(/industry/i);
  });
  it("accepting needs a reason and records each field as an advisor correction", () => {
    const s = recordSuggestion(stock({ industry: undefined }), { industry: { scheme: "advisor_category", label: "Instruments" } }, AT);
    expect(() => acceptSuggestion(s, "  ", AT)).toThrow(/reason/i);
    const a = acceptSuggestion(s, "Matches the client's statement description (synthetic).", AT);
    expect(a.industry).toEqual({ scheme: "advisor_category", label: "Instruments" });
    expect(a.suggestion).toBeUndefined();
    expect(a.corrections).toEqual([{ at: AT, field: "industry", from: undefined, to: { scheme: "advisor_category", label: "Instruments" }, reason: "Accepted suggestion: Matches the client's statement description (synthetic)." }]);
  });
});

describe("advisor corrections win, with history, until the source changes (rule 5)", () => {
  it("a correction needs a reason and keeps what it replaced", () => {
    expect(() => correctClassification(stock(), "issuerCountry", "CA", "", AT)).toThrow(/reason/i);
    const c = correctClassification(stock(), "issuerCountry", "CA", "Redomiciled (synthetic)", AT);
    expect(c.issuerCountry).toBe("CA");
    expect(c.corrections).toEqual([{ at: AT, field: "issuerCountry", from: "US", to: "CA", reason: "Redomiciled (synthetic)" }]);
  });
  it("refuses a correction that breaks a rule (an industry on a fund)", () => {
    expect(() => correctClassification(etf(), "industry", { scheme: "advisor_category", label: "Tech" }, "Because", AT)).toThrow(/industry/i);
  });
  it("a source refresh keeps the correction; a changed source value is reported as a conflict", () => {
    const corrected = correctClassification(stock(), "issuerCountry", "CA", "Redomiciled (synthetic)", AT);
    const same = mergeSourceUpdate(corrected, stock({ currency: "USD" }));
    expect(same.record.issuerCountry).toBe("CA");
    expect(same.conflicts).toEqual([]);
    const moved = mergeSourceUpdate(corrected, stock({ issuerCountry: "GB", provenance: { ...stock().provenance, effectiveDate: "2027-01-05" } }));
    expect(moved.record.issuerCountry).toBe("CA");
    expect(moved.record.provenance.effectiveDate).toBe("2027-01-05");
    expect(moved.conflicts).toEqual([{ field: "issuerCountry", corrected: "CA", replaced: "US", source: "GB" }]);
  });
  it("uncorrected fields follow the source, and a value the source stops stating becomes missing, not a default", () => {
    const next = mergeSourceUpdate(stock(), stock({ issuerCountry: undefined, industry: sicIndustry("3572", "COMPUTER STORAGE DEVICES")! }));
    expect(next.record.issuerCountry).toBeUndefined();
    expect(next.record.industry?.code).toBe("3572");
  });
});

describe("#160 review (Codex, 18caf0d)", () => {
  it("fund exposure belongs to ETFs and mutual funds only: refused on a stock, bond or cash, and by a type correction", () => {
    const fund = etf().fund!;
    for (const securityType of ["stock", "corporate_bond", "cash"] as const) {
      expect(classificationProblems(stock({ securityType, industry: undefined, fund })).join(" ")).toMatch(/Fund exposure describes an ETF or mutual fund/);
    }
    expect(classificationProblems(etf({ securityType: "mutual_fund" }))).toEqual([]);
    expect(() => correctClassification(etf(), "securityType", "stock", "Advisor says it is a single stock", AT)).toThrow(/Fund exposure describes an ETF or mutual fund/);
  });

  it("a suggestion is checked as the record it would produce", () => {
    expect(() => recordSuggestion(etf(), { securityType: "stock" }, AT)).toThrow(/Fund exposure describes an ETF or mutual fund/);
  });

  it("accepting applies the suggested fields together, so property order does not matter", () => {
    const bare = etf({ fund: undefined });
    const a = acceptSuggestion(recordSuggestion(bare, { industry: { scheme: "advisor_category", label: "Instruments" }, securityType: "stock" }, AT), "Reviewed the prospectus", AT);
    const b = acceptSuggestion(recordSuggestion(bare, { securityType: "stock", industry: { scheme: "advisor_category", label: "Instruments" } }, AT), "Reviewed the prospectus", AT);
    expect(a.securityType).toBe("stock");
    expect(a.industry).toEqual({ scheme: "advisor_category", label: "Instruments" });
    expect(new Set(a.corrections.map((c) => c.field))).toEqual(new Set(["securityType", "industry"]));
    expect({ ...b, corrections: [] }).toEqual({ ...a, corrections: [] });
  });
});
