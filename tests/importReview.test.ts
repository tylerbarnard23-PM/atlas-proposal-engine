import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExtractionResult, Holding, SourceDocument } from "@/domain/types";
import { CAD_ROW_LINES, IMPORT_REVIEW_LINES, ISSUE_29_LINES, textPdf } from "./fixtures/syntheticStatementPdf";

// Import review (7 December 2026, the first of the three queued advisor-workflow priorities): a fictional outside
// statement with an unmatched row (a value that couldn't be read) and no cost basis can be reviewed and corrected
// before it's loaded, without leaving the import, and anything left unresolved is an explicit blocker. Fictional
// institution and household; synthetic data only.

const storage = vi.hoisted(() => {
  const data = new Map<string, string>();
  const s = {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
  (globalThis as { window?: unknown }).window = { localStorage: s };
  return s;
});

const NOW = new Date("2026-12-07T12:00:00Z");
const FILE = "rivera-statement.pdf";

async function mods() {
  const { readPdfInNode } = await import("@/ingestion/pdf/readPdfNode");
  const { parseStatementPdf } = await import("@/ingestion/documents/parseStatementPdf");
  const toWorkspace = await import("@/ingestion/documents/toWorkspace");
  const completeness = await import("@/engines/importCompleteness");
  const { evaluateWorkspaceReadiness } = await import("@/engines/complianceEngine");
  const { costBasisStatus } = await import("@/engines/taxFacts");
  const store = await import("@/store/useStore");
  const backup = await import("@/engines/workspaceBackup");
  const { DISCLOSURE_LIBRARY } = await import("@/domain/disclosureLibrary");
  const extract = async (lines: string[]) => parseStatementPdf(await readPdfInNode(textPdf(lines)), "rivera");
  return { extract, ...toWorkspace, ...completeness, evaluateWorkspaceReadiness, costBasisStatus, ...store, ...backup, DISCLOSURE_LIBRARY };
}
type Mods = Awaited<ReturnType<typeof mods>>;

const row = (r: ExtractionResult, symbol: string) => r.accounts.flatMap((a) => a.holdings).find((h) => h.symbol === symbol)!;

/** Readiness for a loaded workspace, or for an import on its own (its one source document). */
function readiness(m: Mods, s: { holdings: Holding[]; sourceDocuments?: SourceDocument[]; sourceDocument?: SourceDocument }) {
  const st = m.useAtlasStore.getState();
  const sourceDocuments = s.sourceDocuments ?? (s.sourceDocument ? [s.sourceDocument] : []);
  expect(sourceDocuments.length).toBeGreaterThan(0);
  const checks = m.evaluateWorkspaceReadiness({ ...st, holdings: s.holdings, sourceDocuments, now: NOW });
  return Object.fromEntries(checks.map((c) => [c.code, { passed: c.passed, detail: c.detail }]));
}

beforeEach(() => {
  vi.resetModules();
  storage.clear();
});

describe("the fictional outside statement as read", () => {
  it("has one unmatched row and a total it doesn't account for; nothing is loaded as a zero", async () => {
    const m = await mods();
    const r = await m.extract(IMPORT_REVIEW_LINES);
    const fund = row(r, "HPIFX");
    expect(m.isUnmatchedRow(fund)).toBe(true);
    expect(fund.sourceTrace).toMatchObject({ page: 1, rawText: expect.stringContaining("Harbor Point Income Fund") });
    expect(r.reconciliation).toMatchObject({ status: "mismatch", netWorthStated: 560_000, netWorthExtracted: 535_000 });
    const ws = m.extractionToWorkspace(r, { fileName: FILE, reportingCurrency: "USD" });
    expect(ws.holdings.map((h) => h.assetName)).not.toContain("Harbor Point Income Fund");
    expect(ws.sourceDocument.importCompleteness).toMatchObject({ status: "incomplete", reason: "total_mismatch", unreadableRows: 1 });
    expect(ws.holdings.every((h) => h.costBasis == null && !h.costBasisUnknown)).toBe(true);
    expect(readiness(m, ws).imports_complete.passed).toBe(false);
  });
});

describe("reviewed and corrected before loading", () => {
  it("an entered value and the cost basis answers load as the advisor's, traced to the statement, and the import reconciles", async () => {
    const m = await mods();
    const r = await m.extract(IMPORT_REVIEW_LINES);
    const observed = JSON.stringify(r);
    const review = {
      entered: { [row(r, "HPIFX").id]: 25_000 },
      costBasis: { [row(r, "VTI").id]: 281_250.5, [row(r, "AGG").id]: "unknown" as const },
    };
    expect(m.reviewedReconciliation(r, review)).toMatchObject({ status: "matched", netWorthExtracted: 560_000 });
    const ws = m.extractionToWorkspace(r, { fileName: FILE, reportingCurrency: "USD", review });

    const fund = ws.holdings.find((h) => h.assetName === "Harbor Point Income Fund")!;
    expect(fund).toMatchObject({
      nativeMarketValue: 25_000,
      currency: "USD",
      advisorVerification: "unverified",
      valuationSource: { kind: "advisor_entered", note: expect.stringContaining(`page 1 of ${FILE}`) },
      sourceTrace: { sourceDocumentId: ws.sourceDocument.id, page: 1, rawText: expect.stringContaining("HPIFX") },
    });
    expect(fund.dataQuality.map((d) => d.message).join(" ")).toMatch(/Value entered by you from page 1/);
    // Its value was read by the advisor, so the reader's "couldn't tell" and "missing" notes no longer apply.
    expect(fund.dataQuality.map((d) => d.code)).not.toContain("ADVISOR_APPROVED_VALUE_MISSING");

    const vti = ws.holdings.find((h) => h.identifier?.value === "VTI" || h.assetName.startsWith("Vanguard"))!;
    const agg = ws.holdings.find((h) => h.assetName.startsWith("iShares"))!;
    const cash = ws.holdings.find((h) => h.assetName.startsWith("Cash"))!;
    expect(m.costBasisStatus(vti)).toMatchObject({ status: "recorded", amount: 281_250.5 });
    expect(m.costBasisStatus(agg)).toMatchObject({ status: "unknown" });
    expect(m.costBasisStatus(cash)).toMatchObject({ status: "not_recorded" });
    // The rows now account for the statement's total, so no holding keeps the mismatch flag.
    expect(ws.holdings.flatMap((h) => h.dataQuality.map((d) => d.code))).not.toContain("DOCUMENT_TOTAL_MISMATCH");

    expect(ws.sourceDocument.importCompleteness).toEqual({ status: "complete", stated: 560_000, extracted: 560_000, currency: "USD", unreadableRows: 0 });
    expect(ws.sourceDocument.notes).toMatch(/^Import review by the advisor \(\d{4}-\d{2}-\d{2}\): entered USD 25,000\.00 for "Harbor Point Income Fund" \(page 1 of rivera-statement\.pdf\); recorded a cost basis for 1 position; recorded the cost basis as unknown for 1 position\.$/);
    // The observed extraction is stored as read.
    expect(JSON.stringify(r)).toBe(observed);
    expect(ws.sourceDocument.extraction?.reconciliation).toMatchObject({ status: "mismatch", netWorthExtracted: 535_000 });

    const checks = readiness(m, ws);
    expect(checks.imports_complete).toEqual({ passed: true, detail: undefined });
    // Every value, the entered one included, still needs confirming.
    expect(checks.unverified_holdings).toMatchObject({ passed: false, detail: "4 holding value(s) not yet confirmed" });
  });

  it("a mistyped value doesn't reconcile: the import stays incomplete and readiness says by how much", async () => {
    const m = await mods();
    const r = await m.extract(IMPORT_REVIEW_LINES);
    const ws = m.extractionToWorkspace(r, { fileName: FILE, reportingCurrency: "USD", review: { entered: { [row(r, "HPIFX").id]: 24_000 } } });
    expect(ws.sourceDocument.importCompleteness).toMatchObject({ status: "incomplete", reason: "total_mismatch", stated: 560_000, extracted: 559_000, unreadableRows: 0 });
    expect(readiness(m, ws).imports_complete).toEqual({
      passed: false,
      detail: `${FILE}: imported rows add up to USD 559,000.00 but the document states USD 560,000.00`,
    });
  });

  it("'Not a holding' can't hide a missing position: the total still doesn't match", async () => {
    const m = await mods();
    const r = await m.extract(IMPORT_REVIEW_LINES);
    const ws = m.extractionToWorkspace(r, { fileName: FILE, reportingCurrency: "USD", review: { notHoldings: [row(r, "HPIFX").id] } });
    expect(ws.holdings).toHaveLength(3);
    expect(ws.sourceDocument.importCompleteness).toMatchObject({ status: "incomplete", reason: "total_mismatch", unreadableRows: 0 });
    expect(ws.sourceDocument.notes).toMatch(/left out "Harbor Point Income Fund" \(page 1 of rivera-statement\.pdf\) as not a holding/);
    expect(readiness(m, ws).imports_complete.passed).toBe(false);
  });

  it("a row left unresolved stays out and keeps blocking, even when the rest is reviewed", async () => {
    const m = await mods();
    const r = await m.extract(IMPORT_REVIEW_LINES);
    const ws = m.extractionToWorkspace(r, { fileName: FILE, reportingCurrency: "USD", review: { costBasis: { [row(r, "VTI").id]: 300_000 } } });
    expect(ws.holdings.map((h) => h.assetName)).not.toContain("Harbor Point Income Fund");
    expect(ws.sourceDocument.importCompleteness).toMatchObject({ status: "incomplete", reason: "total_mismatch", unreadableRows: 1 });
    const issues = m.importIssues([ws.sourceDocument], ws.holdings).map(m.describeImportIssue);
    expect(issues).toEqual([`${FILE}: imported rows add up to USD 535,000.00 but the document states USD 560,000.00`, `${FILE}: 1 row couldn't be read and weren't imported`]);
  });

  it.each([0, -25_000, 25_000.005, Number.NaN, Infinity])("an entered value of %s is not used", async (v) => {
    const m = await mods();
    const r = await m.extract(IMPORT_REVIEW_LINES);
    const ws = m.extractionToWorkspace(r, { fileName: FILE, reportingCurrency: "USD", review: { entered: { [row(r, "HPIFX").id]: v } } });
    expect(ws.holdings).toHaveLength(3);
    expect(ws.sourceDocument.importCompleteness).toMatchObject({ status: "incomplete", unreadableRows: 1 });
  });

  it("an entry can't change a row that was read, and a cost basis the statement states isn't replaced", async () => {
    const m = await mods();
    const r = await m.extract(IMPORT_REVIEW_LINES);
    const vti = row(r, "VTI");
    const withBasis = { ...r, accounts: r.accounts.map((a) => ({ ...a, holdings: a.holdings.map((h) => (h.id === vti.id ? { ...h, costBasis: 200_000 } : h)) })) };
    const ws = m.extractionToWorkspace(withBasis, { fileName: FILE, reportingCurrency: "USD", review: { entered: { [vti.id]: 1 }, costBasis: { [vti.id]: "unknown" } } });
    expect(ws.holdings.find((h) => h.assetName.startsWith("Vanguard"))).toMatchObject({ nativeMarketValue: 348_000, costBasis: 200_000 });
    expect(ws.holdings.find((h) => h.assetName.startsWith("Vanguard"))!.costBasisUnknown).toBeUndefined();
  });

  it("a document that states conflicting totals never reconciles through entries", async () => {
    const m = await mods();
    const lines = [...IMPORT_REVIEW_LINES.slice(0, 13), "Total Account Value                                                  USD 570,000.00", ...IMPORT_REVIEW_LINES.slice(12)];
    const r = await m.extract(lines);
    expect(r.warnings.some((w) => /conflicting totals/.test(w.message))).toBe(true);
    const review = { entered: { [row(r, "HPIFX").id]: 25_000 } };
    expect(m.reviewedReconciliation(r, review)?.status).toBe("mismatch");
    expect(m.completenessOf({ extraction: r }, review)).toMatchObject({ status: "incomplete", reason: "total_mismatch", unreadableRows: 0 });
  });

  it("without a review every document reads exactly as before", async () => {
    const m = await mods();
    for (const lines of [IMPORT_REVIEW_LINES, ISSUE_29_LINES]) {
      const r = await m.extract(lines);
      expect(m.completenessOf({ extraction: r }, {})).toEqual(m.completenessOf({ extraction: r }));
      expect(m.reviewedReconciliation(r, {})).toBe(r.reconciliation);
    }
  });
});

describe("through the store, a backup and a reload", () => {
  it("a reviewed import keeps its entered value, cost basis answers, completeness and notes", async () => {
    const m = await mods();
    const r = await m.extract(IMPORT_REVIEW_LINES);
    const review = { entered: { [row(r, "HPIFX").id]: 25_000 }, costBasis: { [row(r, "VTI").id]: 281_250.5, [row(r, "AGG").id]: "unknown" as const } };
    m.useAtlasStore.getState().loadImportedEngagement(m.extractionToWorkspace(r, { fileName: FILE, reportingCurrency: "USD", review }));
    const before = m.useAtlasStore.getState();
    expect(before.sourceDocuments).toHaveLength(1);
    const pick = (s: typeof before) => ({
      doc: { notes: s.sourceDocuments[0].notes, importCompleteness: s.sourceDocuments[0].importCompleteness },
      holdings: s.holdings.map((h) => [h.assetName, h.nativeMarketValue, h.valuationSource.kind, h.costBasis ?? null, !!h.costBasisUnknown, h.sourceTrace?.page ?? null]),
      importsComplete: readiness(m, s).imports_complete.passed,
    });
    const expected = pick(before);
    expect(expected.importsComplete).toBe(true);

    const ids = { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) };
    const exported = m.exportBackup(before, NOW, ids);
    if (!exported.ok) throw new Error(exported.errors.join("; "));
    const parsed = m.parseBackup(exported.text, ids);
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    m.useAtlasStore.getState().startNewClient();
    // #127: a restore resolves once its coordinated write has landed.
    expect(await m.useAtlasStore.getState().restoreWorkspace(m.restoredState(parsed.backup, { advisor: before.advisor, disclosures: m.DISCLOSURE_LIBRARY }, { replaceFirm: false }))).toEqual({ ok: true });
    expect(pick(m.useAtlasStore.getState())).toEqual(expected);

    // Reload: a fresh store module reads the saved workspace back.
    vi.resetModules();
    const again = await mods();
    await again.useAtlasStore.persist.rehydrate();
    expect(pick(again.useAtlasStore.getState() as typeof before)).toEqual(expected);
  });

  it("adding a reviewed statement to the current client keeps the review the same way", async () => {
    const m = await mods();
    const r = await m.extract(IMPORT_REVIEW_LINES);
    const ws = m.extractionToWorkspace(r, { fileName: FILE, reportingCurrency: "USD", review: { entered: { [row(r, "HPIFX").id]: 25_000 } } });
    const docs = m.useAtlasStore.getState().sourceDocuments.length;
    m.useAtlasStore.getState().addImportedToEngagement(ws);
    const s = m.useAtlasStore.getState();
    expect(s.sourceDocuments).toHaveLength(docs + 1);
    expect(s.sourceDocuments[0]).toMatchObject({ id: ws.sourceDocument.id, importCompleteness: { status: "complete" }, notes: expect.stringMatching(/^Import review/) });
    expect(s.holdings.find((h) => h.assetName === "Harbor Point Income Fund")).toMatchObject({ nativeMarketValue: 25_000, valuationSource: { kind: "advisor_entered" } });
  });
});

describe("the review screen", () => {
  async function render(review: import("@/engines/importCompleteness").ImportReview | undefined, onReview?: () => void) {
    const m = await mods();
    const r = await m.extract(IMPORT_REVIEW_LINES);
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { ImportResult } = await import("@/components/import/PdfImport");
    const resolved = review === undefined ? undefined : JSON.parse(JSON.stringify(review).replace(/HPIFX|VTI|AGG/g, (s) => row(r, s).id));
    const html = renderToStaticMarkup(React.createElement(ImportResult, { result: r, fileName: FILE, onLoad: () => undefined, review: resolved, onReview: onReview ?? (() => undefined) }));
    return html.replace(/<!-- -->/g, "");
  }
  const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&ldquo;|&rdquo;|\u201c|\u201d/g, '"').replace(/\s+/g, " ");

  it("before review: the totals by account, the unmatched row with its source and inputs, and every blocker", async () => {
    const t = text(await render({}));
    expect(t).toContain("Rivera Joint Brokerage (fictional) · recognized $535,000.00 · statement total $560,000.00 · difference $25,000.00");
    expect(t).toContain("Value not read: not imported");
    expect(t).toContain("Not a holding (heading, subtotal or note)");
    expect(t).toMatch(/Page 1 Harbor Point Income Fund HPIFX 2000 USD 12\.50/);
    expect(t).toContain(`Blocks the final PDF ("Imported documents fully accounted for"): ${FILE}: imported rows add up to USD 535,000.00 but the document states USD 560,000.00.`);
    expect(t).toContain(`Blocks the final PDF ("Imported documents fully accounted for"): ${FILE}: 1 row couldn't be read and weren't imported. Not imported: Harbor Point Income Fund (page 1).`);
    expect(t).toContain("Cost basis not recorded for Vanguard Total Stock Market ETF, iShares Core US Aggregate Bond ETF. This doesn't block the final PDF");
    expect(t).toContain('3 values will arrive not confirmed. The final PDF needs every value confirmed ("All holding values confirmed")');
    expect(t).not.toContain("The import accounts for the whole document");
    // Cash has no cost basis to ask about.
    expect((await render({})).match(/data-testid="cost-basis-input"/g)).toHaveLength(2);
  });

  it("after review: the advisor's entries are labelled, the total is accounted for, and only confirmation remains", async () => {
    const t = text(await render({ entered: { HPIFX: 25_000 }, costBasis: { VTI: 281_250.5, AGG: "unknown", HPIFX: "unknown" } }));
    expect(t).toContain("Rivera Joint Brokerage (fictional) · recognized $560,000.00 · statement total $560,000.00 · accounted for");
    expect(t).toContain("Matches the statement's total.");
    expect(t).toContain("$25,000.00 entered by you");
    expect(t).toContain("$281,250.50 entered by you");
    expect(t.match(/Unknown \(recorded by you\)/g)).toHaveLength(2);
    expect(t).not.toContain("Blocks the final PDF");
    expect(t).not.toContain("Cost basis not recorded");
    expect(t).toContain("4 values will arrive not confirmed");
    expect(t).toContain("The import accounts for the whole document.");
    // The reader's own "won't be imported" and mismatch warnings are replaced by the live review.
    expect(t).not.toContain("won't be imported");
  });

  it("a row marked not a holding is shown as left out, and the mismatch it leaves is still a blocker", async () => {
    const t = text(await render({ notHoldings: ["HPIFX"] }));
    expect(t).toContain("Not a holding: left out");
    expect(t).toContain("difference $25,000.00");
    expect(t).toContain(`Blocks the final PDF ("Imported documents fully accounted for"): ${FILE}: imported rows add up to USD 535,000.00`);
    expect(t).not.toContain("couldn't be read and weren't imported");
  });
});

// The review of c2de17a. Fictional statements; synthetic data only.
async function screen(r: ExtractionResult, review: import("@/engines/importCompleteness").ImportReview, fileName = FILE) {
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { ImportResult } = await import("@/components/import/PdfImport");
  const html = renderToStaticMarkup(React.createElement(ImportResult, { result: r, fileName, onLoad: () => undefined, review, onReview: () => undefined }));
  return html
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/“|”/g, '"')
    .replace(/\s+/g, " ");
}

describe("an entered value the statement's total can't include (the review of c2de17a)", () => {
  const CAD_FILE = "northwind-statement.pdf";
  const CAD_BLOCKER = `${CAD_FILE}: 1 entered value in CAD can't be added to the document's USD total, so the import can't be checked against it`;
  async function cad(m: Mods) {
    const r = await m.extract(CAD_ROW_LINES);
    const maple = row(r, "MAPL");
    return { r, review: { entered: { [maple.id]: 25 } } };
  }

  it("reproduces the case: a matched USD 100 total plus an unreadable CAD row", async () => {
    const m = await mods();
    const { r } = await cad(m);
    expect(r.reconciliation).toMatchObject({ status: "matched", netWorthStated: 100, netWorthExtracted: 100, currency: "USD" });
    expect(row(r, "MAPL")).toMatchObject({ currency: "CAD", status: "needs_review" });
    expect(row(r, "MAPL").marketValue).toBeUndefined();
  });

  it("corrected to CAD 25, the import stays unresolved; the CAD value is kept as entered and never added to the USD total", async () => {
    const m = await mods();
    const { r, review } = await cad(m);
    // The USD comparison is untouched by the CAD entry.
    expect(m.reviewedReconciliation(r, review)).toMatchObject({ status: "matched", netWorthExtracted: 100 });
    expect(m.uncomparedEntries(r, review)).toEqual([expect.objectContaining({ v: 25, currency: "CAD" })]);
    const ws = m.extractionToWorkspace(r, { fileName: CAD_FILE, reportingCurrency: "USD", review });
    expect(ws.sourceDocument.importCompleteness).toEqual({ status: "incomplete", reason: "total_unverified", stated: 100, extracted: 100, currency: "USD", unreadableRows: 0, unverifiedRows: 1, otherCurrencies: ["CAD"] });
    expect(ws.holdings.find((h) => h.assetName === "Fictional Maple Bond Fund")).toMatchObject({ nativeMarketValue: 25, currency: "CAD", valuationSource: { kind: "advisor_entered" } });
    // The audit note names the currency the entry is recorded in, by its code, though the statement's total is USD
    // (production finding: "$25.00" read as USD).
    expect(ws.sourceDocument.notes).toMatch(/: entered CAD 25\.00 for "Fictional Maple Bond Fund" \(page 1 of northwind-statement\.pdf\)/);
    expect(ws.sourceDocument.notes).not.toContain("$");
    expect(readiness(m, ws).imports_complete).toEqual({ passed: false, detail: CAD_BLOCKER });
    // As the final-PDF route receives it.
    const { forReadiness } = await import("@/engines/importCompleteness");
    expect(m.importIssues([forReadiness(ws.sourceDocument)], ws.holdings).map(m.describeImportIssue)).toEqual([CAD_BLOCKER]);
  });

  it("the blocker survives load, a backup and a reload, and reaches Claude's share", async () => {
    const m = await mods();
    const { r, review } = await cad(m);
    m.useAtlasStore.getState().loadImportedEngagement(m.extractionToWorkspace(r, { fileName: CAD_FILE, reportingCurrency: "USD", review }));
    const before = m.useAtlasStore.getState();
    const pick = (s: typeof before) => ({
      c: s.sourceDocuments[0].importCompleteness,
      maple: s.holdings.filter((h) => h.assetName === "Fictional Maple Bond Fund").map((h) => [h.nativeMarketValue, h.currency]),
      readiness: readiness(m, s).imports_complete,
      note: s.sourceDocuments[0].notes?.match(/entered [^"]+ for "Fictional Maple Bond Fund"/)?.[0],
    });
    const expected = pick(before);
    expect(expected).toEqual({ c: expect.objectContaining({ reason: "total_unverified" }), maple: [[25, "CAD"]], readiness: { passed: false, detail: CAD_BLOCKER }, note: 'entered CAD 25.00 for "Fictional Maple Bond Fund"' });

    const ids = { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) };
    const exported = m.exportBackup(before, NOW, ids);
    if (!exported.ok) throw new Error(exported.errors.join("; "));
    const parsed = m.parseBackup(exported.text, ids);
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    m.useAtlasStore.getState().startNewClient();
    // #127: a restore resolves once its coordinated write has landed.
    expect(await m.useAtlasStore.getState().restoreWorkspace(m.restoredState(parsed.backup, { advisor: before.advisor, disclosures: m.DISCLOSURE_LIBRARY }, { replaceFirm: false }))).toEqual({ ok: true });
    expect(pick(m.useAtlasStore.getState())).toEqual(expected);

    vi.resetModules();
    const again = await mods();
    await again.useAtlasStore.persist.rehydrate();
    expect(pick(again.useAtlasStore.getState() as typeof before)).toEqual(expected);

    const { connectorShare } = await import("@/copilot/connectorInputs");
    const { importIssues: issuesOf } = await import("@/engines/importCompleteness");
    const { inputs } = connectorShare(again.useAtlasStore.getState() as never);
    expect(inputs.sourceDocuments![0].importCompleteness).toMatchObject({ reason: "total_unverified", unverifiedRows: 1, otherCurrencies: ["CAD"] });
    expect(issuesOf(inputs.sourceDocuments!, inputs.holdings)).toEqual([expect.objectContaining({ kind: "total_unverified", rows: 1, otherCurrencies: ["CAD"] })]);
  });

  it("an older (v10) backup can't carry the new reason: older envelopes stay strict", async () => {
    const m = await mods();
    const { r, review } = await cad(m);
    m.useAtlasStore.getState().loadImportedEngagement(m.extractionToWorkspace(r, { fileName: CAD_FILE, reportingCurrency: "USD", review }));
    const ids = { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) };
    const exported = m.exportBackup(m.useAtlasStore.getState(), NOW, ids);
    if (!exported.ok) throw new Error(exported.errors.join("; "));
    const b = JSON.parse(exported.text);
    expect(b.engagement.sourceDocuments[0].importCompleteness.reason).toBe("total_unverified");
    expect(m.parseBackup(JSON.stringify({ ...b, workspaceVersion: 10 }), ids).ok).toBe(false);
  });

  it("the screen explains why the total can't be verified and never adds USD and CAD into one subtotal", async () => {
    const m = await mods();
    const { r } = await cad(m);
    const t = await screen(r, { entered: { [row(r, "MAPL").id]: 25 } }, CAD_FILE);
    expect(t).toContain("recognized USD 100.00 + CAD 25.00 · statement total USD 100.00 · total can't be verified");
    expect(t).toContain("CAD 25.00 entered by you");
    expect(t).not.toMatch(/125\.00/);
    expect(t).toContain("total can't be verified");
    expect(t).not.toContain("· accounted for");
    expect(t).toContain("The statement's total can't be verified. The statement's total is USD 100.00, and its USD rows add up to USD 100.00. Fictional Maple Bond Fund (CAD 25.00, as you entered it) is in another currency");
    expect(t).toContain(`Blocks the final PDF ("Imported documents fully accounted for"): ${CAD_BLOCKER}.`);
    expect(t).not.toContain("The import accounts for the whole document");
  });

  it("an entry on a document whose totals can't be rechecked (a plan's) also leaves the import unverified", async () => {
    const m = await mods();
    const r = await m.extract(IMPORT_REVIEW_LINES);
    const plan: ExtractionResult = { ...r, documentKind: "financial_plan_lifeview", reconciliation: { ...r.reconciliation!, status: "matched" } };
    const review = { entered: { [row(r, "HPIFX").id]: 25_000 } };
    expect(m.completenessOf({ extraction: plan }, review)).toMatchObject({ status: "incomplete", reason: "total_unverified", unverifiedRows: 1 });
    expect(m.completenessOf({ extraction: plan }, review)?.otherCurrencies).toBeUndefined();
    const issue = m.importIssues([{ id: "d", fileName: "plan.pdf", sourceType: "pdf_text", uploadedAt: "", extractionStatus: "extracted", importCompleteness: m.completenessOf({ extraction: plan }, review) }], [{ sourceTrace: { sourceDocumentId: "d", sourceType: "pdf_text" } }]);
    expect(issue.map(m.describeImportIssue)).toEqual(["plan.pdf: 1 entered value can't be checked against the document's totals, so the import can't be verified"]);
  });

  it("the same-currency correction still reconciles (the existing success case)", async () => {
    const m = await mods();
    const r = await m.extract(IMPORT_REVIEW_LINES);
    const review = { entered: { [row(r, "HPIFX").id]: 25_000 } };
    expect(m.uncomparedEntries(r, review)).toEqual([]);
    expect(m.completenessOf({ extraction: r }, review)).toEqual({ status: "complete", stated: 560_000, extracted: 560_000, currency: "USD", unreadableRows: 0 });
    const t = await screen(r, review);
    expect(t).toContain("recognized $560,000.00 · statement total $560,000.00 · accounted for");
  });
});

describe("Still open counts a statement's own cost basis as recorded (Codex P2 on c2de17a)", () => {
  // The Rivera statement with VTI's cost basis stated as zero and AGG's as 120,000; the fund is entered by the advisor.
  async function stated(m: Mods) {
    const r = await m.extract(IMPORT_REVIEW_LINES);
    const basis: Record<string, number> = { [row(r, "VTI").id]: 0, [row(r, "AGG").id]: 120_000 };
    const withBasis: ExtractionResult = { ...r, accounts: r.accounts.map((a) => ({ ...a, holdings: a.holdings.map((h) => (h.id in basis ? { ...h, costBasis: basis[h.id] } : h)) })) };
    return { r: withBasis, fund: row(r, "HPIFX").id };
  }

  it("stated (including zero): shown as the statement's and not listed as open", async () => {
    const m = await mods();
    const { r, fund } = await stated(m);
    const t = await screen(r, { entered: { [fund]: 25_000 }, costBasis: { [fund]: 18_000 } });
    expect(t).toContain("$0.00"); // VTI's stated zero
    expect(t).toContain("$120,000.00");
    expect(t).not.toContain("Cost basis not recorded");
    const ws = m.extractionToWorkspace(r, { fileName: FILE, reportingCurrency: "USD", review: { entered: { [fund]: 25_000 } } });
    expect(ws.holdings.find((h) => h.assetName.startsWith("Vanguard"))).toMatchObject({ costBasis: 0 });
    expect(m.costBasisStatus(ws.holdings.find((h) => h.assetName.startsWith("Vanguard"))!)).toMatchObject({ status: "recorded", amount: 0 });
  });

  it("missing: only the position with no stated basis and no answer is listed", async () => {
    const m = await mods();
    const { r, fund } = await stated(m);
    const t = await screen(r, { entered: { [fund]: 25_000 } });
    expect(t).toContain("Cost basis not recorded for Harbor Point Income Fund. This doesn't block the final PDF");
  });

  it("explicitly unknown: recorded by the advisor and not listed as open", async () => {
    const m = await mods();
    const { r, fund } = await stated(m);
    const t = await screen(r, { entered: { [fund]: 25_000 }, costBasis: { [fund]: "unknown" } });
    expect(t).toContain("Unknown (recorded by you)");
    expect(t).not.toContain("Cost basis not recorded");
  });
});
