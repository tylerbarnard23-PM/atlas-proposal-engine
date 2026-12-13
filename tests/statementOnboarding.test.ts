import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Recommendation } from "@/domain/types";
import { CAD_ROW_LINES, OKAFOR_BROKERAGE_LATER_LINES, OKAFOR_BROKERAGE_LINES, OKAFOR_IRA_LINES, textPdf } from "./fixtures/syntheticStatementPdf";

// Statement-first onboarding (docs/roadmap/STATEMENT_FIRST_ONBOARDING.md): the fictional Okafor household's two
// statements are added one after the other, each preserving the other; a later statement of the same account overlaps
// and changes it only by the advisor's explicit choice, never by counting it twice. Fictional data only.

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

const NOW = new Date("2026-12-08T12:00:00Z");

async function mods() {
  const { readPdfInNode } = await import("@/ingestion/pdf/readPdfNode");
  const { parseStatementPdf } = await import("@/ingestion/documents/parseStatementPdf");
  const toWorkspace = await import("@/ingestion/documents/toWorkspace");
  const overlap = await import("@/engines/importOverlap");
  const header = await import("@/ingestion/documents/statementHeader");
  const store = await import("@/store/useStore");
  const backup = await import("@/engines/workspaceBackup");
  const links = await import("@/engines/recommendationLinks");
  const { normalizeHoldings } = await import("@/engines/normalizationEngine");
  const { valuationSummary } = await import("@/engines/valuationTotals");
  const { DISCLOSURE_LIBRARY } = await import("@/domain/disclosureLibrary");
  const read = async (lines: string[], file: string) => parseStatementPdf(await readPdfInNode(textPdf(lines)), file.replace(/\.pdf$/, ""));
  const statement = async (lines: string[], file: string) => toWorkspace.extractionToWorkspace(await read(lines, file), { fileName: file, reportingCurrency: "USD" });
  const st = () => store.useAtlasStore.getState();
  /** The household total from the dashboard's evaluator. */
  const total = () => valuationSummary(normalizeHoldings(st().holdings, st().fxRates, st().client.proposalOutputCurrency)).net.value;
  return { read, statement, st, total, ...overlap, ...header, ...store, ...backup, ...links, DISCLOSURE_LIBRARY };
}
type Mods = Awaited<ReturnType<typeof mods>>;

/** A blank engagement named Okafor Household, as the onboarding page leaves it. */
function blank(m: Mods) {
  m.st().startNewClient();
  m.st().setClient({ householdName: "Okafor Household" });
}

async function bothStatements(m: Mods) {
  blank(m);
  expect(m.st().applyStatementImport(await m.statement(OKAFOR_BROKERAGE_LINES, "okafor-brokerage.pdf"), {})).toEqual({ ok: true, added: 1, updated: 0 });
  expect(m.st().applyStatementImport(await m.statement(OKAFOR_IRA_LINES, "okafor-ira.pdf"), {})).toEqual({ ok: true, added: 1, updated: 0 });
}

beforeEach(() => {
  vi.resetModules();
  storage.clear();
});

describe("the statement's own header", () => {
  it("names the account, its type and masked number, and the client, as printed; nothing else is inferred", async () => {
    const m = await mods();
    const b = await m.read(OKAFOR_BROKERAGE_LINES, "okafor-brokerage.pdf");
    expect(b.clientNameDetected).toBe("Daniel & Priya Okafor (fictional)");
    expect(b.accounts.map((a) => [a.accountName, a.accountType, a.accountNumberMasked])).toEqual([["Okafor Joint Brokerage (fictional)", "brokerage", "•••• 4417"]]);
    expect(b.reconciliation).toMatchObject({ status: "matched", netWorthStated: 3_454_135 });
    const ira = await m.read(OKAFOR_IRA_LINES, "okafor-ira.pdf");
    expect(ira.accounts.map((a) => [a.accountName, a.accountType, a.accountNumberMasked])).toEqual([["Daniel Okafor Rollover IRA (fictional)", "ira_traditional", "•••• 8823"]]);
    expect(ira.reconciliation).toMatchObject({ status: "matched", netWorthStated: 565_000 });
    // No header lines: the file name, as before, and no number or client.
    const plain = await m.read(CAD_ROW_LINES, "northwind.pdf");
    expect(plain.accounts.map((a) => [a.accountName, a.accountType, a.accountNumberMasked])).toEqual([["northwind", undefined, undefined]]);
    expect(plain.clientNameDetected).toBeUndefined();
    // Only the last four digits are kept, and never fewer.
    expect(m.maskAccountNumber("XXXX-4417")).toBe("•••• 4417");
    expect(m.maskAccountNumber("1234 5678 9012")).toBe("•••• 9012");
    expect(m.maskAccountNumber("ending 12")).toBeUndefined();
    // The workspace account carries the masked number.
    const ws = await m.statement(OKAFOR_BROKERAGE_LINES, "okafor-brokerage.pdf");
    expect(ws.accounts[0]).toMatchObject({ name: "Okafor Joint Brokerage (fictional)", type: "brokerage", accountNumberMasked: "•••• 4417", asOf: "2026-11-30" });
  });
});

describe("two Okafor statements, one after the other", () => {
  it("the second account is added and the first is preserved; the household total is both, and survives a reload", async () => {
    const m = await mods();
    blank(m);
    const brokerage = await m.statement(OKAFOR_BROKERAGE_LINES, "okafor-brokerage.pdf");
    expect(m.planStatementImport(brokerage, m.st()).map((p) => [p.incoming.name, p.holdings.length, p.overlaps.length])).toEqual([["Okafor Joint Brokerage (fictional)", 8, 0]]);
    m.st().applyStatementImport(brokerage, {});
    const first = { account: m.st().accounts[0], holdings: m.st().holdings };
    expect(m.total()).toBe(3_454_135);

    const ira = await m.statement(OKAFOR_IRA_LINES, "okafor-ira.pdf");
    // Same custodian and some of the same funds, but a different account number: not an overlap.
    expect(m.planStatementImport(ira, m.st())[0].overlaps).toEqual([]);
    expect(m.st().applyStatementImport(ira, {})).toEqual({ ok: true, added: 1, updated: 0 });
    expect(m.st().accounts.map((a) => a.name)).toEqual(["Okafor Joint Brokerage (fictional)", "Daniel Okafor Rollover IRA (fictional)"]);
    expect(m.st().accounts[0]).toEqual(first.account);
    expect(m.st().holdings.slice(0, 8)).toEqual(first.holdings);
    expect(m.st().holdings).toHaveLength(12);
    expect(m.st().sourceDocuments.map((d) => d.fileName)).toEqual(["okafor-ira.pdf", "okafor-brokerage.pdf"]);
    expect(m.total()).toBe(4_019_135);
    // Imported values arrive unconfirmed, as from the Import Center.
    expect(new Set(m.st().holdings.map((h) => h.advisorVerification))).toEqual(new Set(["unverified"]));

    // A reload: the saved workspace, read by a fresh store.
    vi.resetModules();
    const again = await mods();
    expect(again.st().client.householdName).toBe("Okafor Household");
    expect(again.st().accounts.map((a) => a.name)).toEqual(["Okafor Joint Brokerage (fictional)", "Daniel Okafor Rollover IRA (fictional)"]);
    expect(again.total()).toBe(4_019_135);
  });

  it("a backup of the onboarded household restores the same accounts, masked numbers and total", async () => {
    const m = await mods();
    await bothStatements(m);
    const before = m.st();
    const ids = { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) };
    const exported = m.exportBackup(before, NOW, ids);
    if (!exported.ok) throw new Error(exported.errors.join("; "));
    const parsed = m.parseBackup(exported.text, ids);
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    m.st().startNewClient();
    expect(await m.st().restoreWorkspace(m.restoredState(parsed.backup, { advisor: before.advisor, disclosures: m.DISCLOSURE_LIBRARY }, { replaceFirm: false }))).toEqual({ ok: true });
    expect(m.st().accounts.map((a) => [a.name, a.accountNumberMasked])).toEqual([
      ["Okafor Joint Brokerage (fictional)", "•••• 4417"],
      ["Daniel Okafor Rollover IRA (fictional)", "•••• 8823"],
    ]);
    expect(m.total()).toBe(4_019_135);
  });
});

describe("an overlapping statement", () => {
  it("is shown as an overlap and refused without a choice: nothing is written", async () => {
    const m = await mods();
    await bothStatements(m);
    const later = await m.statement(OKAFOR_BROKERAGE_LATER_LINES, "okafor-brokerage-december.pdf");
    const [p] = m.planStatementImport(later, m.st());
    expect(p.overlaps.map((o) => [o.account.name, o.reasons, o.matchedPositions, o.existingHoldings])).toEqual([
      ["Okafor Joint Brokerage (fictional)", ["account_number", "same_name", "same_positions"], 8, 8],
    ]);
    const before = JSON.stringify(m.st());
    const r = m.st().applyStatementImport(later, {});
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/may already be in this household as Okafor Joint Brokerage \(fictional\)\. Choose whether to update it or add a separate account\./) });
    expect(JSON.stringify(m.st())).toBe(before);
    expect(m.total()).toBe(4_019_135);
  });

  it("chosen as an update, it replaces that account's holdings: the IRA is kept and nothing is counted twice", async () => {
    const m = await mods();
    await bothStatements(m);
    const [brokerage, ira] = m.st().accounts;
    const iraHoldings = m.st().holdings.filter((h) => h.accountId === ira.id);
    const later = await m.statement(OKAFOR_BROKERAGE_LATER_LINES, "okafor-brokerage-december.pdf");
    expect(m.st().applyStatementImport(later, { [later.accounts[0].id]: { kind: "update", accountId: brokerage.id } })).toEqual({ ok: true, added: 0, updated: 1 });
    expect(m.st().accounts.map((a) => [a.id, a.name, a.asOf])).toEqual([
      [brokerage.id, brokerage.name, "2026-12-05"],
      [ira.id, ira.name, "2026-11-30"],
    ]);
    const now = m.st().holdings;
    expect(now).toHaveLength(12);
    expect(now.filter((h) => h.accountId === ira.id)).toEqual(iraHoldings);
    expect(now.filter((h) => h.accountId === brokerage.id).map((h) => h.nativeMarketValue)).toEqual([893_000, 750_000, 658_000, 575_000, 169_000, 149_250, 198_000, 96_400]);
    // 565,000 + 3,488,650: never 4,019,135 + 3,488,650.
    expect(m.total()).toBe(4_053_650);
    expect(m.st().sourceDocuments).toHaveLength(3);
  });

  it("added as a separate account only by the advisor's explicit choice", async () => {
    const m = await mods();
    await bothStatements(m);
    const later = await m.statement(OKAFOR_BROKERAGE_LATER_LINES, "okafor-brokerage-december.pdf");
    expect(m.st().applyStatementImport(later, { [later.accounts[0].id]: { kind: "add" } })).toEqual({ ok: true, added: 1, updated: 0 });
    expect(m.st().accounts).toHaveLength(3);
  });

  it("a re-read of the same statement without its account lines still overlaps, by its positions", async () => {
    const m = await mods();
    await bothStatements(m);
    const bare = OKAFOR_BROKERAGE_LINES.filter((l) => !/^Account/.test(l));
    const again = await m.statement(bare, "scan-0412.pdf");
    expect(again.accounts[0].name).toBe("scan-0412");
    expect(m.planStatementImport(again, m.st())[0].overlaps.map((o) => [o.account.name, o.reasons])).toEqual([["Okafor Joint Brokerage (fictional)", ["same_positions"]]]);
    expect(m.st().applyStatementImport(again, {}).ok).toBe(false);
  });

  it("an update can only target an account it overlaps, once", async () => {
    const m = await mods();
    await bothStatements(m);
    const [brokerage, ira] = m.st().accounts;
    const later = await m.statement(OKAFOR_BROKERAGE_LATER_LINES, "okafor-brokerage-december.pdf");
    const before = JSON.stringify(m.st());
    expect(m.st().applyStatementImport(later, { [later.accounts[0].id]: { kind: "update", accountId: ira.id } })).toEqual({ ok: false, error: expect.stringMatching(/can only update an account it overlaps/) });
    expect(JSON.stringify(m.st())).toBe(before);
    expect(brokerage).toBeDefined();
  });

  it("a recommendation on a replaced holding keeps its reference, unresolved, and needs review: nothing is redirected", async () => {
    const m = await mods();
    await bothStatements(m);
    const [brokerage] = m.st().accounts;
    const aapl = m.st().holdings.find((h) => h.identifier?.value === "AAPL" && h.accountId === brokerage.id)!;
    const T = "2026-12-08T10:00:00Z";
    const rec = { id: "rec_trim_aapl", title: "Trim Apple", type: "reduce", currency: "USD", rationale: "Fictional.", priority: "medium", status: "approved", includeInPdf: true, approvedByAdvisor: true, relatedHoldingId: aapl.id, relatedAccountId: brokerage.id, actionAmount: 50_000, actionAmountUnit: "amount", createdAt: T, updatedAt: T } as unknown as Recommendation;
    m.st().upsertRecommendation(rec);
    const later = await m.statement(OKAFOR_BROKERAGE_LATER_LINES, "okafor-brokerage-december.pdf");
    m.st().applyStatementImport(later, { [later.accounts[0].id]: { kind: "update", accountId: brokerage.id } });
    const after = m.st().recommendations.find((r) => r.id === "rec_trim_aapl")!;
    expect(after).toMatchObject({ relatedHoldingId: aapl.id, approvedByAdvisor: false, status: "needs_review" });
    expect(m.unresolvedRecommendationLinks(m.st()).map((l) => l.recommendationId)).toContain("rec_trim_aapl");
  });

  it("two different accounts with the same name but different numbers are never treated as one", async () => {
    const m = await mods();
    await bothStatements(m);
    const other = OKAFOR_BROKERAGE_LATER_LINES.map((l) => (l.startsWith("Account Number") ? "Account Number: XXXX-9001" : l));
    const ws = await m.statement(other, "okafor-other.pdf");
    expect(m.planStatementImport(ws, m.st())[0].overlaps).toEqual([]);
  });
});

describe("where the journey starts", () => {
  it("Start your own engagement opens the statement upload, or an in-app next path", async () => {
    const { startOwnNext, SAMPLE_HOME } = await import("@/engines/sampleSession");
    expect(startOwnNext("")).toBe("/onboarding");
    expect(startOwnNext("?next=/accounts-assets")).toBe("/accounts-assets");
    expect(startOwnNext("?next=//evil.example")).toBe(SAMPLE_HOME);
    expect(startOwnNext("?next=https://evil.example")).toBe(SAMPLE_HOME);
  });

  it("a returning advisor is offered Resume [household]: the household's name first, else the client's", async () => {
    const { workspaceSummary, WORKSPACE_KEY } = await import("@/engines/sampleSession");
    const saved = (client: Record<string, string>) => {
      const data = new Map([[WORKSPACE_KEY, JSON.stringify({ state: { client }, version: 11 })]]);
      return { getItem: (k: string) => data.get(k) ?? null, setItem: () => undefined, removeItem: () => undefined };
    };
    expect(workspaceSummary(saved({ householdName: "Okafor Household", fullName: "" })).clientName).toBe("Okafor Household");
    expect(workspaceSummary(saved({ householdName: "Okafor Household", fullName: "Daniel & Priya Okafor (fictional)" })).clientName).toBe("Okafor Household");
    expect(workspaceSummary(saved({ householdName: " ", fullName: "Fictional Own Client" })).clientName).toBe("Fictional Own Client");
  });

  it("the landing page leads a new advisor with Upload client statements, then manual entry and the fictional sample", async () => {
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { LandingActions, UPLOAD_START, MANUAL_START } = await import("@/components/landing/LandingActions");
    const html = renderToStaticMarkup(React.createElement(LandingActions));
    const order = ["upload-statements", "enter-manually", "try-sample"].map((id) => html.indexOf(`data-testid="${id}"`));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toMatch(/class="[^"]*bg-gold-400[^"]*"[^>]*data-testid="upload-statements"/);
    expect(html).not.toContain('data-testid="resume-engagement"');
    expect(UPLOAD_START).toBe("/sample/start-own?next=/onboarding");
    expect(MANUAL_START).toBe("/sample/start-own?next=/engagement/portfolio/accounts");
  });
});
