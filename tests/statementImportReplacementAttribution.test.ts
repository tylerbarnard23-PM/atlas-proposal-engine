import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DECLARED_TWO_EQUAL_PAGES,
  EQUAL_BALANCES_PAGES,
  REPEATED_HEADER_PAGES,
  SWEEP_COMPLETE_LINES,
  SWEEP_MISSING_LINES,
  SWEEP_SAVED_LINES,
  UNDECLARED_TWO_EQUAL_PAGES,
  USD_CAD_PAGES,
  USD_CAD_USD_HOUSEHOLD_PAGES,
  DECLARED_COVERS_TWO_PAGES,
  OKAFOR_BROKERAGE_FOOTER_GUIDE_LINES,
  OKAFOR_CAD_HOUSEHOLD_PAGES,
  SWEEP_FULL_SUFFIX_LINES,
  sweepFullLines,
  sweepMixedCurrencyLines,
  sweepShortLines,
  sweepSummaryPage,
  sweepSummaryWithHouseholdPage,
  textPdfPages,
} from "./fixtures/syntheticStatementPdf";

// The review of bad7482 on #139 (docs/roadmap/STATEMENT_FIRST_ONBOARDING.md): an update replaces saved holdings only
// when the statement's rows match its cents total to the cent; a document that declares or totals more accounts than
// it names stops before saving, in onboarding and the Import Center; and accounts in different currencies are verified
// by currency, never summed. Each "tab" is a fresh module instance of the real store sharing one localStorage, as in
// tests/statementImportSafeguards.test.ts. Fictional data only.

const ls = vi.hoisted(() => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
});

const STORAGE_KEY = "atlas-proposal-engine";
const NOW = new Date("2026-12-09T12:00:00Z");

beforeEach(() => {
  ls.clear();
  (globalThis as { window?: unknown }).window = Object.assign(new EventTarget(), { localStorage: ls, location: { search: "" } });
});

/** A tab loading now, with what the tests read from it. */
async function tab() {
  vi.resetModules();
  const store = await import("@/store/useStore");
  const { readPdfInNode } = await import("@/ingestion/pdf/readPdfNode");
  const { parseStatementPdf } = await import("@/ingestion/documents/parseStatementPdf");
  const { extractionToWorkspace } = await import("@/ingestion/documents/toWorkspace");
  const overlap = await import("@/engines/importOverlap");
  const backup = await import("@/engines/workspaceBackup");
  const completeness = await import("@/engines/importCompleteness");
  const { normalizeHoldings } = await import("@/engines/normalizationEngine");
  const { valuationSummary } = await import("@/engines/valuationTotals");
  const { DISCLOSURE_LIBRARY } = await import("@/domain/disclosureLibrary");
  const read = async (pages: string[][], file: string) => parseStatementPdf(await readPdfInNode(textPdfPages(pages)), file.replace(/\.pdf$/, ""));
  const statement = async (pages: string[][], file: string) => extractionToWorkspace(await read(pages, file), { fileName: file, reportingCurrency: "USD" });
  const st = () => store.useAtlasStore.getState();
  const total = () => valuationSummary(normalizeHoldings(st().holdings, st().fxRates, st().client.proposalOutputCurrency)).net.value;
  return { ...store, ...overlap, ...backup, ...completeness, DISCLOSURE_LIBRARY, read, statement, st, total };
}
type Tab = Awaited<ReturnType<typeof tab>>;

/** A blank engagement named Okafor Household, as the onboarding page leaves it. */
function blank(t: Tab) {
  t.st().startNewClient();
  t.st().setClient({ householdName: "Okafor Household" });
}

/** An export and restore through a backup file, then a reload. */
async function throughBackup(t: Tab): Promise<Tab> {
  const before = t.st();
  const disclosureIds = { disclosureIds: t.DISCLOSURE_LIBRARY.map((d) => d.id) };
  const exported = t.exportBackup(before, NOW, disclosureIds);
  if (!exported.ok) throw new Error(exported.errors.join("; "));
  const parsed = t.parseBackup(exported.text, disclosureIds);
  if (!parsed.ok) throw new Error(parsed.errors.join("; "));
  t.st().startNewClient();
  expect(await t.st().restoreWorkspace(t.restoredState(parsed.backup, { advisor: before.advisor, disclosures: t.DISCLOSURE_LIBRARY }, { replaceFirm: false }))).toEqual({ ok: true });
  return tab();
}

describe("1. an update must match a cents statement total to the cent", () => {
  async function savedSweep() {
    const t = await tab();
    blank(t);
    expect(await t.saveStatementImport(await t.statement([SWEEP_SAVED_LINES], "sweep-november.pdf"), {})).toEqual({ ok: true, added: 1, updated: 0 });
    const account = t.st().accounts[0];
    const sweep = t.st().holdings.find((h) => h.identifier?.value === "SWEEP")!;
    expect(sweep).toMatchObject({ accountId: account.id, nativeMarketValue: 2 });
    expect(t.total()).toBe(3_500_000);
    return { t, account, sweep };
  }

  it("the December statement without its USD 2.00 sweep reads as complete within the reader's rounding, but can't replace the saved holdings", async () => {
    const { t, account, sweep } = await savedSweep();
    const ws = await t.statement([SWEEP_MISSING_LINES], "sweep-december.pdf");
    // The reader's own check is unchanged: USD 2.00 short of USD 3,510,000.00 is within its tolerance.
    const rec = ws.sourceDocument.extraction!.reconciliation!;
    expect(rec).toMatchObject({ status: "matched", netWorthStated: 3_510_000, netWorthExtracted: 3_509_998, statedInCents: true });
    expect(rec.tolerance).toBeGreaterThan(2);
    expect(ws.sourceDocument.importCompleteness).toMatchObject({ status: "complete", stated: 3_510_000, extracted: 3_509_998 });

    // The advisor is shown the USD 2.00 difference, and Update is refused.
    const [p] = t.planStatementImport(ws, t.st());
    expect(p.overlaps.map((o) => o.account.id)).toEqual([account.id]);
    expect(p.replaceBlocked).toEqual([
      "its rows add up to USD 3,509,998.00, USD 2.00 short of its statement total of USD 3,510,000.00, and an update must match its statement total to the cent",
    ]);
    const storedBefore = ls.getItem(STORAGE_KEY);
    const stateBefore = JSON.stringify(t.st());
    const update = { [ws.accounts[0].id]: { kind: "update" as const, accountId: account.id } };
    expect(await t.saveStatementImport(ws, update)).toEqual({
      ok: false,
      why: "invalid",
      error: expect.stringMatching(/^Okafor Sweep Brokerage \(fictional\) can't replace saved holdings: .*USD 2\.00 short of its statement total of USD 3,510,000\.00/),
    });
    expect(t.st().applyStatementImport(ws, update).ok).toBe(false);
    // Nothing was written, in this tab or in storage; the saved sweep survives, and a reload.
    expect(JSON.stringify(t.st())).toBe(stateBefore);
    expect(ls.getItem(STORAGE_KEY)).toBe(storedBefore);
    expect(t.st().holdings.find((h) => h.id === sweep.id)).toEqual(sweep);
    const reloaded = await tab();
    expect(reloaded.st().holdings.find((h) => h.id === sweep.id)).toEqual(sweep);
    expect(reloaded.total()).toBe(3_500_000);

    // Adding it as a separate account stays possible: nothing saved is replaced.
    expect(await reloaded.saveStatementImport(ws, { [ws.accounts[0].id]: { kind: "add" } })).toEqual({ ok: true, added: 1, updated: 0 });
    expect(reloaded.st().holdings.find((h) => h.id === sweep.id)).toEqual(sweep);
  });

  it("control: the fully reconciled December statement updates the account, sweep included, through a reload", async () => {
    const { t, account, sweep } = await savedSweep();
    const ws = await t.statement([SWEEP_COMPLETE_LINES], "sweep-december.pdf");
    const [p] = t.planStatementImport(ws, t.st());
    expect(p.replaceBlocked).toEqual([]);
    expect(await t.saveStatementImport(ws, { [ws.accounts[0].id]: { kind: "update", accountId: account.id } })).toEqual({ ok: true, added: 0, updated: 1 });
    const check = (s: Tab) => {
      expect(s.st().accounts.map((a) => [a.id, a.asOf])).toEqual([[account.id, "2026-12-05"]]);
      expect(s.st().holdings.map((h) => [h.identifier?.value, h.nativeMarketValue])).toEqual([
        ["ALPHX", 2_010_000],
        ["BETAX", 1_499_998],
        ["SWEEP", 2],
      ]);
      expect(s.st().holdings.some((h) => h.id === sweep.id)).toBe(false);
      expect(s.total()).toBe(3_510_000);
    };
    check(t);
    check(await tab());
  });

  it("stays specific to cents totals: the same rows under a whole-dollar total keep the reader's rounding tolerance", async () => {
    const { t, account } = await savedSweep();
    const lines = SWEEP_MISSING_LINES.map((l) => (l.startsWith("Total Account Value") ? l.replace("3,510,000.00", "3,510,000") : l));
    const ws = await t.statement([lines], "sweep-december-whole-dollars.pdf");
    expect(ws.sourceDocument.extraction!.reconciliation).toMatchObject({ status: "matched", netWorthStated: 3_510_000 });
    expect(ws.sourceDocument.extraction!.reconciliation!.statedInCents).toBeUndefined();
    const [p] = t.planStatementImport(ws, t.st());
    expect(p.replaceBlocked).toEqual([]);
    expect(p.overlaps.map((o) => o.account.id)).toEqual([account.id]);
  });
});

describe("2. a document naming fewer accounts than it holds stops before saving", () => {
  for (const [label, pages, problem] of [
    ["declares two accounts, with two equal totals and no second header", DECLARED_TWO_EQUAL_PAGES, /it says it holds 2 accounts but names only one account/],
    ["has two equal totals, each closing a different group of rows, and no second header", UNDECLARED_TWO_EQUAL_PAGES, /it states 2 account totals, each closing a different group of rows, but names only one account/],
  ] as const) {
    it(`a document that ${label} is unattributable, in onboarding and the Import Center`, async () => {
      const t = await tab();
      const r = await t.read(pages as unknown as string[][], "okafor-two-equal.pdf");
      expect(r.accountAttribution).toEqual({ status: "unreliable", accounts: 2, problem: expect.stringMatching(problem) });
      expect(r.accountAttribution?.problem).toMatch(problem);

      blank(t);
      const ws = await t.statement(pages as unknown as string[][], "okafor-two-equal.pdf");
      expect(t.attributionProblem(ws)).toMatch(/Nothing was added: supply one account statement at a time\./);
      const storedBefore = ls.getItem(STORAGE_KEY);
      const stateBefore = JSON.stringify(t.st());
      // Statement-first onboarding: refused, nothing written.
      expect(await t.saveStatementImport(ws, {})).toEqual({ ok: false, why: "invalid", error: t.attributionProblem(ws) });
      // The Import Center's two store actions ignore it as well.
      t.st().addImportedToEngagement(ws);
      t.st().loadImportedEngagement(ws);
      expect(JSON.stringify(t.st())).toBe(stateBefore);
      expect(ls.getItem(STORAGE_KEY)).toBe(storedBefore);
      expect((await tab()).st().accounts).toEqual([]);
    });
  }

  it("control: one account whose header repeats on its second page reads as one account, matched to its one total", async () => {
    const t = await tab();
    const r = await t.read(REPEATED_HEADER_PAGES, "okafor-repeated-header.pdf");
    expect(r.accountAttribution).toBeUndefined();
    expect(r.accounts).toHaveLength(1);
    expect(r.accounts[0].holdings).toHaveLength(4);
    expect(r.reconciliation).toMatchObject({ status: "matched", netWorthStated: 1_000_000, netWorthExtracted: 1_000_000 });
    blank(t);
    expect(await t.saveStatementImport(await t.statement(REPEATED_HEADER_PAGES, "okafor-repeated-header.pdf"), {})).toEqual({ ok: true, added: 1, updated: 0 });
  });

  it("control: two clearly identified accounts with equal balances are imported as two accounts", async () => {
    const t = await tab();
    const r = await t.read(EQUAL_BALANCES_PAGES, "okafor-equal-balances.pdf");
    expect(r.accountAttribution).toEqual({ status: "separate", accounts: 2 });
    expect(r.accounts.map((a) => [a.accountName, a.accountNumberMasked, a.reconciliation?.status, a.reconciliation?.netWorthStated])).toEqual([
      ["Okafor Joint Brokerage (fictional)", "•••• 4417", "matched", 500_000],
      ["Daniel Okafor Rollover IRA (fictional)", "•••• 8823", "matched", 500_000],
    ]);
    blank(t);
    expect(await t.saveStatementImport(await t.statement(EQUAL_BALANCES_PAGES, "okafor-equal-balances.pdf"), {})).toEqual({ ok: true, added: 2, updated: 0 });
    expect(t.total()).toBe(1_000_000);
  });
});

describe("3. USD and CAD accounts are verified by currency, never summed", () => {
  const SUBTOTALS = [
    { currency: "CAD", stated: 150_000, extracted: 150_000 },
    { currency: "USD", stated: 3_454_135, extracted: 3_454_135 },
  ];

  it("each account reconciles with its own total; the document's reconciliation and completeness keep subtotals by currency", async () => {
    const t = await tab();
    const r = await t.read(USD_CAD_PAGES, "okafor-usd-cad.pdf");
    expect(r.accountAttribution).toEqual({ status: "separate", accounts: 2 });
    expect(r.accounts.map((a) => [a.accountNumberMasked, a.reconciliation?.status, a.reconciliation?.currency, a.reconciliation?.netWorthStated])).toEqual([
      ["•••• 4417", "matched", "USD", 3_454_135],
      ["•••• 3131", "matched", "CAD", 150_000],
    ]);
    // No sum of USD and CAD anywhere: the document's figures are by currency.
    expect(r.reconciliation).toMatchObject({ status: "matched", byCurrency: SUBTOTALS });
    expect(r.reconciliation?.netWorthStated).toBeUndefined();
    expect(r.reconciliation?.currency).toBeUndefined();
    expect(JSON.stringify(r.reconciliation)).not.toMatch(/3604135/);
    const c = t.completenessOf({ extraction: r });
    expect(c).toEqual({ status: "complete", unreadableRows: 0, byCurrency: SUBTOTALS });
  });

  it("saved: the completeness keeps its subtotals through a reload and a backup; the household total is converted to USD by the workspace's rates", async () => {
    const t = await tab();
    blank(t);
    const ws = await t.statement(USD_CAD_PAGES, "okafor-usd-cad.pdf");
    expect(t.attributionProblem(ws)).toBeNull();
    expect(await t.saveStatementImport(ws, {})).toEqual({ ok: true, added: 2, updated: 0 });
    expect(t.st().fxRates.filter((f) => f.base === "CAD" && f.quote === "USD").map((f) => f.rate)).toEqual([0.732]);
    const check = (s: Tab) => {
      expect(s.st().sourceDocuments.map((d) => d.importCompleteness)).toEqual([{ status: "complete", unreadableRows: 0, byCurrency: SUBTOTALS }]);
      expect(s.st().holdings.filter((h) => h.currency === "CAD").map((h) => h.nativeMarketValue)).toEqual([100_000, 50_000]);
      // The household valuation goes through the existing conversion: USD 3,454,135 + CAD 150,000 × 0.732.
      expect(s.total()).toBe(3_563_935);
      expect(s.st().client.proposalOutputCurrency).toBe("USD");
    };
    check(t);
    check(await tab());
    check(await throughBackup(await tab()));
  });

  it("a household total in USD alone over a CAD account is noted, not compared, and doesn't stop the import", async () => {
    const t = await tab();
    const r = await t.read(USD_CAD_USD_HOUSEHOLD_PAGES, "okafor-usd-cad-household.pdf");
    expect(r.accountAttribution).toEqual({ status: "separate", accounts: 2 });
    expect(r.reconciliation).toMatchObject({ status: "matched", byCurrency: SUBTOTALS });
    expect(r.warnings.map((w) => w.message)).toContainEqual(
      "The statement's household total (USD 3,564,000.00) covers accounts in CAD and USD, so it can't be compared without the statement's exchange rate. Each account is checked against its own total."
    );
  });
});

// The review of 46fa4f4 on #139 (docs/roadmap/STATEMENT_FIRST_ONBOARDING.md): printed precision is read from the
// number itself; a household total in another currency is kept apart in its own; only an explicit statement-level
// declaration counts as declaring accounts.
describe("4. a total's printed precision comes from the number itself", () => {
  async function savedSweep() {
    const t = await tab();
    blank(t);
    expect(await t.saveStatementImport(await t.statement([SWEEP_SAVED_LINES], "sweep-november.pdf"), {})).toEqual({ ok: true, added: 1, updated: 0 });
    return { t, account: t.st().accounts[0], sweep: t.st().holdings.find((h) => h.identifier?.value === "SWEEP")! };
  }

  for (const printed of ["USD 3,454,137.00", "3,454,137.00 USD"]) {
    it(`"${printed}" with the rows USD 2.00 short: Update is refused and the saved sweep survives the refusal and a reload`, async () => {
      const { t, account, sweep } = await savedSweep();
      const ws = await t.statement([sweepShortLines(printed)], "sweep-december.pdf");
      expect(ws.sourceDocument.extraction!.reconciliation).toMatchObject({ status: "matched", netWorthStated: 3_454_137, netWorthExtracted: 3_454_135, currency: "USD", statedInCents: true });
      const [p] = t.planStatementImport(ws, t.st());
      expect(p.overlaps.map((o) => o.account.id)).toEqual([account.id]);
      expect(p.replaceBlocked).toEqual([
        "its rows add up to USD 3,454,135.00, USD 2.00 short of its statement total of USD 3,454,137.00, and an update must match its statement total to the cent",
      ]);
      const storedBefore = ls.getItem(STORAGE_KEY);
      const stateBefore = JSON.stringify(t.st());
      expect(await t.saveStatementImport(ws, { [ws.accounts[0].id]: { kind: "update", accountId: account.id } })).toMatchObject({ ok: false, why: "invalid" });
      expect(JSON.stringify(t.st())).toBe(stateBefore);
      expect(ls.getItem(STORAGE_KEY)).toBe(storedBefore);
      const reloaded = await tab();
      expect(reloaded.st().holdings.find((h) => h.id === sweep.id)).toEqual(sweep);
      expect(reloaded.total()).toBe(3_500_000);
    });
  }

  for (const printed of ["USD 3,454,137", "3,454,137 USD"]) {
    it(`control: whole dollars ("${printed}") keep the reader's rounding tolerance, so Update stays available`, async () => {
      const { t } = await savedSweep();
      const ws = await t.statement([sweepShortLines(printed)], "sweep-december-whole-dollars.pdf");
      expect(ws.sourceDocument.extraction!.reconciliation).toMatchObject({ status: "matched", netWorthStated: 3_454_137 });
      expect(ws.sourceDocument.extraction!.reconciliation!.statedInCents).toBeUndefined();
      expect(t.planStatementImport(ws, t.st())[0].replaceBlocked).toEqual([]);
    });
  }

  it("control: the full statement printed as \"3,454,137.00 USD\" updates the account, sweep included", async () => {
    const { t, account } = await savedSweep();
    const ws = await t.statement([SWEEP_FULL_SUFFIX_LINES], "sweep-december.pdf");
    expect(ws.sourceDocument.extraction!.reconciliation).toMatchObject({ statedInCents: true, netWorthStated: 3_454_137, netWorthExtracted: 3_454_137 });
    expect(await t.saveStatementImport(ws, { [ws.accounts[0].id]: { kind: "update", accountId: account.id } })).toEqual({ ok: true, added: 0, updated: 1 });
    const reloaded = await tab();
    expect(reloaded.st().holdings.map((h) => [h.identifier?.value, h.nativeMarketValue])).toEqual([
      ["ALPHX", 1_954_137],
      ["BETAX", 1_499_998],
      ["SWEEP", 2],
    ]);
  });
});

describe("5. USD accounts with a household total printed in CAD keep each figure in its own currency", () => {
  const HOUSEHOLD = { amount: 5_490_621.58, currency: "CAD" };
  const SAVED = { status: "complete", stated: 4_019_135, extracted: 4_019_135, currency: "USD", unreadableRows: 0, uncomparedHouseholdTotal: HOUSEHOLD };

  it("the review: the verified USD account sum is the stated total; the CAD household total is kept apart and explained", async () => {
    const t = await tab();
    const r = await t.read(OKAFOR_CAD_HOUSEHOLD_PAGES, "okafor-cad-household.pdf");
    expect(r.accountAttribution).toEqual({ status: "separate", accounts: 2 });
    expect(r.reconciliation).toMatchObject({ status: "matched", netWorthStated: 4_019_135, assetsStated: 4_019_135, netWorthExtracted: 4_019_135, currency: "USD", uncomparedHouseholdTotal: HOUSEHOLD });
    // The CAD figure is never labelled USD.
    expect(r.reconciliation?.netWorthStated).not.toBe(5_490_621.58);
    expect(r.warnings.map((w) => w.message)).toContainEqual(
      "The statement's household total (CAD 5,490,621.58) is in CAD and its accounts are in USD, so the two can't be compared without the statement's exchange rate. Each account is checked against its own total; together they come to USD 4,019,135.00."
    );
    expect(t.completenessOf({ extraction: r })).toEqual(SAVED);
  });

  it("the saved record keeps both through a reload and a backup restore; the household value is the existing USD valuation", async () => {
    const t = await tab();
    blank(t);
    expect(await t.saveStatementImport(await t.statement(OKAFOR_CAD_HOUSEHOLD_PAGES, "okafor-cad-household.pdf"), {})).toEqual({ ok: true, added: 2, updated: 0 });
    const check = (s: Tab) => {
      const [d] = s.st().sourceDocuments;
      expect(d.importCompleteness).toEqual(SAVED);
      expect(d.extraction?.reconciliation).toMatchObject({ netWorthStated: 4_019_135, currency: "USD", uncomparedHouseholdTotal: HOUSEHOLD });
      expect(s.total()).toBe(4_019_135);
    };
    check(t);
    check(await tab());
    check(await throughBackup(await tab()));
  });

  it("accounts in several currencies record the uncompared household total beside their subtotals", async () => {
    const t = await tab();
    const r = await t.read(USD_CAD_USD_HOUSEHOLD_PAGES, "okafor-usd-cad-household.pdf");
    expect(r.reconciliation).toMatchObject({ byCurrency: [{ currency: "CAD" }, { currency: "USD" }], uncomparedHouseholdTotal: { amount: 3_564_000, currency: "USD" } });
    expect(t.completenessOf({ extraction: r })).toMatchObject({ status: "complete", uncomparedHouseholdTotal: { amount: 3_564_000, currency: "USD" } });
  });
});

describe("6. only an explicit statement-level declaration declares accounts", () => {
  it("a single-account statement whose footer mentions consolidating two accounts saves, in onboarding and the Import Center", async () => {
    const t = await tab();
    const r = await t.read([OKAFOR_BROKERAGE_FOOTER_GUIDE_LINES], "okafor-brokerage-footer.pdf");
    expect(r.accountAttribution).toBeUndefined();
    expect(r.accounts).toHaveLength(1);
    expect(r.reconciliation).toMatchObject({ status: "matched", netWorthStated: 3_454_135 });
    blank(t);
    const ws = await t.statement([OKAFOR_BROKERAGE_FOOTER_GUIDE_LINES], "okafor-brokerage-footer.pdf");
    expect(t.attributionProblem(ws)).toBeNull();
    expect(await t.saveStatementImport(ws, {})).toEqual({ ok: true, added: 1, updated: 0 });
    expect((await tab()).total()).toBe(3_454_135);
    // The Import Center's store action adds it too.
    const ic = await tab();
    ic.st().startNewClient();
    ic.st().addImportedToEngagement(await ic.statement([OKAFOR_BROKERAGE_FOOTER_GUIDE_LINES], "okafor-brokerage-footer.pdf"));
    expect(ic.st().accounts).toHaveLength(1);
    expect(ic.total()).toBe(3_454_135);
  });

  for (const [label, pages] of [
    ["\"Consolidated statement: 2 accounts\"", DECLARED_TWO_EQUAL_PAGES],
    ["\"This statement covers two accounts.\"", DECLARED_COVERS_TWO_PAGES],
  ] as const) {
    it(`control: ${label} with a missing second header still stops, in onboarding and the Import Center`, async () => {
      const t = await tab();
      blank(t);
      const ws = await t.statement(pages as unknown as string[][], "okafor-declared.pdf");
      expect(ws.sourceDocument.extraction!.accountAttribution).toMatchObject({ status: "unreliable", problem: "it says it holds 2 accounts but names only one account" });
      const storedBefore = ls.getItem(STORAGE_KEY);
      expect(await t.saveStatementImport(ws, {})).toMatchObject({ ok: false, why: "invalid" });
      t.st().addImportedToEngagement(ws);
      t.st().loadImportedEngagement(ws);
      expect(ls.getItem(STORAGE_KEY)).toBe(storedBefore);
      expect(t.st().accounts).toEqual([]);
    });
  }
});

describe("7. a total printed more than once: any cents occurrence requires a cents match, in either page order", () => {
  async function savedSweep() {
    const t = await tab();
    blank(t);
    expect(await t.saveStatementImport(await t.statement([SWEEP_SAVED_LINES], "sweep-november.pdf"), {})).toEqual({ ok: true, added: 1, updated: 0 });
    return { t, account: t.st().accounts[0], sweep: t.st().holdings.find((h) => h.identifier?.value === "SWEEP")! };
  }
  // The rows page prints its total in whole dollars, the summary page in cents; reversing the pages reverses which
  // occurrence comes last.
  const ORDERS = [
    ["whole dollars first, cents last", "rows page first", (rows: string[], summary: string[]) => [rows, summary]],
    ["cents first, whole dollars last", "summary page first", (rows: string[], summary: string[]) => [summary, rows]],
  ] as const;

  for (const [order, pageOrder, pagesOf] of ORDERS) {
    it(`the $2-short sweep statement, ${order}: Update is refused through the save path and the saved sweep survives a reload`, async () => {
      const { t, account, sweep } = await savedSweep();
      const ws = await t.statement(pagesOf(sweepShortLines("USD 3,454,137"), sweepSummaryPage("USD 3,454,137.00")), "sweep-december-total-twice.pdf");
      expect(ws.accounts).toHaveLength(1);
      expect(ws.sourceDocument.extraction!.reconciliation).toMatchObject({ status: "matched", netWorthStated: 3_454_137, netWorthExtracted: 3_454_135, currency: "USD", statedInCents: true });
      const [p] = t.planStatementImport(ws, t.st());
      expect(p.overlaps.map((o) => o.account.id)).toEqual([account.id]);
      expect(p.replaceBlocked).toEqual([
        "its rows add up to USD 3,454,135.00, USD 2.00 short of its statement total of USD 3,454,137.00, and an update must match its statement total to the cent",
      ]);
      const storedBefore = ls.getItem(STORAGE_KEY);
      const stateBefore = JSON.stringify(t.st());
      expect(await t.saveStatementImport(ws, { [ws.accounts[0].id]: { kind: "update", accountId: account.id } })).toMatchObject({ ok: false, why: "invalid" });
      expect(JSON.stringify(t.st())).toBe(stateBefore);
      expect(ls.getItem(STORAGE_KEY)).toBe(storedBefore);
      const reloaded = await tab();
      expect(reloaded.st().holdings.find((h) => h.id === sweep.id)).toEqual(sweep);
      expect(reloaded.total()).toBe(3_500_000);
    });

    it(`control, ${order}: the fully reconciled statement with its total printed both ways updates the account, sweep included`, async () => {
      const { t, account } = await savedSweep();
      const ws = await t.statement(pagesOf(sweepFullLines("USD 3,454,137"), sweepSummaryPage("USD 3,454,137.00")), "sweep-december-total-twice.pdf");
      expect(ws.sourceDocument.extraction!.reconciliation).toMatchObject({ status: "matched", netWorthStated: 3_454_137, netWorthExtracted: 3_454_137, statedInCents: true });
      expect(await t.saveStatementImport(ws, { [ws.accounts[0].id]: { kind: "update", accountId: account.id } })).toEqual({ ok: true, added: 0, updated: 1 });
      const reloaded = await tab();
      expect(reloaded.st().holdings.map((h) => [h.identifier?.value, h.nativeMarketValue])).toEqual([
        ["ALPHX", 1_954_137],
        ["BETAX", 1_499_998],
        ["SWEEP", 2],
      ]);
      expect(reloaded.total()).toBe(3_454_137);
    });

    it(`control, ${pageOrder}: whole dollars in every occurrence keep the reader's rounding tolerance`, async () => {
      const { t } = await savedSweep();
      const ws = await t.statement(pagesOf(sweepShortLines("USD 3,454,137"), sweepSummaryPage("3,454,137 USD")), "sweep-december-whole-dollars-twice.pdf");
      expect(ws.sourceDocument.extraction!.reconciliation).toMatchObject({ status: "matched", netWorthStated: 3_454_137 });
      expect(ws.sourceDocument.extraction!.reconciliation!.statedInCents).toBeUndefined();
      expect(t.planStatementImport(ws, t.st())[0].replaceBlocked).toEqual([]);
    });

    it(`control, ${pageOrder}: two different totals still stop the document before saving`, async () => {
      const t = await tab();
      blank(t);
      const r = await t.read(pagesOf(sweepShortLines("USD 3,454,137"), sweepSummaryPage("USD 3,454,139.00")), "sweep-december-two-totals.pdf");
      expect(r.ok && r.warnings.some((w) => w.severity === "critical" && /states 2 different account totals/.test(w.message))).toBe(true);
      const storedBefore = ls.getItem(STORAGE_KEY);
      const ws = await t.statement(pagesOf(sweepShortLines("USD 3,454,137"), sweepSummaryPage("USD 3,454,139.00")), "sweep-december-two-totals.pdf");
      expect(await t.saveStatementImport(ws, {})).toMatchObject({ ok: false });
      expect(ls.getItem(STORAGE_KEY)).toBe(storedBefore);
      expect(t.st().accounts).toEqual([]);
    });
  }
});

describe("8. repeated account totals: one rule for currency and precision, whatever the page order", () => {
  async function savedSweep() {
    const t = await tab();
    blank(t);
    expect(await t.saveStatementImport(await t.statement([SWEEP_SAVED_LINES], "sweep-november.pdf"), {})).toEqual({ ok: true, added: 1, updated: 0 });
    return { t, account: t.st().accounts[0], sweep: t.st().holdings.find((h) => h.identifier?.value === "SWEEP")! };
  }
  /** Update is refused through the normal save path: nothing changes, and the saved sweep survives a reload. */
  async function refused(t: Tab, ws: Awaited<ReturnType<Tab["statement"]>>, accountId: string, sweep: { id: string }, blockers: string[]) {
    const [p] = t.planStatementImport(ws, t.st());
    expect(p.overlaps.map((o) => o.account.id)).toEqual([accountId]);
    expect(p.replaceBlocked).toEqual(blockers);
    const storedBefore = ls.getItem(STORAGE_KEY);
    const stateBefore = JSON.stringify(t.st());
    expect(await t.saveStatementImport(ws, { [ws.accounts[0].id]: { kind: "update", accountId } })).toMatchObject({ ok: false, why: "invalid" });
    expect(JSON.stringify(t.st())).toBe(stateBefore);
    expect(ls.getItem(STORAGE_KEY)).toBe(storedBefore);
    const reloaded = await tab();
    expect(reloaded.st().holdings.find((h) => h.id === sweep.id)).toEqual(sweep);
    expect(reloaded.total()).toBe(3_500_000);
  }
  const ORDERS = [
    ["rows page first", (rows: string[], summary: string[]) => [rows, summary]],
    ["summary page first", (rows: string[], summary: string[]) => [summary, rows]],
  ] as const;

  for (const [order, pagesOf] of ORDERS) {
    it(`USD and CAD account totals, ${order}: Update is refused, naming the two currencies`, async () => {
      const { t, account, sweep } = await savedSweep();
      const ws = await t.statement(pagesOf(sweepShortLines("USD 3,454,137"), sweepSummaryPage("CAD 3,454,137.00")), "sweep-december-usd-cad.pdf");
      const x = ws.sourceDocument.extraction!;
      expect(x.reconciliation).toMatchObject({ status: "unavailable", currencyProblem: { kind: "conflict", currencies: ["CAD", "USD"] } });
      expect(x.warnings.map((w) => w.message)).toContain(
        "The statement prints this account's total in different currencies (CAD 3,454,137.00 and USD 3,454,137.00), so it can't be checked against the holdings."
      );
      await refused(t, ws, account.id, sweep, ["its account total is printed in different currencies (CAD and USD), so its rows can't be checked against it"]);
    });

    it(`a USD total and an unlabelled 3,454,137.00, ${order}: the cents are kept in USD, so the $2-short statement is refused`, async () => {
      const { t, account, sweep } = await savedSweep();
      const ws = await t.statement(pagesOf(sweepShortLines("USD 3,454,137"), sweepSummaryPage("3,454,137.00")), "sweep-december-unlabelled.pdf");
      expect(ws.sourceDocument.extraction!.reconciliation).toMatchObject({ status: "matched", netWorthStated: 3_454_137, netWorthExtracted: 3_454_135, currency: "USD", statedInCents: true });
      expect(ws.sourceDocument.extraction!.reconciliation!.currencyProblem).toBeUndefined();
      await refused(t, ws, account.id, sweep, [
        "its rows add up to USD 3,454,135.00, USD 2.00 short of its statement total of USD 3,454,137.00, and an update must match its statement total to the cent",
      ]);
    });

    it(`unlabelled totals over USD and CAD holdings, ${order}: the currency can't be established, so Update is refused`, async () => {
      const { t, account, sweep } = await savedSweep();
      const ws = await t.statement(pagesOf(sweepMixedCurrencyLines("3,454,137"), sweepSummaryPage("3,454,137.00")), "sweep-december-no-currency.pdf");
      expect(ws.sourceDocument.extraction!.reconciliation).toMatchObject({ status: "unavailable", currencyProblem: { kind: "unknown", holdingCurrencies: ["CAD", "USD"] } });
      await refused(t, ws, account.id, sweep, [
        "its account total doesn't state a currency and its holdings are in several currencies (CAD, USD), so its rows can't be checked against it",
      ]);
    });

    it(`control, ${order}: the fully reconciled statement with a USD and an unlabelled total updates the account, sweep included`, async () => {
      const { t, account } = await savedSweep();
      const ws = await t.statement(pagesOf(sweepFullLines("USD 3,454,137"), sweepSummaryPage("3,454,137.00")), "sweep-december-unlabelled.pdf");
      expect(ws.sourceDocument.extraction!.reconciliation).toMatchObject({ status: "matched", netWorthStated: 3_454_137, netWorthExtracted: 3_454_137, currency: "USD", statedInCents: true });
      expect(await t.saveStatementImport(ws, { [ws.accounts[0].id]: { kind: "update", accountId: account.id } })).toEqual({ ok: true, added: 0, updated: 1 });
      const reloaded = await tab();
      expect(reloaded.st().holdings.map((h) => [h.identifier?.value, h.nativeMarketValue])).toEqual([
        ["ALPHX", 1_954_137],
        ["BETAX", 1_499_998],
        ["SWEEP", 2],
      ]);
      expect(reloaded.total()).toBe(3_454_137);
    });

    it(`control, ${order}: a USD total and an unlabelled one, both in whole dollars, keep the reader's rounding tolerance`, async () => {
      const { t } = await savedSweep();
      const ws = await t.statement(pagesOf(sweepShortLines("USD 3,454,137"), sweepSummaryPage("3,454,137")), "sweep-december-whole-dollars.pdf");
      expect(ws.sourceDocument.extraction!.reconciliation).toMatchObject({ status: "matched", netWorthStated: 3_454_137, currency: "USD" });
      expect(ws.sourceDocument.extraction!.reconciliation!.statedInCents).toBeUndefined();
      expect(t.planStatementImport(ws, t.st())[0].replaceBlocked).toEqual([]);
    });

    it(`control, ${order}: a household reporting total in CAD stays on its own path; the USD account total decides`, async () => {
      const { t, account } = await savedSweep();
      const ws = await t.statement(pagesOf(sweepFullLines("USD 3,454,137.00"), sweepSummaryWithHouseholdPage("USD 3,454,137.00", "CAD 4,700,000.00")), "sweep-december-household.pdf");
      expect(ws.accounts).toHaveLength(1);
      expect(ws.sourceDocument.extraction!.reconciliation).toMatchObject({ status: "matched", netWorthStated: 3_454_137, currency: "USD", statedInCents: true });
      expect(ws.sourceDocument.extraction!.reconciliation!.currencyProblem).toBeUndefined();
      expect(await t.saveStatementImport(ws, { [ws.accounts[0].id]: { kind: "update", accountId: account.id } })).toEqual({ ok: true, added: 0, updated: 1 });
    });
  }

  it("saved: a USD/CAD statement added as a separate account keeps its currency problem through a backup export, restore and reload", async () => {
    const { t } = await savedSweep();
    const ws = await t.statement([sweepShortLines("USD 3,454,137"), sweepSummaryPage("CAD 3,454,137.00")], "sweep-december-usd-cad.pdf");
    expect(await t.saveStatementImport(ws, { [ws.accounts[0].id]: { kind: "add" } })).toEqual({ ok: true, added: 1, updated: 0 });
    const restored = await throughBackup(await tab());
    const doc = restored.st().sourceDocuments.find((d) => d.fileName === "sweep-december-usd-cad.pdf")!;
    expect(doc.extraction!.reconciliation).toMatchObject({ status: "unavailable", currencyProblem: { kind: "conflict", currencies: ["CAD", "USD"] } });
  });
});

describe("9. #140: one explanation of each existing decision, at review and once saved", () => {
  const ORDERS = [
    ["rows page first", (rows: string[], summary: string[]) => [rows, summary]],
    ["summary page first", (rows: string[], summary: string[]) => [summary, rows]],
  ] as const;
  const text = (html: string) =>
    html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&ldquo;|&rdquo;|\u201c|\u201d/g, '"').replace(/\s+/g, " ");
  async function render(el: (React: typeof import("react")) => import("react").ReactElement) {
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    return text(renderToStaticMarkup(el(React)));
  }
  async function savedSweep() {
    const t = await tab();
    blank(t);
    expect(await t.saveStatementImport(await t.statement([SWEEP_SAVED_LINES], "sweep-november.pdf"), {})).toEqual({ ok: true, added: 1, updated: 0 });
    return { t, account: t.st().accounts[0], sweep: t.st().holdings.find((h) => h.identifier?.value === "SWEEP")! };
  }
  const SHORT = "add up to USD 3,454,135.00, USD 2.00 short of";

  for (const [order, pagesOf] of ORDERS) {
    it(`the USD 2.00 shortfall, ${order}: the same figures in the badge, the account row, the Update warning and the refusal; Update still refused`, async () => {
      const { t, account, sweep } = await savedSweep();
      const ws = await t.statement(pagesOf(sweepShortLines("USD 3,454,137"), sweepSummaryPage("USD 3,454,137.00")), "sweep-december-total-twice.pdf");
      const x = ws.sourceDocument.extraction!;
      const { ImportResult, ReconciliationBadge } = await import("@/components/import/PdfImport");
      const { UpdateBlocked } = await import("@/components/onboarding/StatementCommit");

      // The badge: neutral, never "Matches", with the currency and the amount short.
      const badge = await render((R) => R.createElement(ReconciliationBadge, { rec: x.reconciliation, lines: 2, statement: true }));
      expect(badge).toContain("Not an exact match. 2 rows add up to USD 3,454,135.00, USD 2.00 short of the statement total of USD 3,454,137.00.");
      expect(badge).not.toContain("Matches the statement's total");
      // #141 review: no cause is attributed; an account total's tolerance is relative, not per-row rounding.
      expect(badge).not.toMatch(/rounding/i);
      // The account row says the same, in the same words.
      const review = await render((R) => R.createElement(ImportResult, { result: x, fileName: "sweep-december-total-twice.pdf", review: {}, onReview: () => undefined }));
      expect(review).toContain("statement total $3,454,137.00 · USD 2.00 short of the statement total");
      expect(review).not.toMatch(/rounding/i);
      expect(review).not.toContain("Matches the statement's total");

      // The existing decision: Update is blocked by the cents rule alone; one warning says so, with the same figures.
      const [p] = t.planStatementImport(ws, t.st());
      expect(p.blockedBy).toEqual({ kind: "cents", stated: 3_454_137, extracted: 3_454_135, currency: "USD" });
      const warning = await render((R) => R.createElement(UpdateBlocked, { plan: p }));
      expect(warning).toBe(
        " Update isn't available: the rows add up to USD 3,454,135.00, USD 2.00 short of the statement total of USD 3,454,137.00. An update replaces saved positions, so it must match its statement total to the cent. Okafor Sweep Brokerage (fictional)'s saved positions are kept. "
      );
      expect(warning).not.toContain("wasn't read completely");
      // No prompt to add a second account when Update isn't available.
      const none = t.decisionProblem([p], {})!;
      expect(none).toBe(
        "Okafor Sweep Brokerage (fictional) may already be in this household as Okafor Sweep Brokerage (fictional), and Update isn't available for this statement. Cancel keeps Okafor Sweep Brokerage (fictional) as saved."
      );
      expect(none).not.toMatch(/separate account/);

      // The store's refusal: same figures, same words; nothing written; the sweep survives a reload.
      const storedBefore = ls.getItem(STORAGE_KEY);
      const r = await t.saveStatementImport(ws, { [ws.accounts[0].id]: { kind: "update", accountId: account.id } });
      expect(r).toMatchObject({ ok: false, why: "invalid" });
      expect(r.ok ? "" : r.error).toContain(`its rows ${SHORT} its statement total of USD 3,454,137.00`);
      for (const said of [badge, warning]) expect(said).toContain(SHORT);
      expect(ls.getItem(STORAGE_KEY)).toBe(storedBefore);
      const reloaded = await tab();
      expect(reloaded.st().holdings.find((h) => h.id === sweep.id)).toEqual(sweep);
      expect(reloaded.total()).toBe(3_500_000);
    });

    it(`control, ${order}: an exact match says "Matches the statement's total" and updates`, async () => {
      const { t, account } = await savedSweep();
      const ws = await t.statement(pagesOf(sweepFullLines("USD 3,454,137"), sweepSummaryPage("USD 3,454,137.00")), "sweep-december-total-twice.pdf");
      const { ReconciliationBadge } = await import("@/components/import/PdfImport");
      const badge = await render((R) => R.createElement(ReconciliationBadge, { rec: ws.sourceDocument.extraction!.reconciliation, lines: 3, statement: true }));
      expect(badge).toContain("Matches the statement's total. 3 rows add up to $3,454,137.00, the total the statement states.");
      expect(t.planStatementImport(ws, t.st())[0]).toMatchObject({ replaceBlocked: [] });
      expect(t.planStatementImport(ws, t.st())[0].blockedBy).toBeUndefined();
      expect(await t.saveStatementImport(ws, { [ws.accounts[0].id]: { kind: "update", accountId: account.id } })).toEqual({ ok: true, added: 0, updated: 1 });
      expect((await tab()).total()).toBe(3_454_137);
    });

    it(`control, ${order}: whole dollars only keep Update available, as before; the badge is neutral, not "Matches"`, async () => {
      const { t, account } = await savedSweep();
      const ws = await t.statement(pagesOf(sweepShortLines("USD 3,454,137"), sweepSummaryPage("3,454,137 USD")), "sweep-december-whole-dollars-twice.pdf");
      const [p] = t.planStatementImport(ws, t.st());
      expect(p.replaceBlocked).toEqual([]);
      expect(p.blockedBy).toBeUndefined();
      expect(t.decisionProblem([p], {})).toMatch(/Choose whether to update it or add a separate account\.$/);
      const { ReconciliationBadge } = await import("@/components/import/PdfImport");
      const badge = await render((R) => R.createElement(ReconciliationBadge, { rec: ws.sourceDocument.extraction!.reconciliation, lines: 2, statement: true }));
      expect(badge).toContain("Not an exact match. 2 rows add up to USD 3,454,135.00, USD 2.00 short of the statement total of USD 3,454,137.00.");
      expect(await t.saveStatementImport(ws, { [ws.accounts[0].id]: { kind: "update", accountId: account.id } })).toEqual({ ok: true, added: 0, updated: 1 });
    });
  }

  const SAVED = [
    {
      name: "USD and CAD account totals",
      pages: () => [sweepShortLines("USD 3,454,137"), sweepSummaryPage("CAD 3,454,137.00")],
      problem: { kind: "conflict", currencies: ["CAD", "USD"] },
      line: "its account total is printed in different currencies (CAD and USD), so the import can't be checked against it and its completeness is unknown",
    },
    {
      name: "unlabelled totals over USD and CAD holdings",
      pages: () => [sweepMixedCurrencyLines("3,454,137"), sweepSummaryPage("3,454,137.00")],
      problem: { kind: "unknown", holdingCurrencies: ["CAD", "USD"] },
      line: "its account total doesn't state a currency and its holdings are in several currencies (CAD, USD), so the import can't be checked against it and its completeness is unknown",
    },
  ] as const;
  for (const s of SAVED) {
    for (const [order, pagesOf] of ORDERS) {
      it(`saved: ${s.name}, ${order}: Still open, readiness, the Copilot and the connector explain it, through a reload and a backup restore`, async () => {
        const t = await tab();
        blank(t);
        const file = "sweep-december-currency.pdf";
        const [rows, summary] = s.pages();
        const ws = await t.statement(pagesOf(rows, summary), file);
        // At review: Still open says the same thing as it will once saved.
        const { ImportResult } = await import("@/components/import/PdfImport");
        const review = await render((R) => R.createElement(ImportResult, { result: ws.sourceDocument.extraction!, fileName: file, review: {}, onReview: () => undefined }));
        expect(review).toContain(`Blocks the final PDF ("Imported documents fully accounted for"): ${file}: ${s.line}.`);
        expect(review).not.toContain("no stated total");
        // Said once: the reader's own warning isn't repeated under the badge.
        expect(review.match(/so the rows can't be checked against it/g)).toHaveLength(1);
        expect(review).not.toContain("can't be checked against the holdings");
        expect(await t.saveStatementImport(ws, {})).toEqual({ ok: true, added: 1, updated: 0 });

        const explained = async (u: Tab) => {
          const doc = u.st().sourceDocuments.find((d) => d.fileName === file)!;
          expect(doc.importCompleteness).toMatchObject({ status: "unknown", reason: "no_stated_total", currencyProblem: s.problem });
          const { evaluateWorkspaceReadiness } = await import("@/engines/complianceEngine");
          const { copilotSnapshot } = await import("@/copilot/request");
          const { connectorShare } = await import("@/copilot/connectorInputs");
          const want = `${file}: ${s.line}`;
          expect(u.importIssues(u.st().sourceDocuments, u.st().holdings).map(u.describeImportIssue)).toEqual([want]);
          // Readiness, in the browser and on the projection the final-PDF route receives: still blocked, now explained.
          for (const sourceDocuments of [u.st().sourceDocuments, u.st().sourceDocuments.map(u.forReadiness)]) {
            const check = evaluateWorkspaceReadiness({ ...u.st(), sourceDocuments, now: NOW }).find((c) => c.code === "imports_complete")!;
            expect(check).toMatchObject({ passed: false, detail: want });
          }
          // Stratovell AI's snapshot, and the connector's share: currency codes only, the file name still replaced.
          const snap = copilotSnapshot(u.st());
          expect(u.importIssues(snap.sourceDocuments!, snap.holdings).map(u.describeImportIssue)).toEqual([want]);
          const shared = connectorShare(snap, { salt: "s".repeat(32) }).inputs.sourceDocuments!;
          expect(shared).toEqual([expect.objectContaining({ fileName: "Statement 1", importCompleteness: expect.objectContaining({ currencyProblem: s.problem }) })]);
          expect(JSON.stringify(shared)).not.toContain(file);
          expect(u.importIssues(shared, snap.holdings.map((h) => ({ ...h, sourceTrace: { ...h.sourceTrace!, sourceDocumentId: shared[0].id } }))).map(u.describeImportIssue)).toEqual([`Statement 1: ${s.line}`]);
          // The Recommendations preview of an action on one of its holdings quotes the same explanation.
          const { previewRecommendation } = await import("@/engines/recommendationPreview");
          const { newRecommendation } = await import("@/engines/recommendationAmounts");
          const { normalizeHoldings } = await import("@/engines/normalizationEngine");
          const h = u.st().holdings[0];
          const rec = { ...newRecommendation("USD"), id: "rec_fictional", title: "Fictional trim", type: "rebalance" as const, relatedHoldingId: h.id, relatedAccountId: h.accountId, actionAmount: -1_000, actionAmountUnit: "amount" as const };
          const card = previewRecommendation({
            rec,
            holdings: normalizeHoldings(u.st().holdings, u.st().fxRates, "USD"),
            recommendations: [],
            accounts: u.st().accounts,
            fx: { reportingCurrency: "USD", rates: u.st().fxRates },
            sourceDocuments: u.st().sourceDocuments,
          });
          expect(card.warnings.find((w) => w.kind === "incomplete_import")?.message).toContain(`(${want})`);
        };
        await explained(await tab());
        await explained(await throughBackup(await tab()));
      });
    }
  }

  // #141 review: statements saved by released #139 stored the completeness without the reason, and the reason on the
  // extraction's reconciliation (in the workspace and in v11 backups). The explanation is read from it.
  const as139 = (t: Tab, file: string) =>
    t.st().sourceDocuments.map((d) => {
      if (d.fileName !== file) return d;
      const { currencyProblem: _drop, ...stored } = d.importCompleteness!;
      void _drop;
      return { ...d, importCompleteness: stored };
    });
  for (const s of SAVED) {
    it(`#139 records: ${s.name}, saved without the reason on its completeness: explained from its saved reconciliation, through a reload and a backup restore without reimporting`, async () => {
      const t = await tab();
      blank(t);
      const file = "sweep-december-currency.pdf";
      const [rows, summary] = s.pages();
      expect(await t.saveStatementImport(await t.statement([rows, summary], file), {})).toEqual({ ok: true, added: 1, updated: 0 });
      // Stored as #139 stored it: the completeness without the reason, the reconciliation with it.
      t.useAtlasStore.setState({ sourceDocuments: as139(t, file) });
      const stored = t.st().sourceDocuments.find((d) => d.fileName === file)!;
      expect(stored.importCompleteness).not.toHaveProperty("currencyProblem");
      expect(stored.extraction!.reconciliation).toMatchObject({ status: "unavailable", currencyProblem: s.problem });
      const storedText = JSON.stringify(stored.importCompleteness);

      const explained = async (u: Tab) => {
        const doc = u.st().sourceDocuments.find((d) => d.fileName === file)!;
        // Nothing is written back: the stored decision and figures are kept as saved.
        expect(JSON.stringify(doc.importCompleteness)).toBe(storedText);
        expect(u.recordedCompleteness(doc)).toEqual({ ...doc.importCompleteness, currencyProblem: s.problem });
        const want = `${file}: ${s.line}`;
        expect(u.importIssues(u.st().sourceDocuments, u.st().holdings).map(u.describeImportIssue)).toEqual([want]);
        const { evaluateWorkspaceReadiness } = await import("@/engines/complianceEngine");
        const { copilotSnapshot } = await import("@/copilot/request");
        const { connectorShare } = await import("@/copilot/connectorInputs");
        // Readiness, in the browser and on the final-PDF route's projection: still blocked, now explained.
        for (const sourceDocuments of [u.st().sourceDocuments, u.st().sourceDocuments.map(u.forReadiness)]) {
          const check = evaluateWorkspaceReadiness({ ...u.st(), sourceDocuments, now: NOW }).find((c) => c.code === "imports_complete")!;
          expect(check).toMatchObject({ passed: false, detail: want });
        }
        // Claude's privacy-filtered projection: currency codes only, the file name replaced.
        const snap = copilotSnapshot(u.st());
        expect(u.importIssues(snap.sourceDocuments!, snap.holdings).map(u.describeImportIssue)).toEqual([want]);
        expect(JSON.stringify(snap.sourceDocuments)).not.toContain('"extraction"');
        const shared = connectorShare(snap, { salt: "s".repeat(32) }).inputs.sourceDocuments!;
        expect(shared).toEqual([expect.objectContaining({ fileName: "Statement 1", importCompleteness: expect.objectContaining({ status: "unknown", currencyProblem: s.problem }) })]);
        expect(JSON.stringify(shared)).not.toContain(file);
        // The connector reads it from the live workspace too (not only from the projection).
        expect(connectorShare(u.st(), { salt: "s".repeat(32) }).inputs.sourceDocuments).toEqual(shared);
      };
      await explained(await tab());
      await explained(await throughBackup(await tab()));
    });
  }

  it("#139 records: a genuine no-total statement keeps the existing line (no reason on either record)", async () => {
    const t = await tab();
    blank(t);
    const file = "sweep-december-no-total.pdf";
    expect(await t.saveStatementImport(await t.statement([SWEEP_SAVED_LINES.filter((l) => !l.startsWith("Total Account Value"))], file), {})).toEqual({ ok: true, added: 1, updated: 0 });
    const doc = t.st().sourceDocuments.find((d) => d.fileName === file)!;
    expect(doc.importCompleteness).toMatchObject({ status: "unknown", reason: "no_stated_total" });
    expect(doc.importCompleteness).not.toHaveProperty("currencyProblem");
    expect(doc.extraction!.reconciliation?.currencyProblem).toBeUndefined();
    const generic = [`${file}: no stated total to check the import against, so completeness is unknown`];
    for (const u of [await tab(), await throughBackup(await tab())]) {
      expect(u.importIssues(u.st().sourceDocuments, u.st().holdings).map(u.describeImportIssue)).toEqual(generic);
      expect(u.forReadiness(u.st().sourceDocuments[0]).importCompleteness).not.toHaveProperty("currencyProblem");
    }
  });

  it("#139 records: the reason is read only for an unknown no-total completeness; a stored decision is never changed", async () => {
    const t = await tab();
    const problem = { kind: "conflict", currencies: ["CAD", "USD"] } as const;
    const doc = (importCompleteness: object, accounts?: object[]) =>
      ({ id: "sd_fictional", fileName: "fictional.pdf", sourceType: "pdf_text", uploadedAt: NOW.toISOString(), extractionStatus: "extracted", importCompleteness, extraction: { ok: true, extractionMethod: "x", extractionMs: 1, documentKind: "statement_table", accounts, reconciliation: { status: "unavailable", assetsExtracted: 1, liabilitiesExtracted: 0, netWorthExtracted: 1, tolerance: 1, currencyProblem: problem } } }) as never;
    const unknown = { status: "unknown", reason: "no_stated_total", unreadableRows: 0 };
    expect(t.recordedCompleteness(doc(unknown))).toEqual({ ...unknown, currencyProblem: problem });
    // Another stored outcome keeps its own explanation.
    for (const other of [{ status: "complete", unreadableRows: 0 }, { status: "incomplete", reason: "unreadable_rows", unreadableRows: 2 }]) expect(t.recordedCompleteness(doc(other))).toEqual(other);
    // A consolidated statement: the first account whose total was unavailable, as completenessOf reported it.
    const rec = (status: string, currencyProblem?: object) => ({ status, assetsExtracted: 1, liabilitiesExtracted: 0, netWorthExtracted: 1, tolerance: 1, ...(currencyProblem ? { currencyProblem } : {}) });
    const unknownHeld = { kind: "unknown", holdingCurrencies: ["CAD", "USD"] } as const;
    expect(t.recordedCompleteness(doc(unknown, [{ holdings: [], reconciliation: rec("matched") }, { holdings: [], reconciliation: rec("unavailable", unknownHeld) }]))).toEqual({ ...unknown, currencyProblem: unknownHeld });
    expect(t.recordedCompleteness(doc(unknown, [{ holdings: [], reconciliation: rec("unavailable") }, { holdings: [], reconciliation: rec("unavailable", unknownHeld) }]))).toEqual(unknown);
  });
});
