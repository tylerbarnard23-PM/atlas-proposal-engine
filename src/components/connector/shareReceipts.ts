import { payloadParts, type PayloadParts } from "@/components/engagement/payloadAnswers";
import type { AuthorizedShare, ShareOutcome } from "@/components/connector/shareStatus";
import type { ShareBody } from "@/components/connector/shareBuild";

// The review of 47512c3: a receipt is the part of an authorized copy that can carry an answer, kept once the server
// acknowledged saving it, with the revision and content hash the server gave. It is what the question card shows as
// "what Claude received", and it counts only for that revision and only while the server lists that same hash for it.
// Kept in the browser's local storage beside the outbox (so every tab of this browser reads the same receipts), at most
// RECEIPTS_KEPT per share, and removed when the share ends. A browser without a receipt for a revision has no record of
// what that revision contained, and the card says so rather than showing today's answers as what was shared.

export const RECEIPT_PREFIX = "stratovell-share-receipt:";
/** Same-tab notice that a receipt was written or removed (storage events reach only the other tabs). */
export const RECEIPT_EVENT = "stratovell-share-receipt";
export const RECEIPTS_KEPT = 5;

export interface ShareReceipt {
  shareId: string;
  revision: number;
  /** The server's hash of the saved content, from its acknowledgement. */
  contentHash: string;
  /** The share's salt: the copy's IDs are masked with it. */
  salt: string;
  parts: PayloadParts;
  /** Shared from the question card: the revision of the question it answers (sharing there is the confirmation). */
  answers?: number;
  savedAt: string;
}

export const receiptName = (shareId: string, revision: number) => `${RECEIPT_PREFIX}${shareId}@${revision}`;

/** The receipt for a copy the server acknowledged saving; null for any other outcome, or one without a content hash. */
export function receiptOf(copy: AuthorizedShare, outcome: ShareOutcome, now: Date = new Date()): ShareReceipt | null {
  if (outcome.kind !== "saved" || typeof outcome.contentHash !== "string" || !outcome.contentHash) return null;
  return receiptFromBody(copy.shareId, copy.body, outcome.revision, outcome.contentHash, now, copy.answers);
}

/** The receipt for a body the server acknowledged as `revision` with `contentHash` (the consent page's first share too). */
export function receiptFromBody(shareId: string, body: Readonly<ShareBody>, revision: number, contentHash: string, now: Date = new Date(), answers?: number): ShareReceipt {
  return { shareId, revision, contentHash, salt: body.share_salt, parts: payloadParts(body.inputs), ...(answers ? { answers } : {}), savedAt: now.toISOString() };
}

function names(storage: Storage, shareId: string): { key: string; revision: number }[] {
  const prefix = `${RECEIPT_PREFIX}${shareId}@`;
  const out: { key: string; revision: number }[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k?.startsWith(prefix)) out.push({ key: k, revision: Number(k.slice(prefix.length)) });
  }
  return out;
}

function notify() {
  try {
    if (typeof window !== "undefined") window.dispatchEvent(new Event(RECEIPT_EVENT));
  } catch {
    /* no window (tests, server) */
  }
}

/** Keeps a receipt (one entry per revision, so tabs never overwrite each other's), and only the latest few per share. */
export function recordReceipt(storage: Storage | null, r: ShareReceipt): void {
  if (!storage) return;
  try {
    storage.setItem(receiptName(r.shareId, r.revision), JSON.stringify(r));
    const all = names(storage, r.shareId).sort((a, b) => b.revision - a.revision);
    for (const old of all.slice(RECEIPTS_KEPT)) storage.removeItem(old.key);
  } catch {
    /* storage full or blocked: the card then has no record, and says so */
  }
  notify();
}

/** A stored receipt, read as written; null when missing or malformed. */
export function parseReceipt(raw: string | null, shareId: string, revision: number): ShareReceipt | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as ShareReceipt;
    const ok = r && r.shareId === shareId && r.revision === revision && typeof r.contentHash === "string" && typeof r.salt === "string" && !!r.parts?.client && Array.isArray(r.parts.accounts) && Array.isArray(r.parts.holdings);
    return ok ? r : null;
  } catch {
    return null;
  }
}

/**
 * The receipt for `revision`, only when the server lists the same content hash for it. `listedHash` undefined means
 * the list hasn't reached this revision yet (this tab's own acknowledgement is newer than the last listing): the
 * acknowledged receipt stands until the listing catches up. A null hash (a revision the server has no hash for) matches
 * nothing.
 */
export function receiptFor(storage: Storage | null, shareId: string, revision: number, listedHash: string | null | undefined): ShareReceipt | null {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(receiptName(shareId, revision)) ?? null;
  } catch {
    return null;
  }
  return matchReceipt(parseReceipt(raw, shareId, revision), listedHash);
}

/** A receipt, if it stands for the listed hash (see receiptFor). */
export function matchReceipt(r: ShareReceipt | null, listedHash: string | null | undefined): ShareReceipt | null {
  if (!r) return null;
  if (listedHash === undefined) return r;
  return listedHash !== null && r.contentHash === listedHash ? r : null;
}

/** Removes every receipt for a share (it ended). */
export function clearReceipts(storage: Storage | null, shareId: string): void {
  if (!storage) return;
  try {
    for (const { key } of names(storage, shareId)) storage.removeItem(key);
  } catch {
    /* blocked storage */
  }
  notify();
}

/** The shares that have receipts here, and when each latest one was saved. */
export function receiptShares(storage: Storage | null): { shareId: string; savedAt: string }[] {
  if (!storage) return [];
  const latest = new Map<string, string>();
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k?.startsWith(RECEIPT_PREFIX)) continue;
      const at = k.lastIndexOf("@");
      const id = k.slice(RECEIPT_PREFIX.length, at);
      let savedAt = "";
      try {
        savedAt = (JSON.parse(storage.getItem(k) ?? "{}") as { savedAt?: string }).savedAt ?? "";
      } catch {
        savedAt = "";
      }
      if (!latest.has(id) || savedAt > latest.get(id)!) latest.set(id, savedAt);
    }
  } catch {
    return [];
  }
  return [...latest].map(([shareId, savedAt]) => ({ shareId, savedAt }));
}
