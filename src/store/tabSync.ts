// #127: two Stratovell tabs, one saved workspace. The workspace is saved whole, so a tab must never write over a save
// it hasn't seen (docs/roadmap/CROSS_TAB_WORKSPACE.md). The rules, each with a test (tests/tabSync.test.ts):
//   - A tab remembers the exact saved text it last read or wrote.
//   - Before every store action, a tab whose saved copy has changed adopts it first, so the action applies on top of
//     the other tab's change (`freshen`).
//   - A write goes ahead only if the saved copy is still the text this tab last read or wrote. Otherwise it is refused,
//     the tab adopts the latest save, and the advisor is told that the last change here wasn't saved.
//   - A save from a newer store version is never written over: this tab stops saving and asks for a reload.
//   - Adopting a save writes nothing back, so two tabs never echo each other.
// Nothing is added to what is saved: the envelope stays `{ state, version }`.

import type { PersistStorage, StorageValue } from "zustand/middleware";

export interface StorageArea {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** What this tab tells the advisor after another tab's save. */
export type TabSyncNotice =
  /** This tab now shows changes saved in another tab. */
  | { kind: "updated"; at: string }
  /** Another tab saved first, so this tab's last change wasn't saved; this tab now shows the latest save. */
  | { kind: "refused"; at: string }
  /** A newer version of Stratovell saved this workspace; this tab saves nothing until it is reloaded. */
  | { kind: "newer"; at: string; version: number };

/** The store version a saved text was written with, read without parsing the whole workspace when possible. */
export function savedVersionOf(raw: string): number | null {
  const tail = /"version":(\d+)\}\s*$/.exec(raw.slice(-40));
  if (tail) return Number(tail[1]);
  try {
    const v = (JSON.parse(raw) as { version?: unknown })?.version;
    return typeof v === "number" ? v : null;
  } catch {
    return null;
  }
}

export interface TabSync<S> {
  /** The storage persist saves through. */
  storage: PersistStorage<S>;
  /** Adopts another tab's save if there is one; true when it did. Called before every store action. */
  freshen(): boolean;
  /** Records text this tab wrote to the saved copy directly (restore), so it counts as this tab's own. */
  adopt(raw: string | null): void;
  /** Runs a save of derived data (re-derived checks): if it is refused, the advisor isn't told a change was lost. */
  inBackground(save: () => void): void;
  /** Connects the store's rehydrate (called once, after the store exists). */
  connect(rehydrate: () => void): void;
  /** True while this tab is adopting another tab's save (hydration must not write it back). */
  refreshing(): boolean;
  /** Listens to the window for other tabs' saves. Returns the cleanup. */
  listen(win: Window): () => void;
  /** The current notice, for the banner. */
  notice(): TabSyncNotice | null;
  dismiss(): void;
  subscribe(cb: () => void): () => void;
  /** Counts the saves this tab has adopted from other tabs (per-visit state such as Undo resets when it changes). */
  adoptions(): number;
}

export function createTabSync<S>(opts: { key: string; version: number; area: () => StorageArea | undefined; now?: () => Date }): TabSync<S> {
  const now = opts.now ?? (() => new Date());
  /** The saved text this tab last read or wrote; undefined until the first read. */
  let lastKnown: string | null | undefined;
  /** The newer store version that stopped this tab saving. */
  let newer: number | null = null;
  let rehydrate: (() => void) | null = null;
  let adopting = false;
  /** True while a background save of derived data runs: refusing it loses nothing the advisor did. */
  let background = false;
  let adopted = 0;
  let current: TabSyncNotice | null = null;
  const listeners = new Set<() => void>();

  const area = (): StorageArea | undefined => {
    try {
      return opts.area();
    } catch {
      return undefined;
    }
  };
  const read = (): string | null | undefined => {
    try {
      return area()?.getItem(opts.key) ?? null;
    } catch {
      return undefined;
    }
  };
  const show = (n: TabSyncNotice | null) => {
    // A refusal or a newer version stays on screen until dismissed; a later routine update doesn't hide it.
    if (n?.kind === "updated" && current && current.kind !== "updated") return;
    current = n;
    listeners.forEach((cb) => cb());
  };
  const isNewer = (raw: string | null | undefined): boolean => {
    if (raw == null) return false;
    const v = savedVersionOf(raw);
    if (v == null || v <= opts.version) return false;
    newer = v;
    show({ kind: "newer", at: now().toISOString(), version: v });
    return true;
  };

  /** Adopts the saved copy (unless it is from a newer version); `why` is the notice to show. */
  const adoptLatest = (why: "updated" | "refused") => {
    if (isNewer(read())) return;
    if (!rehydrate) return;
    adopting = true;
    try {
      rehydrate();
    } finally {
      adopting = false;
    }
    adopted += 1;
    show({ kind: why, at: now().toISOString() });
  };

  const storage: PersistStorage<S> = {
    getItem: (name) => {
      const raw = area()?.getItem(name) ?? null;
      lastKnown = raw;
      if (raw == null) return null;
      isNewer(raw);
      return JSON.parse(raw) as StorageValue<S>;
    },
    setItem: (name, value) => {
      const s = area();
      if (!s) return;
      if (newer != null) {
        show({ kind: "newer", at: now().toISOString(), version: newer });
        return;
      }
      const saved = s.getItem(name);
      if (lastKnown !== undefined && saved !== lastKnown) {
        // Another tab saved since this tab last read or wrote: never write over it. A refused background save of
        // derived data lost nothing the advisor did, so it is reported as a routine update.
        adoptLatest(background ? "updated" : "refused");
        return;
      }
      const text = JSON.stringify(value);
      s.setItem(name, text);
      lastKnown = text;
    },
    removeItem: (name) => {
      area()?.removeItem(name);
      lastKnown = null;
    },
  };

  const freshen = (): boolean => {
    if (adopting || lastKnown === undefined || newer != null) return false;
    const raw = read();
    if (raw === undefined || raw === lastKnown) return false;
    adoptLatest("updated");
    return true;
  };

  return {
    storage,
    freshen,
    adopt: (raw) => {
      lastKnown = raw;
    },
    inBackground: (save) => {
      background = true;
      try {
        save();
      } finally {
        background = false;
      }
    },
    connect: (fn) => {
      rehydrate = fn;
    },
    refreshing: () => adopting,
    listen: (win) => {
      const onStorage = (e: StorageEvent) => {
        let ours = e.key === opts.key || e.key === null;
        try {
          ours = ours && (e.storageArea == null || e.storageArea === win.localStorage);
        } catch {
          /* storage blocked: keep the key check */
        }
        if (ours) freshen();
      };
      const onVisible = () => {
        if (win.document?.visibilityState !== "hidden") freshen();
      };
      const onShow = () => freshen();
      win.addEventListener("storage", onStorage);
      win.addEventListener("focus", onShow);
      win.addEventListener("pageshow", onShow);
      win.document?.addEventListener("visibilitychange", onVisible);
      return () => {
        win.removeEventListener("storage", onStorage);
        win.removeEventListener("focus", onShow);
        win.removeEventListener("pageshow", onShow);
        win.document?.removeEventListener("visibilitychange", onVisible);
      };
    },
    notice: () => current,
    dismiss: () => show(null),
    subscribe: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    adoptions: () => adopted,
  };
}

/** Wraps every action a store creator returns so it first adopts another tab's save. */
export function freshBeforeActions<T extends object>(result: T, freshen: () => unknown): T {
  const out = { ...result } as Record<string, unknown>;
  for (const [name, value] of Object.entries(result)) {
    if (typeof value !== "function") continue;
    const action = value as (...args: unknown[]) => unknown;
    out[name] = (...args: unknown[]) => {
      freshen();
      return action(...args);
    };
  }
  return out as T;
}
