import type { HostedInfo } from "@/server/hosted/hosted";

// #123: what the hosted Stratovell AI page offers as its one primary action, from the server's status alone. The
// server's authorization and spending checks stay authoritative; this only decides what the advisor sees next.

export type ProposalStepKey = "checking" | "unavailable" | "claude" | "connect" | "key" | "limit" | "busy" | "prepare" | "review";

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

/**
 * The next step for the hosted advisor. `review`: a proposal draft is back (from this page's last run, or from Claude
 * through Use in Claude), which takes precedence. `connector`: Use in Claude is available, so a visitor who hasn't
 * started the API-key path is offered Continue in Claude first (#123); one who has keeps that path.
 */
export function proposalStep(h: HostedInfo | null | undefined, opts: { review?: boolean; connector?: boolean } = {}): ProposalStep {
  if (opts.review) return { key: "review", label: "Review proposal", note: "The proposal draft is back. Review it, add what you choose, and approve it before any proposal is issued." };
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
