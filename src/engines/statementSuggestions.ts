import type { Account, CurrencyCode, FxRate, Holding, SourceDocument } from "@/domain/types";
import { normalizeHoldings, type NormalizedHolding } from "./normalizationEngine";
import { cashBasisCurrency } from "./recommendationLinks";
import { recordedCompleteness } from "./importCompleteness";
import { valueFlags } from "./valueReview";
import { formatCalendarDate } from "@/utils/formatting";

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
 * Only statements (a holdings table or positioned report): a financial plan's balance-sheet lines are never confirmed
 * here. Everything else is left for its own check, exactly as today.
 */
export function statementConfirmation(holdings: Holding[], document: SourceDocument, fx: { rates: FxRate[]; reportingCurrency: CurrencyCode }): StatementConfirmation {
  const own = holdings.filter((h) => h.sourceTrace?.sourceDocumentId === document.id && h.advisorVerification === "unverified");
  const asOf = document.statementDate ?? null;
  if (!isStatement(document) || recordedCompleteness(document)?.status !== "complete" || !asOf) return { asOf, eligibleIds: [], ownCheck: own.length };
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

const STATEMENT_KINDS = new Set(["statement_table", "holdings_report"]);
/** A statement with a holdings table (not a financial plan): the only documents whose values are confirmed at import. */
export const isStatement = (document: Pick<SourceDocument, "extraction">) => STATEMENT_KINDS.has(document.extraction?.documentKind ?? "");

/**
 * Fix round 1: a value the review showed as eligible, by its source row. The review and the load each convert the
 * statement (new ids each time), and in the same order; a shown row is its position in that conversion with what the
 * statement says for it, so it is matched only to the same row with the same name, amount, currency, date, page and
 * statement line.
 */
export interface ShownStatementRow {
  index: number;
  name: string;
  value: number;
  currency: CurrencyCode;
  date: string | null;
  page: number | null;
  line: string | null;
}

const rowOf = (h: Holding, index: number): ShownStatementRow => ({
  index,
  name: h.assetName,
  value: h.nativeMarketValue,
  currency: h.currency,
  date: h.valuationDate ?? null,
  page: h.sourceTrace?.page ?? null,
  line: h.sourceTrace?.rawText ?? null,
});
const sameRow = (a: ShownStatementRow, b: ShownStatementRow) =>
  a.index === b.index && a.name === b.name && Object.is(a.value, b.value) && a.currency === b.currency && a.date === b.date && a.page === b.page && a.line === b.line;

/** The source rows of the values shown as eligible (`ids`), from the review's conversion of the statement. */
export function shownStatementRows(holdings: Holding[], ids: readonly string[]): ShownStatementRow[] {
  const shown = new Set(ids);
  return holdings.flatMap((h, i) => (shown.has(h.id) ? [rowOf(h, i)] : []));
}

/** The holdings of another conversion of the same statement that are exactly the rows shown; anything else is left out. */
export function matchShownRows(holdings: Holding[], rows: readonly ShownStatementRow[]): string[] {
  return rows.flatMap((r) => {
    const h = holdings[r.index];
    return h && sameRow(rowOf(h, r.index), r) ? [h.id] : [];
  });
}

const valuesText = (n: number, what = "value") => `${n} ${what}${n === 1 ? "" : "s"}`;

/**
 * The one sentence both import paths show once the confirmation is recorded: how many statement values were confirmed,
 * as of when, and how many the advisor confirmed in review that no longer pass and still need their own check.
 */
export function statementConfirmedNotice(confirmed: number, asOf: string | null, notConfirmed: number): string {
  const done = `${valuesText(confirmed, "statement value")} confirmed${asOf ? ` as of ${formatCalendarDate(asOf)}` : ""}.`;
  if (notConfirmed <= 0) return done;
  const one = notConfirmed === 1;
  return `${done} ${valuesText(notConfirmed)} you confirmed in review no longer pass${one ? "es" : ""} every check, so ${one ? "it still needs its" : "they still need their"} own check on Accounts & Assets.`;
}
