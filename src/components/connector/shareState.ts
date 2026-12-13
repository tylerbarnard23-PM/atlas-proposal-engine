import { alternativeOf, localRef, type ShareEngagement } from "@/copilot/connectorMask";

// #123 (Codex review of #125, finding 4): where a Use in Claude review link (/copilot?share=<id>) stands, from what the
// server returned for this browser and what this tab holds. Only "ok" loads the proposal into the page.

export type ShareState =
  | { state: "loading" | "gone" | "stopped" | "waiting" | "ok" | "unmatched" | "other_engagement" | "in_sample" | "outside_sample" | "unchecked" }
  | { state: "other_alternative"; alternativeId: string; exists: boolean };

export interface OpenedShareLike {
  result: unknown | null;
  engagement: ShareEngagement;
}

/**
 * Task 6 (Codex): what a draft lookup established. Only the server's share_ended answer (or no owner key in this browser,
 * which can't have made the share) ends a share here; a failed request, a server error or an unreadable answer proves
 * nothing, so the page keeps what it shows and offers Check again.
 */
export type ShareLookup<T = OpenedShareLike> = { kind: "ok"; share: T } | { kind: "ended" } | { kind: "failed" };

export function shareLookupOf<T = OpenedShareLike>(r: { status?: number; body?: unknown; thrown?: boolean; noOwnerKey?: boolean }): ShareLookup<T> {
  if (r.noOwnerKey) return { kind: "ended" };
  if (r.thrown || r.status == null) return { kind: "failed" };
  const body = r.body as { code?: string } | null | undefined;
  if (r.status === 404 && body?.code === "share_ended") return { kind: "ended" };
  if (r.status >= 200 && r.status < 300 && body && typeof body === "object") return { kind: "ok", share: body as T };
  return { kind: "failed" };
}

export function shareStateFor(
  lookup: ShareLookup,
  here: { clientId: string; alternativeId: string; sampleMode: boolean; alternativeIds: string[] }
): ShareState {
  if (lookup.kind === "failed") return { state: "unchecked" };
  if (lookup.kind === "ended") return { state: "gone" };
  const r = lookup.share;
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
 * Review of #151: every live share for the client (the engagement) open here, any proposal, newest first: what "all
 * Claude access to this engagement" means. Same matching as currentShare, without the proposal; expired shares and the
 * other mode's (sample or not) don't count.
 */
export function engagementShares<S extends { id: string; engagement: ShareEngagement; createdAt: string; expiresAt: string }>(
  shares: S[] | null,
  here: { clientId: string; alternativeId: string; sampleMode: boolean; inputRevision: string },
  now: Date = new Date()
): S[] {
  return (shares ?? [])
    .filter((s) => new Date(s.expiresAt) > now && !!s.engagement.fromSample === here.sampleMode && s.engagement.clientId === localRef(s.engagement, here).clientId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/**
 * Review of #151: the other live connections to the same engagement that stopping this one leaves open. Each share masks
 * the client with its own salt, so shares are matched through this workspace (engagementShares), never by their raw IDs.
 * A share for another engagement can't be matched from here: no count is claimed (0).
 */
export function connectionsLeftOpen<S extends { id: string; engagement: ShareEngagement; createdAt: string; expiresAt: string }>(
  share: S,
  shares: S[] | null,
  here: { clientId: string; alternativeId: string; sampleMode: boolean },
  now: Date = new Date()
): number {
  const same = engagementShares(shares, { ...here, inputRevision: "" }, now);
  return same.some((s) => s.id === share.id) ? same.length - 1 : 0;
}

/** Task 6: a draft's identity: its share and the update it was returned for ("historical" before tracking); null with no draft. */
export function draftKeyOf(shareId: string, s: { result: unknown | null; decision?: { revision: number } | null; draftProvenance?: "verified" | "historical" | null }): string | null {
  if (!s.result) return null;
  return `share:${shareId}@${s.decision ? s.decision.revision : "historical"}`;
}

/** Where the result on the page came from: "run" (an analysis started here), a share's draft, or nothing. */
export type ShownResult = "run" | null | { key: string; shareId: string; revision: number; question: boolean };

/** What a lookup of the share named in the review link returned. `revision` is the draft's (0 for historical). */
export interface IncomingDraft {
  shareId: string;
  /** The share is usable here and holds a draft for the engagement and proposal open. */
  available: boolean;
  /** The share is usable here but holds no draft yet (Claude hasn't answered the latest update). */
  waiting: boolean;
  key: string | null;
  revision: number;
  /** The share's latest update. */
  latestRevision: number;
}

/**
 * Codex's review of 8136cd5, finding 1, and Task 6 (Codex's integration cases): what the page does with its result when
 * the share named in its review link is read (on opening it, and again on focus). A draft is identified by its share and
 * the update it was returned for, so on the same share:
 *   - a newer update's draft (a proposal after a question, or a second question) replaces the unadded result: "show";
 *   - the same draft keeps the advisor's add state: "keep";
 *   - an older update's draft arriving late is "ignore"d;
 *   - no draft yet after a question was answered with a newer update keeps the question, answered: "keep_answered";
 *   - otherwise an unavailable share clears what it supplied.
 * Replacing the result never touches the workspace: added actions and approved versions stay.
 */
export function shareResultStep(shown: ShownResult, incoming: IncomingDraft): "show" | "keep" | "keep_answered" | "ignore" | "clear" {
  if (shown === "run") return "keep";
  if (!incoming.available) {
    if (shown === null) return "keep";
    if (shown.shareId === incoming.shareId && shown.question && incoming.waiting && incoming.latestRevision > shown.revision) return "keep_answered";
    return "clear";
  }
  if (shown === null || shown.shareId !== incoming.shareId) return "show";
  if (shown.key === incoming.key) return "keep";
  if (incoming.revision < shown.revision) return "ignore";
  return "show";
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
