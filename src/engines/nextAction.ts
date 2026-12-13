import { stageHref, type Stage } from "@/lib/legacyRoutes";
import type { ProposalFacts } from "./proposalStatus";
import { READINESS_STAGES, type ReadinessView } from "./readinessTasks";

// Task 3: the one next action on every engagement screen. It reads the readiness view every surface shares (Task 2)
// and the approved versions; it adds no rule and changes no gate.

export interface NextAction {
  label: string;
  href: string;
  stage: Stage | null;
}

export interface NextActionInput {
  holdings: number;
  view: ReadinessView;
  /** The latest approved version: whether the workspace still matches it, and whether its final PDF was issued. */
  latest: { id: string; version: number; current: boolean; finalIssued: boolean } | null;
  /** Task 7: the proposal's own facts. Without them, the readiness items alone decide. */
  proposal?: ProposalFacts;
}

const PROPOSAL = "/engagement/proposal";

/**
 * Task 7: what the share asks of the advisor, before the Proposal stage's generic readiness items. Claude's open
 * question outranks everything else on the Proposal screen; Continue in Claude only while nothing waits for approval.
 */
function proposalStep(p: ProposalFacts): NextAction | null {
  const at = (label: string, anchor: string): NextAction => ({ label, href: `${PROPOSAL}#${anchor}`, stage: "proposal" });
  if (p.shared && p.shareFailed) return at("Retry sharing the update", p.questionOpen ? "question-answers" : "share-control");
  if (p.questionOpen) return at("Answer Claude's question", "question-answers");
  // Review of #150: a draft prepared before the advisor's latest changes asks for the update first.
  if (p.draftReturned) return p.unsharedChanges ? at("Share the update with Claude", "share-control") : at("Review Claude's draft", "allocation-review");
  if (p.shared && p.pending === 0 && p.approved === 0) return at(p.unsharedChanges ? "Share the update with Claude" : "Continue in Claude", "share-control");
  return null;
}

export function nextAction({ holdings, view, latest, proposal }: NextActionInput): NextAction {
  if (holdings === 0) return { label: "Upload the client's statements", href: "/onboarding", stage: "portfolio" };
  const before = READINESS_STAGES.filter((st) => st === "client" || st === "portfolio").map((st) => view.byStage[st][0]).find(Boolean);
  if (before) return { label: before.todo, href: stageHref(before.href), stage: before.stage };
  const fromShare = proposal ? proposalStep(proposal) : null;
  if (fromShare) return fromShare;
  const first = READINESS_STAGES.map((st) => view.byStage[st][0]).find(Boolean);
  if (first) return { label: first.todo, href: stageHref(first.href), stage: first.stage };
  // Review of #150: recommendations waiting for approval come before any version step, also when an issued version
  // still matches (the status then reads Awaiting advisor approval, not Delivered).
  if (proposal && proposal.pending > 0) {
    const n = proposal.pending;
    return { label: `Approve ${n} recommendation${n === 1 ? "" : "s"}`, href: `${PROPOSAL}#review`, stage: "proposal" };
  }
  if (!latest || !latest.current) return { label: `Approve version ${(latest?.version ?? 0) + 1}`, href: "/engagement/deliver/review#approve-version", stage: "deliver" };
  if (!latest.finalIssued) return { label: `Download the client proposal for version ${latest.version}`, href: "/engagement/deliver/review#latest-version", stage: "deliver" };
  return { label: `Present version ${latest.version}`, href: `/meeting/${latest.id}`, stage: "deliver" };
}
