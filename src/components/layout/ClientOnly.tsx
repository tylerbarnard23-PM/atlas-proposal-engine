"use client";

import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import { subscribeWorkspaceLoad, workspaceLoadFailure, type WorkspaceLoadFailure } from "@/store/workspaceLoad";
import { WorkspaceLoadFailed } from "./WorkspaceLoadFailed";

/** What a workspace page shows: the recovery screen when the saved workspace couldn't be opened, never an endless wait. */
export function workspaceGate(hydrated: boolean, failure: WorkspaceLoadFailure | null): "failed" | "loading" | "ready" {
  if (failure) return "failed";
  return hydrated ? "ready" : "loading";
}

export function ClientOnly({ children, fallback }: { children: React.ReactNode; fallback?: React.ReactNode }) {
  const hydrated = useAtlasStore((s) => s.hasHydrated);
  // The server never has the browser's save; the client reads the failure after hydration (no markup mismatch).
  const failure = React.useSyncExternalStore(subscribeWorkspaceLoad, workspaceLoadFailure, () => null);
  const gate = workspaceGate(hydrated, failure);
  React.useEffect(() => {
    // Tells the static fallback in src/app/layout.tsx that the app is running and has decided.
    if (gate !== "loading") document.documentElement.dataset.workspace = gate;
  }, [gate]);
  if (gate === "failed") return <WorkspaceLoadFailed failure={failure!} />;
  if (gate === "loading") {
    return (
      <>
        {fallback ?? <div className="text-sm text-ink-500">Loading workspace…</div>}
        <span data-workspace-loading hidden />
      </>
    );
  }
  return <>{children}</>;
}
