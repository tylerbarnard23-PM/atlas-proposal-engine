"use client";

import * as React from "react";
import Link from "next/link";
import { useAtlasStore } from "@/store/useStore";
import { useNormalizedHoldings } from "@/hooks/useNormalizedHoldings";
import { prepareInputs } from "@/engines/prepareInputs";
import { eligibleCashFunding } from "@/engines/statementSuggestions";
import { EligibleCashSuggestion } from "@/components/desk/EligibleCashSuggestion";
import { sectionHref } from "@/lib/legacyRoutes";
import { TAX_TREATMENT_LABEL, costBasisMissingIds, taxTreatmentStatus, taxTreatmentSuggestion } from "@/engines/taxFacts";
import { Button } from "@/components/ui/Button";
import { RecordMissingCostBasis } from "@/components/accounts/RecordMissingCostBasis";
import { cn } from "@/utils/cn";

// Final polish P1: on Proposal preparation, the inputs Claude will work from and what still needs the advisor's
// confirmation, so the advisor doesn't leave the step to find them. Targets are edited on the allocation desk; eligible
// cash is confirmed here with the same action the desk uses. Nothing is confirmed or changed without a click.

export function PrepareInputs({ extra }: { extra?: React.ReactNode }) {
  const draft = useAtlasStore((s) => s.workingDraft);
  const accounts = useAtlasStore((s) => s.accounts);
  const setFunding = useAtlasStore((s) => s.setAccountFunding);
  const { holdings } = useNormalizedHoldings();
  const rawHoldings = useAtlasStore((s) => s.holdings);
  const missingBasis = React.useMemo(() => costBasisMissingIds({ accounts, holdings: rawHoldings }).length, [accounts, rawHoldings]);
  const p = React.useMemo(() => prepareInputs({ workingDraft: draft, accounts }, holdings), [draft, accounts, holdings]);
  const residence = useAtlasStore((s) => s.client.countryOfResidence);
  const recordTax = useAtlasStore((s) => s.recordAccountTaxTreatment);
  const scope = draft.scopeAccountIds;
  const untreated = accounts
    .filter((a) => !a.isLiabilityAccount && (scope == null || scope.includes(a.id)) && taxTreatmentStatus(a).status === "not_recorded")
    .map((a) => ({ account: a, suggestion: taxTreatmentSuggestion(a, residence) }));
  const suggested = untreated.filter((u) => u.suggestion);
  // Each suggestion is confirmed only if it is still the one shown (another tab may have answered meanwhile).
  function confirmSuggestions() {
    for (const { account, suggestion } of suggested) {
      const s = useAtlasStore.getState();
      const now = s.accounts.find((a) => a.id === account.id);
      if (now && taxTreatmentSuggestion(now, s.client.countryOfResidence) === suggestion) recordTax(account.id, suggestion!);
    }
  }
  if (accounts.filter((a) => !a.isLiabilityAccount).length === 0) return null;
  const offTotal = p.targetTotal != null && Math.abs(p.targetTotal - 100) > 0.05;
  return (
    <div className="mb-3 rounded-md bg-paper px-4 py-3 ring-1 ring-inset ring-ink-100" data-testid="prepare-inputs">
      <h3 className="text-[13px] font-semibold text-ink-900">What Claude will work from</h3>
      <dl className="mt-2 grid gap-x-4 gap-y-2 text-[13px] sm:grid-cols-[10rem_1fr]">
        <dt className="font-medium text-ink-800">Allocation target</dt>
        <dd className="min-w-0 text-ink-700" data-testid="prepare-targets">
          {p.targets.length === 0 ? (
            <span>No target set. Claude proposes a mix from the reviewed client evidence.</span>
          ) : (
            <span className="tabular">
              {p.targets.map((t) => `${t.label} ${t.pct}%`).join(", ")}
              {offTotal && <span className="text-warning-700"> (adds up to {p.targetTotal}%)</span>}
            </span>
          )}{" "}
          <Link href={sectionHref("proposal", "allocation")} className="whitespace-nowrap font-medium text-navy-700 hover:underline" data-testid="prepare-edit-targets">
            {p.targets.length === 0 ? "Set targets" : "Edit targets"}
          </Link>
        </dd>
        <dt className={cn("font-medium", p.funding.length ? "text-warning-700" : "text-ink-800")}>Funding</dt>
        <dd className="min-w-0 text-ink-700" data-testid="prepare-funding">
          {p.funding.length === 0 ? (
            "Eligible cash is confirmed for every account in scope."
          ) : (
            <ul className="space-y-1.5">
              {p.funding.map((f) => {
                const account = accounts.find((a) => a.id === f.accountId)!;
                return (
                  <li key={f.accountId} data-testid="prepare-funding-account">
                    <span className="font-medium text-ink-800">{f.name}</span>: eligible cash not confirmed, so purchases there have no funding source.
                    {f.suggestion ? (
                      <div className="mt-1">
                        <EligibleCashSuggestion account={account} suggestion={f.suggestion} onConfirm={() => setFunding(f.accountId, eligibleCashFunding(f.suggestion!))} />
                      </div>
                    ) : (
                      <>
                        {" "}
                        <Link href={sectionHref("proposal", "allocation")} className="font-medium text-navy-700 hover:underline">
                          Choose its cash line
                        </Link>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </dd>
        {missingBasis > 0 && (
          <>
            <dt className="font-medium text-warning-700">Cost basis</dt>
            <dd className="min-w-0 text-ink-700" data-testid="prepare-cost-basis">
              <p className="mb-1.5">
                {missingBasis} {missingBasis === 1 ? "holding" : "holdings"} in taxable accounts {missingBasis === 1 ? "has" : "have"} no cost basis recorded, so a sale can&apos;t show its tax facts.
              </p>
              <RecordMissingCostBasis compact />
            </dd>
          </>
        )}
        {untreated.length > 0 && (
          <>
            <dt className="font-medium text-warning-700">Tax treatment</dt>
            <dd className="min-w-0 text-ink-700" data-testid="prepare-tax-treatment">
              <ul className="space-y-0.5">
                {untreated.map(({ account, suggestion }) => (
                  <li key={account.id}>
                    <span className="font-medium text-ink-800">{account.name}</span>:{" "}
                    {suggestion ? `not recorded; suggested ${TAX_TREATMENT_LABEL[suggestion]} from its account type and country` : "not recorded"}
                  </li>
                ))}
              </ul>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                {suggested.length > 0 && (
                  <Button size="sm" variant="secondary" onClick={confirmSuggestions} data-testid="prepare-confirm-tax-suggestions">
                    {suggested.length === 1 ? "Confirm the suggestion" : `Confirm ${suggested.length} suggestions`}
                  </Button>
                )}
                <Link href={sectionHref("portfolio", "accounts")} className="font-medium text-navy-700 hover:underline">
                  Choose in Accounts &amp; Assets
                </Link>
              </div>
            </dd>
          </>
        )}
        {extra}
      </dl>
    </div>
  );
}
