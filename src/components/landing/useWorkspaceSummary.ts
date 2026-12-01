"use client";

import * as React from "react";
import { workspaceSummary, type StorageLike, type WorkspaceSummary } from "@/engines/sampleSession";

/** This browser's localStorage, or null where it can't be used (private modes, blocked storage, server rendering). */
export function browserStorage(): StorageLike | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const probe = "stratovell-storage-probe";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
}

/** #123: what this browser holds (read once on mount; null until then, so the server and first paint agree). */
export function useWorkspaceSummary(): { summary: WorkspaceSummary | null; storage: StorageLike | null } {
  const [state, setState] = React.useState<{ summary: WorkspaceSummary | null; storage: StorageLike | null }>({ summary: null, storage: null });
  React.useEffect(() => {
    const storage = browserStorage();
    setState({ storage, summary: storage ? workspaceSummary(storage) : null });
  }, []);
  return state;
}
