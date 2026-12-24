import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExtractionResult } from "@/domain/types";
import { IMPORT_REVIEW_LINES, textPdf } from "../fixtures/syntheticStatementPdf";

// UI polish PR 7 (8h; docs/roadmap/UI_POLISH_PR7_RESPONSIVE_RESTORE.md, B): the statement review table had 8 columns,
// with Category "—" on every row and the account type and date repeated on each. It now has 5. The account type, and
// the date when the account's rows share it, are shown once, in the account's row; a row whose date differs shows its
// own, or "Date not stated", under the asset's name; Category shows there only when the statement has one. Display
// only: every value, date and warning is still shown. Fictional institution and household; synthetic data only.

vi.hoisted(() => {
  const data = new Map<string, string>();
  (globalThis as { window?: unknown }).window = { localStorage: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) } };
});

beforeEach(() => vi.resetModules());

async function extracted(change?: (r: ExtractionResult) => void) {
  const { readPdfInNode } = await import("@/ingestion/pdf/readPdfNode");
  const { parseStatementPdf } = await import("@/ingestion/documents/parseStatementPdf");
  const r = await parseStatementPdf(await readPdfInNode(textPdf(IMPORT_REVIEW_LINES)), "rivera");
  r.accounts[0].accountType = "brokerage";
  change?.(r);
  return r;
}

async function table(r: ExtractionResult) {
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { ImportResult } = await import("@/components/import/PdfImport");
  const html = renderToStaticMarkup(React.createElement(ImportResult, { result: r, fileName: "rivera-statement.pdf", onLoad: () => undefined, review: {}, onReview: () => undefined })).replace(/<!-- -->/g, "");
  return html.match(/<table[\s\S]*?<\/table>/)?.[0] ?? "";
}
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();
const headers = (t: string) => [...(t.match(/<thead[\s\S]*?<\/thead>/)?.[0] ?? "").matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => text(m[1]));
const accountRow = (t: string) => t.match(/<tr[^>]*data-testid="import-review-account"[\s\S]*?<\/tr>/)?.[0] ?? "";
const holdingRows = (t: string) => [...t.matchAll(/<tr[^>]*border-t[\s\S]*?<\/tr>/g)].map((m) => m[0]);
const count = (s: string, needle: string) => s.split(needle).length - 1;

describe("the statement review table", () => {
  it("has 5 columns: Account / asset, Asset class, Value, Cost basis and Source", async () => {
    const t = await table(await extracted());
    expect(headers(t)).toEqual(["Account / asset", "Asset class", "Value", "Cost basis", "Source"]);
    expect(accountRow(t)).toContain('colSpan="5"');
    for (const row of holdingRows(t)) expect(count(row, "<td"), text(row)).toBe(5);
  });

  it("shows the account type and the shared date once, in the account's row, and on no holding row", async () => {
    const t = await table(await extracted());
    const account = text(accountRow(t));
    // The totals line is unchanged; the type and date follow it.
    expect(account).toMatch(/^Rivera Joint Brokerage \(fictional\) · recognized \$535,000\.00 · statement total \$560,000\.00 · difference \$25,000\.00/);
    expect(account).toContain("Taxable Brokerage");
    expect(account).toContain("As of Nov 28, 2026");
    const rows = holdingRows(t);
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(text(row)).not.toContain("Taxable Brokerage");
      expect(text(row)).not.toContain("Nov 28, 2026");
    }
    expect(count(text(t), "Nov 28, 2026")).toBe(1);
  });

  it("when the account's rows have different dates, each row shows its own under the asset's name, and a missing one as Date not stated", async () => {
    const t = await table(
      await extracted((r) => {
        r.asOfDate = undefined;
        r.accounts[0].statementDate = undefined;
        r.accounts[0].holdings[0].valuationDate = "2026-11-27";
        r.accounts[0].holdings[1].valuationDate = "2026-11-28";
      })
    );
    expect(text(accountRow(t))).not.toContain("As of");
    const rows = holdingRows(t).map((row) => row.match(/<td[\s\S]*?<\/td>/)?.[0] ?? "");
    expect(text(rows[0])).toContain("As of Nov 27, 2026");
    expect(text(rows[1])).toContain("As of Nov 28, 2026");
    for (const cell of rows.slice(2)) {
      expect(text(cell)).toContain("Date not stated");
      expect(cell).toMatch(/text-warning-600[^>]*>Date not stated/);
    }
  });

  it("when no row of the account has a date, the account's row says so once, as a warning", async () => {
    const t = await table(
      await extracted((r) => {
        r.asOfDate = undefined;
        r.accounts[0].statementDate = undefined;
        for (const h of r.accounts[0].holdings) h.valuationDate = undefined;
      })
    );
    expect(accountRow(t)).toMatch(/text-warning-600[^>]*>Date not stated/);
    expect(count(text(t), "Date not stated")).toBe(1);
  });

  it("shows a row's category under its name only when the statement states one", async () => {
    const t = await table(
      await extracted((r) => {
        r.accounts[0].holdings[0].notes = "US equity (from page 1)";
      })
    );
    const first = holdingRows(t).map((row) => text(row.match(/<td[\s\S]*?<\/td>/)?.[0] ?? ""));
    expect(first[0]).toContain("US equity");
    expect(first[0]).not.toContain("(from page 1)");
    for (const cell of first.slice(1)) expect(cell).not.toContain("—");
    expect(text(t)).not.toMatch(/Category/);
  });
});
