"use client";

import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import type { Account, FxRate, Holding } from "@/domain/types";
import { normalizeHoldings } from "@/engines/normalizationEngine";
import { coverageLabel, formatNative, formatTotal, valuationSummary } from "@/engines/valuationTotals";
import { accountTypeName } from "@/domain/accountTaxonomy";
import { formatCalendarDate } from "@/utils/formatting";

/** A value in the reporting currency, from the same evaluator as the dashboard (normalizeHoldings → valuationSummary). */
export function holdingsTotal(holdings: Holding[], fxRates: FxRate[], reportingCurrency: string): { text: string; summary: ReturnType<typeof valuationSummary> } {
  const summary = valuationSummary(normalizeHoldings(holdings, fxRates, reportingCurrency));
  return { text: formatTotal(summary.net, reportingCurrency), summary };
}

/**
 * The review of bad7482: an account held in one currency other than the reporting currency, shown in its own currency
 * ("CAD 150,000.00"), so its converted value is never read as the statement's figure. Null when it's in the reporting
 * currency or mixes currencies.
 */
export function nativeTotal(holdings: Pick<Holding, "currency" | "nativeMarketValue" | "isLiability">[], reportingCurrency: string): string | null {
  const currencies = new Set(holdings.map((h) => h.currency));
  if (holdings.length === 0 || currencies.size !== 1 || holdings[0].currency === reportingCurrency) return null;
  const amount = holdings.reduce((sum, h) => sum + (h.isLiability ? -Math.abs(h.nativeMarketValue) : h.nativeMarketValue), 0);
  return formatNative({ currency: holdings[0].currency, amount: Math.round(amount * 100) / 100 });
}

/** The household's name as the advisor sees it, or null while a blank client has none. */
export function householdNameOf(client: { householdName?: string; fullName?: string }): string | null {
  return client.householdName?.trim() || client.fullName?.trim() || null;
}

export const accountLabel = (a: Pick<Account, "name" | "accountNumberMasked">) => (a.accountNumberMasked ? `${a.name} (${a.accountNumberMasked})` : a.name);

/**
 * Statement-first onboarding: the household's accounts, their holdings and values, and the household total, as saved
 * in the workspace (so a reload shows the same).
 */
export function HouseholdAccounts({ caption }: { caption?: string }) {
  const accounts = useAtlasStore((s) => s.accounts);
  const holdings = useAtlasStore((s) => s.holdings);
  const fxRates = useAtlasStore((s) => s.fxRates);
  const rc = useAtlasStore((s) => s.client.proposalOutputCurrency) || "USD";
  const total = holdingsTotal(holdings, fxRates, rc);
  if (accounts.length === 0) return null;
  return (
    <div className="overflow-x-auto" data-testid="household-accounts">
      <table className="w-full text-[13px]">
        {caption && <caption className="text-left text-2xs text-ink-500 pb-2">{caption}</caption>}
        <thead>
          <tr className="text-left text-2xs uppercase tracking-wider text-ink-500 border-b border-ink-100">
            <th className="py-1.5 pr-3 font-medium">Account</th>
            <th className="hidden sm:table-cell py-1.5 pr-3 font-medium">Type</th>
            <th className="hidden sm:table-cell py-1.5 pr-3 font-medium">As of</th>
            <th className="py-1.5 pr-3 font-medium text-right">Holdings</th>
            <th className="py-1.5 font-medium text-right">Value ({rc})</th>
          </tr>
        </thead>
        <tbody>
          {accounts.map((a) => {
            const own = holdings.filter((h) => h.accountId === a.id);
            return (
              <tr key={a.id} className="border-b border-ink-50" data-testid="household-account">
                <td className="py-1.5 pr-3 text-ink-900">
                  {accountLabel(a)}
                  <span className="block sm:hidden text-2xs text-ink-500">
                    {accountTypeName(a.type)} · as of {a.asOf ? formatCalendarDate(a.asOf) : "—"}
                  </span>
                </td>
                <td className="hidden sm:table-cell py-1.5 pr-3 text-ink-700">{accountTypeName(a.type)}</td>
                <td className="hidden sm:table-cell py-1.5 pr-3 text-ink-700">{a.asOf ? formatCalendarDate(a.asOf) : "—"}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{own.length}</td>
                <td className="py-1.5 text-right tabular-nums" data-testid="household-account-value">
                  {(() => {
                    const native = nativeTotal(own, rc);
                    const converted = holdingsTotal(own, fxRates, rc).text;
                    return native ? (
                      <>
                        {native}
                        <span className="block text-2xs text-ink-500">
                          {converted} converted
                        </span>
                      </>
                    ) : (
                      converted
                    );
                  })()}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="font-medium text-ink-900">
            <td className="pt-2 pr-3">Household total ({rc})</td>
            <td className="hidden sm:table-cell" />
            <td className="hidden sm:table-cell" />
            <td className="pt-2 pr-3 text-right tabular-nums">{holdings.length}</td>
            <td className="pt-2 text-right tabular-nums" data-testid="household-total">
              {total.text}
            </td>
          </tr>
        </tfoot>
      </table>
      {!total.summary.complete && <p className="mt-1 text-2xs text-ink-500">{coverageLabel(total.summary)}: the total includes only the valued holdings.</p>}
    </div>
  );
}
