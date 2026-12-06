"use client";

import * as React from "react";
import type { Account, AccountTaxTreatmentAnswer } from "@/domain/types";
import { TAX_TREATMENTS, TAX_TREATMENT_LABEL, taxTreatmentStatus } from "@/engines/taxFacts";
import { useAtlasStore } from "@/store/useStore";
import { formatTimestampDate } from "@/utils/formatting";

// Advisor UX phase 1: an account's tax treatment on Accounts & Assets, the same reviewed record Claude's question card
// writes. Choosing a value records it as reviewed now; "Not recorded" is only the starting state, never a choice.

export function AccountTaxTreatment({ account }: { account: Account }) {
  const record = useAtlasStore((s) => s.recordAccountTaxTreatment);
  const t = taxTreatmentStatus(account);
  const current = t.status === "recorded" ? t.value! : t.status === "unknown" ? "unknown" : "";
  return (
    <div className="mt-1.5 text-2xs text-ink-600" data-testid="account-tax-treatment" data-account-id={account.id} data-status={t.status}>
      <label className="flex items-center gap-1.5">
        <span className="text-ink-500">Tax treatment</span>
        <select
          className="h-6 rounded border border-ink-200 bg-white px-1 text-2xs text-ink-900"
          value={current}
          onChange={(e) => e.target.value && record(account.id, e.target.value as AccountTaxTreatmentAnswer)}
          aria-label={`Tax treatment of ${account.name}`}
        >
          {current === "" && <option value="">Not recorded</option>}
          {TAX_TREATMENTS.map((v) => (
            <option key={v} value={v}>
              {TAX_TREATMENT_LABEL[v]}
            </option>
          ))}
          <option value="unknown">Unknown</option>
        </select>
      </label>
      {t.reviewedAt && <div className="text-ink-500">Reviewed {formatTimestampDate(t.reviewedAt)}</div>}
    </div>
  );
}
