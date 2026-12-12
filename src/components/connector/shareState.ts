import { alternativeOf, localRef, type ShareEngagement } from "@/copilot/connectorMask";

// #123 (Codex review of #125, finding 4): where a Use in Claude review link (/copilot?share=<id>) stands, from what the
// server returned for this browser and what this tab holds. Only "ok" loads the proposal into the page.

export type ShareState =
  | { state: "loading" | "gone" | "stopped" | "waiting" | "ok" | "unmatched" | "other_engagement" | "in_sample" | "outside_sample" }
  | { state: "other_alternative"; alternativeId: string; exists: boolean };

export interface OpenedShareLike {
  result: unknown | null;
  engagement: ShareEngagement;
}

export function shareStateFor(
  r: OpenedShareLike | null,
  here: { clientId: string; alternativeId: string; sampleMode: boolean; alternativeIds: string[] }
): ShareState {
  if (!r) return { state: "gone" };
  if (!r.result) return { state: "waiting" };
  const e = r.engagement;
  if (!!e.fromSample !== here.sampleMode) return { state: e.fromSample ? "in_sample" : "outside_sample" };
  // A masked share is compared through its own share-scoped IDs (Codex re-review of #125, finding 2).
  const ref = localRef(e, here);
  if (e.clientId !== ref.clientId) return { state: "other_engagement" };
  if (e.alternativeId !== ref.alternativeId) {
    const other = alternativeOf(e, here.alternativeIds);
    return { state: "other_alternative", alternativeId: other ?? e.alternativeId, exists: !!other };
  }
  return { state: "ok" };
}

/**
 * #123: this browser's live share for the engagement and proposal open here (the newest, if several), with whether the
 * engagement changed since it was shared. Expired shares don't count; the server refuses them anyway.
 *
 * Codex's re-review of d2945da, finding 1: when a review link names a share (`opened`), that share is the current one,
 * or none: Stop sharing and Share the update act on the share being viewed, never on a newer one for the same proposal.
 */
export function currentShare(
  shares: { id: string; engagement: ShareEngagement; hasDraft: boolean; createdAt: string; expiresAt: string }[] | null,
  here: { clientId: string; alternativeId: string; sampleMode: boolean; inputRevision: string; opened?: string | null },
  now: Date = new Date()
): { id: string; hasDraft: boolean; changed: boolean; expiresAt: string } | null {
  const mine = (shares ?? [])
    .filter((s) => !here.opened || s.id === here.opened)
    .filter((s) => new Date(s.expiresAt) > now && !!s.engagement.fromSample === here.sampleMode)
    .filter((s) => {
      const ref = localRef(s.engagement, here);
      return s.engagement.clientId === ref.clientId && s.engagement.alternativeId === ref.alternativeId;
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
  return mine ? { id: mine.id, hasDraft: mine.hasDraft, changed: mine.engagement.inputRevision !== here.inputRevision, expiresAt: mine.expiresAt } : null;
}

/**
 * Codex's review of 8136cd5, finding 1: what the page does with its result when the share named in its review link is
 * read (on opening it, and again on focus). `from` is where the result on the page came from: a share's id, "run" for an
 * analysis the advisor started here afterwards, or null. Switching to another share in the tab has already cleared the
 * page, so a result from any other share is never kept.
 */
export function shareResultStep(from: string | null, shareId: string, available: boolean): "show" | "keep" | "clear" {
  if (from === "run") return "keep";
  if (!available) return from === null ? "keep" : "clear";
  return from === shareId ? "keep" : "show";
}

/**
 * Whether a share lookup's answer arrives too late to use (Codex's re-review of 663a60d): the page has moved on
 * (`live` is false), or the share was stopped or its draft discarded here while the lookup was in flight. Such an
 * answer, success or error, holds what the server said before, so it never puts the draft back on the page.
 */
export function shareResponseIgnored(shareId: string, at: { live: boolean; stopped: ReadonlySet<string>; discarded: ReadonlySet<string> }): boolean {
  return !at.live || at.stopped.has(shareId) || at.discarded.has(shareId);
}

/** Finding 6: where an opened draft came from, in one line: the update it was returned for, or that it predates tracking. */
export function draftProvenanceLine(s: { draftProvenance?: "verified" | "historical" | null; decision?: { revision: number; at?: string; verified?: boolean } | null; revision?: number | null }): string | null {
  if (s.draftProvenance === "historical") return "Returned before Stratovell tracked updates, so it isn't tied to one. Check it against the current answers.";
  if (s.draftProvenance === "verified" && s.decision) return `Returned for update ${s.decision.revision}.`;
  return null;
}
