// PR 4 (spec 7.3): one deterministic exposure path. A pure reading of the shared desk evaluator's result: it never
// values, converts or applies anything itself, so its totals are the desk's to the cent. Missing is never zero,
// direct and through-fund concentration are never summed, and a Claude suggestion is listed, never counted.
import { ASSET_CLASS_LABELS } from "@/domain/assetTaxonomy";
import type { FundExposure, IndustryClassification, SecurityClassification } from "@/domain/classification";
import type { AssetType, CurrencyCode, Holding, Recommendation } from "@/domain/types";
import type { DeskPosition, DeskResult } from "./allocationDesk";
import { canHaveFundExposure, canHaveIndustry, classificationKey, normalClassificationKey as normalKey, sicIndustry } from "./securityClassification";

export type ExposureDimension = "asset_class" | "industry" | "geography" | "currency";
export const EXPOSURE_DIMENSIONS: ExposureDimension[] = ["asset_class", "industry", "geography", "currency"];
/** Where an amount's bucket comes from. "recorded" is the holding's own record, the basis the desk uses. */
export type ExposureBasis = "verified" | "advisor_entered" | "recorded" | "not_available";
/** Each basis in words, as the Exposure section and the advisor record name it. */
export const EXPOSURE_BASIS_LABEL: Record<ExposureBasis, string> = {
  verified: "Verified source",
  advisor_entered: "Advisor-entered",
  recorded: "As recorded on the holding",
  not_available: "Not available",
};
/** "fund_level": a fund taken whole; "look_through": a fund spread by its sourced weights. */
export type ExposureVia = "direct" | "fund_level" | "look_through";
export type IndustryLevel = "division" | "major_group" | "industry";

export interface ExposurePart {
  basis: ExposureBasis;
  via: ExposureVia;
  current: number;
  proposed: number;
}
export interface ExposureBucket {
  id: string;
  label: string;
  /** "not_applicable": the dimension doesn't describe these holdings (cash has no issuer; a bond has no industry). */
  kind: "known" | "not_available" | "not_applicable";
  current: number;
  proposed: number;
  currentPct: number | null;
  proposedPct: number | null;
  deltaPts: number | null;
  parts: ExposurePart[];
}
/** A position whose field no source states: the classification review can fix it. */
export interface ExposureGap {
  positionId: string;
  key: string;
  name: string;
  current: number;
  proposed: number;
  reason: string;
}
/** A Claude suggestion, unverified: shown apart and never counted until the advisor accepts it. */
export interface ExposureSuggestion {
  positionId: string;
  key: string;
  name: string;
  label: string;
  current: number;
  proposed: number;
}
export interface DimensionExposure {
  dimension: ExposureDimension;
  buckets: ExposureBucket[];
  /** The share of the applicable value with a known bucket; null when nothing is applicable. */
  /** `untyped` (industry only): the base includes holdings with no recorded security type, any of which may be a single company. */
  coverage: { of: "portfolio" | "single_company"; current: number | null; proposed: number | null; untyped?: boolean };
  gaps: ExposureGap[];
  suggestions: ExposureSuggestion[];
}
interface Side {
  current: number;
  proposed: number;
  currentPct: number | null;
  proposedPct: number | null;
}
/** Direct and through-fund parts of one security, side by side: never added together here. */
export interface ConcentrationRow {
  key: string;
  name: string;
  direct: Side;
  throughFunds: Side & {
    via: { fund: string; asOf: string; pct: number }[];
    /**
     * Held funds, per side, that could hold this security but don't report it: no usable holdings list, or a list of
     * the largest holdings only that doesn't name it. Non-empty means the through-fund figure is a floor, not a total.
     */
    unreported: { current: string[]; proposed: string[] };
  };
}
/** How far through-fund figures see into each held fund. */
export interface LookThrough {
  fund: string;
  /** largest_only: a list of the fund's largest holdings (never the whole fund); not_available: no usable list. */
  holdings: "largest_only" | "not_available";
}
export interface ExposureResult {
  reportingCurrency: CurrencyCode;
  totals: { current: number; proposed: number };
  dimensions: Record<ExposureDimension, DimensionExposure>;
  concentration: ConcentrationRow[];
  /** Every held fund (either side), in desk order, and how far it is looked through. */
  lookThrough: LookThrough[];
  /** In-scope holdings with no usable value: in no bucket and no weight (never zero). */
  unvalued: { id: string; name: string }[];
  /** The sources behind the classifications used, oldest first. */
  sources: { label: string; asOf: string | null }[];
}

const pct = (part: number, total: number) => (total > 0 ? (part / total) * 100 : null);
const NOT_AVAILABLE = "Not available";

type Valued = DeskPosition & { current: number; proposed: number };
interface Line {
  position: Valued;
  key: string;
  type: AssetType | undefined;
  currency: CurrencyCode | undefined;
  record: SecurityClassification | undefined;
}

/** A field's basis on a record: corrected by the advisor, else the record's status; null when no source states it (shared with the client PDF's cross-border rule). */
export function fieldBasis(c: SecurityClassification | undefined, field: "industry" | "issuerCountry"): ExposureBasis | null {
  if (!c || c[field] === undefined) return null;
  if (c.corrections.some((k) => k.field === field)) return "advisor_entered";
  if (c.provenance.status === "verified") return "verified";
  if (c.provenance.status === "advisor_entered") return "advisor_entered";
  return null;
}
const recordBasis = (c: SecurityClassification): ExposureBasis | null =>
  c.provenance.status === "verified" ? "verified" : c.provenance.status === "advisor_entered" ? "advisor_entered" : null;

function industryBucket(i: IndustryClassification, level: IndustryLevel): { id: string; label: string } {
  if (i.scheme === "advisor_category") return { id: `category:${i.label}`, label: `${i.label} (advisor category)` };
  if (i.scheme === "licensed_vendor") return { id: `licensed:${i.label}`, label: `${i.label} (licensed provider)` };
  if (level === "division" && i.division) return { id: `sic-division:${i.division}`, label: i.division };
  if (level === "major_group" && i.majorGroup) return { id: `sic-major:${i.majorGroup}`, label: `SIC major group ${i.majorGroup}` };
  return { id: `sic:${i.code ?? i.label}`, label: `SIC ${i.code ? `${i.code} ` : ""}${i.label}` };
}

const isCash = (l: Line) => l.position.assetClass === "cash" || l.type === "cash" || l.type === "currency";
const isFund = (l: Line) => !!l.type && canHaveFundExposure(l.type);
const fundOf = (l: Line): FundExposure | undefined => (isFund(l) ? l.record?.fund : undefined);

class Buckets {
  private map = new Map<string, { label: string; kind: ExposureBucket["kind"]; parts: Map<string, ExposurePart> }>();
  add(id: string, label: string, kind: ExposureBucket["kind"], basis: ExposureBasis, via: ExposureVia, current: number, proposed: number) {
    const b = this.map.get(id) ?? (this.map.set(id, { label, kind, parts: new Map() }), this.map.get(id)!);
    const k = `${basis}|${via}`;
    const p = b.parts.get(k) ?? (b.parts.set(k, { basis, via, current: 0, proposed: 0 }), b.parts.get(k)!);
    p.current += current;
    p.proposed += proposed;
  }
  notAvailable(via: ExposureVia, current: number, proposed: number) {
    this.add("na", NOT_AVAILABLE, "not_available", "not_available", via, current, proposed);
  }
  done(totals: { current: number; proposed: number }): ExposureBucket[] {
    const order = { known: 0, not_applicable: 1, not_available: 2 } as const;
    return [...this.map]
      .map(([id, b]) => {
        const parts = [...b.parts.values()];
        const current = parts.reduce((a, p) => a + p.current, 0);
        const proposed = parts.reduce((a, p) => a + p.proposed, 0);
        const currentPct = pct(current, totals.current);
        const proposedPct = pct(proposed, totals.proposed);
        return {
          id,
          label: b.label,
          kind: b.kind,
          current,
          proposed,
          currentPct,
          proposedPct,
          deltaPts: currentPct == null || proposedPct == null ? null : proposedPct - currentPct,
          parts,
        };
      })
      .sort((a, b) => order[a.kind] - order[b.kind] || b.current - a.current || b.proposed - a.proposed || a.label.localeCompare(b.label));
  }
  known(): { current: number; proposed: number } {
    let current = 0;
    let proposed = 0;
    for (const b of this.map.values()) {
      if (b.kind !== "known") continue;
      for (const p of b.parts.values()) {
        current += p.current;
        proposed += p.proposed;
      }
    }
    return { current, proposed };
  }
  sum(kind: ExposureBucket["kind"]): { current: number; proposed: number } {
    let current = 0;
    let proposed = 0;
    for (const b of this.map.values()) {
      if (b.kind !== kind) continue;
      for (const p of b.parts.values()) {
        current += p.current;
        proposed += p.proposed;
      }
    }
    return { current, proposed };
  }
}

const gap = (l: Line, reason: string): ExposureGap => ({ positionId: l.position.id, key: l.key, name: l.position.name, current: l.position.current, proposed: l.position.proposed, reason });

/** Spreads a fund by its weights in one dimension; the uncovered rest is Not available. */
function spread(b: Buckets, l: Line, f: FundExposure, dimension: "country" | "currency", basis: ExposureBasis) {
  const { current, proposed } = l.position;
  let covered = 0;
  for (const w of f.weights.filter((x) => x.dimension === dimension)) {
    covered += w.pct;
    b.add(`${dimension}:${w.bucket}`, w.bucket, "known", basis, "look_through", (current * w.pct) / 100, (proposed * w.pct) / 100);
  }
  const rest = 100 - covered;
  if (rest > 0) b.notAvailable("look_through", (current * rest) / 100, (proposed * rest) / 100);
}

function assetClassDimension(lines: Line[], totals: ExposureResult["totals"]): DimensionExposure {
  const b = new Buckets();
  for (const l of lines) {
    const c = l.position.assetClass;
    b.add(`class:${c}`, ASSET_CLASS_LABELS[c] ?? c, "known", "recorded", isFund(l) ? "fund_level" : "direct", l.position.current, l.position.proposed);
  }
  const known = b.known();
  return { dimension: "asset_class", buckets: b.done(totals), coverage: { of: "portfolio", current: pct(known.current, totals.current), proposed: pct(known.proposed, totals.proposed) }, gaps: [], suggestions: [] };
}

function industryDimension(lines: Line[], totals: ExposureResult["totals"], level: IndustryLevel): DimensionExposure {
  const b = new Buckets();
  const gaps: ExposureGap[] = [];
  const suggestions: ExposureSuggestion[] = [];
  let single = { current: 0, proposed: 0 };
  let untyped = false;
  for (const l of lines) {
    const { current, proposed } = l.position;
    if (!l.type) {
      // A holding with no recorded type may be a single company, so it counts in the coverage it lacks (PR 8).
      single = { current: single.current + current, proposed: single.proposed + proposed };
      if (current || proposed) untyped = true;
      b.notAvailable("direct", current, proposed);
      gaps.push(gap(l, "Security type not recorded"));
      continue;
    }
    if (isFund(l)) {
      b.add("fund", "Funds: industry not available", "not_available", "not_available", "fund_level", current, proposed);
      continue;
    }
    if (!canHaveIndustry(l.type)) {
      b.add("not-company", "Not a single company", "not_applicable", "recorded", "direct", current, proposed);
      continue;
    }
    single = { current: single.current + current, proposed: single.proposed + proposed };
    const basis = fieldBasis(l.record, "industry");
    if (basis && l.record?.industry) {
      const { id, label } = industryBucket(l.record.industry, level);
      b.add(id, label, "known", basis, "direct", current, proposed);
      continue;
    }
    b.notAvailable("direct", current, proposed);
    gaps.push(gap(l, "No industry recorded"));
    const s = l.record?.suggestion?.fields.industry;
    if (s) suggestions.push({ positionId: l.position.id, key: l.key, name: l.position.name, label: industryBucket(s, level).label, current, proposed });
  }
  const known = b.known();
  return {
    dimension: "industry",
    buckets: b.done(totals),
    coverage: { of: "single_company", current: pct(known.current, single.current), proposed: pct(known.proposed, single.proposed), untyped },
    gaps,
    suggestions,
  };
}

function geographyDimension(lines: Line[], totals: ExposureResult["totals"]): DimensionExposure {
  const b = new Buckets();
  const gaps: ExposureGap[] = [];
  const suggestions: ExposureSuggestion[] = [];
  for (const l of lines) {
    const { current, proposed } = l.position;
    if (isCash(l)) {
      b.add("cash", "Cash (no issuer)", "not_applicable", "recorded", "direct", current, proposed);
      continue;
    }
    if (isFund(l)) {
      const f = fundOf(l);
      const basis = l.record ? recordBasis(l.record) : null;
      if (f && basis && f.weights.some((w) => w.dimension === "country")) spread(b, l, f, "country", basis);
      else {
        b.notAvailable("fund_level", current, proposed);
        gaps.push(gap(l, "No fund country data recorded"));
      }
      continue;
    }
    // R2: only an issuer country a source states. `holding.country` is the household's, set at import.
    const basis = fieldBasis(l.record, "issuerCountry");
    if (basis && l.record?.issuerCountry) {
      b.add(`country:${l.record.issuerCountry}`, l.record.issuerCountry, "known", basis, "direct", current, proposed);
      continue;
    }
    b.notAvailable("direct", current, proposed);
    gaps.push(gap(l, "No issuer country recorded"));
    const s = l.record?.suggestion?.fields.issuerCountry;
    if (s) suggestions.push({ positionId: l.position.id, key: l.key, name: l.position.name, label: s, current, proposed });
  }
  const known = b.known();
  const na = b.sum("not_applicable");
  return {
    dimension: "geography",
    buckets: b.done(totals),
    coverage: { of: "portfolio", current: pct(known.current, totals.current - na.current), proposed: pct(known.proposed, totals.proposed - na.proposed) },
    gaps,
    suggestions,
  };
}

function currencyDimension(lines: Line[], totals: ExposureResult["totals"]): DimensionExposure {
  const b = new Buckets();
  const gaps: ExposureGap[] = [];
  for (const l of lines) {
    const { current, proposed } = l.position;
    const f = fundOf(l);
    const basis = l.record ? recordBasis(l.record) : null;
    if (f && basis && f.weights.some((w) => w.dimension === "currency")) {
      spread(b, l, f, "currency", basis);
      continue;
    }
    if (!l.currency) {
      b.notAvailable("direct", current, proposed);
      gaps.push(gap(l, "No currency recorded"));
      continue;
    }
    // A fund without currency weights: its denomination only.
    b.add(`currency:${l.currency}`, l.currency, "known", "recorded", isFund(l) ? "fund_level" : "direct", current, proposed);
  }
  const known = b.known();
  return { dimension: "currency", buckets: b.done(totals), coverage: { of: "portfolio", current: pct(known.current, totals.current), proposed: pct(known.proposed, totals.proposed) }, gaps, suggestions: [] };
}

/** What a registered fund can hold. A home, a private business, a policy or cash in hand never sits inside one. */
const FUND_HOLDABLE = new Set<AssetType>(["stock", "etf", "mutual_fund", "bond", "treasury", "municipal_bond", "corporate_bond", "sovereign_bond", "cd", "reit", "option", "future", "structured_note"]);

/** A fund's look-through list when its record is usable; undefined when the fund can't be looked through. */
const listOf = (l: Line) => {
  const f = fundOf(l);
  return f?.topHoldings?.length && l.record && recordBasis(l.record) ? { asOf: f.asOf, holdings: f.topHoldings } : undefined;
};

function lookThroughOf(lines: Line[]): LookThrough[] {
  return lines.filter((l) => isFund(l) && (l.position.current > 0 || l.position.proposed > 0)).map((l) => ({ fund: l.position.name, holdings: listOf(l) ? "largest_only" : "not_available" }));
}

function concentrationOf(lines: Line[], totals: ExposureResult["totals"]): ConcentrationRow[] {
  const rows = new Map<string, { name: string; type?: AssetType; direct: { current: number; proposed: number }; through: { current: number; proposed: number; via: ConcentrationRow["throughFunds"]["via"] } }>();
  const row = (key: string, name: string) =>
    rows.get(key) ?? (rows.set(key, { name, direct: { current: 0, proposed: 0 }, through: { current: 0, proposed: 0, via: [] } }), rows.get(key)!);
  for (const l of lines) {
    if (isCash(l) || l.position.synthetic) continue;
    const r = row(normalKey(l.key), l.position.name);
    r.type ??= l.type;
    r.direct.current += l.position.current;
    r.direct.proposed += l.position.proposed;
  }
  const funds = lines.filter(isFund);
  const named = new Map<Line, Set<string>>();
  for (const l of funds) {
    const list = listOf(l);
    if (!list) continue;
    named.set(l, new Set(list.holdings.map((t) => normalKey(t.key))));
    for (const t of list.holdings) {
      const r = row(normalKey(t.key), t.name);
      r.through.current += (l.position.current * t.pct) / 100;
      r.through.proposed += (l.position.proposed * t.pct) / 100;
      r.through.via.push({ fund: l.position.name, asOf: list.asOf, pct: t.pct });
    }
  }
  // A fund that doesn't name a security (or names nothing) leaves its exposure unknown, never zero.
  // A security known only from a fund's list has no type here: another fund could hold it too.
  const unreported = (key: string, type: AssetType | undefined, side: "current" | "proposed") =>
    type && !FUND_HOLDABLE.has(type) ? [] : funds.filter((l) => l.position[side] > 0 && normalKey(l.key) !== key && !named.get(l)?.has(key)).map((l) => l.position.name);
  const side = (s: { current: number; proposed: number }): Side => ({ current: s.current, proposed: s.proposed, currentPct: pct(s.current, totals.current), proposedPct: pct(s.proposed, totals.proposed) });
  return [...rows]
    .map(([key, r]) => ({
      key,
      name: r.name,
      direct: side(r.direct),
      throughFunds: { ...side(r.through), via: r.through.via, unreported: { current: unreported(key, r.type, "current"), proposed: unreported(key, r.type, "proposed") } },
    }))
    .sort((a, b) => Math.max(b.direct.current, b.throughFunds.current) - Math.max(a.direct.current, a.throughFunds.current) || a.key.localeCompare(b.key));
}

function sourcesOf(lines: Line[]): ExposureResult["sources"] {
  const seen = new Map<string, { label: string; asOf: string | null }>();
  for (const l of lines) {
    const c = l.record;
    if (!c || !recordBasis(c)) continue;
    const s =
      c.fund && isFund(l)
        ? { label: c.fund.source, asOf: c.fund.asOf }
        : c.provenance.source === "advisor"
          ? { label: "Advisor-entered", asOf: c.provenance.reviewedAt ?? null }
          : { label: c.provenance.sourceDetail ?? c.provenance.source, asOf: c.provenance.effectiveDate ?? c.provenance.retrievedAt ?? null };
    seen.set(`${s.label}|${s.asOf}`, s);
  }
  return [...seen.values()].sort((a, b) => (a.asOf ?? "9999").localeCompare(b.asOf ?? "9999") || a.label.localeCompare(b.label));
}

/**
 * Codex review of 7a98738 (P2): a reviewed candidate's classification as the record of its proposed-only position (keyed
 * by the destination's id, which is the position's). The advisor confirmed it, so it reads as their entry, or as
 * verified when SEC EDGAR was its source. An unreviewed candidate has none: Claude's suggested class never counts.
 */
function candidateRecords(recommendations: readonly Pick<Recommendation, "destination">[]): Map<string, SecurityClassification> {
  const out = new Map<string, SecurityClassification>();
  for (const r of recommendations) {
    const d = r.destination;
    const review = d?.candidate?.review;
    const c = review?.classification;
    if (!d || !review || !c) continue;
    const stated = c.industry ?? (c.advisorCategory?.trim() ? { scheme: "advisor_category" as const, label: c.advisorCategory.trim() } : undefined);
    const industry = stated?.scheme === "sec_sic" && stated.code ? (sicIndustry(stated.code, stated.label) ?? stated) : stated;
    out.set(d.id, {
      key: classificationKey({ id: d.id }),
      securityType: c.securityType,
      assetClass: c.assetClass,
      ...(industry ? { industry } : {}),
      provenance:
        c.source === "sec_edgar"
          ? { status: "verified", source: "sec_edgar", sourceDetail: "SEC EDGAR", reviewedBy: "advisor", reviewedAt: review.reviewedAt }
          : { status: "advisor_entered", source: "advisor", reviewedBy: "advisor", reviewedAt: review.reviewedAt },
      corrections: [],
    });
  }
  return out;
}

/**
 * Exposure for the desk's scope, current versus proposed. `desk` is the shared evaluator's result for the same inputs
 * the page shows; `holdings` are the workspace's current holdings (for identifiers, types and denominations).
 */
export function evaluateExposure(input: {
  desk: DeskResult;
  holdings: Holding[];
  classifications: SecurityClassification[];
  industryLevel?: IndustryLevel;
  /** The records behind the desk, for a reviewed candidate's classification (a proposed-only position has no holding). */
  recommendations?: readonly Pick<Recommendation, "destination">[];
}): ExposureResult {
  const { desk } = input;
  const holdings = new Map(input.holdings.map((h) => [h.id, h] as const));
  const records = new Map(input.classifications.map((c) => [normalKey(c.key), c] as const));
  const candidates = candidateRecords(input.recommendations ?? []);
  const unvaluedIds = new Set(desk.unvalued.map((u) => u.id));
  const lines: Line[] = [];
  for (const p of desk.positions) {
    if (unvaluedIds.has(p.id) || p.current == null || p.proposed == null) continue;
    const h = holdings.get(p.id);
    const key = classificationKey(h ?? { id: p.id });
    const record = records.get(normalKey(key)) ?? (h ? undefined : candidates.get(p.id));
    lines.push({
      position: p as Valued,
      key,
      type: record?.securityType ?? h?.assetType ?? (p.assetClass === "cash" ? "cash" : undefined),
      currency: h?.currency ?? p.proposedNative?.currency,
      record,
    });
  }
  const totals = { ...desk.totals };
  return {
    reportingCurrency: desk.reportingCurrency,
    totals,
    dimensions: {
      asset_class: assetClassDimension(lines, totals),
      industry: industryDimension(lines, totals, input.industryLevel ?? "division"),
      geography: geographyDimension(lines, totals),
      currency: currencyDimension(lines, totals),
    },
    concentration: concentrationOf(lines, totals),
    lookThrough: lookThroughOf(lines),
    unvalued: desk.unvalued.map((u) => ({ id: u.id, name: u.name })),
    sources: sourcesOf(lines),
  };
}
