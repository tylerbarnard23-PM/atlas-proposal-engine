import { beforeEach, describe, expect, it, vi } from "vitest";
import { OKAFOR_BROKERAGE_LINES, OKAFOR_CONSOLIDATED_PAGES, OKAFOR_CONSOLIDATED_UNATTRIBUTED_PAGES, textPdfPages } from "./fixtures/syntheticStatementPdf";

// The review of 95a80e2 on #139 (docs/roadmap/STATEMENT_FIRST_ONBOARDING.md): a consolidated statement is imported
// as separate accounts only when its rows can be attributed to them; an existing account's holdings are replaced only
// by a complete, reconciled statement; and a statement is reported added only once its save has landed. Each "tab" is
// a fresh module instance of the real store sharing one localStorage, as in tests/tabSync.test.ts. Fictional data only.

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
const NOW = new Date("2026-12-08T12:00:00Z");

let win: EventTarget & { localStorage: typeof ls; navigator?: unknown };
beforeEach(() => {
  ls.clear();
  win = Object.assign(new EventTarget(), { localStorage: ls, location: { search: "" } });
  (globalThis as { window?: unknown }).window = win;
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
  const { normalizeHoldings } = await import("@/engines/normalizationEngine");
  const { valuationSummary } = await import("@/engines/valuationTotals");
  const { DISCLOSURE_LIBRARY } = await import("@/domain/disclosureLibrary");
  const read = async (pages: string[][], file: string) => parseStatementPdf(await readPdfInNode(textPdfPages(pages)), file.replace(/\.pdf$/, ""));
  const statement = async (pages: string[][], file: string) => extractionToWorkspace(await read(pages, file), { fileName: file, reportingCurrency: "USD" });
  const st = () => store.useAtlasStore.getState();
  const total = () => valuationSummary(normalizeHoldings(st().holdings, st().fxRates, st().client.proposalOutputCurrency)).net.value;
  return { ...store, ...overlap, ...backup, DISCLOSURE_LIBRARY, read, statement, st, total };
}
type Tab = Awaited<ReturnType<typeof tab>>;

/** A blank engagement named Okafor Household, saved, as the onboarding page leaves it. */
function blank(t: Tab) {
  t.st().startNewClient();
  t.st().setClient({ householdName: "Okafor Household" });
}
const saved = () => JSON.parse(ls.getItem(STORAGE_KEY)!) as { state: ReturnType<Tab["st"]> };

function manualLocks() {
  const queue: { run: () => unknown; resolve: (v: unknown) => void; reject: (e: unknown) => void }[] = [];
  return {
    request<T>(_name: string, run: () => T | Promise<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => queue.push({ run, resolve: resolve as (v: unknown) => void, reject }));
    },
    grantAll() {
      while (queue.length) {
        const q = queue.shift()!;
        try {
          q.resolve(q.run());
        } catch (e) {
          q.reject(e);
        }
      }
    },
  };
}
const withLocks = () => {
  const locks = manualLocks();
  win.navigator = { locks };
  return locks;
};

describe("a consolidated Okafor statement: the brokerage and IRA pages in one document", () => {
  it("is read as two accounts, each under its own header and total, with one household total", async () => {
    const t = await tab();
    const r = await t.read(OKAFOR_CONSOLIDATED_PAGES, "okafor-consolidated.pdf");
    expect(r.accountAttribution).toEqual({ status: "separate", accounts: 2 });
    expect(r.accounts.map((a) => [a.accountName, a.accountType, a.accountNumberMasked, a.holdings.length])).toEqual([
      ["Okafor Joint Brokerage (fictional)", "brokerage", "•••• 4417", 8],
      ["Daniel Okafor Rollover IRA (fictional)", "ira_traditional", "•••• 8823", 4],
    ]);
    expect(r.accounts.map((a) => [a.reconciliation?.status, a.reconciliation?.netWorthStated])).toEqual([
      ["matched", 3_454_135],
      ["matched", 565_000],
    ]);
    expect(r.reconciliation).toMatchObject({ status: "matched", netWorthStated: 4_019_135, netWorthExtracted: 4_019_135 });
    // Each row is traced to its own page.
    expect(r.accounts.map((a) => [...new Set(a.holdings.map((h) => h.sourceTrace?.page))])).toEqual([[1], [2]]);
    // The single brokerage statement reads as before: one account, no attribution recorded.
    const single = await t.read([OKAFOR_BROKERAGE_LINES], "okafor-brokerage.pdf");
    expect(single.accountAttribution).toBeUndefined();
    expect(single.accounts).toHaveLength(1);
  });

  it("is added as two separate accounts with their own IDs, 8 and 4 holdings and the $4,019,135 total, through a reload and a backup", async () => {
    const t = await tab();
    blank(t);
    const ws = await t.statement(OKAFOR_CONSOLIDATED_PAGES, "okafor-consolidated.pdf");
    expect(t.attributionProblem(ws)).toBeNull();
    const plan = t.planStatementImport(ws, t.st());
    expect(plan.map((p) => [p.incoming.name, p.holdings.length, p.overlaps.length, p.replaceBlocked])).toEqual([
      ["Okafor Joint Brokerage (fictional)", 8, 0, []],
      ["Daniel Okafor Rollover IRA (fictional)", 4, 0, []],
    ]);
    expect(await t.saveStatementImport(ws, {})).toEqual({ ok: true, added: 2, updated: 0 });

    const check = (s: Tab) => {
      const [brokerage, ira] = s.st().accounts;
      expect(s.st().accounts.map((a) => [a.name, a.type, a.accountNumberMasked])).toEqual([
        ["Okafor Joint Brokerage (fictional)", "brokerage", "•••• 4417"],
        ["Daniel Okafor Rollover IRA (fictional)", "ira_traditional", "•••• 8823"],
      ]);
      expect(brokerage.id).not.toBe(ira.id);
      expect(s.st().holdings.filter((h) => h.accountId === brokerage.id)).toHaveLength(8);
      expect(s.st().holdings.filter((h) => h.accountId === ira.id)).toHaveLength(4);
      expect(s.st().holdings).toHaveLength(12);
      expect(s.total()).toBe(4_019_135);
    };
    check(t);
    expect(t.st().sourceDocuments.map((d) => [d.fileName, d.importCompleteness?.status])).toEqual([["okafor-consolidated.pdf", "complete"]]);
    const ids = t.st().accounts.map((a) => a.id);

    const reloaded = await tab();
    check(reloaded);
    expect(reloaded.st().accounts.map((a) => a.id)).toEqual(ids);

    const before = reloaded.st();
    const disclosureIds = { disclosureIds: reloaded.DISCLOSURE_LIBRARY.map((d) => d.id) };
    const exported = reloaded.exportBackup(before, NOW, disclosureIds);
    if (!exported.ok) throw new Error(exported.errors.join("; "));
    const parsed = reloaded.parseBackup(exported.text, disclosureIds);
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    reloaded.st().startNewClient();
    expect(await reloaded.st().restoreWorkspace(reloaded.restoredState(parsed.backup, { advisor: before.advisor, disclosures: reloaded.DISCLOSURE_LIBRARY }, { replaceFirm: false }))).toEqual({ ok: true });
    check(reloaded);
    check(await tab());
  });

  it("without the IRA's account header, its rows can't be attributed: it stops before anything is saved", async () => {
    const t = await tab();
    blank(t);
    const r = await t.read(OKAFOR_CONSOLIDATED_UNATTRIBUTED_PAGES, "okafor-consolidated.pdf");
    expect(r.accountAttribution).toMatchObject({ status: "unreliable", accounts: 2 });
    expect(r.warnings.some((w) => w.severity === "critical" && /Supply one account statement at a time/.test(w.message))).toBe(true);
    const ws = await t.statement(OKAFOR_CONSOLIDATED_UNATTRIBUTED_PAGES, "okafor-consolidated.pdf");
    expect(t.attributionProblem(ws)).toMatch(/can't be attributed to them reliably .*Nothing was added: supply one account statement at a time\./);
    const before = ls.getItem(STORAGE_KEY);
    const stateBefore = JSON.stringify(t.st());
    // Not even with a choice for every account.
    const all = Object.fromEntries(ws.accounts.map((a) => [a.id, { kind: "add" as const }]));
    expect(await t.saveStatementImport(ws, all)).toEqual({ ok: false, why: "invalid", error: t.attributionProblem(ws) });
    expect(t.st().applyStatementImport(ws, all)).toEqual({ ok: false, error: t.attributionProblem(ws) });
    expect(JSON.stringify(t.st())).toBe(stateBefore);
    expect(ls.getItem(STORAGE_KEY)).toBe(before);
    expect(t.st().accounts).toEqual([]);
  });

  it("a household total that isn't the sum of its accounts' totals stops it too", async () => {
    const t = await tab();
    blank(t);
    const pages = [OKAFOR_CONSOLIDATED_PAGES[0], OKAFOR_CONSOLIDATED_PAGES[1].map((l) => (l.startsWith("Total Household Value") ? l.replace("4,019,135.00", "4,119,135.00") : l))];
    const ws = await t.statement(pages, "okafor-consolidated.pdf");
    expect(ws.sourceDocument.extraction?.accountAttribution).toMatchObject({ status: "unreliable", problem: expect.stringMatching(/household total/) });
    expect(await t.saveStatementImport(ws, {})).toMatchObject({ ok: false, why: "invalid" });
    expect(t.st().accounts).toEqual([]);
  });

  it("two account sections under the same number aren't attributed either", async () => {
    const t = await tab();
    const pages = [OKAFOR_CONSOLIDATED_PAGES[0], OKAFOR_CONSOLIDATED_PAGES[1].map((l) => (l.startsWith("Account Number") ? "Account Number: XXXX-4417" : l))];
    const r = await t.read(pages, "okafor-consolidated.pdf");
    expect(r.accountAttribution?.status).toBe("unreliable");
  });
});

// A fictional two-fund account. The first statement is saved; later statements of the same account overlap it.
const FUND_HEAD = [
  "*** FICTIONAL SAMPLE STATEMENT - NOT A REAL ACCOUNT ***",
  "Harborview Sample Custody (fictional institution)",
  "Client: Daniel & Priya Okafor (fictional)",
  "Account: Okafor Two-Fund Account (fictional)",
  "Account Number: XXXX-5150",
];
const fundStatement = (date: string, rows: string[], total: string | null) => [
  ...FUND_HEAD,
  `Statement Date: ${date}`,
  "Amounts shown in USD. Not a real client statement.",
  "",
  "Holding                                Symbol      Qty       Price       Market Value",
  ...rows,
  ...(total ? [`Total Account Value                                                  USD ${total}`] : []),
  "",
  "*** FICTIONAL - SYNTHETIC DATA ONLY - NOT A REAL STATEMENT ***",
];
const ALPHA = (v: string, p: string) => `Alpha Growth Fund (fictional)          ALPHX       1000      USD ${p}  USD ${v}`;
const BETA = (v: string, p: string) => `Beta Income Fund (fictional)           BETAX       2000      USD ${p}  USD ${v}`;
const SAVED = fundStatement("November 30, 2026", [ALPHA("300,000.00", "300.00"), BETA("200,000.00", "100.00")], "500,000.00");
const BETA_UNREADABLE = fundStatement("December 5, 2026", [ALPHA("310,000.00", "310.00"), "Beta Income Fund (fictional)           BETAX       2000      USD 102.50"], "515,000.00");
const BETA_MISSING = fundStatement("December 5, 2026", [ALPHA("310,000.00", "310.00")], "515,000.00");
const NO_TOTAL = fundStatement("December 5, 2026", [ALPHA("310,000.00", "310.00")], null);
const COMPLETE = fundStatement("December 5, 2026", [ALPHA("310,000.00", "310.00"), BETA("205,000.00", "102.50")], "515,000.00");

async function savedTwoFund() {
  const t = await tab();
  blank(t);
  expect(await t.saveStatementImport(await t.statement([SAVED], "two-fund-november.pdf"), {})).toEqual({ ok: true, added: 1, updated: 0 });
  const account = t.st().accounts[0];
  const beta = t.st().holdings.find((h) => h.identifier?.value === "BETAX")!;
  expect(beta).toMatchObject({ accountId: account.id, nativeMarketValue: 200_000 });
  return { t, account, beta };
}

describe("an update can't erase saved positions", () => {
  for (const [label, lines, reasons] of [
    ["an unreadable Beta row", BETA_UNREADABLE, [/rows add up to USD 310,000\.00 but its statement total is USD 515,000\.00/, /1 row couldn't be read: Beta Income Fund \(fictional\)/]],
    ["a missing Beta row", BETA_MISSING, [/rows add up to USD 310,000\.00 but its statement total is USD 515,000\.00, so a row is missing or misread/]],
    ["no statement total", NO_TOTAL, [/states no total|couldn't be checked against a statement total/]],
  ] as const) {
    it(`with ${label}, Update is blocked with its reasons and the saved Beta holding survives cancel and reload`, async () => {
      const { t, account, beta } = await savedTwoFund();
      const ws = await t.statement([lines], "two-fund-december.pdf");
      const [p] = t.planStatementImport(ws, t.st());
      expect(p.overlaps.map((o) => o.account.id)).toEqual([account.id]);
      for (const re of reasons) expect(p.replaceBlocked, String(re)).toContainEqual(expect.stringMatching(re));
      const storedBefore = ls.getItem(STORAGE_KEY);
      const stateBefore = JSON.stringify(t.st());
      const update = { [ws.accounts[0].id]: { kind: "update" as const, accountId: account.id } };
      const r = await t.saveStatementImport(ws, update);
      expect(r).toEqual({ ok: false, why: "invalid", error: expect.stringMatching(/^Okafor Two-Fund Account \(fictional\) can't replace saved holdings: /) });
      expect(t.st().applyStatementImport(ws, update).ok).toBe(false);
      // Cancel: nothing was written, here or in storage.
      expect(JSON.stringify(t.st())).toBe(stateBefore);
      expect(ls.getItem(STORAGE_KEY)).toBe(storedBefore);
      expect(t.st().holdings.find((h) => h.id === beta.id)).toEqual(beta);
      // Reload: Beta is still saved at its value.
      const reloaded = await tab();
      expect(reloaded.st().holdings.find((h) => h.id === beta.id)).toEqual(beta);
      expect(reloaded.total()).toBe(500_000);
    });
  }

  it("a complete, reconciled statement still replaces the account's holdings", async () => {
    const { t, account, beta } = await savedTwoFund();
    const ws = await t.statement([COMPLETE], "two-fund-december.pdf");
    const [p] = t.planStatementImport(ws, t.st());
    expect(p.replaceBlocked).toEqual([]);
    expect(await t.saveStatementImport(ws, { [ws.accounts[0].id]: { kind: "update", accountId: account.id } })).toEqual({ ok: true, added: 0, updated: 1 });
    const check = (s: Tab) => {
      expect(s.st().accounts.map((a) => [a.id, a.asOf])).toEqual([[account.id, "2026-12-05"]]);
      expect(s.st().holdings.filter((h) => h.accountId === account.id).map((h) => [h.identifier?.value, h.nativeMarketValue])).toEqual([
        ["ALPHX", 310_000],
        ["BETAX", 205_000],
      ]);
      expect(s.st().holdings.some((h) => h.id === beta.id)).toBe(false);
      expect(s.total()).toBe(515_000);
    };
    check(t);
    check(await tab());
  });

  it("an incomplete statement can still be added as a separate account: nothing saved is replaced", async () => {
    const { t, beta } = await savedTwoFund();
    const ws = await t.statement([BETA_MISSING], "two-fund-december.pdf");
    expect(await t.saveStatementImport(ws, { [ws.accounts[0].id]: { kind: "add" } })).toEqual({ ok: true, added: 1, updated: 0 });
    expect(t.st().holdings.find((h) => h.id === beta.id)).toEqual(beta);
    expect(t.st().accounts).toHaveLength(2);
  });
});

describe("success is reported only once the save has landed", () => {
  it("a write the browser refuses: nothing is added, the statement can be added again, and the retry survives a reload", async () => {
    const t = await tab();
    blank(t);
    const storedBefore = ls.getItem(STORAGE_KEY);
    const ws = await t.statement(OKAFOR_CONSOLIDATED_PAGES, "okafor-consolidated.pdf");
    const { setItem } = ls;
    ls.setItem = (k: string, v: string) => {
      if (k === STORAGE_KEY) throw new Error("Fictional quota exceeded");
      setItem(k, v);
    };
    let r: Awaited<ReturnType<Tab["saveStatementImport"]>>;
    try {
      r = await t.saveStatementImport(ws, {});
    } finally {
      ls.setItem = setItem;
    }
    expect(r).toEqual({ ok: false, why: "failed", error: expect.stringMatching(/couldn't save the statement \(Fictional quota exceeded\)\. Nothing was added: the household is as it was\./) });
    expect(ls.getItem(STORAGE_KEY)).toBe(storedBefore);
    expect(t.st().accounts).toEqual([]);
    expect(t.st().client.householdName).toBe("Okafor Household");
    // The same statement, still on screen, is added again once the browser can save.
    expect(await t.saveStatementImport(ws, {})).toEqual({ ok: true, added: 2, updated: 0 });
    const reloaded = await tab();
    expect(reloaded.st().accounts.map((a) => a.accountNumberMasked)).toEqual(["•••• 4417", "•••• 8823"]);
    expect(reloaded.total()).toBe(4_019_135);
  });

  it("with Web Locks too, a refused write leaves the saved household as it was", async () => {
    const t = await tab();
    blank(t);
    const locks = withLocks();
    const storedBefore = ls.getItem(STORAGE_KEY);
    const ws = await t.statement(OKAFOR_CONSOLIDATED_PAGES, "okafor-consolidated.pdf");
    const { setItem } = ls;
    ls.setItem = (k: string, v: string) => {
      if (k === STORAGE_KEY) throw new Error("Fictional quota exceeded");
      setItem(k, v);
    };
    const pending = t.saveStatementImport(ws, {});
    locks.grantAll();
    const r = await pending;
    ls.setItem = setItem;
    expect(r).toMatchObject({ ok: false, why: "failed" });
    expect(ls.getItem(STORAGE_KEY)).toBe(storedBefore);
    expect(t.st().accounts).toEqual([]);
    const retry = t.saveStatementImport(ws, {});
    locks.grantAll();
    expect(await retry).toEqual({ ok: true, added: 2, updated: 0 });
    expect(saved().state.accounts).toHaveLength(2);
  });

  it("another tab saves first: its save is kept, this tab shows it, and the statement is added again against it", async () => {
    const a = await tab(); // the onboarding tab
    blank(a);
    const b = await tab(); // another Stratovell tab on the same engagement
    const locks = withLocks();
    const ws = await a.statement(OKAFOR_CONSOLIDATED_PAGES, "okafor-consolidated.pdf");
    b.st().setClient({ householdName: "Okafor Family (renamed in another tab)" }); // its save is queued first
    const pending = a.saveStatementImport(ws, {});
    locks.grantAll();
    expect(await pending).toEqual({ ok: false, why: "refused", error: expect.stringMatching(/^Another Stratovell tab saved changes to this engagement first, so the statement wasn't added\./) });
    expect(saved().state.client.householdName).toBe("Okafor Family (renamed in another tab)");
    expect(saved().state.accounts).toEqual([]);
    expect(a.st().client.householdName).toBe("Okafor Family (renamed in another tab)");
    expect(a.st().accounts).toEqual([]);
    // The retry, against the household as now saved.
    const retry = a.saveStatementImport(ws, {});
    locks.grantAll();
    expect(await retry).toEqual({ ok: true, added: 2, updated: 0 });
    const reloaded = await tab();
    expect(reloaded.st().client.householdName).toBe("Okafor Family (renamed in another tab)");
    expect(reloaded.total()).toBe(4_019_135);
  });
});
