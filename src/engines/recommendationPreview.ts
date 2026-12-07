import type { Account, CurrencyCode, Holding, Recommendation, SourceDocument } from "@/domain/types";
import type { NormalizedHolding } from "./normalizationEngine";
import { applyRecommendationsToProposed, cashShortfallsOf, type CashShortfall, type FxContext } from "./proposalEngine";
import { describeAmounts } from "./recommendationAmounts";
import { holdingsFromIncompleteImports, importIssues, describeImportIssue } from "./importCompleteness";

// A recommendation's effect, simulated with the complete proposal engine in
// isolation (issue #33). The engine computes the actual cash offsets,
// household funding of debt paydowns, missing rates and shortfalls; this
// module only compares holdings before and after. Nothing is saved,
// approved or changed: inputs are read, never mutated.
//
// - Standalone: this recommendation alone, on the current holdings.
// - Combined: the full proposal engine's own result with every other
//   approved recommendation, in saved order, shown separately whenever those
//   recommendations actually change this position or its account's cash
//   (including through household funding of a debt paydown). The
//   recommendation being edited replaces its saved version in place, by id,
//   so it is never applied twice and the engine's order is kept; a new draft
//   goes last, where saving it would put it.

export interface Movement {
  holdingId: string;
  name: string;
  accountId: string;
  accountName: string;
  /** In the reporting currency; 0 for a cash line the actions would create. */
  before: number;
  after: number;
  change: number;
  /** Percentage change, or null when the starting value is zero. */
  pctChange: number | null;
  synthetic: boolean;
}

export interface Scenario {
  applied: boolean;
  /** The linked position, current → proposed. */
  position: Movement | null;
  /** Other cash lines that move: offsets, household funding, new cash lines. */
  cash: Movement[];
  /** Shortfalls this scenario creates or deepens. */
  shortfalls: CashShortfall[];
}

export interface PreviewWarning {
  kind: "missing_rate" | "unvalued" | "funding" | "incomplete_import" | "currency_review" | "shortfall";
  message: string;
  /** Whether this keeps the final PDF blocked (now, or once approved and included). */
  blocksFinal: boolean;
}

/** A shortfall this recommendation creates or deepens, with the account's shortfall without it (0 when it creates it). */
export interface FundingShortfall extends CashShortfall {
  before: number;
}

/**
 * Which account supplies the cash for this recommendation, or receives it, from
 * the engine's own result (never a negated position change). With other
 * approved recommendations, this is its own effect on the combined approved
 * proposal: the proposal with it compared with the same proposal without it,
 * in saved order. That's the proposal readiness checks and the PDF issues.
 * - funded: the cash lines it decreases (a purchase, a debt paydown);
 * - proceeds: the cash lines it increases (a sale, a reduction);
 * - underfunded: the shortfalls it creates or deepens there, and only those:
 *   a shortage other recommendations cause is never this one's. The only
 *   state that blocks the final PDF;
 * - none: no cash moves.
 */
export interface RecommendationFunding {
  status: "funded" | "proceeds" | "underfunded" | "none";
  accounts: { id: string; name: string }[];
  /** The cash lines this recommendation moves, in the reporting currency. */
  lines: Movement[];
  shortfalls: FundingShortfall[];
  /** Measured after the other approved recommendations, and different from this recommendation alone. */
  withOthers: boolean;
  /** Shortfalls it would leave on its own that the other approved recommendations fund: information, never a blocker. */
  fundedByOthers: CashShortfall[];
}

export interface RecommendationPreview {
  state: "advisory" | "linked" | "missing_holding" | "cannot_apply" | "no_change" | "simulated";
  reportingCurrency: CurrencyCode;
  holding?: { id: string; name: string; accountName: string; valueDate?: string; currency: CurrencyCode; assetClass: Holding["assetClass"]; isLiability: boolean };
  /** The entered amount and its reporting-currency equivalent, when they differ. */
  amounts: string | null;
  /** A target value is set, so the action amount is ignored. */
  targetOverridesAction: boolean;
  /** Same exposure, different vehicle or lot: the allocation doesn't move. */
  allocationNeutral: boolean;
  standalone: Scenario | null;
  combined: (Scenario & { others: { id: string; title: string }[]; thisChange: number }) | null;
  warnings: PreviewWarning[];
  /** Null when nothing is simulated (advisory, linked, can't be applied). */
  funding: RecommendationFunding | null;
}

// `effect`: this recommendation's own effect (alone, or on the combined
// approved proposal); `shortBefore`: each account's shortfall without it.
function fundingOf(effect: Scenario, shortBefore: Map<string, number>, withOthers: boolean, fundedByOthers: CashShortfall[]): RecommendationFunding {
  const unique = (xs: { id: string; name: string }[]) => xs.filter((x, i) => xs.findIndex((y) => y.id === x.id) === i);
  const lines = effect.cash;
  const common = { lines, withOthers, fundedByOthers };
  if (effect.shortfalls.length > 0) {
    const shortfalls = effect.shortfalls.map((s) => ({ ...s, before: shortBefore.get(s.accountId) ?? 0 }));
    return { ...common, status: "underfunded", accounts: unique(shortfalls.map((s) => ({ id: s.accountId, name: s.accountName }))), shortfalls };
  }
  const down = lines.filter((l) => l.change < 0);
  const up = lines.filter((l) => l.change > 0);
  const named = (ls: Movement[]) => unique(ls.map((l) => ({ id: l.accountId, name: l.accountName })));
  if (down.length > 0) return { ...common, status: "funded", accounts: named(down), shortfalls: [] };
  if (up.length > 0) return { ...common, status: "proceeds", accounts: named(up), shortfalls: [] };
  return { ...common, status: "none", accounts: [], shortfalls: [] };
}

const near = (a: number, b: number) => Math.abs(a - b) < EPSILON;
// Whether two effects move the same cash by the same amounts and leave the same shortfalls.
function sameFunding(a: Scenario, b: Scenario): boolean {
  const key = (s: Scenario) => s.cash.map((c) => `${c.holdingId}`).sort().join("|");
  if (key(a) !== key(b) || a.shortfalls.length !== b.shortfalls.length) return false;
  const bc = new Map(b.cash.map((c) => [c.holdingId, c] as const));
  if (!a.cash.every((c) => near(c.before, bc.get(c.holdingId)!.before) && near(c.after, bc.get(c.holdingId)!.after))) return false;
  const bs = new Map(b.shortfalls.map((s) => [s.accountId, s.shortfall] as const));
  return a.shortfalls.every((s) => bs.has(s.accountId) && near(s.shortfall, bs.get(s.accountId)!));
}

const NET_FLAT = new Set<Recommendation["type"]>(["tax_loss_harvest", "replace_high_fee_fund", "improve_asset_location"]);
const EPSILON = 0.005; // half a cent: anything smaller is floating-point noise

type MaybeValued = Holding & Partial<Pick<NormalizedHolding, "valuation">>;
const valueOf = (h: MaybeValued): number | null =>
  h.valuation ? (h.valuation.status === "valued" ? h.reportingMarketValue ?? null : null) : h.reportingMarketValue ?? null;

function movement(before: MaybeValued | undefined, after: MaybeValued | undefined, accountName: (id: string) => string): Movement | null {
  const h = (after ?? before)!;
  const b = before ? valueOf(before) : 0;
  const a = after ? valueOf(after) : 0;
  if (b == null || a == null) return null;
  const change = a - b;
  return {
    holdingId: h.id,
    name: h.assetName,
    accountId: h.accountId,
    accountName: accountName(h.accountId),
    before: b,
    after: a,
    change,
    pctChange: b === 0 ? null : (change / Math.abs(b)) * 100,
    synthetic: !before,
  };
}

// Compares two engine outputs: the linked position, and every cash line that moved.
function compare(
  from: Holding[],
  to: Holding[],
  positionId: string,
  accounts: Account[],
  fx: FxContext,
  fromShortfalls: CashShortfall[],
  applied: boolean
): Scenario {
  const names = new Map(accounts.map((a) => [a.id, a.name] as const));
  const accountName = (id: string) => names.get(id) ?? id;
  const fromById = new Map(from.map((h) => [h.id, h] as const));
  const position = movement(fromById.get(positionId), to.find((h) => h.id === positionId), accountName);
  const cash: Movement[] = [];
  const isCash = (h: Holding) => h.id !== positionId && !h.isLiability && h.assetClass === "cash";
  for (const h of to) {
    if (!isCash(h)) continue;
    const m = movement(fromById.get(h.id), h, accountName);
    if (m && Math.abs(m.change) >= EPSILON) cash.push(m);
  }
  // Codex on 8c9aaec: a cash line only in `from` (a synthetic line the engine omits when it nets to zero) counts as
  // zero in `to`, so its whole balance is this comparison's movement.
  const toIds = new Set(to.map((h) => h.id));
  for (const h of from) {
    if (!isCash(h) || toIds.has(h.id)) continue;
    const m = movement(h, undefined, accountName);
    if (m && Math.abs(m.change) >= EPSILON) cash.push(m);
  }
  const before = new Map(fromShortfalls.map((s) => [s.accountId, s.shortfall] as const));
  const shortfalls = cashShortfallsOf(to, accounts, fx).filter((s) => s.shortfall > (before.get(s.accountId) ?? 0) + EPSILON);
  return { applied, position, cash, shortfalls };
}

const valueAt = (hs: Holding[], id: string) => {
  const h = hs.find((x) => x.id === id) as MaybeValued | undefined;
  return h ? valueOf(h) : null;
};

// Whether two engine outputs differ at the linked position, at any cash line
// in its account (including a cash line one of them creates), or at any of
// `funding`: the cash lines this recommendation itself moves elsewhere (a
// paydown's household sources).
function changesHere(a: Holding[], b: Holding[], linked: Holding, funding: Set<string>): boolean {
  const ids = new Set(
    [...a, ...b]
      .filter((h) => h.id === linked.id || funding.has(h.id) || (h.accountId === linked.accountId && h.assetClass === "cash" && !h.isLiability))
      .map((h) => h.id)
  );
  for (const id of ids) {
    if (Math.abs((valueAt(a, id) ?? 0) - (valueAt(b, id) ?? 0)) >= EPSILON) return true;
  }
  return false;
}

export function previewRecommendation(input: {
  /** The recommendation as edited (a draft or a saved one being changed). */
  rec: Recommendation;
  /** Current holdings, normalized against the current rates. */
  holdings: Holding[];
  /** Saved recommendations; approved ones other than `rec` form the combined result. */
  recommendations: Recommendation[];
  accounts: Account[];
  fx: FxContext;
  sourceDocuments: SourceDocument[];
}): RecommendationPreview {
  const { rec, holdings, accounts, fx } = input;
  const base = {
    reportingCurrency: fx.reportingCurrency,
    amounts: describeAmounts(rec, fx),
    targetOverridesAction: rec.proposedValue != null && rec.actionAmount != null,
    allocationNeutral: NET_FLAT.has(rec.type),
  };
  const warnings: PreviewWarning[] = [];
  const willBeInPdf = rec.approvedByAdvisor && rec.includeInPdf;
  if (rec.currencyReview?.status === "open") {
    warnings.push({
      kind: "currency_review",
      message: `Currency not yet confirmed: amounts calculated in ${rec.currencyReview.calculatedIn}, saved label ${rec.currencyReview.legacyLabel}. ${
        willBeInPdf ? "Blocks the final PDF until resolved." : "Will block the final PDF once approved and included."
      }`,
      blocksFinal: true,
    });
  }

  // D2: a linked replacement leg or a proposed-investment purchase only means
  // something with its other legs and the account's funding rule; the
  // Allocation desk evaluates it as a unit.
  if (rec.linked || (rec.destination && !rec.relatedHoldingId)) return { ...base, state: "linked", standalone: null, combined: null, warnings, funding: null };
  if (!rec.relatedHoldingId) return { ...base, state: "advisory", standalone: null, combined: null, warnings, funding: null };
  const linked = holdings.find((h) => h.id === rec.relatedHoldingId) as MaybeValued | undefined;
  if (!linked) return { ...base, state: "missing_holding", standalone: null, combined: null, warnings, funding: null };
  const account = accounts.find((a) => a.id === linked.accountId);
  const holdingInfo = {
    id: linked.id,
    name: linked.assetName,
    accountName: account?.name ?? linked.accountId,
    valueDate: linked.valuationDate,
    currency: linked.currency,
    assetClass: linked.assetClass,
    isLiability: !!linked.isLiability,
  };

  const incomplete = holdingsFromIncompleteImports(input.sourceDocuments, holdings);
  if (incomplete.has(linked.id)) {
    const issue = importIssues(input.sourceDocuments, holdings).find((i) => i.documentId === linked.sourceTrace?.sourceDocumentId);
    warnings.push({
      kind: "incomplete_import",
      message: `From an incomplete import${issue ? ` (${describeImportIssue(issue)})` : ""}: the portfolio may be missing positions. Blocks the final PDF until the import is complete.`,
      blocksFinal: true,
    });
  }

  if (linked.valuation && linked.valuation.status !== "valued") {
    warnings.unshift({
      kind: "unvalued",
      message: `${linked.assetName} can't be valued in ${fx.reportingCurrency} (no ${linked.valuation.currency}/${fx.reportingCurrency} rate), so this recommendation can't be applied until the rate is added in Exchange rates.`,
      blocksFinal: true,
    });
    return { ...base, state: "cannot_apply", holding: holdingInfo, standalone: { applied: false, position: null, cash: [], shortfalls: [] }, combined: null, warnings, funding: null };
  }

  // Standalone: this recommendation alone. The engine takes its list as the
  // approved set; the draft's own approval flags don't matter here.
  const current = holdings;
  const currentShortfalls = cashShortfallsOf(current, accounts, fx);
  const alone = applyRecommendationsToProposed(current, [rec], accounts, fx);
  // Its account's funding rule can't fund it (D2): unapplied, for that reason.
  const unfunded = alone.blocked.find((b) => b.recommendationIds.includes(rec.id));
  if (unfunded) {
    warnings.unshift({ kind: "funding", message: unfunded.reason, blocksFinal: true });
    return { ...base, state: "cannot_apply", holding: holdingInfo, standalone: { applied: false, position: movement(linked, linked, () => holdingInfo.accountName), cash: [], shortfalls: [] }, combined: null, warnings, funding: null };
  }
  const unresolved = alone.unresolved.find((u) => u.recommendationId === rec.id);
  if (unresolved) {
    warnings.unshift({ kind: "missing_rate", message: unresolved.reason, blocksFinal: true });
    return { ...base, state: "cannot_apply", holding: holdingInfo, standalone: { applied: false, position: movement(linked, linked, () => holdingInfo.accountName), cash: [], shortfalls: [] }, combined: null, warnings, funding: null };
  }
  const standalone = compare(current, alone.holdings, linked.id, accounts, fx, currentShortfalls, true);
  const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: fx.reportingCurrency });
  const shortfallText = (s: CashShortfall, before: number) =>
    `${s.accountName} would be short ${usd(s.shortfall)} of cash${before > EPSILON ? ` (${usd(before)} without this recommendation)` : ""}. Reduce the amount, or fund it with a sale or more cash; a cash shortfall from a purchase or debt paydown blocks the final PDF.`;

  // Combined: the list the full proposal would use, in saved order, with
  // this recommendation in place of its saved version (a new draft last).
  const inPlace = input.recommendations.some((r) => r.id === rec.id)
    ? input.recommendations.map((r) => (r.id === rec.id ? rec : r))
    : [...input.recommendations, rec];
  const otherApproved = inPlace.filter((r) => r.id !== rec.id && r.approvedByAdvisor);
  let combined: RecommendationPreview["combined"] = null;
  // Funding: this recommendation's own effect on the proposal readiness checks
  // and the PDF issues (alone, when nothing else is approved).
  let effect: Scenario | null = standalone;
  let shortBefore = new Map(currentShortfalls.map((s) => [s.accountId, s.shortfall] as const));
  let withOthers = false;
  let fundedByOthers: CashShortfall[] = [];
  if (otherApproved.length > 0) {
    const withoutThis = applyRecommendationsToProposed(current, otherApproved, accounts, fx);
    const withThis = applyRecommendationsToProposed(current, inPlace.filter((r) => r.id === rec.id || r.approvedByAdvisor), accounts, fx);
    const withoutShortfalls = cashShortfallsOf(withoutThis.holdings, accounts, fx);
    const appliedWithOthers =
      !withThis.blocked.some((b) => b.recommendationIds.includes(rec.id)) && !withThis.unresolved.some((u) => u.recommendationId === rec.id);
    if (appliedWithOthers) {
      effect = compare(withoutThis.holdings, withThis.holdings, linked.id, accounts, fx, withoutShortfalls, true);
      shortBefore = new Map(withoutShortfalls.map((s) => [s.accountId, s.shortfall] as const));
      withOthers = !sameFunding(effect, standalone);
      const shortNow = new Set(effect.shortfalls.map((s) => s.accountId));
      fundedByOthers = standalone.shortfalls.filter((s) => !shortNow.has(s.accountId));
    } else {
      // It can't be applied after the others: the funding warning below says why; no funding is claimed.
      effect = null;
    }
    // Relevant when the other approved recommendations change this position,
    // its account's cash or the cash this recommendation draws on, on their
    // own or together with this one.
    const funding = new Set(standalone.cash.map((c) => c.holdingId));
    const here = (a: Holding[], b: Holding[]) => changesHere(a, b, linked, funding);
    if (here(current, withoutThis.holdings) || here(alone.holdings, withThis.holdings)) {
      const touching = otherApproved.filter((r) => here(current, applyRecommendationsToProposed(current, [r], accounts, fx).holdings));
      // Fine alone, but too large after the actions saved before it.
      const tooLarge = withThis.blocked.find((b) => b.cause === "below_zero" && b.recommendationIds.includes(rec.id));
      if (tooLarge) warnings.push({ kind: "funding", message: `With the other approved recommendations, ${tooLarge.reason}`, blocksFinal: true });
      // Shortfalls are measured against the proposal without this recommendation: only the ones it creates or deepens.
      const scenario = compare(current, withThis.holdings, linked.id, accounts, fx, withoutShortfalls, !tooLarge && !withThis.unresolved.some((u) => u.recommendationId === rec.id));
      // Only the cash in this position's account and the cash this recommendation itself moves: another account's
      // cash, moved only by the other recommendations, isn't part of this recommendation's effect.
      const ownCash = new Set([...standalone.cash, ...(effect?.cash ?? [])].map((c) => c.holdingId));
      scenario.cash = scenario.cash.filter((c) => c.accountId === linked.accountId || ownCash.has(c.holdingId));
      const a = valueAt(withThis.holdings, linked.id);
      const b = valueAt(withoutThis.holdings, linked.id);
      combined = {
        ...scenario,
        others: (touching.length > 0 ? touching : otherApproved).map((r) => ({ id: r.id, title: r.title })),
        thisChange: a != null && b != null ? a - b : 0,
      };
    }
  }
  if (effect) {
    for (const s of effect.shortfalls) {
      const message = shortfallText(s, shortBefore.get(s.accountId) ?? 0);
      warnings.push({ kind: "shortfall", message: withOthers ? `With the other approved recommendations, ${message}` : message, blocksFinal: true });
    }
  }
  for (const s of fundedByOthers) {
    warnings.push({
      kind: "shortfall",
      message: `On its own, this would leave ${s.accountName} short ${usd(s.shortfall)} of cash; the other approved recommendations fund it, so it doesn't block the final PDF.`,
      blocksFinal: false,
    });
  }

  const moved = Math.abs(standalone.position?.change ?? 0) >= EPSILON || standalone.cash.length > 0;
  return {
    ...base,
    state: moved || rec.proposedValue != null ? "simulated" : "no_change",
    holding: holdingInfo,
    standalone,
    combined,
    warnings,
    funding: effect ? fundingOf(effect, shortBefore, withOthers, fundedByOthers) : null,
  };
}
