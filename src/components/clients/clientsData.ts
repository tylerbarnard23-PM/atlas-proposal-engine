// The client list's browser access (docs/roadmap/MULTI_CLIENT_MANAGEMENT.md section 6). Everything here reads and writes
// browser storage directly, through the registry engine; nothing loads the workspace store, which would save a workspace.

import { ensureAdopted, firmSource, LAST_ENGAGEMENT_KEY, liveEntries, readOpened, readRegistry, renameEngagement, type EngagementEntry, type LockManagerLike, type Registry, type RegistryDeps } from "@/engines/engagements";
import { firmOfWorkspace, summarizeEngagement, type EngagementRow } from "@/engines/engagementSummary";
import type { AdvisorProfile } from "@/domain/types";
import { shareNamesClient } from "@/engines/engagementShares";
import type { ShareView } from "@/server/connector/connector";

export function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function browserLocks(): LockManagerLike | null {
  try {
    const l = (navigator as Navigator & { locks?: LockManagerLike }).locks;
    return l && typeof l.request === "function" ? l : null;
  } catch {
    return null;
  }
}

export const registryDeps = (storage: Storage): RegistryDeps => ({ storage, locks: browserLocks() });

export type ListLoad = { ok: true; registry: Registry; rows: EngagementRow[] } | { ok: false; error: string };

/** The registry (adopting the existing workspace first) and a row per live engagement. */
export function loadList(storage: Storage, now: Date): ListLoad {
  const adopted = ensureAdopted(storage, now);
  if (!adopted.ok) {
    const read = readRegistry(storage);
    if (!read.ok || !read.registry) return { ok: false, error: "This browser's list of clients couldn't be read, so it isn't shown and nothing in it was changed. Your clients' saved workspaces are untouched." };
  }
  const read = readRegistry(storage);
  if (!read.ok || !read.registry) return { ok: false, error: "This browser's list of clients couldn't be read, so it isn't shown and nothing in it was changed." };
  const opened = readOpened(storage);
  const rows = liveEntries(read.registry).map((e) => {
    let raw: string | null = null;
    try {
      raw = storage.getItem(e.key);
    } catch {
      raw = null;
    }
    return summarizeEngagement(e, raw, { now, lastOpenedAt: opened[e.id] ?? null });
  });
  return { ok: true, registry: read.registry, rows: rows.filter((r) => r.condition !== "deleted") };
}

/**
 * The engagement a new client copies its firm settings from (firmSource): the one opened last, else the newest, the
 * first in that order with the advisor's own firm winning over the fictional sample firm (task 6).
 */
export function firmSourceEntry(storage: Storage, reg: Registry): EngagementEntry | null {
  let last: string | null = null;
  try {
    last = storage.getItem(LAST_ENGAGEMENT_KEY);
  } catch {
    last = null;
  }
  return firmSource(reg, (k) => firmOfWorkspace(storage.getItem(k)), last);
}

/** The workspace text a new engagement copies its firm settings from (firmSourceEntry). */
export function firmSourceText(storage: Storage, reg: Registry): string | null {
  const entry = firmSourceEntry(storage, reg);
  if (!entry) return null;
  try {
    return storage.getItem(entry.key);
  } catch {
    return null;
  }
}

/** Task 6: the allow-listed advisor and firm fields a new client (created or restored) keeps; null: none to keep. */
export function newClientAdvisor(storage: Storage, reg: Registry): AdvisorProfile | null {
  return firmOfWorkspace(firmSourceText(storage, reg));
}

/** Fix round 1: the firm the clients home names, read exactly as a new client would copy it (null: none). */
export function clientsFirmName(storage: Storage, reg: Registry): string | null {
  return newClientAdvisor(storage, reg)?.firmName.trim() || null;
}

/** Shares Claude can still read (not expired), excluding the fictional sample's. */
export const activeShares = (shares: ShareView[], now: Date) => shares.filter((s) => !s.engagement.fromSample && new Date(s.expiresAt) > now);

/** The active shares made from this client (their client IDs may be masked per share). */
export const sharesForClient = (shares: ShareView[], clientId: string, now: Date) =>
  activeShares(shares, now).filter((s) => shareNamesClient({ clientId: s.engagement.clientId, shareSalt: s.engagement.shareSalt }, clientId));

/** About how much of this origin's storage the saved workspaces use (UTF-16, two bytes a character). */
export function storageUsedBytes(storage: Storage): number {
  let n = 0;
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k) n += (k.length + (storage.getItem(k)?.length ?? 0)) * 2;
    }
  } catch {
    return 0;
  }
  return n;
}

export function downloadText(text: string, fileName: string): boolean {
  try {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

/**
 * UI polish PR 7: after a restore from Settings, the engagement this tab shows takes the backup's name in the client
 * list. Nothing to apply without a name or without a client list. The restore itself stands either way; a failure is
 * reported in words the restore message can end with.
 */
export async function applyRestoredListName(deps: RegistryDeps, engagementId: string | null, name: string | null): Promise<{ ok: boolean; note: string }> {
  const label = name?.trim();
  if (!label || !engagementId) return { ok: true, note: "" };
  const r = await renameEngagement(deps, engagementId, label);
  return r.ok
    ? { ok: true, note: ` Its name in your client list is ${label}.` }
    : { ok: false, note: ` Its name in your client list couldn't be changed to ${label}, so rename it from your client list.` };
}

/** The advisor's own name for an engagement in the client list, or null (none, no list, or it can't be read). */
export function currentListName(storage: Storage | null, engagementId: string | null): string | null {
  if (!storage || !engagementId) return null;
  const read = readRegistry(storage);
  return (read.ok && read.registry?.entries.find((e) => e.id === engagementId && !e.deletedAt)?.label) || null;
}
