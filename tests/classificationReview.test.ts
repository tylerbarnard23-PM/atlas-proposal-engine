import { describe, expect, it } from "vitest";
import type { Holding } from "@/domain/types";
import { advisorRecord, countryInput, lookupBody, lookupIdentifier, lookupOutcome } from "@/components/exposure/classificationReview";
import { classificationProblems } from "@/engines/securityClassification";

// PR 4: the classification review's decisions, kept out of the component. Fictional securities only.
const h = (over: Partial<Holding>): Holding =>
  ({ id: "h1", accountId: "a1", assetName: "Zyloquant Computing Corp", assetClass: "equity", assetType: "stock", currency: "USD", nativeMarketValue: 1, valuationSource: { kind: "statement" }, quoteType: "manual", advisorVerification: "advisor_reviewed", dataQuality: [], createdAt: "", updatedAt: "", ...over }) as Holding;

describe("public-data lookup sends identifiers only", () => {
  it("uses the statement's ticker, ISIN or CUSIP, normalised; nothing else is sent", () => {
    expect(lookupIdentifier(h({ identifier: { type: "ticker", value: " zzqt " } }))).toEqual({ type: "ticker", value: "ZZQT" });
    expect(lookupIdentifier(h({ identifier: { type: "cusip", value: "999000101" } }))).toEqual({ type: "cusip", value: "999000101" });
    const body = JSON.parse(lookupBody([{ type: "ticker", value: "ZZQT" }]));
    expect(body).toEqual({ securities: [{ type: "ticker", value: "ZZQT" }] });
    expect(JSON.stringify(body)).not.toMatch(/Zyloquant|h1|a1|USD/);
  });

  it("has no lookup for a holding without one of those identifiers", () => {
    expect(lookupIdentifier(h({}))).toBeNull();
    expect(lookupIdentifier(h({ identifier: { type: "sedol" as never, value: "B0YBKJ7" } }))).toBeNull();
  });

  it("says plainly when lookups are off, and never invents a result", () => {
    expect(lookupOutcome(503, { code: "security_data_off" })).toEqual({ kind: "off", message: "Public data lookup is off in this environment. Enter the classification yourself, or ask the firm to enable it." });
    expect(lookupOutcome(200, { results: [] })).toEqual({ kind: "none", message: "The public sources returned nothing for this identifier." });
    expect(lookupOutcome(500, {}).kind).toBe("error");
  });
});

describe("an advisor-entered record", () => {
  it("is advisor-entered, carries only what the advisor gave, and passes the shared rules", () => {
    const r = advisorRecord({ key: "ticker:ZZQT", securityType: "stock", assetClass: "equity", issuerCountry: "us", category: " Hardware ", at: "2026-12-14T12:00:00Z" });
    expect(r).toEqual({
      key: "ticker:ZZQT",
      securityType: "stock",
      assetClass: "equity",
      issuerCountry: "US",
      industry: { scheme: "advisor_category", label: "Hardware" },
      provenance: { status: "advisor_entered", source: "advisor", reviewedBy: "advisor", reviewedAt: "2026-12-14T12:00:00Z" },
      corrections: [],
    });
    expect(classificationProblems(r)).toEqual([]);
  });

  it("leaves out a blank country or category rather than defaulting it", () => {
    const r = advisorRecord({ key: "holding:h9", securityType: "corporate_bond", assetClass: "fixed_income", issuerCountry: " ", category: "", at: "2026-12-14T12:00:00Z" });
    expect("issuerCountry" in r).toBe(false);
    expect("industry" in r).toBe(false);
  });
});

describe("country entry", () => {
  it("takes a two-letter code, blank meaning not stated; anything else is refused with the fix", () => {
    expect(countryInput(" gb ")).toEqual({ ok: true, code: "GB" });
    expect(countryInput("")).toEqual({ ok: true, code: undefined });
    expect(countryInput("United Kingdom")).toEqual({ ok: false, error: "Enter a two-letter country code, such as US or GB, or leave it blank." });
  });
});
