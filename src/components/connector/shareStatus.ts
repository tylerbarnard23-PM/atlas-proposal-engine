import type { ShareEvent, ShareView } from "@/server/connector/connector";
import type { ShareBody } from "@/components/connector/shareBuild";

// Task 5 (finding A, client side): the one share control's status, built only from what the server confirmed, and the
// authorized copy that is exactly what an update sends. Pressing Share freezes the copy and keeps it in a per-share
// outbox until the server answers; a retry sends the same copy with the same request key, so a lost acknowledgment,
// a reload or a second tab can never save it twice, and edits made meanwhile are never sent with it.

// ---------------------------------------------------------------------------
// The authorized copy and the outbox
// ---------------------------------------------------------------------------

export interface AuthorizedShare {
  shareId: string;
  /** The request body as the advisor authorized it (deep-frozen). */
  body: Readonly<ShareBody>;
  /** The server's latest revision when it was authorized: the revision this update is based on. */
  baseRevision: number;
  /** The request key: a retry with it returns what the server saved, without writing again. */
  key: string;
  /** The workspace fingerprint the copy was built from. */
  inputRevision: string;
  authorizedAt: string;
}

/** One outbox entry per share, in this browser's localStorage beside the owner key; never in the workspace. */
export const OUTBOX_PREFIX = "stratovell-share-outbox:";
const KEY_RE = /^upd_[A-Za-z0-9_-]{24}$/;

function deepFreeze<T>(v: T): T {
  if (v && typeof v === "object") {
    for (const x of Object.values(v as object)) deepFreeze(x);
    Object.freeze(v);
  }
  return v;
}

function requestKey(): string {
  const bytes = new Uint8Array(18);
  globalThis.crypto.getRandomValues(bytes);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return `upd_${btoa(s).replace(/\+/g, "-").replace(/\//g, "_")}`;
}

/** The copy the advisor authorizes when they press Share: built now, frozen, and the only thing that is sent. */
export function authorizeShare(shareId: string, body: ShareBody, baseRevision: number, now: Date = new Date()): AuthorizedShare {
  const copy = deepFreeze(structuredClone(body));
  return Object.freeze({ shareId, body: copy, baseRevision, key: requestKey(), inputRevision: copy.engagement.inputRevision, authorizedAt: now.toISOString() });
}

/** The owner `update` request for an authorized copy: its body, the revision it was based on and its key, together. */
export function updateRequest(a: AuthorizedShare, ownerKey: string): Record<string, unknown> {
  return { ...a.body, action: "update", grant_id: a.shareId, owner_key: ownerKey, base_revision: a.baseRevision, idempotency_key: a.key };
}

export function loadOutbox(storage: Storage | null, shareId: string): AuthorizedShare | null {
  try {
    const raw = storage?.getItem(OUTBOX_PREFIX + shareId);
    if (!raw) return null;
    const a = JSON.parse(raw) as AuthorizedShare;
    const ok =
      a && a.shareId === shareId && typeof a.key === "string" && KEY_RE.test(a.key) && Number.isInteger(a.baseRevision) && a.baseRevision >= 1 &&
      typeof a.inputRevision === "string" && typeof a.authorizedAt === "string" && !!a.body && typeof a.body === "object" && a.body.engagement?.inputRevision === a.inputRevision;
    return ok ? deepFreeze(a) : null;
  } catch {
    return null;
  }
}
function saveOutbox(storage: Storage | null, a: AuthorizedShare) {
  try {
    storage?.setItem(OUTBOX_PREFIX + a.shareId, JSON.stringify(a));
  } catch {
    /* not kept: a reload then can't offer the retry, but nothing is sent twice (the key is in memory meanwhile) */
  }
}
export function clearOutbox(storage: Storage | null, shareId: string) {
  try {
    storage?.removeItem(OUTBOX_PREFIX + shareId);
  } catch {
    /* nothing to clear */
  }
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

export type ShareOutcome =
  | { kind: "saved"; revision: number; latestRevision: number; duplicate: boolean }
  | { kind: "retry"; reason: string }
  | { kind: "stale"; latest: number; message: string }
  | { kind: "ended"; message: string }
  | { kind: "refused"; message: string };

export interface ShareDeps {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  storage: Storage | null;
  ownerKey: string | null;
}

const UNREACHABLE = "Stratovell didn't confirm this update. Retrying is safe: it can't be saved twice.";
const ENDED = "This share was stopped or has expired. Reconnect Claude to share this engagement.";
/** Shares this tab is sending now: the lock that makes a second click send nothing. */
const inFlight = new Map<string, AuthorizedShare>();

/** The copy this tab is sending for a share, if any. A reloaded page has none: its outbox copy reads as not confirmed. */
export const sendingNow = (shareId: string): AuthorizedShare | null => {
  const a = inFlight.get(shareId);
  return a && a.key ? a : null;
};

/** What the page does with the server's answer to an update. */
export function outcomeOf(status: number, data: { updated?: boolean; duplicate?: boolean; revision?: number; latestRevision?: number; error?: string; code?: string; retryable?: boolean } | null): ShareOutcome {
  if (status === 200 && data?.updated && Number.isInteger(data.revision)) {
    const revision = data.revision as number;
    return { kind: "saved", revision, latestRevision: Math.max(revision, data.latestRevision ?? revision), duplicate: !!data.duplicate };
  }
  if (data?.code === "share_ended") return { kind: "ended", message: ENDED };
  if (data?.code === "stale_base" && Number.isInteger(data.revision))
    return { kind: "stale", latest: data.revision as number, message: `Update ${data.revision} was already shared from another tab or window. Check your changes and share again.` };
  if (!data || data.retryable || status >= 500) return { kind: "retry", reason: data?.error ?? UNREACHABLE };
  return { kind: "refused", message: data.error ?? "That update wasn't saved." };
}

/**
 * Share an update, or retry the one this browser already authorized for the share. `fresh` builds the copy only when
 * none is waiting; the copy is recorded before it is sent and dropped once the server has answered for it (any answer
 * except one worth retrying).
 */
export async function shareUpdate(shareId: string, fresh: () => AuthorizedShare | Promise<AuthorizedShare>, deps: ShareDeps): Promise<ShareOutcome | { kind: "busy" }> {
  if (inFlight.has(shareId)) return { kind: "busy" };
  const placeholder = {} as AuthorizedShare;
  inFlight.set(shareId, placeholder);
  try {
    const made = loadOutbox(deps.storage, shareId) ?? fresh();
    const a = made instanceof Promise ? await made : made;
    inFlight.set(shareId, a);
    if (!deps.ownerKey) {
      clearOutbox(deps.storage, shareId);
      return { kind: "refused", message: "This browser no longer holds the key for its shares." };
    }
    saveOutbox(deps.storage, a);
    let outcome: ShareOutcome;
    try {
      const res = await deps.fetch("/api/connector", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(updateRequest(a, deps.ownerKey)) });
      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      outcome = outcomeOf(res.status, data);
    } catch {
      outcome = { kind: "retry", reason: UNREACHABLE };
    }
    if (outcome.kind !== "retry") clearOutbox(deps.storage, shareId);
    return outcome;
  } finally {
    inFlight.delete(shareId);
  }
}

// ---------------------------------------------------------------------------
// The status
// ---------------------------------------------------------------------------

export type ShareState = "ready" | "sending" | "saved" | "retrieved" | "returned" | "changed" | "failed" | "expired";
export type ShareActionKind = "connect" | "continue" | "share" | "retry" | "review" | "reconnect";

export interface ShareStatusInput {
  /** The share for this engagement as the server listed it; null when there is none. */
  view: ShareView | null;
  /** Whether a share was expected here (a review link names one, or one was seen): its absence means it ended. */
  known: boolean;
  /** The server answered that the share ended. */
  ended: boolean;
  /** The copy this tab is sending now. */
  sending: AuthorizedShare | null;
  /** A copy waiting in the outbox, not being sent (failed, or left by a reload). */
  pending: AuthorizedShare | null;
  /** Why the last send wasn't confirmed. */
  failure: string | null;
  /** The workspace's fingerprint now. */
  inputRevision: string;
  /** The highest revision this page has seen confirmed. */
  seenRevision: number;
}

export interface ShareStatusView {
  state: ShareState;
  revision: number | null;
  headline: string;
  /** One more line when something needs saying (a refusal and its recovery, a failure's reason). */
  notice: string | null;
  action: { kind: ShareActionKind; label: string } | null;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** The revision to show: never lower than one this page has already seen confirmed. */
export function shownRevision(seen: number, view: ShareView | null): number {
  return Math.max(seen, view?.revision ?? 0);
}

const REFUSED_NOTICE: Record<string, (n: number) => string> = {
  stale: (n) => `Claude's proposal was for an older update, so it wasn't saved. Ask Claude to read update ${n} and propose again.`,
  missing: (n) => `Claude's proposal didn't say which update it used, so it wasn't saved. Ask Claude to read update ${n} and propose again.`,
  unverified: (n) => `Claude proposed before reading update ${n}, so it wasn't saved. Ask Claude to read it and propose again.`,
  invalid: () => "Claude's proposal didn't pass Stratovell's checks, so it wasn't saved. Ask Claude to propose again.",
  already_decided: (n) => `Claude sent a second proposal for update ${n}. The first one is kept for your review.`,
};

/** The last refusal of a proposal for the share's current revision, if no proposal was returned after it. */
function refusalNotice(v: ShareView): string | null {
  const events = (v.timeline ?? []).filter((e) => e.revision === v.revision && (e.kind === "refused" || e.kind === "decided"));
  const last = events[events.length - 1];
  if (!last || last.kind !== "refused" || !last.detail) return null;
  return REFUSED_NOTICE[last.detail]?.(v.revision) ?? null;
}

export function shareStatus(i: ShareStatusInput): ShareStatusView {
  const v = i.view;
  const n = shownRevision(i.seenRevision, v) || null;
  if (i.sending) return { state: "sending", revision: n, headline: `Sending update ${i.sending.baseRevision + 1}`, notice: null, action: null };
  if (i.ended || (!v && i.known)) return { state: "expired", revision: null, headline: "Sharing expired or stopped", notice: "Your answers are kept here.", action: { kind: "reconnect", label: "Reconnect Claude" } };
  if (i.pending) return { state: "failed", revision: n, headline: "Update failed. Retry", notice: i.failure ?? "The last update wasn't confirmed. Retrying is safe; it can't be saved twice.", action: { kind: "retry", label: "Retry" } };
  if (!v) return { state: "ready", revision: null, headline: "Ready to share", notice: null, action: { kind: "connect", label: "Connect Claude" } };
  if (v.engagement.inputRevision !== i.inputRevision) return { state: "changed", revision: n, headline: "Changes not yet shared", notice: null, action: { kind: "share", label: "Share the update" } };
  const notice = refusalNotice(v);
  if (v.hasDraft && v.draftProvenance === "historical") return { state: "returned", revision: n, headline: "Proposal returned before update tracking", notice, action: { kind: "review", label: "Review the proposal" } };
  if (v.hasDraft) return { state: "returned", revision: n, headline: v.decision?.revision === v.revision ? `Proposal returned for update ${v.revision}` : "Proposal returned", notice, action: { kind: "review", label: "Review the proposal" } };
  if (v.retrieved?.revision === v.revision) return { state: "retrieved", revision: n, headline: `Claude read update ${v.revision} at ${time(v.retrieved.at)}`, notice, action: { kind: "continue", label: "Continue in Claude" } };
  return { state: "saved", revision: n, headline: v.sharedAt ? `Update ${v.revision} saved at ${time(v.sharedAt)}` : `Update ${v.revision} saved`, notice, action: { kind: "continue", label: "Continue in Claude" } };
}

// ---------------------------------------------------------------------------
// The timeline
// ---------------------------------------------------------------------------

const REFUSED_LINE: Record<string, (n: number) => string> = {
  stale: (n) => `Claude's proposal for an older update was refused (update ${n} is the latest)`,
  missing: (n) => `Claude's proposal named no update and was refused (update ${n})`,
  unverified: (n) => `Claude's proposal came before it read update ${n} and was refused`,
  invalid: (n) => `Claude's proposal for update ${n} didn't pass the checks`,
  already_decided: (n) => `A second proposal for update ${n} was refused`,
};

/** The server's events, in its order, in plain words. */
export function timelineLines(events: ShareEvent[]): { at: string; text: string }[] {
  return events.map((e) => {
    const n = e.revision;
    const text =
      e.kind === "shared"
        ? e.detail === "untracked"
          ? `Shared with Claude as update ${n} from an older Stratovell page`
          : `Shared with Claude as update ${n}`
        : e.kind === "updated"
          ? e.detail === "untracked"
            ? `Update ${n} saved from an older Stratovell page`
            : `Update ${n} saved`
          : e.kind === "retrieved"
            ? `Claude read update ${n}`
            : e.kind === "decided"
              ? e.verified
                ? `Proposal returned for update ${n}`
                : `Proposal returned without naming an update`
              : (REFUSED_LINE[e.detail ?? ""] ?? ((x: number) => `Claude's proposal for update ${x} was refused`))(n);
    return { at: e.at, text };
  });
}
