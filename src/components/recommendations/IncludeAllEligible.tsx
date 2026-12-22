"use client";

import * as React from "react";
import { Eye } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import { Button } from "@/components/ui/Button";
import { includeAllPlan } from "@/engines/bulkApproval";
import { Dialog } from "./ApproveVersion";

// Final polish P1 (docs/roadmap/FINAL_POLISH.md): one explicit action shows every eligible recommendation of the working
// proposal in the client proposal. The dialog lists what it includes and what it leaves as it is, with the reason;
// confirming re-plans in the store and changes nothing if the list changed. It never approves anything.

const name = (title: string) => title.trim() || "Untitled recommendation";

export function IncludeAllEligible() {
  const state = useAtlasStore();
  const include = useAtlasStore((s) => s.includeAllEligible);
  const [open, setOpen] = React.useState(false);
  const [refused, setRefused] = React.useState<string[] | null>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const plan = includeAllPlan(state);
  const title = (id: string) => name(state.recommendations.find((r) => r.id === id)?.title ?? "");
  if (plan.ids.length === 0 && !open) return null;

  function close() {
    setOpen(false);
    setRefused(null);
    trigger.current?.focus();
  }
  function confirm() {
    const r = include(plan.ids);
    if (!r.ok) return setRefused(r.reasons);
    close();
  }

  return (
    <>
      <Button ref={trigger} variant="secondary" iconLeft={<Eye className="h-4 w-4" />} onClick={() => setOpen(true)} data-testid="include-all-eligible">
        Include all eligible ({plan.ids.length})
      </Button>
      {open && (
        <Dialog onClose={close} labelledBy="include-all-h">
          <h2 id="include-all-h" className="font-serif text-xl text-ink-900">
            Show {plan.ids.length === 1 ? "this recommendation" : `these ${plan.ids.length} recommendations`} in the client proposal?
          </h2>
          <p className="mt-2 text-[14px] text-ink-700">Their explanations will appear in the client proposal. Nothing is approved: you approve in Approve version.</p>
          {refused && (
            <ul className="mt-2 list-disc pl-5 text-[14px] text-negative-700" data-testid="include-all-refused">
              {refused.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          )}
          <ul className="mt-3 max-h-[35vh] divide-y divide-ink-100 overflow-y-auto rounded-md ring-1 ring-inset ring-ink-100" data-testid="include-all-list">
            {plan.ids.map((id) => (
              <li key={id} className="px-3 py-2 text-[13px] text-ink-900">
                {title(id)}
              </li>
            ))}
          </ul>
          {plan.skipped.length > 0 && (
            <>
              <p className="mt-3 text-[13px] font-medium text-ink-800">Left as they are</p>
              <ul className="mt-1 max-h-[20vh] list-disc space-y-1 overflow-y-auto pl-5 text-[13px] text-ink-700" data-testid="include-all-skipped">
                {plan.skipped.map((x) => (
                  <li key={x.id}>{x.reason}</li>
                ))}
              </ul>
            </>
          )}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={close} className="min-h-11 sm:min-h-0">
              Cancel
            </Button>
            <Button onClick={confirm} iconLeft={<Eye className="h-4 w-4" />} className="min-h-11 sm:min-h-0" disabled={plan.ids.length === 0} data-testid="include-all-confirm">
              Include {plan.ids.length}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
