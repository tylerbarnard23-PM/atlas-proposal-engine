// Task 7: the one proposal status. It is derived, never stored, from facts the workspace and the share already hold:
// the share's confirmed state on the server, this browser's waiting update, the recommendations' approval and the
// approved versions. Every surface (the Proposal header, the stage rail, Home and the next step) reads it from here.

export const PROPOSAL_STATUSES = [
  "Not started",
  "Awaiting Claude",
  "Additional information required",
  "Draft out of date",
  "Draft ready for review",
  "Awaiting advisor approval",
  "Approved",
  "Changed since approval",
  "Ready to deliver",
  "Delivered",
] as const;

export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export interface ProposalFacts {
  /** A share with Claude exists for this engagement. */
  shared: boolean;
  /** This browser's update to that share failed and is waiting to be retried. */
  shareFailed: boolean;
  /** The workspace changed since the update Claude has. */
  unsharedChanges: boolean;
  /** Claude asked a question about the update it has, and it is still open. */
  questionOpen: boolean;
  /** Claude's draft for the update it has came back and isn't yet added. */
  draftReturned: boolean;
  /** Recommendations waiting for the advisor's approval. */
  pending: number;
  /** Recommendations the advisor approved for the proposal. */
  approved: number;
  /** Approved advice whose facts changed since it was approved. */
  approvedStale: boolean;
  /** The latest approved version: whether the workspace still matches it, and whether its final PDF was issued. */
  latest: { id: string; version: number; current: boolean; finalIssued: boolean } | null;
}

/** Work in the working proposal: Claude's open question, a returned draft or recommendations waiting for approval. */
export function workUnderway(f: ProposalFacts): boolean {
  return f.questionOpen || f.draftReturned || f.pending > 0;
}

/**
 * One status for the working proposal. Changed facts first, then Claude's open question, then a returned draft (out of
 * date when the workspace changed since it was shared), then recommendations waiting for approval, and only then a
 * matching version (review of #150: an issued version that still matches doesn't hide newer work; it stays issued).
 */
export function proposalStatus(f: ProposalFacts): ProposalStatus {
  if (f.approvedStale) return "Changed since approval";
  if (f.questionOpen) return "Additional information required";
  if (f.draftReturned) return f.unsharedChanges ? "Draft out of date" : "Draft ready for review";
  if (f.pending > 0) return "Awaiting advisor approval";
  if (f.latest?.current) return f.latest.finalIssued ? "Delivered" : "Ready to deliver";
  if (f.approved > 0) return "Approved";
  return f.shared ? "Awaiting Claude" : "Not started";
}

export type StripStep = "prepare" | "claude" | "review" | "approve";
export type StripState = "done" | "current" | "todo" | "skipped";
export const STRIP_STEPS: StripStep[] = ["prepare", "claude", "review", "approve"];

const CURRENT: Partial<Record<ProposalStatus, StripStep>> = {
  "Not started": "prepare",
  "Awaiting Claude": "claude",
  "Additional information required": "claude",
  "Draft out of date": "claude",
  "Draft ready for review": "review",
  "Awaiting advisor approval": "approve",
  "Changed since approval": "approve",
};

/** The four steps on the Proposal screen, from the same status: one current step, or none once approved. */
export function proposalStrip(f: ProposalFacts): Record<StripStep, StripState> {
  const current = CURRENT[proposalStatus(f)];
  const at = current ? STRIP_STEPS.indexOf(current) : STRIP_STEPS.length;
  const out = {} as Record<StripStep, StripState>;
  STRIP_STEPS.forEach((s, i) => {
    out[s] = i === at ? "current" : i > at ? "todo" : s === "claude" && !f.shared ? "skipped" : "done";
  });
  return out;
}

export interface FactsInput {
  /** The share for this engagement and alternative, as the server listed it; null when there is none. */
  share: {
    revision: number;
    hasDraft: boolean;
    decision: { revision: number; at: string; kind?: "question" | "proposal" } | null;
    draftProvenance?: "verified" | "historical" | null;
    engagement: { inputRevision: string };
  } | null;
  /** The workspace's fingerprint now. */
  inputRevision: string;
  /** An update to the share waits in this browser's outbox, not being sent (it failed, or a reload left it). */
  waitingCopy: boolean;
  recommendations: { id: string; status: string; approvedByAdvisor: boolean; includeInPdf: boolean; updatedAt: string; origin?: { kind: string; source?: string } }[];
  /** The open alternative's members. */
  memberIds: string[];
  /**
   * The record IDs in Claude's response, read with the draft and held in memory only. Null until read (or when reading
   * failed): the response then stays Claude's draft to review. The connector replays Claude's calls at the share's
   * creation time, so a record's own timestamps can't say whether the response was added.
   */
  returnedIds?: string[] | null;
  /** Readiness asks for approved advice to be re-reviewed (its facts changed). */
  approvedNeedsReview: boolean;
  latest: ProposalFacts["latest"];
}

/** The proposal's facts from what the workspace and the share already hold. Nothing new is stored. */
export function proposalFactsOf(i: FactsInput): ProposalFacts {
  const members = new Set(i.memberIds);
  const recs = i.recommendations.filter((r) => members.has(r.id));
  const s = i.share;
  const forCurrent = !!s?.hasDraft && s.decision?.revision === s.revision;
  // A response is in the workspace once one of its records is in the open alternative.
  const added = !!i.returnedIds?.some((id) => members.has(id));
  const proposalBack = !!s?.hasDraft && (s.draftProvenance === "historical" || (forCurrent && s.decision?.kind !== "question"));
  return {
    shared: !!s,
    shareFailed: !!s && i.waitingCopy,
    unsharedChanges: !!s && s.engagement.inputRevision !== i.inputRevision,
    questionOpen: forCurrent && s!.decision?.kind === "question",
    draftReturned: proposalBack && !added,
    pending: recs.filter((r) => !r.approvedByAdvisor && r.status !== "excluded").length,
    approved: recs.filter((r) => r.approvedByAdvisor && r.includeInPdf).length,
    approvedStale: i.approvedNeedsReview || (!!i.latest && !i.latest.current),
    latest: i.latest,
  };
}
