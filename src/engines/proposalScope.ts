import type { Recommendation, WorkingDraft } from "@/domain/types";

// docs/roadmap/REPEAT_PROPOSALS.md: one proposal scope from preview to final PDF. The proposal being approved is the one
// alternative holding the approved actions; an approved action in no alternative is outside every proposal. Readiness
// reports it once (and judges everything else without it), and Start a new proposal sets an approved version's actions
// aside so the next proposal starts from the current recorded holdings. Nothing here changes holdings or a version.

/** What these rules read of an approved version: its number and the IDs of the actions it froze. */
export interface VersionMembers {
  version: number;
  inputs: { recommendations: Pick<Recommendation, "id">[] };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Each recommendation ID frozen in an approved version, with the latest version holding it. */
export function versionOfRecommendation(versions: readonly VersionMembers[] | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const v of versions ?? []) for (const r of v.inputs?.recommendations ?? []) out.set(r.id, Math.max(out.get(r.id) ?? 0, v.version));
  return out;
}

/** The drafts readiness can judge membership by (an older caller sends none). */
const knownDrafts = (drafts: readonly WorkingDraft[] | undefined) => (drafts ?? []).filter((d) => Array.isArray(d?.memberIds));

/**
 * An approved version's own actions that are still approved but that no alternative holds, or null when that can't be
 * known (no drafts or no versions given). They belong to the earlier proposal: the preview and Claude's share don't
 * apply them, so the next version and the final PDF mustn't either. An approval outside every draft that no version
 * froze keeps its existing treatment (the desk's Approved view, the trade-group and alternative checks).
 */
export function approvedOutsideProposals(recommendations: Recommendation[], drafts: readonly WorkingDraft[] | undefined, versions: readonly VersionMembers[] | undefined): Recommendation[] | null {
  const known = knownDrafts(drafts);
  if (known.length === 0 || !versions?.length) return null;
  const held = new Set(known.flatMap((d) => d.memberIds));
  const of = versionOfRecommendation(versions);
  return recommendations.filter((r) => r.approvedByAdvisor && of.has(r.id) && !held.has(r.id));
}

/** The one sentence readiness gives for them: how many, from which version, and how to resolve it. */
export function outsideProposalDetail(outside: Recommendation[], versions?: readonly VersionMembers[]): string {
  const n = outside.length;
  const of = versionOfRecommendation(versions);
  const nums = [...new Set(outside.map((r) => of.get(r.id)).filter((v): v is number => v != null))].sort((a, b) => a - b);
  const named = nums.length ? `version${nums.length === 1 ? "" : "s"} ${nums.join(" and ")}` : "an approved version";
  const them = plural(n, "it", "them");
  return `${n} approved ${plural(n, "recommendation", "recommendations")} from ${named} ${plural(n, "isn't", "aren't")} in any proposal. Prepare the next proposal to set ${them} aside (${named} stays exactly as approved), or add ${them} back to the working proposal, or unapprove ${them}.`;
}

export type NewProposalPlan =
  | { ok: true; recommendations: Recommendation[]; memberIds: string[]; setAside: number; version: number }
  | { ok: false; reason: string };

/**
 * Start a new proposal, changing nothing: every live recommendation frozen in an approved version that is still in the
 * working proposal, approved or shown in the client proposal is set aside (approval and inclusion withdrawn, its status
 * back to draft unless rejected, as Unapprove does, and taken off the working proposal). Everything else stays, scope, targets and
 * funding rules included. Holdings, versions and documents are never changed, and no earlier trade is taken as executed.
 */
export function newProposalPlan(
  ws: { recommendations: Recommendation[]; workingDraft: WorkingDraft; snapshots: readonly VersionMembers[] },
  at: string
): NewProposalPlan {
  if (ws.snapshots.length === 0) return { ok: false, reason: "There's no approved version yet, so the working proposal is the first one. Change it, or reject what you don't want." };
  const of = versionOfRecommendation(ws.snapshots);
  const members = new Set(ws.workingDraft.memberIds);
  const aside = ws.recommendations.filter((r) => of.has(r.id) && (members.has(r.id) || r.approvedByAdvisor || r.includeInPdf));
  if (aside.length === 0) return { ok: false, reason: "The working proposal holds nothing from an approved version: it already starts from the current recorded holdings." };
  const ids = new Set(aside.map((r) => r.id));
  const recommendations = ws.recommendations.map((r) =>
    ids.has(r.id) ? { ...r, approvedByAdvisor: false, includeInPdf: false, status: r.status === "excluded" ? r.status : ("draft" as const), updatedAt: at } : r
  );
  return { ok: true, recommendations, memberIds: ws.workingDraft.memberIds.filter((id) => !ids.has(id)), setAside: aside.length, version: Math.max(...aside.map((r) => of.get(r.id)!)) };
}

/** The working proposal's members frozen in an approved version, with the latest such version (for the share's note). */
export function versionActionsInProposal(memberIds: readonly string[], versions: readonly VersionMembers[] | undefined): { count: number; version: number } | null {
  const of = versionOfRecommendation(versions);
  const held = memberIds.filter((id) => of.has(id));
  return held.length ? { count: held.length, version: Math.max(...held.map((id) => of.get(id)!)) } : null;
}

/**
 * For Claude's scope overview: what the proposal already holds. Its figures include those actions, and a returned
 * decision's groups are added after them; none of them is taken as executed (holdings are as recorded).
 */
export function proposalBaseline(actions: Pick<Recommendation, "approvedByAdvisor">[]): string {
  if (actions.length === 0) return "Current recorded holdings; no actions are in this proposal yet. Proposed figures equal current ones until your groups are added.";
  const approved = actions.filter((a) => a.approvedByAdvisor).length;
  return `Current recorded holdings plus the ${actions.length} ${plural(actions.length, "action", "actions")} already in this proposal (${approved} approved). Proposed figures include ${plural(actions.length, "it", "them")}, and the groups you return are added after ${plural(actions.length, "it", "them")}. None is taken as executed: holdings are as recorded.`;
}

/** An approved version's number, approval time and frozen actions, for the history on Recommendations. */
export interface VersionHistoryGroup<R> {
  version: number;
  approvedAt: string;
  recommendations: R[];
}

/**
 * FINAL_UI_UX_POLISH_PLAN.md 8k: recommendations an approved version froze that are now history: in no alternative and
 * not approved (set aside by Prepare the next proposal, or taken off by hand). Grouped under the latest version holding
 * each, newest first, so the working list and the bulk actions never show them. An approved one outside every proposal
 * isn't history: readiness names it and the advisor resolves it. Display only; versions and records are unchanged.
 */
export function versionHistory<R extends Pick<Recommendation, "id" | "approvedByAdvisor">>(
  recommendations: readonly R[],
  drafts: readonly Pick<WorkingDraft, "memberIds">[] | undefined,
  versions: readonly (VersionMembers & { approvedAt: string })[] | undefined,
  /** Records a readiness check still asks the advisor to fix on their card (e.g. a deleted holding): never history. */
  actionable?: ReadonlySet<string>
): { groups: VersionHistoryGroup<R>[]; ids: Set<string> } {
  const known = (drafts ?? []).filter((d) => Array.isArray(d?.memberIds));
  if (known.length === 0 || !versions?.length) return { groups: [], ids: new Set() };
  const held = new Set(known.flatMap((d) => d.memberIds));
  const of = versionOfRecommendation(versions);
  const byVersion = new Map<number, R[]>();
  for (const r of recommendations) {
    const v = of.get(r.id);
    if (v == null || held.has(r.id) || r.approvedByAdvisor || actionable?.has(r.id)) continue;
    byVersion.set(v, [...(byVersion.get(v) ?? []), r]);
  }
  const groups = [...byVersion.entries()]
    .sort(([a], [b]) => b - a)
    .map(([version, recs]) => ({ version, approvedAt: versions.find((s) => s.version === version)?.approvedAt ?? "", recommendations: recs }));
  return { groups, ids: new Set(groups.flatMap((g) => g.recommendations.map((r) => r.id))) };
}
