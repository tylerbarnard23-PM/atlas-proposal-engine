import type { Account, CurrencyCode, FxRate, Holding, SourceDocument } from "@/domain/types";
import { normalizeHoldings, type NormalizedHolding } from "./normalizationEngine";
import { cashBasisCurrency } from "./recommendationLinks";
import { recordedCompleteness } from "./importCompleteness";
import { valueFlags } from "./valueReview";

// Final usability task 5 (docs/roadmap/FINAL_USABILITY.md): what the statement suggests, shown for the advisor to
// confirm. Nothing here records anything: a suggestion reaches the records only through the existing store actions on
// the advisor's Confirm (setAccountFunding, setHoldingsVerification), so every reader (readiness, the final-PDF route,
// the share, Claude's tools) sees exactly what a manual choice gives, and nothing before it.

export interface EligibleCashSuggestion {
  cashHoldingId: string;
  name: string;
  /** The line's value in its own currency (never converted). */
  amount: number;
  currency: CurrencyCode;
}

/**
 * The account's own cash line, suggested as its eligible cash: only when the account has no funding rule (a saved one,
 * even one waiting to be restated, is the advisor's), isn't a liability account, holds exactly one cash line (with two
 * the choice is the advisor's), and that line is valued now (a rate to the reporting currency, a positive amount) in
 * its own currency basis, the currency a reserve must be stated in. Otherwise null. Another account's cash is never
 * suggested.
 */
export function suggestedEligibleCash(account: Account, holdings: NormalizedHolding[]): EligibleCashSuggestion | null {
  if (account.funding || account.isLiabilityAccount) return null;
  const lines = holdings.filter((h) => h.accountId === account.id && h.assetClass === "cash" && !h.isLiability);
  if (lines.length !== 1) return null;
  const h = lines[0];
  const v = h.valuation;
  if (!v || v.status !== "valued" || !Number.isFinite(v.amount) || v.amount <= 0) return null;
  if (v.currency !== cashBasisCurrency(h)) return null;
  return { cashHoldingId: h.id, name: h.assetName, amount: v.amount, currency: v.currency };
}

/** What Confirm writes: the eligible-cash chooser's own record, with its starting reserve of 0 in the line's currency. */
export function eligibleCashFunding(s: EligibleCashSuggestion): { cashHoldingId: string; reserve: number; reserveCurrency: CurrencyCode } {
  return { cashHoldingId: s.cashHoldingId, reserve: 0, reserveCurrency: s.currency };
}

export interface StatementConfirmation {
  /** The statement's date, which the confirmation names; null when it states none (then nothing is eligible). */
  asOf: string | null;
  /** The values that can be confirmed at the end of import review. */
  eligibleIds: string[];
  /** This document's other unconfirmed values: they keep the existing check on Accounts & Assets. */
  ownCheck: number;
}

/**
 * The statement values that can be confirmed at the end of import review, with the bulk confirm's own record. Only a
 * document whose import is complete (it reconciled with its stated total, nothing left unread or unverified), with a
 * statement date. Of its unconfirmed values, only one read from the statement (not entered by the advisor), dated the
 * statement date, with no data-quality issue from the import and none of the value check's flags (no FX rate, a stale
 * or placeholder price, no value, quantity × price off, a total mismatch, balance only, no date, class not stated).
 * Everything else is left for its own check, exactly as today.
 */
export function statementConfirmation(holdings: Holding[], document: SourceDocument, fx: { rates: FxRate[]; reportingCurrency: CurrencyCode }): StatementConfirmation {
  const own = holdings.filter((h) => h.sourceTrace?.sourceDocumentId === document.id && h.advisorVerification === "unverified");
  const asOf = document.statementDate ?? null;
  if (recordedCompleteness(document)?.status !== "complete" || !asOf) return { asOf, eligibleIds: [], ownCheck: own.length };
  // The import's own issues are read from the holding as recorded (normalizing adds "not reviewed yet" to every row).
  const recorded = new Map(own.map((h) => [h.id, h]));
  const eligibleIds = normalizeHoldings(own, fx.rates, fx.reportingCurrency)
    .filter((h) => {
      const raw = recorded.get(h.id)!;
      return (
        raw.valuationSource.kind === "statement" &&
        raw.valuationDate === asOf &&
        raw.dataQuality.length === 0 &&
        h.valuation.status === "valued" &&
        valueFlags(h).length === 0
      );
    })
    .map((h) => h.id);
  return { asOf, eligibleIds, ownCheck: own.length - eligibleIds.length };
}
