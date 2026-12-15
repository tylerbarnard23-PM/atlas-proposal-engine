import type { FundExposure, IndustryClassification, ProvenanceSource, SecurityClassification, SecurityIdentifiers } from "@/domain/classification";
import type { AssetClass, AssetType, CountryCode, CurrencyCode } from "@/domain/types";
import { canHaveIndustry, classificationKey } from "@/engines/securityClassification";
import type { LookupIdentifier, OpenFigi } from "./openFigi";
import type { SecEdgar } from "./secEdgar";

// PR 3: what the public sources say about each security, by the identifier on the statement. The result is a
// proposal: the advisor records it (PR 4's review), and nothing is applied to holdings automatically.

export type { LookupIdentifier } from "./openFigi";

export interface SourcedSecurityFacts {
  /** The classification key: the identifier as on the statement. */
  key: string;
  identifiers?: SecurityIdentifiers;
  issuerName?: string;
  industry?: IndustryClassification;
  issuerCountry?: CountryCode;
  issuerLocationCode?: string;
  fund?: FundExposure;
  /** PR 8: which of SEC EDGAR's lists has the ticker: an operating company's, or a registered fund's. */
  secListing?: "company" | "fund";
  sources: { source: ProvenanceSource; detail: string; effectiveDate?: string; retrievedAt: string }[];
  /** Plain sentences on what each source could not say, and why. */
  notes: string[];
}

const FUND_TYPES = new Set<AssetType>(["etf", "mutual_fund"]);

export async function lookupSecurities(ids: LookupIdentifier[], deps: { sec: SecEdgar; figi: OpenFigi; now: () => number }): Promise<SourcedSecurityFacts[]> {
  const figis = await deps.figi.map(ids);
  const out: SourcedSecurityFacts[] = [];
  for (const [i, id] of ids.entries()) {
    const facts: SourcedSecurityFacts = { key: classificationKey({ id: "", identifier: id }), sources: [], notes: [] };
    const identifiers: SecurityIdentifiers = {};
    if (id.type !== "ticker") facts.notes.push("SEC EDGAR is searched by ticker only.");
    else {
      const s = await deps.sec.lookupTicker(id.value);
      if (s.ok) {
        identifiers.cik = s.cik;
        facts.issuerName = s.issuerName || undefined;
        facts.secListing = s.kind;
        if (s.kind === "company") {
          if (s.industry) facts.industry = s.industry;
          if (s.issuerCountry) facts.issuerCountry = s.issuerCountry;
          if (s.issuerLocationCode) facts.issuerLocationCode = s.issuerLocationCode;
          facts.sources.push({ source: "sec_edgar", detail: "SEC EDGAR company filings", retrievedAt: s.retrievedAt });
        } else {
          identifiers.seriesId = s.seriesId;
          identifiers.classId = s.classId;
          if (s.fund) {
            facts.fund = s.fund;
            facts.sources.push({ source: "sec_nport", detail: `SEC EDGAR fund list and ${s.fund.source}`, effectiveDate: s.fund.asOf, retrievedAt: s.retrievedAt });
          } else facts.sources.push({ source: "sec_edgar", detail: "SEC EDGAR fund list", retrievedAt: s.retrievedAt });
          if (s.fundNote) facts.notes.push(s.fundNote);
        }
      } else if (s.reason === "no_contact") facts.notes.push("SEC EDGAR was not asked: no SEC contact is configured.");
      else if (s.reason === "not_listed") facts.notes.push("SEC EDGAR doesn't list this ticker.");
      else if (s.reason === "unavailable") facts.notes.push(`SEC EDGAR was unavailable: ${s.detail}`);
    }
    const f = figis[i];
    if (f.ok) {
      Object.assign(identifiers, f.identifiers);
      facts.sources.push({ source: "openfigi", detail: "OpenFIGI identifiers", retrievedAt: new Date(deps.now()).toISOString() });
    } else if (f.reason === "ambiguous") facts.notes.push("OpenFIGI returned more than one security, so no FIGI was kept.");
    else if (f.reason === "not_found") facts.notes.push("OpenFIGI has no identifier for it.");
    else if (f.reason === "unavailable") facts.notes.push(`OpenFIGI was unavailable: ${f.detail}`);
    if (Object.keys(identifiers).length) facts.identifiers = identifiers;
    out.push(facts);
  }
  return out;
}

/**
 * The record the sources propose for one holding. The holding's own type and class stay the advisor's: an
 * industry is kept only for single-company equity, a fund look-through only for a fund, and each omission is said.
 */
export function proposedClassification(holding: { securityType: AssetType; assetClass: AssetClass; currency?: CurrencyCode }, facts: SourcedSecurityFacts): { record: SecurityClassification; notes: string[] } {
  const notes: string[] = [];
  const primary = facts.sources[0];
  const record: SecurityClassification = {
    key: facts.key,
    securityType: holding.securityType,
    assetClass: holding.assetClass,
    ...(facts.issuerName ? { issuerName: facts.issuerName } : {}),
    ...(facts.identifiers ? { identifiers: facts.identifiers } : {}),
    ...(holding.currency ? { currency: holding.currency } : {}),
    provenance: primary
      ? {
          status: "verified",
          source: primary.source,
          sourceDetail: facts.sources.map((s) => s.detail).join("; "),
          methodology: "As published by each source. Industry is the SIC code and description SEC EDGAR publishes for the issuer.",
          ...(primary.effectiveDate ? { effectiveDate: primary.effectiveDate } : {}),
          retrievedAt: primary.retrievedAt,
        }
      : { status: "unknown", source: "statement" },
    corrections: [],
  };
  const single = canHaveIndustry(holding.securityType);
  if (facts.industry) {
    if (single) record.industry = facts.industry;
    else notes.push(`The industry applies to single-company equity only, so it was left out for this ${holding.securityType}.`);
  }
  if (single || !FUND_TYPES.has(holding.securityType)) {
    if (facts.issuerCountry) record.issuerCountry = facts.issuerCountry;
    if (facts.issuerLocationCode) record.issuerLocationCode = facts.issuerLocationCode;
  }
  if (facts.fund) {
    if (FUND_TYPES.has(holding.securityType)) record.fund = facts.fund;
    else notes.push(`The fund look-through applies to funds only, so it was left out for this ${holding.securityType}.`);
  }
  return { record, notes };
}

/**
 * PR 8: answers from the committed synthetic responses (STRATOVELL_SECURITY_DATA=recorded) say so. They are in SEC
 * EDGAR's and OpenFIGI's published shapes but are not those sources' data, so they are never attributed to them.
 */
export function asRecordedFixture(results: SourcedSecurityFacts[]): SourcedSecurityFacts[] {
  return results.map((r) => ({ ...r, sources: r.sources.map((x) => ({ ...x, source: "synthetic_fixture" as const, detail: `Synthetic recorded response (${x.detail} shape, not real data)` })) }));
}
