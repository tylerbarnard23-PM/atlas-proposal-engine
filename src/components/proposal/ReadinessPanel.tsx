"use client";

import * as React from "react";
import Link from "next/link";
import { stageHref } from "@/lib/legacyRoutes";
import { ArrowRight, CheckCircle2, ChevronRight, FileUp, ListChecks } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import { useWorkspaceReadiness } from "@/hooks/useWorkspaceReadiness";
import { useFirmReturn } from "@/hooks/useFirmReturn";
import { useReadinessNudge } from "@/components/proposal/readinessNudge";
import { foldReadiness, READINESS_STAGES, STAGE_LABEL, type ReadinessItem, type ReadinessView } from "@/engines/readinessTasks";
import { hasPortfolioEvidence, READINESS_LIST, STATEMENT_STEP } from "@/engines/nextAction";
import type { PillTone } from "@/engines/deliverState";
import { cn } from "@/utils/cn";

// Task 2 (docs/roadmap/UNIFIED_READINESS.md): the one readiness panel. The count is the failing readiness checks
// (the same number as the top bar); items are grouped by the stage that resolves them, each with a direct link.
// Optional improvements and information sit apart, collapsed, and never count. Final usability task 7: the panel (the
// full list) renders only on Deliver › Approve & present, at #readiness; other screens show `ReadinessLine`.

export const countLine = (n: number) => `${n} to resolve before the final PDF`;

/**
 * Final usability task 7: the one line other screens show instead of the list (the PDF tab, Contents, the engagement
 * overview). The same count from the same view, and a link to the one full list on Deliver › Approve & present; before
 * any portfolio evidence, where to start instead of a count.
 */
export function readinessLine({ ready, count, evidence }: { ready: boolean; count: number; evidence: boolean }): { tone: PillTone; text: string; link: { href: string; label: string } } {
  if (!evidence) return { tone: "start", text: "Start by adding a statement.", link: { href: STATEMENT_STEP, label: "Add a statement" } };
  if (!ready) return { tone: "warning", text: `${countLine(count)}.`, link: { href: READINESS_LIST, label: "See the list on Approve & present" } };
  return { tone: "positive", text: "Ready for the final PDF.", link: { href: "/engagement/deliver/review", label: "Approve & present" } };
}

const LINE = {
  start: { Icon: FileUp, ring: "ring-navy-200", icon: "text-navy-600" },
  warning: { Icon: ListChecks, ring: "ring-warning-500/40", icon: "text-warning-500" },
  positive: { Icon: CheckCircle2, ring: "ring-positive-500/50", icon: "text-positive-500" },
} as const;

/** `quietBeforeEvidence`: the screen already shows where to start (the engagement overview's start card). */
export function ReadinessLine({ className, quietBeforeEvidence = false }: { className?: string; quietBeforeEvidence?: boolean }) {
  const { view } = useWorkspaceReadiness();
  const accounts = useAtlasStore((s) => s.accounts.length);
  const holdings = useAtlasStore((s) => s.holdings.length);
  // Review fix round 1: an approved version counts as evidence, as it does for the pill (the count, never "start").
  const versions = useAtlasStore((s) => s.snapshots.length);
  const evidence = hasPortfolioEvidence({ accounts, holdings }) || versions > 0;
  if (!evidence && quietBeforeEvidence) return null;
  const line = readinessLine({ ready: view.ready, count: view.count, evidence });
  const { Icon, ring, icon } = LINE[line.tone];
  return (
    <p role="status" data-testid="readiness-line" data-count={view.count} className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-paper px-4 py-3 text-[13.5px] text-ink-800 ring-1", ring, className)}>
      <Icon className={cn("h-4 w-4 shrink-0", icon)} aria-hidden />
      <span>{line.text}</span>
      <Link href={line.link.href} className="inline-flex items-center gap-1 font-medium text-navy-700 underline underline-offset-2 hover:text-navy-900">
        {line.link.label} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
      </Link>
    </p>
  );
}

function ItemText({ item }: { item: ReadinessItem }) {
  return (
    <div data-kind={item.kind} data-code={item.code}>
      <details className="group/item">
        <summary className="cursor-pointer list-none flex items-start gap-1.5 text-[13.5px] text-ink-900">
          <ChevronRight className="h-3.5 w-3.5 mt-[3px] shrink-0 text-ink-400 transition-transform group-open/item:rotate-90" aria-hidden />
          <span>{item.todo}</span>
        </summary>
        <div className="pl-5 pt-1 text-[12.5px] text-ink-600 space-y-1">
          <p>{item.why}</p>
          {item.detail && item.detail !== item.why && <p className="text-ink-500">{item.detail}</p>}
        </div>
      </details>
      {/* PR 2: each open discovery item links straight to its question, with what keeps it open. */}
      {item.links && item.links.length > 0 && (
        <ul className="pl-5 pt-1 space-y-0.5 text-[12.5px]" data-testid={`readiness-links-${item.code}`}>
          {item.links.map((l) => (
            <li key={l.href} className="text-ink-600">
              <Link href={l.href} className="font-medium text-navy-700 underline underline-offset-2 hover:text-navy-900">
                {l.label}
              </Link>
              <span className="text-ink-500"> {l.issue.startsWith(`${l.label}: `) ? l.issue.slice(l.label.length + 2) : l.issue}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * One row per remedy (FINAL_UI_UX_POLISH_PLAN.md 8m): the items it resolves, and one button named for what it does, in
 * the engine's words.
 */
function Item({ items }: { items: ReadinessItem[] }) {
  const firmReturn = useFirmReturn();
  const [first] = items;
  const label = first.action ?? (first.kind === "required" ? "Fix" : "Open");
  return (
    <li className="flex items-start gap-3 py-2 border-b border-ink-100 last:border-b-0">
      <div className="flex-1 min-w-0 space-y-1">
        {items.map((i) => (
          <ItemText key={i.code} item={i} />
        ))}
      </div>
      <Link
        href={firmReturn(stageHref(first.href))}
        className="shrink-0 inline-flex items-center gap-1 rounded-md bg-paper ring-1 ring-ink-200 px-2.5 h-7 text-[12px] font-medium text-navy-700 hover:ring-navy-300"
        aria-label={`${label} in ${first.place}: ${items.map((i) => i.todo).join("; ")}`}
        data-testid="readiness-go"
      >
        {label} <ArrowRight className="h-3 w-3" aria-hidden />
      </Link>
    </li>
  );
}

function Extra({ label, items, testId }: { label: string; items: ReadinessItem[]; testId: string }) {
  if (!items.length) return null;
  return (
    <details className="group/more mt-2" data-testid={testId}>
      <summary className="cursor-pointer list-none inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-700">
        <ChevronRight className="h-3.5 w-3.5 text-ink-400 transition-transform group-open/more:rotate-90" aria-hidden />
        {label} ({items.length})
      </summary>
      <ul className="mt-1 pl-1">
        {items.map((i) => (
          <Item key={i.code} items={[i]} />
        ))}
      </ul>
    </details>
  );
}

export function ReadinessGroups({ view }: { view: ReadinessView }) {
  return (
    <>
      {READINESS_STAGES.filter((s) => view.byStage[s].length).map((s) => (
        <div key={s} data-stage={s} className="pt-2">
          <h3 className="text-[12.5px] font-semibold text-ink-500">{STAGE_LABEL[s]}</h3>
          <ul>
            {foldReadiness(view.byStage[s]).map((g) => (
              <Item key={g[0].code} items={g} />
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

export function ReadinessPanel({ className }: { className?: string }) {
  const { view, checks } = useWorkspaceReadiness();
  const nudged = useReadinessNudge();
  return (
    <section
      id="readiness"
      role="status"
      aria-label="Readiness for the final PDF"
      data-testid="readiness-panel"
      data-count={view.count}
      className={cn(
        "scroll-mt-24 rounded-lg bg-paper ring-1 px-5 py-4 transition-shadow",
        view.ready ? "ring-positive-500/50" : "ring-warning-500/40",
        nudged && !view.ready && "ring-2 ring-warning-500 shadow-[0_0_0_6px_rgba(160,120,21,0.18)]",
        className
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {view.ready ? <CheckCircle2 className="h-5 w-5 text-positive-500" aria-hidden /> : <ListChecks className="h-5 w-5 text-warning-500" aria-hidden />}
        <h2 className="font-serif text-[17px] text-ink-900 flex-1 min-w-[200px]">{view.ready ? "Ready for the final PDF" : countLine(view.count)}</h2>
        {/* Task 9 screen review: no action of its own once ready. Its version button offered approval while recommendations
            waited or a version was already issued; the next-step bar above carries the one next action. */}
      </div>
      {view.ready ? (
        <p className="mt-1 text-[13px] text-ink-600">All {checks.length} readiness checks pass.</p>
      ) : (
        <ReadinessGroups view={view} />
      )}
      {(view.optional.length > 0 || view.info.length > 0) && (
        <div className="mt-2 pt-1 border-t border-ink-100">
          <Extra label="Optional" items={view.optional} testId="readiness-optional" />
          <Extra label="For information" items={view.info} testId="readiness-info" />
        </div>
      )}
    </section>
  );
}
