"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, FileUp, Info, Loader2, XCircle } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import { Card, CardBody, CardHeader, CardSubtitle, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { ACCOUNT_TYPE_LABELS } from "@/domain/accountTaxonomy";
import { ASSET_CLASS_LABELS } from "@/domain/assetTaxonomy";
import type { ExtractedAccount, ExtractedHolding, ExtractionResult, Reconciliation, SourceDocument } from "@/domain/types";
import { formatCalendarDate, formatCurrency } from "@/utils/formatting";
import { PdfReadError, readPdfInBrowser } from "@/ingestion/pdf/readPdfBrowser";
import { parseStatementPdf } from "@/ingestion/documents/parseStatementPdf";
import { extractionToWorkspace, importedAssetClass, importedValuationDate, isUnclassifiedPosition } from "@/ingestion/documents/toWorkspace";
import { useImportTarget } from "./importTarget";
import {
  accountView,
  codeAmount,
  completenessOf,
  currencyProblemReason,
  describeImportIssue,
  enteredValue,
  importIssues,
  isUnmatchedRow,
  leftOut,
  reviewedReconciliation,
  rowsAgainstTotal,
  uncomparedEntries,
  type ImportReview,
} from "@/engines/importCompleteness";
import { COST_BASIS_INPUT_HELP, hasCostBasisQuestion, parseCostBasisInput } from "@/engines/taxFacts";
import { matchShownRows, shownStatementRows, statementConfirmation, type ShownStatementRow } from "@/engines/statementSuggestions";
import { StatementConfirmStep } from "./StatementConfirmStep";

type State =
  | { step: "idle" }
  | { step: "reading"; page: number; total: number; fileName: string }
  | { step: "done"; result: ExtractionResult; file: File }
  | { step: "error"; message: string };

const KIND_LABEL: Record<string, string> = {
  financial_plan_lifeview: "Financial plan (LifeView-style)",
  statement_table: "Statement (holdings table)",
  holdings_report: "Holdings report (positioned table)",
};

// Reads a PDF in the browser, recognizes the document, reconciles it against
// its own totals, and loads it into the workspace in one step. Nothing is
// uploaded: the 4.5 MB request limit of the hosting platform doesn't apply and
// the file stays on the advisor's machine.
export function PdfImport() {
  const router = useRouter();
  const client = useAtlasStore((s) => s.client);
  const loadImported = useAtlasStore((s) => s.loadImportedEngagement);
  const addImported = useAtlasStore((s) => s.addImportedToEngagement);
  const removeHolding = useAtlasStore((s) => s.removeHolding);
  const target = useImportTarget();
  const [state, setState] = React.useState<State>({ step: "idle" });
  // The advisor's import review of the document on screen; a new file starts a new review.
  const [review, setReview] = React.useState<ImportReview>({});
  // Final usability task 5: the advisor's "Confirm statement values" at the end of the review, recorded once the import
  // is saved. Any change to the review asks for it again (what is eligible may have changed).
  // Fix round 1: the rows shown as eligible when the advisor confirmed (null: not confirmed); only those can be recorded.
  const [confirmValues, setConfirmValues] = React.useState<ShownStatementRow[] | null>(null);
  const confirmStatementValues = useAtlasStore((s) => s.confirmStatementValues);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const onReview = (next: ImportReview) => {
    setReview(next);
    setConfirmValues(null);
  };

  async function onFile(file: File | undefined) {
    if (!file) return;
    setState({ step: "reading", page: 0, total: 0, fileName: file.name });
    setReview({});
    setConfirmValues(null);
    try {
      const result = await readStatementPdf(file, (page, total) => setState({ step: "reading", page, total, fileName: file.name }));
      setState({ step: "done", result, file });
    } catch (e) {
      setState({ step: "error", message: pdfErrorMessage(e) });
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function load(mode: "new" | "add" | "target") {
    if (state.step !== "done") return;
    const { result, file } = state;
    const imported = extractionToWorkspace(result, {
      fileName: file.name,
      sizeBytes: file.size,
      reportingCurrency: client.proposalOutputCurrency || "USD",
      country: client.reportingCountry,
      targetAccountId: mode === "target" ? target.account?.id : undefined,
      review,
    });
    if (mode === "target") {
      // A statement's positions replace the account's single imported balance.
      addImported(imported);
      if (target.replace && imported.holdings.length > 0) removeHolding(target.replace.id);
      router.push(accountsAfterLoad(recordConfirmation(imported)));
      return;
    }
    if (mode === "new") {
      const current = client.householdName || client.fullName;
      const ok = confirm(
        `Load "${imported.clientName ?? file.name}" as a new client?\n\n` +
          (current ? `This replaces the current client (${current}) and its accounts, holdings and recommendations. ` : "") +
          "Your firm & branding are kept."
      );
      if (!ok) return;
      loadImported(imported);
    } else {
      addImported(imported);
    }
    router.push(accountsAfterLoad(recordConfirmation(imported)));
  }

  /**
   * Recorded only once the import is saved (a refused import has no document, so nothing is confirmed), and only for
   * the rows the review showed, matched to this load's holdings by their source rows. What was recorded is reported on
   * Accounts & Assets through the address it opens.
   */
  function recordConfirmation(imported: ReturnType<typeof extractionToWorkspace>) {
    if (!confirmValues?.length) return null;
    const recorded = confirmStatementValues(imported.sourceDocument.id, matchShownRows(imported.holdings, confirmValues));
    return { confirmed: recorded.length, notConfirmed: confirmValues.length - recorded.length, asOf: imported.sourceDocument.statementDate ?? null };
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>PDF statement or financial plan</CardTitle>
        <CardSubtitle>
          Read in your browser: the file isn&apos;t uploaded. Recognizes financial plans with a Balance Sheet (LifeView-style)
          and statements with a holdings table, and checks the result against the document&apos;s own totals.
        </CardSubtitle>
      </CardHeader>
      <CardBody className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
          <Button onClick={() => fileRef.current?.click()} disabled={state.step === "reading"} iconLeft={<FileUp className="h-4 w-4" />}>
            Choose PDF
          </Button>
          <span className="text-2xs text-ink-500">Up to 25 MB and 300 pages. Scanned PDFs: use the Screenshot / Image tab.</span>
        </div>

        {state.step === "reading" && (
          <div role="status" className="flex items-center gap-2 text-[13px] text-ink-700">
            <Loader2 className="h-4 w-4 animate-spin" />
            Reading {state.fileName}
            {state.total > 0 && ` · page ${state.page} of ${state.total}`}
          </div>
        )}

        {state.step === "error" && (
          <div role="alert" className="flex items-start gap-2 rounded-md bg-negative-50 ring-1 ring-inset ring-negative-500/30 px-3 py-2.5 text-[13px] text-negative-600">
            <XCircle className="h-4 w-4 mt-0.5 shrink-0" /> {state.message}
          </div>
        )}

        {state.step === "done" && (
          <ImportResult
            result={state.result}
            fileName={state.file.name}
            onLoad={load}
            targetName={target.account?.name}
            review={review}
            onReview={onReview}
            confirmValues={confirmValues}
            onConfirmValues={setConfirmValues}
          />
        )}
      </CardBody>
    </Card>
  );
}

/** Reads a PDF in the browser and recognizes it (statement-first onboarding reads statements the same way). */
export async function readStatementPdf(file: File, onPage?: (page: number, total: number) => void): Promise<ExtractionResult> {
  const pdf = await readPdfInBrowser(file, onPage);
  return parseStatementPdf(pdf, file.name.replace(/\.pdf$/i, ""));
}

export const pdfErrorMessage = (e: unknown) => (e instanceof PdfReadError ? e.message : `Couldn't read that PDF: ${(e as Error).message}`);

// Statement warnings the import review shows in its own words, live: the rows that couldn't be read (listed in the
// table with what to do about them) and the total mismatch (the reconciliation above, recalculated with the
// advisor's entries). Every other warning is shown as read.
const CURRENCY_PROBLEM_WARNING = /^The statement prints this account's total in different currencies|^The statement's account total doesn't state a currency/;
const SHOWN_BY_REVIEW = [/couldn't be read reliably and won't be imported/, /^The imported rows add up to /, /^The statement's household total \(/];

/** A printed total in its own currency, by code (the review of 46fa4f4): never converted, never a bare symbol. */
const printedMoney = (t: { amount: number; currency?: string }) =>
  t.currency ? codeMoney(t.amount, t.currency) : `${t.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (currency not stated)`;

const PREVIEW_DOC = "import-preview";

/**
 * Import review (7 December 2026): the statement as read, by account, with its totals, each row's source, the rows
 * whose value couldn't be read and the positions with no cost basis, fixed in place before loading. What stays
 * unresolved is listed with what it blocks. Entries are the advisor's and are labelled so; nothing becomes a zero.
 */
export function ImportResult({
  result,
  fileName,
  onLoad,
  targetName,
  review = {},
  onReview,
  actions,
  confirmValues = null,
  onConfirmValues,
}: {
  result: ExtractionResult;
  fileName: string;
  onLoad?: (mode: "new" | "add" | "target") => void;
  targetName?: string;
  review?: ImportReview;
  onReview?: (next: ImportReview) => void;
  /** Statement-first onboarding: its own commit panel in place of the load buttons. */
  actions?: React.ReactNode;
  /** Final usability task 5: whether the advisor chose to confirm the eligible statement values (recorded on save). */
  confirmValues?: ShownStatementRow[] | null;
  onConfirmValues?: (rows: ShownStatementRow[] | null) => void;
}) {
  const rows = result.accounts.flatMap((a) => a.holdings.map((h) => ({ a, h })));
  const isPlan = result.documentKind === "financial_plan_lifeview";
  const isStatement = result.documentKind === "statement_table" || result.documentKind === "holdings_report";
  const balanceOnly = rows.filter(({ h }) => h.warnings.some((w) => /only this account's balance/.test(w.message))).length;
  const rec = reviewedReconciliation(result, review);
  const currency = rec?.currency ?? result.accounts.find((a) => a.currency)?.currency ?? "USD";
  const valueOf = (h: ExtractedHolding) => h.marketValue ?? enteredValue(h, review);
  // A document with more than one currency shows every amount with its code: "$25.00" for CAD would read as USD.
  const mixed = new Set(rows.map(({ a, h }) => h.currency ?? a.currency ?? currency)).size > 1;
  const money = (v: number, cur: string) => (mixed ? codeMoney(v, cur) : formatCurrency(v, cur));
  const imported = rows.filter(({ h }) => h.status !== "excluded" && valueOf(h) != null);
  const unresolved = rows.filter(({ h }) => isUnmatchedRow(h) && enteredValue(h, review) === undefined && !leftOut(h, review));
  // Only a position the statement gives no cost basis for (a stated zero is a stated basis) and the advisor hasn't answered.
  const basisOpen = imported.filter(({ h }) => h.costBasis == null && needsBasis(h) && review.costBasis?.[h.id] === undefined);
  // Entered values the statement's total can't include (another currency, or totals that can't be rechecked).
  const uncompared = uncomparedEntries(result, review);
  const undated = imported.filter(({ a, h }) => !importedValuationDate(result, a, h)).length;
  const unclassified = imported.filter(({ h }) => isUnclassifiedPosition(h)).length;
  // The same issues readiness will report for this document once it's loaded, from the same functions.
  const completeness = completenessOf({ extraction: result }, review);
  const issues = importIssues(
    [{ id: PREVIEW_DOC, fileName, sourceType: "pdf_text", uploadedAt: "", extractionStatus: "extracted", importCompleteness: completeness } as SourceDocument],
    [{ sourceTrace: { sourceDocumentId: PREVIEW_DOC, sourceType: "pdf_text" } }]
  );

  // Final usability task 5: the values this statement would bring in, as the load converts them, and which of them can
  // be confirmed at the end of this review (the same rule the store applies when it records the confirmation).
  const reportingCurrency = useAtlasStore((s) => s.client.proposalOutputCurrency) || "USD";
  const fxRates = useAtlasStore((s) => s.fxRates);
  // Statements only: a financial plan's lines are never confirmed here.
  const confirmation = React.useMemo(() => {
    if (!onConfirmValues || !isStatement) return null;
    const ws = extractionToWorkspace(result, { fileName, reportingCurrency, review });
    return { total: ws.holdings.length, holdings: ws.holdings, ...statementConfirmation(ws.holdings, ws.sourceDocument, { rates: fxRates, reportingCurrency }) };
  }, [onConfirmValues, isStatement, result, fileName, reportingCurrency, review, fxRates]);
  const confirming = !!confirmation && !!confirmValues?.length;
  // What the advisor confirms is the rows shown now, by their source rows (fix round 1).
  const onConfirmStep = (on: boolean) => onConfirmValues?.(on && confirmation ? shownStatementRows(confirmation.holdings, confirmation.eligibleIds) : null);

  const set = (patch: (r: ImportReview) => ImportReview) => onReview?.(patch(review));
  const enter = (id: string, v: number) =>
    set((r) => ({ ...r, entered: { ...r.entered, [id]: v }, notHoldings: (r.notHoldings ?? []).filter((x) => x !== id) }));
  const markNotHolding = (id: string) =>
    set((r) => ({ ...r, notHoldings: [...new Set([...(r.notHoldings ?? []), id])], entered: omit(r.entered, id) }));
  const undoRow = (id: string) =>
    set((r) => ({ ...r, entered: omit(r.entered, id), notHoldings: (r.notHoldings ?? []).filter((x) => x !== id), costBasis: omit(r.costBasis, id) }));
  const setBasis = (id: string, v: number | "unknown" | undefined) =>
    set((r) => ({ ...r, costBasis: v === undefined ? omit(r.costBasis, id) : { ...r.costBasis, [id]: v } }));

  // The review of 95a80e2: a document whose rows can't be attributed to its accounts stops here, before any value
  // can be reviewed or loaded: one account statement at a time. Onboarding's commit panel says so with its own action.
  if (result.accountAttribution?.status === "unreliable") {
    return (
      <div className="space-y-3" data-testid="import-review">
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-700">
          <Badge tone="navy">{KIND_LABEL[result.documentKind ?? ""] ?? "PDF"}</Badge>
          {result.clientNameDetected && <span>Client: <span className="font-medium text-ink-900">{result.clientNameDetected}</span></span>}
          {result.pageCount && <span>· {result.pageCount} pages</span>}
        </div>
        {actions ?? (
          <div role="alert" className="flex items-start gap-2 rounded-md bg-negative-50 ring-1 ring-inset ring-negative-600/30 px-3 py-2.5 text-[13px] text-ink-900" data-testid="import-unattributed">
            <XCircle className="h-4 w-4 mt-0.5 shrink-0 text-negative-600" />
            <span>
              This document appears to hold more than one account, but its rows can&apos;t be attributed to them reliably
              {result.accountAttribution.problem ? ` (${result.accountAttribution.problem})` : ""}. Nothing can be loaded from it: supply one account statement at a time.
            </span>
          </div>
        )}
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div role="alert" className="flex items-start gap-2 rounded-md bg-warning-50 ring-1 ring-inset ring-warning-500/30 px-3 py-2.5 text-[13px] text-ink-800">
        <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-warning-500" />
        <div>
          <div className="font-medium">Nothing to import from {fileName}</div>
          <div className="text-ink-600">{result.warnings[0]?.message ?? "No holdings were found."}</div>
        </div>
      </div>
    );
  }

  // An account's recognized value per currency: amounts in different currencies are never added together.
  const accountTotals = (a: ExtractedAccount) => {
    const by = new Map<string, number>();
    for (const h of a.holdings) {
      const v = h.status === "excluded" ? undefined : valueOf(h);
      if (v == null) continue;
      const cur = h.currency ?? a.currency ?? currency;
      by.set(cur, Math.round(((by.get(cur) ?? 0) + (h.isLiability && v > 0 ? -v : v)) * 100) / 100);
    }
    if (by.size === 0) return money(0, a.currency ?? currency);
    // The statement total's currency first.
    return [...by.entries()].sort(([x], [y]) => (x === currency ? -1 : y === currency ? 1 : x.localeCompare(y))).map(([cur, v]) => money(v, cur)).join(" + ");
  };
  const statedTotal = rec?.netWorthStated ?? rec?.assetsStated;

  return (
    <div className="space-y-3" data-testid="import-review">
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-700">
        <Badge tone="navy">{KIND_LABEL[result.documentKind ?? ""] ?? "PDF"}</Badge>
        {result.clientNameDetected && <span>Client: <span className="font-medium text-ink-900">{result.clientNameDetected}</span></span>}
        {result.asOfDate && <span>· As of {formatCalendarDate(result.asOfDate)}</span>}
        {result.pageCount && <span>· {result.pageCount} pages</span>}
      </div>

      {uncompared.length > 0 && rec?.status !== "mismatch" ? (
        <UnverifiedTotal rec={rec!} currency={currency} entries={uncompared.map(({ h, v, currency: c }) => ({ name: h.assetName ?? h.symbol ?? "Unnamed row", value: v, currency: c ?? currency }))} />
      ) : (
        <ReconciliationBadge rec={rec} lines={imported.length} statement={isStatement} />
      )}

      {result.warnings
        .filter((w) => !SHOWN_BY_REVIEW.some((re) => re.test(w.message)))
        // #140: the badge already explains an account total whose currency couldn't be established; said once.
        .filter((w) => !(rec?.status === "unavailable" && rec.currencyProblem && CURRENCY_PROBLEM_WARNING.test(w.message)))
        .map((w, i) => (
          <div key={i} className="flex items-start gap-2 text-[12px] text-ink-600">
            <Info className="h-3.5 w-3.5 mt-0.5 shrink-0 text-ink-400" /> {w.message}
          </div>
        ))}
      {balanceOnly > 0 && (
        <div className="flex items-start gap-2 text-[12px] text-ink-600">
          <Info className="h-3.5 w-3.5 mt-0.5 shrink-0 text-ink-400" />
          {balanceOnly} account{balanceOnly === 1 ? " is" : "s are"} imported as a single balance because the document doesn&apos;t list the holdings
          inside {balanceOnly === 1 ? "it" : "them"}. Add positions from a custodial statement later for an accurate allocation.
        </div>
      )}

      <div className="overflow-x-auto rounded-md ring-1 ring-ink-100">
        <table className="w-full text-[12px]">
          <thead className="bg-slatey-50 text-ink-500">
            <tr>
              {/* UI polish PR 7 (8h): 5 columns. The account type, and the date its rows share, are in the account's row. */}
              <th className="text-left px-3 py-1.5 font-medium">Account / asset</th>
              <th className="text-left px-3 py-1.5 font-medium">Asset class</th>
              <th className="text-right px-3 py-1.5 font-medium">Value</th>
              <th className="text-left px-3 py-1.5 font-medium">Cost basis</th>
              <th className="text-left px-3 py-1.5 font-medium">Source</th>
            </tr>
          </thead>
          {result.accounts.map((a) => {
            const dates = a.holdings.map((h) => importedValuationDate(result, a, h));
            // One date for the account when every row has the same (or none); otherwise each row shows its own.
            const sharedDate = dates.length > 0 && dates.every((d) => d === dates[0]);
            const dateText = (d: string | undefined) => (d ? `As of ${formatCalendarDate(d)}` : <span className="text-warning-600">Date not stated</span>);
            return (
            <tbody key={a.id}>
              <tr className="bg-slatey-50/60" data-testid="import-review-account">
                <td colSpan={5} className="px-3 py-1.5 text-ink-700">
                  <span className="font-medium text-ink-900">{a.accountName ?? "Imported account"}</span>
                  {" · "}recognized {accountTotals(a)}
                  {(() => {
                    // One account: the document's total. Several, each under its own total: that account's own.
                    const own = result.accounts.length > 1 && a.reconciliation;
                    if (result.accounts.length > 1 && !own) return null;
                    const r = own ? reviewedReconciliation(accountView(result, a), review) : rec;
                    const stated = own ? (r?.netWorthStated ?? r?.assetsStated) : statedTotal;
                    const open = own ? uncomparedEntries(accountView(result, a), review) : uncompared;
                    if (stated === undefined) return null;
                    return (
                      <>
                        {" · "}statement total {money(stated, r?.currency ?? currency)}
                        {" · "}
                        <span
                          className={
                            r?.status === "matched" && open.length === 0
                              ? Math.round((stated - r.netWorthExtracted) * 100) === 0
                                ? "text-positive-600"
                                : "text-ink-700"
                              : "text-negative-600 font-medium"
                          }
                          data-testid="account-total-status"
                        >
                          {r?.status !== "matched"
                            ? `difference ${money(stated - (r?.netWorthExtracted ?? 0), r?.currency ?? currency)}`
                            : open.length > 0
                              ? "total can't be verified"
                              : Math.round((stated - r.netWorthExtracted) * 100) !== 0
                                ? // #140: accepted by the reader's tolerance but not exact, in the badge's words (the review of bad7482:
                                  // an update can't replace saved holdings with it when the total is printed in cents).
                                  rowsGap(stated, r.netWorthExtracted, r.currency ?? currency)
                                : "accounted for"}
                        </span>
                      </>
                    );
                  })()}
                  {(a.accountType || sharedDate) && (
                    <div className="mt-0.5 text-ink-500" data-testid="import-review-account-detail">
                      {a.accountType ? ACCOUNT_TYPE_LABELS[a.accountType] : null}
                      {a.accountType && sharedDate ? " · " : null}
                      {sharedDate ? dateText(dates[0]) : null}
                    </div>
                  )}
                </td>
              </tr>
              {a.holdings.map((h, i) => (
                <tr key={h.id} className="border-t border-ink-100 align-top" data-testid={isUnmatchedRow(h) ? "unmatched-row" : undefined}>
                  <td className="px-3 py-1.5 text-ink-900">
                    {h.assetName ?? h.symbol ?? "Unnamed row"}
                    {h.notes?.replace(/ \(from.*\)$/, "") && <div className="text-ink-500">{h.notes.replace(/ \(from.*\)$/, "")}</div>}
                    {!sharedDate && <div className="text-ink-500 tabular">{dateText(dates[i])}</div>}
                  </td>
                  {/* The class and date the workspace will receive (#104, #105). */}
                  <td className="px-3 py-1.5 text-ink-600">
                    {isUnclassifiedPosition(h) ? (
                      <span className="text-warning-600">Unclassified: needs review</span>
                    ) : importedAssetClass(h) === "custom" ? (
                      "Other / unclassified (balance only)"
                    ) : (
                      ASSET_CLASS_LABELS[importedAssetClass(h)]
                    )}
                  </td>
                  <td className={`px-3 py-1.5 text-right tabular font-medium ${(h.marketValue ?? 0) < 0 ? "text-negative-600" : "text-ink-900"}`}>
                    {isUnmatchedRow(h) ? (
                      <UnmatchedValue
                        h={h}
                        currency={h.currency ?? currency}
                        entered={enteredValue(h, review)}
                        isLeftOut={leftOut(h, review)}
                        editable={!!onReview}
                        money={money}
                        onEnter={(v) => enter(h.id, v)}
                        onNotHolding={() => markNotHolding(h.id)}
                        onUndo={() => undoRow(h.id)}
                      />
                    ) : h.marketValue == null ? (
                      <span className="text-[12px] text-warning-600">Not imported</span>
                    ) : (
                      money(h.marketValue, h.currency ?? currency)
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-ink-600">
                    {h.costBasis != null ? (
                      <span className="tabular" title="As stated on the statement">{money(h.costBasis, h.currency ?? currency)}</span>
                    ) : valueOf(h) == null || !needsBasis(h) ? (
                      "—"
                    ) : (
                      <CostBasisCell
                        currency={h.currency ?? currency}
                        answer={review.costBasis?.[h.id]}
                        editable={!!onReview}
                        money={money}
                        onAnswer={(v) => setBasis(h.id, v)}
                      />
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-ink-600">
                    <SourceCell h={h} />
                  </td>
                </tr>
              ))}
            </tbody>
            );
          })}
        </table>
      </div>

      <StillOpen
        issues={issues.map(describeImportIssue)}
        unresolved={unresolved.map(({ h }) => `${h.assetName ?? h.symbol ?? "Unnamed row"}${h.sourceTrace.page ? ` (page ${h.sourceTrace.page})` : ""}`)}
        basisOpen={basisOpen.map(({ h }) => h.assetName ?? h.symbol ?? "Unnamed row")}
        toConfirm={imported.length}
        confirming={confirming && confirmation!.asOf ? { n: confirmValues!.length, asOf: confirmation!.asOf } : null}
        accounted={issues.length === 0 && rec?.status === "matched"}
        undated={undated}
        unclassified={unclassified}
      />

      {confirmation && <StatementConfirmStep confirmation={confirmation} total={confirmation.total} confirmed={confirming} shownCount={confirmValues?.length} onChange={onConfirmStep} />}

      {actions ?? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {targetName && !isPlan && <Button onClick={() => onLoad?.("target")}>Add to {targetName}</Button>}
          <Button variant={targetName && !isPlan ? "secondary" : "primary"} onClick={() => onLoad?.("add")}>
            Add to current client
          </Button>
          {/* Multiple clients: a statement for someone else starts a new client from the client list, never replacing this one. */}
          <a href="/clients" className="text-[13px] font-medium text-navy-700 underline underline-offset-2" data-testid="import-other-client">
            For a different client, start from your clients
          </a>
          <span className="text-2xs text-ink-500">
            {confirming && confirmValues!.length >= confirmation!.total
              ? "The values you confirmed are recorded when you add this statement; you’ll go straight to the accounts."
              : confirming
              ? "The other values arrive as “not confirmed”; you’ll go straight to confirming them."
              : <>Values arrive as &ldquo;not confirmed&rdquo;; you&apos;ll go straight to confirming them.</>}
          </span>
        </div>
      )}
    </div>
  );
}

const omit = <V,>(m: Record<string, V> | undefined, id: string): Record<string, V> | undefined => {
  if (!m || !(id in m)) return m;
  const { [id]: _drop, ...rest } = m;
  void _drop;
  return rest;
};

/** An amount with its currency code ("CAD 25.00"), for a document with more than one currency. */
const codeMoney = (v: number, cur: string) => codeAmount(v, cur);

/** #140: "USD 2.00 short of the statement total" or "USD 2.00 over the statement total", with the currency. */
const rowsGap = (stated: number, extracted: number, cur?: string) => {
  const cents = Math.round((extracted - stated) * 100);
  return `${codeAmount(Math.abs(cents) / 100, cur)} ${cents < 0 ? "short of" : "over"} the statement total`;
};

/**
 * The review of c2de17a: an entered value the statement's total can't include. The total can't be verified, so the
 * import stays unresolved; nothing is converted or added across currencies to make it look checked.
 */
function UnverifiedTotal({ rec, currency, entries }: { rec: Reconciliation; currency: string; entries: { name: string; value: number; currency: string }[] }) {
  const stated = rec.netWorthStated ?? rec.assetsStated;
  const other = entries.filter((e) => e.currency !== currency);
  return (
    <div role="alert" data-testid="import-total-unverified" className="flex items-start gap-2 rounded-md bg-negative-50 ring-1 ring-inset ring-negative-500/30 px-3 py-2 text-[13px] text-ink-800">
      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-negative-500" />
      <div>
        <span className="font-semibold text-negative-600">The statement&apos;s total can&apos;t be verified.</span>{" "}
        {other.length > 0 ? (
          <>
            The statement&apos;s total is {stated === undefined ? `in ${currency}` : codeMoney(stated, currency)}, and its {currency} rows add up to{" "}
            {codeMoney(rec.netWorthExtracted, currency)}. {other.map((e) => `${e.name} (${codeMoney(e.value, e.currency)}, as you entered it)`).join(", ")}{" "}
            {other.length === 1 ? "is" : "are"} in another currency, and amounts in different currencies aren&apos;t added together, so the total can&apos;t
            show whether the import covers the whole statement.
          </>
        ) : (
          <>The values you entered ({entries.map((e) => `${e.name}, ${codeMoney(e.value, e.currency)}`).join("; ")}) can&apos;t be checked against this document&apos;s totals.</>
        )}{" "}
        The import stays unresolved, which blocks the final PDF; check {entries.length === 1 ? "this value" : "these values"} against the statement.
      </div>
    </div>
  );
}

/**
 * A position with a cost basis to ask about: a security row (an identifier or units, not a plan's single balance),
 * other than cash or a liability, as the workspace will class it.
 */
const needsBasis = (h: ExtractedHolding) =>
  (!!h.symbol || !!h.identifier || h.quantity != null) && hasCostBasisQuestion({ assetClass: importedAssetClass(h), isLiability: h.isLiability });

/** Where a figure came from: the page, and the statement's own text for the row. */
function SourceCell({ h }: { h: ExtractedHolding }) {
  const raw = h.sourceTrace.rawText?.trim();
  const page = h.sourceTrace.page ? `Page ${h.sourceTrace.page}` : "Statement";
  if (!raw) return <span>{page}</span>;
  return (
    <details data-testid="row-source">
      <summary className="cursor-pointer text-navy-700 hover:underline">{page}</summary>
      <div className="mt-1 max-w-[18rem] whitespace-pre-wrap break-words rounded bg-slatey-50 px-2 py-1 font-mono text-[11px] text-ink-700">{raw}</div>
    </details>
  );
}

/** A row the statement lists whose value couldn't be read: enter it from the statement, or say it isn't a holding. */
function UnmatchedValue({
  h,
  currency,
  entered,
  isLeftOut,
  editable,
  money,
  onEnter,
  onNotHolding,
  onUndo,
}: {
  money: (v: number, cur: string) => string;
  h: ExtractedHolding;
  currency: string;
  entered?: number;
  isLeftOut: boolean;
  editable: boolean;
  onEnter: (v: number) => void;
  onNotHolding: () => void;
  onUndo: () => void;
}) {
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const label = h.assetName ?? h.symbol ?? "this row";
  if (entered !== undefined || isLeftOut) {
    return (
      <div className="flex flex-col items-end gap-0.5 text-right">
        {entered !== undefined ? (
          <span data-testid="unmatched-entered">
            {money(entered, currency)} <span className="font-normal text-2xs text-ink-500">entered by you</span>
          </span>
        ) : (
          <span className="font-normal text-ink-600" data-testid="unmatched-left-out">Not a holding: left out</span>
        )}
        {editable && (
          <button type="button" className="text-2xs font-normal text-navy-700 hover:underline" onClick={onUndo}>
            Undo
          </button>
        )}
      </div>
    );
  }
  if (!editable) return <span className="text-[12px] text-warning-600">Needs review: not imported</span>;
  function submit() {
    const v = parseCostBasisInput(text);
    if (v === null || v <= 0) {
      setError("Enter the value shown on the statement, like 25,000 or 25000.50 (more than zero, at most two decimal places).");
      return;
    }
    setError(null);
    onEnter(v);
  }
  return (
    <div className="flex flex-col items-end gap-1 font-normal">
      <span className="text-warning-600">Value not read: not imported</span>
      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <span className="text-2xs text-ink-500">{currency}</span>
        <input
          aria-label={`Value of ${label} on the statement (${currency})`}
          data-testid="unmatched-value-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          inputMode="decimal"
          aria-invalid={error ? true : undefined}
          className="w-28 rounded border border-ink-200 px-1.5 py-0.5 text-right tabular text-[12px]"
        />
        <Button size="sm" type="submit">Use value</Button>
      </form>
      <button type="button" className="text-2xs text-navy-700 hover:underline" onClick={onNotHolding} data-testid="unmatched-not-holding">
        Not a holding (heading, subtotal or note)
      </button>
      {error && (
        <span role="alert" className="max-w-[16rem] text-2xs text-negative-600">
          {error}
        </span>
      )}
    </div>
  );
}

/** A position the statement gives no cost basis for: an amount, or the advisor's explicit Unknown. */
function CostBasisCell({
  currency,
  answer,
  editable,
  money,
  onAnswer,
}: {
  money: (v: number, cur: string) => string;
  currency: string;
  answer?: number | "unknown";
  editable: boolean;
  onAnswer: (v: number | "unknown" | undefined) => void;
}) {
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState(false);
  if (answer !== undefined) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1" data-testid="cost-basis-answer">
        {answer === "unknown" ? "Unknown (recorded by you)" : <span className="tabular">{money(answer, currency)} <span className="text-2xs text-ink-500">entered by you</span></span>}
        {editable && (
          <button type="button" className="text-2xs text-navy-700 hover:underline" onClick={() => onAnswer(undefined)}>
            Undo
          </button>
        )}
      </span>
    );
  }
  if (!editable) return <span className="text-warning-600">Not stated</span>;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-warning-600">Not stated</span>
      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          const v = parseCostBasisInput(text);
          if (v === null) return setError(true);
          setError(false);
          onAnswer(v);
        }}
      >
        <input
          aria-label={`Cost basis (${currency})`}
          data-testid="cost-basis-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          inputMode="decimal"
          aria-invalid={error ? true : undefined}
          className="w-24 rounded border border-ink-200 px-1.5 py-0.5 text-right tabular text-[12px]"
        />
        <Button size="sm" variant="secondary" type="submit">Save</Button>
        <Button size="sm" variant="secondary" type="button" onClick={() => onAnswer("unknown")} data-testid="cost-basis-unknown">
          Unknown
        </Button>
      </form>
      {error && (
        <span role="alert" className="max-w-[16rem] text-2xs text-negative-600">
          {COST_BASIS_INPUT_HELP}
        </span>
      )}
    </div>
  );
}

/** What is still open after the review, and what each item blocks. */
function StillOpen({
  issues,
  unresolved,
  basisOpen,
  toConfirm,
  confirming,
  accounted,
  undated,
  unclassified,
}: {
  confirming: { n: number; asOf: string } | null;
  accounted: boolean;
  issues: string[];
  unresolved: string[];
  basisOpen: string[];
  toConfirm: number;
  undated: number;
  unclassified: number;
}) {
  const blocking = issues.length > 0;
  return (
    <div
      role="region"
      aria-label="Still open after this review"
      data-testid="import-review-open"
      className={`rounded-md px-3 py-2.5 text-[12px] ring-1 ring-inset ${blocking ? "bg-negative-50 ring-negative-500/30" : "bg-slatey-50 ring-ink-200"}`}
    >
      <div className="mb-1 font-semibold text-ink-900">Still open after this review</div>
      <ul className="list-disc space-y-1 pl-4 text-ink-700">
        {issues.map((t) => (
          <li key={t} data-testid="open-blocker">
            <span className="font-medium text-negative-600">Blocks the final PDF</span> (&ldquo;Imported documents fully accounted for&rdquo;): {t}.
            {unresolved.length > 0 && /couldn't be read/.test(t) && <> Not imported: {unresolved.join(", ")}. Enter each value from the statement or mark it not a holding.</>}
          </li>
        ))}
        {basisOpen.length > 0 && (
          <li data-testid="open-cost-basis">
            Cost basis not recorded for {basisOpen.join(", ")}. This doesn&apos;t block the final PDF; Stratovell AI and Claude see it as not
            recorded and may ask you for it. Enter it or mark it Unknown above, or later on Accounts &amp; Assets.
          </li>
        )}
        {undated > 0 && (
          <li>
            {undated} value{undated === 1 ? " has" : "s have"} no date on the document and will be imported without one; check each date against
            the document.
          </li>
        )}
        {unclassified > 0 && (
          <li>
            {unclassified} position{unclassified === 1 ? " is" : "s are"} unclassified: the document doesn&apos;t say what kind of investment{" "}
            {unclassified === 1 ? "it is" : "they are"}, so {unclassified === 1 ? "it's" : "they're"} left unclassified rather than guessed.
          </li>
        )}
        <li data-testid="open-confirm">
          {confirming ? (
            toConfirm - confirming.n > 0 ? (
              `${confirming.n} of ${toConfirm} values will be recorded as confirmed as of ${formatCalendarDate(confirming.asOf)}; the other ${toConfirm - confirming.n} will arrive not confirmed. The final PDF needs every value confirmed (“All holding values confirmed”): you’ll confirm them on Accounts & Assets after loading.`
            ) : (
              `All ${toConfirm} values will be recorded as confirmed as of ${formatCalendarDate(confirming.asOf)}, which the final PDF needs (“All holding values confirmed”).`
            )
          ) : (
            <>
              {toConfirm} value{toConfirm === 1 ? "" : "s"} will arrive not confirmed. The final PDF needs every value confirmed (&ldquo;All holding
              values confirmed&rdquo;): you&apos;ll confirm them on Accounts &amp; Assets after loading.
            </>
          )}
        </li>
      </ul>
      {accounted && (
        <div className="mt-1.5 inline-flex items-center gap-1.5 text-positive-600" data-testid="open-accounted">
          <CheckCircle2 className="h-3.5 w-3.5" /> The import accounts for the whole document.
        </div>
      )}
    </div>
  );
}

export function ReconciliationBadge({ rec, lines, statement }: { rec?: Reconciliation; lines: number; statement?: boolean }) {
  const fmt = (n?: number) => (n === undefined ? "n/a" : formatCurrency(n, rec?.currency ?? "USD"));
  // The review of c692215: an account total whose currency couldn't be established was stated, but can't be checked.
  if (rec?.status === "unavailable" && rec.currencyProblem) {
    return (
      <div className="flex items-start gap-2 rounded-md bg-slatey-50 ring-1 ring-inset ring-ink-200 px-3 py-2 text-[13px] text-ink-700" data-testid="import-total-currency-problem">
        <Info className="h-4 w-4 mt-0.5 shrink-0 text-ink-400" />
        {lines} line{lines === 1 ? "" : "s"} found. The statement&apos;s {currencyProblemReason(rec.currencyProblem)}, so the rows can&apos;t be checked against it.
        Review each value carefully.
      </div>
    );
  }
  if (!rec || rec.status === "unavailable") {
    return (
      <div className="flex items-start gap-2 rounded-md bg-slatey-50 ring-1 ring-inset ring-ink-200 px-3 py-2 text-[13px] text-ink-700">
        <Info className="h-4 w-4 mt-0.5 shrink-0 text-ink-400" />
        {lines} line{lines === 1 ? "" : "s"} found. The document doesn&apos;t state totals to check against, so review each value carefully.
      </div>
    );
  }
  // The review of bad7482: accounts in different currencies are verified by currency, never as one sum.
  if (rec.byCurrency && rec.byCurrency.length > 0) {
    const matched = rec.status === "matched";
    // Currency codes, never symbols: "$" alone can't tell CAD from USD.
    const parts = rec.byCurrency.map((t) => `${codeMoney(t.extracted, t.currency)}${t.stated !== undefined && Math.abs(t.stated - t.extracted) >= 0.005 ? ` (statement ${codeMoney(t.stated, t.currency)})` : ""}`);
    return (
      <div
        role={matched ? "status" : "alert"}
        data-testid="import-currency-subtotals"
        className={`flex items-start gap-2 rounded-md ring-1 ring-inset px-3 py-2 text-[13px] text-ink-800 ${matched ? "bg-positive-50 ring-positive-500/40" : "bg-negative-50 ring-negative-500/30"}`}
      >
        {matched ? <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-positive-500" /> : <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-negative-500" />}
        <div>
          <span className={`font-semibold ${matched ? "text-positive-600" : "text-negative-600"}`}>
            {matched ? "Each account matches its own total." : "An account doesn't match its own total."}
          </span>{" "}
          Verified by currency: {parts.join(" and ")}. The accounts are in different currencies
          {rec.uncomparedHouseholdTotal ? (
            <>
              {" "}and the statement&apos;s household total, <span data-testid="uncompared-household-total">{printedMoney(rec.uncomparedHouseholdTotal)}</span>, can&apos;t be compared
              with them without the statement&apos;s exchange rate
            </>
          ) : (
            <> and the statement gives no total they can be compared with</>
          )}
          , so they aren&apos;t added together here.
        </div>
      </div>
    );
  }
  // The review of 46fa4f4: accounts in one currency and a household total printed in another. Both figures, each in its own
  // currency; the household total isn't used as a check.
  if (rec.uncomparedHouseholdTotal) {
    const matched = rec.status === "matched";
    const cur = rec.currency ?? "USD";
    return (
      <div
        role={matched ? "status" : "alert"}
        data-testid="import-household-uncompared"
        className={`flex items-start gap-2 rounded-md ring-1 ring-inset px-3 py-2 text-[13px] text-ink-800 ${matched ? "bg-positive-50 ring-positive-500/40" : "bg-negative-50 ring-negative-500/30"}`}
      >
        {matched ? <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-positive-500" /> : <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-negative-500" />}
        <div>
          <span className={`font-semibold ${matched ? "text-positive-600" : "text-negative-600"}`}>
            {matched ? "Each account matches its own total." : "An account doesn't match its own total."}
          </span>{" "}
          {matched ? (
            <>Verified account total: {codeMoney(rec.netWorthExtracted, cur)} ({lines} rows).</>
          ) : (
            <>
              The rows add up to {codeMoney(rec.netWorthExtracted, cur)}; the account totals add up to{" "}
              {rec.netWorthStated === undefined ? "n/a" : codeMoney(rec.netWorthStated, cur)}.
            </>
          )}{" "}
          The statement&apos;s household total, <span data-testid="uncompared-household-total">{printedMoney(rec.uncomparedHouseholdTotal)}</span>, is in{" "}
          {rec.uncomparedHouseholdTotal.currency ? "another currency" : "a currency it doesn't state"}: the two can&apos;t be compared without the
          statement&apos;s exchange rate, so the household total isn&apos;t used as a check.
        </div>
      </div>
    );
  }
  // #140: "Matches the statement's total" only for an exact match. Accepted by the reader's tolerance but not exact (a
  // missing cash sweep can hide there), the badge is neutral and says what was observed: the currency and the amount
  // short or over. #141 review: no cause is attributed (an account total's tolerance is relative, not per-row rounding).
  if (rec.status === "matched" && statement && rec.netWorthStated !== undefined && Math.round((rec.netWorthStated - rec.netWorthExtracted) * 100) !== 0) {
    return (
      <div role="status" className="flex items-start gap-2 rounded-md bg-slatey-50 ring-1 ring-inset ring-ink-200 px-3 py-2 text-[13px] text-ink-800" data-testid="import-total-not-exact">
        <Info className="h-4 w-4 mt-0.5 shrink-0 text-ink-400" />
        <div>
          <span className="font-semibold text-ink-900">Not an exact match.</span> {lines} row{lines === 1 ? "" : "s"}{" "}
          {rowsAgainstTotal(rec.netWorthStated, rec.netWorthExtracted, rec.currency ?? "USD")}.
        </div>
      </div>
    );
  }
  if (rec.status === "matched") {
    return (
      <div role="status" className="flex items-start gap-2 rounded-md bg-positive-50 ring-1 ring-inset ring-positive-500/40 px-3 py-2 text-[13px] text-ink-800">
        <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-positive-500" />
        {statement ? (
          <div>
            <span className="font-semibold text-positive-600">Matches the statement&apos;s total.</span> {lines} rows add up to {fmt(rec.netWorthExtracted)}
            {rec.netWorthStated === undefined ? "." : ", the total the statement states."}
          </div>
        ) : (
          <div>
            <span className="font-semibold text-positive-600">Matches the document&apos;s totals.</span> {lines} lines · assets{" "}
            {fmt(rec.assetsExtracted)} · liabilities {fmt(rec.liabilitiesExtracted)} · net worth {fmt(rec.netWorthExtracted)}
          </div>
        )}
      </div>
    );
  }
  return (
    <div role="alert" className="flex items-start gap-2 rounded-md bg-negative-50 ring-1 ring-inset ring-negative-500/30 px-3 py-2 text-[13px] text-ink-800">
      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-negative-500" />
      {statement ? (
        <div>
          <span className="font-semibold text-negative-600">Doesn&apos;t match the statement&apos;s total.</span> The imported rows add up
          to {fmt(rec.netWorthExtracted)}; the statement says {fmt(rec.netWorthStated)}. Some rows may be missing or misread. You can
          still load it, but each value must be checked against the statement before it can be confirmed, and the import stays marked
          incomplete (blocking the final PDF) even after every value is confirmed.
        </div>
      ) : (
        <div>
          <span className="font-semibold text-negative-600">Doesn&apos;t match the document&apos;s totals.</span> Extracted assets{" "}
          {fmt(rec.assetsExtracted)} vs stated {fmt(rec.assetsStated)}; liabilities {fmt(rec.liabilitiesExtracted)} vs{" "}
          {fmt(rec.liabilitiesStated)}. Some lines may be missing. You can still load it, then add the missing items by hand.
        </div>
      )}
    </div>
  );
}

/**
 * Fix round 1: where the Import Center lands after a load, with what the import-review confirmation recorded (read by
 * Accounts & Assets' notice; nothing is persisted).
 */
function accountsAfterLoad(c: { confirmed: number; notConfirmed: number; asOf: string | null } | null): string {
  const q = new URLSearchParams({ review: "1" });
  if (c) {
    q.set("confirmed", String(c.confirmed));
    if (c.notConfirmed > 0) q.set("unconfirmed", String(c.notConfirmed));
    if (c.asOf) q.set("asOf", c.asOf);
  }
  return `/engagement/portfolio/accounts?${q.toString()}`;
}
