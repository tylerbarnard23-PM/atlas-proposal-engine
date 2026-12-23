import type { Recommendation, WorkingDraft } from "@/domain/types";
import { allocationLegGroups } from "./allocationProposal";

// Codex review of 29264cb (P1 and P2 on #180), docs/roadmap/FINAL_POLISH.md "trade-group approval integrity": a trade
// group (a desk linked replacement, or one of Claude's implementation groups) is approved and included whole or not at
// all. Its members are always read from the complete recommendation set, never from a filtered view. This is the one
// rule the store guard, group approval, Approve all eligible, Include all eligible, Approve version and readiness use.

const quote = (r: Recommendation) => `“${r.title.trim() || "Untitled recommendation"}”`;

/** Each trade group's members in the complete set, in saved order: `linked.groupId`, or else the allocation group. */
export function tradeGroupMembers(recommendations: Recommendation[]): Map<string, Recommendation[]> {
  const allocation = allocationLegGroups(recommendations);
  const out = new Map<string, Recommendation[]>();
  for (const r of recommendations) {
    const g = r.linked?.groupId ?? allocation.get(r.id);
    if (g) out.set(g, [...(out.get(g) ?? []), r]);
  }
  return out;
}

/** The group a record belongs to, or null. */
export function tradeGroupOf(r: Recommendation, recommendations: Recommendation[]): string | null {
  return r.linked?.groupId ?? allocationLegGroups(recommendations).get(r.id) ?? null;
}

/**
 * Why a group can't be approved or included now, or null when it is intact. Incomplete: a member was rejected or
 * excluded; fewer members exist than its linked count (one was deleted); or, given the working proposal's members,
 * a live member isn't in it.
 */
export function groupProblem(members: Recommendation[], workingIds?: ReadonlySet<string>): string | null {
  const rejected = members.find((r) => r.status === "excluded");
  if (rejected) return `${quote(rejected)} in its trade group was rejected: reopen it to use the group, or reject the group's other trades too.`;
  const expected = Math.max(0, ...members.map((r) => r.linked?.legs ?? 0));
  if (expected > members.length) return `Its trade group has ${members.length} of its ${expected} trades: the others were deleted. Reject or delete the rest of the group.`;
  if (workingIds) {
    // Codex review of 74a9fed (P2): with proposal membership known, a group no proposal holds is refused too.
    if (!members.some((r) => workingIds.has(r.id))) return NO_PROPOSAL;
    const outside = members.find((r) => !workingIds.has(r.id));
    if (outside) return `${quote(outside)} in its trade group isn't in the working proposal: add the whole group or none of it.`;
  }
  return null;
}

/**
 * Codex reviews of 0338a02 and 74a9fed (P2): the members of the proposal a group belongs to, the first of `drafts` (the
 * working proposal comes first) that holds any of its trades; an empty set when the workspace's proposals are known but
 * none holds one (the group was taken off the desk, or every trade rejected and reopened), which `groupProblem` refuses.
 * Undefined only without membership data (no drafts given, as from an older backup), so the group is then judged on the
 * complete set alone.
 */
export function owningProposalIds(members: Recommendation[], drafts?: readonly WorkingDraft[]): ReadonlySet<string> | undefined {
  const known = (drafts ?? []).filter((x) => Array.isArray(x?.memberIds));
  if (known.length === 0) return undefined;
  const d = known.find((x) => members.some((r) => x.memberIds.includes(r.id)));
  return new Set(d?.memberIds ?? []);
}

/** Every incomplete group in the complete set, with its reason. */
export function incompleteGroups(recommendations: Recommendation[], workingIds?: ReadonlySet<string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const [g, members] of tradeGroupMembers(recommendations)) {
    const p = groupProblem(members, workingIds);
    if (p) out.set(g, p);
  }
  return out;
}

/**
 * Why approving `rec` now would approve a rejected trade or part of an incomplete group, or null. Judged on the complete
 * set with `rec` as it would be written.
 */
export function approvalIntegrityProblem(rec: Recommendation, recommendations: Recommendation[], drafts?: readonly WorkingDraft[]): string | null {
  if (rec.status === "excluded") return `${quote(rec)} was rejected: reopen it before approving it.`;
  const all = recommendations.some((r) => r.id === rec.id) ? recommendations.map((r) => (r.id === rec.id ? rec : r)) : [...recommendations, rec];
  const g = tradeGroupOf(rec, all);
  if (!g) return null;
  const members = tradeGroupMembers(all).get(g) ?? [rec];
  return groupProblem(members, owningProposalIds(members, drafts));
}

const NO_PROPOSAL = "Its trade group isn't in any proposal: add the whole group to the working proposal before approving it.";
const DELETED = /^Its trade group has (\d+) of its (\d+) trades: the others were deleted\. Reject or delete the rest of the group\.$/;

/** REPEAT_PROPOSALS.md: one line per cause. A problem several groups share is reported once, with how many groups. */
function once(problems: string[]): string[] {
  const counts = new Map<string, number>();
  for (const p of problems) counts.set(p, (counts.get(p) ?? 0) + 1);
  return [...counts].map(([p, n]) => {
    if (n === 1) return p;
    const d = DELETED.exec(p);
    if (d) return `${n} trade groups have ${d[1]} of their ${d[2]} trades: the others were deleted. Reject or delete the rest of each group.`;
    return `${p} (${n} trade groups)`;
  });
}

/**
 * The readiness problems: approved or shown records that are rejected, or that belong to an incomplete group. Empty for
 * any workspace the store's guard produced; an older backup or a direct write can hold them. REPEAT_PROPOSALS.md: a
 * cause several groups share is reported once (readiness leaves an approved version's own trades to approved_in_proposal).
 */
export function issuedGroupProblems(recommendations: Recommendation[], drafts?: readonly WorkingDraft[]): string[] {
  const issued = (r: Recommendation) => r.approvedByAdvisor || r.includeInPdf;
  const out: string[] = [];
  for (const r of recommendations) if (issued(r) && r.status === "excluded" && !tradeGroupOf(r, recommendations)) out.push(`${quote(r)} was rejected but is still approved.`);
  for (const [, members] of tradeGroupMembers(recommendations)) {
    if (!members.some(issued)) continue;
    // Codex reviews of 0338a02 and 74a9fed (P2): and, once a trade of it is approved, wholly in the proposal it belongs
    // to (a version freezes every approved trade).
    const p = groupProblem(members, members.some((r) => r.approvedByAdvisor) ? owningProposalIds(members, drafts) : undefined);
    if (p) out.push(p);
  }
  return once(out);
}

/** Whether any of these problems is a rejected trade (the only case where reopening one is the advice). */
export const mentionsRejection = (problems: string[]) => problems.some((p) => /was rejected/.test(p));
