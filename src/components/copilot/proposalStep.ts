import { documentTypeOf } from "@/engines/pdfDocuments";
import type { HostedInfo } from "@/server/hosted/hosted";
import type { DiscoveryQuestionId } from "@/domain/types";
import { QUESTIONS } from "@/engines/clientDiscovery";
import { reviewHref } from "@/copilot/request";
import type { ProposalFacts } from "@/engines/proposalStatus";

// #123: what the hosted Stratovell AI page offers as its one primary action, from the server's status alone. The
// server's authorization and spending checks stay authoritative; this only decides what the advisor sees next.

export type ProposalStepKey =
  | "checking"
  | "unavailable"
  | "claude"
  | "share"
  | "issue"
  | "stop_sharing"
  | "connect"
  | "key"
  | "limit"
  | "busy"
  | "prepare"
  | "review"
  | "answer"
  | "approve";

export interface ProposalStep {
  key: ProposalStepKey;
  /** The primary action's label; null when there is no action to take here. */
  label: string | null;
  /** One line shown before the click: what the action involves. */
  note: string;
  /** Where the action leads, for steps that are links. */
  href?: string;
}

export const CLAUDE_NOTE = "Add Stratovell to Claude as a connector, then work on the proposal in your Claude conversation, with your Claude plan: no GitHub account and no API key. You approve what is shared first.";
export const CONNECT_NOTE = "You'll sign in with GitHub, then add your own Anthropic API key from the Claude Console. Analyses are billed to your Anthropic account, within a spending limit you set.";

/** A key that can run analyses (the test provider needs none). */
export function usableKey(h: HostedInfo): boolean {
  return h.provider === "fake" || h.connection?.status === "saved" || h.connection?.status === "verified";
}

/**
 * #123: this browser's live Use in Claude share for the engagement and proposal open here (the newest, if several).
 * `changed`: the engagement differs from what was shared (its input revision changed since).
 */
export interface ClaudeShareFacts {
  id: string;
  hasDraft: boolean;
  changed: boolean;
  expiresAt: string;
}

/**
 * #123: where the engagement's AI-prepared actions stand, from the workspace itself (so it holds after a reload):
 * actions waiting for approval, approved actions not yet in an issued final PDF, or a final PDF issued after them.
 */
export interface AiWorkFacts {
  pendingApproval: number;
  /** The active alternative's AI-prepared actions waiting for approval (the approval link focuses them). */
  pendingIds?: string[];
  toIssue: boolean;
  issued: boolean;
}

/**
 * Review of #150: the page's work facts from the one proposal status's facts (every pending recommendation in the open
 * alternative, and the latest version as the next action reads it), so this step can't offer to issue or to stop
 * sharing while the working proposal holds work the status names.
 */
export function workFactsOf(p: ProposalFacts, pendingIds: string[]): AiWorkFacts {
  const issued = p.approved > 0 && !p.approvedStale && !!p.latest?.current && p.latest.finalIssued;
  return { pendingApproval: p.pending, pendingIds, toIssue: p.approved > 0 && !issued, issued };
}

/** What comes after a result on this page (Codex review of #124, finding 3): its next step stays visible. */
export interface AfterResult {
  /** A current, addable draft is waiting to be reviewed and added. */
  review?: boolean;
  /**
   * A clarifying question: answer it where the brief is recorded, or (advisor UX phase 1) on its own card when it asks
   * about facts Stratovell records (`answerHere`). `answered`: it was answered there after coming through Use in
   * Claude, so the next step is sharing the answer through that share. `unclear` (Codex's review of 54743d3): it names
   * an account or holding that couldn't be resolved, so nothing is offered to edit until Claude says which it means.
   * `card` (Task 6): the question card is on the page with the share's controls, so it carries the one next action.
   */
  question?: { text: string; viaConnector?: boolean; answerHere?: boolean; answered?: boolean; unclear?: boolean; card?: boolean };
  /** Actions added from this page that still need the advisor's approval. */
  added?: { pending: number };
}

/** Where a clarifying question is answered: the Client objectives question it names, else the first one it relies on. */
export function questionHref(text: string, refs: DiscoveryQuestionId[] = []): string {
  const named = QUESTIONS.find((q) => text.toLowerCase().includes(q.label.toLowerCase()))?.id ?? refs[0];
  return `/client-objectives${named ? `#dq-${named}` : ""}`;
}

/** The step a result on this page leads to, if any: review a current draft, answer its question, or approve what was added. */
export function afterResultStep(r: AfterResult): ProposalStep | null {
  if (r.review) return { key: "review", label: "Review proposal", note: "The proposal draft is back. Review it, add what you choose, and approve it before any proposal is issued." };
  // Task 6: the card answers, shares and shows the answer's status, so nothing above it repeats its action.
  if (r.question?.card) return { key: "answer", label: null, note: "Claude needs one more answer before it proposes. Answer it below and share it from there." };
  // Task 5: the answer is shared from the one share control, which shows it as a change not yet shared.
  if (r.question?.answered && r.question.viaConnector) return { key: "share", label: null, note: "" };
  if (r.question?.answerHere && r.question.unclear)
    return { key: "answer", label: "See what needs clarifying", note: `${r.question.viaConnector ? "Claude" : "The analysis"} asked: \u201c${r.question.text}\u201d It names an account or holding Stratovell can't match exactly, so nothing is offered to edit; ${r.question.viaConnector ? "return to the same Claude conversation and ask which one it means" : "prepare the proposal again"}.` };
  if (r.question?.answerHere)
    return { key: "answer", label: "Answer the question", note: `${r.question.viaConnector ? "Claude" : "The analysis"} needs an answer before it proposes a mix: \u201c${r.question.text}\u201d Answer it beside the accounts and holdings it names below, or choose Unknown.` };
  if (r.question)
    return { key: "answer", label: "Answer the question", note: `The analysis needs one answer before it proposes a mix: \u201c${r.question.text}\u201d Record it in Client objectives, then ${r.question.viaConnector ? "share the engagement with Claude again to continue" : "prepare the proposal again"}.` };
  if (r.added && r.added.pending > 0) {
    const n = r.added.pending;
    return { key: "approve", label: "Review and approve", note: `${n} action${n === 1 ? " is" : "s are"} in the working draft, unapproved. Review and approve ${n === 1 ? "it" : "them"} on Recommendations before any proposal is issued.` };
  }
  return null;
}

/**
 * The next step for the hosted advisor. A result takes precedence, from this page's last run or returned through Use
 * in Claude (which needs no sign-in here): a current draft to review, its clarifying question, or the actions added
 * from it that still need approval (afterResultStep). `connector`: Use in Claude is available, so a visitor who hasn't
 * started the API-key path is offered Continue in Claude first (#123); one who has keeps that path.
 */
export function proposalStep(h: HostedInfo | null | undefined, opts: AfterResult & { connector?: boolean; share?: ClaudeShareFacts | null; work?: AiWorkFacts } = {}): ProposalStep {
  const after = afterResultStep(opts);
  if (after) return after;
  const w = opts.work;
  const share = opts.connector ? opts.share : null;
  if (w && w.pendingApproval > 0) {
    const n = w.pendingApproval;
    return { key: "approve", label: "Review and approve", note: `${n} recommendation${n === 1 ? " is" : "s are"} in the working draft, unapproved. Review and approve ${n === 1 ? "it" : "them"} on Recommendations before any proposal is issued.`, href: w.pendingIds?.length ? reviewHref(w.pendingIds) : "/recommendations" };
  }
  if (w?.toIssue) return { key: "issue", label: "Approve the version and issue the PDF", note: "The actions you approved are ready. On Review, check the proposal, approve this version and issue the final PDF.", href: "/review" };
  if (share && w?.issued)
    return { key: "stop_sharing", label: "Stop sharing with Claude", note: "The final PDF is issued. Stop sharing so Claude can no longer read this engagement; you can share it again any time." };
  // Use in Claude (#123), for a visitor who hasn't chosen the API-key path: connect, ask, share an update, review.
  if (opts.connector && !h?.user) {
    // Task 5: once shared, the one share control carries the next action (continue in Claude, share the update, retry,
    // review the proposal), from the server's records.
    if (share) return { key: "share", label: null, note: "" };
    return { key: "claude", label: "Connect Claude", note: CLAUDE_NOTE };
  }
  if (!h) return { key: "checking", label: null, note: "Checking the Claude connection…" };
  if (!h.available) return { key: "unavailable", label: null, note: h.message ?? "Claude isn't connected on this site yet." };
  if (!h.user) return { key: "connect", label: "Connect with an API key", note: CONNECT_NOTE };
  if (!usableKey(h)) {
    const why = h.connection?.status === "rejected" ? "Your saved key was rejected by Anthropic. " : h.connection?.status === "unreadable" ? "Your saved key can't be read any more. " : "";
    return { key: "key", label: "Add your API key", note: `${why}Paste a key from the Claude Console. It is saved encrypted on this site and never shown again; saving it doesn't contact Anthropic.` };
  }
  const s = h.session;
  if (!s || s.status !== "active") {
    const why = s?.status === "stopped" ? "Your last session was stopped. " : s?.status === "expired" ? "Your last session ended. " : s?.status === "exhausted" ? "Your last session used its allowance. " : "";
    return { key: "limit", label: "Set a spending limit", note: `${why}Choose how many analyses and how much estimated spend this session may use before anything runs.` };
  }
  if (s.runInProgress) return { key: "busy", label: "Preparing…", note: "An analysis is running in your session." };
  return {
    key: "prepare",
    label: h.provider === "fake" ? "Prepare proposal (test provider)" : "Prepare proposal",
    note: h.provider === "fake" ? "This server answers with the deterministic test provider, not Claude." : "Claude proposes a mix, explains a hold, or asks the question that decides it.",
  };
}

/** An action as aiWorkFacts reads it. */
export interface AiWorkAction {
  id: string;
  origin?: { kind: string; source?: string };
  status: string;
  approvedByAdvisor: boolean;
  updatedAt: string;
}

/**
 * The AI-prepared actions' state for the alternative open here: Claude's, returned through Use in Claude, or (on a
 * local check only) returned by the connector's test client standing in for Claude.
 *
 * Codex's review of 8136cd5: only the active alternative's members count (finding 2), and "issued" is read from what a
 * final PDF actually holds (finding 3): its approved version must be of this alternative, with every approved
 * AI-prepared action frozen as it stands now. A reprint of an older version, or another alternative's PDF, doesn't count.
 */
export function aiWorkFacts(w: {
  recommendations: AiWorkAction[];
  pdfHistory: { variant: string; status: string; snapshotId?: string; documentType?: "client_proposal" | "advisor_record"; filename?: string }[];
  snapshots: { id: string; alternative: { id: string }; inputs: { recommendations: { id: string; updatedAt: string }[] } }[];
  draft: { id: string; memberIds: string[] };
}): AiWorkFacts {
  const prepared = (o?: { kind: string; source?: string }) => o?.kind === "claude" || o?.kind === "connector" || o?.source === "test_client";
  const members = new Set(w.draft.memberIds);
  const ai = w.recommendations.filter((r) => members.has(r.id) && prepared(r.origin) && r.status !== "excluded");
  const approved = ai.filter((r) => r.approvedByAdvisor);
  const pendingIds = ai.filter((r) => !r.approvedByAdvisor).map((r) => r.id);
  const holdsAll = (snapshotId?: string) => {
    const s = snapshotId ? w.snapshots.find((x) => x.id === snapshotId) : undefined;
    if (!s || s.alternative.id !== w.draft.id) return false;
    const frozen = new Map(s.inputs.recommendations.map((r) => [r.id, r.updatedAt]));
    return approved.every((r) => frozen.get(r.id) === r.updatedAt);
  };
  // Task 7b: only the client proposal issues the work; the advisor record and a document of unknown type don't.
  const issued = approved.length > 0 && w.pdfHistory.some((j) => j.variant === "final" && j.status === "succeeded" && documentTypeOf(j) === "client_proposal" && holdsAll(j.snapshotId));
  return { pendingApproval: pendingIds.length, pendingIds, toIssue: approved.length > 0 && !issued, issued };
}

/**
 * Advisor UX phase 1 (finding 5 of the 4 December 2026 review): the page's status badge when Use in Claude is available
 * and the API-key path isn't in use. It describes the connector, not the API-key path ("Claude is not connected" was
 * that path's label, shown even while a conversation was connected). Stratovell only knows a conversation is connected
 * through a live share of the engagement open here, so without one it says what is true: nothing is shared yet.
 */
export function connectorBadge(share: { hasDraft: boolean } | null | undefined, loaded: boolean): { label: string; tone: "positive" | "gold"; title: string } {
  if (!loaded) return { label: "Use in Claude · checking", tone: "gold", title: "Checking this browser's shares with Claude." };
  if (share?.hasDraft) return { label: "Claude connected · draft to review", tone: "positive", title: "This engagement is shared with a Claude conversation, and Claude's draft is back for your review." };
  if (share) return { label: "Claude connected · engagement shared", tone: "positive", title: "This engagement is shared with a Claude conversation through Use in Claude. Stop sharing any time, under Claude connection." };
  return { label: "Use in Claude · not shared yet", tone: "gold", title: "Claude can read this engagement only after you approve a share. Nothing is shared yet." };
}
