"use client";

import * as React from "react";
import Link from "next/link";
import { leaveSample, restoreLegacyParked } from "@/engines/sampleSession";
import { useWorkspaceSummary } from "@/components/landing/useWorkspaceSummary";

// #123: leaving the fictional sample. The sample lives under its own key, so leaving only ends it: the advisor's
// workspace was never touched and simply opens again (src/engines/sampleSession.ts). A full page load follows, so the
// next page's store saves to the advisor's key; a sample tab left open elsewhere keeps saving only to the sample.

const button = "inline-flex items-center justify-center rounded-md px-4 h-10 text-[14px] font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300";
const primary = `${button} bg-navy-900 text-white hover:bg-navy-800`;
const secondary = `${button} bg-white text-ink-900 ring-1 ring-inset ring-ink-200 hover:bg-slatey-50`;

export default function LeaveSamplePage() {
  const { summary, storage } = useWorkspaceSummary();
  const [error, setError] = React.useState<string | null>(null);
  const [replaceAsked, setReplaceAsked] = React.useState(false);
  const own = summary?.saved ? summary.clientName ?? "your engagement" : null;
  const parkedName = summary?.legacyParked?.clientName ?? "the parked engagement";

  function leave(to: string) {
    if (!storage) return window.location.replace(to);
    const r = leaveSample(storage);
    if (!r.ok) return setError(r.error);
    window.location.replace(to);
  }

  function restoreParked(replaceCurrent: boolean) {
    if (!storage) return;
    setError(null);
    if (summary?.inSample) {
      const left = leaveSample(storage);
      if (!left.ok) return setError(left.error);
    }
    const r = restoreLegacyParked(storage, { replaceCurrent });
    if (!r.ok) {
      if (r.code === "workspace_changed") return setReplaceAsked(true);
      return setError(r.error);
    }
    window.location.replace("/dashboard");
  }

  return (
    <main className="min-h-screen bg-canvas flex items-start justify-center px-4 py-16">
      <div className="w-full max-w-lg rounded-lg bg-paper ring-1 ring-ink-100 shadow-card p-6 space-y-4" data-testid="sample-return">
        <h1 className="font-serif text-2xl text-ink-900">Leave the sample proposal</h1>
        {!summary ? (
          <p className="text-[14px] text-ink-600">Reading what this browser holds…</p>
        ) : summary.inSample ? (
          <div className="space-y-3">
            <p className="text-[14px] text-ink-700">
              {own ? (
                <>
                  <strong>{own}</strong> is saved in this browser, untouched while you explored. The sample keeps its changes separately for next time.
                </>
              ) : (
                "Nothing of yours is saved in this browser yet. Start your own engagement on a blank client; the sample keeps its changes separately for next time."
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              {own ? (
                <button type="button" className={primary} onClick={() => leave("/dashboard")} data-testid="sample-return-restore">
                  Return to {own}
                </button>
              ) : (
                <button type="button" className={primary} onClick={() => leave("/sample/start-own")} data-testid="sample-start-own">
                  Start your own engagement
                </button>
              )}
              <Link href="/engagement/deliver/documents" className={secondary}>
                Keep exploring the sample
              </Link>
            </div>
          </div>
        ) : !summary.legacyParked ? (
          <p className="text-[14px] text-ink-700">
            This browser isn&apos;t in the sample. <Link href="/dashboard" className="underline">Go to the dashboard</Link>.
          </p>
        ) : null}

        {summary?.legacyParked && (
          <div className="space-y-3 border-t border-ink-100 pt-4" data-testid="sample-legacy-parked">
            <p className="text-[14px] text-ink-700">
              An earlier preview of this site set <strong>{parkedName}</strong> aside in this browser. It is still kept here.
              {own && !replaceAsked && <> Restoring it would replace <strong>{own}</strong>, so it is only restored if you choose to.</>}
            </p>
            {replaceAsked || own ? (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={secondary} onClick={() => restoreParked(true)} data-testid="sample-return-replace">
                  Replace {own ?? "the saved workspace"} with {parkedName}
                </button>
              </div>
            ) : (
              <button type="button" className={primary} onClick={() => restoreParked(false)} data-testid="sample-restore-parked">
                Restore {parkedName}
              </button>
            )}
          </div>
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
