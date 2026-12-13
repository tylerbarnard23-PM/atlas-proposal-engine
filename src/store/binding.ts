// The engagement this tab works on, decided once when the tab loads (multiple clients, docs/roadmap/
// MULTI_CLIENT_MANAGEMENT.md 4.2). Kept apart from the store so modules that only need to know the tab's engagement (per-
// tab Claude memory) don't create the store, which saves the bound workspace as it loads.

import { SAMPLE_WORKSPACE_KEY, workspaceKeyFor } from "@/engines/sampleSession";
import { bindTab, ensureAdopted, LEGACY_WORKSPACE_KEY as STORAGE_KEY, recordOpened, type Binding } from "@/engines/engagements";

/**
 * #123: whether this tab loaded in the fictional sample. Decided once, when the tab loads: a sample tab saves only to
 * the sample's own key for as long as it stays open, even if the advisor leaves the sample in another tab, so it can
 * never write over the advisor's workspace (src/engines/sampleSession.ts).
 */
/**
 * Multiple clients (docs/roadmap/MULTI_CLIENT_MANAGEMENT.md 4.2): the engagement this tab works on, decided once when it
 * loads, the same way the sample is sealed. The existing workspace is adopted as engagement #1 first (never rewritten).
 * Every save, restore and pending change of this tab goes to this binding's key and nowhere else; switching client is a
 * full page load.
 */
export const ENGAGEMENT_BINDING: Binding = (() => {
  if (typeof window === "undefined") return { kind: "legacy", key: STORAGE_KEY };
  let session: Storage | null = null;
  try {
    session = window.sessionStorage ?? null;
  } catch {
    session = null;
  }
  try {
    ensureAdopted(window.localStorage, new Date());
    const bound = bindTab({ storage: window.localStorage, session, search: window.location?.search ?? "" });
    // The client list's "Last opened" (informational; never decides anything).
    if (bound.kind === "engagement" && (bound.status === "live" || bound.status === "archived")) recordOpened(window.localStorage, bound.engagementId, new Date());
    return bound;
  } catch {
    // Storage unreadable: today's single workspace, decided as before (the sample flag still wins).
    try {
      return workspaceKeyFor(window.localStorage) === SAMPLE_WORKSPACE_KEY ? { kind: "sample", key: SAMPLE_WORKSPACE_KEY } : { kind: "legacy", key: STORAGE_KEY };
    } catch {
      return { kind: "legacy", key: STORAGE_KEY };
    }
  }
})();
export const SAMPLE_MODE: boolean = ENGAGEMENT_BINDING.kind === "sample";
/** The key this tab's workspace saves to. */
export const ACTIVE_STORAGE_KEY = ENGAGEMENT_BINDING.key;
/** The engagement this tab is bound to; null in the sample and in a browser with no engagements yet. */
export const ACTIVE_ENGAGEMENT_ID: string | null = ENGAGEMENT_BINDING.kind === "engagement" ? ENGAGEMENT_BINDING.engagementId : null;
