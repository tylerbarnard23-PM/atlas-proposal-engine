import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SecurityClassification } from "@/domain/classification";
import { ACC, BONDS, EQUITY, NOW, load, portfolio, store } from "./support/allocationFixture";

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

// PR 5a (docs/roadmap/MCP_EVIDENCE.md): what a share carries. Reviewed extended discovery answers with identifying
// details removed, classifications masked, and the two sharing modes, re-applied by the server to an over-full upload.
// Fictional data only.

const storage = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k), clear: () => storage.clear(), key: () => null, length: 0 });

beforeEach(() => {
  vi.resetModules();
  storage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const SECRET = {
  outside: "Harbor Fictional Bank brokerage no. 99-1234",
  doc: "okafor-risk-questionnaire-2026.pdf",
  position: "Brightmere Industries (fictional)",
  issuer: "Quartzline Instruments Inc. (fictional)",
  figi: "BBG0ZZQT0001",
  cik: "0009990001",
  fundTop: "Zyloquant Computing Corp (fictional)",
  ticker: "ZZQT",
};

const quartz = (m: Pick<typeof import("@/engines/securityClassification"), "sicIndustry">): SecurityClassification => ({
  key: `ticker:${SECRET.ticker}`,
  securityType: "stock",
  assetClass: "equity",
  issuerName: SECRET.issuer,
  identifiers: { cik: SECRET.cik, figi: SECRET.figi },
  issuerCountry: "US",
  issuerLocationCode: "CA",
  currency: "USD",
  industry: m.sicIndustry("3571", "ELECTRONIC COMPUTERS")!,
  provenance: { status: "verified", source: "synthetic_fixture", sourceDetail: "SEC EDGAR shape, fictional issuer", effectiveDate: "2026-12-01" },
  corrections: [],
});
const bondFund = (): SecurityClassification => ({
  key: `holding:${BONDS}`,
  securityType: "etf",
  assetClass: "fixed_income",
  currency: "USD",
  fund: {
    asOf: "2026-09-30",
    source: "N-PORT (fictional fixture)",
    method: "holdings",
    coveragePct: 90,
    weights: [{ dimension: "country", bucket: "US", pct: 90 }],
    topHoldings: [{ key: "cusip:999000101", name: SECRET.fundTop, pct: 4 }],
    caveat: "Synthetic data for testing.",
  },
  provenance: { status: "verified", source: "synthetic_fixture", effectiveDate: "2026-09-30" },
  corrections: [],
});

/** The Okafor-style fictional brief with every extended answer that can carry identifying detail, reviewed. */
async function setup() {
  const m = { ...(await load()), ...(await import("@/engines/securityClassification")) };
  portfolio(m, "growth", (s) => {
    s.setDiscoveryAnswer("household", { members: [{ relationship: "client", age: 52, employment: "employed" }, { relationship: "spouse_partner", age: 50, employment: "self_employed" }] });
    s.setDiscoveryAnswer("reserve", { amount: 40_000, currency: "USD", location: "stratovell_account", accountId: ACC, targetMonths: 6 });
    s.setDiscoveryAnswer("outsideAssets", { items: [{ type: "held_away_account", description: SECRET.outside, value: 120_000, currency: "USD", asOf: "2026-11-30", source: "statement" }] });
    s.setDiscoveryAnswer("externalProfiles", { profiles: [{ provider: "Fictional Profiler", date: "2026-10-01", result: "Balanced", scale: "1-5", documentRef: SECRET.doc }] });
    s.setDiscoveryAnswer("concentrations", {
      positions: [
        // Keyed as the screens key them (concentratedPositions: the identifier, else the name).
        { key: SECRET.ticker, label: "Fictional Equity Fund", intent: "keep", reasons: ["low_cost_basis"] },
        { key: "ticker:ZZBI", label: SECRET.position, intent: "reduce_gradually", reasons: ["employer_stock"], constraints: "Blackout until March." },
      ],
    });
    s.setDiscoveryAnswer("behaviour", { declineResponse: "wait", feeling: "balance", tolerableFall: "10_20", pastDecline: "held", pastDeclineWhen: "In 2020 they held on." });
    s.setDiscoveryAnswer("preferences", { management: "either", values: "Avoid tobacco where practical." });
  });
  // Recorded after the review: withheld whole.
  store(m).setDiscoveryAnswer("cashFlow", { incomes: [{ source: "employment", amount: 15_000, currency: "USD", frequency: "monthly", stability: "stable" }] });
  expect(store(m).recordClassification(quartz(m))).toMatchObject({ ok: true });
  expect(store(m).recordClassification(bondFund())).toMatchObject({ ok: true });
  // The equity holding carries the ticker the classification is keyed by.
  m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.id === EQUITY ? { ...h, identifier: { type: "ticker", value: SECRET.ticker } } : h)) as never });
  const { copilotRequest } = await import("@/copilot/request");
  const C = await import("@/copilot/connectorInputs");
  const snapshot = copilotRequest(store(m), "").snapshot;
  return { m, C, snapshot };
}

describe("PR 5a: the share carries reviewed extended answers, minimised", () => {
  it("shares reviewed extended answers and withholds one recorded after the review", async () => {
    const { C, snapshot } = await setup();
    const { inputs } = C.connectorShare(snapshot, { salt: "s".repeat(32) });
    const d = inputs.client.discovery!;
    expect(d.household?.members.map((x) => x.relationship)).toEqual(["client", "spouse_partner"]);
    expect(d.answers.household?.status).toBe("answered");
    expect(d.outsideAssets?.items[0]).toMatchObject({ type: "held_away_account", value: 120_000, currency: "USD", source: "statement" });
    expect(d.cashFlow).toBeUndefined();
    expect(d.answers.cashFlow).toBeUndefined();
    expect(d.withheldFromShare).toContain("cashFlow");
  });

  it("never carries an outside institution, the reserve's account, an external profile's document or an unheld position's name", async () => {
    const { C, snapshot } = await setup();
    const { inputs } = C.connectorShare(snapshot, { salt: "s".repeat(32) });
    const text = JSON.stringify(inputs);
    for (const leak of [SECRET.outside, SECRET.doc, SECRET.position, "ZZBI", ACC]) expect(text).not.toContain(leak);
    const d = inputs.client.discovery!;
    expect(d.reserve).toEqual({ amount: 40_000, currency: "USD", location: "stratovell_account", targetMonths: 6 });
    expect(d.externalProfiles).toEqual([{ provider: "Fictional Profiler", date: "2026-10-01", result: "Balanced", scale: "1-5" }]);
    expect(d.concentrations?.positions.map((p) => [p.key, p.label])).toEqual([["Holding 1", "Holding 1"], ["position:2", "Position 2"]]);
    // "Keep" put the position on Securities to retain (by its ticker): shared as the holding's label.
    expect(d.securitiesToRetain).toEqual(["Holding 1"]);
  });

  it("lists every shared piece of new free text on the consent page, word for word", async () => {
    const { C, snapshot } = await setup();
    const preview = C.connectorPreview(C.connectorShare(snapshot, { salt: "s".repeat(32) }).inputs);
    const texts = preview.freeText.map((f) => f.text);
    for (const t of ["In 2020 they held on.", "Avoid tobacco where practical.", "Blackout until March.", "Fixture: the advisor's documented assessment for this test."]) expect(texts).toContain(t);
    expect(preview.mode).toBe("private");
    expect(preview.namedSecurities).toEqual([]);
  });
});

describe("PR 5a: classifications and the two sharing modes", () => {
  it("private (the default): classifications keyed by the masked holding, with no issuer name, identifier, location code or fund constituent", async () => {
    const { C, snapshot } = await setup();
    const { inputs } = C.connectorShare(snapshot, { salt: "s".repeat(32) });
    expect(inputs.share).toEqual({ mode: "private", named: [] });
    const text = JSON.stringify(inputs);
    for (const leak of [SECRET.issuer, SECRET.figi, SECRET.cik, SECRET.fundTop, SECRET.ticker, "Fictional Equity Fund", EQUITY, BONDS]) expect(text).not.toContain(leak);
    const eq = inputs.holdings.find((h) => h.assetClass === "equity")!;
    const c = inputs.classifications!.find((x) => x.key === `holding:${eq.id}`)!;
    expect(c).toMatchObject({ securityType: "stock", issuerCountry: "US", industry: { scheme: "sec_sic", code: "3571" }, provenance: { status: "verified" } });
    const fund = inputs.classifications!.find((x) => x.fund)!;
    expect(fund.fund).toMatchObject({ coveragePct: 90, weights: [{ dimension: "country", bucket: "US", pct: 90 }] });
    expect(fund.fund!.topHoldings).toBeUndefined();
  });

  it("finds a holding's record under the one key rule, as exposure does, whatever its key's casing (#161)", async () => {
    const { C, snapshot } = await setup();
    const rec = snapshot.classifications!.find((x) => x.key === `ticker:${SECRET.ticker}`)!;
    rec.key = `TICKER:${SECRET.ticker.toLowerCase()}`;
    const { inputs } = C.connectorShare(snapshot, { salt: "s".repeat(32) });
    const eq = inputs.holdings.find((h) => h.assetClass === "equity")!;
    expect(inputs.classifications!.find((x) => x.key === `holding:${eq.id}`)).toMatchObject({ securityType: "stock", issuerCountry: "US" });
  });

  it("security-specific: only the ticked holding keeps its name, its ticker and its issuer's name", async () => {
    const { C, snapshot } = await setup();
    const { inputs } = C.connectorShare(snapshot, { salt: "s".repeat(32), share: { mode: "security_specific", named: [EQUITY] } });
    const eq = inputs.holdings.find((h) => h.assetClass === "equity")!;
    const bond = inputs.holdings.find((h) => h.assetClass === "fixed_income")!;
    expect(eq.assetName).toBe("Fictional Equity Fund");
    expect(eq.identifier).toEqual({ type: "ticker", value: SECRET.ticker });
    expect(bond.assetName).toBe("Holding 2");
    expect(inputs.share).toEqual({ mode: "security_specific", named: [eq.id] });
    const text = JSON.stringify(inputs);
    expect(text).toContain(SECRET.issuer);
    for (const leak of [SECRET.figi, SECRET.cik, SECRET.fundTop, "Fictional Core Bond Fund"]) expect(text).not.toContain(leak);
    expect(C.connectorPreview(inputs).namedSecurities).toEqual([{ label: "Holding 1", name: "Fictional Equity Fund" }]);
  });

  it("the server re-applies the recorded mode: an over-full private upload loses every name", async () => {
    const { C, snapshot } = await setup();
    const { inputs } = C.connectorShare(snapshot, { salt: "s".repeat(32) });
    const overFull = structuredClone(inputs) as typeof inputs & Record<string, unknown>;
    overFull.holdings[0] = { ...overFull.holdings[0], assetName: "Fictional Equity Fund", identifier: { type: "ticker", value: SECRET.ticker } } as never;
    overFull.classifications![0] = { ...overFull.classifications![0], issuerName: SECRET.issuer, identifiers: { figi: SECRET.figi } } as never;
    (overFull.client.discovery!.outsideAssets!.items[0] as Record<string, unknown>).description = SECRET.outside;
    const again = C.connectorInputs(overFull as never);
    const text = JSON.stringify(again);
    for (const leak of ["Fictional Equity Fund", SECRET.ticker, SECRET.issuer, SECRET.figi, SECRET.outside]) expect(text).not.toContain(leak);
    // The tampered answer no longer matches its review, so it is withheld whole; an honest upload re-applies unchanged.
    expect(again.client.discovery!.outsideAssets).toBeUndefined();
    expect(again.client.discovery!.withheldFromShare).toContain("outsideAssets");
    expect(C.connectorInputs(inputs as never)).toEqual(inputs);
  });

  it("the server keeps a name only for a holding the recorded security-specific share named", async () => {
    const { C, snapshot } = await setup();
    const { inputs } = C.connectorShare(snapshot, { salt: "s".repeat(32), share: { mode: "security_specific", named: [EQUITY] } });
    const overFull = structuredClone(inputs);
    const bondIx = overFull.holdings.findIndex((h) => h.assetClass === "fixed_income");
    overFull.holdings[bondIx] = { ...overFull.holdings[bondIx], assetName: "Fictional Core Bond Fund" } as never;
    const again = C.connectorInputs(overFull as never);
    expect(again.holdings.find((h) => h.assetClass === "equity")!.assetName).toBe("Fictional Equity Fund");
    expect(JSON.stringify(again)).not.toContain("Fictional Core Bond Fund");
    expect(again).toEqual(inputs);
  });

  it("a share made before this change (no mode recorded) reads as private", async () => {
    const { C, snapshot } = await setup();
    const { inputs } = C.connectorShare(snapshot, { salt: "s".repeat(32) });
    const old = structuredClone(inputs) as unknown as Record<string, unknown>;
    delete old.share;
    delete old.classifications;
    const again = C.connectorInputs(old as never);
    expect(again.share).toEqual({ mode: "private", named: [] });
    expect(again.classifications).toEqual([]);
  });
});

describe("PR 5a: the engagement's sharing mode", () => {
  it("is private until chosen; the store keeps only holdings that exist; the share build follows it", async () => {
    const { m } = await setup();
    const { buildShare } = await import("@/components/connector/shareBuild");
    const salt = "a".repeat(32);
    expect(store(m).shareSettings).toBeUndefined();
    const before = buildShare(store(m), salt, false);
    expect(before.preview.mode).toBe("private");
    store(m).setShareSettings({ mode: "security_specific", named: [EQUITY, EQUITY, "h_gone"] });
    expect(store(m).shareSettings).toEqual({ mode: "security_specific", named: [EQUITY] });
    const after = buildShare(store(m), salt, false);
    expect(after.preview.namedSecurities).toEqual([{ label: "Holding 1", name: "Fictional Equity Fund" }]);
    // A different copy: the advisor's consent to the private one doesn't cover it.
    expect(JSON.stringify(after.inputs)).not.toBe(JSON.stringify(before.inputs));
    store(m).setShareSettings({ mode: "private", named: [EQUITY] });
    expect(store(m).shareSettings).toEqual({ mode: "private", named: [] });
  });

  it("security-specific with nothing named in scope shares as private", async () => {
    const { C, snapshot } = await setup();
    const { inputs } = C.connectorShare(snapshot, { salt: "s".repeat(32), share: { mode: "security_specific", named: ["h_not_in_scope"] } });
    expect(inputs.share).toEqual({ mode: "private", named: [] });
    expect(C.connectorPreview(inputs).mode).toBe("private");
  });

  it("starting a new client never keeps the last engagement's choice", async () => {
    const { blankWorkspace } = await import("@/store/blankWorkspace");
    expect("shareSettings" in blankWorkspace()).toBe(true);
    expect(blankWorkspace().shareSettings).toBeUndefined();
  });
});

