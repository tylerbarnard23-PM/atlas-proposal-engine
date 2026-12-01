"use client";

import * as React from "react";
import Link from "next/link";
import { openSample, safeNext } from "@/engines/sampleSession";
import { useWorkspaceSummary } from "@/components/landing/useWorkspaceSummary";

// #123: opens the fictional sample from inside the app (the Stratovell AI page's quiet sample link) when this browser
// holds the advisor's own engagement. It explains what happens and opens nothing until the advisor chooses: the
// engagement is parked first (src/engines/sampleSession.ts) and comes back with Return. Outside the app shell, and no
// store action runs here, so nothing can write over the parked copy.

export default function OpenSamplePage() {
  const { summary, storage } = useWorkspaceSummary();
  const [error, setError] = React.useState<string | null>(null);
  const [next, setNext] = React.useState("/dashboard");
  React.useEffect(() => setNext(safeNext(new URLSearchParams(window.location.search).get("next"))), []);

  function open() {
    setError(null);
    if (storage) {
      const r = openSample(storage);
      if (!r.ok) return setError(r.error);
    }
    window.location.replace(next);
  }

  const own = summary && summary.saved && !summary.holdsSample ? summary.clientName ?? "your engagement" : null;
  return (
    <main className="min-h-screen bg-canvas flex items-start justify-center px-4 py-16">
      <div className="w-full max-w-lg rounded-lg bg-paper ring-1 ring-ink-100 shadow-card p-6 space-y-4" data-testid="sample-open">
        <h1 className="font-serif text-2xl text-ink-900">Open the fictional sample</h1>
        <p className="text-[14px] text-ink-700">
          The sample is a fictional household with goals and holdings, so you can see how a proposal comes together without signing in.{" "}
          {own ? (
            <>
              <strong>{own}</strong> stays saved in this browser: it is set aside while you explore, and <em>Return to {own}</em> brings it back exactly as it is.
            </>
          ) : (
            "Nothing you have saved is affected."
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={open} className="inline-flex items-center justify-center rounded-md px-4 h-10 text-[14px] font-medium bg-navy-900 text-white hover:bg-navy-800" data-testid="sample-open-confirm">
            Open the sample
          </button>
          <Link href={next} className="inline-flex items-center justify-center rounded-md px-4 h-10 text-[14px] font-medium bg-white text-ink-900 ring-1 ring-inset ring-ink-200 hover:bg-slatey-50">
            Cancel
          </Link>
        </div>
        {error && (
          <p role="alert" className="text-[14px] text-negative-600" data-testid="sample-open-error">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
