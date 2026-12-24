import * as React from "react";
import { ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/utils/cn";
import type { DiscoveryGuidance, OutstandingItem } from "./discoveryGuidance";
import { PlainStatusBadge } from "./discoveryPrimitives";
import type { DiscoveryMode } from "./discoveryNavigation";
import type { DiscoveryQuestionId } from "@/domain/types";

// Discovery guidance (docs/roadmap/DISCOVERY_GUIDANCE.md): the questionnaire's one count, its two views and the list of
// required questions still open, each with the one action that resolves it.

/** The one completion count, with a single bar. */
export function DiscoveryCount({ guide }: { guide: DiscoveryGuidance }) {
  const pct = guide.required ? Math.round((guide.complete / guide.required) * 100) : 100;
  return (
    <div className="space-y-1.5" data-testid="discovery-progress">
      <p className="text-[15px] font-medium text-ink-900" aria-live="polite">
        {guide.ready ? "Required discovery complete" : `${guide.complete} of ${guide.required} required questions complete`}
      </p>
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-ink-100"
        role="progressbar"
        aria-label="Required discovery"
        aria-valuemin={0}
        aria-valuemax={guide.required}
        aria-valuenow={guide.complete}
      >
        <div className={cn("h-full rounded-full transition-[width]", guide.ready ? "bg-positive-500" : "bg-gold-500")} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Finish required questions (one at a time) or View full questionnaire (every section). */
export function ModeSwitch({ mode, onMode }: { mode: DiscoveryMode; onMode: (m: DiscoveryMode) => void }) {
  const item = (m: DiscoveryMode, label: string) => (
    <button
      type="button"
      aria-pressed={mode === m}
      onClick={() => onMode(m)}
      data-testid={`mode-${m}`}
      className={cn(
        // UI polish PR 7: on a phone each half wraps its label and is a full touch target; from sm up, as before.
        "min-h-11 whitespace-normal rounded-md px-3 py-1 text-[13px] font-medium leading-tight transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300 sm:h-8 sm:min-h-0 sm:py-0",
        mode === m ? "bg-white text-navy-800 shadow-sm ring-1 ring-inset ring-ink-200" : "text-ink-600 hover:text-ink-900",
      )}
    >
      {label}
    </button>
  );
  return (
    <div role="group" aria-label="Questionnaire view" className="grid w-full grid-cols-2 gap-0.5 rounded-lg bg-slatey-100 p-0.5 sm:inline-flex sm:w-auto sm:shrink-0">
      {item("guided", "Finish required questions")}
      {item("full", "View full questionnaire")}
    </div>
  );
}

/** Every required question still open, in questionnaire order: what it needs and the button that goes straight to it. */
export function OutstandingList({ items, onOpen }: { items: OutstandingItem[]; onOpen: (i: OutstandingItem) => void }) {
  if (items.length === 0)
    return (
      <div id="discovery-outstanding" data-testid="discovery-outstanding" className="flex items-center gap-2 rounded-md bg-positive-50 px-4 py-3 text-[13px] text-positive-600">
        <Check className="h-4 w-4" aria-hidden /> Every required question is answered and reviewed.
      </div>
    );
  return (
    <section
      id="discovery-outstanding"
      aria-labelledby="discovery-outstanding-title"
      data-testid="discovery-outstanding"
      className="scroll-mt-24 rounded-md border-l-2 border-gold-500 bg-gold-50/40 ring-1 ring-inset ring-gold-200/70"
    >
      <h3 id="discovery-outstanding-title" className="px-4 pt-3 text-[13px] font-semibold text-ink-900">
        {/* The count is the questionnaire header's (UI polish PR 5, 8d): one indicator of progress. */}
        Still needed
      </h3>
      <ol className="divide-y divide-gold-200/60">
        {items.map((i) => (
          <li
            key={i.question}
            className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-2.5 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]"
            data-testid={`outstanding-${i.question}`}
            data-kind={i.kind}
          >
            <div className="col-start-1 row-start-1 min-w-0">
              <p className="text-[13px] font-medium text-ink-900">{i.label}</p>
              <p className="flex items-center gap-1.5 text-2xs text-ink-500">
                {i.sectionLabel} <PlainStatusBadge status={i.status} />
              </p>
            </div>
            <p className="col-span-2 col-start-1 row-start-2 text-[13px] text-ink-700 sm:col-span-1 sm:col-start-2 sm:row-start-1" data-testid={`outstanding-missing-${i.question}`}>
              {i.missing[0]}
              {i.missing.length > 1 && <span className="text-ink-500"> And {i.missing.length - 1} more.</span>}
            </p>
            <Button
              size="sm"
              variant={i.kind === "review" ? "secondary" : "primary"}
              className="col-start-2 row-start-1 justify-self-end sm:col-start-3"
              onClick={() => onOpen(i)}
              data-testid={`outstanding-go-${i.question}`}
            >
              {i.action}
              <span className="sr-only">: {i.label}</span>
              <ArrowRight className="ml-1 h-3.5 w-3.5" aria-hidden />
            </Button>
          </li>
        ))}
      </ol>
    </section>
  );
}

const primaryLink =
  "inline-flex h-10 items-center gap-1.5 rounded-md bg-navy-700 px-4 text-[14px] font-medium text-white hover:bg-navy-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300";
const secondaryLink =
  "inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium text-navy-700 underline underline-offset-2 hover:text-navy-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300";

/**
 * The page's one primary action for discovery. Open required questions: Finish required questions (the guided view),
 * with drafting kept as a secondary link that says it is a draft. Complete: Continue to the proposal. In the guided view
 * its own Confirm & next is the primary action, so only the drafting link is shown here.
 */
/** Whether the guided view ends on its summary (required discovery complete, no question open in the address). */
export const guidedSummaryShown = (ready: boolean, mode: DiscoveryMode, current?: DiscoveryQuestionId | null) => ready && mode === "guided" && !current;

export function DiscoveryNextAction({
  current,
  ready,
  mode,
  onFinish,
  proposalHref,
  proposalTestId,
  continueLabel,
  draftLabel,
  linkAs: LinkAs,
  finish = true,
}: {
  ready: boolean;
  mode: DiscoveryMode;
  onFinish: () => void;
  proposalHref: string;
  proposalTestId: string;
  continueLabel: string;
  draftLabel: string;
  linkAs: React.ComponentType<{ href: string; className?: string; children: React.ReactNode; "data-testid"?: string }>;
  /** False where the page's next-step bar already offers Finish required questions, so it isn't shown twice. */
  finish?: boolean;
  /** The question open in the guided view, if any (from the address). */
  current?: DiscoveryQuestionId | null;
}) {
  // UI polish PR 5 (8c): the guided view's summary carries the way on to the Proposal, so it isn't offered twice.
  if (guidedSummaryShown(ready, mode, current)) return null;
  if (ready)
    return (
      <div className="flex flex-wrap items-center gap-3" data-next="continue">
        <LinkAs href={proposalHref} className={primaryLink} data-testid={proposalTestId}>
          {continueLabel} <ArrowRight className="h-4 w-4" aria-hidden />
        </LinkAs>
      </div>
    );
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-next="finish">
      {finish && mode === "full" && (
        <button type="button" onClick={onFinish} className={primaryLink} data-testid="finish-required">
          Finish required questions <ArrowRight className="h-4 w-4" aria-hidden />
        </button>
      )}
      <LinkAs href={proposalHref} className={secondaryLink} data-testid={proposalTestId}>
        {draftLabel}
      </LinkAs>
    </div>
  );
}
