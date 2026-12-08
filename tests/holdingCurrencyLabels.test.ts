import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import type { ApprovedSnapshot, Recommendation } from "@/domain/types";
import { ACC, BONDS, EQUITY, NOW, holding, load as loadFixture, portfolio, store, textOf } from "./support/allocationFixture";

vi.mock("puppeteer-core", async () => (await import("./support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("./support/fakeChromium")).chromiumPathModule);
vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

// #137 (docs/roadmap/HOLDING_CURRENCY_LABELS.md): a holding's value in original currency, approved value and reporting value are
// each printed with their own currency, on Accounts & Assets and in the client PDF's holdings appendix. Display only.
// Fictional holdings reported in USD: a CAD bond fund whose value in original currency is CAD 170,000 and whose value was approved
// at EUR 100,000 (EUR/USD 1.0800, so USD 108,000; a CAD/USD rate is stored too), and the #137 repro, a CAD fund entered
// at CAD 25.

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
  (globalThis as { window?: unknown }).window = { localStorage: s, location: { search: "" } };
  return s;
});

beforeEach(async () => {
  vi.resetModules();
  storage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  (await import("./support/fakeChromium")).chromium.reset();
});
afterEach(() => vi.useRealTimers());

async function load() {
  return {
    ...(await loadFixture()),
    fake: (await import("./support/fakeChromium")).chromium,
    ...(await import("@/engines/snapshotRecord")),
    ...(await import("@/engines/holdingCurrencyLabels")),
    ...(await import("@/components/review/ValueReviewTable")),
  };
}
type M = Awaited<ReturnType<typeof load>>;

const T = "2026-11-27T12:00:00Z";
const RATE_DAY = "2026-11-26T16:00:00Z";
const RATES = [
  { base: "EUR", quote: "USD", rate: 1.08, asOf: RATE_DAY, source: "ECB" },
  { base: "CAD", quote: "USD", rate: 0.73, asOf: RATE_DAY, source: "ECB" },
];
const MAPLE = "h_maple_bond_fund";
const approvedIn = (amount: number, currency: string) => ({ amount, currency, source: { kind: "statement", asOf: "2026-10-31", confidence: "high" }, lockedAt: T, lockedBy: "Fictional Approver" });

function mixed(m: M, rates: object[] = RATES) {
  portfolio(m, "growth");
  m.useAtlasStore.setState({
    holdings: [
      holding(EQUITY, "Fictional Equity Fund", "equity", 350_000),
      holding(BONDS, "Fictional Core Bond Fund", "fixed_income", 170_000, { currency: "CAD", proposalApprovedValue: approvedIn(100_000, "EUR") }),
      holding(MAPLE, "Fictional Maple Bond Fund", "fixed_income", 25, { currency: "CAD" }),
      holding("h_alloc_cash", "Cash", "cash", 25_000),
    ] as never,
    fxRates: rates as never,
  });
  const rec: Recommendation = {
    id: "rec_trim",
    title: "Trim 10,000 from the equity fund",
    type: "reduce",
    currency: "USD",
    rationale: "Fictional rationale.",
    priority: "medium",
    status: "approved",
    includeInPdf: true,
    approvedByAdvisor: true,
    relatedHoldingId: EQUITY,
    relatedAccountId: ACC,
    actionAmount: 10_000,
    actionAmountUnit: "amount",
    createdAt: T,
    updatedAt: T,
  };
  store(m).upsertRecommendation(rec);
}
const normalized = (m: M) => m.normalizeHoldings(store(m).holdings, store(m).fxRates, "USD");
const byId = (m: M, id: string) => normalized(m).find((h) => h.id === id)!;
function approve(m: M): ApprovedSnapshot {
  const v = store(m).approveVersion("Fictional approval note.");
  if (!v.ok) throw new Error(v.failing.join("; "));
  return v.snapshot;
}
const render = (m: M, v: ApprovedSnapshot, presentation: "issued" | "meeting" = "issued") =>
  textOf(m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, m.snapshotTemplateProps(v, { variant: "final", presentation, issuedAt: NOW.toISOString(), timeZone: "UTC" }) as never)));
const appendix = (t: string) => (t.match(/Appendix — Holdings.*?(?=Appendix — Accounts|$)/) ?? [""])[0];
async function post(body: object, query = "variant=final") {
  const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
  const res = await POST(new Request(`http://localhost/api/proposals/p1/generate-pdf?${query}`, { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "p1" }) });
  return { status: res.status, error: res.status === 200 ? "" : ((await res.json()) as { error: string }).error };
}
const json = <X,>(x: X): X => JSON.parse(JSON.stringify(x));

describe("one labelling rule: each amount with its own currency", () => {
  it("the #137 repro: CAD 25 in a USD report reads CAD 25.00, and its converted value is labelled as converted", async () => {
    const m = await load();
    mixed(m);
    const l = m.holdingAmountLabels(byId(m, MAPLE), "USD");
    expect(l).toEqual({ original: "CAD 25.00", approved: null, reporting: "$18.25", convertedFrom: "CAD", missingRate: null });
    expect(m.reportingLine(l, "USD")).toBe("$18.25 converted from CAD");
  });

  it("statement CAD 170,000, approved EUR 100,000, reported USD 108,000 at EUR/USD 1.0800", async () => {
    const m = await load();
    mixed(m);
    const h = byId(m, BONDS);
    // The engine's own figures: the value used is the approved EUR value, converted at EUR/USD, not CAD/USD.
    expect(h.valuation).toMatchObject({ status: "valued", currency: "EUR", amount: 100_000, rate: 1.08 });
    expect(h.reportingMarketValue).toBeCloseTo(108_000, 6);
    const l = m.holdingAmountLabels(h, "USD");
    expect(l).toEqual({ original: "CAD 170,000.00", approved: "EUR 100,000.00", reporting: "$108,000.00", convertedFrom: "EUR", missingRate: null });
    expect(m.reportingLine(l, "USD")).toBe("$108,000.00 converted from EUR");
    // The table form, with codes throughout.
    expect(m.holdingAmountLabels(h, "USD", { compact: true, codes: true })).toMatchObject({ original: "CAD 170.0K", approved: "EUR 100.0K", reporting: "USD 108.0K" });
  });

  it("a holding in the reporting currency keeps the report's symbol and has no conversion; one with no rate says so", async () => {
    const m = await load();
    mixed(m, [RATES[0]]);
    expect(m.holdingAmountLabels(byId(m, EQUITY), "USD")).toEqual({ original: "$350,000.00", approved: null, reporting: "$350,000.00", convertedFrom: null, missingRate: null });
    const maple = m.holdingAmountLabels(byId(m, MAPLE), "USD");
    expect(maple).toEqual({ original: "CAD 25.00", approved: null, reporting: null, convertedFrom: null, missingRate: "CAD/USD" });
    expect(m.reportingLine(maple, "USD")).toBe("Not converted: no CAD/USD rate, so not valued in USD");
    expect(m.moneyIn(undefined, "CAD", "USD")).toBe("—");
  });
});

describe("Accounts & Assets, Confirm holding values", () => {
  const table = (m: M) =>
    textOf(
      m.renderToStaticMarkup(
        React.createElement(m.ValueReviewTable, { holdings: normalized(m), accounts: store(m).accounts, reportingCurrency: "USD", onDetails: () => undefined })
      )
    );

  it("the CAD row reads CAD 25.00 with its converted value labelled; the mixed row names statement, approved and reporting currencies", async () => {
    const m = await load();
    mixed(m);
    m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => ({ ...h, advisorVerification: "unverified" })) as never });
    const t = table(m);
    expect(t).toContain("CAD 25.00");
    expect(t).toContain("$18.25 converted from CAD");
    expect(t).not.toMatch(/(?<![A-Z]{3} )\$25\.00/);
    expect(t).toContain("CAD 170,000.00");
    expect(t).toContain("Approved EUR 100,000.00");
    expect(t).toContain("$108,000.00 converted from EUR");
    // A USD holding in a USD report: its own symbol, and no conversion line.
    expect(t).toContain("$350,000.00");
    expect(t).not.toContain("converted from USD");
  });

  it("the correction note names the currency it was entered in", async () => {
    const src = (await import("node:fs")).readFileSync("src/components/review/ValueReviewTable.tsx", "utf8");
    expect(src).toMatch(/const was = moneyIn\(h\.nativeMarketValue, h\.currency, reportingCurrency\);/);
    expect(src).not.toMatch(/formatCurrency\(/);
  });
});

describe("the client PDF's holdings appendix", () => {
  it("a new version: statement, approved and reporting values, each with its currency code; under the version's fingerprint", async () => {
    const m = await load();
    mixed(m);
    const v = approve(m);
    expect(v.inputs.holdingCurrencyLabels).toBe("original-approved-reporting-v1");
    const t = render(m, v);
    const a = appendix(t);
    expect(a).toContain("Value in original currency Approved value Reporting value (USD)");
    expect(a).not.toContain("Statement amount");
    expect(a).toMatch(/Fictional Core Bond Fund .*? CAD 170\.0K EUR 100\.0K USD 108\.0K converted from EUR/);
    expect(a).toMatch(/Fictional Maple Bond Fund .*? CAD 25\.0 — USD 18\.25 converted from CAD/);
    expect(a).toMatch(/Fictional Equity Fund .*? USD 350\.0K — USD 350\.0K/);
    expect(a).toContain("Value in original currency: the holding's value in its own currency, as on its statement, as entered or as corrected by the advisor.");
    expect(a).toContain("Approved value: the value approved for this proposal, in its own currency; where there is one, it is the value used.");
    expect(a).not.toContain("Native value");
    expect(t).toContain(v.fingerprint);
  });

  it("a manually entered CAD holding with no source document: Value in original currency, never Statement amount, in the issued PDF", async () => {
    const m = await load();
    mixed(m);
    // As Accounts & Assets → Add holding saves it: entered by the advisor, no statement, no source trace.
    const manual = holding("h_manual_cad", "Fictional Lakeshore Private Note", "fixed_income", 40_000, {
      currency: "CAD",
      country: "CA",
      valuationSource: { kind: "advisor_entered", asOf: "2026-11-20", confidence: "high" },
      quoteType: "advisor_entered",
      valuationDate: "2026-11-20",
    });
    store(m).upsertHolding(manual as never);
    const saved = store(m).holdings.find((h) => h.id === "h_manual_cad")!;
    expect(saved.sourceTrace).toBeUndefined();
    expect(store(m).sourceDocuments).toHaveLength(0);
    expect(m.holdingAmountLabels(byId(m, "h_manual_cad"), "USD")).toEqual({ original: "CAD 40,000.00", approved: null, reporting: "$29,200.00", convertedFrom: "CAD", missingRate: null });
    const v = approve(m);
    // Issued through the final-PDF route, as Review & present does.
    expect((await post({ snapshot: json(v), timeZone: "UTC" })).status).toBe(200);
    const a = appendix(textOf(m.fake.html.at(-1)!));
    expect(a).toContain("Value in original currency Approved value Reporting value (USD)");
    expect(a).toMatch(/Fictional Lakeshore Private Note .*? Fixed Income CAD 40\.0K — USD 29\.2K converted from CAD/);
    expect(a).toContain("as on its statement, as entered or as corrected by the advisor");
    expect(a).not.toMatch(/Statement amount|Native value/);
  });

  it("a workspace rate changed after approval: the reissued appendix is unchanged, at EUR/USD 1.0800", async () => {
    const m = await load();
    mixed(m);
    const v = json(approve(m));
    const before = render(m, store(m).snapshots[0]);
    store(m).setFxRates([{ ...RATES[0], rate: 1.2, asOf: "2026-11-27T10:00:00Z" }, RATES[1]] as never);
    expect(render(m, store(m).snapshots[0])).toBe(before);
    expect((await post({ snapshot: v, timeZone: "UTC" })).status).toBe(200);
    const issued = appendix(textOf(m.fake.html.at(-1)!));
    expect(issued).toContain("CAD 170.0K EUR 100.0K USD 108.0K converted from EUR");
    expect(issued).not.toContain("USD 120.0K");
  });

  it("a version approved before the marker reprints its appendix as approved; the marker is covered by the fingerprint", async () => {
    const m = await load();
    mixed(m);
    const v = approve(m);
    const inputs = { ...v.inputs };
    delete inputs.holdingCurrencyLabels;
    const base = { ...v, inputs };
    const old: ApprovedSnapshot = { ...base, fingerprint: m.snapshotFingerprint(base) };
    expect(m.snapshotIntegrity(old)).toBeNull();
    const a = appendix(render(m, old));
    expect(a).toContain("Currency Native value USD");
    expect(a).toMatch(/Fictional Core Bond Fund .*? CAD \$170\.0K \$108\.0K/);
    expect(a).not.toContain("Value in original currency");
    // Only the appendix differs between the two layouts.
    const strip = (t: string) => t.replace(/Appendix — Holdings.*?(?=Appendix — Accounts|$)/, "").replaceAll(v.fingerprint, "").replaceAll(old.fingerprint, "");
    expect(strip(render(m, old))).toBe(strip(render(m, v)));
    const unknown = json(v) as unknown as { inputs: Record<string, unknown> };
    unknown.inputs.holdingCurrencyLabels = "original-approved-reporting-v9";
    expect(await post({ snapshot: unknown })).toMatchObject({ status: 422, error: expect.stringMatching(/Not a valid approved version/) });
    const stripped = json(v);
    delete stripped.inputs.holdingCurrencyLabels;
    expect(await post({ snapshot: stripped })).toMatchObject({ status: 422, error: expect.stringMatching(/don't match its fingerprint/) });
  });

  it("a workspace draft from the route uses the new labels", async () => {
    const m = await load();
    mixed(m);
    const s = store(m);
    const state = { client: s.client, advisor: s.advisor, accounts: s.accounts, holdings: s.holdings, recommendations: s.recommendations, disclosures: s.disclosures, fxRates: s.fxRates, sourceDocuments: s.sourceDocuments, sections: s.proposalSections, proposal: s.proposal };
    expect((await post({ state, timeZone: "UTC" }, "variant=draft")).status).toBe(200);
    const a = appendix(textOf(m.fake.html.at(-1)!));
    expect(a).toContain("CAD 170.0K EUR 100.0K USD 108.0K converted from EUR");
  });

  it("a backup with a marked version restores; the marker survives export and parse", async () => {
    const m = await load();
    mixed(m);
    const v = approve(m);
    const ids = store(m).disclosures.map((d) => d.id);
    const exported = m.exportBackup(store(m) as never, NOW, { disclosureIds: ids });
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    const parsed = m.parseBackup(m.serializeBackup(exported.backup), { disclosureIds: ids });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const restored = parsed.backup.engagement.snapshots.find((s) => s.id === v.id)!;
    expect(restored.inputs.holdingCurrencyLabels).toBe("original-approved-reporting-v1");
    expect(m.snapshotIntegrity(restored as ApprovedSnapshot)).toBeNull();
  });
});
