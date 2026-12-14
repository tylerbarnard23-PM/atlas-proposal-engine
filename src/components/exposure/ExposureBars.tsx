"use client";

import * as React from "react";
import type { ExposureBasis, ExposureBucket, ExposurePart } from "@/engines/exposureEngine";
import { formatPercent } from "@/utils/formatting";
import { cn } from "@/utils/cn";

// PR 4: one row per bucket: a thin current bar over a thicker proposed bar, each segmented by basis. Tiers differ by
// fill pattern, not by hue, so they read in greyscale and for colour-blind advisors.

export const BASIS_LABEL: Record<ExposureBasis, string> = {
  verified: "Verified source",
  advisor_entered: "Advisor-entered",
  recorded: "As recorded on the holding",
  not_available: "Not available",
};
const BASIS_ORDER: ExposureBasis[] = ["verified", "advisor_entered", "recorded", "not_available"];

const fill = (basis: ExposureBasis): React.CSSProperties => {
  switch (basis) {
    case "verified":
      return { background: "var(--color-navy-700)" };
    case "advisor_entered":
      return { background: "repeating-linear-gradient(135deg, var(--color-navy-600) 0 3px, var(--color-navy-200) 3px 6px)" };
    case "recorded":
      return { background: "var(--color-navy-300)" };
    case "not_available":
      return { background: "transparent", outline: "1px dashed var(--color-ink-400, #94a3b8)", outlineOffset: "-1px" };
  }
};

// A bucket the dimension doesn't apply to (a fund or bond under industry): drawn quiet, whatever its basis.
const NOT_APPLICABLE: React.CSSProperties = { background: "var(--color-ink-200, #e2e8f0)" };

export function BasisSwatch({ basis }: { basis: ExposureBasis | "not_applicable" }) {
  return <span aria-hidden className="inline-block h-3 w-5 rounded-[2px] align-middle" style={basis === "not_applicable" ? NOT_APPLICABLE : fill(basis)} />;
}

/** The bases present among the buckets the dimension applies to, and whether any bucket is not applicable. */
export function basesIn(buckets: ExposureBucket[]): { bases: Set<ExposureBasis>; notApplicable: boolean } {
  return {
    bases: new Set(buckets.filter((b) => b.kind !== "not_applicable").flatMap((b) => b.parts.map((p) => p.basis))),
    notApplicable: buckets.some((b) => b.kind === "not_applicable"),
  };
}

export function BasisLegend({ present, notApplicable = false }: { present: Set<ExposureBasis>; notApplicable?: boolean }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-600" aria-label="How each amount is sourced">
      {BASIS_ORDER.filter((b) => present.has(b)).map((b) => (
        <li key={b} className="flex items-center gap-1.5">
          <BasisSwatch basis={b} />
          {BASIS_LABEL[b]}
        </li>
      ))}
      {notApplicable && (
        <li className="flex items-center gap-1.5">
          <BasisSwatch basis="not_applicable" />
          Doesn&apos;t apply
        </li>
      )}
    </ul>
  );
}

function Bar({ parts, side, total, max, thick, quiet }: { parts: ExposurePart[]; side: "current" | "proposed"; total: number; max: number; thick?: boolean; quiet?: boolean }) {
  const segs = BASIS_ORDER.flatMap((basis) => {
    const v = parts.filter((p) => p.basis === basis).reduce((a, p) => a + p[side], 0);
    return v > 0 && total > 0 ? [{ basis, w: (v / total) * 100 }] : [];
  });
  return (
    <div className={cn("relative w-full", thick ? "h-3" : "h-1.5")}>
      <div className="absolute inset-y-0 left-0 flex" style={{ width: `${max > 0 ? Math.min(100, (segs.reduce((a, s) => a + s.w, 0) / max) * 100) : 0}%` }}>
        {segs.map((s) => (
          <span key={s.basis} className="h-full first:rounded-l-[2px] last:rounded-r-[2px]" style={{ ...(quiet ? NOT_APPLICABLE : fill(s.basis)), flexGrow: s.w, flexBasis: 0 }} />
        ))}
      </div>
    </div>
  );
}

const delta = (pts: number | null) => {
  if (pts == null) return "—";
  if (Math.abs(pts) < 0.05) return "no change";
  return `${pts > 0 ? "+" : "−"}${Math.abs(pts).toFixed(1)} pts`;
};

/** `compare` false (the working draft changes nothing here): one bar and one figure, no repeated "no change". */
export function BucketRows({ buckets, totals, compare = true }: { buckets: ExposureBucket[]; totals: { current: number; proposed: number }; compare?: boolean }) {
  const max = Math.max(1, ...buckets.flatMap((b) => [b.currentPct ?? 0, compare ? b.proposedPct ?? 0 : 0]));
  const sources = (b: ExposureBucket) => (b.kind === "not_applicable" ? "doesn't apply" : [...new Set(b.parts.map((p) => BASIS_LABEL[p.basis]))].join(", "));
  return (
    <ol className="divide-y divide-ink-100" aria-label={compare ? "Exposure by bucket, current then proposed" : "Exposure by bucket"}>
      {buckets.map((b) => (
        <li key={b.id} className={cn("grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 py-3 sm:items-center", compare ? "sm:grid-cols-[13rem_1fr_9rem_6rem]" : "sm:grid-cols-[13rem_1fr_5rem]")}>
          <div className={cn("text-sm", b.kind === "known" ? "text-ink-900" : "text-ink-500")}>
            {b.label}
            <span className="sr-only">. Source: {sources(b)}.</span>
          </div>
          <div className="col-span-2 row-start-2 space-y-1 sm:col-span-1 sm:row-start-auto" aria-hidden>
            {compare && <Bar parts={b.parts} side="current" total={totals.current} max={max} quiet={b.kind === "not_applicable"} />}
            <Bar parts={b.parts} side={compare ? "proposed" : "current"} total={compare ? totals.proposed : totals.current} max={max} thick quiet={b.kind === "not_applicable"} />
          </div>
          {compare ? (
            <>
              <div className="text-right text-sm tabular-nums text-ink-800">
                <span className="text-ink-500">{formatPercent(b.currentPct)}</span>
                <span className="sr-only"> current, </span>
                <span aria-hidden className="px-1 text-ink-400">to</span>
                {formatPercent(b.proposedPct)}
                <span className="sr-only"> proposed</span>
              </div>
              <div className={cn("hidden text-right text-xs tabular-nums sm:block", b.deltaPts && b.deltaPts > 0.05 ? "text-navy-700" : b.deltaPts && b.deltaPts < -0.05 ? "text-gold-700" : "text-ink-400")}>{delta(b.deltaPts)}</div>
            </>
          ) : (
            <div className="text-right text-sm tabular-nums text-ink-800">{formatPercent(b.currentPct)}</div>
          )}
        </li>
      ))}
    </ol>
  );
}
