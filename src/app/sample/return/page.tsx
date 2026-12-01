"use client";

import * as React from "react";
import Link from "next/link";
import { keepCurrentWorkspace, leaveSample } from "@/engines/sampleSession";
import { useWorkspaceSummary } from "@/components/landing/useWorkspaceSummary";
import { useAtlasStore } from "@/store/useStore";

// #123: leaving the fictional sample. A parked engagement is put back byte for byte (src/engines/sampleSession.ts).
// This page sits outside the app shell and runs no store action before the restore, so nothing can write the sample
// over the restored engagement; the browser then reloads into the dashboard, which reads it.

const button = "inline-flex items-center justify-center rounded-md px-4 h-10 text-[14px] font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300";
const primary = `${button} bg-navy-900 text-white hover:bg-navy-800`;
const secondary = `${button} bg-white text-ink-900 ring-1 ring-inset ring-ink-200 hover:bg-slatey-50`;

export default function LeaveSamplePage() {
  const { summary, storage } = useWorkspaceSummary();
  const startNewClient = useAtlasStore((s) => s.startNewClient);
  const [error, setError] = React.useState<string | null>(null);
  const [changed, setChanged] = React.useState(false);
  const parkedName = summary?.parked?.clientName ?? "your engagement";

  function restore(replaceCurrent: boolean) {
    if (!storage) return;
    setError(null);
    const r = leaveSample(storage, { replaceCurrent });
    if (!r.ok) {
      if (r.code === "workspace_changed") return setChanged(true);
      return setError(r.error);
    }
    window.location.replace("/dashboard");
  }

  function keepCurrent() {
    if (!storage) return;
    keepCurrentWorkspace(storage);
    window.location.replace("/dashboard");
  }

  function startOwn() {
    if (!storage) return;
    leaveSample(storage);
    startNewClient();
    window.location.replace("/client-profile");
  }

  return (
    <main className="min-h-screen bg-canvas flex items-start justify-center px-4 py-16">
      <div className="w-full max-w-lg rounded-lg bg-paper ring-1 ring-ink-100 shadow-card p-6 space-y-4" data-testid="sample-return">
        <h1 className="font-serif text-2xl text-ink-900">Leave the sample proposal</h1>
        {!summary ? (
          <p className="text-[14px] text-ink-600">Reading what this browser holds…</p>
        ) : summary.parked ? (
          changed ? (
            <div className="space-y-3" data-testid="sample-return-changed">
              <p className="text-[14px] text-ink-700">
                This browser now holds <strong>{summary.clientName ?? "another engagement"}</strong>, not the sample. Restoring <strong>{parkedName}</strong> would replace it. Download a backup in Settings first if you want to keep it.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primary} onClick={() => restore(true)} data-testid="sample-return-replace">
                  Replace it with {parkedName}
                </button>
                <button type="button" className={secondary} onClick={keepCurrent} data-testid="sample-return-keep">
                  Keep {summary.clientName ?? "it"}; restore {parkedName} later
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-[14px] text-ink-700">
                <strong>{parkedName}</strong> was set aside in this browser while you explored the sample. Returning puts it back exactly as you left it; the sample&apos;s changes aren&apos;t kept.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primary} onClick={() => restore(false)} data-testid="sample-return-restore">
                  Return to {parkedName}
                </button>
                {summary.inSample && (
                  <Link href="/dashboard" className={secondary}>
                    Keep exploring the sample
                  </Link>
                )}
              </div>
            </div>
          )
        ) : summary.inSample ? (
          <div className="space-y-3">
            <p className="text-[14px] text-ink-700">Nothing else was saved in this browser before the sample. Start your own engagement on a blank client; the sample&apos;s changes aren&apos;t kept.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={primary} onClick={startOwn} data-testid="sample-start-own">
                Start your own engagement
              </button>
              <Link href="/dashboard" className={secondary}>
                Keep exploring the sample
              </Link>
            </div>
          </div>
        ) : (
          <p className="text-[14px] text-ink-700">
            This browser isn&apos;t in the sample. <Link href="/dashboard" className="underline">Go to the dashboard</Link>.
          </p>
        )}
        {error && (
          <p role="alert" className="text-[14px] text-negative-600" data-testid="sample-return-error">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
