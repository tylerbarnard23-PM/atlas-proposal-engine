import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import type { Account, FxRate, Holding } from "@/domain/types";
import { holding, load, store, type M } from "../support/allocationFixture";
import { CASH_ID, OKAFOR_ACC, STATEMENT_DAY, okafor } from "../support/okaforFixture";
import { CAD_ROW_LINES, IMPORT_REVIEW_LINES, OKAFOR_BROKERAGE_LINES, OKAFOR_IRA_LINES, textPdf } from "../fixtures/syntheticStatementPdf";

// Final usability task 5 (docs/roadmap/FINAL_USABILITY.md): suggestions from the statement, confirmed by the advisor.
// A suggested tax treatment or eligible cash is shown, never recorded: readiness, the share's checks and what Claude
// is shared read the records only, until the advisor's Confirm writes exactly the record the manual choice writes.
// Statement values that reconciled and passed every check can be confirmed at the end of import review, with the bulk
// confirm's own record; every other value keeps today's check. Through the real store, engines and statement parser,
// with the fictional Okafor household and fictional statements. Synthetic data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

const T0 = new Date("2026-12-16T12:00:00Z");
const IRA = "acc_okafor_ira";
const IRA_CASH = "h_ira_cash";
const STATEMENT = { valuationDate: STATEMENT_DAY, valuationSource: { kind: "statement", asOf: STATEMENT_DAY, confidence: "high", note: "From the fictional Okafor IRA statement" } };

async function loadAll() {
  return {
    ...(await load()),
    ...(await import("@/engines/taxFacts")),
    ...(await import("@/engines/statementSuggestions")),
    ...(await import("@/engines/shareChecks")),
    ...(await import("@/copilot/connectorInputs")),
    ...(await import("@/ingestion/pdf/readPdfNode")),
    ...(await import("@/ingestion/documents/parseStatementPdf")),
    ...(await import("@/ingestion/documents/toWorkspace")),
    AccountTaxTreatment: (await import("@/components/accounts/AccountTaxTreatment")).AccountTaxTreatment,
    EligibleCashSuggestion: (await import("@/components/desk/EligibleCashSuggestion")).EligibleCashSuggestion,
    StatementConfirmStep: (await import("@/components/import/StatementConfirmStep")).StatementConfirmStep,
  };
}
let m: M & Awaited<ReturnType<typeof loadAll>>;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  m = (await loadAll()) as typeof m;
});
afterEach(() => vi.useRealTimers());

const acc = (id: string, type: string, name: string): Account =>
  ({ id, name, type, baseCurrency: "USD", country: "US", asOf: STATEMENT_DAY, createdAt: "2026-10-01T12:00:00Z", updatedAt: "2026-10-01T12:00:00Z" }) as Account;

/** The Okafor brokerage and rollover IRA, as the run held them after import: no tax treatment, no eligible cash. */
function household() {
  okafor(m, (s) => {
    m.useAtlasStore.setState({
      accounts: [...s.accounts, acc(IRA, "ira_traditional", "Daniel Okafor Rollover IRA")],
      holdings: [
        ...s.holdings,
        holding("h_ira_vti", "Vanguard Total Stock Market ETF", "equity", 272_460, { ...STATEMENT, identifier: { type: "ticker", value: "VTI" } }, IRA),
        holding(IRA_CASH, "Cash & Money Market", "cash", 96_990, STATEMENT, IRA),
      ] as never,
    });
  });
  store(m).setDraftScope([OKAFOR_ACC, IRA]);
}

const normalized = () => m.normalizeHoldings(store(m).holdings, store(m).fxRates, store(m).client.proposalOutputCurrency);
const account = (id: string) => store(m).accounts.find((a) => a.id === id)!;
const readiness = () => m.workspaceReadiness(store(m), T0).map((c) => ({ code: c.code, passed: c.passed, detail: c.detail }));
/** What Claude is shared (the client's generated id aside: each household() starts a new engagement). */
const shared = () => JSON.parse(JSON.stringify(m.connectorShare(store(m)).inputs).split(store(m).client.id).join("<client>"));
const html = (el: React.ReactElement) => m.renderToStaticMarkup(el);

describe("a tax treatment suggestion is never a record until Confirm", () => {
  it("shows the suggestion and Confirm on Accounts & Assets, and leaves every reader as it was", () => {
    household();
    const before = { readiness: readiness(), checks: m.shareChecks(store(m), { now: T0 }), shared: shared(), accounts: store(m).accounts };
    const markup = html(React.createElement(m.AccountTaxTreatment, { account: account(IRA) }));
    expect(markup).toContain("Suggested: Tax-deferred");
    expect(markup).toContain(">Confirm<");
    // Rendering the suggestion writes nothing, and nothing that reads the records sees it.
    expect(store(m).accounts).toEqual(before.accounts);
    expect(account(IRA).taxTreatment).toBeUndefined();
    expect(m.taxTreatmentStatus(account(IRA)).status).toBe("not_recorded");
    expect(readiness()).toEqual(before.readiness);
    expect(m.shareChecks(store(m), { now: T0 })).toEqual(before.checks);
    expect(m.shareChecks(store(m), { now: T0 }).map((c) => c.id)).toContain(`tax_${IRA}`);
    expect(shared()).toEqual(before.shared);
    expect(JSON.stringify(shared())).not.toMatch(/tax_deferred/);
  });

  it("an ambiguous type shows no suggestion and stays Not recorded", () => {
    household();
    // Final polish P1 (supersedes the earlier ruling for this case): a US brokerage is an ordinary taxable registration,
    // so Taxable is suggested, still unrecorded until Confirm.
    const brokerage = html(React.createElement(m.AccountTaxTreatment, { account: account(OKAFOR_ACC) }));
    expect(account(OKAFOR_ACC).type).toBe("brokerage");
    expect(brokerage).toContain("Suggested: Taxable");
    expect(brokerage).toContain("Not recorded");
    // A trust stays ambiguous, whatever its name says.
    m.useAtlasStore.setState({ accounts: store(m).accounts.map((a) => (a.id === IRA ? { ...a, type: "trust" as const, name: "Okafor Rollover IRA — Traditional" } : a)) });
    const markup = html(React.createElement(m.AccountTaxTreatment, { account: account(IRA) }));
    expect(markup).not.toContain("Suggested");
    expect(markup).toContain("Not recorded");
  });

  it("Confirm writes exactly the record the manual choice writes", () => {
    household();
    const suggestion = m.taxTreatmentSuggestion(account(IRA))!;
    expect(suggestion).toBe("tax_deferred");
    store(m).recordAccountTaxTreatment(IRA, suggestion);
    const confirmed = { account: account(IRA), readiness: readiness(), checks: m.shareChecks(store(m), { now: T0 }), shared: shared() };

    household();
    store(m).recordAccountTaxTreatment(IRA, "tax_deferred");
    expect(account(IRA)).toEqual(confirmed.account);
    expect(account(IRA).taxTreatment).toEqual({ value: "tax_deferred", reviewedAt: T0.toISOString() });
    expect(readiness()).toEqual(confirmed.readiness);
    expect(m.shareChecks(store(m), { now: T0 })).toEqual(confirmed.checks);
    expect(shared()).toEqual(confirmed.shared);
    // After Confirm the suggestion is gone: the record is shown as the advisor's.
    const markup = html(React.createElement(m.AccountTaxTreatment, { account: account(IRA) }));
    expect(markup).not.toContain("Suggested");
    expect(markup).toContain("Reviewed");
  });
});

describe("eligible cash: the account's own cash line, in its own currency", () => {
  it("suggests each account's own cash line with its amount and currency", () => {
    household();
    const h = normalized();
    expect(m.suggestedEligibleCash(account(OKAFOR_ACC), h)).toEqual({ cashHoldingId: CASH_ID, name: "Cash & Money Market", amount: 96_400, currency: "USD" });
    expect(m.suggestedEligibleCash(account(IRA), h)).toEqual({ cashHoldingId: IRA_CASH, name: "Cash & Money Market", amount: 96_990, currency: "USD" });
    const markup = html(React.createElement(m.EligibleCashSuggestion, { account: account(IRA), suggestion: m.suggestedEligibleCash(account(IRA), h)!, onConfirm: () => {} }));
    expect(markup).toContain("Use this account&#x27;s cash (USD 96,990.00)");
    expect(markup).toContain(">Confirm<");
  });

  it("is never saved until Confirm: readiness, the desk and the share are unchanged", () => {
    household();
    const before = { readiness: readiness(), shared: shared(), accounts: store(m).accounts };
    html(React.createElement(m.EligibleCashSuggestion, { account: account(IRA), suggestion: m.suggestedEligibleCash(account(IRA), normalized())!, onConfirm: () => {} }));
    expect(store(m).accounts).toEqual(before.accounts);
    expect(account(IRA).funding).toBeUndefined();
    expect(readiness()).toEqual(before.readiness);
    expect(shared()).toEqual(before.shared);
  });

  it("Confirm writes the record the eligible-cash chooser writes (its starting reserve of 0, in the line's currency)", () => {
    household();
    store(m).setAccountFunding(IRA, m.eligibleCashFunding(m.suggestedEligibleCash(account(IRA), normalized())!));
    const confirmed = { account: account(IRA), readiness: readiness(), shared: shared() };
    household();
    // The desk's FundingRow: the line chosen, the reserve left at "0", its currency the line's.
    store(m).setAccountFunding(IRA, { cashHoldingId: IRA_CASH, reserve: 0, reserveCurrency: "USD" });
    expect(account(IRA)).toEqual(confirmed.account);
    expect(account(IRA).funding).toEqual({ cashHoldingId: IRA_CASH, reserve: 0, reserveCurrency: "USD" });
    expect(readiness()).toEqual(confirmed.readiness);
    expect(shared()).toEqual(confirmed.shared);
    // A saved rule is never suggested over.
    expect(m.suggestedEligibleCash(account(IRA), normalized())).toBeNull();
  });

  it("a cash line in another currency is suggested in that currency, never converted", () => {
    household();
    const eurusd: FxRate = { base: "EUR", quote: "USD", rate: 1.1, asOf: "2026-11-30", source: "Manual" };
    m.useAtlasStore.setState({ fxRates: [eurusd], holdings: store(m).holdings.map((h) => (h.id === IRA_CASH ? { ...h, currency: "EUR", nativeMarketValue: 962 } : h)) });
    expect(m.suggestedEligibleCash(account(IRA), normalized())).toEqual({ cashHoldingId: IRA_CASH, name: "Cash & Money Market", amount: 962, currency: "EUR" });
    expect(m.eligibleCashFunding(m.suggestedEligibleCash(account(IRA), normalized())!)).toEqual({ cashHoldingId: IRA_CASH, reserve: 0, reserveCurrency: "EUR" });
  });

  it("gives no suggestion when the cash can't be valued, isn't there, isn't the account's own or isn't one line", () => {
    household();
    const none = (edit: (hs: Holding[], as: Account[]) => { holdings?: Holding[]; accounts?: Account[] }) => {
      household();
      const patch = edit(store(m).holdings, store(m).accounts);
      m.useAtlasStore.setState(patch as never);
      return m.suggestedEligibleCash(account(IRA), normalized());
    };
    // Missing FX: a EUR line with no EUR/USD rate.
    expect(none((hs) => ({ holdings: hs.map((h) => (h.id === IRA_CASH ? { ...h, currency: "EUR" } : h)) }))).toBeNull();
    // No cash line in the account.
    expect(none((hs) => ({ holdings: hs.filter((h) => h.id !== IRA_CASH) }))).toBeNull();
    // Only another account's cash (the brokerage's line is still there): never borrowed.
    expect(none((hs) => ({ holdings: hs.filter((h) => h.id !== IRA_CASH) }))).toBeNull();
    expect(store(m).holdings.some((h) => h.id === CASH_ID)).toBe(true);
    // Two cash lines: which one funds the account is the advisor's choice.
    expect(none((hs) => ({ holdings: [...hs, { ...hs.find((h) => h.id === IRA_CASH)!, id: "h_ira_cash_2", assetName: "Second sweep" }] }))).toBeNull();
    // A zero or negative balance.
    expect(none((hs) => ({ holdings: hs.map((h) => (h.id === IRA_CASH ? { ...h, nativeMarketValue: 0 } : h)) }))).toBeNull();
    expect(none((hs) => ({ holdings: hs.map((h) => (h.id === IRA_CASH ? { ...h, nativeMarketValue: -50 } : h)) }))).toBeNull();
    // A liability account, or a cash line that is a liability.
    expect(none((_, as) => ({ accounts: as.map((a) => (a.id === IRA ? { ...a, isLiabilityAccount: true } : a)) }))).toBeNull();
    expect(none((hs) => ({ holdings: hs.map((h) => (h.id === IRA_CASH ? { ...h, isLiability: true } : h)) }))).toBeNull();
    // A saved rule, even one waiting to be restated, is never suggested over.
    expect(none((_, as) => ({ accounts: as.map((a) => (a.id === IRA ? { ...a, funding: { cashHoldingId: IRA_CASH, reserve: 10, reserveCurrency: "GBP" as const } } : a)) }))).toBeNull();
  });
});

/** A fictional statement read and converted as the import does, before it's loaded. */
async function statement(lines: string[], review = {}) {
  const r = m.parseStatementPdf(await m.readPdfInNode(textPdf(lines)), "fictional");
  return m.extractionToWorkspace(await r, { fileName: "fictional-statement.pdf", reportingCurrency: "USD", review });
}
const fx = () => ({ rates: store(m).fxRates, reportingCurrency: store(m).client.proposalOutputCurrency });

describe("confirming statement values at the end of import review", () => {
  it("a reconciled statement's clean values are eligible, as of its date", async () => {
    store(m).startNewClient();
    const ws = await statement(OKAFOR_IRA_LINES);
    expect(ws.sourceDocument.importCompleteness?.status).toBe("complete");
    const c = m.statementConfirmation(ws.holdings, ws.sourceDocument, fx());
    expect(c.asOf).toBe("2026-11-30");
    expect(c.eligibleIds.sort()).toEqual(ws.holdings.map((h) => h.id).sort());
    expect(c.ownCheck).toBe(0);
  });

  it("records the bulk confirm's own record after the import is saved, and nothing before", async () => {
    store(m).startNewClient();
    const ws = await statement(OKAFOR_BROKERAGE_LINES);
    const c = m.statementConfirmation(ws.holdings, ws.sourceDocument, fx());
    // The statement reconciles and all eight values are clean (the bond's quantity × price is per 100 of face value).
    expect(c.eligibleIds).toHaveLength(8);
    expect(c.ownCheck).toBe(0);
    // Before the import is saved there is nothing to confirm.
    expect(store(m).confirmStatementValues(ws.sourceDocument.id, c.eligibleIds)).toEqual([]);
    store(m).addImportedToEngagement(ws);
    const beforeReadiness = readiness();
    expect(beforeReadiness.find((x) => x.code === "unverified_holdings")?.passed).toBe(false);
    const ids = store(m).confirmStatementValues(ws.sourceDocument.id, c.eligibleIds);
    expect(ids.sort()).toEqual([...c.eligibleIds].sort());
    const viaImport = store(m).holdings;

    // The same values confirmed with Accounts & Assets' bulk confirm (setHoldingsVerification) give the same records.
    store(m).startNewClient();
    store(m).addImportedToEngagement(ws);
    store(m).setHoldingsVerification(c.eligibleIds, "advisor_approved");
    expect(store(m).holdings).toEqual(viaImport);
    for (const h of viaImport) expect(h.advisorVerification).toBe(c.eligibleIds.includes(h.id) ? "advisor_approved" : "unverified");
  });

  it("a statement whose total doesn't reconcile has no eligible values", async () => {
    store(m).startNewClient();
    const ws = await statement(IMPORT_REVIEW_LINES);
    expect(ws.sourceDocument.importCompleteness).toMatchObject({ status: "incomplete", reason: "total_mismatch" });
    const c = m.statementConfirmation(ws.holdings, ws.sourceDocument, fx());
    expect(c.eligibleIds).toEqual([]);
    expect(c.ownCheck).toBe(ws.holdings.length);
    store(m).addImportedToEngagement(ws);
    // Even ids the review never showed as eligible are refused by the recount.
    expect(store(m).confirmStatementValues(ws.sourceDocument.id, ws.holdings.map((h) => h.id))).toEqual([]);
    expect(store(m).holdings.every((h) => h.advisorVerification === "unverified")).toBe(true);
  });

  it("a value the advisor entered in review is left for its own check, even once the total reconciles", async () => {
    store(m).startNewClient();
    const r = await m.parseStatementPdf(await m.readPdfInNode(textPdf(IMPORT_REVIEW_LINES)), "fictional");
    const fund = r.accounts.flatMap((a) => a.holdings).find((h) => h.symbol === "HPIFX")!;
    const ws = m.extractionToWorkspace(r, { fileName: "fictional-statement.pdf", reportingCurrency: "USD", review: { entered: { [fund.id]: 25_000 } } });
    expect(ws.sourceDocument.importCompleteness?.status).toBe("complete");
    const c = m.statementConfirmation(ws.holdings, ws.sourceDocument, fx());
    const entered = ws.holdings.find((h) => h.valuationSource.kind === "advisor_entered")!;
    expect(c.eligibleIds).not.toContain(entered.id);
    expect(c.eligibleIds.length).toBe(ws.holdings.length - 1);
    expect(c.ownCheck).toBe(1);
  });

  it("an other-currency value that can't be verified against the total keeps every value out", async () => {
    store(m).startNewClient();
    const r = await m.parseStatementPdf(await m.readPdfInNode(textPdf(CAD_ROW_LINES)), "fictional");
    const cad = r.accounts.flatMap((a) => a.holdings).find((h) => h.symbol === "MAPL")!;
    const ws = m.extractionToWorkspace(r, { fileName: "fictional-statement.pdf", reportingCurrency: "USD", review: { entered: { [cad.id]: 25 } } });
    expect(ws.sourceDocument.importCompleteness).toMatchObject({ status: "incomplete", reason: "total_unverified" });
    expect(m.statementConfirmation(ws.holdings, ws.sourceDocument, fx()).eligibleIds).toEqual([]);
  });

  it("a flagged, unvalued, undated, already-confirmed or other-date value is left for its own check", async () => {
    store(m).startNewClient();
    m.useAtlasStore.setState({ fxRates: [] });
    const ws = await statement(OKAFOR_IRA_LINES);
    const [a, b, c, d, e] = ws.holdings;
    const edited: Holding[] = [
      { ...a, currency: "EUR" }, // no EUR/USD rate: not valued in the reporting currency
      { ...b, priceFreshness: "stale" },
      { ...c, valuationDate: undefined },
      { ...d, valuationDate: "2026-11-15" },
      ...(e ? [e] : []),
    ];
    const res = m.statementConfirmation(edited, ws.sourceDocument, fx());
    expect(res.eligibleIds).toEqual(e ? [e.id] : []);
    expect(res.ownCheck).toBe(4);
    const issue = m.statementConfirmation([{ ...a, dataQuality: [{ code: "MISSING_CURRENCY", severity: "info", message: "Currency not in the file; assumed USD." }] }], ws.sourceDocument, fx());
    expect(issue.eligibleIds).toEqual([]);
    const done = m.statementConfirmation([{ ...a, advisorVerification: "advisor_reviewed" }], ws.sourceDocument, fx());
    expect(done).toMatchObject({ eligibleIds: [], ownCheck: 0 });
    const otherDoc = m.statementConfirmation([{ ...a, sourceTrace: { ...a.sourceTrace!, sourceDocumentId: "sd_other" } }], ws.sourceDocument, fx());
    expect(otherDoc).toMatchObject({ eligibleIds: [], ownCheck: 0 });
  });

  it("the review step names the date and the count, and what still needs its own check", async () => {
    store(m).startNewClient();
    const ws = await statement(OKAFOR_IRA_LINES);
    const c = m.statementConfirmation(ws.holdings, ws.sourceDocument, fx());
    const off = html(React.createElement(m.StatementConfirmStep, { confirmation: c, total: ws.holdings.length, confirmed: false, onChange: () => {} }));
    expect(off).not.toContain("<!-- -->");
    expect(off).toContain("Confirm statement values as of Nov 30, 2026");
    expect(off).toContain(`${c.eligibleIds.length} of ${ws.holdings.length}`);
    const on = html(React.createElement(m.StatementConfirmStep, { confirmation: c, total: ws.holdings.length, confirmed: true, onChange: () => {} }));
    expect(on).toContain("Undo");
    const none = html(React.createElement(m.StatementConfirmStep, { confirmation: { asOf: null, eligibleIds: [], ownCheck: 3 }, total: 3, confirmed: false, onChange: () => {} }));
    expect(none).not.toContain("Confirm statement values");
    expect(none).toContain("None of these values can be confirmed yet. Values can be confirmed here only when they add up to the statement total and pass every check.");
    expect(none).toContain("Accounts &amp; Assets");
  });
});

// Fix round 1: the confirmation covers exactly the values the review showed, matched to the saved holdings by their
// source rows; a recount on saved state can only narrow it, and the advisor is told when it does.
describe("confirming exactly the values shown", () => {
  it("records only the shown values when the saved engagement would allow more (Load as new client)", async () => {
    store(m).startNewClient();
    // The engagement open during the review has no EUR/USD rate, so a EUR line isn't valued and isn't shown.
    m.useAtlasStore.setState({ fxRates: [] });
    const r = await m.parseStatementPdf(await m.readPdfInNode(textPdf(OKAFOR_IRA_LINES)), "fictional");
    const convert = () => {
      const ws = m.extractionToWorkspace(r, { fileName: "fictional-statement.pdf", reportingCurrency: "USD" });
      // A fictional EUR line in the same statement (the statement total is in USD; the line is the same row in EUR).
      return { ...ws, holdings: ws.holdings.map((h, i) => (i === 0 ? { ...h, currency: "EUR" } : h)) };
    };
    const preview = convert();
    const shownIds = m.statementConfirmation(preview.holdings, preview.sourceDocument, fx()).eligibleIds;
    expect(shownIds).toHaveLength(preview.holdings.length - 1);
    const rows = m.shownStatementRows(preview.holdings, shownIds);
    expect(rows).toHaveLength(shownIds.length);

    // The load converts again (new ids) into a new engagement that now has the rate: the recount would allow all four.
    const loaded = convert();
    expect(loaded.holdings.map((h) => h.id)).not.toEqual(preview.holdings.map((h) => h.id));
    store(m).loadImportedEngagement(loaded);
    m.useAtlasStore.setState({ fxRates: [{ base: "EUR", quote: "USD", rate: 1.1, asOf: "2026-11-30", source: "Manual" }] });
    expect(m.statementConfirmation(store(m).holdings, loaded.sourceDocument, fx()).eligibleIds).toHaveLength(loaded.holdings.length);

    const matched = m.matchShownRows(loaded.holdings, rows);
    expect(matched).toEqual(loaded.holdings.slice(1).map((h) => h.id));
    const recorded = store(m).confirmStatementValues(loaded.sourceDocument.id, matched);
    expect(recorded.sort()).toEqual([...matched].sort());
    expect(store(m).holdings.find((h) => h.id === loaded.holdings[0].id)!.advisorVerification).toBe("unverified");
    expect(m.statementConfirmedNotice(recorded.length, "2026-11-30", rows.length - recorded.length)).toBe("3 statement values confirmed as of Nov 30, 2026.");
  });

  it("a shown value that no longer passes on saved state isn't recorded, and the advisor is told", async () => {
    store(m).startNewClient();
    const ws = await statement(OKAFOR_IRA_LINES);
    const shownIds = m.statementConfirmation(ws.holdings, ws.sourceDocument, fx()).eligibleIds;
    const rows = m.shownStatementRows(ws.holdings, shownIds);
    store(m).addImportedToEngagement(ws);
    m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.id === ws.holdings[1].id ? { ...h, priceFreshness: "stale" as const } : h)) });
    const recorded = store(m).confirmStatementValues(ws.sourceDocument.id, m.matchShownRows(ws.holdings, rows));
    expect(recorded).toHaveLength(rows.length - 1);
    expect(recorded).not.toContain(ws.holdings[1].id);
    expect(m.statementConfirmedNotice(recorded.length, "2026-11-30", rows.length - recorded.length)).toBe(
      "3 statement values confirmed as of Nov 30, 2026. 1 value you confirmed in review no longer passes every check, so it still needs its own check on Accounts & Assets."
    );
  });

  it("a row that doesn't match what was shown is never matched", async () => {
    store(m).startNewClient();
    const ws = await statement(OKAFOR_IRA_LINES);
    const rows = m.shownStatementRows(ws.holdings, ws.holdings.map((h) => h.id));
    const changed = ws.holdings.map((h, i) => (i === 2 ? { ...h, nativeMarketValue: h.nativeMarketValue + 1 } : h));
    expect(m.matchShownRows(changed, rows)).toEqual(ws.holdings.filter((_, i) => i !== 2).map((h) => h.id));
    expect(m.matchShownRows(ws.holdings.slice(1), rows)).toEqual([]);
  });

  it("a financial plan's values are never eligible here", async () => {
    store(m).startNewClient();
    const { PLAN_PDF } = await import("../fixtures/financialPlanSample");
    const r = m.parseStatementPdf(PLAN_PDF, "fictional-plan");
    const ws = m.extractionToWorkspace(await r, { fileName: "fictional-plan.pdf", reportingCurrency: "USD" });
    expect(ws.sourceDocument.extraction?.documentKind).toBe("financial_plan_lifeview");
    expect(m.statementConfirmation(ws.holdings, ws.sourceDocument, fx()).eligibleIds).toEqual([]);
  });
});
