"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { FilePlus2 } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import { Button } from "@/components/ui/Button";
import { newProposalPlan } from "@/engines/proposalScope";
import { Dialog } from "@/components/recommendations/ApproveVersion";

// REPEAT_PROPOSALS.md: Prepare the next proposal from the current recorded holdings, keeping every approved version as it
// is (FINAL_UI_UX_POLISH_PLAN.md 8j: the action's one name, also on Deliver and as the next step after issue).
// Offered only when the working proposal still holds a version's recommendations (newProposalPlan); confirming calls the
// store, which re-reads the workspace and applies the same plan. Holdings are never changed and no earlier trade is taken
// as executed: if the client carried one out, the advisor records it as a holding change from the next statement.

export interface NewProposalStarted {
  setAside: number;
  version: number;
}

/** What the set-aside would do now, in one sentence, or null when there's nothing from a version to set aside. */
export function useNewProposalOffer(): { count: number; version: number } | null {
  const state = useAtlasStore();
  return React.useMemo(() => {
    const plan = newProposalPlan(state, "");
    return plan.ok ? { count: plan.setAside, version: plan.version } : null;
  }, [state]);
}

export function newProposalConsequence(o: { count: number; version: number }): string {
  const n = o.count;
  return `Takes the ${n} recommendation${n === 1 ? "" : "s"} from version ${o.version} off the working proposal and unapproves ${n === 1 ? "it" : "them"}, so the next proposal starts from the current recorded holdings. Version ${o.version} and its PDFs stay exactly as approved. Holdings, targets, scope and funding rules don't change, and no earlier trade is treated as carried out.`;
}

/** The store call, as a button with its consequence stated; used on its own (toolbar) and inside Approve version. */
export function StartNewProposalButton({ onStarted, variant = "secondary", testId = "start-new-proposal" }: { onStarted: (r: NewProposalStarted) => void; variant?: "primary" | "secondary"; testId?: string }) {
  const start = useAtlasStore((s) => s.startNewProposal);
  return (
    <Button
      variant={variant}
      onClick={() => {
        const r = start();
        if (r.ok) onStarted({ setAside: r.setAside, version: r.version });
      }}
      iconLeft={<FilePlus2 className="h-4 w-4" />}
      className="min-h-11 sm:min-h-0"
      data-testid={testId}
    >
      Prepare the next proposal
    </Button>
  );
}

/** The toolbar action: opens a confirmation that states exactly what changes and what doesn't. */
export function StartNewProposal({ onStarted, variant = "secondary" }: { onStarted: (r: NewProposalStarted) => void; variant?: "primary" | "secondary" }) {
  const offer = useNewProposalOffer();
  const [open, setOpen] = React.useState(false);
  const trigger = React.useRef<HTMLButtonElement>(null);
  // 8j: Deliver's and the next step's "Prepare the next proposal" arrive with ?next=1 and open this confirmation once.
  // The address drops the flag, so a reload or Back never reopens it; nothing changes until Prepare is confirmed.
  // The next-step bar updates the address in place on this screen, so the flag is read as the address changes.
  const offered = !!offer;
  const asked = useSearchParams()?.get("next") === "1";
  React.useEffect(() => {
    if (!asked) return;
    const u = new URL(window.location.href);
    u.searchParams.delete("next");
    window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
    if (offered) setOpen(true);
  }, [asked, offered]);
  if (!offer) return null;
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  return (
    <>
      <Button ref={trigger} variant={variant} onClick={() => setOpen(true)} iconLeft={<FilePlus2 className="h-4 w-4" />} data-testid="start-new-proposal-open">
        Prepare the next proposal
      </Button>
      {open && (
        <Dialog onClose={close} labelledBy="start-new-proposal-h">
          <h2 id="start-new-proposal-h" className="font-serif text-xl text-ink-900">
            Prepare the next proposal?
          </h2>
          <p className="mt-2 text-[14px] text-ink-700">{newProposalConsequence(offer)}</p>
          <p className="mt-2 text-[12px] text-ink-500">To build on version {offer.version} instead, keep its recommendations and add to them.</p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={close} className="min-h-11 sm:min-h-0" data-autofocus data-testid="start-new-proposal-cancel">
              Cancel
            </Button>
            <StartNewProposalButton
              variant="primary"
              testId="start-new-proposal-confirm"
              onStarted={(r) => {
                setOpen(false);
                onStarted(r);
              }}
            />
          </div>
        </Dialog>
      )}
    </>
  );
}

/** The notice after starting: what happened, in the same words as the action. */
export function NewProposalStartedNotice({ started, onDismiss }: { started: NewProposalStarted; onDismiss: () => void }) {
  const n = started.setAside;
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-navy-50 ring-1 ring-inset ring-navy-200 px-4 py-2.5 text-[13px] text-ink-800" data-testid="new-proposal-started">
      <span>
        <span className="font-semibold text-navy-800">New proposal started from the current recorded holdings.</span> {n} recommendation{n === 1 ? "" : "s"} from version {started.version}{" "}
        {n === 1 ? "was" : "were"} set aside; version {started.version} is unchanged. Prepare the proposal with Claude or build it yourself.
      </span>
      <button className="ml-auto text-ink-500 hover:text-ink-800" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  );
}
