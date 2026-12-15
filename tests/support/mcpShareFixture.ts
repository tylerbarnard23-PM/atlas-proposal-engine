import { expect } from "vitest";
import type { SecurityClassification } from "@/domain/classification";
import { ACC, BONDS, EQUITY, load, portfolio, store } from "./allocationFixture";

// PR 5 (docs/roadmap/MCP_EVIDENCE.md): an Okafor-style fictional brief with every extended answer that can carry
// identifying detail, reviewed, and two classifications. Test files keep their own zustand mock and storage stub.

export const SECRET = {
  outside: "Harbor Fictional Bank brokerage no. 99-1234",
  doc: "okafor-risk-questionnaire-2026.pdf",
  position: "Brightmere Industries (fictional)",
  issuer: "Quartzline Instruments Inc. (fictional)",
  figi: "BBG0ZZQT0001",
  cik: "0009990001",
  fundTop: "Zyloquant Computing Corp (fictional)",
  ticker: "ZZQT",
};

export const quartz = (m: Pick<typeof import("@/engines/securityClassification"), "sicIndustry">): SecurityClassification => ({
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
export const bondFund = (): SecurityClassification => ({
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
export async function setup() {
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
export { ACC, BONDS, EQUITY };
