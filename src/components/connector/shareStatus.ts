import type { ShareEvent, ShareView } from "@/server/connector/connector";
import type { ShareBody } from "@/components/connector/shareBuild";
import type { LockManagerLike } from "@/store/tabSync";
import { clearReceipts, receiptOf, receiptShares, recordReceipt } from "@/components/connector/shareReceipts";

// Task 5 (finding A, client side): the one share control's status, built only from what the server confirmed, and the
// authorized copy that is exactly what an update sends. Pressing Share freezes the copy and keeps it in a per-share
// outbox until the server answers; a retry sends the same copy with the same request key, so a lost acknowledgment,
// a reload or a second tab can never save it twice, and edits made meanwhile are never sent with it.

// ---------------------------------------------------------------------------
// The authorized copy, the advisor's consent to it, and the outbox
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
  /** Shared from the question card: the revision of the question it answers (kept with the copy for a retry). */
  answers?: number;
}

// Codex's review of 58c81df, finding 2: one outbox entry per authorization (`<prefix><share>:<key>`), in this browser's
// localStorage beside the owner key, never in the workspace. Each tab keeps the key it authorized in its own
// sessionStorage, so a reload of that tab finds it and no other tab's answer can remove or replace it. Finding 4: a share
// confirmed stopped or expired leaves a tombstone, so nothing for it is recorded again.
export const OUTBOX_PREFIX = "stratovell-share-outbox:";
export const ENDED_PREFIX = "stratovell-share-ended:";
export const MINE_PREFIX = "stratovell-share-mine:";
const KEY_RE = /^upd_[A-Za-z0-9_-]{24}$/;
const entryName = (shareId: string, key: string) => `${OUTBOX_PREFIX}${shareId}:${key}`;

/** Where the outbox lives, and the Web Locks (#127's `LockManagerLike`) its writes run under; none: they run at once. */
export interface OutboxDeps {
  storage: Storage | null;
  session: Storage | null;
  locks?: LockManagerLike | null;
}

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
export function authorizeShare(shareId: string, body: ShareBody, baseRevision: number, now: Date = new Date(), answers?: number): AuthorizedShare {
  const copy = deepFreeze(structuredClone(body));
  return Object.freeze({ shareId, body: copy, baseRevision, key: requestKey(), inputRevision: copy.engagement.inputRevision, authorizedAt: now.toISOString(), ...(answers ? { answers } : {}) });
}

/** JSON with every object's keys in order, so the same content always reads the same. */
function canonical(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, (x as Record<string, unknown>)[k]])) : x));
}

/**
 * Finding 1: what the advisor's tick confirms: this share, exactly this copy (its engagement and content), and, when
 * given, the update it follows (another tab sharing a newer update needs a fresh tick).
 */
export interface Consent {
  shareId: string;
  text: string;
  baseRevision?: number;
}
export const consentFor = (shareId: string, body: ShareBody, baseRevision?: number): Consent => ({ shareId, text: canonical(body), baseRevision });
export const consentHolds = (c: Consent | null, shareId: string, body: ShareBody, baseRevision?: number): boolean =>
  !!c && c.shareId === shareId && c.text === canonical(body) && (c.baseRevision === undefined || baseRevision === undefined || c.baseRevision === baseRevision);

/** The copy to send: the one the advisor confirmed, and only while the copy built now is still identical to it. */
export function authorizeConsented(c: Consent | null, shareId: string, body: ShareBody, baseRevision: number, now: Date = new Date(), answers?: number): AuthorizedShare | null {
  return consentHolds(c, shareId, body, baseRevision) ? authorizeShare(shareId, body, baseRevision, now, answers) : null;
}

/** The owner `update` request for an authorized copy: its body, the revision it was based on and its key, together. */
export function updateRequest(a: AuthorizedShare, ownerKey: string): Record<string, unknown> {
  return { ...a.body, action: "update", grant_id: a.shareId, owner_key: ownerKey, base_revision: a.baseRevision, idempotency_key: a.key };
}

/** One authorized copy, by its request key; null when it isn't there or isn't a well-formed authorized copy. */
export function loadOutbox(storage: Storage | null, shareId: string, key: string): AuthorizedShare | null {
  try {
    const raw = storage?.getItem(entryName(shareId, key));
    if (!raw) return null;
    const a = JSON.parse(raw) as AuthorizedShare;
    const ok =
      a && a.shareId === shareId && a.key === key && KEY_RE.test(a.key) && Number.isInteger(a.baseRevision) && a.baseRevision >= 1 &&
      typeof a.inputRevision === "string" && typeof a.authorizedAt === "string" && !!a.body && typeof a.body === "object" && a.body.engagement?.inputRevision === a.inputRevision;
    return ok ? deepFreeze(a) : null;
  } catch {
    return null;
  }
}

function names(storage: Storage | null): string[] {
  try {
    if (!storage) return [];
    return Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((k): k is string => !!k);
  } catch {
    return [];
  }
}
const read = (s: Storage | null, k: string) => {
  try {
    return s?.getItem(k) ?? null;
  } catch {
    return null;
  }
};
const write = (s: Storage | null, k: string, v: string | null) => {
  try {
    if (v === null) s?.removeItem(k);
    else s?.setItem(k, v);
  } catch {
    /* not kept: a reload then can't offer the retry, but nothing is sent twice (the key is in memory meanwhile) */
  }
  // Task 7: the proposal's status and next step read the outbox too; this tab's own writes tell them to look again.
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OUTBOX_EVENT));
};

/** Task 7: dispatched on this tab's outbox writes (other tabs' writes arrive as "storage" events). */
export const OUTBOX_EVENT = "stratovell-outbox";

/**
 * Task 7: this tab's update to the share waits and isn't being sent: it failed, or a reload left it. The same copy the
 * share control offers to Retry (its `pending`), so the next step and the control agree.
 */
export function hasWaitingCopy(d: OutboxDeps, shareId: string): boolean {
  return !inFlight.has(shareId) && !!ownPending(d, shareId);
}
const sendEnded = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OUTBOX_EVENT));
};

/** Every outbox write for a share runs under one lock, shared by this browser's tabs. */
function locked<T>(d: OutboxDeps, shareId: string, fn: () => T): Promise<T> {
  if (d.locks) return d.locks.request(`${OUTBOX_PREFIX}${shareId}`, fn);
  try {
    return Promise.resolve(fn());
  } catch (e) {
    return Promise.reject(e);
  }
}
const endedHere = (d: OutboxDeps, shareId: string) => read(d.storage, ENDED_PREFIX + shareId) !== null;

/** The copy this tab authorized and is still waiting on for the share (kept through a reload of this tab). */
export function ownPending(d: OutboxDeps, shareId: string): AuthorizedShare | null {
  const key = read(d.session, MINE_PREFIX + shareId);
  return key ? loadOutbox(d.storage, shareId, key) : null;
}

/** Records the copy before it is sent, as this tab's own; false when the share has ended here (nothing recorded). */
const record = (d: OutboxDeps, a: AuthorizedShare) =>
  locked(d, a.shareId, () => {
    if (endedHere(d, a.shareId)) return false;
    write(d.storage, entryName(a.shareId, a.key), JSON.stringify(a));
    write(d.session, MINE_PREFIX + a.shareId, a.key);
    return true;
  });

/** Takes up this tab's retry of exactly the copy with `key`: gone when it isn't waiting any more, ended when the share ended. */
const claim = (d: OutboxDeps, shareId: string, key: string) =>
  locked(d, shareId, (): AuthorizedShare | "gone" | "ended" => {
    if (endedHere(d, shareId)) return "ended";
    const a = loadOutbox(d.storage, shareId, key);
    if (!a) return "gone";
    write(d.session, MINE_PREFIX + shareId, key);
    return a;
  });

/** Removes one answered copy, and only that one. */
const release = (d: OutboxDeps, shareId: string, key: string) =>
  locked(d, shareId, () => {
    write(d.storage, entryName(shareId, key), null);
    if (read(d.session, MINE_PREFIX + shareId) === key) write(d.session, MINE_PREFIX + shareId, null);
  });

/** Finding 4: a share confirmed stopped or expired: every copy waiting for it goes, and none is recorded again. */
export function endShare(d: OutboxDeps, shareId: string, now: Date = new Date()): Promise<void> {
  return locked(d, shareId, () => {
    write(d.storage, ENDED_PREFIX + shareId, now.toISOString());
    for (const k of names(d.storage)) if (k.startsWith(`${OUTBOX_PREFIX}${shareId}:`)) write(d.storage, k, null);
    write(d.session, MINE_PREFIX + shareId, null);
    clearReceipts(d.storage, shareId);
  });
}

/** How long a stop marker is kept: far longer than any request still in flight when the share ended. */
const ENDED_KEPT_MS = 7 * 86_400_000;

/**
 * After a successful listing, ends here every share with waiting copies that the list no longer includes or that has
 * expired. `asked` is when that listing was requested: a copy recorded after it may be for a share the list couldn't know
 * about yet, so its absence ends nothing. A failed listing (null) proves nothing and changes nothing. Old stop markers
 * are cleared. Returns the shares ended.
 */
export async function pruneOutbox(d: OutboxDeps, listed: { id: string; expiresAt: string }[] | null, asked: Date = new Date()): Promise<string[]> {
  if (!listed) return [];
  const expired = new Set(listed.filter((s) => new Date(s.expiresAt) <= asked).map((s) => s.id));
  const listedIds = new Set(listed.map((s) => s.id));
  const keys = names(d.storage);
  const byShare = new Map<string, string[]>();
  for (const k of keys.filter((x) => x.startsWith(OUTBOX_PREFIX))) {
    const id = k.slice(OUTBOX_PREFIX.length, k.lastIndexOf(":"));
    if (id) byShare.set(id, [...(byShare.get(id) ?? []), k.slice(k.lastIndexOf(":") + 1)]);
  }
  const recordedAfter = (id: string, key: string) => {
    const a = loadOutbox(d.storage, id, key);
    return !!a && new Date(a.authorizedAt) > asked;
  };
  const ended = [...byShare].filter(([id, ks]) => expired.has(id) || (!listedIds.has(id) && !ks.some((k) => recordedAfter(id, k)))).map(([id]) => id);
  for (const id of ended) await endShare(d, id, asked);
  // Receipts of a share that expired or isn't listed any more go too (one saved after the listing was asked is kept).
  for (const r of receiptShares(d.storage)) if (expired.has(r.shareId) || (!listedIds.has(r.shareId) && !(new Date(r.savedAt) > asked))) clearReceipts(d.storage, r.shareId);
  for (const k of keys.filter((x) => x.startsWith(ENDED_PREFIX))) {
    const at = new Date(read(d.storage, k) ?? "").getTime();
    if (!(asked.getTime() - at < ENDED_KEPT_MS)) write(d.storage, k, null);
  }
  return ended;
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

export type ShareOutcome =
  /** `contentHash`: the server's hash of what it saved (the review of 47512c3: the copy's receipt is tied to it). */
  | { kind: "saved"; revision: number; latestRevision: number; duplicate: boolean; contentHash?: string }
  | { kind: "retry"; reason: string }
  | { kind: "stale"; latest: number; message: string }
  | { kind: "ended"; message: string }
  | { kind: "refused"; message: string };

export interface ShareDeps extends OutboxDeps {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  ownerKey: string | null;
}

const UNREACHABLE = "Stratovell didn't confirm this update. Retrying is safe: it can't be saved twice.";
const ENDED = "This share was stopped or has expired. Reconnect Claude to share this engagement.";
/** Shares this tab is sending now: the lock that makes a second click send nothing. */
const inFlight = new Map<string, AuthorizedShare>();

/** The copy this tab is sending for a share, if any. A reloaded page has none: its outbox copy reads as not confirmed. */
export const sendingNow = (shareId: string): AuthorizedShare | null => inFlight.get(shareId) ?? null;

/** What the page does with the server's answer to an update. */
export function outcomeOf(status: number, data: { updated?: boolean; duplicate?: boolean; revision?: number; latestRevision?: number; contentHash?: string; error?: string; code?: string; retryable?: boolean } | null): ShareOutcome {
  if (status === 200 && data?.updated && Number.isInteger(data.revision)) {
    const revision = data.revision as number;
    return { kind: "saved", revision, latestRevision: Math.max(revision, data.latestRevision ?? revision), duplicate: !!data.duplicate, ...(typeof data.contentHash === "string" && data.contentHash ? { contentHash: data.contentHash } : {}) };
  }
  if (data?.code === "share_ended") return { kind: "ended", message: ENDED };
  if (data?.code === "stale_base" && Number.isInteger(data.revision))
    return { kind: "stale", latest: data.revision as number, message: `Update ${data.revision} was already shared from another tab or window. Check your changes and share again.` };
  if (!data || data.retryable || status >= 500) return { kind: "retry", reason: data?.error ?? UNREACHABLE };
  return { kind: "refused", message: data.error ?? "That update wasn't saved." };
}

/** Sends one recorded copy. Its own entry goes once the server has answered for it (any answer but one worth retrying). */
async function send(a: AuthorizedShare, deps: ShareDeps): Promise<ShareOutcome> {
  if (!deps.ownerKey) {
    await release(deps, a.shareId, a.key);
    return { kind: "refused", message: "This browser no longer holds the key for its shares." };
  }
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
  if (outcome.kind === "ended") await endShare(deps, a.shareId);
  else if (outcome.kind !== "retry") {
    // The review of 47512c3: an acknowledged copy (a duplicate's included: a retry after a lost acknowledgement) is kept
    // as its revision's receipt before its outbox entry goes, so what Claude received is always read from the copy.
    const r = receiptOf(a, outcome);
    if (r) recordReceipt(deps.storage, r);
    await release(deps, a.shareId, a.key);
  }
  return outcome;
}

/** Shares the copy this tab's advisor authorized. It never picks up a copy another tab left waiting. */
export async function submitShare(a: AuthorizedShare, deps: ShareDeps): Promise<ShareOutcome | { kind: "busy" }> {
  if (inFlight.has(a.shareId)) return { kind: "busy" };
  inFlight.set(a.shareId, a);
  try {
    if (!(await record(deps, a))) return { kind: "ended", message: ENDED };
    return await send(a, deps);
  } finally {
    inFlight.delete(a.shareId);
    sendEnded();
  }
}

/** Retries exactly the copy with `key`. If it isn't waiting any more, nothing is sent ("gone"): never another copy. */
export async function retryShare(shareId: string, key: string, deps: ShareDeps): Promise<ShareOutcome | { kind: "busy" } | { kind: "gone" }> {
  if (inFlight.has(shareId)) return { kind: "busy" };
  const placeholder = loadOutbox(deps.storage, shareId, key);
  if (!placeholder) return { kind: "gone" };
  inFlight.set(shareId, placeholder);
  try {
    const a = await claim(deps, shareId, key);
    if (a === "gone") return { kind: "gone" };
    if (a === "ended") return { kind: "ended", message: ENDED };
    return await send(a, deps);
  } finally {
    inFlight.delete(shareId);
    sendEnded();
  }
}

// ---------------------------------------------------------------------------
// The confirmed list of shares
// ---------------------------------------------------------------------------

/** The list as this page last confirmed it, the request it came from, and whether the latest check failed. */
export interface Listing {
  seq: number;
  shares: ShareView[] | null;
  failed: boolean;
}

/** Use in Claude isn't (yet) known to be available: no shares are shown, and none is confirmed. Older answers are ignored. */
export const listingUnavailable = (seq: number): Listing => ({ seq, shares: null, failed: false });

/** What the page shows: no shares while Use in Claude isn't available; otherwise the confirmed list (null: not known). */
export function sharesShown(l: Listing, enabled: boolean): { shares: ShareView[] | null; failed: boolean } {
  return enabled ? { shares: l.shares, failed: l.failed } : { shares: [], failed: false };
}

/** Finding 3: a share's view never moves backwards: not to a lower revision, nor to fewer events at the same one. */
export function newerView(prev: ShareView | undefined, next: ShareView): ShareView {
  if (!prev) return next;
  if (next.revision < prev.revision) return prev;
  if (next.revision === prev.revision && (next.timeline?.length ?? 0) < (prev.timeline?.length ?? 0)) return prev;
  return next;
}

/**
 * Applies the answer to status request `seq` (null shares: it failed). Answers apply only in the order they were asked;
 * a failed one keeps the last confirmed list and marks it unchecked; it never reads as the shares having ended.
 */
export function listingAfter(prev: Listing, res: { seq: number; shares: ShareView[] | null }): Listing {
  if (res.seq <= prev.seq) return prev;
  if (!res.shares) return { seq: res.seq, shares: prev.shares, failed: true };
  const before = new Map((prev.shares ?? []).map((s) => [s.id, s]));
  return { seq: res.seq, shares: res.shares.map((s) => newerView(before.get(s.id), s)), failed: false };
}

// ---------------------------------------------------------------------------
// The status
// ---------------------------------------------------------------------------

export type ShareState = "ready" | "sending" | "saved" | "retrieved" | "returned" | "changed" | "failed" | "unchecked" | "expired";
export type ShareActionKind = "connect" | "continue" | "share" | "retry" | "review" | "reconnect" | "check";

export interface ShareStatusInput {
  /** The share for this engagement as the server listed it; null when there is none. */
  view: ShareView | null;
  /** Whether a share was expected here (a review link names one, or one was seen): its absence means it ended. */
  known: boolean;
  /** The server confirmed the share ended (stopped, expired, or a successful list without it). */
  ended: boolean;
  /** The latest status request failed: what is shown is the last confirmed status, which may be out of date. */
  unchecked?: boolean;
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

// The review of 47512c3: a refusal records only its reason, not whether Claude was asking or proposing, so it is named
// neutrally ("Claude's response"); the recovery is the same either way.
const REFUSED_NOTICE: Record<string, (n: number) => string> = {
  stale: (n) => `Claude's response was for an older update, so it wasn't saved. Ask Claude to read update ${n} and try again.`,
  missing: (n) => `Claude's response didn't say which update it used, so it wasn't saved. Ask Claude to read update ${n} and try again.`,
  unverified: (n) => `Claude responded before reading update ${n}, so it wasn't saved. Ask Claude to read it and try again.`,
  invalid: () => "Claude's response didn't pass Stratovell's checks, so it wasn't saved. Ask Claude to try again.",
  already_decided: (n) => `Claude sent a second response for update ${n}. The first one is kept for your review.`,
};

/** The last refusal of a proposal for the share's current revision, if no proposal was returned after it. */
function refusalNotice(v: ShareView): string | null {
  const events = (v.timeline ?? []).filter((e) => e.revision === v.revision && (e.kind === "refused" || e.kind === "decided"));
  const last = events[events.length - 1];
  if (!last || last.kind !== "refused" || !last.detail) return null;
  return REFUSED_NOTICE[last.detail]?.(v.revision) ?? null;
}

/** What Claude returned, by the type the server recorded ("unknown": an event saved before types were recorded). */
const RESPONSE_LINE = { question: "Question returned for update", proposal: "Proposal returned for update", unknown: "Claude responded to update" } as const;
const RESPONSE_ACTION = {
  question: { kind: "review", label: "Answer the question" },
  proposal: { kind: "review", label: "Review the proposal" },
  unknown: { kind: "review", label: "Open Claude's response" },
} as const satisfies Record<string, { kind: ShareActionKind; label: string }>;

const ENDED_STATUS: ShareStatusView = { state: "expired", revision: null, headline: "Sharing stopped or expired", notice: "Your answers are kept here.", action: { kind: "reconnect", label: "Reconnect Claude" } };

export function shareStatus(i: ShareStatusInput): ShareStatusView {
  const v = i.view;
  const n = shownRevision(i.seenRevision, v) || null;
  if (i.sending) return { state: "sending", revision: n, headline: `Sending update ${i.sending.baseRevision + 1}`, notice: null, action: null };
  if (i.ended) return ENDED_STATUS;
  if (i.pending) return { state: "failed", revision: n, headline: "Update failed. Retry", notice: i.failure ?? "The last update wasn't confirmed. Retrying is safe; it can't be saved twice.", action: { kind: "retry", label: "Retry" } };
  // Finding 3: a status request that failed proves nothing about the share. It is never read as the share having ended.
  if (i.unchecked) return { state: "unchecked", revision: n, headline: "Unable to check sharing status", notice: "Stratovell didn't get an answer. That doesn't mean sharing stopped.", action: { kind: "check", label: "Check again" } };
  if (!v && i.known) return ENDED_STATUS;
  if (!v) return { state: "ready", revision: null, headline: "Ready to share", notice: null, action: { kind: "connect", label: "Connect Claude" } };
  if (v.engagement.inputRevision !== i.inputRevision) return { state: "changed", revision: n, headline: "Changes not yet shared", notice: null, action: { kind: "share", label: "Share the update" } };
  const notice = refusalNotice(v);
  // The review of 47512c3: what Claude returned is named by the type the server recorded; with none (a draft saved
  // before types were recorded), neutrally. A draft for an earlier update than the current one isn't Claude's response
  // to the current update: the status is the current update's.
  if (v.hasDraft && v.draftProvenance === "historical") return { state: "returned", revision: n, headline: "Response returned before update tracking", notice, action: RESPONSE_ACTION.unknown };
  if (v.hasDraft && v.decision?.revision === v.revision) {
    const kind = v.decision.kind ?? "unknown";
    return { state: "returned", revision: n, headline: `${RESPONSE_LINE[kind]} ${v.revision}`, notice, action: RESPONSE_ACTION[kind] };
  }
  if (v.retrieved?.revision === v.revision) return { state: "retrieved", revision: n, headline: `Claude retrieved update ${v.revision} at ${time(v.retrieved.at)}`, notice, action: { kind: "continue", label: "Continue in Claude" } };
  return { state: "saved", revision: n, headline: v.sharedAt ? `Update ${v.revision} saved in Stratovell at ${time(v.sharedAt)}` : `Update ${v.revision} saved in Stratovell`, notice, action: { kind: "continue", label: "Continue in Claude" } };
}

// ---------------------------------------------------------------------------
// The timeline
// ---------------------------------------------------------------------------

const REFUSED_LINE: Record<string, (n: number) => string> = {
  stale: (n) => `Claude's response for an older update was refused (update ${n} is the latest)`,
  missing: (n) => `Claude's response named no update and was refused (update ${n})`,
  unverified: (n) => `Claude's response came before it read update ${n} and was refused`,
  invalid: (n) => `Claude's response for update ${n} didn't pass the checks`,
  already_decided: (n) => `A second response for update ${n} was refused`,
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
            ? `Claude retrieved update ${n}`
            : e.kind === "decided"
              ? e.verified
                ? `${RESPONSE_LINE[e.detail === "question" || e.detail === "proposal" ? e.detail : "unknown"]} ${n}`
                : `Claude responded without naming an update`
              : (REFUSED_LINE[e.detail ?? ""] ?? ((x: number) => `Claude's response for update ${x} was refused`))(n);
    return { at: e.at, text };
  });
}

/**
 * Task 7: after an answer is shared, saving the update clears Claude's question on the server, so the live card can't
 * return after a reload. The share's own timeline still records that Claude asked about update Q and which update it
 * has now. This says only that: no question text, no answer, and never "answered" (a later update doesn't prove it).
 */
export interface EarlierQuestion {
  asked: number;
  current: number;
  retrieved: boolean;
  headline: string;
  detail: string;
  note: string;
}

export function earlierQuestion(view: Pick<ShareView, "revision" | "timeline" | "retrieved">): EarlierQuestion | null {
  const decided = view.timeline.filter((e) => e.kind === "decided");
  const last = decided[decided.length - 1];
  if (!last || last.detail !== "question" || last.revision >= view.revision) return null;
  const current = view.revision;
  const retrieved = view.retrieved?.revision === current || view.timeline.some((e) => e.kind === "retrieved" && e.revision === current);
  return {
    asked: last.revision,
    current,
    retrieved,
    headline: `Claude asked a question about update ${last.revision}`,
    detail: `You've shared update ${current} since. ${retrieved ? "Claude retrieved it." : "Claude hasn't read it yet."}`,
    note: "Its wording isn't kept after saving. Your Claude conversation has it.",
  };
}
