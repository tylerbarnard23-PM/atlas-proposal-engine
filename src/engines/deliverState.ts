import type { PdfGenerationJob } from "@/domain/types";
import type { ReadinessView } from "@/engines/readinessTasks";
import { issuedClientProposal } from "@/engines/pdfDocuments";
import type { ProposalFacts, ProposalStatus } from "@/engines/proposalStatus";
import type { Stage } from "@/lib/legacyRoutes";

// Task 7b: what the readiness pill, the Deliver marker, each version's status and the next action agree on. The latest
// approved version, whether the working proposal still matches it (snapshotStatus, passed in) and whether its client
// proposal was issued (the typed PDF history). Nothing is stored.

export interface LatestVersion {
  id: string;
  version: number;
  /** The working proposal still matches the version. */
  current: boolean;
  /** The version's client proposal was issued (a succeeded final client proposal, never the advisor record). */
  finalIssued: boolean;
  /** When the version was approved (the snapshot's own record), for the share-first rule. */
  approvedAt?: string;
}

export function latestVersionFacts<S extends { id: string; version: number; approvedAt?: string }>(snapshots: S[], history: PdfGenerationJob[], matches: (s: S) => boolean): LatestVersion | null {
  const top = snapshots.reduce<S | null>((a, s) => (!a || s.version > a.version ? s : a), null);
  if (!top) return null;
  return { id: top.id, version: top.version, current: matches(top), finalIssued: !!issuedClientProposal(history, top.id), ...(top.approvedAt ? { approvedAt: top.approvedAt } : {}) };
}

/** The work the working proposal holds, in the status's order, as the pill names it; null when there is none. */
export function workInHand(p: ProposalFacts): string | null {
  if (p.questionOpen) return "Claude's question to answer";
  if (p.draftReturned) return p.unsharedChanges ? "Claude's draft out of date" : "Claude's draft to review";
  if (p.pending > 0) return `${p.pending} to approve`;
  return null;
}

export type PillTone = "start" | "warning" | "positive";

/**
 * The top bar's pill: before any portfolio evidence (final usability task 7: no accounts and no holdings) and no approved
 * version, where to start, with no count; then the readiness count while work is left; then (review of #150) the working proposal's own
 * work, prefixed with an issued version that still matches so the two stay distinct; then the version step the next
 * action names. It is never green while the status is a work state. `evidence` defaults to true (today's text).
 */
/** The pill's text while the share-first rule holds; the pill then opens the share step, as the next action does. */
export const SHARE_FIRST_PILL = "Update to share with Claude";

export function readinessPillState(view: Pick<ReadinessView, "ready" | "count"> & Partial<Pick<ReadinessView, "byStage">>, latest: LatestVersion | null, proposal?: ProposalFacts, evidence = true): { tone: PillTone; text: string } {
  // Review fix round 1: an engagement with a version (its accounts and holdings since deleted) keeps the count.
  if (!evidence && !latest) return { tone: "start", text: "Start by adding a statement" };
  // FINAL_UI_UX_POLISH_PLAN.md 8m: the share-first rule (the next action's O1 step) reads the same in the pill. The
  // next action puts it after Client and Portfolio checks and before Proposal ones (release-candidate journey, 24 Dec:
  // a changed answer after version 1 left a strategy to re-review, and the pill read "Final PDF: 1 to resolve" while the
  // next step said to share the update). Only the pill's words and link follow; no check is skipped or cleared.
  const beforeProposal = view.byStage ? view.byStage.client.length + view.byStage.portfolio.length > 0 : !view.ready;
  if (proposal?.shareFirst && !beforeProposal) return { tone: "warning", text: SHARE_FIRST_PILL };
  if (!view.ready) return { tone: "warning", text: `Final PDF: ${view.count} to resolve` };
  const work = proposal && !proposal.approvedStale ? workInHand(proposal) : null;
  if (work) return { tone: "warning", text: latest?.current && latest.finalIssued ? `Version ${latest.version} issued · ${work}` : work };
  if (!latest || !latest.current) return { tone: "positive", text: `Ready to approve version ${(latest?.version ?? 0) + 1}` };
  if (!latest.finalIssued) return { tone: "positive", text: `Ready to issue version ${latest.version}` };
  return { tone: "positive", text: `Version ${latest.version} issued` };
}

/**
 * The stage rail's done markers, from the same view and status (review of #150). Proposal is done once it is approved
 * (or further) with nothing it holds outstanding; Deliver only once the status is Delivered, so newer work in the
 * working proposal reopens it even while an issued version still matches.
 */
export function stageMarkers({ view, holdings, status }: { view: Pick<ReadinessView, "byStage">; holdings: number; status: ProposalStatus }): Record<Stage, boolean> {
  return {
    client: view.byStage.client.length === 0,
    portfolio: holdings > 0 && view.byStage.portfolio.length === 0,
    proposal: holdings > 0 && view.byStage.proposal.length === 0 && (status === "Approved" || status === "Ready to deliver" || status === "Delivered"),
    deliver: status === "Delivered",
  };
}
