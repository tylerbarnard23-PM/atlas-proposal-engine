"use client";

import Link from "next/link";
import { CheckCircle2, CircleAlert, FileUp } from "lucide-react";
import { useNextAction } from "@/hooks/useNextAction";
import { useStepTarget } from "@/components/engagement/StageNav";
import { readinessPillState, SHARE_FIRST_PILL } from "@/engines/deliverState";
import { READINESS_LIST, STATEMENT_STEP } from "@/engines/nextAction";

// Always-visible proposal status in the top bar: the one readiness count (Task 2), amber while work remains, green once
// the final PDF is unlocked. Task 7b: once green it names the version step the next action names (approve, issue,
// issued), never "ready" for a version that doesn't exist or no longer matches. Final usability task 7: before any
// portfolio evidence it says where to start, with no count, and opens the statement step (where holdings can also be
// entered by hand); while checks fail it opens the one full list, on Deliver › Approve & present, and lists nothing itself.

// On a phone the pill keeps its words (final usability tasks 7 and 8b): it has the top bar's second row to itself, so it
// wraps within the screen's width rather than cutting the text, and it is a 44px touch target.
const PILL = "inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full px-3 min-h-7 py-1 text-left text-[12px] leading-[1.15] font-semibold break-words max-sm:min-h-11 max-sm:px-3.5 max-sm:text-[13px]";
const ICON = "h-3.5 w-3.5 shrink-0";

export function ReadinessPill() {
  const { view, latest, proposal, action, evidence } = useNextAction();
  const pill = readinessPillState(view, latest, proposal, evidence);

  if (pill.tone === "start") {
    return (
      <Link href={STATEMENT_STEP} data-testid="readiness-pill" data-tone="start" className={`${PILL} bg-navy-50 text-navy-700 ring-1 ring-navy-200 hover:ring-navy-300`}>
        <FileUp className={ICON} aria-hidden /> <span>{pill.text}</span>
      </Link>
    );
  }

  // Review of #150: ready, with work in the working proposal: amber, and it opens that work (the next action). The
  // share-first pill opens the share step the next action names, also while a Proposal check is still open.
  if ((view.ready && pill.tone === "warning") || pill.text === SHARE_FIRST_PILL) return <WorkPill href={action.href} text={pill.text} />;

  if (view.ready) {
    return (
      <Link href="/engagement/deliver/review" data-testid="readiness-pill" title={pill.text} className={`${PILL} bg-positive-50 text-positive-600 ring-1 ring-positive-500/50`}>
        <CheckCircle2 className={ICON} aria-hidden /> <span>{pill.text}</span>
      </Link>
    );
  }

  return (
    <Link href={READINESS_LIST} data-testid="readiness-pill" data-tone="warning" title="Open the list on Approve & present" className={`${PILL} bg-warning-50 text-warning-600 ring-1 ring-warning-500/40 hover:ring-warning-500`}>
      <CircleAlert className={ICON} aria-hidden /> <span>{pill.text}</span>
    </Link>
  );
}

/** The amber pill for work in the working proposal; it opens that work (the router is only needed here). */
function WorkPill({ href, text }: { href: string; text: string }) {
  const step = useStepTarget(href);
  return (
    <button type="button" onClick={step.go} data-testid="readiness-pill" data-tone="warning" title={text} className={`${PILL} bg-warning-50 text-warning-600 ring-1 ring-warning-500/40`}>
      <CircleAlert className={ICON} aria-hidden /> <span>{text}</span>
    </button>
  );
}
