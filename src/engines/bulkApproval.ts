import type { Recommendation } from "@/domain/types";
import { needsIntentRestatement } from "./allocationDesk";
import { knownOrigin } from "./recommendationOrigin";
import { isExploratory } from "./allocationProposal";
import { hasReason, isKeepCurrent } from "./keepCurrent";

/**
 * #113: which records in a view "Approve all eligible" approves. One rule for the button's count, its confirmation
 * and the ids it submits. Eligible: pending (not approved, not rejected), with a known Claude or advisor origin, and
 * sized explicitly (a record saved without an amount needs an explicit size first, R07, which the store enforces).
 * Records whose origin wasn't recorded stay listed for individual review, never relabelled or approved in bulk;
 * examples (prewritten, scripted or test) are never eligible.
 */
export function bulkApproval(inView: Recommendation[]): { eligible: Recommendation[]; unknownPending: Recommendation[]; needsSize: Recommendation[]; exploratory: Recommendation[]; anyEligibleApproved: boolean } {
  const pending = (r: Recommendation) => !r.approvedByAdvisor && r.status !== "excluded";
  const kind = (r: Recommendation) => knownOrigin(r)?.kind;
  // #123: drafts returned via the connector are AI drafts like Claude's: eligible once sized, approval still the advisor's.
  const authored = inView.filter((r) => kind(r) === "claude" || kind(r) === "connector" || kind(r) === "advisor");
  return {
    // A Keep current without its reason is approved on its own card, once the reason is written.
    eligible: authored.filter((r) => pending(r) && !needsIntentRestatement(r) && !(isKeepCurrent(r) && !hasReason(r)) && !isExploratory(r)),
    // PR 6b: an exploratory decision's records are never approved, in bulk or one by one.
    exploratory: inView.filter((r) => pending(r) && isExploratory(r)),
    unknownPending: inView.filter((r) => pending(r) && (kind(r) == null || kind(r) === "unrecorded")),
    needsSize: authored.filter((r) => pending(r) && needsIntentRestatement(r)),
    anyEligibleApproved: authored.some((r) => r.approvedByAdvisor && r.status !== "excluded"),
  };
}
