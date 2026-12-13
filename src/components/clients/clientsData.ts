// The client list's browser access (docs/roadmap/MULTI_CLIENT_MANAGEMENT.md section 6). Everything here reads and writes
// browser storage directly, through the registry engine; nothing loads the workspace store, which would save a workspace.

import { ensureAdopted, LAST_ENGAGEMENT_KEY, liveEntries, readOpened, readRegistry, type LockManagerLike, type Registry, type RegistryDeps } from "@/engines/engagements";
import { summarizeEngagement, type EngagementRow } from "@/engines/engagementSummary";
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

/** The workspace text a new engagement copies its firm settings from: the one opened last, else the newest. */
export function firmSourceText(storage: Storage, reg: Registry): string | null {
  const live = liveEntries(reg);
  let last: string | null = null;
  try {
    last = storage.getItem(LAST_ENGAGEMENT_KEY);
  } catch {
    last = null;
  }
  const entry = live.find((e) => e.id === last) ?? live[0];
  if (!entry) return null;
  try {
    return storage.getItem(entry.key);
  } catch {
    return null;
  }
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
