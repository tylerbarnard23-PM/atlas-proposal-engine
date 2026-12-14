// Security classification records (spec 7.1, PR 3). One record per security, per engagement, keyed by the
// identifier as on the statement. Industry is SEC SIC as published or the advisor's own category: never GICS.
import type { AssetClass, AssetType, CountryCode, CurrencyCode } from "./types";

/** "licensed_vendor" is a slot for a future licensed provider; nothing fills it without an approved licence. */
export type IndustryScheme = "sec_sic" | "advisor_category" | "licensed_vendor";

export interface IndustryClassification {
  scheme: IndustryScheme;
  /** SEC SIC: the four-digit code as EDGAR publishes it. */
  code?: string;
  /** As published (EDGAR's SIC description), or the advisor's category name. */
  label: string;
  /** SEC SIC: the SIC manual's division for the code's range, e.g. "D: Manufacturing". */
  division?: string;
  /** SEC SIC: the two-digit major group, kept as a code. */
  majorGroup?: string;
}

export type FundDimension = "asset_class" | "country" | "currency" | "issuer_type";

export interface FundExposure {
  /** The report date of the data, e.g. an N-PORT period. */
  asOf: string;
  source: string;
  method: "holdings" | "country_weights" | "currency_weights";
  /** The share of the fund the data covers (0 to 100); the rest is "Not available". */
  coveragePct: number;
  /** Buckets as the source codes them; within a dimension they total no more than the coverage. */
  weights: { dimension: FundDimension; bucket: string; pct: number }[];
  topHoldings?: { key: string; name: string; pct: number }[];
  /** The source's own caveat, shown with the data (e.g. the SEC's accuracy disclaimer for N-PORT). */
  caveat?: string;
}

export type ProvenanceStatus = "verified" | "advisor_entered" | "ai_suggested" | "unknown";
export type ProvenanceSource = "statement" | "advisor" | "sec_edgar" | "sec_nport" | "openfigi" | "licensed_vendor" | "synthetic_fixture" | "claude";

export interface Provenance {
  status: ProvenanceStatus;
  source: ProvenanceSource;
  /** e.g. "N-PORT, 2026-09-30", or the vendor's name. */
  sourceDetail?: string;
  methodology?: string;
  effectiveDate?: string;
  retrievedAt?: string;
  reviewedBy?: "advisor";
  reviewedAt?: string;
}

/** Identifiers only. OpenFIGI's descriptive fields are never stored (owner, L3, 14 December 2026). */
export interface SecurityIdentifiers {
  figi?: string;
  compositeFigi?: string;
  shareClassFigi?: string;
  /** SEC EDGAR: the filer's ten-digit CIK, and for a fund its series and class. */
  cik?: string;
  seriesId?: string;
  classId?: string;
}

export type CorrectableField = "securityType" | "assetClass" | "issuerCountry" | "currency" | "industry" | "fixedIncome";

export interface ClassificationCorrection {
  at: string;
  field: CorrectableField;
  from: unknown;
  to: unknown;
  reason: string;
}

export type SuggestedFields = Partial<Pick<SecurityClassification, CorrectableField>>;

/** An AI suggestion, kept apart from the record: never verified, never counted, until the advisor accepts it. */
export interface ClassificationSuggestion {
  fields: SuggestedFields;
  provenance: { status: "ai_suggested"; source: "claude" };
  at: string;
}

export interface SecurityClassification {
  key: string;
  securityType: AssetType;
  assetClass: AssetClass;
  /** As the source publishes it (SEC EDGAR's company name). */
  issuerName?: string;
  identifiers?: SecurityIdentifiers;
  /** Single issuers only, and only when the source states it. */
  issuerCountry?: CountryCode;
  /** The source's own location code when it isn't a country it states (e.g. an EDGAR state-or-country code). */
  issuerLocationCode?: string;
  /** Denomination, not economic exposure. */
  currency?: CurrencyCode;
  /** Single-company equity only. */
  industry?: IndustryClassification;
  fixedIncome?: { kind: "government" | "agency" | "municipal" | "corporate" | "securitized" | "mixed"; issuerCountry?: CountryCode };
  /** Funds only: look-through or sourced weights. */
  fund?: FundExposure;
  provenance: Provenance;
  corrections: ClassificationCorrection[];
  suggestion?: ClassificationSuggestion;
}
