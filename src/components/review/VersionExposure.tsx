"use client";

// PR 8 (docs/roadmap/OKAFOR_ACCEPTANCE.md): an approved version's exposure on Deliver, read only. It is computed from
// the version alone (its frozen holdings, accounts and classifications) by the same desk and wording as the advisor
// record's R4 page, so the screen and the record never disagree and a later edit to the workspace never changes it.
import * as React from "react";
import { ChevronDown } from "lucide-react";
import type { ApprovedSnapshot } from "@/domain/types";
import {
  bucketBasisText,
  exposureCoverageText,
  exposureDimensionNote,
  exposureDimensionTitle,
  exposureDimensionsShown,
  exposureOmittedText,
  exposurePct,
  exposurePts,
  versionExposure,
} from "@/engines/versionExposure";
import { cn } from "@/utils/cn";
import { formatCalendarDate } from "@/utils/formatting";

// Label, today, approved and change share one line on a phone; the basis drops below. Five columns from `sm` up.
const ROW = "grid grid-cols-[minmax(0,1fr)_3.5rem_3.75rem_3.75rem] sm:grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_5rem_minmax(0,1.1fr)] gap-x-2 sm:gap-x-3 items-baseline";

export function VersionExposure({ snapshot }: { snapshot: ApprovedSnapshot }) {
  const x = React.useMemo(() => versionExposure(snapshot), [snapshot]);
  return (
    <details className="group rounded-md border border-ink-100 bg-white" data-testid={`version-exposure-${snapshot.version}`}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 text-[13px] font-medium text-ink-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-navy-600 [&::-webkit-details-marker]:hidden">
        <ChevronDown aria-hidden className="h-3.5 w-3.5 -rotate-90 text-ink-500 transition-transform group-open:rotate-0 motion-reduce:transition-none" />
        Exposure in version {snapshot.version}
      </summary>
      <div className="space-y-4 border-t border-ink-100 px-3 py-3">
        {x.kind === "not_frozen" ? (
          <p className="text-[12px] text-ink-600" data-testid="version-exposure-not-frozen">
            Version {snapshot.version} was approved before classifications were kept with each version, so its exposure can&apos;t be shown as it was
            approved. Its documents print what was approved then; the Exposure section shows today&apos;s workspace.
          </p>
        ) : (
          <>
            <p className="text-[12px] text-ink-600">
              The investment scope ({x.desk.scope.accounts.map((a) => a.name).join(", ") || "no account"}) today and with the approved actions, from this
              version&apos;s frozen holdings and classifications, as the advisor record prints it. A holding no source classifies is shown as not available,
              never counted as zero.
              {x.exposure.unvalued.length > 0 ? ` Not valued, so in no bucket: ${x.exposure.unvalued.map((u) => u.name).join(", ")}.` : ""}
            </p>
            {exposureDimensionsShown(x.exposure).map((d) => (
              <section key={d} aria-labelledby={`vx-${snapshot.id}-${d}`} data-testid={`version-exposure-${d}`}>
                <h4 id={`vx-${snapshot.id}-${d}`} className="text-[13px] font-semibold text-ink-900">
                  {exposureDimensionTitle(x.exposure, d)}
                </h4>
                <p className="mt-0.5 text-[12px] text-ink-600">
                  {exposureCoverageText(x.exposure, d)} {exposureDimensionNote(x.exposure, d)}
                </p>
                <div role="table" aria-label={`${exposureDimensionTitle(x.exposure, d)} in version ${snapshot.version}`} className="mt-2 text-[12px]">
                  <div role="row" className={cn(ROW, "border-b border-ink-100 pb-1 text-[11px] text-ink-500")}>
                    <span role="columnheader">{exposureDimensionTitle(x.exposure, d)}</span>
                    <span role="columnheader" className="text-right">Today</span>
                    <span role="columnheader" className="text-right">Approved</span>
                    <span role="columnheader" className="text-right">Change</span>
                    <span role="columnheader" className="hidden sm:block">Basis</span>
                  </div>
                  {x.exposure.dimensions[d].buckets.map((b) => (
                    <div role="row" key={b.id} className={cn(ROW, "border-b border-ink-50 py-1 last:border-b-0", b.kind !== "known" && "text-ink-600")}>
                      <span role="cell" className="hyphens-auto break-words text-ink-900">{b.label}</span>
                      <span role="cell" className="text-right tabular-nums">{exposurePct(b.currentPct)}</span>
                      <span role="cell" className="text-right tabular-nums">{exposurePct(b.proposedPct)}</span>
                      <span role="cell" className="text-right tabular-nums">{exposurePts(b.deltaPts)}</span>
                      <span role="cell" className="col-span-4 text-[11px] text-ink-500 sm:col-span-1 sm:text-[12px]">{bucketBasisText(b)}</span>
                    </div>
                  ))}
                </div>
              </section>
            ))}
            <p className="text-[12px] text-ink-600">
              {exposureOmittedText(x.exposure) ? `${exposureOmittedText(x.exposure)} ` : ""}
              {x.exposure.sources.length > 0
                ? `Classification sources: ${x.exposure.sources.map((s) => `${s.label}${s.asOf ? ` (as of ${formatCalendarDate(s.asOf.slice(0, 10))})` : ""}`).join("; ")}.`
                : "No classification source was used: no holding in this version has a verified or advisor-entered classification."}
            </p>
          </>
        )}
      </div>
    </details>
  );
}
