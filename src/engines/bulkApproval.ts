import type { ClientProfile, Holding, Recommendation, WorkingDraft } from "@/domain/types";
import type { SecurityClassification } from "@/domain/classification";
import { needsIntentRestatement } from "./allocationDesk";
import { exampleKind, knownOrigin } from "./recommendationOrigin";
import { snapshotStatus, workspaceReadiness, type SnapshotSource } from "./approvedSnapshot";
import { approvalRestriction, isExploratory } from "./allocationProposal";
import { hasReason, isKeepCurrent } from "./keepCurrent";
import { groupProblem, incompleteGroups, owningProposalIds, tradeGroupMembers, tradeGroupOf } from "./tradeGroupIntegrity";

/**
 * #113: which records in a view "Approve all eligible" approves. One rule for the button's count, its confirmation
 * and the ids it submits. Eligible: pending (not approved, not rejected), with a known Claude or advisor origin, and
 * sized explicitly (a record saved without an amount needs an explicit size first, R07, which the store enforces).
 * Records whose origin wasn't recorded stay listed for individual review, never relabelled or approved in bulk;
 * examples (prewritten, scripted or test) are never eligible.
 */
export function bulkApproval(
  inView: Recommendation[],
  ws?: { recommendations: Recommendation[]; client: ClientProfile; holdings?: Holding[]; classifications?: SecurityClassification[] }
): { eligible: Recommendation[]; unknownPending: Recommendation[]; needsSize: Recommendation[]; exploratory: Recommendation[]; anyEligibleApproved: boolean } {
  const pending = (r: Recommendation) => !r.approvedByAdvisor && r.status !== "excluded";
  // PR 6c-1: judged against the whole decision (its candidates' gaps), not only the records in view.
  const exploratory = (r: Recommendation) => isExploratory(r, ws?.recommendations ?? inView, ws?.client);
  // Codex review of 7a98738 (P1): a purchase the client's restrictions now refuse is never counted, as the store refuses it.
  const restricted = (r: Recommendation) => !!ws?.holdings && approvalRestriction(r, { recommendations: ws.recommendations, client: ws.client, holdings: ws.holdings, classifications: ws.classifications }) != null;
  const kind = (r: Recommendation) => knownOrigin(r)?.kind;
  // #123: drafts returned via the connector are AI drafts like Claude's: eligible once sized, approval still the advisor's.
  const authored = inView.filter((r) => kind(r) === "claude" || kind(r) === "connector" || kind(r) === "advisor");
  return {
    // A Keep current without its reason is approved on its own card, once the reason is written.
    eligible: authored.filter((r) => pending(r) && !needsIntentRestatement(r) && !(isKeepCurrent(r) && !hasReason(r)) && !exploratory(r) && !restricted(r)),
    // PR 6b: an exploratory decision's records are never approved, in bulk or one by one.
    exploratory: inView.filter((r) => pending(r) && exploratory(r)),
    unknownPending: inView.filter((r) => pending(r) && (kind(r) == null || kind(r) === "unrecorded")),
    needsSize: authored.filter((r) => pending(r) && needsIntentRestatement(r)),
    anyEligibleApproved: authored.some((r) => r.approvedByAdvisor && r.status !== "excluded"),
  };
}

/** Why a pending record isn't eligible for approval in one step, in the words its row uses. */
function blockedReason(r: Recommendation, ws: { recommendations: Recommendation[]; client: ClientProfile; holdings: Holding[]; classifications?: SecurityClassification[] }): string {
  const name = `“${r.title.trim() || "Untitled recommendation"}”`;
  const kind = knownOrigin(r)?.kind;
  if (kind == null || kind === "unrecorded") return `${name} has no recorded origin: approve it on its own row if you mean to use it, or reject it.`;
  if (isExploratory(r, ws.recommendations, ws.client)) return `${name} is exploratory: it can't be approved as part of a complete proposal.`;
  const restriction = approvalRestriction(r, ws);
  if (restriction) return `${name} is restricted: ${restriction}`;
  if (needsIntentRestatement(r)) return `${name} needs an explicit amount first.`;
  if (isKeepCurrent(r) && !hasReason(r)) return `${name} needs the reason for keeping the current holdings.`;
  return `${name} can't be approved in one step: review it on its own row.`;
}

export type ApproveVersionPlan =
  | { ok: true; ids: string[]; recommendations: Recommendation[] }
  | { ok: false; reasons: string[] };

/**
 * Final usability task 3: what "Approve version" would do now, changing nothing. The active alternative's records that
 * aren't examples are judged by bulkApproval; if any pending one isn't eligible, nothing is approved and each such record
 * gives its reason. Otherwise the eligible ones are marked approved on a copy (approval and status only: whether a
 * record's explanation is shown in the client proposal stays the advisor's own choice) and the shared readiness, the
 * gate buildSnapshot applies, is run on that copy; every failing check is a reason. A version that already matches the
 * workspace, with nothing new to approve, isn't approved again. The caller re-reads the workspace when the advisor
 * confirms, runs this and buildSnapshot on `recommendations`, and writes both together or neither.
 *
 * FINAL_UI_UX_POLISH_PLAN.md 8l: `include` is the explanations the advisor ticked in the approval dialog (includeAllPlan's
 * ids, as the dialog listed them). They are shown in the client proposal on the same copy before it is judged, so
 * approving and including are one write. Without it, no explanation changes (as before).
 */
export function approveVersionPlan(input: SnapshotSource, now: Date, opts: { include?: readonly string[] } = {}): ApproveVersionPlan {
  const shown = new Set(opts.include ?? []);
  const at = now.toISOString();
  const ws = shown.size ? { ...input, recommendations: input.recommendations.map((r) => (shown.has(r.id) && !r.includeInPdf ? { ...r, includeInPdf: true, updatedAt: at } : r)) } : input;
  const members = new Set(ws.workingDraft.memberIds);
  const inDraft = ws.recommendations.filter((r) => members.has(r.id) && exampleKind(r) == null);
  const judged = { recommendations: ws.recommendations, client: ws.client, holdings: ws.holdings, classifications: ws.classifications };
  const eligible = new Set(bulkApproval(inDraft, judged).eligible.map((r) => r.id));
  const pending = inDraft.filter((r) => !r.approvedByAdvisor && r.status !== "excluded");
  // Codex review of 29264cb (P2): a group is judged on the complete set; one rejected, deleted or missing trade blocks it.
  const broken = incompleteGroups(ws.recommendations, members);
  const groupsHere = new Set(inDraft.map((r) => tradeGroupOf(r, ws.recommendations)).filter((g): g is string => !!g && broken.has(g)));
  const blocked = [
    ...[...groupsHere].map((g) => `A trade group can't be approved in part: ${broken.get(g)}`),
    ...pending.filter((r) => !eligible.has(r.id)).map((r) => blockedReason(r, judged)),
  ];
  if (blocked.length) return { ok: false, reasons: blocked };
  const ids = pending.map((r) => r.id);
  const recommendations = ws.recommendations.map((r) => (eligible.has(r.id) ? { ...r, approvedByAdvisor: true, status: "approved" as const, updatedAt: at } : r));
  const latest = [...ws.snapshots].sort((a, b) => b.version - a.version)[0];
  if (ids.length === 0 && latest && snapshotStatus(latest, ws, now).kind === "matches")
    return { ok: false, reasons: [`Version ${latest.version} already matches the working proposal: there is nothing new to approve.`] };
  const failing = workspaceReadiness({ ...ws, recommendations }, now).filter((c) => !c.passed);
  if (failing.length) return { ok: false, reasons: failing.map((c) => (c.detail ? `${c.label}: ${c.detail}` : c.label)) };
  return { ok: true, ids, recommendations };
}

export interface IncludeAllPlan {
  /** The records whose explanation "Include all eligible" would show in the client proposal. */
  ids: string[];
  /** Records of the working proposal it leaves as they are, each with the reason in its row's words. */
  skipped: { id: string; reason: string }[];
}

/**
 * Final polish P1: what "Include all eligible in the client proposal" would do now, changing nothing. Of the working
 * proposal's records that aren't examples, rejected or excluded, and whose explanation isn't shown yet, it includes those
 * already approved or eligible for approval (bulkApproval's rule). A trade group is all or nothing: one ineligible leg
 * leaves the whole group as it is. It only ever turns explanations on, and approves nothing.
 */
export function includeAllPlan(ws: Pick<SnapshotSource, "workingDraft" | "recommendations" | "client" | "holdings" | "classifications">): IncludeAllPlan {
  const members = new Set(ws.workingDraft.memberIds);
  const inDraft = ws.recommendations.filter((r) => members.has(r.id) && exampleKind(r) == null && r.status !== "excluded");
  const judged = { recommendations: ws.recommendations, client: ws.client, holdings: ws.holdings, classifications: ws.classifications };
  const eligible = new Set(bulkApproval(inDraft, judged).eligible.map((r) => r.id));
  const ok = (r: Recommendation) => r.approvedByAdvisor || eligible.has(r.id);
  // Codex review of 29264cb (P2): group completeness is judged on the complete set before any record is selected, so a
  // rejected, deleted or outside-the-proposal trade keeps its whole group out.
  const blockedGroups = incompleteGroups(ws.recommendations, members);
  for (const r of inDraft) {
    const g = tradeGroupOf(r, ws.recommendations);
    if (g && !ok(r) && !blockedGroups.has(g)) blockedGroups.set(g, `In the same trade group as “${r.title.trim() || "Untitled recommendation"}”, which can't be included yet.`);
  }
  const ids: string[] = [];
  const skipped: IncludeAllPlan["skipped"] = [];
  for (const r of inDraft) {
    if (r.includeInPdf) continue;
    const g = tradeGroupOf(r, ws.recommendations);
    if (!ok(r)) skipped.push({ id: r.id, reason: blockedReason(r, judged) });
    else if (g && blockedGroups.has(g)) skipped.push({ id: r.id, reason: blockedGroups.get(g)! });
    else ids.push(r.id);
  }
  return { ids, skipped };
}

export type TradeGroupApprovalPlan = { ok: true; ids: string[]; recommendations: Recommendation[] } | { ok: false; reasons: string[] };

/**
 * Codex review of 29264cb (P1): what approving (or unapproving) one trade group would write, changing nothing. Its
 * members come from the complete set, whatever view the card was in. Approving needs an intact group (no rejected,
 * deleted or missing trade) whose pending trades are each eligible (bulkApproval's rule); then every pending trade is
 * approved together, or none is. Unapproving withdraws the approval of every approved trade. Status follows the record
 * editor's rule; whether a trade's explanation is shown stays the advisor's own choice.
 */
export function tradeGroupApprovalPlan(
  ws: { recommendations: Recommendation[]; client: ClientProfile; holdings: Holding[]; classifications?: SecurityClassification[]; workingDraft?: WorkingDraft; alternatives?: WorkingDraft[] },
  groupId: string,
  approved: boolean,
  at: string
): TradeGroupApprovalPlan {
  const members = tradeGroupMembers(ws.recommendations).get(groupId);
  if (!members?.length) return { ok: false, reasons: ["That trade group no longer exists."] };
  const status = (r: Recommendation): Recommendation["status"] =>
    approved ? (r.status === "implemented" ? r.status : "approved") : r.status === "approved" || r.status === "implemented" ? "draft" : r.status;
  if (!approved) {
    const ids = members.filter((r) => r.approvedByAdvisor).map((r) => r.id);
    const set = new Set(ids);
    return { ok: true, ids, recommendations: ws.recommendations.map((r) => (set.has(r.id) ? { ...r, approvedByAdvisor: false, status: status(r), updatedAt: at } : r)) };
  }
  // Codex review of 0338a02 (P2): judged against the proposal the group belongs to, whichever view the card is in.
  const problem = groupProblem(members, owningProposalIds(members, ws.workingDraft ? [ws.workingDraft, ...(ws.alternatives ?? [])] : undefined));
  if (problem) return { ok: false, reasons: [problem] };
  const pending = members.filter((r) => !r.approvedByAdvisor);
  const eligible = new Set(bulkApproval(pending, ws).eligible.map((r) => r.id));
  const blocked = pending.filter((r) => !eligible.has(r.id)).map((r) => blockedReason(r, { ...ws, holdings: ws.holdings }));
  if (blocked.length) return { ok: false, reasons: blocked };
  const set = new Set(pending.map((r) => r.id));
  return { ok: true, ids: [...set], recommendations: ws.recommendations.map((r) => (set.has(r.id) ? { ...r, approvedByAdvisor: true, status: status(r), updatedAt: at } : r)) };
}

/**
 * Codex review of 29264cb: of the records "Approve all eligible" would approve, those it may: a trade group's pending
 * trades only when the group is intact and every pending trade of it is among them.
 */
export function wholeGroupsOnly(candidates: Recommendation[], recommendations: Recommendation[], drafts?: readonly WorkingDraft[]): Recommendation[] {
  const chosen = new Set(candidates.map((r) => r.id));
  const groups = tradeGroupMembers(recommendations);
  return candidates.filter((r) => {
    const g = tradeGroupOf(r, recommendations);
    if (!g) return true;
    const members = groups.get(g) ?? [r];
    return groupProblem(members, owningProposalIds(members, drafts)) == null && members.every((x) => x.approvedByAdvisor || chosen.has(x.id));
  });
}
