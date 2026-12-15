// PR 8 (docs/roadmap/OKAFOR_ACCEPTANCE.md): supported holdings enriched from what a public source states. Only the
// identifier on the statement is looked up (type and value, at most 25 per request). A record is written only where
// there is none, or only a "not yet classified" one: never over the advisor's own record, a correction or a Claude
// suggestion. A holding no source covers stays Not available, with the source's own reason. Nothing is invented.
import type { SecurityClassification } from "@/domain/classification";
import type { Holding } from "@/domain/types";
import { proposedClassification, type SourcedSecurityFacts } from "@/securityData/lookup";
import { classificationFor, classificationKey, normalClassificationKey } from "./securityClassification";

export const ENRICHMENT_BATCH = 25;
const LOOKUP_TYPES = new Set(["ticker", "isin", "cusip"]);

export type LookupId = { type: "ticker" | "isin" | "cusip"; value: string };
export interface EnrichmentTarget {
  key: string;
  identifier: LookupId;
  /** The holdings that are this security (one key across accounts). */
  holdingIds: string[];
}
export type EnrichmentSkip = "cash" | "liability" | "no_identifier";
export interface EnrichmentPlan {
  targets: EnrichmentTarget[];
  skipped: { holdingId: string; name: string; reason: EnrichmentSkip }[];
}

/** A record a source may fill: none, or one that is only "not yet classified", with nothing of the advisor's or Claude's. */
export function openToSource(record: SecurityClassification | undefined): boolean {
  if (!record) return true;
  return record.provenance.status === "unknown" && record.corrections.length === 0 && !record.suggestion;
}

/** The holdings to look up, once per security. `tried`: keys already asked in this tab (Look up again asks them). */
export function enrichmentPlan(holdings: readonly Holding[], classifications: readonly SecurityClassification[], tried: ReadonlySet<string> = new Set()): EnrichmentPlan {
  const targets = new Map<string, EnrichmentTarget>();
  const skipped: EnrichmentPlan["skipped"] = [];
  const triedKeys = new Set([...tried].map(normalClassificationKey));
  for (const h of holdings) {
    const skip = (reason: EnrichmentSkip) => skipped.push({ holdingId: h.id, name: h.assetName, reason });
    if (h.assetClass === "cash" || h.assetType === "cash") {
      skip("cash");
      continue;
    }
    if ((h as { isLiability?: boolean }).isLiability) {
      skip("liability");
      continue;
    }
    const value = h.identifier?.value?.trim().toUpperCase();
    if (!h.identifier || !value || !LOOKUP_TYPES.has(h.identifier.type)) {
      skip("no_identifier");
      continue;
    }
    const key = normalClassificationKey(classificationKey(h));
    if (!openToSource(classificationFor(classifications, key)) || triedKeys.has(key)) continue;
    const t = targets.get(key);
    if (t) t.holdingIds.push(h.id);
    else targets.set(key, { key, identifier: { type: h.identifier.type as LookupId["type"], value }, holdingIds: [h.id] });
  }
  return { targets: [...targets.values()], skipped };
}

/** The identifiers to send, at most 25 per request. */
export function enrichmentBatches(targets: readonly EnrichmentTarget[]): LookupId[][] {
  const out: LookupId[][] = [];
  for (let i = 0; i < targets.length; i += ENRICHMENT_BATCH) out.push(targets.slice(i, i + ENRICHMENT_BATCH).map((t) => ({ ...t.identifier })));
  return out;
}

/** What to record from the sources' answers, and what stays Not available (with each source's reason). */
export function enrichmentRecords(
  targets: readonly EnrichmentTarget[],
  holdings: readonly Holding[],
  results: readonly SourcedSecurityFacts[]
): { records: SecurityClassification[]; notAvailable: { key: string; name: string; notes: string[] }[]; needsType: { key: string; name: string }[] } {
  const byKey = new Map(results.map((r) => [normalClassificationKey(r.key), r] as const));
  const records: SecurityClassification[] = [];
  const notAvailable: { key: string; name: string; notes: string[] }[] = [];
  const needsType: { key: string; name: string }[] = [];
  for (const t of targets) {
    const facts = byKey.get(t.key);
    if (!facts) continue;
    const h = holdings.find((x) => x.id === t.holdingIds[0]);
    if (!h) continue;
    if (facts.sources.length === 0) {
      notAvailable.push({ key: t.key, name: h.assetName, notes: facts.notes });
      continue;
    }
    const type = securityTypeOf(h, facts);
    if (!type) {
      needsType.push({ key: t.key, name: h.assetName });
      continue;
    }
    const record = proposedClassification({ securityType: type.securityType, assetClass: h.assetClass, currency: h.currency }, { ...facts, key: t.key }).record;
    if (type.why && record.provenance.methodology) record.provenance = { ...record.provenance, methodology: `${record.provenance.methodology} ${type.why}` };
    records.push(record);
  }
  return { records, notAvailable, needsType };
}

/**
 * The record's security type: the holding's, or, when the statement gives none, only what SEC EDGAR states: a ticker
 * on its list of operating companies' tickers that the statement shows as equity is that company's stock. A fund
 * (EDGAR doesn't say ETF or mutual fund), anything else, or a security only OpenFIGI found (its descriptive fields
 * are not used, L3) gets no type, so nothing is recorded and the advisor records it.
 */
function securityTypeOf(h: Holding, facts: SourcedSecurityFacts): { securityType: NonNullable<Holding["assetType"]>; why?: string } | null {
  if (h.assetType) return { securityType: h.assetType };
  if (facts.secListing === "company" && h.assetClass === "equity")
    return { securityType: "stock", why: "Security type: stock, because SEC EDGAR lists this ticker for an operating company and the statement shows it as equity." };
  return null;
}
