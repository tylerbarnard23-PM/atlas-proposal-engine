"use client";

import * as React from "react";
import Link from "next/link";
import { stageHref } from "@/lib/legacyRoutes";
import { CheckCircle2, ChevronDown, CircleAlert } from "lucide-react";
import { useNextAction } from "@/hooks/useNextAction";
import { useFirmReturn } from "@/hooks/useFirmReturn";
import { useStepTarget } from "@/components/engagement/StageNav";
import { readinessPillState } from "@/engines/deliverState";
import { READINESS_STAGES, STAGE_LABEL } from "@/engines/readinessTasks";
import { cn } from "@/utils/cn";

// Always-visible proposal status in the top bar: the one readiness count (Task 2), amber while work remains (click for
// the items, grouped by stage, each linking to where it's fixed), green once the final PDF is unlocked. Task 7b: once
// green it names the version step the next action names (approve, issue, issued), never "ready" for a version that
// doesn't exist or no longer matches.
export function ReadinessPill() {
  const { view, latest, proposal, action } = useNextAction();
  const pill = readinessPillState(view, latest, proposal);
  const firmReturn = useFirmReturn();
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  // Review of #150: ready, with work in the working proposal: amber, and it opens that work (the next action).
  if (view.ready && pill.tone === "warning") return <WorkPill href={action.href} text={pill.text} />;

  if (view.ready) {
    return (
      <Link
        href="/engagement/deliver/review"
        data-testid="readiness-pill"
        title={pill.text}
        className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full bg-positive-50 text-positive-600 ring-1 ring-positive-500/50 px-3 h-7 text-[12px] font-semibold"
      >
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{pill.text}</span>
      </Link>
    );
  }

  return (
    <div className="relative min-w-0" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        data-testid="readiness-pill"
        title={pill.text}
        className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full bg-warning-50 text-warning-600 ring-1 ring-warning-500/40 px-3 h-7 text-[12px] font-semibold"
      >
        <CircleAlert className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{pill.text}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-lg bg-paper shadow-elevated ring-1 ring-ink-100 p-3 z-50" data-testid="readiness-menu">
          {READINESS_STAGES.filter((s) => view.byStage[s].length).map((s) => (
            <div key={s} className="mb-2 last:mb-0" data-stage={s}>
              <div className="text-[12px] font-semibold text-ink-500 px-2 pb-1">{STAGE_LABEL[s]}</div>
              <ul>
                {view.byStage[s].map((i) => (
                  <li key={i.code}>
                    <Link href={firmReturn(stageHref(i.href))} onClick={() => setOpen(false)} className="block rounded-md px-2 py-1.5 text-[13px] text-navy-700 hover:bg-slatey-50">
                      {i.todo}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The amber pill for work in the working proposal; it opens that work (the router is only needed here). */
function WorkPill({ href, text }: { href: string; text: string }) {
  const step = useStepTarget(href);
  return (
    <button
      type="button"
      onClick={step.go}
      data-testid="readiness-pill"
      data-tone="warning"
      title={text}
      className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full bg-warning-50 text-warning-600 ring-1 ring-warning-500/40 px-3 h-7 text-[12px] font-semibold"
    >
      <CircleAlert className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{text}</span>
    </button>
  );
}
