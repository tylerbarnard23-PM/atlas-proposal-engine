"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Check } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import { useNextAction } from "@/hooks/useNextAction";
import { stageMarkers } from "@/engines/deliverState";
import { useReadinessNudge } from "@/components/proposal/readinessNudge";
import { FIRM_PAGES, STAGE_SECTIONS, STAGES, sectionHref, stageOfPath, type Stage } from "@/lib/legacyRoutes";
import { stepTarget, viewAlreadyOpen } from "@/lib/nextStepTarget";
import { cn } from "@/utils/cn";

// Task 3: the engagement's primary navigation. Four stages, each one screen (the household is named in the top bar). Stages are not
// gates: any can be opened. A stage shows done once nothing it holds is outstanding.

export function StageRail() {
  const pathname = usePathname() ?? "";
  const current = stageOfPath(pathname)?.stage ?? null;
  const hydrated = useAtlasStore((s) => s.hasHydrated);
  const { view, holdings, status } = useNextAction();
  const nudged = useReadinessNudge();
  const done = stageMarkers({ view, holdings, status });
  return (
    <nav aria-label="Engagement stages" className="border-b border-ink-100 bg-paper" data-testid="stage-rail">
      <div className="mx-auto flex max-w-[1500px] items-center px-4 lg:px-10">
        <ol className="-mb-px flex min-w-0 flex-1 items-center justify-between overflow-x-auto sm:justify-start sm:gap-6">
          {STAGES.map((st, i) => {
            const isCurrent = current === st.id;
            const isDone = hydrated && done[st.id];
            const holdsWork = hydrated && nudged && view.byStage[st.id].length > 0;
            return (
              <li key={st.id} className="shrink-0">
                <Link
                  href={sectionHref(st.id)}
                  aria-current={isCurrent ? "page" : undefined}
                  data-stage={st.id}
                  className={cn(
                    "relative flex items-center gap-1.5 whitespace-nowrap px-1 pb-3 pt-3 text-[13px] font-semibold sm:gap-2 sm:px-1.5 sm:text-[14px]",
                    isCurrent ? "text-ink-900" : "text-ink-500 hover:text-ink-900",
                    isCurrent && "after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:rounded-t after:bg-gold-400",
                    holdsWork && "rounded-md bg-warning-50 ring-2 ring-warning-500",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "inline-flex h-5 w-5 items-center justify-center rounded-full border text-[11px] sm:h-6 sm:w-6 sm:text-[12px]",
                      isDone ? "border-navy-900 bg-navy-900 text-white" : isCurrent ? "border-gold-400 text-ink-900" : "border-ink-200 text-ink-500",
                    )}
                  >
                    {isDone ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
                  </span>
                  {st.label}
                  {isDone && <span className="sr-only"> (done)</span>}
                </Link>
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}

/** A stage's sections (or Firm's pages) as one row of tabs. Each section is today's page, unchanged. */
export function SectionTabs() {
  const pathname = usePathname() ?? "";
  const at = stageOfPath(pathname);
  const firm = FIRM_PAGES.some((p) => pathname.startsWith(p.href));
  if (!pathname.startsWith("/engagement/") && !firm) return null;
  const tabs = firm
    ? FIRM_PAGES.map((p) => ({ href: p.href, label: p.label, active: pathname.startsWith(p.href) }))
    : at
      ? STAGE_SECTIONS[at.stage].filter((s) => s.tab !== false).map((s) => ({ href: sectionHref(at.stage, s.id), label: s.label, active: s.id === at.section }))
      : [];
  if (tabs.length < 2) return null;
  return (
    <nav aria-label={firm ? "Firm settings" : "Sections"} className="mb-5 -mx-1 overflow-x-auto" data-testid="section-tabs">
      <ul className="flex w-max gap-1 rounded-lg bg-ink-50 p-1">
        {tabs.map((t) => (
          <li key={t.href}>
            <Link
              href={t.href}
              aria-current={t.active ? "page" : undefined}
              className={cn(
                "block whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-medium",
                t.active ? "bg-paper text-ink-900 shadow-card" : "text-ink-600 hover:text-ink-900",
              )}
            >
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Scroll to an element by id and move focus to it, once it has rendered (sections load after the page). */
export function focusAnchor(id: string, attempts = 40) {
  const el = document.getElementById(id);
  if (!el) {
    if (attempts > 0) setTimeout(() => focusAnchor(id, attempts - 1), 50);
    return;
  }
  el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  // Task 7: focus the control that resolves the item when the section marks one, not the section itself.
  const control = el.querySelector<HTMLElement>("[data-resolve]:not([disabled])");
  const target = control ?? el;
  if (!control && !el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  target.focus({ preventScroll: true });
  el.classList.add("ring-2", "ring-gold-400", "ring-offset-2");
  setTimeout(() => el.classList.remove("ring-2", "ring-gold-400", "ring-offset-2"), 2000);
}

/**
 * The one next action. On a phone it is a bar fixed to the bottom of the screen; on a wide screen it heads the page.
 * Its button names the action (discovery guidance) and moves to the item on this page, or opens the page that holds it. When the item is
 * on this page but needs another query (Accounts and ?review=1), the address is updated in place first, so the page
 * opens the item, and focus then lands on the control that resolves it.
 */
/** Opens an action's target the way the next step does: in place when it is on this page, focusing its control. */
export function useStepTarget(href: string) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const t = stepTarget({ pathname, search: typeof window === "undefined" ? "" : window.location.search }, href);
  const go = () => {
    if (t.mode === "open") return router.push(t.href);
    if (t.mode === "update") {
      router.replace(t.href, { scroll: false });
      if (t.anchor) focusAnchor(t.anchor);
      return;
    }
    if (t.anchor) return focusAnchor(t.anchor);
    // The item is this section itself: bring its heading into view and focus it.
    const h = document.querySelector<HTMLElement>("main h1");
    if (h) {
      h.id ||= "section-heading";
      focusAnchor(h.id);
    }
  };
  return { t, go };
}

export function NextStep() {
  const hydrated = useAtlasStore((s) => s.hasHydrated);
  const { action } = useNextAction();
  const { go } = useStepTarget(action.href);
  // Discovery guidance: when the view the action opens is already showing (the guided questionnaire), that view holds
  // the one primary action, so the bar keeps the label and drops its button.
  const pathname = usePathname() ?? "";
  const params = useSearchParams();
  const atView = viewAlreadyOpen({ pathname, search: params ? `?${params.toString()}` : "" }, action.href);
  if (!hydrated) return null;
  return (
    <section
      aria-label="Next step"
      data-testid="next-step"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-ink-100 bg-paper px-4 py-3 shadow-[0_-6px_20px_rgba(10,22,40,0.06)] lg:static lg:z-auto lg:mb-5 lg:rounded-lg lg:border lg:px-5 lg:shadow-none"
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[12px] text-ink-500">Next step</div>
          {/* Final usability task 7: the step's words wrap on a phone rather than being cut. */}
          <div className="break-words font-serif text-[15px] leading-snug text-ink-900 sm:text-[16px] lg:text-[19px]" data-testid="next-label">
            {action.label}
          </div>
        </div>
        {!atView && <button
          type="button"
          onClick={go}
          data-testid="next-go"
          className="inline-flex h-10 max-sm:h-11 shrink-0 items-center gap-1.5 rounded-md bg-navy-900 px-4 text-[14px] font-medium text-white hover:bg-navy-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400 focus-visible:ring-offset-2"
        >
          {action.button} <ArrowRight className="h-4 w-4" aria-hidden />
        </button>}
      </div>
    </section>
  );
}
