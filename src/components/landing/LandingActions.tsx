"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, FileUp, FolderOpen, PenLine, PlayCircle } from "lucide-react";
import { SAMPLE_HOME, leaveSample, openSample } from "@/engines/sampleSession";
import { liveEntries, readRegistry } from "@/engines/engagements";
import { useWorkspaceSummary } from "./useWorkspaceSummary";

const primary = "inline-flex items-center justify-center gap-2 rounded-md bg-gold-400 px-5 h-11 text-[15px] font-semibold text-navy-900 shadow-card hover:bg-gold-300 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-gold-200";
const secondary = "inline-flex items-center justify-center gap-2 rounded-md bg-white/10 px-5 h-11 text-[15px] font-medium text-white ring-1 ring-inset ring-white/30 hover:bg-white/15 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white";

/** A blank engagement first (a saved one is never replaced: /sample/start-own), then the statement upload or manual entry. */
export const UPLOAD_START = "/sample/start-own?next=/onboarding";
export const MANUAL_START = "/sample/start-own?next=/engagement/portfolio/accounts";
/** The sample's own page: it explains the sample and opens it on a click, changing nothing before (UI polish PR 7). */
export const SAMPLE_OPEN_START = `/sample/open?next=${SAMPLE_HOME}`;

/**
 * UI polish PR 7 (backlog 3): each first action is a link to a page that handles it in any browser state, so a tap
 * before the page's scripts have loaded still goes somewhere. Once loaded, a plain click runs the action here instead;
 * a click that opens a new tab or window keeps the link's own behaviour.
 */
const instead = (run: () => void) => (e: React.MouseEvent<HTMLAnchorElement>) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  run();
};

/**
 * The landing page's actions. Statement-first onboarding (docs/roadmap/STATEMENT_FIRST_ONBOARDING.md): a new advisor's
 * primary action is Upload client statements, with Enter holdings manually and Try a fictional sample beside it. A
 * returning advisor's is Resume [household]. The sample lives under its own key (src/engines/sampleSession.ts): entering
 * or leaving it never touches the advisor's work.
 */
export function LandingActions() {
  const { summary, storage } = useWorkspaceSummary();
  const [error, setError] = React.useState<string | null>(null);
  const own = summary?.saved ? summary.clientName ?? "your engagement" : null;
  const inSample = !!summary?.inSample;
  // Multiple clients: a returning advisor's home is the client list (one or more engagements saved in this browser).
  const clients = React.useMemo(() => {
    if (!storage) return 0;
    const r = readRegistry(storage);
    return r.ok && r.registry ? liveEntries(r.registry).length : 0;
  }, [storage]);

  function trySample() {
    setError(null);
    if (storage) {
      const r = openSample(storage);
      if (!r.ok) return setError(r.error);
    }
    // Without storage the app runs in memory on the fictional sample and saves nothing, so nothing can be lost.
    window.location.assign(SAMPLE_HOME);
  }

  // From the sample, the advisor's own work opens by a full load once the sample flag is cleared (the store picks its key at load).
  function leaveTo(href: string) {
    setError(null);
    if (storage && inSample) {
      const r = leaveSample(storage);
      if (!r.ok) return setError(r.error);
    }
    window.location.assign(href);
  }

  const upload = (cls: string) =>
    own && !inSample ? (
      <Link href="/onboarding" className={cls} data-testid="upload-statements">
        <FileUp className="h-5 w-5" aria-hidden />
        Upload client statements
      </Link>
    ) : (
      <a href={own ? "/onboarding" : UPLOAD_START} onClick={instead(() => leaveTo(own ? "/onboarding" : UPLOAD_START))} className={cls} data-testid="upload-statements">
        <FileUp className="h-5 w-5" aria-hidden />
        Upload client statements
      </a>
    );
  const sample = (
    <a href={SAMPLE_OPEN_START} onClick={instead(trySample)} className={secondary} data-testid="try-sample">
      <PlayCircle className="h-5 w-5" aria-hidden />
      {inSample ? "Continue the sample" : "Try a fictional sample"}
    </a>
  );

  return (
    <div className="space-y-3" data-testid="landing-actions" data-visitor={own || clients > 0 ? "returning" : "new"}>
      <div className="flex flex-wrap items-center gap-3">
        {(own || clients > 0) && !inSample ? (
          <>
            <Link href="/clients" className={primary} data-testid="open-clients">
              <FolderOpen className="h-5 w-5" aria-hidden />
              Open your clients
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            {sample}
          </>
        ) : own ? (
          <>
            <Link href="/sample/return" className={primary} data-testid="return-engagement">
              <FolderOpen className="h-5 w-5" aria-hidden />
              Return to {own}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            {upload(secondary)}
            {sample}
          </>
        ) : (
          <>
            {upload(primary)}
            <a href={MANUAL_START} onClick={instead(() => leaveTo(MANUAL_START))} className={secondary} data-testid="enter-manually">
              <PenLine className="h-5 w-5" aria-hidden />
              Enter holdings manually
            </a>
            {sample}
          </>
        )}
        {summary?.legacyParked && (
          <Link href="/sample/return" className={secondary} data-testid="restore-parked">
            Restore {summary.legacyParked.clientName ?? "your parked engagement"}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
      </div>
      <p className="text-[13px] text-white/75" data-testid="landing-sample-note">
        Statements are read in this browser, not uploaded to a server. The sample is a fictional household with reviewed objectives, kept separately.{" "}
        {clients > 1 ? "Your clients stay saved here, untouched by the sample." : own ? `${own} stays saved here, untouched by the sample.` : "Your work stays in this browser unless you choose to share it."}
      </p>
      {error && (
        <p role="alert" className="text-[13px] text-gold-200" data-testid="landing-error">
          {error}
        </p>
      )}
    </div>
  );
}
