// PR 4: the classification review's decisions, kept out of the component so they are tested on their own.
// A lookup sends identifiers only (type and value as on the statement); a manual entry is advisor-entered and
// carries only what the advisor gave, never a default.
import type { SecurityClassification } from "@/domain/classification";
import type { AssetClass, AssetType, CountryCode, Holding } from "@/domain/types";
import type { SourcedSecurityFacts } from "@/securityData/lookup";

export type LookupId = { type: "ticker" | "isin" | "cusip"; value: string };
const LOOKUP_TYPES = new Set(["ticker", "isin", "cusip"]);

/** The identifier the route accepts, from the holding's statement identifier; null when it has none of those. */
export function lookupIdentifier(h: Pick<Holding, "identifier"> | undefined): LookupId | null {
  const id = h?.identifier;
  const value = id?.value?.trim().toUpperCase();
  if (!id || !value || !LOOKUP_TYPES.has(id.type)) return null;
  return { type: id.type as LookupId["type"], value };
}

/** The request body: identifiers and nothing else. */
export const lookupBody = (ids: LookupId[]): string => JSON.stringify({ securities: ids.map((i) => ({ type: i.type, value: i.value })) });

export type LookupOutcome =
  | { kind: "found"; facts: SourcedSecurityFacts }
  | { kind: "off" | "none" | "error"; message: string };

/** What the route's answer means for the advisor. Nothing is recorded until the advisor chooses to. */
export function lookupOutcome(status: number, body: unknown): LookupOutcome {
  const b = (body ?? {}) as { code?: string; error?: string; results?: SourcedSecurityFacts[] };
  if (status === 503 && b.code === "security_data_off")
    return { kind: "off", message: "Public data lookup is off in this environment. Enter the classification yourself, or ask the firm to enable it." };
  if (status !== 200) return { kind: "error", message: b.error ? `The lookup failed: ${b.error}` : "The lookup failed. Try again later, or enter the classification yourself." };
  const facts = b.results?.[0];
  if (!facts || facts.sources.length === 0) return { kind: "none", message: "The public sources returned nothing for this identifier." };
  return { kind: "found", facts };
}

/** A classification the advisor enters by hand: advisor-entered, with only the fields given. */
export function advisorRecord(input: {
  key: string;
  securityType: AssetType;
  assetClass: AssetClass;
  issuerCountry?: string;
  category?: string;
  at: string;
}): SecurityClassification {
  const country = input.issuerCountry?.trim().toUpperCase();
  const category = input.category?.trim();
  return {
    key: input.key,
    securityType: input.securityType,
    assetClass: input.assetClass,
    ...(country ? { issuerCountry: country as CountryCode } : {}),
    ...(category ? { industry: { scheme: "advisor_category" as const, label: category } } : {}),
    provenance: { status: "advisor_entered", source: "advisor", reviewedBy: "advisor", reviewedAt: input.at },
    corrections: [],
  };
}

/** An issuer country as the advisor typed it: a two-letter code, or blank for "not stated". */
export function countryInput(text: string): { ok: true; code: string | undefined } | { ok: false; error: string } {
  const t = text.trim().toUpperCase();
  if (!t) return { ok: true, code: undefined };
  return /^[A-Z]{2}$/.test(t) ? { ok: true, code: t } : { ok: false, error: "Enter a two-letter country code, such as US or GB, or leave it blank." };
}
