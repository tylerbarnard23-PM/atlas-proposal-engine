"use client";

import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import { useFxNow } from "@/hooks/useFxNow";
import { useWorkspaceReadiness } from "@/hooks/useWorkspaceReadiness";
import { snapshotStatus } from "@/engines/approvedSnapshot";
import { nextAction } from "@/engines/nextAction";

// Task 3: the one next action, from the shared readiness view and the latest approved version (the same status
// Review shows for it, at the shared FX clock).
export function useNextAction() {
  const state = useAtlasStore();
  const { view } = useWorkspaceReadiness();
  const now = useFxNow();
  return React.useMemo(() => {
    const top = state.snapshots.reduce<(typeof state.snapshots)[number] | null>((a, s) => (!a || s.version > a.version ? s : a), null);
    const latest = top
      ? {
          id: top.id,
          version: top.version,
          current: snapshotStatus(top, state, now).kind === "matches",
          // The client's final PDF, not the advisor record (told apart by its file name, snapshotFileName).
          finalIssued: state.pdfHistory.some((j) => j.snapshotId === top.id && j.variant === "final" && j.status === "succeeded" && !/_Advisor_Record_/.test(j.filename ?? "")),
        }
      : null;
    return { action: nextAction({ holdings: state.holdings.length, view, latest }), view, latest, holdings: state.holdings.length };
  }, [state, view, now]);
}
