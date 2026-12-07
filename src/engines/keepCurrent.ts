import type { Account, Holding, Recommendation } from "@/domain/types";
import { applyRecommendationsToProposed, type FxContext } from "./proposalEngine";

// Recommendation builder: a reasoned no-change proposal. "Keep current" is a
// portfolio-wide hold: type "hold" with no linked holding, account,
// replacement or destination. That is the shape Stratovell AI's "maintain the
// current mix" already has; nothing new is stored. It can be issued when it
// carries the advisor's reason and no other approved recommendation changes
// a holding, since a proposal can't both keep the holdings and change them.

const EPSILON = 0.005; // half a cent

export function isKeepCurrent(r: Recommendation): boolean {
  return r.type === "hold" && !r.relatedHoldingId && !r.relatedAccountId && !r.linked && !r.destination;
}

export const hasReason = (r: Recommendation) => r.rationale.trim().length > 0;

export interface KeepCurrentProblems {
  /** Approved Keep current recommendations. */
  approved: Recommendation[];
  /** Approved Keep current recommendations with no reason. */
  unreasoned: Recommendation[];
  /** Other approved recommendations that change holdings (or would, if they could be applied). */
  changes: Recommendation[];
}

/** Whether this recommendation, applied alone, changes any holding, or is an action the engine refuses to apply. */
function changesHoldings(r: Recommendation, holdings: Holding[], accounts: Account[], fx: FxContext): boolean {
  if (r.linked || r.destination) return true;
  if (!r.relatedHoldingId) return false;
  const out = applyRecommendationsToProposed(holdings, [r], accounts, fx);
  if (out.blocked.some((b) => b.recommendationIds.includes(r.id)) || out.unresolved.some((u) => u.recommendationId === r.id)) return true;
  const before = new Map(holdings.map((h) => [h.id, h.nativeMarketValue] as const));
  if (out.holdings.length !== holdings.length) return true;
  return out.holdings.some((h) => !before.has(h.id) || Math.abs((before.get(h.id) ?? 0) - h.nativeMarketValue) >= EPSILON);
}

export function keepCurrentProblems(input: { holdings: Holding[]; accounts: Account[]; recommendations: Recommendation[]; fx: FxContext }): KeepCurrentProblems {
  const approved = input.recommendations.filter((r) => r.approvedByAdvisor);
  const keep = approved.filter(isKeepCurrent);
  if (keep.length === 0) return { approved: [], unreasoned: [], changes: [] };
  return {
    approved: keep,
    unreasoned: keep.filter((r) => !hasReason(r)),
    changes: approved.filter((r) => !isKeepCurrent(r) && changesHoldings(r, input.holdings, input.accounts, input.fx)),
  };
}

/** The approved proposal is a Keep current and nothing else changes: the PDF says so first. */
export function isNoChangeProposal(p: KeepCurrentProblems): boolean {
  return p.approved.length > 0 && p.changes.length === 0;
}

/** A Keep current the advisor starts on Recommendations, from a new blank recommendation: unapproved, with no reason yet. */
export function keepCurrentDraft(blank: Recommendation): Recommendation {
  return { ...blank, title: "Keep current holdings", type: "hold", relatedHoldingId: undefined, relatedAccountId: undefined, includeInPdf: true };
}
