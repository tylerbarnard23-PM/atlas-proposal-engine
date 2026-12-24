import type { Account, Recommendation, WorkingDraft } from "@/domain/types";
import type { NormalizedHolding } from "./normalizationEngine";
import type { CashShortfall, FxContext, ReserveStatus } from "./proposalEngine";
import { evaluateDesk, type DeskResult } from "./allocationDesk";
import { reviewedAlternative } from "./approvedSnapshot";
import { linkTargets, unresolvedRecommendationLinks, type UnresolvedLink } from "./recommendationLinks";
import { formatCurrencyCode } from "@/utils/formatting";

// Recommendation builder: Keep current or Move toward my model, compared on the same rules
// (docs/roadmap/RECOMMENDATION_KEEP_OR_MOVE.md). Both sides come from the Allocation desk's one evaluator, with the same
// holdings, accounts (and their funding rules), rates, scope and targets: Keep current applies no actions, Move applies
// the working draft's. Nothing is saved, approved or applied.

export interface KeepOrMoveRow {
  assetClass: string;
  label: string;
  /** The side's weight in percent of the scope total, or null when the scope has no valued holdings. */
  pct: number | null;
  /** The model's weight; with a complete model, 0 for a held class without a target (`impliedTarget`). */
  targetPct: number | null;
  /** A complete model's 0% for a held class the advisor gave no target. */
  impliedTarget: boolean;
}

/** Targets totalling 100% (within the desk's own ±0.05) are complete; below is partial, above is over. */
export type ModelKind = "complete" | "partial" | "over";

export interface KeepOrMoveSide {
  /** The actions applied, in saved order: none for Keep current. */
  actions: { id: string; title: string }[];
  rows: KeepOrMoveRow[];
  /** Half the sum of the absolute gaps to the targets, in percentage points; null unless the model is complete and every in-scope holding is valued. */
  offModel: number | null;
  /** Why the distance can't be stated: an in-scope holding has no usable value, so the weights cover only part of the scope. */
  offModelUnavailable: string | null;
  cash: { accountId: string; accountName: string; before: number; after: number }[];
  shortfalls: CashShortfall[];
  /** Units the account funding rule (or another rule) left out, with the reason. */
  leftOut: { recommendationIds: string[]; reason: string }[];
  /** Accounts whose eligible cash is known to end below the reserve their funding rule sets (in the reserve's own currency). */
  belowReserve: { accountId: string; accountName: string; reserve: number; headroom: number | null; currency: string | null }[];
  /**
   * Reserves that can't be checked: the designated cash is missing, no longer a cash line, can't be valued, or is valued
   * in another currency than the reserve. Kept in the reserve's own saved currency, never converted; not a shortfall.
   */
  reserveUnverified: { accountId: string; accountName: string; reserve: number; reserveCurrency: string | null; reason: string }[];
  /** Actions the evaluator couldn't apply (for example no exchange rate), with its own reason: their cash isn't in the result. */
  notApplied: { recommendationId: string; title: string; reason: string }[];
  /** In-scope holdings with no usable value in the reporting currency: left out of the weights. */
  unvalued: { id: string; name: string }[];
  /**
   * funded: no shortfall, nothing left out, no reserve breached, nothing unapplied or unvalued. not_funded: a shortfall,
   * a left-out unit or a breached reserve. unverified: otherwise, an action wasn't applied or a holding can't be valued.
   */
  fundingStatus: "funded" | "not_funded" | "unverified";
  /** Why funding can't be verified, one sentence each (also listed beside a not_funded status). */
  unverifiedReasons: string[];
  /** fundingStatus === "funded". */
  funded: boolean;
}

export interface KeepOrMove {
  /** The advisor's model: at least one target weight. Without one there's nothing to move toward. */
  hasModel: boolean;
  /** Whether the targets cover the whole scope; only a complete model has an overall distance. */
  model: { kind: ModelKind; targetSum: number };
  draftName: string;
  /** The scope both sides share. */
  scope: { chosen: boolean; accounts: { id: string; name: string }[] };
  reportingCurrency: string;
  keep: KeepOrMoveSide;
  move: KeepOrMoveSide;
}

export const modelKind = (targetSum: number): ModelKind => (targetSum > 100.05 ? "over" : targetSum < 99.95 ? "partial" : "complete");

/** Why a reserve can't be checked, from the evaluator's own status; null when its eligible cash is measured. */
function reserveUnverifiedReason(r: ReserveStatus): string | null {
  if (r.problem === "removed") return "its designated eligible cash was removed";
  if (r.problem === "not_cash") return "its designated eligible cash is no longer a cash line in this account";
  if (r.problem === "reserve_currency")
    return r.reserveCurrency ? `its designated eligible cash is valued in ${r.sourceCurrency}, but the reserve was set in ${r.reserveCurrency}` : `the reserve has no recorded currency (its designated eligible cash is valued in ${r.sourceCurrency})`;
  if (r.available == null) return "its designated eligible cash can't be valued";
  return null;
}

const reserveLabel = (reserve: number, currency: string | null) => (currency ? formatCurrencyCode(reserve, currency) : `${reserve.toLocaleString("en-US", { maximumFractionDigits: 2 })} (currency not recorded)`);

function sideOf(d: DeskResult, useProposed: boolean, kind: ModelKind, titles: Map<string, string>, links: Map<string, UnresolvedLink>): KeepOrMoveSide {
  const complete = kind === "complete";
  const rows = d.rows.map((r) => {
    const pct = useProposed ? r.proposedPct : r.currentPct;
    // A complete model leaves no room for a class without a target: it's implied at 0%, held or not.
    const impliedTarget = complete && r.targetPct == null;
    return { assetClass: r.assetClass, label: r.label, pct, targetPct: impliedTarget ? 0 : r.targetPct, impliedTarget };
  });
  const gaps = rows.filter((r) => r.targetPct != null && r.pct != null).map((r) => Math.abs(r.pct! - r.targetPct!));
  // The evaluator's own result on each side: with no actions, only a shortfall the current holdings already have.
  const shortfalls = d.shortfalls;
  const leftOut = d.blocked.map((b) => ({ recommendationIds: b.recommendationIds, reason: b.reason }));
  // A measured shortfall against the reserve, or a reserve that can't be checked: never the one reported as the other.
  const reserveUnverified = d.reserves.flatMap((r) => {
    const reason = reserveUnverifiedReason(r);
    return reason ? [{ accountId: r.accountId, accountName: r.accountName, reserve: r.reserve, reserveCurrency: r.reserveCurrency, reason }] : [];
  });
  const belowReserve = d.reserves
    .filter((r) => r.breached && !reserveUnverifiedReason(r))
    .map((r) => ({ accountId: r.accountId, accountName: r.accountName, reserve: r.reserve, headroom: r.headroom, currency: r.reserveCurrency ?? r.currency }));
  // The evaluator's own unapplied actions, then a draft action whose link no longer resolves: the evaluator skips a
  // missing holding without an entry, so it would otherwise read as applied and funded.
  const notApplied = [
    ...d.unresolved.map((u) => ({ recommendationId: u.recommendationId, title: titles.get(u.recommendationId) ?? u.recommendationId, reason: u.reason })),
    ...d.actions
      .filter((r) => links.has(r.id) && !d.unresolved.some((u) => u.recommendationId === r.id))
      .map((r) => ({ recommendationId: r.id, title: r.title, reason: `its ${linkTargets(links.get(r.id)!)} was removed, so it isn't applied and moves no cash` })),
  ];
  const unvalued = d.unvalued;
  const names = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  const offModelUnavailable = unvalued.length > 0 ? `unavailable until ${names(unvalued.map((h) => h.name))} can be valued in ${d.reportingCurrency}` : null;
  const unverifiedReasons = [
    ...notApplied.map((n) => `“${n.title}” wasn't applied: ${n.reason}`),
    ...unvalued.map((h) => `${h.name} can't be valued in ${d.reportingCurrency}, so it's left out of the weights and cash.`),
    ...reserveUnverified.map((r) => `${r.accountName}'s ${reserveLabel(r.reserve, r.reserveCurrency)} reserve can't be checked: ${r.reason}.`),
  ];
  const fundingStatus = shortfalls.length > 0 || leftOut.length > 0 || belowReserve.length > 0 ? "not_funded" : unverifiedReasons.length > 0 ? "unverified" : "funded";
  return {
    actions: d.actions.map((r) => ({ id: r.id, title: r.title })),
    rows,
    offModel: complete && !offModelUnavailable && gaps.length > 0 ? gaps.reduce((a, b) => a + b, 0) / 2 : null,
    offModelUnavailable,
    cash: d.cash.map((c) => ({ accountId: c.accountId, accountName: c.accountName, before: c.current, after: useProposed ? c.proposed : c.current })),
    shortfalls,
    leftOut,
    belowReserve,
    reserveUnverified,
    notApplied,
    unvalued,
    fundingStatus,
    unverifiedReasons,
    funded: fundingStatus === "funded",
  };
}

export function compareKeepAndMove(input: {
  /** Current holdings, normalized against the current rates. */
  holdings: NormalizedHolding[];
  accounts: Account[];
  recommendations: Recommendation[];
  draft: WorkingDraft;
  fx: FxContext;
}): KeepOrMove {
  const move = evaluateDesk({ ...input, view: "draft" });
  const keep = evaluateDesk({ ...input, draft: { ...input.draft, memberIds: [] }, view: "draft" });
  const names = new Map(input.accounts.map((a) => [a.id, a.name] as const));
  const titles = new Map(input.recommendations.map((r) => [r.id, r.title] as const));
  const links = new Map(unresolvedRecommendationLinks({ recommendations: input.recommendations, holdings: input.holdings, accounts: input.accounts }).map((l) => [l.recommendationId, l] as const));
  const kind = modelKind(move.targetSum);
  return {
    hasModel: move.targetSum > 0,
    model: { kind, targetSum: move.targetSum },
    draftName: input.draft.name,
    scope: { chosen: move.scope.chosen, accounts: move.scope.accountIds.map((id) => ({ id, name: names.get(id) ?? id })) },
    reportingCurrency: move.reportingCurrency,
    keep: sideOf(keep, false, kind, titles, links),
    move: sideOf(move, true, kind, titles, links),
  };
}

/**
 * FINAL_UI_UX_POLISH_PLAN.md 8l (Codex review of a719e27): what an approved version will hold. `recommendations` is the
 * approval plan's result (approveVersionPlan), so Move applies only the actions it approves, as the snapshot's approved
 * view does: never an example, never a rejected record. Scope, targets and model are those of the alternative the
 * version will save (reviewedAlternative over the planned records, as the snapshot's capture picks it; Codex review of
 * c248dfc), which need not be the active working draft. That alternative's order is kept.
 */
export function versionFigures(input: Parameters<typeof compareKeepAndMove>[0] & { alternatives: WorkingDraft[] }): KeepOrMove {
  const { alternatives, ...rest } = input;
  const saved = reviewedAlternative({ recommendations: input.recommendations, workingDraft: input.draft, alternatives });
  const approved = input.recommendations.filter((r) => r.approvedByAdvisor).map((r) => r.id);
  const inOrder = new Set(saved.memberIds);
  const memberIds = [...saved.memberIds.filter((id) => approved.includes(id)), ...approved.filter((id) => !inOrder.has(id))];
  return compareKeepAndMove({ ...rest, draft: { ...saved, memberIds } });
}
