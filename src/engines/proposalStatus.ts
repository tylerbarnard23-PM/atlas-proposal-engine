// Task 7: the one proposal status. It is derived, never stored, from facts the workspace and the share already hold:
// the share's confirmed state on the server, this browser's waiting update, the recommendations' approval and the
// approved versions. Every surface (the Proposal header, the stage rail, Home and the next step) reads it from here.

export const PROPOSAL_STATUSES = [
  "Not started",
  "Awaiting Claude",
  "Additional information required",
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

/** One status. A matching version first, then changed facts, then Claude's open question, then the work in hand. */
export function proposalStatus(f: ProposalFacts): ProposalStatus {
  if (f.latest?.current && !f.approvedStale) return f.latest.finalIssued ? "Delivered" : "Ready to deliver";
  if (f.approvedStale) return "Changed since approval";
  if (f.questionOpen) return "Additional information required";
  if (f.draftReturned) return "Draft ready for review";
  if (f.pending > 0) return "Awaiting advisor approval";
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
