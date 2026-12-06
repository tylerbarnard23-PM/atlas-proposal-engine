"use client";

import * as React from "react";
import type { CopilotResult } from "@/copilot/agent";
import type { ShareView } from "@/server/connector/connector";
import type { ShareEngagement } from "@/copilot/connectorMask";
import type { ShareIndex } from "@/copilot/connectorInputs";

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

export const listShares = async () => (await ownerCall<{ shares: ShareView[] }>({ action: "list" }))?.shares ?? [];
export const shareDraft = async (grantId: string) => (await ownerCall<{ result: CopilotResult | null }>({ action: "draft", grant_id: grantId }))?.result ?? null;

/** One share as its review link opens it (null: stopped, expired, or not made from this browser). */
export interface OpenedShare {
  result: CopilotResult | null;
  engagement: ShareEngagement;
  expiresAt: string;
  /** Codex's review of 54743d3 (finding 1): the share's own labels, read from what was shared. */
  index?: ShareIndex;
}
export const openShare = async (grantId: string) => (await ownerCall<OpenedShare>({ action: "draft", grant_id: grantId })) ?? null;

/** Shares the updated engagement through an existing share (fresh consent on the advisor's page). */
export async function updateShare(grantId: string, body: Record<string, unknown>): Promise<{ ok: true } | { ok: false; error: string }> {
  const key = ownerKey(false);
  if (!key) return { ok: false, error: "This browser no longer holds the key for its shares." };
  try {
    const res = await fetch("/api/connector", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ ...body, action: "update", grant_id: grantId, owner_key: key }) });
    const data = (await res.json()) as { updated?: boolean; error?: string };
    return res.ok && data.updated ? { ok: true } : { ok: false, error: data.error ?? "That didn't work. Nothing was shared." };
  } catch {
    return { ok: false, error: "Stratovell couldn't be reached. Nothing was shared." };
  }
}

/** The share whose review link this tab last opened: where Client objectives' continue link leads back to. */
export const ACTIVE_SHARE_KEY = "stratovell-active-share";
export function rememberActiveShare(id: string | null) {
  try {
    if (id) window.sessionStorage.setItem(ACTIVE_SHARE_KEY, id);
    else window.sessionStorage.removeItem(ACTIVE_SHARE_KEY);
  } catch {
    /* not kept */
  }
}
export function activeShare(): string | null {
  try {
    const id = window.sessionStorage.getItem(ACTIVE_SHARE_KEY);
    return id && /^grant_[\w-]{1,40}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** What to tell Claude after sharing an update through the same connector. */
export const CONTINUE_PROMPT = "I shared an updated engagement in Stratovell. Please prepare the allocation proposal again with Stratovell.";
export const stopSharing = async (grantId: string) => !!(await ownerCall<{ stopped: boolean }>({ action: "revoke", grant_id: grantId }))?.stopped;

/** This browser's shares (refreshable). Empty when none, or when Use in Claude isn't available. */
export function useShares(enabled: boolean) {
  const [shares, setShares] = React.useState<ShareView[] | null>(null);
  const refresh = React.useCallback(() => {
    if (!enabled) return setShares([]);
    listShares()
      .then(setShares)
      .catch(() => setShares([]));
  }, [enabled]);
  React.useEffect(refresh, [refresh]);
  // A draft Claude returns, or a share stopped in another tab, shows when the advisor comes back to this page.
  React.useEffect(() => {
    if (!enabled) return;
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [enabled, refresh]);
  return { shares, refresh };
}
