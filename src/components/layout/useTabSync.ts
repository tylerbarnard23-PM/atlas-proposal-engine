"use client";

import * as React from "react";
import { tabSync } from "@/store/useStore";
import type { TabSyncNotice } from "@/store/tabSync";

/** #127: what this tab tells the advisor after another tab's save (null when nothing). */
export function useTabSyncNotice(): TabSyncNotice | null {
  return React.useSyncExternalStore(tabSync.subscribe, tabSync.notice, () => null);
}

/** #127: how many saves this tab has adopted from other tabs; per-visit state (such as Undo) resets when it changes. */
export function useOtherTabAdoptions(): number {
  return React.useSyncExternalStore(tabSync.subscribe, tabSync.adoptions, () => 0);
}
