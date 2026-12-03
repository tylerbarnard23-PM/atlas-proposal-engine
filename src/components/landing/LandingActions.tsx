"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, FolderOpen, PlayCircle } from "lucide-react";
import { SAMPLE_HOME, openSample } from "@/engines/sampleSession";
import { useWorkspaceSummary } from "./useWorkspaceSummary";

const primary = "inline-flex items-center justify-center gap-2 rounded-md bg-gold-400 px-5 h-11 text-[15px] font-semibold text-navy-900 shadow-card hover:bg-gold-300 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-gold-200";
const secondary = "inline-flex items-center justify-center gap-2 rounded-md bg-white/10 px-5 h-11 text-[15px] font-medium text-white ring-1 ring-inset ring-white/30 hover:bg-white/15 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white";

/**
 * #123: the landing page's actions. A new visitor gets Try a sample proposal, which opens the fictional household's
 * proposal. A returning browser is offered its own engagement too; the sample lives under its own key and never
 * touches it (src/engines/sampleSession.ts).
 */
export function LandingActions() {
  const { summary, storage } = useWorkspaceSummary();
  const [error, setError] = React.useState<string | null>(null);
  const own = summary?.saved ? summary.clientName ?? "your engagement" : null;

  function trySample() {
    setError(null);
    if (storage) {
      const r = openSample(storage);
      if (!r.ok) return setError(r.error);
    }
    // Without storage the app runs in memory on the fictional sample and saves nothing, so nothing can be lost.
    window.location.assign(SAMPLE_HOME);
  }

  return (
    <div className="space-y-3" data-testid="landing-actions">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={trySample} className={primary} data-testid="try-sample">
          <PlayCircle className="h-5 w-5" aria-hidden />
          {summary?.inSample ? "Continue the sample proposal" : "Try a sample proposal"}
        </button>
        {own && (
          <Link href={summary?.inSample ? "/sample/return" : "/dashboard"} className={secondary} data-testid={summary?.inSample ? "return-engagement" : "resume-engagement"}>
            <FolderOpen className="h-5 w-5" aria-hidden />
            {summary?.inSample ? "Return to" : "Resume"} {own}
            {summary?.inSample && <ArrowRight className="h-4 w-4" aria-hidden />}
          </Link>
        )}
        {summary?.legacyParked && (
          <Link href="/sample/return" className={secondary} data-testid="restore-parked">
            Restore {summary.legacyParked.clientName ?? "your parked engagement"}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
      </div>
      <p className="text-[13px] text-white/75" data-testid="landing-sample-note">
        The sample uses a fictional household and opens in this browser. {own ? `${own} stays saved here, untouched: the sample is kept separately.` : "Your work stays in this browser unless you choose to share it."}
      </p>
      {error && (
        <p role="alert" className="text-[13px] text-gold-200" data-testid="landing-error">
          {error}
        </p>
      )}
    </div>
  );
}
