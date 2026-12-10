import type { CurrencyCode, CurrencyProblem, CurrencySubtotal, ExtractedAccount, ExtractedHolding, ExtractionResult, Holding, ImportCompleteness, Reconciliation, SourceDocument } from "@/domain/types";
import { validCostBasis } from "./taxFacts";

const round2 = (n: number) => Math.round(n * 100) / 100;

// Whether an imported document was imported completely. A PDF whose rows
// don't add up to the total it states, whose total can't be found, or that
// had rows too unclear to import is incomplete (or of unknown completeness).
// The condition is stored with the source document at import time, so it
// survives reloads, and it's a property of the document, not of the rows:
// confirming the rows that did import doesn't make the missing ones appear.

export interface ImportIssue {
  kind: "total_mismatch" | "unreadable_rows" | "no_stated_total" | "total_unverified";
  documentId: string;
  fileName: string;
  /** The document's own total, and what the imported rows add up to. */
  stated?: number;
  extracted?: number;
  currency?: CurrencyCode;
  /** Rows left out because they couldn't be read (unreadable_rows), or entered values the total can't include (total_unverified). */
  rows?: number;
  /** total_unverified: the currencies of entered values other than the total's. */
  otherCurrencies?: CurrencyCode[];
  /** #140, no_stated_total: the account total was stated, but its currency couldn't be established. */
  currencyProblem?: CurrencyProblem;
}

/** An amount with its currency code ("USD 2.00"), as the import's explanations print it. */
export const codeAmount = (n: number, currency?: string) =>
  `${currency ? `${currency} ` : ""}${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * #140: how an account total's rows compare with it, in one sentence shared by the import review, the Update
 * decision and the store's refusal: "add up to USD 3,509,998.00, USD 2.00 short of the statement total of
 * USD 3,510,000.00". Short when the rows add up to less than the total; over when more. Explains; decides nothing.
 */
export function rowsAgainstTotal(stated: number, extracted: number, currency?: string, whose: "the" | "its" = "the"): string {
  const cents = Math.round((extracted - stated) * 100);
  const gap = cents === 0 ? "exactly" : `${codeAmount(Math.abs(cents) / 100, currency)} ${cents < 0 ? "short of" : "over"}`;
  return `add up to ${codeAmount(extracted, currency)}, ${gap} ${whose} statement total of ${codeAmount(stated, currency)}`;
}

/**
 * #140: why an account total's currency couldn't be established, shared by the import review, the Update refusal and
 * every saved explanation (Still open, readiness, the advisor record, Stratovell AI): "account total is printed in
 * different currencies (CAD and USD)" or "account total doesn't state a currency and its holdings are in several
 * currencies (CAD, USD)".
 */
export function currencyProblemReason(p: CurrencyProblem): string {
  if (p.kind === "conflict") return `account total is printed in different currencies (${p.currencies.join(" and ")})`;
  return `account total doesn't state a currency and its holdings ${p.holdingCurrencies.length ? `are in several currencies (${p.holdingCurrencies.join(", ")})` : "don't state one"}`;
}

// Documents whose completeness can be checked against a stated total.
const TOTALLED_KINDS = new Set(["statement_table", "holdings_report"]);

/**
 * Import review (7 December 2026): the advisor's decisions about a statement before it's loaded, keyed by extracted
 * row id. They never change the observed extraction; they're applied when the import is loaded.
 * - entered: the value the advisor read off the statement for a row whose value couldn't be read (an unmatched row);
 * - notHoldings: unmatched rows the advisor says aren't positions (a heading, subtotal or note), left out;
 * - costBasis: an amount or "unknown" for a position the statement gives no cost basis for.
 */
export interface ImportReview {
  entered?: Record<string, number>;
  notHoldings?: string[];
  costBasis?: Record<string, number | "unknown">;
}

/** A row the statement lists but whose value couldn't be read: never imported as a zero or a guess. */
export const isUnmatchedRow = (h: Pick<ExtractedHolding, "status" | "marketValue">) => h.status === "needs_review" && h.marketValue == null;

/** A value an advisor can enter for an unmatched row: positive, in whole cents (the sign comes from the row). */
export const validEnteredValue = (n: unknown): n is number => validCostBasis(n) && (n as number) > 0;

/** The value the review entered for this row, when it's one that can be used. */
export function enteredValue(h: Pick<ExtractedHolding, "id" | "status" | "marketValue">, review?: ImportReview): number | undefined {
  const v = review?.entered?.[h.id];
  return isUnmatchedRow(h) && validEnteredValue(v) ? v : undefined;
}

/** Whether the review left this unmatched row out as not being a holding. */
export const leftOut = (h: Pick<ExtractedHolding, "id" | "status" | "marketValue">, review?: ImportReview) =>
  isUnmatchedRow(h) && !!review?.notHoldings?.includes(h.id) && enteredValue(h, review) === undefined;

// The statement's own warning when it states two different totals: no entry can make such a document reconcile.
const CONFLICTING_TOTALS = /states conflicting totals/;

const enteredRows = (x: Pick<ExtractionResult, "accounts">, review?: ImportReview) =>
  x.accounts.flatMap((a) =>
    a.holdings.flatMap((h) => {
      const v = enteredValue(h, review);
      return v === undefined ? [] : [{ h, v }];
    })
  );

/** Whether entered values can be checked against this document's stated total: a single statement total, stated once. */
function rechecked(x: Pick<ExtractionResult, "reconciliation" | "documentKind" | "warnings">): boolean {
  const rec = x.reconciliation;
  if (!rec || rec.status === "unavailable" || (rec.netWorthStated ?? rec.assetsStated) === undefined) return false;
  if (!x.documentKind || !TOTALLED_KINDS.has(x.documentKind)) return false;
  return !(x.warnings ?? []).some((w) => CONFLICTING_TOTALS.test(w.message));
}

/**
 * The review of c2de17a: entered values the stated total can't include. On a document with a stated total, that's an
 * entry in a currency other than the total's (it's kept as entered, never converted or added), or any entry when the
 * totals can't be rechecked (a plan's separate asset and liability totals, conflicting totals). Each keeps the
 * import unresolved: the total no longer covers every row.
 */
export function uncomparedEntries(x: Pick<ExtractionResult, "accounts" | "reconciliation" | "documentKind" | "warnings">, review?: ImportReview): { h: ExtractedHolding; v: number; currency?: CurrencyCode }[] {
  const rec = x.reconciliation;
  if (!rec || rec.status === "unavailable") return [];
  const entries = enteredRows(x, review);
  const canRecheck = rechecked(x);
  return entries
    .filter(({ h }) => !canRecheck || (h.currency ?? rec.currency) !== rec.currency)
    .map(({ h, v }) => ({ h, v, currency: h.currency ?? rec.currency }));
}

/**
 * The document's reconciliation with the advisor's entered values counted: the stated total is compared again with
 * the recognized rows plus the entered ones in the total's own currency, by the parser's own rule (half a cent per
 * row for a positioned report). Only a statement's single stated total is rechecked; entries it can't include are
 * reported by uncomparedEntries, and a plan's totals or conflicting totals are left as observed.
 */
export function reviewedReconciliation(x: Pick<ExtractionResult, "accounts" | "reconciliation" | "documentKind" | "warnings">, review?: ImportReview): Reconciliation | undefined {
  const rec = x.reconciliation;
  if (!rec || !rechecked(x)) return rec;
  const entered = enteredRows(x, review).filter(({ h }) => (h.currency ?? rec.currency) === rec.currency);
  if (entered.length === 0) return rec;
  const stated = (rec.netWorthStated ?? rec.assetsStated)!;
  const add = entered.reduce((s, { h, v }) => s + (h.isLiability ? -v : v), 0);
  const addAssets = entered.reduce((s, { h, v }) => s + (h.isLiability ? 0 : v), 0);
  const netWorthExtracted = round2(rec.netWorthExtracted + add);
  const tolerance = x.documentKind === "holdings_report" ? rec.tolerance + entered.length * 0.005 : rec.tolerance;
  const matched = Math.round(Math.abs(stated - netWorthExtracted) * 100) <= Math.round(tolerance * 100);
  return { ...rec, status: matched ? "matched" : "mismatch", assetsExtracted: round2(rec.assetsExtracted + addAssets), netWorthExtracted, tolerance };
}

type ExtractionView = Pick<ExtractionResult, "ok" | "accounts" | "reconciliation" | "documentKind" | "warnings">;

/**
 * The review of 95a80e2: one account's part of an extraction. A consolidated statement's account is checked against its
 * own stated total; any other account is checked with its whole document, so an incomplete document leaves each of
 * its accounts incomplete.
 */
export function accountView<X extends ExtractionView>(x: X, a: ExtractedAccount): X {
  return a.reconciliation ? { ...x, accounts: [a], reconciliation: a.reconciliation } : x;
}

/** Whether one extracted account was read completely: its own total for a consolidated statement's account, else its document's. */
export function accountCompleteness(x: ExtractionView, a: ExtractedAccount, review?: ImportReview): ImportCompleteness | undefined {
  return completenessOf({ extraction: accountView(x, a) as ExtractionResult }, review);
}

/** Completeness of a freshly extracted document, recorded on its SourceDocument, with the advisor's import review. */
export function completenessOf(doc: Pick<SourceDocument, "extraction">, review?: ImportReview): ImportCompleteness | undefined {
  const x = doc.extraction;
  if (!x || !x.ok) return undefined;
  // A consolidated statement is complete only when each of its accounts is, each checked against its own total.
  if (x.accounts.length > 1 && x.accounts.every((a) => a.reconciliation)) {
    const each = x.accounts.map((a) => accountCompleteness(x, a, review)!);
    const worst = each.find((c) => c.status === "incomplete") ?? each.find((c) => c.status === "unknown");
    const rec = x.reconciliation;
    const unreadableRows = each.reduce((sum, c) => sum + c.unreadableRows, 0);
    const currencies = new Set(each.map((c) => c.currency));
    // The review of 46fa4f4: a printed household total that couldn't be compared is kept apart, in its own currency.
    const household = rec?.uncomparedHouseholdTotal ? { uncomparedHouseholdTotal: rec.uncomparedHouseholdTotal } : {};
    if (currencies.size > 1) {
      // The review of bad7482: accounts in different currencies have no single total. Their totals are kept by currency;
      // an incomplete import keeps its failing account's own figures, in that account's currency.
      const by = new Map<CurrencyCode, CurrencySubtotal>();
      for (const c of each) {
        if (!c.currency) continue;
        const t = by.get(c.currency) ?? { currency: c.currency, stated: 0, extracted: 0 };
        t.stated = c.stated === undefined || t.stated === undefined ? undefined : round2(t.stated + c.stated);
        t.extracted = round2(t.extracted + (c.extracted ?? 0));
        by.set(c.currency, t);
      }
      const byCurrency = [...by.values()].sort((p, q) => p.currency.localeCompare(q.currency));
      return worst ? { ...worst, unreadableRows, byCurrency, ...household } : { status: "complete", unreadableRows, byCurrency, ...household };
    }
    return {
      ...(worst ?? { status: "complete" as const }),
      stated: rec?.netWorthStated ?? rec?.assetsStated,
      extracted: round2(each.reduce((sum, c) => sum + (c.extracted ?? 0), 0)),
      currency: rec?.currency,
      unreadableRows,
      ...household,
    };
  }
  const rec = reviewedReconciliation(x, review);
  const unreadableRows = x.accounts.flatMap((a) => a.holdings).filter((h) => isUnmatchedRow(h) && enteredValue(h, review) === undefined && !leftOut(h, review)).length;
  const totalled = !!x.documentKind && TOTALLED_KINDS.has(x.documentKind);
  const base = {
    stated: rec?.netWorthStated ?? rec?.assetsStated,
    extracted: rec?.netWorthExtracted,
    currency: rec?.currency,
    unreadableRows,
  };
  if (rec?.status === "mismatch") return { status: "incomplete", reason: "total_mismatch", ...base };
  const uncompared = uncomparedEntries(x, review);
  if (uncompared.length > 0) {
    const otherCurrencies = [...new Set(uncompared.map((u) => u.currency).filter((c): c is CurrencyCode => !!c && c !== rec?.currency))].sort();
    return { status: "incomplete", reason: "total_unverified", ...base, unverifiedRows: uncompared.length, ...(otherCurrencies.length ? { otherCurrencies } : {}) };
  }
  if (unreadableRows > 0) return { status: "incomplete", reason: "unreadable_rows", ...base };
  // #140: a total whose currency couldn't be established was stated; the record keeps why it couldn't be checked.
  if (totalled && rec?.status !== "matched") return { status: "unknown", reason: "no_stated_total", ...base, ...(rec?.currencyProblem ? { currencyProblem: rec.currencyProblem } : {}) };
  return { status: "complete", ...base };
}

/**
 * #141 review: why a saved extraction's unchecked total couldn't be used, from its applicable reconciliation: a
 * consolidated statement's first account whose total was unavailable (the one completenessOf reports as unknown) while
 * its accounts are still saved with it, else the document's own. Undefined when it recorded none (no total at all).
 */
export function savedCurrencyProblem(x?: Pick<ExtractionResult, "accounts" | "reconciliation">): CurrencyProblem | undefined {
  if (!x) return undefined;
  const accounts = x.accounts ?? [];
  const rec = accounts.length > 1 && accounts.every((a) => a.reconciliation) ? accounts.find((a) => a.reconciliation!.status === "unavailable")?.reconciliation : x.reconciliation;
  return rec?.status === "unavailable" ? rec.currencyProblem : undefined;
}

/**
 * The stored condition, or (for documents imported before it was stored) the one derived from the extraction.
 * #141 review: a no-total completeness saved without its currency reason (released #139) takes the reason its saved
 * extraction already records. Only the explanation is added: the stored status, reason and figures (with the
 * advisor's import review) are kept, and nothing is written back.
 */
export function recordedCompleteness(doc: SourceDocument): ImportCompleteness | undefined {
  const c = doc.importCompleteness ?? completenessOf(doc);
  if (c?.status !== "unknown" || c.reason !== "no_stated_total" || c.currencyProblem) return c;
  const currencyProblem = savedCurrencyProblem(doc.extraction);
  return currencyProblem ? { ...c, currencyProblem } : c;
}

/**
 * Open import issues: documents not imported completely that still have
 * holdings in the workspace. Removing every holding an import produced
 * removes its issue; confirming those holdings doesn't.
 */
export function importIssues(docs: SourceDocument[], holdings: Pick<Holding, "sourceTrace">[]): ImportIssue[] {
  const inUse = new Set(holdings.map((h) => h.sourceTrace?.sourceDocumentId).filter(Boolean));
  const issues: ImportIssue[] = [];
  for (const doc of docs) {
    if (!inUse.has(doc.id)) continue;
    const c = recordedCompleteness(doc);
    if (!c || c.status === "complete") continue;
    const common = { documentId: doc.id, fileName: doc.fileName, stated: c.stated, extracted: c.extracted, currency: c.currency };
    if (c.reason === "total_mismatch") issues.push({ kind: "total_mismatch", ...common });
    if (c.unreadableRows > 0) issues.push({ kind: "unreadable_rows", ...common, rows: c.unreadableRows });
    if (c.reason === "no_stated_total") issues.push({ kind: "no_stated_total", ...common, ...(c.currencyProblem ? { currencyProblem: c.currencyProblem } : {}) });
    if (c.reason === "total_unverified") issues.push({ kind: "total_unverified", ...common, rows: c.unverifiedRows ?? 1, ...(c.otherCurrencies?.length ? { otherCurrencies: c.otherCurrencies } : {}) });
  }
  return issues;
}

/** Ids of holdings that came from a document with an open import issue. */
export function holdingsFromIncompleteImports(docs: SourceDocument[], holdings: Pick<Holding, "id" | "sourceTrace">[]): Set<string> {
  const docIds = new Set(importIssues(docs, holdings).map((i) => i.documentId));
  return new Set(holdings.filter((h) => h.sourceTrace?.sourceDocumentId && docIds.has(h.sourceTrace.sourceDocumentId)).map((h) => h.id));
}

const money = (n: number | undefined, currency?: string) =>
  n === undefined ? "n/a" : `${currency ? `${currency} ` : ""}${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** One line per issue, for readiness details, notices and the Copilot. */
export function describeImportIssue(i: ImportIssue): string {
  switch (i.kind) {
    case "total_mismatch":
      return `${i.fileName}: imported rows add up to ${money(i.extracted, i.currency)} but the document states ${money(i.stated, i.currency)}`;
    case "unreadable_rows":
      return `${i.fileName}: ${i.rows} row${i.rows === 1 ? "" : "s"} couldn't be read and weren't imported`;
    case "no_stated_total":
      // #140: a record saved without the reason (before #140) keeps the existing line.
      return i.currencyProblem
        ? `${i.fileName}: its ${currencyProblemReason(i.currencyProblem)}, so the import can't be checked against it and its completeness is unknown`
        : `${i.fileName}: no stated total to check the import against, so completeness is unknown`;
    case "total_unverified": {
      const n = i.rows ?? 1;
      const values = `${n} entered value${n === 1 ? "" : "s"}`;
      return i.otherCurrencies?.length
        ? `${i.fileName}: ${values} in ${i.otherCurrencies.join(", ")} can't be added to the document's ${i.currency ?? "stated"} total, so the import can't be checked against it`
        : `${i.fileName}: ${values} can't be checked against the document's totals, so the import can't be verified`;
    }
  }
}

/**
 * The part of a source document readiness needs, for sending to the server
 * (the PDF route) without the full extraction.
 */
export function forReadiness(doc: SourceDocument): SourceDocument {
  return { id: doc.id, fileName: doc.fileName, sourceType: doc.sourceType, uploadedAt: doc.uploadedAt, extractionStatus: doc.extractionStatus, importCompleteness: recordedCompleteness(doc) };
}
