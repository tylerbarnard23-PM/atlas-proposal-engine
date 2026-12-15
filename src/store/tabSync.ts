// #127: two Stratovell tabs, one saved workspace. The workspace is saved whole, so a tab must never write over a save
// it hasn't seen (docs/roadmap/CROSS_TAB_WORKSPACE.md). The rules, each with a test (tests/tabSync.test.ts):
//   - A tab remembers the exact saved text it last read or wrote.
//   - Before every store action, a tab whose saved copy has changed adopts it first, so the action applies on top of
//     the other tab's change (`freshen`).
//   - A write goes ahead only if the saved copy is still the text this tab last read or wrote. Otherwise it is refused,
//     the tab adopts the latest save, and the advisor is told that the last change here wasn't saved.
//   - A save from a newer store version is never written over: this tab stops saving and asks for a reload.
//   - Adopting a save writes nothing back, so two tabs never echo each other.
//   - The review of 0a074fe: the check and the write are one coordinated operation per workspace. Every write to the
//     saved copy (a store save, a backup restore and its rollback) runs inside a Web Lock named for the workspace's key,
//     which every same-origin tab shares, so no other Stratovell tab can read or write that copy between the check and
//     the write. Without Web Locks, the same compare-and-write runs at once.
// Nothing is added to what is saved: the envelope stays `{ state, version }`.

import type { PersistStorage, StorageValue } from "zustand/middleware";
import { isDeletedMarker, workspaceLockName } from "@/engines/engagements";
import { checkSavedEnvelope, UnreadableWorkspaceError } from "@/store/workspaceLoad";

export interface StorageArea {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The Web Locks API (`navigator.locks`), or a stand-in in tests: one exclusive lock per name, granted in order. */
export interface LockManagerLike {
  request<T>(name: string, callback: () => T | Promise<T>): Promise<T>;
}

/** Why a coordinated replacement of the saved copy (a backup restore) didn't happen, or was undone. */
export type ReplaceOutcome =
  | { ok: true }
  | {
      ok: false;
      /**
       * newer: the saved copy is from a newer version. refused: another tab saved since this tab last read it.
       * failed: the browser refused the write, or applying it failed and it was rolled back. kept: applying it failed and
       * another writer had saved meanwhile, so that save was kept rather than rolled back over. changed: the workspace
       * this tab shows is no longer the one the advisor confirmed replacing.
       * deleted: the engagement was deleted in this browser (its key holds the deleted marker).
       */
      why: "newer" | "refused" | "failed" | "kept" | "changed" | "deleted";
      error?: string;
    };

/**
 * How a save of this tab's workspace ended (the review of d18b736). refused: another tab saved first, and this tab now
 * shows that save. dropped: this tab adopted another tab's save, or a restore, before it landed. newer: a newer version
 * saved this workspace. failed: the browser refused the write, or there is no storage. deleted: this tab's engagement
 * was deleted in this browser, or isn't in it (multiple clients, section 4.7): nothing is ever written for it again.
 */
export type SaveOutcome = { ok: true } | { ok: false; why: "refused" | "dropped" | "newer" | "failed" | "deleted"; error?: string };

/** The saves made after `TabSync.mark()`; `settled` waits for them. */
export interface SaveMark {
  saves: Promise<SaveOutcome>[];
}

/** What this tab tells the advisor after another tab's save. */
export type TabSyncNotice =
  /** This tab now shows changes saved in another tab. */
  | { kind: "updated"; at: string }
  /** Another tab saved first, so this tab's last change wasn't saved; this tab now shows the latest save. */
  | { kind: "refused"; at: string }
  /** A newer version of Stratovell saved this workspace; this tab saves nothing until it is reloaded. */
  | { kind: "newer"; at: string; version: number }
  /** This tab's engagement was deleted in this browser, or isn't in it: nothing here is saved. */
  | { kind: "deleted"; at: string };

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
  /** Records text this tab wrote to the saved copy directly, so it counts as this tab's own. */
  adopt(raw: string | null): void;
  /**
   * Replaces the saved copy with `text` and runs `apply`, as one coordinated operation (a backup restore). Refused,
   * writing nothing, over a newer version or a save this tab hasn't seen. If `apply` throws, `undo` runs and the
   * previous copy is written back, only if the saved copy is still `text`; otherwise the other save is kept and adopted.
   * `stillShown`, checked inside the operation before anything is written, refuses it ("changed") when the workspace
   * this tab shows is no longer the one the advisor confirmed. A replacement that succeeds drops every save this tab
   * queued before it: they were made on the workspace it replaced.
   */
  replace(text: string | (() => string), apply: () => void, undo: () => void, stillShown?: () => boolean): Promise<ReplaceOutcome>;
  /** The lock name every write to this workspace's saved copy runs under. */
  lockName: string;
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
  /** Starts collecting the saves this tab makes from now on (e.g. before an action a full page load follows). */
  mark(): SaveMark;
  /**
   * Waits until every save made since `mark` has landed or been refused, and reports the first that didn't land. When
   * none was made, the saved copy must already be `expected()` (what persist would save for the workspace shown).
   */
  settled(mark: SaveMark, expected?: () => string): Promise<SaveOutcome>;
  /** Stops collecting saves for `mark` (idempotent): every caller of `mark` releases it on every exit. */
  release(mark: SaveMark): void;
  /**
   * True once this tab couldn't open its saved workspace (unreadable text, or the store's upgrade of it failed). From
   * then on nothing is written to that key, by a save, a restore or a removal, and no other tab's save is adopted: the
   * saved text stays exactly as it was until a reload tries again (docs/roadmap/RELEASE_READINESS.md).
   */
  loadFailed(): boolean;
  /** Records that the store couldn't open the saved workspace (e.g. its upgrade threw): every write is refused. */
  fail(): void;
  /**
   * Shows the saved copy again after this tab's own save failed, so the state it couldn't save is never written later
   * (Codex's review of 5f31828). Not counted as another tab's save, and no notice is shown.
   */
  revert(): void;
}

export function createTabSync<S>(opts: {
  key: string;
  version: number;
  area: () => StorageArea | undefined;
  /** The browser's Web Locks (the window's `navigator.locks`); none means each write runs at once. */
  locks?: () => LockManagerLike | undefined;
  now?: () => Date;
  /**
   * Multiple clients: an engagement's key is never created by a save. False for a tab bound to an engagement, so a tab
   * whose engagement is missing (another browser's link, or deleted) saves nothing. True for today's single workspace.
   */
  seedWhenMissing?: boolean;
  /** Throws when a parsed save can't be opened (the launch review); by default, the `{ state, version }` envelope. */
  check?: (value: unknown) => void;
}): TabSync<S> {
  const check = opts.check ?? checkSavedEnvelope;
  const now = opts.now ?? (() => new Date());
  const lockName = workspaceLockName(opts.key);
  const seedWhenMissing = opts.seedWhenMissing ?? true;
  /** Set once this tab finds its engagement deleted or missing; it never saves again. */
  let deleted = false;
  /** Set once this tab couldn't open its saved workspace; it never writes that key again (until a reload). */
  let failed = false;
  const notSaved = (): SaveOutcome => ({ ok: false, why: "failed", error: "this workspace couldn't be opened, so nothing is saved over it" });
  /** Bumped whenever this tab adopts another tab's save: a save queued before it carries discarded state. */
  let epoch = 0;
  /** This tab's saves waiting for the lock, and how many of them carry the advisor's own changes. */
  let waiting = 0;
  let waitingByAdvisor = 0;
  /** True while a coordinated replacement runs: it writes the saved copy itself, so saves it triggers are skipped. */
  let replacing = false;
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
  const marks = new Set<SaveMark>();
  const noted = (p: Promise<SaveOutcome>) => marks.forEach((m) => m.saves.push(p));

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
  /** Runs `op` as one coordinated operation on this workspace's saved copy: inside its Web Lock, or at once without one. */
  const coordinated = <T>(op: () => T): T | Promise<T> => {
    let lm: LockManagerLike | undefined;
    try {
      lm = opts.locks?.();
    } catch {
      lm = undefined;
    }
    return lm ? lm.request(lockName, op) : op();
  };
  const show = (n: TabSyncNotice | null) => {
    // A refusal or a newer version stays on screen until dismissed; a later routine update doesn't hide it.
    if (n?.kind === "updated" && current && current.kind !== "updated") return;
    current = n;
    listeners.forEach((cb) => cb());
  };
  /** True (and the notice shown) when the saved copy says this engagement is deleted, or it's missing and mustn't be seeded. */
  const isGone = (raw: string | null | undefined): boolean => {
    if (deleted) return true;
    if (raw === undefined) return false;
    if (!isDeletedMarker(raw) && !(raw === null && !seedWhenMissing)) return false;
    deleted = true;
    show({ kind: "deleted", at: now().toISOString() });
    return true;
  };
  const isNewer = (raw: string | null | undefined): boolean => {
    if (raw == null || isDeletedMarker(raw)) return false;
    const v = savedVersionOf(raw);
    if (v == null || v <= opts.version) return false;
    newer = v;
    show({ kind: "newer", at: now().toISOString(), version: v });
    return true;
  };

  /** Adopts the saved copy (unless it is from a newer version); `why` is the notice to show. */
  const adoptLatest = (why: "updated" | "refused") => {
    if (failed || isNewer(read())) return;
    if (!rehydrate) return;
    epoch += 1;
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
      let raw: string | null;
      try {
        raw = area()?.getItem(name) ?? null;
      } catch (err) {
        failed = true;
        throw new UnreadableWorkspaceError((err as Error)?.message ?? "the browser refused to read it");
      }
      lastKnown = raw;
      if (isGone(raw)) return null;
      if (raw == null) return null;
      // An unreadable save is a loading failure, never replaced with defaults or the sample (the launch review).
      let value: unknown;
      try {
        value = JSON.parse(raw);
        check(value);
      } catch (err) {
        failed = true;
        throw err instanceof UnreadableWorkspaceError ? err : new UnreadableWorkspaceError((err as Error)?.message ?? "not JSON");
      }
      isNewer(raw);
      return value as StorageValue<S>;
    },
    setItem: (name, value) => {
      if (failed) {
        noted(Promise.resolve(notSaved()));
        return;
      }
      if (replacing) return; // the replacement writes the saved copy itself, and reports its own outcome
      if (!area()) {
        noted(Promise.resolve({ ok: false, why: "failed", error: "this browser has no storage for Stratovell" }));
        return;
      }
      if (deleted) {
        noted(Promise.resolve({ ok: false, why: "deleted" }));
        return;
      }
      if (newer != null) {
        noted(Promise.resolve({ ok: false, why: "newer" }));
        show({ kind: "newer", at: now().toISOString(), version: newer });
        return;
      }
      const text = JSON.stringify(value);
      const made = epoch;
      const byAdvisor = !background;
      waiting += 1;
      if (byAdvisor) waitingByAdvisor += 1;
      const done = () => {
        waiting -= 1;
        if (byAdvisor) waitingByAdvisor -= 1;
      };
      // The check and the write, as one coordinated operation. This tab's saves land in the order they were made, so
      // what it last read or wrote is the save each one was made on, unless another tab's save came between.
      let outcome: SaveOutcome = { ok: false, why: "failed" };
      const land = () => {
        try {
          const s = area();
          if (!s) return;
          if (failed) return void (outcome = notSaved());
          // This tab adopted another tab's save after this one was made: its state was discarded (already reported).
          if (made !== epoch) return void (outcome = { ok: false, why: "dropped" });
          const saved = s.getItem(name);
          if (isGone(saved)) return void (outcome = { ok: false, why: "deleted" });
          if (isNewer(saved)) return void (outcome = { ok: false, why: "newer" });
          if (lastKnown !== undefined && saved !== lastKnown) {
            // Another tab saved since this tab last read or wrote: never write over it. A refused background save of
            // derived data lost nothing the advisor did, so it is reported as a routine update.
            outcome = { ok: false, why: "refused" };
            adoptLatest(byAdvisor ? "refused" : "updated");
            return;
          }
          try {
            s.setItem(name, text);
          } catch (err) {
            outcome = { ok: false, why: "failed", error: (err as Error).message };
            throw err;
          }
          lastKnown = text;
          outcome = { ok: true };
        } finally {
          done();
        }
      };
      let result: void | Promise<void>;
      try {
        result = coordinated(land);
      } catch (err) {
        noted(Promise.resolve(outcome));
        throw err;
      }
      noted(Promise.resolve(result).then(() => outcome, () => outcome));
      return result;
    },
    removeItem: (name) => {
      if (failed) return;
      area()?.removeItem(name);
      lastKnown = null;
    },
  };

  const freshen = (): boolean => {
    if (failed || adopting || replacing || lastKnown === undefined || newer != null || deleted) return false;
    const raw = read();
    if (raw === undefined || raw === lastKnown) return false;
    if (isGone(raw)) return false;
    // Changes this tab made that are still waiting to be saved are discarded by adopting: they weren't saved.
    adoptLatest(waitingByAdvisor > 0 ? "refused" : "updated");
    return true;
  };

  const replace = (textOf: string | (() => string), apply: () => void, undo: () => void, stillShown?: () => boolean): Promise<ReplaceOutcome> => {
    // The workspace the advisor chose to replace: adopting another tab's save while this waits for the lock changes it.
    const made = epoch;
    const op = (): ReplaceOutcome => {
      if (failed) return notSaved() as ReplaceOutcome;
      const s = area();
      replacing = true;
      try {
        if (!s) {
          if (stillShown && !stillShown()) return { ok: false, why: "changed" };
          try {
            apply();
            return { ok: true };
          } catch (err) {
            try {
              undo();
            } catch {
              /* nothing more to undo */
            }
            return { ok: false, why: "failed", error: (err as Error).message };
          }
        }
        const before = s.getItem(opts.key);
        if (isGone(before)) return { ok: false, why: "deleted" };
        if (isNewer(before)) return { ok: false, why: "newer" };
        const changed = lastKnown !== undefined && before !== lastKnown;
        if (changed || made !== epoch) {
          // Another tab saved since the advisor chose to restore: keep that save, show it, and let them restore again.
          replacing = false;
          if (changed) adoptLatest("updated");
          return { ok: false, why: "refused" };
        }
        // The advisor confirmed replacing the workspace on screen when the preview was made; this tab has changed since.
        if (stillShown && !stillShown()) return { ok: false, why: "changed" };
        // Made now, inside the operation, from the workspace this tab shows as it runs: what is saved is what is shown.
        let text: string;
        try {
          text = typeof textOf === "function" ? textOf() : textOf;
          s.setItem(opts.key, text);
        } catch (err) {
          return { ok: false, why: "failed", error: (err as Error).message };
        }
        lastKnown = text;
        try {
          apply();
          // Saves this tab queued before the restore carry the workspace it replaced: drop them, so none lands over it.
          epoch += 1;
          return { ok: true };
        } catch (err) {
          // Rollback, inside the same coordinated operation, and only over this replacement's own text.
          try {
            undo();
          } catch {
            /* the saved copy is handled below */
          }
          const nowSaved = s.getItem(opts.key);
          if (nowSaved !== text) {
            // Another writer (a tab on a build without the lock) saved meanwhile: keep that save and show it.
            replacing = false;
            adoptLatest("refused");
            return { ok: false, why: "kept", error: (err as Error).message };
          }
          try {
            if (before === null) s.removeItem(opts.key);
            else s.setItem(opts.key, before);
            lastKnown = before;
          } catch {
            /* the in-memory workspace is restored; the saved copy keeps the replacement */
          }
          return { ok: false, why: "failed", error: (err as Error).message };
        }
      } finally {
        replacing = false;
      }
    };
    try {
      return Promise.resolve(coordinated(op));
    } catch (err) {
      return Promise.resolve({ ok: false, why: "failed", error: (err as Error).message });
    }
  };

  return {
    storage,
    freshen,
    adopt: (raw) => {
      lastKnown = raw;
    },
    replace,
    lockName,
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
    loadFailed: () => failed,
    fail: () => {
      failed = true;
    },
    mark: () => {
      const m: SaveMark = { saves: [] };
      marks.add(m);
      return m;
    },
    release: (m) => {
      marks.delete(m);
    },
    revert: () => {
      if (failed || !rehydrate || deleted || isNewer(read())) return;
      epoch += 1; // a save still queued from the discarded state is dropped
      adopting = true;
      try {
        rehydrate();
      } finally {
        adopting = false;
      }
    },
    settled: async (m, expected) => {
      try {
        // Saves made while waiting count too: wait until no more are added.
        for (let seen = -1; seen !== m.saves.length; ) {
          seen = m.saves.length;
          await Promise.all(m.saves);
        }
      } finally {
        marks.delete(m);
      }
      for (const p of m.saves) {
        const r = await p;
        if (!r.ok) return r;
      }
      if (m.saves.length > 0 || !expected) return { ok: true };
      const raw = read();
      return raw !== undefined && raw === expected() ? { ok: true } : { ok: false, why: "failed", error: "the workspace shown isn't the one saved" };
    },
  };
}

/**
 * Wraps every action a store creator returns so it first adopts another tab's save. Actions named in `checkedInstead`
 * are left alone: they check the saved copy themselves, inside one coordinated operation, and refuse rather than adopt.
 */
export function freshBeforeActions<T extends object>(result: T, freshen: () => unknown, checkedInstead: readonly string[] = []): T {
  const out = { ...result } as Record<string, unknown>;
  for (const [name, value] of Object.entries(result)) {
    if (typeof value !== "function" || checkedInstead.includes(name)) continue;
    const action = value as (...args: unknown[]) => unknown;
    out[name] = (...args: unknown[]) => {
      freshen();
      return action(...args);
    };
  }
  return out as T;
}
