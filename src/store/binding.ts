// The engagement this tab works on, decided once when the tab loads (multiple clients, docs/roadmap/
// MULTI_CLIENT_MANAGEMENT.md 4.2). Kept apart from the store so modules that only need to know the tab's engagement (per-
// tab Claude memory) don't create the store, which saves the bound workspace as it loads.

import { SAMPLE_WORKSPACE_KEY, workspaceKeyFor } from "@/engines/sampleSession";
import { bindTab, ensureAdopted, LEGACY_ENGAGEMENT_ID, LEGACY_WORKSPACE_KEY as STORAGE_KEY, readRegistry, type Binding } from "@/engines/engagements";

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
    return bindTab({ storage: window.localStorage, session, search: window.location?.search ?? "" });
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

/**
 * The engagement this tab's workspace belongs to now. Codex's review of 90c55bf: a first-visit tab is bound to the
 * advisor's workspace key with no engagement, and keeps that binding while open; if another tab then adopts that key as
 * engagement #1, this tab's workspace is engagement #1 from then on, and every one-client-per-engagement rule applies
 * to it. Read at the moment of each decision, never cached. An unreadable registry counts as adopted (refuse rather
 * than risk writing another client into a listed engagement).
 */
export function currentEngagementId(): string | null {
  if (ACTIVE_ENGAGEMENT_ID) return ACTIVE_ENGAGEMENT_ID;
  if (ENGAGEMENT_BINDING.kind !== "legacy" || typeof window === "undefined") return null;
  try {
    const read = readRegistry(window.localStorage);
    if (!read.ok) return LEGACY_ENGAGEMENT_ID;
    return read.registry?.entries.some((e) => e.id === LEGACY_ENGAGEMENT_ID) ? LEGACY_ENGAGEMENT_ID : null;
  } catch {
    return LEGACY_ENGAGEMENT_ID;
  }
}
