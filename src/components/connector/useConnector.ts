"use client";

import * as React from "react";
import type { CopilotResult } from "@/copilot/agent";
import type { ShareView } from "@/server/connector/connector";
import type { ShareEngagement } from "@/copilot/connectorMask";
import type { ShareIndex } from "@/copilot/connectorInputs";
import { shareLookupOf, type ShareLookup } from "@/components/connector/shareState";
import { tabMemoryKey } from "@/engines/engagements";
import { ACTIVE_ENGAGEMENT_ID } from "@/store/binding";
import { endShare, listingAfter, listingUnavailable, pruneOutbox, sharesShown, type Listing, type OutboxDeps } from "@/components/connector/shareStatus";
import { onReturn } from "./returnRefresh";

// #123: Use in Claude in the browser. The shares this browser made are bound to a random owner key kept in this
// browser's localStorage; the server stores only its hash, so another browser or account can't list, read or stop them.

export const OWNER_KEY_STORAGE = "stratovell-connector-owner";

/** Claude's own page for adding a custom connector. */
export const CLAUDE_CONNECTORS_URL = "https://claude.ai/customize/connectors";

/** What to ask Claude, with the advisor's own question when there is one. */
export function claudePrompt(question: string | null): string {
  const q = question?.trim();
  return q ? `Prepare an allocation proposal with Stratovell for the engagement I shared. Also: ${q}` : "Prepare an allocation proposal with Stratovell for the engagement I shared.";
}

/**
 * Copies text to the clipboard; false when the browser doesn't allow it. Call it while this page still has focus:
 * Chrome refuses a clipboard write from a page that has lost focus (the live Claude web test found this when Claude's
 * tab opened first). Where the Clipboard API is missing or refuses, the older copy command is tried once.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the older copy command.
  }
  return legacyCopy(text);
}

function legacyCopy(text: string): boolean {
  if (typeof document === "undefined" || typeof document.execCommand !== "function") return false;
  const before = document.activeElement as HTMLElement | null;
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  before?.focus?.();
  return ok;
}

/** Claude's new-conversation page, where the advisor asks for the proposal. */
export const CLAUDE_NEW_CHAT_URL = "https://claude.ai/new";

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Where this browser's share outbox lives: localStorage, this tab's sessionStorage, and #127's Web Locks where present. */
export function outboxDeps(): OutboxDeps {
  let session: Storage | null = null;
  try {
    session = typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    session = null;
  }
  const locks = typeof navigator !== "undefined" && (navigator as Navigator & { locks?: OutboxDeps["locks"] }).locks ? (navigator as Navigator & { locks: NonNullable<OutboxDeps["locks"]> }).locks : null;
  return { storage: storage(), session, locks };
}

/** This browser's owner key, created on first use (32 random bytes, base64url). Null where storage is unavailable. */
export function ownerKey(create: boolean): string | null {
  const s = storage();
  if (!s) return null;
  try {
    const have = s.getItem(OWNER_KEY_STORAGE);
    if (have && /^[A-Za-z0-9_-]{43}$/.test(have)) return have;
    if (!create) return null;
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const key = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    s.setItem(OWNER_KEY_STORAGE, key);
    return s.getItem(OWNER_KEY_STORAGE) === key ? key : null;
  } catch {
    return null;
  }
}

export interface ConnectorStatus {
  available: boolean;
  mcpUrl: string | null;
  grantHours?: number;
  message?: string;
}

/** Whether Use in Claude is available on this site (null while checking). */
export function useConnectorStatus(): ConnectorStatus | null {
  const [status, setStatus] = React.useState<ConnectorStatus | null>(null);
  React.useEffect(() => {
    let live = true;
    fetch("/api/connector", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: ConnectorStatus) => live && setStatus(d))
      .catch(() => live && setStatus({ available: false, mcpUrl: null, message: "Use in Claude couldn't be checked." }));
    return () => {
      live = false;
    };
  }, []);
  return status;
}

async function ownerCall<T>(body: Record<string, unknown>): Promise<T | null> {
  const key = ownerKey(false);
  if (!key) return null;
  const res = await fetch("/api/connector", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, owner_key: key }), credentials: "same-origin" });
  if (!res.ok) return null;
  return (await res.json()) as T;
}

/**
 * This browser's shares as the server lists them: [] when this browser holds no owner key (it has none), null when the
 * request failed (Codex's review of 58c81df, finding 3: a failure proves nothing about the shares, so it isn't []).
 */
export async function listShares(): Promise<ShareView[] | null> {
  if (!ownerKey(false)) return [];
  try {
    return (await ownerCall<{ shares: ShareView[] }>({ action: "list" }))?.shares ?? null;
  } catch {
    return null;
  }
}
export const shareDraft = async (grantId: string) => (await ownerCall<{ result: CopilotResult | null }>({ action: "draft", grant_id: grantId }))?.result ?? null;

/** One share as its review link opens it (null: stopped, expired, or not made from this browser). */
export interface OpenedShare {
  result: CopilotResult | null;
  engagement: ShareEngagement;
  expiresAt: string;
  /** Codex's review of 54743d3 (finding 1): the share's own labels, read from what was shared. */
  index?: ShareIndex;
  /** The share's latest revision, and the update the returned draft was for (Task 4). */
  revision?: number;
  decision?: { revision: number; at: string; verified: boolean; kind?: "question" | "proposal" } | null;
  /** "historical": returned before Stratovell tracked updates, so not tied to one. */
  draftProvenance?: "verified" | "historical" | null;
}
/**
 * Task 6 (Codex): the share named in a review link, as the server answered: ok, ended (the server's share_ended, or no
 * owner key here), or failed. A failed request is never read as an ended share.
 */
export async function openShare(grantId: string): Promise<ShareLookup<OpenedShare>> {
  const key = ownerKey(false);
  if (!key) return shareLookupOf({ noOwnerKey: true });
  try {
    const res = await fetch("/api/connector", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "draft", grant_id: grantId, owner_key: key }), credentials: "same-origin", cache: "no-store" });
    const body = await res.json().catch(() => null);
    return shareLookupOf<OpenedShare>({ status: res.status, body });
  } catch {
    return shareLookupOf({ thrown: true });
  }
}

/** The share whose review link this tab last opened: where Client objectives' continue link leads back to. */
export const ACTIVE_SHARE_KEY = "stratovell-active-share";
/** Kept per engagement: a tab that switches client doesn't carry this client's share across. */
const activeShareKey = () => tabMemoryKey(ACTIVE_SHARE_KEY, ACTIVE_ENGAGEMENT_ID);
export function rememberActiveShare(id: string | null) {
  try {
    if (id) window.sessionStorage.setItem(activeShareKey(), id);
    else window.sessionStorage.removeItem(activeShareKey());
  } catch {
    /* not kept */
  }
}
export function activeShare(): string | null {
  try {
    const id = window.sessionStorage.getItem(activeShareKey());
    return id && /^grant_[\w-]{1,40}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** What to tell Claude after sharing an update through the same connector. */
export const CONTINUE_PROMPT = "I shared an updated engagement in Stratovell. Please prepare the allocation proposal again with Stratovell.";
/**
 * Stops a share. Any answer from the server confirms it no longer exists for this browser (stopped now, or already gone),
 * so its waiting copies go and none is recorded again (finding 4). A failed request changes nothing here.
 */
export async function stopSharing(grantId: string): Promise<boolean> {
  const answer = await ownerCall<{ stopped: boolean }>({ action: "revoke", grant_id: grantId });
  if (answer) await endShare(outboxDeps(), grantId);
  return !!answer?.stopped;
}

/**
 * This browser's shares (refreshable). Empty when none, or when Use in Claude isn't available. Answers apply in the order
 * they were asked and never move a share's status backwards; a failed check keeps the last confirmed list and sets
 * `failed` (finding 3). A successful list ends here any share with waiting copies that it no longer includes (finding 4).
 */
export function useShares(enabled: boolean) {
  const [listing, setListing] = React.useState<Listing>({ seq: 0, shares: null, failed: false });
  const asked = React.useRef(0);
  const refresh = React.useCallback(() => {
    const seq = ++asked.current;
    // Not (yet) available: nothing is shown, and nothing counts as confirmed for a later failed check to keep.
    if (!enabled) return setListing(listingUnavailable(seq));
    const at = new Date();
    listShares()
      .catch(() => null)
      .then(async (shares) => {
        setListing((l) => listingAfter(l, { seq, shares }));
        if (shares) await pruneOutbox(outboxDeps(), shares, at);
      });
  }, [enabled]);
  React.useEffect(refresh, [refresh]);
  // A draft Claude returns, Claude's retrieval, or a share stopped in another tab, shows when the advisor comes back to
  // this page (final polish P2: focus, back-forward restore or the tab becoming visible; no timer).
  React.useEffect(() => {
    if (!enabled) return;
    return onReturn({ win: window, doc: document, refresh });
  }, [enabled, refresh]);
  return { ...sharesShown(listing, enabled), refresh };
}
