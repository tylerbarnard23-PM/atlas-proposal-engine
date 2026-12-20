// #123: "Try a sample proposal" without touching anyone's work. The fictional sample lives under its own localStorage
// key. Each tab decides, when it loads, which key its workspace store saves to: the sample's while this browser is in
// the sample, the advisor's otherwise (src/store/useStore.ts). So a sample tab, including one left open after the
// advisor returned in another tab, can only ever write the sample. The advisor's saved workspace is never read
// for the sample, never moved, parked or replaced: an edited, imported or historical copy of the seeded household is
// the advisor's work like any other.
//
// Rules (each one has a test):
//   - Opening the sample only sets the sample flag; leaving it only clears the flag. The advisor's key is untouched.
//   - Whether a workspace is "the sample" comes from the flag alone, never from a client ID.
//   - Starting a new client or restoring a backup happens outside the sample (the app leads there first).
//   - An engagement parked by an earlier preview build of this feature stays where it is until the advisor explicitly
//     restores it, and never replaces a saved workspace without an explicit choice.
//   - Nothing leaves this browser.

/** The advisor's saved workspace (src/store/useStore.ts STORAGE_KEY). */
export const WORKSPACE_KEY = "atlas-proposal-engine";
/** The fictional sample's own saved workspace. */
export const SAMPLE_WORKSPACE_KEY = "stratovell-sample-workspace";
/** Marks this browser as being in the sample. */
export const SAMPLE_FLAG_KEY = "stratovell-sample-session";
/** Where an earlier preview build parked the advisor's workspace (read only to offer it back). */
export const LEGACY_PARKED_KEY = "stratovell-parked-workspace";
/**
 * Final usability task 8b: the built-in sample's household, the fictional Harrow household, kept distinct from the
 * fictional Okafor household used in statement fixtures and the real-Claude run. Display text only: the keys above and
 * the sample's record IDs (cli_blackwell and the rest) are unchanged, so a saved sample still opens. Where it is listed,
 * a sample saved before the rename is named by its own saved household instead (savedSampleName).
 */
export const SAMPLE_NAME = "Harrow household";
/** Where Try with a sample opens: Stratovell AI, with the fictional household ready for a proposal. */
export const SAMPLE_HOME = "/engagement/proposal";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Whether this browser is in the sample (any flag value counts, so a damaged flag still keeps writes in the sample). */
export function inSample(storage: StorageLike): boolean {
  try {
    return storage.getItem(SAMPLE_FLAG_KEY) != null;
  } catch {
    return false;
  }
}

/** The key a workspace store loading now should save to. */
export const workspaceKeyFor = (storage: StorageLike | null): string => (storage && inSample(storage) ? SAMPLE_WORKSPACE_KEY : WORKSPACE_KEY);

/** What a saved workspace text says about its client, without trusting it. */
function clientNameOf(text: string | null): string | null {
  if (text == null) return null;
  try {
    const client = (JSON.parse(text) as { state?: { client?: { householdName?: unknown; fullName?: unknown; preferredName?: unknown } } })?.state?.client;
    // Statement-first onboarding: "Resume [household]": the household's name first, else the client's.
    const named = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
    return named(client?.householdName) ?? named(client?.preferredName) ?? named(client?.fullName);
  } catch {
    return null;
  }
}

export interface WorkspaceSummary {
  /** The advisor's own workspace is saved in this browser (whatever client it holds). */
  saved: boolean;
  /** The client the advisor's saved workspace holds, if it can be read. */
  clientName: string | null;
  /** This browser is in the sample. */
  inSample: boolean;
  /** An engagement parked by an earlier preview build, waiting to be restored. */
  legacyParked: { clientName: string | null } | null;
}

export function workspaceSummary(storage: StorageLike): WorkspaceSummary {
  const own = storage.getItem(WORKSPACE_KEY);
  const parked = storage.getItem(LEGACY_PARKED_KEY);
  return { saved: own != null, clientName: clientNameOf(own), inSample: inSample(storage), legacyParked: parked == null ? null : { clientName: clientNameOf(parked) } };
}

/**
 * Review fix round 1: what this browser's saved sample is called (null when none is saved or it can't be read), read
 * from the sample's own key with the same untrusting reader as the advisor's workspace. Read only: a sample saved before
 * the Harrow rename keeps its names, and the clients home names it by them rather than promising Harrow.
 */
export function savedSampleName(storage: StorageLike): string | null {
  try {
    return clientNameOf(storage.getItem(SAMPLE_WORKSPACE_KEY));
  } catch {
    return null;
  }
}

export type SampleResult = { ok: true; continued?: boolean } | { ok: false; code: string; error: string };

/** Opens the sample: sets the flag (read back). The caller then loads SAMPLE_HOME in full, so the store picks the sample's key. */
export function openSample(storage: StorageLike, now: Date = new Date()): SampleResult {
  if (inSample(storage)) return { ok: true, continued: true };
  const flag = JSON.stringify({ openedAt: now.toISOString() });
  try {
    storage.setItem(SAMPLE_FLAG_KEY, flag);
    if (storage.getItem(SAMPLE_FLAG_KEY) !== flag) throw new Error("the sample marker didn't read back the same");
  } catch (err) {
    try {
      storage.removeItem(SAMPLE_FLAG_KEY);
    } catch {
      /* nothing was opened */
    }
    return { ok: false, code: "storage_failed", error: `This browser couldn't open the sample separately from your work (${(err as Error).message}), so it wasn't opened. Nothing changed.` };
  }
  return { ok: true };
}

/** Leaves the sample: clears the flag. The sample keeps its changes for next time; the advisor's workspace was never touched. */
export function leaveSample(storage: StorageLike): SampleResult {
  try {
    storage.removeItem(SAMPLE_FLAG_KEY);
    if (storage.getItem(SAMPLE_FLAG_KEY) != null) throw new Error("the sample marker couldn't be removed");
  } catch (err) {
    return { ok: false, code: "storage_failed", error: `This browser couldn't leave the sample (${(err as Error).message}). Your work is untouched.` };
  }
  return { ok: true };
}

/**
 * Restores an engagement parked by an earlier preview build. Refused (code "workspace_changed") when the advisor's key
 * holds a workspace and the advisor didn't choose to replace it. Written and read back before the parked copy goes.
 */
export function restoreLegacyParked(storage: StorageLike, opts: { replaceCurrent?: boolean } = {}): SampleResult {
  const parked = storage.getItem(LEGACY_PARKED_KEY);
  if (parked == null) return { ok: false, code: "nothing_parked", error: "No earlier engagement is parked in this browser." };
  const before = storage.getItem(WORKSPACE_KEY);
  if (before != null && !opts.replaceCurrent)
    return { ok: false, code: "workspace_changed", error: `This browser holds ${clientNameOf(before) ?? "another engagement"}. Restoring ${clientNameOf(parked) ?? "the parked engagement"} would replace it.` };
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
    return { ok: false, code: "storage_failed", error: `This browser couldn't restore the engagement (${(err as Error).message}). It is still parked; nothing was lost.` };
  }
  storage.removeItem(LEGACY_PARKED_KEY);
  return { ok: true };
}

/** Where /sample/open goes afterwards: a path in this app only, never another site. */
export function safeNext(raw: string | null): string {
  return raw && /^\/(?!\/)[\w\-/?=&%.+~:]*$/.test(raw) && !raw.includes("\\") ? raw : SAMPLE_HOME;
}

/**
 * Statement-first onboarding: where Start your own engagement goes once the blank client is saved: the statement upload,
 * or ?next=, an in-app path (such as /accounts-assets for manual entry).
 */
export function startOwnNext(search: string): string {
  const raw = new URLSearchParams(search).get("next");
  return raw ? safeNext(raw) : "/onboarding";
}
