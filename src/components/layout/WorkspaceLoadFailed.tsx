"use client";

import * as React from "react";
import { AlertTriangle, Download, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { downloadSavedData, type WorkspaceLoadFailure } from "@/store/workspaceLoad";

/**
 * Launch blocker (owner, 15 Dec): shown instead of an endless "Loading workspace…" when this tab's saved workspace
 * can't be opened. Nothing is written: the saved text stays as it was, and the advisor can download it as it is.
 */
export function WorkspaceLoadFailed({ failure }: { failure: WorkspaceLoadFailure }) {
  const [problem, setProblem] = React.useState<string | null>(null);
  const download = () => setProblem(downloadSavedData());
  return (
    <section role="alert" data-testid="workspace-load-failed" className="mx-auto max-w-xl rounded-lg border border-warning-500/50 bg-white p-6 shadow-sm">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning-500" aria-hidden />
        <div className="space-y-3 text-sm text-ink-800">
          <h1 className="text-base font-semibold text-ink-900">Your saved workspace couldn&apos;t be opened</h1>
          <p>
            This browser has a saved Stratovell workspace, but the app couldn&apos;t read it. Nothing was changed or deleted, and the
            sample data was not loaded in its place.
          </p>
          <p>
            <strong>Download saved data</strong> keeps an exact copy of what this browser holds, as a file on this computer. Nothing is
            sent anywhere. <strong>Try again</strong> reloads the page.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button onClick={download} iconLeft={<Download className="h-4 w-4" aria-hidden />}>
              Download saved data
            </Button>
            <Button variant="secondary" onClick={() => window.location.reload()} iconLeft={<RotateCw className="h-4 w-4" aria-hidden />}>
              Try again
            </Button>
          </div>
          {problem && <p className="text-negative-600">{problem}</p>}
          <details className="text-[12px] text-ink-500">
            <summary className="cursor-pointer">Technical detail</summary>
            <p className="mt-1 break-words">
              {failure.detail} (saved under {failure.key}, {failure.at})
            </p>
          </details>
        </div>
      </div>
    </section>
  );
}
