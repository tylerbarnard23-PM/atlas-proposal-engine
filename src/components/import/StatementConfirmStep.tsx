"use client";

import * as React from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { StatementConfirmation } from "@/engines/statementSuggestions";
import { formatCalendarDate } from "@/utils/formatting";

const values = (n: number) => `${n} value${n === 1 ? "" : "s"}`;

/**
 * Final usability task 5: the last step of import review. The statement values that reconciled with its total and
 * passed every check (statementConfirmation) can be confirmed here, one step earlier than Accounts & Assets' bulk
 * confirm and with its record. The choice is only marked on screen: it is recorded once the statement is saved, and
 * can be undone until then. Every other value keeps its own check on Accounts & Assets.
 */
export function StatementConfirmStep({
  confirmation,
  total,
  confirmed,
  shownCount,
  onChange,
}: {
  confirmation: StatementConfirmation;
  /** The values this import brings in. */
  total: number;
  confirmed: boolean;
  /** Once confirmed: how many values the advisor confirmed (the ones shown when they clicked). */
  shownCount?: number;
  onChange: (confirmed: boolean) => void;
}) {
  const n = confirmation.eligibleIds.length;
  const rest = total - n;
  if (n === 0 || !confirmation.asOf) {
    return (
      <p className="rounded-md bg-slatey-50 px-3 py-2.5 text-[12px] text-ink-700 ring-1 ring-inset ring-ink-200" data-testid="statement-confirm-none">
        {total > 0
          ? "None of these values can be confirmed yet. Values can be confirmed here only when they add up to the statement total and pass every check. Confirm each one on Accounts & Assets after loading."
          : "This statement brings in no values to confirm."}
      </p>
    );
  }
  const date = formatCalendarDate(confirmation.asOf);
  const others = rest > 0 ? ` The other ${values(rest)} keep their own check on Accounts & Assets.` : "";
  if (confirmed) {
    const shown = shownCount ?? n;
    const left = total - shown;
    const rest = left > 0 ? ` The other ${values(left)} keep their own check on Accounts & Assets.` : "";
    return (
      <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-positive-50 px-3 py-2.5 text-[13px] ring-1 ring-inset ring-positive-500/40" data-testid="statement-confirm-step" data-confirmed="true">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-positive-600" aria-hidden />
        <span className="min-w-0 flex-1 text-ink-800">{`${values(shown)} will be recorded as confirmed as of ${date} when you add this statement.${rest}`}</span>
        <Button size="sm" variant="ghost" className="h-11 sm:h-8" onClick={() => onChange(false)}>
          Undo
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-md bg-navy-50/60 px-3 py-2.5 ring-1 ring-inset ring-navy-100" data-testid="statement-confirm-step" data-confirmed="false">
      <p className="text-[13px] text-ink-800">
        {`${n} of ${total} values add up to the statement's total and pass every check. Only confirm them if you've compared them with the statement above.${others}`}
      </p>
      <Button size="sm" variant="secondary" className="h-11 sm:h-9" iconLeft={<CheckCircle2 className="h-4 w-4" />} onClick={() => onChange(true)} data-testid="confirm-statement-values">
        {`Confirm statement values as of ${date}`}
      </Button>
    </div>
  );
}
