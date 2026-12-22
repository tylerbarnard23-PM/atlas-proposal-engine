"use client";

import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import { useFxNow } from "@/hooks/useFxNow";
import { snapshotStatus } from "@/engines/approvedSnapshot";
import { latestVersionFacts, type LatestVersion } from "@/engines/deliverState";

// The latest approved version and whether the workspace still matches it: the status Review shows for it, at the shared
// FX clock. It subscribes to the whole workspace, so any input the version froze (holdings, cost basis, rates, client
// facts, the working proposal) recomputes it. The next action, the status pill and the Recommendations description read
// this one definition (Codex review of #181: the description had its own copy that missed non-recommendation changes).
export function useLatestVersion(): LatestVersion | null {
  const state = useAtlasStore();
  const now = useFxNow();
  return React.useMemo(() => latestVersionFacts(state.snapshots, state.pdfHistory, (v) => matches(() => snapshotStatus(v, state, now).kind === "matches")), [state, now]);
}

/** A version whose status can't be worked out (a damaged record) is never reported as matching: the screen asks for a new one. */
function matches(check: () => boolean): boolean {
  try {
    return check();
  } catch {
    return false;
  }
}
