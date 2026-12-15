// PR 8 (docs/roadmap/OKAFOR_ACCEPTANCE.md): an approved version's exposure, from its own frozen inputs only. One desk
// for a version (the advisor record's R4 page and Deliver's in-app view both use it) and one wording for its coverage
// and basis, so the two never disagree. Missing data is "not available", never zero.
import type { ApprovedSnapshot, Recommendation } from "@/domain/types";
import type { ProposalPdfTemplateProps } from "@/pdf/templates/ProposalPdfTemplate";
import { evaluateDesk, type DeskResult } from "./allocationDesk";
import { snapshotTemplateProps } from "./approvedSnapshot";
import { EXPOSURE_BASIS_LABEL, EXPOSURE_DIMENSIONS, evaluateExposure, type ExposureBucket, type ExposureDimension, type ExposureResult } from "./exposureEngine";
import { normalizeHoldings, type NormalizedHolding } from "./normalizationEngine";
import { formatPercent } from "@/utils/formatting";

type DeskFx = Parameters<typeof evaluateDesk>[0]["fx"];

/** A version's desk: its approved actions over its own scope, in the approved view (as its results are). */
export function snapshotDesk(p: {
  holdings: NormalizedHolding[];
  accounts: ProposalPdfTemplateProps["accounts"];
  approved: Recommendation[];
  fx: DeskFx;
  snapshot: NonNullable<ProposalPdfTemplateProps["snapshot"]>;
  modelPin?: ProposalPdfTemplateProps["modelPin"];
  evaluator?: ProposalPdfTemplateProps["evaluator"];
}): DeskResult {
  const s = p.snapshot;
  return evaluateDesk({
    holdings: p.holdings,
    accounts: p.accounts,
    recommendations: p.approved,
    draft: { id: s.id, name: s.alternativeName, scopeAccountIds: s.scopeAccountIds, memberIds: p.approved.map((r) => r.id), targets: {}, inputBasis: s.inputBasis, model: p.modelPin ?? null, createdAt: s.approvedAt, updatedAt: s.approvedAt },
    fx: p.fx,
    view: "approved",
    evaluator: p.evaluator,
  });
}

export type VersionExposure = { kind: "frozen"; desk: DeskResult; exposure: ExposureResult } | { kind: "not_frozen" };

/**
 * The version's exposure, or `not_frozen` for one approved before classifications were kept with each version. The gate
 * is the advisor record's: a version with the evidence layout froze the classifications it uses (none frozen means none
 * was used), and one without it never kept them, so its exposure can't be shown as approved.
 */
export function versionExposure(s: ApprovedSnapshot): VersionExposure {
  if (!s.inputs.recordLayout) return { kind: "not_frozen" };
  const classifications = s.inputs.classifications ?? [];
  const p = snapshotTemplateProps(s, { variant: "final", presentation: "issued" });
  const reportingCurrency = p.client.proposalOutputCurrency;
  const desk = snapshotDesk({
    holdings: normalizeHoldings(p.holdings, p.fxRates, reportingCurrency),
    accounts: p.accounts,
    approved: p.recommendations.filter((r) => r.approvedByAdvisor),
    fx: { reportingCurrency, rates: p.fxRates, now: new Date(p.now ?? s.approvedAt) },
    snapshot: p.snapshot!,
    modelPin: p.modelPin,
    evaluator: p.evaluator,
  });
  return { kind: "frozen", desk, exposure: evaluateExposure({ desk, holdings: p.holdings, classifications, recommendations: p.recommendations }) };
}

/** A weight as the record prints it: one decimal, or a dash for a side with nothing in the bucket. */
export const exposurePct = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}%`);
/** A change in points, or a dash for none. */
export const exposurePts = (n: number | null) => (n == null || Math.abs(n) < 0.05 ? "—" : `${n > 0 ? "+" : "−"}${Math.abs(n).toFixed(1)} pts`);

/** Where a bucket's figures come from, in the record's words. */
export const bucketBasisText = (b: ExposureBucket) =>
  b.kind === "not_applicable" ? "Doesn't apply" : [...new Set(b.parts.map((p) => EXPOSURE_BASIS_LABEL[p.basis]))].join(", ") || EXPOSURE_BASIS_LABEL.not_available;

/** What industry coverage is measured against: single companies, plus any holding whose type isn't recorded. */
export const industryCoverageBase = (c: { untyped?: boolean }) =>
  c.untyped ? "single-company holdings and holdings with no recorded security type (any of which may be a single company)" : "single-company holdings";

/** How much of the scope a dimension's data covers, today and as proposed. */
export function exposureCoverageText(exposure: ExposureResult, d: ExposureDimension): string {
  const c = exposure.dimensions[d].coverage;
  if (d === "asset_class") return "Every valued holding has an asset class, as recorded on the holding.";
  if (c.current == null && c.proposed == null) return d === "industry" ? "No single-company holdings, so industry doesn't apply." : "Nothing here has this kind of data.";
  const of = c.of === "single_company" ? industryCoverageBase(c) : "the investment scope";
  const what = d === "industry" ? "Industry data" : d === "geography" ? "Issuer country data" : "Currency data";
  if ((c.current ?? 0) < 0.05 && (c.proposed ?? 0) < 0.05) return `No source states this for ${of} yet: shown as not available, never as zero.`;
  if (c.untyped) return `${what} covers ${formatPercent(c.current ?? 0, 0)} today and ${formatPercent(c.proposed ?? 0, 0)} as proposed, of ${of}.`;
  return `${what} covers ${formatPercent(c.current ?? 0, 0)} of ${of} today and ${formatPercent(c.proposed ?? 0, 0)} as proposed.`;
}

export const EXPOSURE_DIMENSION_TITLE: Record<ExposureDimension, string> = { asset_class: "Asset class", industry: "Industry (SEC SIC)", geography: "Geography (issuer)", currency: "Currency" };
export const EXPOSURE_DIMENSION_NOTE: Record<ExposureDimension, string> = {
  asset_class: "Funds count whole, at fund level, as on the allocation desk.",
  industry: "The SEC's Standard Industrial Classification as EDGAR publishes it, or the advisor's own category: not GICS. Funds aren't spread by industry.",
  geography: "The issuer's country as a source states it, and funds' holdings by issuer country where N-PORT data is recorded. Not economic exposure.",
  currency: "Denomination for direct holdings; the underlying currencies for funds with N-PORT data, otherwise the fund's denomination.",
};

// Launch (docs/roadmap/LAUNCH_CONFIGURATION.md): a version names SEC EDGAR, SEC SIC or N-PORT only when it used them,
// so a version with those sources keeps its words and one without them names no data provider.
const usesSecSic = (x: ExposureResult) => x.sources.some((s) => /EDGAR|sec_edgar/i.test(s.label));
const usesNport = (x: ExposureResult) => x.sources.some((s) => /N-PORT/i.test(s.label));
const PLAIN_NOTE: Record<ExposureDimension, string> = {
  asset_class: EXPOSURE_DIMENSION_NOTE.asset_class,
  industry: "The industry code (SIC) or category the advisor recorded. Funds aren't spread by industry.",
  geography: "The issuer's country as recorded. Not economic exposure.",
  currency: "Denomination: a fund counts in its own currency.",
};
/** A dimension's title for this exposure. */
export function exposureDimensionTitle(x: ExposureResult, d: ExposureDimension): string {
  return d === "industry" && !usesSecSic(x) ? "Industry" : EXPOSURE_DIMENSION_TITLE[d];
}
/** A dimension's note for this exposure: the source-specific words only where that source was used. */
export function exposureDimensionNote(x: ExposureResult, d: ExposureDimension): string {
  if (d === "industry") return usesSecSic(x) ? EXPOSURE_DIMENSION_NOTE.industry : PLAIN_NOTE.industry;
  if (d === "geography" || d === "currency") return usesNport(x) ? EXPOSURE_DIMENSION_NOTE[d] : PLAIN_NOTE[d];
  return EXPOSURE_DIMENSION_NOTE[d];
}
const recordsSome = (x: ExposureResult, d: ExposureDimension) => x.dimensions[d].buckets.some((b) => b.kind === "known" && ((b.currentPct ?? 0) > 0 || (b.proposedPct ?? 0) > 0));
/** The dimensions worth a table: asset class always; another only when the version records some of it. */
export function exposureDimensionsShown(x: ExposureResult): ExposureDimension[] {
  return EXPOSURE_DIMENSIONS.filter((d) => d === "asset_class" || recordsSome(x, d));
}
const OMITTED_NAME: Record<ExposureDimension, string> = { asset_class: "asset class", industry: "industry", geography: "issuer country", currency: "currency" };
/** One sentence naming the dimensions left out because nothing in the version records them; empty when none are. */
export function exposureOmittedText(x: ExposureResult): string {
  const shown = exposureDimensionsShown(x);
  const left = EXPOSURE_DIMENSIONS.filter((d) => !shown.includes(d)).map((d) => OMITTED_NAME[d]);
  if (!left.length) return "";
  const list = left.length === 1 ? left[0] : `${left.slice(0, -1).join(", ")} and ${left[left.length - 1]}`;
  const cap = list[0].toUpperCase() + list.slice(1);
  return `${cap} ${left.length === 1 ? "isn't" : "aren't"} shown: nothing in this version records ${left.length === 1 ? "it" : "them"}.`;
}
