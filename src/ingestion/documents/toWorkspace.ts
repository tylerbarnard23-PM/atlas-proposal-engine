import type { Account, AssetClass, CurrencyCode, DataQualityIssue, ExtractedAccount, ExtractedHolding, ExtractionResult, Holding, ImportCompleteness, SourceDocument, SourceType } from "@/domain/types";
import { safeId, todayIso } from "@/utils/formatting";
import { accountCompleteness, accountView, completenessOf, enteredValue, leftOut, reviewedReconciliation, uncomparedEntries, type ImportReview } from "@/engines/importCompleteness";
import { validCostBasis } from "@/engines/taxFacts";
import { formatCurrencyCode } from "@/utils/formatting";
import { quantityPriceBasis } from "@/engines/quantityPrice";
import { detectIdentifierType } from "../normalizers/detectIdentifier";

export interface ImportedWorkspace {
  clientName?: string;
  accounts: Account[];
  holdings: Holding[];
  sourceDocument: SourceDocument;
  /**
   * The review of 95a80e2: whether each new account (by id) was read completely, with the advisor's import review. An
   * existing account's holdings are replaced only by a complete account (src/engines/importOverlap.ts).
   */
  accountCompleteness?: Record<string, ImportCompleteness | undefined>;
}

// Converts an extraction into workspace records: one Account per extracted
// account, its holdings, and a SourceDocument for the audit trail. Every
// holding arrives unconfirmed: the advisor confirms each value before it can
// go into a final proposal.
export function extractionToWorkspace(
  result: ExtractionResult,
  opts: {
    fileName: string;
    sizeBytes?: number;
    reportingCurrency: string;
    country?: string;
    sourceType?: SourceType;
    /** Put every holding in this existing account instead of creating accounts. */
    targetAccountId?: string;
    /** The advisor's import review: entered values, rows left out, missing cost basis (see importCompleteness). */
    review?: ImportReview;
  }
): ImportedWorkspace {
  const now = todayIso();
  const at = new Date().toISOString();
  const review = opts.review;
  // With the advisor's entries the rows may now account for the stated total; the per-row mismatch flag then no
  // longer applies. The observed extraction is stored unchanged either way.
  // An entry the total can't include (another currency) leaves the total unverified, so the flag stays.
  // The review of 95a80e2: a consolidated statement's account by its own total.
  const reconciledFor = (ea: ExtractedAccount) => {
    const view = accountView(result, ea);
    return reviewedReconciliation(view, review)?.status === "matched" && uncomparedEntries(view, review).length === 0;
  };
  const sourceDocument: SourceDocument = {
    id: safeId("sd"),
    fileName: opts.fileName,
    sourceType: opts.sourceType ?? "pdf_text",
    sizeBytes: opts.sizeBytes,
    uploadedAt: now,
    statementDate: result.asOfDate,
    extractionStatus: "extracted",
    extractionMethod: result.extractionMethod,
    extractionConfidence: result.reconciliation?.status === "matched" ? "high" : "medium",
    pageCount: result.pageCount,
    extraction: { ...result, rawText: undefined },
  };
  sourceDocument.importCompleteness = completenessOf(sourceDocument, review);
  const summary = reviewSummary(result, review, opts.fileName, at, opts.reportingCurrency);
  if (summary) sourceDocument.notes = summary;

  const accounts: Account[] = [];
  const holdings: Holding[] = [];
  const completeness: Record<string, ImportCompleteness | undefined> = {};
  for (const ea of result.accounts) {
    const reconciled = reconciledFor(ea);
    const isLiabilityAccount = ea.holdings.every((h) => h.isLiability);
    const account: Account = {
      id: safeId("acc"),
      name: ea.accountName ?? "Imported account",
      // A positions export with no recognizable account type is almost always
      // a brokerage account; a plan's balance-sheet line could be anything.
      type: ea.accountType ?? (opts.sourceType === "csv" || opts.sourceType === "excel" ? "brokerage" : "custom"),
      institution: result.detectedInstitution,
      accountNumberMasked: ea.accountNumberMasked,
      baseCurrency: ea.currency ?? opts.reportingCurrency,
      country: opts.country,
      asOf: ea.statementDate ?? result.asOfDate,
      isLiabilityAccount,
      notes: result.documentKind === "financial_plan_lifeview" ? "Imported from a financial plan's Balance Sheet." : undefined,
      createdAt: now,
      updatedAt: now,
    };
    if (!opts.targetAccountId) accounts.push(account);
    completeness[account.id] = accountCompleteness(result, ea, review);
    const accountId = opts.targetAccountId ?? account.id;
    for (const eh of ea.holdings) {
      if (eh.status === "excluded") continue;
      // A row whose value couldn't be read is left for the advisor to add by
      // hand, never loaded as a zero or a guessed value.
      // Import review: unless the advisor entered its value from the statement ("not a holding" is left out too).
      const entered = enteredValue(eh, review);
      if (eh.status === "needs_review" && eh.marketValue == null && entered === undefined) continue;
      // #104: unknown stays unknown; the import time is recorded separately (createdAt, uploadedAt).
      const asOf = importedValuationDate(result, ea, eh);
      const value = entered ?? eh.marketValue ?? (eh.quantity ?? 0) * (eh.price ?? 0);
      const assetClass = importedAssetClass(eh);
      const issues = [
        ...(entered !== undefined ? [enteredIssue(eh, opts.fileName)] : warnings(eh, opts.reportingCurrency).filter((w) => !(reconciled && w.code === "DOCUMENT_TOTAL_MISMATCH"))),
        ...(asOf ? [] : [UNDATED]),
        ...(isUnclassifiedPosition(eh) ? [UNCLASSIFIED] : []),
      ];
      holdings.push({
        id: safeId("h"),
        accountId,
        assetName: eh.assetName ?? eh.symbol ?? "Unnamed asset",
        identifier: eh.identifier,
        assetType: eh.assetType,
        assetClass,
        subAssetClass: eh.subAssetClass,
        currency: eh.currency ?? opts.reportingCurrency,
        // Plans and statements rarely state a country per line; default to the
        // client's reporting country so exposure reports aren't all "Unknown".
        country: opts.country,
        quantity: eh.quantity,
        price: eh.price,
        nativeMarketValue: eh.isLiability ? -Math.abs(value) : value,
        // The statement's cost basis as read; when it gives none, the advisor's entry from the review (an amount or
        // their explicit Unknown). Nothing is filled in otherwise.
        ...costBasisOf(eh, review, at),
        liquidity: eh.liquidity,
        valuationDate: asOf,
        valuationSource:
          entered !== undefined
            ? { kind: "advisor_entered", asOf, confidence: "high", note: `Entered by you from ${where(eh, opts.fileName)} during import review: the statement's row couldn't be read.` }
            : { kind: "statement", asOf, confidence: eh.confidence, note: eh.notes ?? `From ${opts.fileName}` },
        quoteType: entered !== undefined ? "advisor_entered" : "manual",
        priceFreshness: "manual",
        isLiability: eh.isLiability,
        advisorNotes: issues.map((w) => w.message).join(" ") || undefined,
        dataQuality: issues,
        advisorVerification: "unverified",
        sourceTrace: { ...eh.sourceTrace, sourceDocumentId: sourceDocument.id },
        createdAt: now,
        updatedAt: now,
      });
    }
  }
  return { clientName: result.clientNameDetected, accounts, holdings, sourceDocument, accountCompleteness: completeness };
}

/**
 * The date an imported value is as of: the row's own date, else its
 * account's statement date, else the document's. Never the import day (#104):
 * with none stated it's undefined, and the holding is flagged for review.
 * The import preview shows the same date.
 */
export function importedValuationDate(result: Pick<ExtractionResult, "asOfDate">, ea: Pick<ExtractedAccount, "statementDate">, eh: Pick<ExtractedHolding, "valuationDate">): string | undefined {
  return eh.valuationDate ?? ea.statementDate ?? result.asOfDate;
}

/** The asset class an imported row is saved with; the import preview shows the same one (#105). */
export function importedAssetClass(eh: ExtractedHolding): AssetClass {
  return eh.assetClass ?? fallbackAssetClass(eh);
}

// A row with a ticker and a share count is almost always a listed share.
// Nothing else is assumed (#105): a CUSIP, ISIN or SEDOL identifies bonds and
// shares alike, and a price per 100 of face value is a bond's, not a share's,
// so without a word that says what the row is it stays unclassified. A bare
// balance (a plan's "Brokerage account") stays unclassified too, until the
// advisor says what's in it.
function fallbackAssetClass(eh: ExtractedHolding): AssetClass {
  const ticker = !!eh.symbol && detectIdentifierType(eh.symbol) === "ticker";
  return ticker && eh.quantity != null && !pricedPer100(eh) ? "equity" : "custom";
}

// Quantity × price matches the value only after dividing by 100 (face value
// priced per 100, as bonds are).
function pricedPer100(eh: ExtractedHolding): boolean {
  return quantityPriceBasis(eh.quantity, eh.price, eh.marketValue, 0.02) === "per_100";
}

/** A security position (identifier or units) whose class the document doesn't state, as opposed to a single balance. */
export function isUnclassifiedPosition(eh: ExtractedHolding): boolean {
  return !eh.assetClass && importedAssetClass(eh) === "custom" && (!!eh.symbol || !!eh.identifier || eh.quantity != null);
}

const where = (eh: ExtractedHolding, fileName: string) => (eh.sourceTrace.page ? `page ${eh.sourceTrace.page} of ${fileName}` : fileName);

function enteredIssue(eh: ExtractedHolding, fileName: string): DataQualityIssue {
  const raw = eh.sourceTrace.rawText?.trim();
  return {
    code: "CUSTOM_REQUIRES_REVIEW",
    severity: "info",
    message: `Value entered by you from ${where(eh, fileName)}: the statement's row${raw ? ` ("${raw}")` : ""} couldn't be read. Check it against the statement before confirming.`,
  };
}

function costBasisOf(eh: ExtractedHolding, review: ImportReview | undefined, at: string): Pick<Holding, "costBasis" | "costBasisUnknown"> {
  if (eh.costBasis != null) return { costBasis: eh.costBasis };
  const answer = review?.costBasis?.[eh.id];
  if (answer === "unknown") return { costBasisUnknown: { recordedAt: at } };
  if (validCostBasis(answer)) return { costBasis: answer };
  return { costBasis: eh.costBasis };
}

/** The review's decisions, kept with the source document as its notes: the audit of what the advisor did. */
function reviewSummary(result: ExtractionResult, review: ImportReview | undefined, fileName: string, at: string, reportingCurrency: CurrencyCode): string | undefined {
  if (!review) return undefined;
  const rows = result.accounts.flatMap((a) => a.holdings);
  const name = (eh: ExtractedHolding) => eh.assetName ?? eh.symbol ?? "Unnamed row";
  const parts: string[] = [];
  for (const eh of rows) {
    const v = enteredValue(eh, review);
    // The currency the holding is recorded in (the same fallback as the holding itself), with its code: a symbol alone
    // can't tell CAD from USD (PDF_WORDING_AND_IMPORT_NOTE.md).
    if (v !== undefined) parts.push(`entered ${formatCurrencyCode(v, eh.currency ?? reportingCurrency)} for "${name(eh)}" (${where(eh, fileName)})`);
    else if (leftOut(eh, review)) parts.push(`left out "${name(eh)}" (${where(eh, fileName)}) as not a holding`);
  }
  const basis = rows.filter((eh) => eh.costBasis == null && eh.status !== "excluded" && (enteredValue(eh, review) !== undefined || eh.marketValue != null));
  const amounts = basis.filter((eh) => validCostBasis(review.costBasis?.[eh.id])).length;
  const unknown = basis.filter((eh) => review.costBasis?.[eh.id] === "unknown").length;
  if (amounts) parts.push(`recorded a cost basis for ${amounts} position${amounts === 1 ? "" : "s"}`);
  if (unknown) parts.push(`recorded the cost basis as unknown for ${unknown} position${unknown === 1 ? "" : "s"}`);
  return parts.length ? `Import review by the advisor (${at.slice(0, 10)}): ${parts.join("; ")}.` : undefined;
}

const UNDATED: DataQualityIssue = {
  code: "MISSING_VALUATION_DATE",
  severity: "warning",
  message: "The document gives no date for this value, so it has none: check its date against the document.",
};

const UNCLASSIFIED: DataQualityIssue = {
  code: "MISSING_ASSET_CLASS",
  severity: "warning",
  message:
    "The document doesn't say what kind of investment this is (an identifier such as a CUSIP, or a price per 100 of face value, fits a bond or a share), so it's left unclassified rather than guessed. Check it against the document.",
};

// The currency falls back to the reporting currency, so say that rather than
// "not detected".
function warnings(eh: ExtractedHolding, reportingCurrency: string) {
  if (eh.currency) return eh.warnings;
  return eh.warnings.map((w) =>
    w.code === "MISSING_CURRENCY"
      ? { ...w, severity: "info" as const, message: `Currency not in the file; assumed ${reportingCurrency}.` }
      : w
  );
}
