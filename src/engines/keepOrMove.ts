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
  targetPct: number | null;
}

export interface KeepOrMoveSide {
  /** The actions applied, in saved order: none for Keep current. */
  actions: { id: string; title: string }[];
  rows: KeepOrMoveRow[];
  /** Half the sum of the absolute gaps to the targets, in percentage points; null without a model. */
  offModel: number | null;
  cash: { accountId: string; accountName: string; before: number; after: number }[];
  shortfalls: CashShortfall[];
  /** Units the account funding rule (or another rule) left out, with the reason. */
  leftOut: { recommendationIds: string[]; reason: string }[];
  /** Accounts whose eligible cash ends below the reserve their funding rule sets (headroom in the cash line's currency). */
  belowReserve: { accountId: string; accountName: string; reserve: number; headroom: number | null; currency: string | null }[];
  /** Funded: no shortfall, nothing left out and no reserve breached. */
  funded: boolean;
}

export interface KeepOrMove {
  /** The advisor's model: at least one target weight. Without one there's nothing to move toward. */
  hasModel: boolean;
  draftName: string;
  /** The scope both sides share. */
  scope: { chosen: boolean; accounts: { id: string; name: string }[] };
  reportingCurrency: string;
  keep: KeepOrMoveSide;
  move: KeepOrMoveSide;
}

function sideOf(d: DeskResult, useProposed: boolean): KeepOrMoveSide {
  const rows = d.rows.map((r) => ({ assetClass: r.assetClass, label: r.label, pct: useProposed ? r.proposedPct : r.currentPct, targetPct: r.targetPct }));
  const gaps = rows.filter((r) => r.targetPct != null && r.pct != null).map((r) => Math.abs(r.pct! - r.targetPct!));
  const hasTargets = rows.some((r) => r.targetPct != null);
  // The evaluator's own result on each side: with no actions, only a shortfall the current holdings already have.
  const shortfalls = d.shortfalls;
  const leftOut = d.blocked.map((b) => ({ recommendationIds: b.recommendationIds, reason: b.reason }));
  const belowReserve = d.reserves.filter((r) => r.breached).map((r) => ({ accountId: r.accountId, accountName: r.accountName, reserve: r.reserve, headroom: r.headroom, currency: r.currency }));
  return {
    actions: d.actions.map((r) => ({ id: r.id, title: r.title })),
    rows,
    offModel: hasTargets && gaps.length > 0 ? gaps.reduce((a, b) => a + b, 0) / 2 : null,
    cash: d.cash.map((c) => ({ accountId: c.accountId, accountName: c.accountName, before: c.current, after: useProposed ? c.proposed : c.current })),
    shortfalls,
    leftOut,
    belowReserve,
    funded: shortfalls.length === 0 && leftOut.length === 0 && belowReserve.length === 0,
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
  return {
    hasModel: move.targetSum > 0,
    draftName: input.draft.name,
    scope: { chosen: move.scope.chosen, accounts: move.scope.accountIds.map((id) => ({ id, name: names.get(id) ?? id })) },
    reportingCurrency: move.reportingCurrency,
    keep: sideOf(keep, false),
    move: sideOf(move, true),
  };
}
