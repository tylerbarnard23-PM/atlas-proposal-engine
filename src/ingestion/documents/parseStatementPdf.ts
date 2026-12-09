import type { CurrencyCode, CurrencySubtotal, DataQualityIssue, DocumentKind, ExtractedAccount, ExtractionResult, Reconciliation } from "@/domain/types";
import type { PdfText } from "../pdf/layoutLines";
import { moneyAmounts, parsePastedText } from "../parsers/parsePastedText";
import { detectCurrency } from "../normalizers/detectCurrency";
import { isFinancialPlan, parseFinancialPlan, planToAccounts, reconcile } from "./financialPlan";
import { extractHoldingsTable, type HoldingsTable } from "./holdingsTable";
import { statementDateOf } from "./statementDate";
import { accountSections, statementHeaderOf, type AccountSection } from "./statementHeader";
import { ASSET_CLASS_LABELS } from "@/domain/assetTaxonomy";
import { safeId } from "@/utils/formatting";

// Requires an explicit currency marker next to a number, so profile fields
// ("Retirement Age: 67") and prose don't become holdings.
const CURRENCY_AMOUNT = /(?:[$€£¥]\s?\(?-?\d|\b(?:USD|EUR|GBP|CHF|CAD|JPY|AUD|SGD|HKD)\s*-?\d|\d\s?(?:USD|EUR|GBP|CHF|CAD|JPY|AUD|SGD|HKD)\b)/;
// Any total line: never a holding.
const TOTAL_ROW = /^\s*(?:(?:sub|grand|account|portfolio)[\s-]*)?total\b/i;
// The statement's own account total, e.g. "Total Account Value  USD 8,300,000.00"
// or "Grand Total". The whole label must say so: "Total Equities" and
// "Subtotal Equities" are section sums, not the account total.
const ACCOUNT_TOTAL = /^(?:total(?:\s+(?:account|portfolio|market|holdings|assets))?(?:\s+value)?|grand\s+total|(?:account|portfolio)\s+total(?:\s+value)?)$/i;
// A consolidated statement's total across its accounts, e.g. "Total Household Value  USD 4,019,135.00".
const HOUSEHOLD_TOTAL = /^(?:total\s+(?:household|combined|consolidated)(?:\s+value)?|(?:household|combined|consolidated)\s+total(?:\s+value)?)$/i;

// Turns the text of a PDF into an extraction result: a recognized document
// type gets its dedicated reader, anything else the generic table reader.
export function parseStatementPdf(pdf: PdfText, fileName?: string): ExtractionResult {
  const start = Date.now();
  if (pdf.pages.every((p) => p.join("").trim().length < 20)) {
    return empty(pdf, start, "This PDF has no selectable text, so it's probably a scan. Use the Screenshot / Image tab to read it with OCR.");
  }

  if (isGeneratedProposal(pdf)) {
    return empty(
      pdf,
      start,
      "This is a wealth proposal produced by this app, not a statement, so it has no holdings to import. " +
        "To load a client, import their original statement or financial plan (for example the LifeView plan PDF).",
      "generated_proposal"
    );
  }

  if (isFinancialPlan(pdf)) {
    const plan = parseFinancialPlan(pdf);
    const reconciliation: Reconciliation = { ...reconcile(plan.lines, plan.stated), currency: "USD" };
    const accounts = planToAccounts(plan, reconciliation);
    const warnings: DataQualityIssue[] = [
      {
        code: "CUSTOM_REQUIRES_REVIEW",
        severity: "info",
        message: "This is a financial plan, not an account statement: values are as of the dates shown and some are estimates. Confirm each value before using it in a proposal.",
      },
    ];
    if (reconciliation.status === "mismatch") {
      warnings.push({ code: "CUSTOM_REQUIRES_REVIEW", severity: "critical", message: "The extracted lines don't add up to the totals stated in the plan. Some lines may be missing or misread." });
    }
    return {
      ok: accounts.length > 0,
      accounts,
      warnings,
      extractionMethod: "financial-plan-balance-sheet",
      extractionMs: Date.now() - start,
      documentKind: "financial_plan_lifeview",
      documentTitle: plan.title,
      clientNameDetected: plan.clientName,
      asOfDate: plan.asOfDate,
      pageCount: pdf.pageCount,
      reconciliation,
    };
  }

  // A holdings report laid out as a positioned table (right-aligned columns
  // under stacked headers): read by column geometry, not spacing.
  const table = extractHoldingsTable(pdf);
  if (table) return holdingsReport(pdf, table, start, fileName);

  // Generic: the document's lines, each with its page.
  const all: PdfLine[] = pdf.pages.flatMap((lines, page) => lines.map((text) => ({ text, page })));
  // The review of 95a80e2: a consolidated statement (several accounts, each under its own header and total) becomes
  // separate accounts only when every row can be attributed; otherwise it's read as before, as one account, and marked
  // so the guided flow stops and asks for one account statement at a time.
  const { preambleEnd, sections } = accountSections(all.map((l) => l.text));
  let unattributed: string | undefined;
  if (sections.length > 1) {
    const c = consolidated(pdf, all, preambleEnd, sections, start, fileName);
    if (c.ok) return c.result;
    unattributed = c.problem;
  } else {
    const names = sections.length === 0 ? "no account" : "only one account";
    const stated = statedTotals(all.map((l) => l.text));
    // Several different account totals under at most one account header: more accounts than the document names.
    const totals = new Set(stated.map((t) => t.amount.toFixed(2)));
    // The review of bad7482: a document that says it holds more accounts than it names, or whose several totals (equal
    // or not) each close a different group of rows (the rows add up to their sum, not to any one of them).
    const declared = declaredAccounts(all.map((l) => l.text));
    const rowsCents = Math.round(readRows(all, fileName).holdings.reduce((sum, h) => sum + (h.marketValue ?? 0), 0) * 100);
    const sumCents = Math.round(stated.reduce((sum, t) => sum + t.amount, 0) * 100);
    const eachClosesRows = stated.length > 1 && rowsCents === sumCents && !stated.some((t) => Math.round(t.amount * 100) === rowsCents);
    if (declared && declared > Math.max(1, sections.length)) unattributed = `it says it holds ${declared} accounts but names ${names}`;
    else if (totals.size > 1) unattributed = `it states ${totals.size} different account totals but names ${names}`;
    else if (eachClosesRows) unattributed = `it states ${stated.length} account totals, each closing a different group of rows, but names ${names}`;
  }

  // Keep only rows with a currency amount.
  const account = readRows(all, fileName);
  if (account.holdings.length === 0) {
    return empty(pdf, start, `Read ${pdf.pageCount} page(s) but found no holdings table with currency amounts. If this is a statement in a layout Stratovell doesn't know yet, try pasting the holdings table into the Paste tab.`);
  }

  const warnings: DataQualityIssue[] = [];

  // #104: the values are as of the statement's own labelled date. Without
  // one clear date they stay undated for the advisor to record.
  const asOf = statementDateOf(pdf.pages.flat());
  account.statementDate = asOf.date;
  // Statement-first onboarding: the account and client the statement's own labelled header lines name (else the file
  // name, as before). The account number is kept masked.
  const header = statementHeaderOf(pdf.pages.flat());
  if (header.accountName) {
    account.accountName = header.accountName;
    account.accountType = header.accountType;
  }
  account.accountNumberMasked = header.accountNumberMasked;
  if (unattributed) {
    warnings.push({
      code: "CUSTOM_REQUIRES_REVIEW",
      severity: "critical",
      message: `This document appears to hold more than one account, but its rows can't be attributed to them reliably: ${unattributed}. Supply one account statement at a time.`,
    });
  }
  if (!asOf.date) {
    warnings.push({
      code: "MISSING_VALUATION_DATE",
      severity: "warning",
      message: `${
        asOf.problem ?? 'The statement states no date for its values (no "Statement Date" or "As of" line was found).'
      } The values are imported without a date: record each value's date from the statement before it's used.`,
    });
  }
  unreadableWarning(account, warnings);

  // Reconcile with the statement's own total, in the same currency.
  const reconciliation = reconcileRows(account, statedTotals(all.map((l) => l.text)), warnings);

  return {
    ok: true,
    accounts: [account],
    ...(unattributed ? { accountAttribution: { status: "unreliable" as const, accounts: Math.max(2, sections.length), problem: unattributed } } : {}),
    warnings,
    extractionMethod: "pdf-layout-table",
    extractionMs: Date.now() - start,
    documentKind: "statement_table",
    clientNameDetected: header.clientName,
    asOfDate: asOf.date,
    pageCount: pdf.pageCount,
    reconciliation,
  };
}

// A holdings report read as a positioned table. Its stated portfolio total is
// checked with a tolerance of half a cent per row: each row is rounded to the
// cent on its own while the total is rounded once, so n rows can honestly
// differ from the total by up to n × $0.005. A larger gap is a mismatch;
// nothing is added to force a match.
function holdingsReport(pdf: PdfText, table: HoldingsTable, start: number, fileName?: string): ExtractionResult {
  const currency = table.currency ?? "USD";
  const holdings = table.holdings;
  const valued = holdings.filter((h) => h.marketValue != null);
  const netWorthExtracted = round2(valued.reduce((s, h) => s + h.marketValue!, 0));
  const assetsExtracted = round2(valued.reduce((s, h) => s + Math.max(0, h.marketValue!), 0));
  const tolerance = valued.length * 0.005;
  const portfolio = table.totals.filter((t) => t.kind === "portfolio");
  const account: ExtractedAccount = {
    id: safeId("ea"),
    // The report doesn't say which account holds each position; none is invented.
    accountName: fileName ? `${fileName} (consolidated)` : "Consolidated holdings report",
    currency,
    statementDate: table.asOfDate,
    holdings,
    fields: {},
    warnings: [],
    confidence: "medium",
  };
  const warnings: DataQualityIssue[] = [
    {
      code: "CUSTOM_REQUIRES_REVIEW",
      severity: "info",
      message:
        "This report consolidates holdings without saying which account holds each position, so they're imported into one account. Balanced funds appear as their unbundled asset-class slices, as the report shows them.",
    },
  ];
  const review = holdings.filter((h) => h.status === "needs_review");
  if (review.length > 0) {
    warnings.push({
      code: "CUSTOM_REQUIRES_REVIEW",
      severity: "warning",
      message: `${review.length} value row${review.length === 1 ? " has" : "s have"} no readable security name; check ${review.length === 1 ? "it" : "them"} against the report.`,
    });
  }

  let reconciliation: Reconciliation;
  const base = { assetsExtracted, liabilitiesExtracted: 0, netWorthExtracted, tolerance, currency };
  if (portfolio.length === 0) {
    reconciliation = { status: "unavailable", ...base };
    warnings.push({ code: "CUSTOM_REQUIRES_REVIEW", severity: "warning", message: "The report states no portfolio total, so the import can't be checked for missing rows." });
  } else {
    const stated = portfolio[portfolio.length - 1].amount;
    const conflict = conflicting(portfolio);
    // Compared in cents, so floating-point noise can't tip a boundary case.
    const matched = !conflict && Math.round(Math.abs(stated - netWorthExtracted) * 100) <= Math.round(tolerance * 100);
    reconciliation = { status: matched ? "matched" : "mismatch", assetsStated: stated, netWorthStated: stated, ...base };
    if (conflict) warnings.push(conflictWarning(portfolio.map((t) => t.amount), currency));
    else if (!matched) warnings.push(mismatchWarning(netWorthExtracted, stated, currency));
    if (!matched) markMismatch(account);
  }

  return {
    ok: true,
    accounts: [account],
    warnings,
    extractionMethod: "pdf-positioned-table",
    extractionMs: Date.now() - start,
    documentKind: "holdings_report",
    asOfDate: table.asOfDate,
    pageCount: pdf.pageCount,
    reconciliation,
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const amount2 = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// The statement's account totals, in order: lines whose label is an account
// or portfolio total, with a money amount; a line's last amount is its total.
function statedTotals(lines: string[], label: RegExp = ACCOUNT_TOTAL): { amount: number; currency?: string; cents: boolean }[] {
  const found: { amount: number; currency?: string; cents: boolean }[] = [];
  for (const line of lines) {
    const cells = line.split(/ {2,}/).map((c) => c.trim()).filter(Boolean);
    if (cells.length < 2 || !label.test(cells[0])) continue;
    const withAmounts = cells.slice(1).filter((c) => (moneyAmounts(c) ?? []).length > 0);
    const amounts = withAmounts.flatMap((c) => moneyAmounts(c) ?? []);
    // Whether the total is printed to the cent (the review of bad7482), read from the number itself (the review of
    // 46fa4f4): "USD 3,454,137.00" and "3,454,137.00 USD" both are; "USD 3,454,137" isn't.
    if (amounts.length > 0) found.push({ amount: amounts[amounts.length - 1], currency: detectCurrency(line), cents: printedInCents(withAmounts[withAmounts.length - 1]) });
    // The review of c692215: an account total printed without a currency ("3,454,137.00") is still a total, with its
    // printed precision; its currency is established later from the account's other totals and holdings. Only an
    // amount with a thousands separator or two decimals counts, so a count isn't mistaken for a total. Household
    // totals keep their existing path.
    else if (label === ACCOUNT_TOTAL) {
      const bare = cells.slice(1).filter((c) => BARE_AMOUNT.test(c));
      if (bare.length > 0) {
        const cell = bare[bare.length - 1];
        found.push({ amount: (cell.startsWith("(") || cell.startsWith("-") ? -1 : 1) * Number(cell.replace(/[(),-]/g, "")), currency: detectCurrency(line), cents: printedInCents(cell) });
      }
    }
  }
  return found;
}
const BARE_AMOUNT = /^(?:\(\d{1,3}(?:,\d{3})+(?:\.\d{2})?\)|\(\d+\.\d{2}\)|-?\d{1,3}(?:,\d{3})+(?:\.\d{2})?|-?\d+\.\d{2})$/;

/** Whether an amount cell's printed number has two decimal digits, whatever currency code or symbol surrounds it. */
function printedInCents(cell: string): boolean {
  const numbers = cell.match(/\d(?:[\d.,']*\d)?/g);
  return !!numbers && /[.,]\d{2}$/.test(numbers[numbers.length - 1]);
}

// The number of accounts a document says it holds (the review of bad7482), from an explicit statement-level declaration
// on a line of its own (the review of 46fa4f4): "Consolidated statement: 2 accounts", "This statement covers two
// accounts", "Number of accounts: 2". A phrase inside a sentence ("our guide to consolidating two accounts") isn't one.
const NUMBER_WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const N = "(\\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)";
const DECLARATIONS = [
  new RegExp(`^(?:consolidated\\s+)?statement(?:\\s+of\\s+accounts)?\\s*[:\\-–—]\\s*${N}\\s+accounts\\.?$`, "i"),
  new RegExp(`^this\\s+(?:consolidated\\s+)?statement\\s+(?:covers|includes|holds|contains)\\s+${N}\\s+accounts\\.?$`, "i"),
  new RegExp(`^(?:number\\s+of\\s+accounts|accounts\\s+in\\s+this\\s+statement)\\s*:\\s*${N}\\.?$`, "i"),
];
function declaredAccounts(lines: string[]): number | undefined {
  let most: number | undefined;
  for (const line of lines) {
    const text = line.replace(/\s+/g, " ").trim();
    for (const re of DECLARATIONS) {
      const m = re.exec(text);
      if (!m) continue;
      const n = NUMBER_WORDS[m[1].toLowerCase()] ?? Number(m[1]);
      if (n >= 2) most = Math.max(most ?? 0, n);
    }
  }
  return most;
}

/** Stated and extracted totals per currency, for reconciliations in different currencies (never one sum). */
function currencySubtotals(recs: Reconciliation[]): CurrencySubtotal[] {
  const by = new Map<CurrencyCode, CurrencySubtotal>();
  for (const r of recs) {
    if (!r.currency) continue;
    const t = by.get(r.currency) ?? { currency: r.currency, stated: 0, extracted: 0 };
    const stated = r.netWorthStated ?? r.assetsStated;
    t.stated = stated === undefined || t.stated === undefined ? undefined : round2(t.stated + stated);
    t.extracted = round2(t.extracted + r.netWorthExtracted);
    by.set(r.currency, t);
  }
  return [...by.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

// A document that states its total more than once must state the same total.
const conflicting = (totals: { amount: number }[]) => new Set(totals.map((t) => t.amount.toFixed(2))).size > 1;

const fmt = (n: number, currency?: string) =>
  `${currency ? `${currency} ` : ""}${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function conflictWarning(amounts: number[], currency?: string): DataQualityIssue {
  const distinct = [...new Set(amounts.map((a) => a.toFixed(2)))].map(Number);
  return {
    code: "CUSTOM_REQUIRES_REVIEW",
    severity: "critical",
    message: `The document states conflicting totals (${distinct.map((a) => fmt(a, currency)).join(" and ")}), so the import can't be checked against it. Review every value against the document.`,
  };
}

function mismatchWarning(extracted: number, stated: number, currency?: string): DataQualityIssue {
  return {
    code: "CUSTOM_REQUIRES_REVIEW",
    severity: "critical",
    message: `The imported rows add up to ${fmt(extracted, currency)} but the document's total is ${fmt(stated, currency)}. Some rows may be missing or misread: check every value against the document before it's used.`,
  };
}

// Each imported value carries the mismatch, so it can't be confirmed in bulk.
function markMismatch(account: ExtractedAccount) {
  for (const h of account.holdings) {
    h.warnings = [
      ...h.warnings,
      { code: "DOCUMENT_TOTAL_MISMATCH", severity: "warning", message: "The document's total doesn't match the imported rows; check this value against the document." },
    ];
  }
}

type PdfLine = { text: string; page: number };

// The table rows in these lines with a currency amount, each traced to its page.
function readRows(lines: PdfLine[], fileName?: string): ExtractedAccount {
  const account = parsePastedText(lines.map((l) => l.text).join("\n"), fileName);
  account.holdings = account.holdings.filter((h) => {
    const raw = h.fields._line?.raw ?? "";
    // A row whose value couldn't be determined is kept for review, never
    // valued at a guess; other rows need a non-zero value.
    const reviewable = h.status === "needs_review" && h.marketValue == null;
    return CURRENCY_AMOUNT.test(raw) && !TOTAL_ROW.test(raw) && (reviewable || (h.marketValue ?? 0) !== 0) && !isAllocationLabel(h.assetName);
  });
  for (const h of account.holdings) {
    const raw = h.fields._line?.raw ?? "";
    const line = lines.find((l) => l.text.trim() === raw);
    h.sourceTrace = { ...h.sourceTrace, sourceType: "pdf_text", extractionMethod: "pdf-layout-table", page: line ? line.page + 1 : undefined };
  }
  return account;
}

function unreadableWarning(account: ExtractedAccount, warnings: DataQualityIssue[], where = "") {
  const review = account.holdings.filter((h) => h.status === "needs_review");
  if (review.length === 0) return;
  warnings.push({
    code: "CUSTOM_REQUIRES_REVIEW",
    severity: "warning",
    message: `${where}${review.length} row${review.length === 1 ? "" : "s"} couldn't be read reliably and won't be imported: ${review.map((h) => h.assetName ?? h.symbol).join(", ")}. Check ${review.length === 1 ? "it" : "them"} against the statement and add by hand.`,
  });
}

// An account's rows reconciled with its statement's own total, in the same currency.
function reconcileRows(account: ExtractedAccount, totals: { amount: number; currency?: string; cents?: boolean }[], warnings: DataQualityIssue[]): Reconciliation {
  const valued = account.holdings.filter((h) => h.marketValue != null);
  const assetsExtracted = valued.reduce((s, h) => s + Math.max(0, h.marketValue!), 0);
  const netWorthExtracted = valued.reduce((s, h) => s + h.marketValue!, 0);
  const stated = totals[totals.length - 1];
  // The review of c692215: one decision whatever the page order. The currencies the totals name, and the holdings'.
  const named = [...new Set(totals.map((t) => t.currency).filter((c): c is string => !!c))].sort() as CurrencyCode[];
  const held = [...new Set(valued.map((h) => h.currency).filter((c): c is CurrencyCode => !!c))].sort();
  const tolerance = Math.max(1, Math.abs(stated?.amount ?? 0) * 1e-6);
  const currency = named.length === 1 ? named[0] : held.length === 1 ? held[0] : undefined;
  const base = { assetsExtracted, liabilitiesExtracted: 0, netWorthExtracted, tolerance, currency };
  if (!stated) return { status: "unavailable", ...base };
  if (conflicting(totals)) {
    warnings.push(conflictWarning(totals.map((t) => t.amount), currency));
    markMismatch(account);
    return { status: "mismatch", assetsStated: stated.amount, netWorthStated: stated.amount, ...base };
  }
  // Totals that explicitly name different currencies can't be checked, in either page order.
  if (named.length > 1) {
    warnings.push({
      code: "CUSTOM_REQUIRES_REVIEW",
      severity: "warning",
      message: `The statement prints this account's total in different currencies (${named.map((c) => `${c} ${amount2(stated.amount)}`).join(" and ")}), so it can't be checked against the holdings.`,
    });
    return { status: "unavailable", ...base, currencyProblem: { kind: "conflict", currencies: named } };
  }
  // Totals that name no currency take the holdings' one currency; without one, the total can't be checked.
  if (named.length === 0 && held.length !== 1) {
    warnings.push({
      code: "CUSTOM_REQUIRES_REVIEW",
      severity: "warning",
      message: `The statement's account total doesn't state a currency and its holdings ${held.length ? `are in several currencies (${held.join(", ")})` : "don't state one"}, so it can't be checked against the holdings.`,
    });
    return { status: "unavailable", ...base, currencyProblem: { kind: "unknown", holdingCurrencies: held } };
  }
  if (held.length > 1 || (named.length === 1 && held.some((c) => c !== named[0]))) {
    warnings.push({
      code: "CUSTOM_REQUIRES_REVIEW",
      severity: "warning",
      message: `The statement's total (${named[0]} ${stated.amount.toLocaleString("en-US")}) is in a different currency from its holdings, so it couldn't be checked.`,
    });
    return { status: "unavailable", ...base };
  }
  const matched = Math.abs(stated.amount - netWorthExtracted) <= tolerance;
  if (!matched) {
    warnings.push(mismatchWarning(netWorthExtracted, stated.amount, currency));
    markMismatch(account);
  }
  // The review of ed50b74: a total printed more than once counts as printed in cents if any occurrence is, so the
  // decision doesn't depend on which page comes last. Different amounts conflict above; by the review of c692215 every
  // occurrence is now in the one established currency, named or not.
  const inCents = totals.some((t) => t.cents);
  return { status: matched ? "matched" : "mismatch", assetsStated: stated.amount, netWorthStated: stated.amount, ...base, ...(inCents ? { statedInCents: true } : {}) };
}

/**
 * The review of 95a80e2: a consolidated statement read as separate accounts, only when every row can be attributed:
 * each section names its account and masked number (no two alike), no row comes before the first account header, each
 * section states exactly one account total, and a stated household total equals the sum of the section totals. Each
 * account is reconciled with its own total; the document reconciles only when every account does.
 */
function consolidated(
  pdf: PdfText,
  all: PdfLine[],
  preambleEnd: number,
  sections: AccountSection[],
  start: number,
  fileName?: string
): { ok: true; result: ExtractionResult } | { ok: false; problem: string } {
  const problems: string[] = [];
  const named = (s: AccountSection, i: number) => s.header.accountName ?? `account ${i + 1}`;
  if (sections.some((s) => !s.header.accountName || !s.header.accountNumberMasked)) problems.push("an account section has no account name or number");
  const numbers = sections.map((s) => s.header.accountNumberMasked).filter(Boolean);
  if (new Set(numbers).size !== numbers.length) problems.push("two sections show the same account number");
  if (readRows(all.slice(0, preambleEnd), fileName).holdings.length > 0) problems.push("rows appear before the first account header");
  const parts = sections.map((s, i) => {
    const lines = all.slice(s.start, s.end);
    const totals = statedTotals(lines.map((l) => l.text));
    if (totals.length !== 1) problems.push(`${named(s, i)} states ${totals.length === 0 ? "no account total" : `${totals.length} account totals`}`);
    return { s, lines, totals };
  });
  const declared = declaredAccounts(all.map((l) => l.text));
  if (declared && declared > sections.length) problems.push(`it says it holds ${declared} accounts but names ${sections.length}`);
  const household = statedTotals(all.map((l) => l.text), HOUSEHOLD_TOTAL);
  const sectionTotal = round2(parts.reduce((sum, p) => sum + (p.totals[0]?.amount ?? 0), 0));
  const currencies = new Set(parts.map((p) => p.totals[0]?.currency));
  // The review of bad7482: a household total in one currency over accounts in several can't be compared without its
  // exchange rate. It isn't used as a check (each account is still checked against its own total), and doesn't stop.
  const comparable = currencies.size === 1 && (!household[0]?.currency || currencies.has(household[0].currency));
  if (household.length > 0) {
    if (conflicting(household)) problems.push("it states conflicting household totals");
    else if (comparable && Math.round(Math.abs(household[0].amount - sectionTotal) * 100) > 0) problems.push(`its household total (${fmt(household[0].amount, household[0].currency)}) isn't the sum of its account totals (${fmt(sectionTotal, household[0].currency)})`);
  }
  if (problems.length > 0) return { ok: false, problem: problems.join("; ") };

  const warnings: DataQualityIssue[] = [];
  if (household.length > 0 && !comparable) {
    warnings.push({
      code: "CUSTOM_REQUIRES_REVIEW",
      severity: "info",
      message:
        currencies.size === 1 && parts[0].totals[0]?.currency
          ? // The review of 46fa4f4: accounts in one currency, a household total in another: both figures, each in its own currency.
            `The statement's household total (${fmt(household[0].amount, household[0].currency)}) is in ${household[0].currency ?? "an unstated currency"} and its accounts are in ${parts[0].totals[0].currency}, so the two can't be compared without the statement's exchange rate. Each account is checked against its own total; together they come to ${fmt(sectionTotal, parts[0].totals[0].currency)}.`
          : `The statement's household total (${fmt(household[0].amount, household[0].currency)}) covers accounts in ${[...currencies].filter(Boolean).sort().join(" and ")}, so it can't be compared without the statement's exchange rate. Each account is checked against its own total.`,
    });
  }
  const documentDate = statementDateOf(all.slice(0, preambleEnd).map((l) => l.text)).date;
  const accounts = parts.map(({ s, lines, totals }) => {
    const account = readRows(lines, fileName);
    account.accountName = s.header.accountName;
    account.accountType = s.header.accountType;
    account.accountNumberMasked = s.header.accountNumberMasked;
    account.statementDate = statementDateOf(lines.map((l) => l.text)).date ?? documentDate;
    unreadableWarning(account, warnings, `${s.header.accountName}: `);
    const before = warnings.length;
    account.reconciliation = reconcileRows(account, totals, warnings);
    for (const w of warnings.slice(before)) w.message = `${s.header.accountName}: ${w.message}`;
    return account;
  });
  const dates = new Set(accounts.map((a) => a.statementDate));
  if (accounts.some((a) => !a.statementDate)) {
    warnings.push({ code: "MISSING_VALUATION_DATE", severity: "warning", message: "An account in this statement states no date for its values. Its values are imported without a date: record each value's date from the statement before it's used." });
  }
  const recs = accounts.map((a) => a.reconciliation!);
  const currency = recs.every((r) => r.currency === recs[0].currency) ? recs[0].currency : undefined;
  const status = recs.every((r) => r.status === "matched") ? "matched" : recs.some((r) => r.status === "mismatch") ? "mismatch" : "unavailable";
  // The review of 46fa4f4: a household total that can't be compared is never the stated total. The stated total is then
  // the verified sum of the account totals, and the printed household total is kept apart, in its own currency.
  const uncompared = household.length > 0 && !comparable ? { uncomparedHouseholdTotal: { amount: household[0].amount, ...(household[0].currency ? { currency: household[0].currency as CurrencyCode } : {}) } } : {};
  const stated = household.length > 0 && comparable ? household[0].amount : sectionTotal;
  // The review of bad7482: accounts in different currencies have no single total, only subtotals by currency.
  const reconciliation: Reconciliation = currency
    ? {
        status,
        assetsStated: stated,
        netWorthStated: stated,
        assetsExtracted: round2(recs.reduce((sum, r) => sum + r.assetsExtracted, 0)),
        liabilitiesExtracted: 0,
        netWorthExtracted: round2(recs.reduce((sum, r) => sum + r.netWorthExtracted, 0)),
        tolerance: recs.reduce((sum, r) => sum + r.tolerance, 0),
        currency,
        ...(recs.every((r) => r.statedInCents) ? { statedInCents: true } : {}),
        ...uncompared,
      }
    : { status, assetsExtracted: 0, liabilitiesExtracted: 0, netWorthExtracted: 0, tolerance: 0, byCurrency: currencySubtotals(recs), ...uncompared };
  warnings.unshift({
    code: "CUSTOM_REQUIRES_REVIEW",
    severity: "info",
    message: `This statement holds ${accounts.length} accounts, each under its own header and total: they're imported as separate accounts.`,
  });
  return {
    ok: true,
    result: {
      ok: true,
      accounts,
      accountAttribution: { status: "separate", accounts: accounts.length },
      warnings,
      extractionMethod: "pdf-layout-table",
      extractionMs: Date.now() - start,
      documentKind: "statement_table",
      clientNameDetected: statementHeaderOf(all.map((l) => l.text)).clientName,
      asOfDate: dates.size === 1 ? [...dates][0] : undefined,
      pageCount: pdf.pageCount,
      reconciliation,
    },
  };
}

// Proposals generated by this app carry no product name (they're white-label),
// so recognize them by their own section titles.
export function isGeneratedProposal(pdf: PdfText): boolean {
  const squashed = pdf.pages.map((p) => p.join(" ").replace(/\s+/g, "").toUpperCase());
  return squashed.slice(0, 2).some((p) => p.includes("WEALTHPROPOSAL")) && squashed.some((p) => p.includes("BEFORE/AFTERALLOCATION"));
}

// A row named only "Real Estate" or "Cash & Equivalents" is an allocation
// summary line, not a holding.
const ALLOCATION_LABELS = new Set(
  [...Object.values(ASSET_CLASS_LABELS), "Other", "Unclassified", "Other / unclassified"].map((l) => l.toLowerCase())
);
function isAllocationLabel(name: string | undefined): boolean {
  return !!name && ALLOCATION_LABELS.has(name.trim().toLowerCase());
}

function empty(pdf: PdfText, start: number, message: string, documentKind?: DocumentKind): ExtractionResult {
  return {
    documentKind,
    ok: false,
    accounts: [],
    warnings: [{ code: "LOW_OCR_CONFIDENCE", severity: "warning", message }],
    extractionMethod: "pdf-layout",
    extractionMs: Date.now() - start,
    pageCount: pdf.pageCount,
  };
}
