// Launch blocker (owner, 15 Dec): when this tab's saved workspace can't be read or upgraded, the app reports it here
// instead of waiting for ever, and the advisor can download the browser's original text. docs/roadmap/
// RELEASE_READINESS.md, "Workspace loading failure". Kept apart from the store so the failure never goes through a
// store save: nothing is written after a failed load (src/store/tabSync.ts refuses every write).

/** Why this tab's workspace didn't open. */
export interface WorkspaceLoadFailure {
  /** The storage key the tab tried to open. */
  key: string;
  /** The browser's message, for support; never shown as the explanation. */
  detail: string;
  at: string;
}

/** Thrown by the storage reader when the saved text isn't a workspace this app can open. */
export class UnreadableWorkspaceError extends Error {
  constructor(detail: string) {
    super(`The saved workspace couldn't be read (${detail}).`);
    this.name = "UnreadableWorkspaceError";
  }
}

let failure: WorkspaceLoadFailure | null = null;
const listeners = new Set<() => void>();

export function markWorkspaceLoadFailed(key: string, err: unknown, now: Date = new Date()): void {
  if (failure) return;
  const detail = err instanceof Error ? err.message : err === undefined ? "unknown error" : String(err);
  failure = { key, detail, at: now.toISOString() };
  listeners.forEach((cb) => cb());
}

export function workspaceLoadFailure(): WorkspaceLoadFailure | null {
  return failure;
}

export function subscribeWorkspaceLoad(cb: () => void): () => void {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}

/** The envelope persist writes, `{ state, version }` with an object state; anything else can't be opened. */
export function checkSavedEnvelope(value: unknown): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new UnreadableWorkspaceError("not a saved workspace");
  const { state, version } = value as { state?: unknown; version?: unknown };
  if (typeof version !== "number") throw new UnreadableWorkspaceError("no version");
  if (!state || typeof state !== "object" || Array.isArray(state)) throw new UnreadableWorkspaceError("no workspace in it");
}

/**
 * A saved Stratovell workspace: the envelope, holding the whole workspace (every build saves its client). Anything else
 * can't be opened, and is never replaced with defaults or the sample.
 */
export function checkSavedWorkspace(value: unknown): void {
  checkSavedEnvelope(value);
  const state = (value as { state: object }).state;
  const client = (state as { client?: unknown }).client;
  if (!client || typeof client !== "object" || Array.isArray(client)) throw new UnreadableWorkspaceError("no client in it");
}

/**
 * True when this browser holds a saved workspace under `key` that the app can't open (not a deleted engagement's
 * marker). The clients list says so and offers the download, rather than looking empty.
 */
export function hasUnreadableWorkspace(storage: Pick<ReadableStorage, "getItem">, key = "atlas-proposal-engine"): boolean {
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return false;
  }
  if (raw == null) return false;
  try {
    const value = JSON.parse(raw) as { stratovellDeleted?: unknown };
    if (value && typeof value === "object" && "stratovellDeleted" in value) return false;
    checkSavedWorkspace(value);
    return false;
  } catch {
    return true;
  }
}

/** Every key this app keeps in the browser. */
export function isStratovellKey(key: string): boolean {
  return key.startsWith("atlas-proposal-engine") || key.startsWith("stratovell");
}

interface ReadableStorage {
  readonly length: number;
  key(i: number): string | null;
  getItem(key: string): string | null;
}

/** Starts the download of savedDataExport in this browser; returns a problem to show, or null. */
export function downloadSavedData(): string | null {
  try {
    const { filename, text } = savedDataExport(window.localStorage);
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return null;
  } catch (err) {
    return `This browser didn't let Stratovell read its saved data (${(err as Error)?.message ?? "unknown error"}).`;
  }
}

/**
 * Download saved data: the browser's original text for every Stratovell key, exactly as stored, in a dated wrapper.
 * Nothing is parsed, upgraded or removed. (The static fallback in src/app/layout.tsx writes the same format.)
 */
export function savedDataExport(storage: ReadableStorage, now: Date = new Date()): { filename: string; text: string } {
  const items: Record<string, string> = {};
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k == null || !isStratovellKey(k)) continue;
    const v = storage.getItem(k);
    if (v != null) items[k] = v;
  }
  const text = JSON.stringify({ format: "stratovell-saved-browser-data", exportedAt: now.toISOString(), items }, null, 2);
  return { filename: `stratovell-saved-data-${now.toISOString().slice(0, 10)}.json`, text };
}
