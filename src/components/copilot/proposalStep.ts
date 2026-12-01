import type { HostedInfo } from "@/server/hosted/hosted";
import type { DiscoveryQuestionId } from "@/domain/types";
import { QUESTIONS } from "@/engines/clientDiscovery";

// #123: what the hosted Stratovell AI page offers as its one primary action, from the server's status alone. The
// server's authorization and spending checks stay authoritative; this only decides what the advisor sees next.

export type ProposalStepKey = "checking" | "unavailable" | "claude" | "connect" | "key" | "limit" | "busy" | "prepare" | "review" | "answer" | "approve";

export interface ProposalStep {
  key: ProposalStepKey;
  /** The primary action's label; null when there is no action to take here. */
  label: string | null;
  /** One line shown before the click: what the action involves. */
  note: string;
}

export const CLAUDE_NOTE = "Work on the proposal in your Claude conversation, with your Claude plan: no GitHub account and no API key. You choose the engagement and approve what is shared first.";
export const CONNECT_NOTE = "You'll sign in with GitHub, then add your own Anthropic API key from the Claude Console. Analyses are billed to your Anthropic account, within a spending limit you set.";

/** A key that can run analyses (the test provider needs none). */
export function usableKey(h: HostedInfo): boolean {
  return h.provider === "fake" || h.connection?.status === "saved" || h.connection?.status === "verified";
}

/** What comes after a result on this page (Codex review of #124, finding 3): its next step stays visible. */
export interface AfterResult {
  /** A current, addable draft is waiting to be reviewed and added. */
  review?: boolean;
  /** A current clarifying question: answer it where the brief is recorded. */
  question?: { text: string; viaConnector?: boolean };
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
export function proposalStep(h: HostedInfo | null | undefined, opts: AfterResult & { connector?: boolean } = {}): ProposalStep {
  const after = afterResultStep(opts);
  if (after) return after;
  if (opts.connector && !h?.user) return { key: "claude", label: "Continue in Claude", note: CLAUDE_NOTE };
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
