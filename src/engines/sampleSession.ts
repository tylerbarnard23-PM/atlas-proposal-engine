// #123: "Try a sample proposal" without losing anyone's work. The engagement a browser holds is the store's saved
// text under one localStorage key. Opening the fictional sample first parks that text, unchanged, under its own key;
// returning puts it back byte for byte. The store's own persistence, migration and actions are untouched: this
// module only moves the saved text, and the page reloads so the store reads it.
//
// Rules (each one has a test):
//   - The parked copy is written and read back before anything is replaced. If either step fails, nothing changes.
//   - An existing parked copy is never overwritten: opening the sample again while one is parked is refused, unless
//     this browser is already in the sample, which simply continues it. A saved workspace that already holds the
//     sample isn't parked either: the sample continues as it is.
//   - Leaving the sample restores the parked engagement. If the workspace no longer holds the sample (the advisor
//     restored a backup or started a client meanwhile), it is never replaced without an explicit choice.
//   - Nothing leaves this browser.

/** The store's saved workspace (src/store/useStore.ts STORAGE_KEY). */
export const WORKSPACE_KEY = "atlas-proposal-engine";
/** The engagement parked while the sample is open. */
export const PARKED_KEY = "stratovell-parked-workspace";
/** Marks this browser as being in the sample, with what was parked. */
export const SAMPLE_FLAG_KEY = "stratovell-sample-session";
/** The fictional sample's client (src/data/seedClient.ts). */
export const SAMPLE_CLIENT_ID = "cli_blackwell";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** What a saved workspace text says about its client, without trusting it. */
function clientOf(text: string | null): { id: string | null; name: string | null } | null {
  if (text == null) return null;
  try {
    const client = (JSON.parse(text) as { state?: { client?: { id?: unknown; fullName?: unknown; preferredName?: unknown } } })?.state?.client;
    const name = typeof client?.preferredName === "string" && client.preferredName.trim() ? client.preferredName : typeof client?.fullName === "string" ? client.fullName : null;
    return { id: typeof client?.id === "string" ? client.id : null, name: name?.trim() || null };
  } catch {
    return { id: null, name: null };
  }
}

export interface WorkspaceSummary {
  /** A workspace is saved in this browser (the sample included). */
  saved: boolean;
  /** The client the saved workspace holds, if it can be read. */
  clientName: string | null;
  /** The saved workspace is the fictional sample's client (or nothing is saved yet). */
  holdsSample: boolean;
  /** This browser is in the sample (opened with Try a sample proposal). */
  inSample: boolean;
  /** The engagement parked while the sample is open, if any. */
  parked: { clientName: string | null; parkedAt: string | null } | null;
}

export function workspaceSummary(storage: StorageLike): WorkspaceSummary {
  const current = storage.getItem(WORKSPACE_KEY);
  const c = clientOf(current);
  const parkedText = storage.getItem(PARKED_KEY);
  let flag: { parkedAt?: unknown } | null = null;
  try {
    flag = JSON.parse(storage.getItem(SAMPLE_FLAG_KEY) ?? "null");
  } catch {
    flag = { parkedAt: null };
  }
  return {
    saved: current != null,
    clientName: c?.name ?? null,
    holdsSample: current == null || c?.id === SAMPLE_CLIENT_ID,
    inSample: flag != null,
    parked: parkedText == null ? null : { clientName: clientOf(parkedText)?.name ?? null, parkedAt: typeof flag?.parkedAt === "string" ? flag.parkedAt : null },
  };
}

export type SampleResult = { ok: true; parked: boolean; continued?: boolean } | { ok: false; code: string; error: string };

/**
 * Opens the fictional sample: parks the saved workspace (if any), then clears the workspace key so the store starts
 * from its seeded sample on the next load. The caller reloads the page.
 */
export function openSample(storage: StorageLike, now: Date = new Date()): SampleResult {
  const summary = workspaceSummary(storage);
  if (summary.inSample) return { ok: true, parked: summary.parked != null, continued: true };
  // A browser whose saved workspace already is the sample (edited or not) simply continues it: nothing to park.
  if (summary.saved && summary.holdsSample) {
    storage.setItem(SAMPLE_FLAG_KEY, JSON.stringify({ parkedAt: null }));
    return { ok: true, parked: false, continued: true };
  }
  const current = storage.getItem(WORKSPACE_KEY);
  if (current != null && storage.getItem(PARKED_KEY) != null)
    return { ok: false, code: "parked_exists", error: "Another engagement is already parked in this browser. Restore it first, so nothing is overwritten." };
  try {
    if (current != null) {
      storage.setItem(PARKED_KEY, current);
      if (storage.getItem(PARKED_KEY) !== current) throw new Error("the parked copy didn't read back the same");
    }
    storage.setItem(SAMPLE_FLAG_KEY, JSON.stringify({ parkedAt: current != null ? now.toISOString() : null }));
  } catch (err) {
    // Undo: the workspace key hasn't been touched yet, so only what this call wrote is removed. No parked copy existed
    // before this call (checked above), so whatever is under the parked key now, intact or not, is this call's.
    try {
      if (current != null) storage.removeItem(PARKED_KEY);
      storage.removeItem(SAMPLE_FLAG_KEY);
    } catch {
      /* nothing more can be done; the workspace is unchanged */
    }
    return { ok: false, code: "storage_failed", error: `This browser couldn't keep a copy of your engagement (${(err as Error).message}), so the sample wasn't opened. Nothing changed.` };
  }
  // Only now, with the copy safely parked, does the sample replace the workspace.
  storage.removeItem(WORKSPACE_KEY);
  return { ok: true, parked: current != null };
}

/**
 * Leaves the sample. With a parked engagement, puts it back byte for byte (refused, with code "workspace_changed",
 * when the workspace no longer holds the sample and the advisor didn't choose to replace it). Without one, only ends
 * the sample; the caller then starts the advisor's own engagement.
 */
export function leaveSample(storage: StorageLike, opts: { replaceCurrent?: boolean } = {}): SampleResult & { restored?: boolean } {
  const summary = workspaceSummary(storage);
  const parked = storage.getItem(PARKED_KEY);
  if (parked == null) {
    storage.removeItem(SAMPLE_FLAG_KEY);
    return { ok: true, parked: false, restored: false };
  }
  if (!summary.holdsSample && !opts.replaceCurrent)
    return {
      ok: false,
      code: "workspace_changed",
      error: `This browser now holds ${summary.clientName ?? "another engagement"}, not the sample. Restoring ${summary.parked?.clientName ?? "your parked engagement"} would replace it.`,
    };
  const before = storage.getItem(WORKSPACE_KEY);
  try {
    storage.setItem(WORKSPACE_KEY, parked);
    if (storage.getItem(WORKSPACE_KEY) !== parked) throw new Error("the restored engagement didn't read back the same");
  } catch (err) {
    try {
      if (before == null) storage.removeItem(WORKSPACE_KEY);
      else storage.setItem(WORKSPACE_KEY, before);
    } catch {
      /* the parked copy is still there */
    }
    return { ok: false, code: "storage_failed", error: `This browser couldn't restore your engagement (${(err as Error).message}). It is still parked; nothing was lost.` };
  }
  storage.removeItem(PARKED_KEY);
  storage.removeItem(SAMPLE_FLAG_KEY);
  return { ok: true, parked: true, restored: true };
}

/** Ends the sample and keeps what the workspace holds now; a parked engagement stays parked, to restore later. */
export function keepCurrentWorkspace(storage: StorageLike): void {
  storage.removeItem(SAMPLE_FLAG_KEY);
}

/** Where /sample/open goes afterwards: a path in this app only, never another site. */
export function safeNext(raw: string | null): string {
  return raw && /^\/(?!\/)[\w\-/?=&%.+~:]*$/.test(raw) && !raw.includes("\\") ? raw : "/dashboard";
}
