import { stageHref, type Stage } from "@/lib/legacyRoutes";
import type { ProposalFacts } from "./proposalStatus";
import { READINESS_STAGES, type ReadinessView } from "./readinessTasks";

// Task 3: the one next action on every engagement screen. It reads the readiness view every surface shares (Task 2)
// and the approved versions; it adds no rule and changes no gate.

export interface NextAction {
  label: string;
  href: string;
  stage: Stage | null;
  /** Discovery guidance: the button's own words for this step ("Finish required questions"), never a generic "Show me". */
  button: string;
}

export interface NextActionInput {
  holdings: number;
  /** Final usability task 7: the accounts count. Absent (an older caller): counted as none, today's behaviour. */
  accounts?: number;
  view: ReadinessView;
  /** The latest approved version: whether the workspace still matches it, and whether its final PDF was issued. */
  latest: { id: string; version: number; current: boolean; finalIssued: boolean } | null;
  /** Task 7: the proposal's own facts. Without them, the readiness items alone decide. */
  proposal?: ProposalFacts;
}

const PROPOSAL = "/engagement/proposal";

/** Final usability task 7: the statement step, where a statement is uploaded or holdings are entered by hand. */
export const STATEMENT_STEP = "/onboarding";
/** The one full readiness list: Deliver › Approve & present. */
export const READINESS_LIST = "/engagement/deliver/review#readiness";

/**
 * Final usability task 7: any portfolio evidence at all, an account or a holding, however it was entered. Never "a
 * statement was imported": an advisor who enters accounts or holdings by hand gets the normal guidance.
 */
export function hasPortfolioEvidence(p: { accounts: number; holdings: number }): boolean {
  return p.accounts > 0 || p.holdings > 0;
}

/**
 * Task 7: what the share asks of the advisor, before the Proposal stage's generic readiness items. Claude's open
 * question outranks everything else on the Proposal screen; Continue in Claude only while nothing waits for approval.
 */
function proposalStep(p: ProposalFacts): NextAction | null {
  const at = (label: string, anchor: string, button: string): NextAction => ({ label, href: `${PROPOSAL}#${anchor}`, stage: "proposal", button });
  if (p.shared && p.shareFailed) return at("Retry sharing the update", p.questionOpen ? "question-answers" : "share-control", "Retry sharing");
  if (p.questionOpen) return at("Answer Claude's question", "question-answers", "Answer the question");
  // Review of #150: a draft prepared before the advisor's latest changes asks for the update first.
  if (p.draftReturned) return p.unsharedChanges ? at("Share the update with Claude", "share-control", "Share the update") : at("Review Claude's draft", "allocation-review", "Review the draft");
  if (p.shared && p.pending === 0 && p.approved === 0)
    return p.unsharedChanges ? at("Share the update with Claude", "share-control", "Share the update") : at("Continue in Claude", "share-control", "Continue in Claude");
  return null;
}

export function nextAction({ holdings, accounts = 0, view, latest, proposal }: NextActionInput): NextAction {
  // Task 7 (final usability): statement-first only before any evidence; accounts entered by hand go by the items.
  if (!hasPortfolioEvidence({ accounts, holdings })) return { label: "Upload the client's statements", href: STATEMENT_STEP, stage: "portfolio", button: "Upload statements" };
  const before = READINESS_STAGES.filter((st) => st === "client" || st === "portfolio").map((st) => view.byStage[st][0]).find(Boolean);
  if (before) return { label: before.todo, href: stageHref(before.href), stage: before.stage, button: before.action ?? "Open it" };
  const fromShare = proposal ? proposalStep(proposal) : null;
  if (fromShare) return fromShare;
  const first = READINESS_STAGES.map((st) => view.byStage[st][0]).find(Boolean);
  if (first) return { label: first.todo, href: stageHref(first.href), stage: first.stage, button: first.action ?? "Open it" };
  // Review of #150: recommendations waiting for approval come before any version step, also when an issued version
  // still matches (the status then reads Awaiting advisor approval, not Delivered).
  if (proposal && proposal.pending > 0) {
    const n = proposal.pending;
    return { label: `Approve ${n} recommendation${n === 1 ? "" : "s"}`, href: `${PROPOSAL}#review`, stage: "proposal", button: "Review recommendations" };
  }
  if (!latest || !latest.current) return { label: `Approve version ${(latest?.version ?? 0) + 1}`, href: "/engagement/deliver/review#approve-version", stage: "deliver", button: "Approve the version" };
  if (!latest.finalIssued) return { label: `Download the client proposal for version ${latest.version}`, href: "/engagement/deliver/review#latest-version", stage: "deliver", button: "Download the proposal" };
  return { label: `Present version ${latest.version}`, href: `/meeting/${latest.id}`, stage: "deliver", button: "Present" };
}
