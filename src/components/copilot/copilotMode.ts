"use client";

import * as React from "react";
import type { CopilotMode } from "@/copilot/agent";
import type { HostedInfo } from "@/server/hosted/hosted";
import type { LocalInfo } from "@/copilot/localConnect";
import type { LiveInfo } from "./LiveSessionBar";

/**
 * The mode the server runs Copilot in, and in live mode this browser's view of
 * the live test session (a GET; it never starts a run). `refresh` re-reads it.
 */
type ModeState = { mode: CopilotMode; model: string | null; live: LiveInfo | null; local: LocalInfo | null; hosted: HostedInfo | null };
const MODE_EVENT = "stratovell-copilot-mode";

export function useCopilotMode() {
  const [mode, setMode] = React.useState<ModeState | null>(null);
  const refresh = React.useCallback(() => {
    fetch("/api/copilot", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        const next: ModeState = { mode: d.mode, model: d.model ?? null, live: d.live ?? null, local: d.local ?? null, hosted: d.hosted ?? null };
        setMode(next);
        // #113: every view of the mode on the page (the header badge, the workspace, Settings) shows the same state.
        window.dispatchEvent(new CustomEvent(MODE_EVENT, { detail: next }));
      })
      .catch(() => setMode(null));
  }, []);
  React.useEffect(() => refresh(), [refresh]);
  React.useEffect(() => {
    const on = (e: Event) => setMode((e as CustomEvent<ModeState>).detail);
    window.addEventListener(MODE_EVENT, on);
    return () => window.removeEventListener(MODE_EVENT, on);
  }, []);
  return mode ? { ...mode, refresh } : null;
}

/** Launch: in-app Claude settings and disclosures apply only where an in-app analysis can run (unknown: shown). */
export const inAppClaudeApplies = (mode: CopilotMode | undefined) => mode !== "demo";
