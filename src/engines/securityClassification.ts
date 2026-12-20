// Security classification rules (spec 7.1, PR 3): SEC SIC as published, the advisor's own categories, fund weights
// with explicit coverage, AI suggestions kept apart, and advisor corrections with history. No GICS, no defaults.
import type {
  ClassificationCorrection,
  CorrectableField,
  FundDimension,
  FundExposure,
  IndustryClassification,
  SecurityClassification,
  SuggestedFields,
} from "@/domain/classification";
import type { AssetIdentifier, AssetType } from "@/domain/types";

/** The identifier as on the statement, normalised; the holding id when there is none. */
export function classificationKey(h: { id: string; identifier?: Pick<AssetIdentifier, "type" | "value"> | null }): string {
  const v = h.identifier?.value?.trim();
  return h.identifier && v ? `${h.identifier.type}:${v.toUpperCase()}` : `holding:${h.id}`;
}

/**
 * The one key rule: "cusip:999000101" and "CUSIP:999000101" are one security. Exposure, a version's frozen records,
 * the store and the review panel all match records with it; a backup may carry either casing.
 */
export function normalClassificationKey(key: string): string {
  const i = key.indexOf(":");
  return i < 0 ? key : `${key.slice(0, i).toLowerCase()}:${key.slice(i + 1).trim().toUpperCase()}`;
}

/** The record exposure uses for a key: the last one in the list under the one key rule. */
export function classificationFor<T extends { key: string }>(list: readonly T[], key: string): T | undefined {
  const k = normalClassificationKey(key);
  return list.findLast((c) => normalClassificationKey(c.key) === k);
}

/**
 * A holding's record under the one key rule: by its identifier, else by the holding (a shared copy keys every record by
 * the holding's shared ID, `holding:<id>`, so the fallback finds a named holding's record there too).
 */
export function recordForHolding<T extends { key: string }>(list: readonly T[], h: { id: string; identifier?: Pick<AssetIdentifier, "type" | "value"> | null }): T | undefined {
  return classificationFor(list, classificationKey(h)) ?? classificationFor(list, `holding:${h.id}`);
}

/**
 * The records a reader that receives them from a request may use: a key, a provenance object and a corrections list of
 * objects (what trustedField and the client PDF's rules read). Anything else, or a list that isn't one, is no record.
 * Final review F2: the one predicate for the client PDF's rules, the final-PDF route's readiness gate and the Copilot
 * request, so a malformed record is ignored everywhere instead of throwing in trustedField.
 */
export function usableRecords(list: unknown): SecurityClassification[] {
  if (!Array.isArray(list)) return [];
  return list.filter(
    (c): c is SecurityClassification =>
      !!c && typeof c === "object" && typeof (c as SecurityClassification).key === "string" && !!(c as SecurityClassification).provenance && typeof (c as SecurityClassification).provenance === "object" && Array.isArray((c as SecurityClassification).corrections) && (c as SecurityClassification).corrections.every((k) => !!k && typeof k === "object")
  );
}

/** PR 7: a record's field, only when the advisor entered or corrected it or a source verified it (never Claude's suggestion). */
export function trustedField<F extends "securityType" | "assetClass" | "industry">(r: SecurityClassification | undefined, field: F): SecurityClassification[F] | undefined {
  if (!r || r[field] === undefined) return undefined;
  if (r.corrections.some((k) => k.field === field)) return r[field];
  return r.provenance.status === "verified" || r.provenance.status === "advisor_entered" ? r[field] : undefined;
}

// The SIC manual's divisions, by code range (OSHA/SEC SIC manual). Codes outside every range get no division.
const SIC_DIVISIONS: [number, number, string][] = [
  [100, 999, "A: Agriculture, Forestry, and Fishing"],
  [1000, 1499, "B: Mining"],
  [1500, 1799, "C: Construction"],
  [2000, 3999, "D: Manufacturing"],
  [4000, 4999, "E: Transportation, Communications, Electric, Gas, and Sanitary Services"],
  [5000, 5199, "F: Wholesale Trade"],
  [5200, 5999, "G: Retail Trade"],
  [6000, 6799, "H: Finance, Insurance, and Real Estate"],
  [7000, 8999, "I: Services"],
  [9100, 9729, "J: Public Administration"],
  [9900, 9999, "K: Nonclassifiable Establishments"],
];

/** An SEC SIC industry from EDGAR's code and description, or null when either is missing or malformed. */
export function sicIndustry(code: string, description: string): IndustryClassification | null {
  const c = String(code ?? "").trim();
  const label = String(description ?? "").trim();
  if (!/^\d{4}$/.test(c) || !label) return null;
  const n = Number(c);
  const division = SIC_DIVISIONS.find(([lo, hi]) => n >= lo && n <= hi)?.[2];
  return { scheme: "sec_sic", code: c, label, ...(division ? { division } : {}), majorGroup: c.slice(0, 2) };
}

/** How an industry is labelled wherever it is shown: the scheme always named; never "GICS" or "sector". */
export function industryLabel(i: IndustryClassification): string {
  switch (i.scheme) {
    case "sec_sic":
      return `Industry (SEC SIC${i.code ? ` ${i.code}` : ""}): ${i.label}`;
    case "advisor_category":
      return `Advisor category: ${i.label}`;
    case "licensed_vendor":
      return `Industry (licensed provider): ${i.label}`;
  }
}

/** Single-company equity: the only securities an industry may describe (rule 1). */
const SINGLE_COMPANY_EQUITY = new Set<AssetType>(["stock", "reit"]);
export const canHaveIndustry = (t: AssetType) => SINGLE_COMPANY_EQUITY.has(t);
const FUND_TYPES = new Set<AssetType>(["etf", "mutual_fund"]);
/** Fund exposure (look-through or sourced weights) describes an ETF or mutual fund only (#160 review). */
export const canHaveFundExposure = (t: AssetType) => FUND_TYPES.has(t);

const fundProblems = (f: FundExposure): string[] => {
  const out: string[] = [];
  if (!f.source?.trim()) out.push("Fund weights need a source.");
  if (!f.asOf?.trim()) out.push("Fund weights need an as-of date.");
  if (!(Number.isFinite(f.coveragePct) && f.coveragePct >= 0 && f.coveragePct <= 100)) out.push("Fund coverage must be between 0 and 100%.");
  const totals = new Map<FundDimension, number>();
  for (const w of f.weights) {
    if (!(Number.isFinite(w.pct) && w.pct >= 0) || !w.bucket?.trim()) out.push(`A fund weight (${w.dimension}) must name its bucket and be 0% or more.`);
    totals.set(w.dimension, (totals.get(w.dimension) ?? 0) + (Number.isFinite(w.pct) ? w.pct : 0));
  }
  for (const [d, t] of totals) if (t > f.coveragePct + 0.005) out.push(`Fund weights by ${d.replace("_", " ")} total ${round2(t)}%, more than the ${f.coveragePct}% coverage.`);
  return out;
};
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Every rule a record breaks, in words; empty when it is valid. */
export function classificationProblems(c: SecurityClassification): string[] {
  const out: string[] = [];
  if (!c.key?.trim()) out.push("A classification needs a key.");
  if (c.industry && !canHaveIndustry(c.securityType)) out.push("An industry describes a single company; a fund, bond, cash or private holding can't have one.");
  if (c.industry && c.industry.scheme === "sec_sic" && !sicIndustry(c.industry.code ?? "", c.industry.label)) out.push("An SEC SIC industry needs its four-digit code and published description.");
  if (c.industry && !c.industry.label?.trim()) out.push("An industry needs a label.");
  if (c.fund) out.push(...fundProblems(c.fund));
  if (c.fund && !canHaveFundExposure(c.securityType)) out.push("Fund exposure describes an ETF or mutual fund; this security can't have it.");
  if (c.provenance.source === "claude" || c.provenance.status === "ai_suggested") out.push("A Claude suggestion is kept as a suggestion until the advisor accepts it; it can't be the record's source.");
  if (c.suggestion) {
    const type = c.suggestion.fields.securityType ?? c.securityType;
    if (c.suggestion.fields.industry && !canHaveIndustry(type)) out.push("The suggested industry describes a single company; this security can't have one.");
    // #160 review: the suggestion is checked as the record it would produce.
    if (c.fund && !canHaveFundExposure(type)) out.push("Fund exposure describes an ETF or mutual fund; the suggested security type can't keep it.");
  }
  return out;
}

/** A fund's weights in one dimension, with the uncovered rest as "Not available" (never zero, never "Other"). */
export function fundBreakdown(f: FundExposure, dimension: FundDimension): { bucket: string; pct: number }[] {
  const rows = f.weights.filter((w) => w.dimension === dimension).map((w) => ({ bucket: w.bucket, pct: w.pct }));
  const rest = round2(100 - rows.reduce((s, r) => s + r.pct, 0));
  return rest > 0 ? [...rows, { bucket: "Not available", pct: rest }] : rows;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function assertValid(c: SecurityClassification): SecurityClassification {
  const p = classificationProblems(c);
  if (p.length) throw new Error(p.join(" "));
  return c;
}

/** An advisor correction: needs a reason, keeps what it replaced, and must leave a valid record (rule 5). */
export function correctClassification<F extends CorrectableField>(c: SecurityClassification, field: F, to: SecurityClassification[F], reason: string, at: string): SecurityClassification {
  if (!reason.trim()) throw new Error("A correction needs a reason.");
  const correction: ClassificationCorrection = { at, field, from: c[field], to, reason: reason.trim() };
  const next = { ...c, [field]: to, corrections: [...c.corrections, correction] } as SecurityClassification;
  if (to === undefined) delete (next as Partial<SecurityClassification>)[field];
  return assertValid(next);
}

/** Stores Claude's suggestion beside the record, unverified and uncounted (rule 4). */
export function recordSuggestion(c: SecurityClassification, fields: SuggestedFields, at: string): SecurityClassification {
  return assertValid({ ...c, suggestion: { fields, provenance: { status: "ai_suggested", source: "claude" }, at } });
}

/** The advisor accepts a suggestion: each field becomes a correction with the advisor's reason. */
export function acceptSuggestion(c: SecurityClassification, reason: string, at: string): SecurityClassification {
  if (!c.suggestion) throw new Error("There is no suggestion to accept.");
  if (!reason.trim()) throw new Error("Accepting a suggestion needs a reason.");
  const { suggestion, ...rest } = c;
  // #160 review: every suggested field is applied together, then the final record is checked once, so the result
  // never depends on the order of the fields.
  const note = `Accepted suggestion: ${reason.trim()}`;
  const next = { ...rest, corrections: [...rest.corrections] } as SecurityClassification;
  for (const [field, to] of Object.entries(suggestion.fields) as [CorrectableField, never][]) {
    next.corrections.push({ at, field, from: rest[field], to, reason: note });
    if (to === undefined) delete (next as Partial<SecurityClassification>)[field];
    else (next as Record<CorrectableField, unknown>)[field] = to;
  }
  return assertValid(next);
}

export interface SourceConflict {
  field: CorrectableField;
  /** The advisor's corrected value, which is kept. */
  corrected: unknown;
  /** What the correction replaced. */
  replaced: unknown;
  /** What the source now says. */
  source: unknown;
}

/**
 * A refreshed source record merged over an existing one. Fields the advisor corrected keep the correction; when the
 * source now says something other than the value the correction replaced, the conflict is reported. Every other
 * field follows the source, including a value the source no longer states, which becomes missing.
 */
export function mergeSourceUpdate(existing: SecurityClassification, incoming: SecurityClassification): { record: SecurityClassification; conflicts: SourceConflict[] } {
  const latest = new Map<CorrectableField, ClassificationCorrection>();
  for (const k of existing.corrections) latest.set(k.field, k);
  const first = new Map<CorrectableField, ClassificationCorrection>();
  for (const k of existing.corrections) if (!first.has(k.field)) first.set(k.field, k);
  const record: SecurityClassification = { ...incoming, key: existing.key, corrections: existing.corrections, ...(existing.suggestion ? { suggestion: existing.suggestion } : {}) };
  const conflicts: SourceConflict[] = [];
  for (const [field, k] of latest) {
    const replaced = first.get(field)!.from;
    (record as unknown as Record<string, unknown>)[field] = k.to;
    if (k.to === undefined) delete (record as Partial<SecurityClassification>)[field];
    if (!same(incoming[field], replaced)) conflicts.push({ field, corrected: k.to, replaced, source: incoming[field] });
  }
  return { record: assertValid(record), conflicts };
}
