import type { Account, Recommendation, WorkingDraft } from "@/domain/types";
import type { NormalizedHolding } from "./normalizationEngine";
import type { CashShortfall, FxContext } from "./proposalEngine";
import { evaluateDesk, type DeskResult } from "./allocationDesk";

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
  /** Accounts whose eligible cash ends below the reserve their funding rule sets (headroom in the cash line's currency). */
  belowReserve: { accountId: string; accountName: string; reserve: number; headroom: number | null; currency: string | null }[];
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

function sideOf(d: DeskResult, useProposed: boolean, kind: ModelKind, titles: Map<string, string>): KeepOrMoveSide {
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
  const belowReserve = d.reserves.filter((r) => r.breached).map((r) => ({ accountId: r.accountId, accountName: r.accountName, reserve: r.reserve, headroom: r.headroom, currency: r.currency }));
  const notApplied = d.unresolved.map((u) => ({ recommendationId: u.recommendationId, title: titles.get(u.recommendationId) ?? u.recommendationId, reason: u.reason }));
  const unvalued = d.unvalued;
  const names = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  const offModelUnavailable = unvalued.length > 0 ? `unavailable until ${names(unvalued.map((h) => h.name))} can be valued in ${d.reportingCurrency}` : null;
  const unverifiedReasons = [
    ...notApplied.map((n) => `“${n.title}” wasn't applied: ${n.reason}`),
    ...unvalued.map((h) => `${h.name} can't be valued in ${d.reportingCurrency}, so it's left out of the weights and cash.`),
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
  const kind = modelKind(move.targetSum);
  return {
    hasModel: move.targetSum > 0,
    model: { kind, targetSum: move.targetSum },
    draftName: input.draft.name,
    scope: { chosen: move.scope.chosen, accounts: move.scope.accountIds.map((id) => ({ id, name: names.get(id) ?? id })) },
    reportingCurrency: move.reportingCurrency,
    keep: sideOf(keep, false, kind, titles),
    move: sideOf(move, true, kind, titles),
  };
}
