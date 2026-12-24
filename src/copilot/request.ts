import { forReadiness } from "@/engines/importCompleteness";
import { scopeAccountIds, scopeCandidates } from "@/engines/allocationDesk";
import { agentContextOf, withoutCandidatePrices, type AgentContext } from "./context";
import type { CopilotSnapshot } from "./snapshot";
import { approvedListEntries } from "@/engines/allocationProposal";
import type { AtlasState } from "@/store/useStore";
import type { Account, Recommendation, WorkingDraft } from "@/domain/types";
import type { ClaudeWork } from "@/engines/proposalStatus";

// D5 usability slice: what the Copilot page and the allocation desk's panel
// both send, built in one place so the two entry points ask about the same
// workspace slice and context. Building it sends nothing; a run starts only
// when the advisor asks.

type Workspace = Pick<
  AtlasState,
  "client" | "advisor" | "accounts" | "holdings" | "fxRates" | "recommendations" | "disclosures" | "sourceDocuments" | "fxConfirmation" | "workingDraft" | "alternatives"
> &
  Partial<Pick<AtlasState, "classifications" | "approvedList">>;

export function copilotSnapshot(s: Workspace): CopilotSnapshot & { workingDraft: WorkingDraft } {
  return {
    client: s.client,
    advisor: s.advisor,
    accounts: s.accounts,
    holdings: s.holdings,
    fxRates: s.fxRates,
    // Codex's review of 46f3750: a reviewed candidate's price and its source stay in the browser.
    recommendations: withoutCandidatePrices(s.recommendations),
    disclosures: s.disclosures,
    sourceDocuments: s.sourceDocuments.map(forReadiness),
    fxConfirmation: s.fxConfirmation,
    // D2: lets readiness tell approvals that mix alternatives, as the PDF route does. D4: the active alternative is the answer's context.
    workingDraft: s.workingDraft,
    alternatives: s.alternatives,
    // PR 5a: classifications travel with the snapshot; a share masks them (connectorInputs).
    classifications: s.classifications,
    // PR 6c-3: the approved list, by ref and without the price (the price stays in the browser).
    approvedEntries: approvedListEntries(s.approvedList),
  };
}

/** The request body for POST /api/copilot: the question, the context it is bound to, and the workspace slice. */
export function copilotRequest(s: Workspace, question: string): { question: string; context: AgentContext; snapshot: CopilotSnapshot & { workingDraft: WorkingDraft } } {
  const snapshot = copilotSnapshot(s);
  return { question, context: agentContextOf(snapshot), snapshot };
}

/**
 * The active alternative's account scope in words, resolved as the desk
 * resolves it (`scopeAccountIds`): no saved scope means every candidate
 * (non-liability) account, the default. The names are listed either way.
 */
export function scopeLabel(accounts: Account[], draft: WorkingDraft): { count: number; total: number; names: string[]; chosen: boolean; text: string; short: string } {
  const total = scopeCandidates(accounts).length;
  const names = scopeAccountIds(accounts, draft).map((id) => accounts.find((a) => a.id === id)!.name);
  const n = names.length;
  const plural = (k: number) => `${k} account${k === 1 ? "" : "s"}`;
  const head = draft.scopeAccountIds == null ? `All ${plural(n)} (default)` : `${n} of ${plural(total)}`;
  const text = n === 0 ? "No accounts selected" : `${head}: ${names.join(", ")}`;
  // At a glance: the first few names, the rest counted (the full list is in `text`).
  const short = n <= SHORT_NAMES ? text : `${head}: ${names.slice(0, SHORT_NAMES).join(", ")} and ${n - SHORT_NAMES} more`;
  return { count: n, total, names, chosen: draft.scopeAccountIds != null, text, short };
}

const SHORT_NAMES = 5;

export const PREVIEW_ONLY = "Preview only — nothing added.";
export const ADDED = "Added to working draft — awaiting approval.";

/**
 * UI polish PR 4 (8e): the draft card's phase line before anything is added, in PR 1's words for Claude's work when
 * they describe this draft (returned, or revised); otherwise the card's own line.
 */
export function previewLine(work: ClaudeWork | null | undefined): string {
  return work === "Draft returned" || work === "Revised" ? `${work} — nothing added yet.` : PREVIEW_ONLY;
}

export type PreviewPhase = "preview" | "stale" | "added";

/**
 * Where a Copilot answer's drafts stand. "added" once any of them was added:
 * it is in the workspace, or this session added it (and it may since have
 * been deleted). "stale" when the workspace or the active alternative changed
 * after the answer, so nothing more can be added; otherwise a preview that
 * has added nothing. Where an added draft is now is `draftNow`'s job.
 */
export function previewPhase(drafts: Pick<Recommendation, "id">[], existingIds: Set<string>, stale: boolean, addedHere: Set<string> = new Set()): { phase: PreviewPhase; added: string[]; pending: string[] } {
  const was = (id: string) => existingIds.has(id) || addedHere.has(id);
  const added = drafts.filter((d) => was(d.id)).map((d) => d.id);
  const pending = drafts.filter((d) => !was(d.id)).map((d) => d.id);
  return { phase: added.length > 0 ? "added" : stale ? "stale" : "preview", added, pending };
}

/**
 * Task 9 screen review: whether the share notice says the returned draft is out of date and can't be added. It follows
 * the draft card's own phase, so a draft already in the workspace (added earlier or in this visit) is never called stale.
 */
export function staleShareNotice(drafts: Pick<Recommendation, "id">[], existingIds: Set<string>, stale: boolean, addedHere: Set<string> = new Set()): boolean {
  return previewPhase(drafts, existingIds, stale, addedHere).phase === "stale";
}

/** Where to review actions just added: Recommendations, on the current draft, with them highlighted. */
export const reviewHref = (ids: string[]) => `/engagement/proposal?step=review&view=draft&focus=${ids.map(encodeURIComponent).join(",")}`;

/** On the allocation desk, with them highlighted and the first one focused (from outside the desk). */
export const deskHref = (ids: string[]) => `/engagement/proposal/allocation?focus=${ids.map(encodeURIComponent).join(",")}`;

export const ADDED_EARLIER = "Added from this answer earlier — it has changed since.";

/**
 * Where an added draft is now, from the workspace as it stands: its record,
 * status and approval, and which alternative holds it. Adding happened once;
 * this is read fresh every time, so the message never claims more than is
 * true now. Nothing here adds, removes or approves anything.
 */
export type DraftNow =
  | { kind: "in_draft"; approved: boolean }
  | { kind: "other_alternative"; alternative: string; approved: boolean }
  | { kind: "no_draft"; approved: boolean }
  | { kind: "rejected" }
  | { kind: "deleted" };

export function draftNow(id: string, s: Pick<Workspace, "recommendations" | "workingDraft" | "alternatives">): DraftNow {
  const rec = s.recommendations.find((r) => r.id === id);
  if (!rec) return { kind: "deleted" };
  // A rejection clears approval; a still-approved legacy record keeps counting where it sits.
  if (rec.status === "excluded" && !rec.approvedByAdvisor) return { kind: "rejected" };
  const approved = rec.approvedByAdvisor;
  if (s.workingDraft.memberIds.includes(id)) return { kind: "in_draft", approved };
  const owner = s.alternatives.find((a) => a.memberIds.includes(id));
  return owner ? { kind: "other_alternative", alternative: owner.name, approved } : { kind: "no_draft", approved };
}

export function draftNowLabel(now: DraftNow): string {
  const approval = (approved: boolean) => (approved ? "approved" : "awaiting approval");
  switch (now.kind) {
    case "in_draft":
      return `In the working draft, ${approval(now.approved)}`;
    case "other_alternative":
      return `Now in "${now.alternative}", not the active alternative (${approval(now.approved)})`;
    case "no_draft":
      return `Now in no draft (${approval(now.approved)})`;
    case "rejected":
      return "Rejected";
    case "deleted":
      return "Deleted since";
  }
}

/**
 * Whether a recommendation was drafted by Stratovell AI: its compliance note
 * names it (drafts saved before the rename name "Proposal Copilot"; saved
 * notes are never rewritten).
 */
export const isAiDraftNote = (note: string | undefined) => !!note && (note.includes("Drafted by Stratovell AI") || note.includes("Proposal Copilot"));
