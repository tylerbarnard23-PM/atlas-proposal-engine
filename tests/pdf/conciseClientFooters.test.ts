import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Recommendation } from "@/domain/types";
import { holding, load, store, type M } from "../support/allocationFixture";
import { AAPL, OKAFOR_ACC, okafor } from "../support/okaforFixture";
import { chromiumExecutable, printHtmlToPdf, readPdfPages, squash, type PdfPage } from "../support/realPdf";

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

// Final usability task 8a, fix round 1 (review finding 1): in a concise client PDF short sections share a box, so a
// footer positioned in the box would print once per box, mid-page, numbered by box. The concise document prints its
// footer in the page's own margin boxes instead: on every physical page but the cover, once, numbered by physical page,
// beside the sample notice. Real Chromium, page by page; a fictional two-account household whose shared boxes run onto
// a second page. The page text is read with poppler's pdftotext where it is installed, else with pdf.js: in some
// sandboxes pdf.js drops the margin boxes' and tabular figures' glyphs (the same reason tests/pdfPageNotice.test.ts
// fails there), while poppler reads them.

const NOW = new Date("2026-12-16T12:00:00Z");
const T = NOW.toISOString();
const exe = chromiumExecutable();
const poppler = spawnSync("pdftotext", ["-v"]).status === 0;

/** Each physical page's words with their positions (points from the page's bottom-left), from poppler's bounding boxes. */
function popplerPages(pdf: Uint8Array): PdfPage[] {
  const dir = mkdtempSync(join(tmpdir(), "t8-footers-"));
  try {
    const file = join(dir, "doc.pdf");
    writeFileSync(file, pdf);
    const out = spawnSync("pdftotext", ["-bbox", file, "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).stdout;
    const unescape = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
    return [...out.matchAll(/<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g)].map((pg, i) => {
      const height = Number(pg[2]);
      const items = [...pg[3].matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map((w) => ({
        str: unescape(w[5]),
        x: Number(w[1]),
        y: height - Number(w[4]),
        width: Number(w[3]) - Number(w[1]),
        size: Number(w[4]) - Number(w[2]),
      }));
      return { number: i + 1, width: Number(pg[1]), height, items };
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const rec = (id: string, patch: Partial<Recommendation>): Recommendation => ({
  id, title: id, type: "reduce", currency: "USD", rationale: "Fictional rationale.", priority: "medium", status: "approved", includeInPdf: true, approvedByAdvisor: true, createdAt: T, updatedAt: T, ...patch,
});

function twoAccounts(m: M) {
  okafor(m, (s) => {
    m.useAtlasStore.setState({
      accounts: s.accounts.map((a) => ({ ...a, taxTreatment: { value: "taxable", reviewedAt: T } })) as never,
      holdings: s.holdings.map((h) => (h.assetClass === "cash" ? h : { ...h, costBasis: Math.round(h.nativeMarketValue * 0.6) })) as never,
    });
  });
  store(m).upsertRecommendation(rec("rec_trim_aapl", { title: "Trim Apple by 100,000", relatedHoldingId: AAPL, relatedAccountId: OKAFOR_ACC, actionAmount: 100_000, actionAmountUnit: "amount", clientBenefit: "Reduces the single largest position." }));
  const s = store(m);
  const IRA = "acc_okafor_ira";
  const st = { valuationDate: "2026-11-30", valuationSource: { kind: "statement", asOf: "2026-11-30", confidence: "high", note: "From the fictional Okafor IRA statement" } };
  m.useAtlasStore.setState({
    accounts: [...s.accounts, { id: IRA, name: "Okafor Rollover IRA", type: "ira_traditional", baseCurrency: "USD", country: "US", asOf: "2026-11-30", taxTreatment: { value: "tax_deferred", reviewedAt: T }, createdAt: T, updatedAt: T }] as never,
    holdings: [
      ...s.holdings,
      holding("h_ira_vti", "Vanguard Total Stock Market ETF", "equity", 272_460, { ...st, identifier: { type: "ticker", value: "VTI" } }, IRA),
      holding("h_ira_agg", "iShares Core U.S. Aggregate Bond ETF", "fixed_income", 99_100, { ...st, identifier: { type: "ticker", value: "AGG" } }, IRA),
      holding("h_ira_cash", "Cash & Money Market", "cash", 96_990, st, IRA),
    ] as never,
  });
  store(m).setDraftScope([OKAFOR_ACC, IRA]);
  store(m).upsertRecommendation(rec("rec_ira_trim", { title: "Trim the IRA's stock fund by 50,000", relatedHoldingId: "h_ira_vti", relatedAccountId: IRA, actionAmount: 50_000, actionAmountUnit: "amount", clientBenefit: "Moves the IRA toward the bond target." }));
  store(m).upsertRecommendation(rec("rec_ira_bond", { type: "increase", title: "Add 50,000 to the IRA's bond fund", relatedHoldingId: "h_ira_agg", relatedAccountId: IRA, actionAmount: 50_000, actionAmountUnit: "amount", clientBenefit: "Uses the sale proceeds." }));
}

describe.skipIf(!exe)("the concise client PDF's footer on every physical page (real Chromium)", () => {
  let pages: PdfPage[] = [];
  let footer = "";
  let boxes = 0;
  let BAND_PT = 0;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const m = await load();
    twoAccounts(m);
    const v = store(m).approveVersion("Fictional approval note.");
    if (!v.ok) throw new Error(v.failing.join("; "));
    const props = m.snapshotTemplateProps(v.snapshot, { variant: "final", presentation: "issued", issuedAt: T, timeZone: "UTC" });
    const body = m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, props as never));
    boxes = (body.match(/class="pdf-page"/g) ?? []).length;
    footer = `${store(m).advisor.firmName} · Prepared December 16, 2026 · Approved version ${v.snapshot.version}`;
    BAND_PT = (await import("@/pdf/styles/pdfStyles")).PDF_NOTICE_BAND_IN * 72;
    const pdf = await printHtmlToPdf(m.buildPrintableHtml(props as never, body), exe!);
    pages = poppler ? popplerPages(pdf) : await readPdfPages(pdf);
  }, 120_000);
  afterAll(() => vi.useRealTimers());

  it("has shared boxes that run onto further pages, so the check covers them", () => {
    expect(pages.length).toBeGreaterThan(boxes + 1);
  });

  it("every page but the cover carries the footer once, numbered by its physical page", () => {
    for (const p of pages.slice(1)) {
      const text = squash(p.items.map((i) => i.str).join(""));
      expect(text.split(squash(footer)).length - 1, `page ${p.number} footer text in: ${text.slice(-400)} (want ${squash(footer)})`).toBe(1);
      expect([...text.matchAll(/Page(\d+)/g)].map((x) => Number(x[1])), `page ${p.number} page number`).toEqual([p.number]);
      // Both in the bottom band, beside the sample notice (the box's own footer isn't printed).
      const band = squash(p.items.filter((i) => i.y < BAND_PT && i.size < 40).map((i) => i.str).join(""));
      expect(band, `page ${p.number} band`).toContain(squash(footer));
      expect(band, `page ${p.number} band`).toContain(`Page${p.number}`);
    }
  });

  it("the cover carries no footer and no page number", () => {
    const text = squash(pages[0].items.map((i) => i.str).join(""));
    expect(text).not.toContain(squash(footer));
    expect(text).not.toMatch(/Page\d+/);
  });

  it("the sample notice still prints, complete, on every page but the cover, in the band, readable", async () => {
    const NOTICE = (await import("@/domain/legal")).PDF_SAMPLE_NOTICE;
    for (const p of pages.slice(1)) {
      const band = p.items.filter((i) => i.y < BAND_PT && i.size < 40);
      expect(squash(band.map((i) => i.str).join("")), `page ${p.number}`).toContain(squash(NOTICE));
      for (const i of band) {
        expect(i.size, `page ${p.number} size`).toBeGreaterThanOrEqual(6.5);
        expect(i.x, `page ${p.number} left edge`).toBeGreaterThanOrEqual(18);
        expect(i.x + i.width, `page ${p.number} right edge`).toBeLessThanOrEqual(p.width - 18);
        expect(i.y, `page ${p.number} above the page edge`).toBeGreaterThan(4);
      }
    }
  });
});
