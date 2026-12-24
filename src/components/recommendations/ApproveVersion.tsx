"use client";

import * as React from "react";
import { BadgeCheck } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import { Button } from "@/components/ui/Button";
import { Label, Textarea } from "@/components/ui/Input";
import { approveVersionPlan, includeAllPlan } from "@/engines/bulkApproval";
import { snapshotStatus } from "@/engines/approvedSnapshot";
import { exampleKind } from "@/engines/recommendationOrigin";
import { useFxNow } from "@/hooks/useFxNow";
import type { ApprovedSnapshot, Recommendation } from "@/domain/types";
import { StartNewProposalButton, newProposalConsequence, useNewProposalOffer, type NewProposalStarted } from "@/components/recommendations/StartNewProposal";

// Final usability task 3: one "Approve version" action on Recommendations. The dialog previews what it would approve
// (approveVersionPlan on the workspace as it is now) and lists every reason it can't; confirming calls the store, which
// re-reads the workspace at that moment and writes the approvals and the version together, or nothing. Whether each
// explanation is shown in the client proposal is listed as the advisor set it; approving never changes it.

const name = (r: Recommendation) => r.title.trim() || "Untitled recommendation";

/** A saved version this screen can't compare (a damaged or hand-edited record) never stops the screen from opening. */
function matches(compare: () => boolean): boolean {
  try {
    return compare();
  } catch {
    return false;
  }
}
function planOrReason(plan: () => ReturnType<typeof approveVersionPlan>): ReturnType<typeof approveVersionPlan> {
  try {
    return plan();
  } catch (e) {
    return { ok: false, reasons: [`The working proposal couldn't be checked: ${e instanceof Error ? e.message : String(e)}`] };
  }
}

type Approve = (note?: string, shown?: string[]) => { ok: true; approved: string[]; snapshot: ApprovedSnapshot } | { ok: false; reasons: string[] };

/**
 * Fix round 1: confirming passes the pending records the dialog showed (the store refuses if that set changed), and an
 * error thrown on the way is shown as a reason in the dialog. The store writes nothing unless it returns ok.
 */
export function confirmApproval(approve: Approve, note: string, shown: string[]): ReturnType<Approve> {
  try {
    return approve(note, shown);
  } catch (e) {
    return { ok: false, reasons: [`The version couldn't be approved: ${(e instanceof Error ? e.message : String(e)).replace(/\.\s*$/, "")}. Nothing was approved.`] };
  }
}

export function ApproveVersion({ onApproved, onNewProposal }: { onApproved: (v: { version: number; approved: number }) => void; onNewProposal?: (r: NewProposalStarted) => void }) {
  const state = useAtlasStore();
  const approve = useAtlasStore((s) => s.approveRecommendationsAndVersion);
  const now = useFxNow();
  const [open, setOpen] = React.useState(false);
  const [note, setNote] = React.useState("");
  const [refused, setRefused] = React.useState<string[] | null>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);

  const versions = state.snapshots.map((s) => s.version);
  const latest = [...state.snapshots].sort((a, b) => b.version - a.version)[0];
  const next = Math.max(0, ...versions) + 1;
  const members = new Set(state.workingDraft.memberIds);
  // The alternative's records the version would hold: those approved, and the pending ones it approves (never an example).
  const inDraft = state.recommendations.filter((r) => members.has(r.id) && r.status !== "excluded" && (r.approvedByAdvisor || exampleKind(r) == null));
  const pending = inDraft.filter((r) => !r.approvedByAdvisor);
  const upToDate = !!latest && pending.length === 0 && matches(() => snapshotStatus(latest, state, now).kind === "matches");
  // What confirming would do now (the store checks again when it is confirmed).
  const preview = open ? planOrReason(() => approveVersionPlan(state, now)) : null;
  const reasons = refused ?? (preview && !preview.ok ? preview.reasons : null);
  // Final polish P1: when nothing is shown in the client proposal yet, the dialog offers "Include all eligible" in place.
  const includable = open && reasons ? includeAllPlan(state).ids : [];
  const include = useAtlasStore((s) => s.includeAllEligible);
  // REPEAT_PROPOSALS.md: when the refusal is a version's recommendations still in (or approved outside) the proposal,
  // the recovery is offered in place, with what it changes stated beside it.
  const offer = useNewProposalOffer();
  const offerHere = !!reasons && !!offer && reasons.some((x) => /Prepare the next proposal/.test(x));

  function close() {
    setOpen(false);
    setRefused(null);
    trigger.current?.focus();
  }
  function confirm() {
    const r = confirmApproval(approve, note, pending.map((x) => x.id));
    if (!r.ok) {
      setRefused(r.reasons);
      return;
    }
    onApproved({ version: r.snapshot.version, approved: r.approved.length });
    setNote("");
    setOpen(false);
    setRefused(null);
  }

  return (
    <>
      <Button
        ref={trigger}
        onClick={() => {
          setRefused(null);
          setOpen(true);
        }}
        disabled={upToDate}
        iconLeft={<BadgeCheck className="h-4 w-4" />}
        data-testid="approve-version"
        title={upToDate ? `Version ${latest!.version} matches the working proposal` : undefined}
      >
        {upToDate ? `Version ${latest!.version} approved` : `Approve version ${next}`}
      </Button>
      {open && (
        <Dialog onClose={close} labelledBy="approve-version-h">
          <h2 id="approve-version-h" className="font-serif text-xl text-ink-900">
            {reasons ? `Version ${next} can't be approved yet` : `Approve version ${next}?`}
          </h2>
          {reasons ? (
            <>
              <p className="mt-2 text-[14px] text-ink-700">Nothing was approved. Resolve {reasons.length === 1 ? "this" : `these ${reasons.length}`} first:</p>
              <ul className="mt-2 max-h-[45vh] list-disc space-y-1.5 overflow-y-auto pl-5 text-[14px] text-ink-800" data-testid="approve-version-reasons">
                {reasons.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
              {offerHere && (
                <p className="mt-3 text-[13px] text-ink-700" data-testid="approve-version-new-proposal-note">
                  {newProposalConsequence(offer!)}
                </p>
              )}
              {includable.length > 0 && (
                <p className="mt-3 text-[13px] text-ink-700">
                  {includable.length === 1 ? "1 eligible recommendation isn't" : `${includable.length} eligible recommendations aren't`} shown in the client proposal yet.
                </p>
              )}
              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <Button variant="secondary" onClick={close} className="min-h-11 sm:min-h-0" data-testid="approve-version-close">
                  Close
                </Button>
                {includable.length > 0 && (
                  <Button
                    variant={offerHere ? "secondary" : "primary"}
                    onClick={() => {
                      const r = include(includable);
                      setRefused(r.ok ? null : r.reasons);
                    }}
                    className="min-h-11 sm:min-h-0"
                    data-testid="approve-version-include-all"
                  >
                    Include all eligible
                  </Button>
                )}
                {offerHere && (
                  <StartNewProposalButton
                    variant="primary"
                    testId="approve-version-new-proposal"
                    onStarted={(r) => {
                      setRefused(null);
                      onNewProposal?.(r);
                    }}
                  />
                )}
              </div>
            </>
          ) : (
            <>
              <p className="mt-2 text-[14px] text-ink-700">
                {pending.length > 0
                  ? `Approves ${pending.length === 1 ? "this recommendation" : `these ${pending.length} recommendations`} and saves the working proposal as version ${next}, in one step.`
                  : `Saves the working proposal, with its ${inDraft.length} approved recommendation${inDraft.length === 1 ? "" : "s"}, as version ${next}.`}{" "}
                An approved version never changes.
              </p>
              <ul className="mt-3 max-h-[40vh] divide-y divide-ink-100 overflow-y-auto rounded-md ring-1 ring-inset ring-ink-100" data-testid="approve-version-list">
                {inDraft.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2 text-[13px]">
                    <span className="min-w-0 text-ink-900">
                      {name(r)}
                      {r.approvedByAdvisor && <span className="text-ink-500"> (already approved)</span>}
                    </span>
                    <span className={r.includeInPdf ? "text-navy-700" : "text-ink-500"}>{r.includeInPdf ? "Shown in client proposal" : "Advisor record only"}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[12px] text-ink-500">Which explanations the client sees stays as you set it on each row. Approving changes none of them.</p>
              <div className="mt-3">
                <Label htmlFor="approve-version-note">Note (optional)</Label>
                <Textarea id="approve-version-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Reviewed with the household" />
              </div>
              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <Button variant="secondary" onClick={close} className="min-h-11 sm:min-h-0">
                  Cancel
                </Button>
                <Button onClick={confirm} iconLeft={<BadgeCheck className="h-4 w-4" />} className="min-h-11 sm:min-h-0" data-testid="approve-version-confirm">
                  Approve version {next}
                </Button>
              </div>
            </>
          )}
        </Dialog>
      )}
    </>
  );
}

/** A small modal: focus moves in, stays in, Escape and the backdrop close it. */
export function Dialog({ onClose, labelledBy, children }: { onClose: () => void; labelledBy: string; children: React.ReactNode }) {
  const box = React.useRef<HTMLDivElement>(null);
  const close = React.useRef(onClose);
  React.useEffect(() => {
    close.current = onClose;
  });
  React.useEffect(() => {
    box.current?.querySelector<HTMLElement>("[data-testid=approve-version-confirm], [data-testid=approve-version-close], [data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key !== "Tab" || !box.current) return;
      const items = Array.from(box.current.querySelectorAll<HTMLElement>("button:not([disabled]), textarea, a[href]"));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink-900/40 p-4 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby={labelledBy} className="w-full max-w-lg rounded-lg bg-white p-5 shadow-xl ring-1 ring-ink-100" data-testid="approve-version-dialog">
        {children}
      </div>
    </div>
  );
}
