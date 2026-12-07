import type { CurrencyCode, ExtractedHolding, ExtractionResult, Holding, ImportCompleteness, Reconciliation, SourceDocument } from "@/domain/types";
import { validCostBasis } from "./taxFacts";

// Whether an imported document was imported completely. A PDF whose rows
// don't add up to the total it states, whose total can't be found, or that
// had rows too unclear to import is incomplete (or of unknown completeness).
// The condition is stored with the source document at import time, so it
// survives reloads, and it's a property of the document, not of the rows:
// confirming the rows that did import doesn't make the missing ones appear.

export interface ImportIssue {
  kind: "total_mismatch" | "unreadable_rows" | "no_stated_total";
  documentId: string;
  fileName: string;
  /** The document's own total, and what the imported rows add up to. */
  stated?: number;
  extracted?: number;
  currency?: CurrencyCode;
  /** Rows left out because they couldn't be read (unreadable_rows). */
  rows?: number;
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

/**
 * The document's reconciliation with the advisor's entered values counted: the stated total is compared again with
 * the recognized rows plus the entered ones, by the parser's own rule (half a cent per row for a positioned report).
 * Only a statement's single stated total is rechecked; a plan's separate asset and liability totals, a document with
 * conflicting totals, and an entered value in another currency leave the observed result as it was.
 */
export function reviewedReconciliation(x: Pick<ExtractionResult, "accounts" | "reconciliation" | "documentKind" | "warnings">, review?: ImportReview): Reconciliation | undefined {
  const rec = x.reconciliation;
  if (!rec) return rec;
  const entered = x.accounts.flatMap((a) => a.holdings.flatMap((h) => {
    const v = enteredValue(h, review);
    return v === undefined ? [] : [{ h, v }];
  }));
  if (entered.length === 0) return rec;
  const stated = rec.netWorthStated ?? rec.assetsStated;
  const sameCurrency = entered.every(({ h }) => (h.currency ?? rec.currency) === rec.currency);
  if (!x.documentKind || !TOTALLED_KINDS.has(x.documentKind) || stated === undefined || rec.status === "unavailable" || !sameCurrency) return rec;
  if ((x.warnings ?? []).some((w) => CONFLICTING_TOTALS.test(w.message))) return rec;
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const add = entered.reduce((s, { h, v }) => s + (h.isLiability ? -v : v), 0);
  const addAssets = entered.reduce((s, { h, v }) => s + (h.isLiability ? 0 : v), 0);
  const netWorthExtracted = round2(rec.netWorthExtracted + add);
  const tolerance = x.documentKind === "holdings_report" ? rec.tolerance + entered.length * 0.005 : rec.tolerance;
  const matched = Math.round(Math.abs(stated - netWorthExtracted) * 100) <= Math.round(tolerance * 100);
  return { ...rec, status: matched ? "matched" : "mismatch", assetsExtracted: round2(rec.assetsExtracted + addAssets), netWorthExtracted, tolerance };
}

/** Completeness of a freshly extracted document, recorded on its SourceDocument, with the advisor's import review. */
export function completenessOf(doc: Pick<SourceDocument, "extraction">, review?: ImportReview): ImportCompleteness | undefined {
  const x = doc.extraction;
  if (!x || !x.ok) return undefined;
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
  if (unreadableRows > 0) return { status: "incomplete", reason: "unreadable_rows", ...base };
  if (totalled && rec?.status !== "matched") return { status: "unknown", reason: "no_stated_total", ...base };
  return { status: "complete", ...base };
}

/** The stored condition, or (for documents imported before it was stored) the one derived from the extraction. */
export const recordedCompleteness = (doc: SourceDocument) => doc.importCompleteness ?? completenessOf(doc);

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
    if (c.reason === "no_stated_total") issues.push({ kind: "no_stated_total", ...common });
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
      return `${i.fileName}: no stated total to check the import against, so completeness is unknown`;
  }
}

/**
 * The part of a source document readiness needs, for sending to the server
 * (the PDF route) without the full extraction.
 */
export function forReadiness(doc: SourceDocument): SourceDocument {
  return { id: doc.id, fileName: doc.fileName, sourceType: doc.sourceType, uploadedAt: doc.uploadedAt, extractionStatus: doc.extractionStatus, importCompleteness: recordedCompleteness(doc) };
}
