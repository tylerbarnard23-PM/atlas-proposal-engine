"use client";

import * as React from "react";
import type { CopilotResult } from "@/copilot/agent";
import type { ShareView } from "@/server/connector/connector";
import type { AgentContext } from "@/copilot/context";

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
  engagement: AgentContext & { fromSample?: boolean };
  expiresAt: string;
}
export const openShare = async (grantId: string) => (await ownerCall<OpenedShare>({ action: "draft", grant_id: grantId })) ?? null;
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
  return { shares, refresh };
}
