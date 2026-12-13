"use client";

import * as React from "react";
import Link from "next/link";
import { Info } from "lucide-react";
import { useWorkspaceSummary } from "@/components/landing/useWorkspaceSummary";
import { useSampleMode } from "./useSampleMode";

const STEPS: [string, string][] = [
  ["Proposal preview", "/engagement/deliver/documents"],
  ["Client objectives", "/engagement/client/goals"],
  ["Accounts & Assets", "/engagement/portfolio/accounts"],
  ["Stratovell AI", "/engagement/proposal"],
];

/** #123: shown on every app page of a tab that is in the fictional sample, with the way back to the advisor's own work. */
export function SampleBanner() {
  const mode = useSampleMode();
  const { summary } = useWorkspaceSummary();
  if (!mode?.sample) return null;
  const own = summary?.saved ? summary.clientName ?? "your engagement" : null;
  return (
    <div role="region" aria-label="Sample proposal" className="border-b border-gold-200 bg-gold-50 px-6 lg:px-10 py-2.5 text-[13px] text-ink-800" data-testid="sample-banner">
      <div className="max-w-[1500px] mx-auto flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <Info className="h-4 w-4 text-gold-700" aria-hidden />
          Sample proposal: a fictional household. Changes stay in the sample.
        </span>
        {mode.leftElsewhere ? (
          <span className="text-ink-700" data-testid="sample-left-elsewhere">
            You left the sample in another tab. This tab still saves only to the sample.{" "}
            <button type="button" className="underline underline-offset-2 font-medium text-navy-700" onClick={() => window.location.reload()}>
              Reload to open your own work
            </button>
          </span>
        ) : (
          <>
            <span className="hidden sm:inline text-ink-600">
              Walk through it:{" "}
              {STEPS.map(([label, href], i) => (
                <React.Fragment key={href}>
                  {i > 0 && " → "}
                  <Link href={href} className="underline underline-offset-2 hover:text-ink-900">
                    {label}
                  </Link>
                </React.Fragment>
              ))}
            </span>
            {/* #123: connecting Claude, sharing and reviewing all happen on Stratovell AI. */}
            <Link href="/engagement/proposal" className="font-medium text-navy-700 hover:text-navy-900 underline underline-offset-2" data-testid="sample-use-in-claude">
              Create the proposal with Claude
            </Link>
            <Link href="/sample/return" className="ml-auto font-medium text-navy-700 hover:text-navy-900 underline underline-offset-2" data-testid="sample-leave">
              {own ? `Return to ${own}` : "Start your own engagement"}
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
