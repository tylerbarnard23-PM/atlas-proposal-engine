"use client";

import * as React from "react";
import Link from "next/link";
import { FileUp, PenLine, PlayCircle } from "lucide-react";
import { SAMPLE_MODE, useAtlasStore } from "@/store/useStore";
import { SAMPLE_HOME, openSample } from "@/engines/sampleSession";
import { browserStorage } from "@/components/landing/useWorkspaceSummary";

const primary =
  "inline-flex items-center gap-2 rounded-md bg-navy-700 px-4 h-10 text-[14px] font-medium text-white hover:bg-navy-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300";
const secondary =
  "inline-flex items-center gap-2 rounded-md bg-paper px-4 h-10 text-[14px] font-medium text-ink-800 ring-1 ring-inset ring-ink-200 hover:bg-slatey-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300";

/**
 * Statement-first onboarding: at the start of a blank engagement (no accounts, no holdings), Upload client statements is
 * the primary action; Enter holdings manually and Try a fictional sample are secondary. The sample opens under its own
 * key, so this engagement is kept as it is.
 */
export function EngagementStart() {
  const empty = useAtlasStore((s) => s.accounts.length === 0 && s.holdings.length === 0);
  const [error, setError] = React.useState<string | null>(null);
  if (!empty) return null;

  function trySample() {
    const storage = browserStorage();
    if (storage) {
      const r = openSample(storage);
      if (!r.ok) return setError(r.error);
    }
    window.location.assign(SAMPLE_HOME);
  }

  return (
    <div className="mb-6 rounded-lg bg-paper ring-1 ring-ink-100 shadow-card p-5 space-y-3" data-testid="engagement-start">
      <div>
        <h2 className="font-serif text-xl text-ink-900">Start with the client&apos;s statements</h2>
        <p className="text-[13px] text-ink-600 mt-1">
          Upload their statements: Stratovell reads them in this browser, checks each against its own total and carries the accounts and values forward.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link href="/onboarding" className={primary} data-testid="start-upload">
          <FileUp className="h-4 w-4" aria-hidden /> Upload client statements
        </Link>
        <Link href="/engagement/portfolio/accounts" className={secondary} data-testid="start-manual">
          <PenLine className="h-4 w-4" aria-hidden /> Enter holdings manually
        </Link>
        {!SAMPLE_MODE && (
          <button type="button" onClick={trySample} className={secondary} data-testid="start-sample">
            <PlayCircle className="h-4 w-4" aria-hidden /> Try a fictional sample
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-negative-600">
          {error}
        </p>
      )}
    </div>
  );
}
