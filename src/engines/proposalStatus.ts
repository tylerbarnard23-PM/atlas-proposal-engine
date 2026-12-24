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

/**
 * FINAL_UI_UX_POLISH_PLAN.md 8b: one vocabulary for Claude's work, the same words on the draft card, Recommendations
 * and the share status. Derived from the share's confirmed facts; never stored and never a gate.
 */
export const CLAUDE_WORK = ["Draft returned", "Out of date", "Update shared", "Revised"] as const;
export type ClaudeWork = (typeof CLAUDE_WORK)[number];

/** The one sentence beside the label. */
export function claudeWorkLine(w: ClaudeWork): string {
  switch (w) {
    case "Draft returned":
      return "Claude's draft for your latest update is back. Review it, then add what you accept.";
    case "Revised":
      return "Claude revised its earlier draft for your latest update. Review the revision, then add what you accept.";
    case "Out of date":
      return "Claude's draft was prepared before your latest changes. Share the update so Claude can revise it, or review it as it is.";
    case "Update shared":
      return "Your latest update is with Claude and nothing has come back for it yet. Continue in your Claude conversation.";
  }
}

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
  /** Final polish P2: approved, but not shown in the client proposal (never counted as approved for the PDF). */
  approvedHidden: number;
  /** Final polish P2: the server confirmed Claude retrieved the update it has now (never assumed from sharing). */
  retrieved: boolean;
  /** Approved advice whose facts changed since it was approved. */
  approvedStale: boolean;
  /**
   * Final polish P2 (acceptance run, 22 Dec): the open proposal holds a recommendation Claude, or Claude through the
   * connector, drafted. Display only: it keeps the strip's Claude step done after Stop sharing ends the share.
   */
  claudeDrafted?: boolean;
  /** The latest approved version: whether the workspace still matches it, and whether its final PDF was issued. */
  latest: { id: string; version: number; current: boolean; finalIssued: boolean; approvedAt?: string } | null;
  /**
   * O1, one rule for every surface (Codex review of f8db097): share the update before the next version. It holds for a
   * shared engagement that changed after its last approval, unless the change is Claude's own proposal for the shared
   * revision being taken up: that proposal came after the latest approval, so adding or approving it isn't a change to
   * share back. Absent reads as false. Guidance only: approving directly stays possible.
   */
  shareFirst?: boolean;
  /** 8b: Claude's work in one of four words, or null when there's nothing of Claude's to describe. Display only. */
  claudeWork?: ClaudeWork | null;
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
  if (f.pending > 0 || (f.approved === 0 && f.approvedHidden > 0)) return "Awaiting advisor approval";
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
    out[s] = i === at ? "current" : i > at ? "todo" : s === "claude" && !f.shared && !f.claudeDrafted ? "skipped" : "done";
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
    /** The latest retrieval the server recorded, for whichever revision it was. */
    retrieved?: { revision: number; at: string } | null;
    /** The server's events, in order: an earlier verified draft makes the latest one a revision. */
    timeline?: { kind: string; revision: number; verified?: boolean; detail?: string }[];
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
  /**
   * Codex review of #188: whether the workspace differs from the shared revision only by taking up Claude's returned
   * proposal (its records added, approved, rejected or reworded, each with its trade as returned; `takenUpOnly` in
   * src/copilot/context.ts). Null or absent until Claude's response is read: the proposal's time then decides alone.
   */
  takenUpOnly?: boolean | null;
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
  const unshared = !!s && s.engagement.inputRevision !== i.inputRevision;
  const approvedStale = i.approvedNeedsReview || (!!i.latest && !i.latest.current);
  // Claude's latest proposal for the shared revision, and the latest approval: a proposal after the approval is still
  // being taken up. Without a version to date the approval, a proposal for this revision counts as being taken up.
  // Codex review of #188: only while every change since the share is that taking-up; another change Claude hasn't seen
  // (an edited trade, another recommendation, a fact) is shared first again.
  const answeredAt = forCurrent && s!.decision?.kind !== "question" ? Date.parse(s!.decision!.at) : NaN;
  const approvedAt = i.latest?.approvedAt ? Date.parse(i.latest.approvedAt) : NaN;
  const takingUp = !Number.isNaN(answeredAt) && !(approvedAt >= answeredAt) && i.takenUpOnly !== false;
  return {
    shared: !!s,
    shareFailed: !!s && i.waitingCopy,
    unsharedChanges: unshared,
    questionOpen: forCurrent && s!.decision?.kind === "question",
    draftReturned: proposalBack && !added,
    pending: recs.filter((r) => !r.approvedByAdvisor && r.status !== "excluded").length,
    approved: recs.filter((r) => r.approvedByAdvisor && r.includeInPdf).length,
    approvedHidden: recs.filter((r) => r.approvedByAdvisor && !r.includeInPdf && r.status !== "excluded").length,
    retrieved: !!s && s.retrieved?.revision === s.revision,
    approvedStale,
    shareFirst: !!s && unshared && approvedStale && !takingUp,
    claudeDrafted: recs.some((r) => r.origin?.kind === "claude" || r.origin?.kind === "connector"),
    latest: i.latest,
    claudeWork: claudeWorkOf(s, { forCurrent, proposalBack, added, unshared }),
  };
}

function claudeWorkOf(s: FactsInput["share"], f: { forCurrent: boolean; proposalBack: boolean; added: boolean; unshared: boolean }): ClaudeWork | null {
  if (!s) return null;
  // Claude's open question has its own card; a draft already added is the advisor's work now.
  if (f.forCurrent && s.decision?.kind === "question") return null;
  if (f.proposalBack && !f.added) {
    if (f.unshared) return "Out of date";
    const earlier = (s.timeline ?? []).some((e) => e.kind === "decided" && e.verified === true && e.detail === "proposal" && e.revision < s.revision);
    return f.forCurrent && earlier ? "Revised" : "Draft returned";
  }
  if (f.unshared || f.forCurrent) return null;
  return "Update shared";
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * One sentence under the status: what it means and where the advisor goes from here. Final polish P2: Claude "has" an
 * update only once the server recorded its retrieval; approved-but-hidden recommendations are named; and once an
 * approved version matches, no approval instruction remains.
 */
export function proposalStatusLine(status: ProposalStatus, f: ProposalFacts): string {
  // Review of #150: an issued version that still matches stays issued while newer work is under way here.
  const issued = f.latest?.current && f.latest.finalIssued && status !== "Delivered" ? ` Version ${f.latest.version} stays as issued until you approve version ${f.latest.version + 1}.` : "";
  return line(status, f) + issued;
}

function line(status: ProposalStatus, f: ProposalFacts): string {
  switch (status) {
    case "Not started":
      return "Prepare it with Claude, or write the recommendations yourself.";
    case "Awaiting Claude":
      if (f.unsharedChanges) return "Your latest changes aren't shared with Claude yet. Share them, then continue in Claude.";
      return f.retrieved
        ? "Claude retrieved the latest update. Continue in your Claude conversation."
        : "The latest update is saved in Stratovell. Claude hasn't retrieved it yet: continue in your Claude conversation.";
    case "Additional information required":
      return "Claude asked a question. Answer it here, then share your answer.";
    case "Draft out of date":
      return "Claude's draft was prepared before your latest changes. Share the update so Claude can revise it, or review it as it is.";
    case "Draft ready for review":
      return "Claude's draft is back. Review it, then add what you accept.";
    case "Awaiting advisor approval": {
      const waiting = f.pending > 0 ? `${plural(f.pending, "recommendation")} ${f.pending === 1 ? "waits" : "wait"} for your approval.` : "";
      const hidden =
        f.approved === 0 && f.approvedHidden > 0
          ? `${plural(f.approvedHidden, "approved recommendation")} ${f.approvedHidden === 1 ? "isn't" : "aren't"} shown in the client proposal yet. Include ${f.approvedHidden === 1 ? "it" : "them"} to continue.`
          : "";
      return [waiting, hidden].filter(Boolean).join(" ");
    }
    case "Approved":
      return `${plural(f.approved, "recommendation")} approved. Use Approve version to save them as a version.`;
    case "Changed since approval":
      return "The facts changed after you approved. Review the proposal and approve it again.";
    case "Ready to deliver":
      return `Version ${f.latest?.version} matches the workspace. Continue to Deliver.`;
    case "Delivered":
      return `Version ${f.latest?.version}'s client PDF was issued.`;
  }
}
