"use client";

import * as React from "react";
import type { Account } from "@/domain/types";
import type { EligibleCashSuggestion as Suggestion } from "@/engines/statementSuggestions";
import { Button } from "@/components/ui/Button";
import { formatCurrencyCode } from "@/utils/formatting";

/**
 * Final usability task 5: the desk's funding row suggests the account's own cash line (suggestedEligibleCash), in that
 * line's currency. Nothing is saved until Confirm, which writes the eligible-cash chooser's own record (the store's
 * setAccountFunding, with its starting reserve of 0 in the line's currency); the reserve can be changed afterwards as
 * on any saved rule.
 */
export function EligibleCashSuggestion({ account, suggestion, onConfirm }: { account: Account; suggestion: Suggestion; onConfirm: () => void }) {
  const amount = formatCurrencyCode(suggestion.amount, suggestion.currency);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]" data-testid="eligible-cash-suggestion" data-account-id={account.id}>
      <span className="font-medium text-ink-800" title={`Suggested: ${suggestion.name}, this account's only cash line. Not saved until you confirm it.`}>
        {`Use this account's cash (${amount})`}
      </span>
      <Button
        size="sm"
        variant="secondary"
        className="h-11 sm:h-8"
        onClick={onConfirm}
        aria-label={`Confirm ${suggestion.name} (${amount}) as the eligible cash for ${account.name}, with no reserve`}
      >
        Confirm
      </Button>
      <span className="basis-full text-2xs text-ink-500">Saved with no reserve; set one below if this account must keep some cash.</span>
    </div>
  );
}
