import { beforeEach, describe, expect, it, vi } from "vitest";
import { account, holding, load, store, type M } from "./support/allocationFixture";
import { AAPL, MSFT, NVDA, OKAFOR_ACC, OKAFOR_HOLDINGS, okafor } from "./support/okaforFixture";

// Task 5 (finding B): what must be settled before an update is shared with Claude, built only from the existing
// validators. Fictional Okafor data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

const NOW = new Date("2026-12-12T12:00:00Z");
const checks = async (m: M) => (await import("@/engines/shareChecks")).shareChecks(store(m), { now: NOW });
const ids = async (m: M) => (await checks(m)).map((c) => c.id);
const RETAINED = ["Apple Inc.", "NVIDIA Corporation", "Microsoft Corporation"];
/** The retained positions' share of the Okafor investments, from the fixture's own figures. */
const RETAINED_PCT = (() => {
  const total = OKAFOR_HOLDINGS.reduce((n, h) => n + h.value, 0);
  const kept = OKAFOR_HOLDINGS.filter((h) => [AAPL, NVDA, MSFT].includes(h.id)).reduce((n, h) => n + h.value, 0);
  return Math.round((kept / total) * 100);
})();

/** Okafor with a tax treatment and cost basis on file, so only what a test sets up is open. */
function settled(m: M, edit?: Parameters<typeof okafor>[1]) {
  okafor(m, (s) => {
    s.recordAccountTaxTreatment(OKAFOR_ACC, "taxable");
    for (const h of OKAFOR_HOLDINGS) if (h.cls !== "cash") s.recordHoldingCostBasis(h.id, "unknown");
    edit?.(s);
  });
}

let m: M;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  m = await load();
});

describe("pre-share checks on the Okafor engagement", () => {
  it("has nothing open once the brief, tax facts and values are settled", async () => {
    settled(m);
    expect(await checks(m)).toEqual([]);
  });

  it("requires the currency of a withdrawal, naming its amount", async () => {
    settled(m, (s) => s.setDiscoveryAnswer("liquidity", { need: "planned", amount: 15_000, timing: "within_1_year" }));
    const c = (await checks(m)).find((x) => x.id === "w_ccy");
    expect(c).toMatchObject({ level: "required", title: "Withdrawal of 15,000 has no currency", fix: { kind: "withdrawal_currency" } });
    const { shareBlocked } = await import("@/engines/shareChecks");
    expect(shareBlocked(await checks(m))).toBe(true);
    store(m).setDiscoveryAnswer("liquidity", { need: "planned", amount: 15_000, currency: "USD", timing: "within_1_year" });
    store(m).recordDiscoveryReview();
    expect(await ids(m)).not.toContain("w_ccy");
  });

  it("requires a withdrawal's amount and timing", async () => {
    settled(m, (s) => s.setDiscoveryAnswer("liquidity", { need: "planned", currency: "USD" }));
    const c = await checks(m);
    expect(c.find((x) => x.id === "w_amt")?.level).toBe("required");
    expect(c.find((x) => x.id === "w_time")?.level).toBe("required");
  });

  it("states the keep-versus-concentration conflict in plain English with the engine's valuation", async () => {
    settled(m, (s) => {
      s.setDiscoveryAnswer("objectives", { primary: "grow_wealth", secondary: ["reduce_concentration"] });
      s.setDiscoveryAnswer("securitiesToRetain", { securities: RETAINED });
    });
    const c = (await checks(m)).filter((x) => x.level === "required");
    expect(c.map((x) => x.id)).toEqual(["retain_conflict"]);
    expect(c[0].title).toBe(`Reducing concentration is one of the goals, but the clients want to keep Apple, NVIDIA and Microsoft, ${RETAINED_PCT}% of their investments.`);
    expect(c[0].resolutions?.map((r) => r.label)).toEqual(["Keep none of them", "Stop reducing concentration"]);
  });

  it("each resolution clears the conflict and leaves the other answers as entered", async () => {
    for (const pick of [0, 1]) {
      vi.resetModules();
      m = await load();
      settled(m, (s) => {
        s.setDiscoveryAnswer("objectives", { primary: "grow_wealth", secondary: ["reduce_concentration", "generate_income"] });
        s.setDiscoveryAnswer("income", { need: "needed", amount: 2_000, currency: "USD", frequency: "monthly" });
        s.setDiscoveryAnswer("securitiesToRetain", { securities: RETAINED });
      });
      const r = (await checks(m)).find((x) => x.id === "retain_conflict")!.resolutions![pick];
      for (const [q, v] of r.answers) store(m).setDiscoveryAnswer(q, v as never);
      store(m).recordDiscoveryReview();
      expect(await ids(m)).not.toContain("retain_conflict");
      const { answerValue } = await import("@/engines/clientDiscovery");
      const c = store(m).client;
      expect(answerValue(c, "timeHorizon")).toEqual({ years: 15 });
      expect(answerValue(c, "income")).toMatchObject({ need: "needed", amount: 2_000 });
      if (pick === 0) {
        expect(answerValue(c, "securitiesToRetain")).toEqual({ securities: [] });
        expect(answerValue(c, "objectives")).toEqual({ primary: "grow_wealth", secondary: ["reduce_concentration", "generate_income"] });
      } else {
        expect(answerValue(c, "securitiesToRetain")).toEqual({ securities: RETAINED });
        expect(answerValue(c, "objectives")).toEqual({ primary: "grow_wealth", secondary: ["generate_income"] });
      }
    }
  });

  it("omits the percentage, never shows zero, when a retained name matches no valued investment", async () => {
    settled(m, (s) => {
      s.setDiscoveryAnswer("objectives", { primary: "grow_wealth", secondary: ["reduce_concentration"] });
      s.setDiscoveryAnswer("securitiesToRetain", { securities: ["Family farm shares"] });
    });
    expect((await checks(m)).find((x) => x.id === "retain_conflict")?.title).toBe("Reducing concentration is one of the goals, but the clients want to keep Family farm shares.");
  });

  it("requires other conflicting objectives, with a resolution for each side", async () => {
    settled(m, (s) => s.setDiscoveryAnswer("objectives", { primary: "grow_wealth", secondary: ["preserve_wealth"] }));
    const c = (await checks(m)).filter((x) => x.level === "required");
    expect(c).toHaveLength(1);
    expect(c[0].title).toBe("Preserving wealth and growing it are both priorities; which comes first decides how much risk is acceptable");
    expect(c[0].resolutions?.map((r) => r.label)).toEqual(["Growing wealth comes first", "Preserving wealth comes first"]);
    for (const [q, v] of c[0].resolutions![1].answers) store(m).setDiscoveryAnswer(q, v as never);
    store(m).recordDiscoveryReview();
    expect(await checks(m)).toEqual([]);
  });

  it("requires a material answer that changed since the advisor's review, fixed by recording the review", async () => {
    settled(m);
    store(m).setDiscoveryAnswer("timeHorizon", { years: 10 });
    const c = (await checks(m)).find((x) => x.level === "required");
    expect(c).toMatchObject({ id: "brief_timeHorizon", title: "Time horizon: changed since the advisor's review", fix: { kind: "review" } });
    store(m).recordDiscoveryReview();
    expect(await checks(m)).toEqual([]);
  });

  it("lets tax treatment and cost basis be recorded as unknown", async () => {
    okafor(m);
    const c = await checks(m);
    expect(c.find((x) => x.id === `tax_${OKAFOR_ACC}`)).toMatchObject({ level: "unknown_ok", title: "Okafor Joint Brokerage: tax treatment not confirmed" });
    expect(c.find((x) => x.id === "basis")).toMatchObject({ level: "unknown_ok", title: "Cost basis missing on 7 taxable holdings" });
    const { shareBlocked } = await import("@/engines/shareChecks");
    expect(shareBlocked(c)).toBe(false);
    store(m).recordAccountTaxTreatment(OKAFOR_ACC, "unknown");
    for (const h of OKAFOR_HOLDINGS) if (h.cls !== "cash") store(m).recordHoldingCostBasis(h.id, "unknown");
    expect(await checks(m)).toEqual([]);
  });

  it("asks for cost basis only on taxable accounts", async () => {
    okafor(m, (s) => s.recordAccountTaxTreatment(OKAFOR_ACC, "tax_deferred"));
    expect(await ids(m)).not.toContain("basis");
  });

  it("shows positions to keep and investments to avoid as optional, and they never block", async () => {
    settled(m);
    store(m).setDiscoveryNotDiscussed("securitiesToRetain");
    store(m).setDiscoveryNotDiscussed("restrictedInvestments");
    store(m).recordDiscoveryReview();
    const c = await checks(m);
    expect(c.map((x) => [x.id, x.level])).toEqual([
      ["opt_securitiesToRetain", "optional"],
      ["opt_restrictedInvestments", "optional"],
    ]);
    const { shareBlocked } = await import("@/engines/shareChecks");
    expect(shareBlocked(c)).toBe(false);
  });

  it("requires a value for every investment in the proposal, and shows unconfirmed values as optional", async () => {
    settled(m);
    m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.id === AAPL ? { ...h, currency: "EUR" } : h.id === NVDA ? { ...h, advisorVerification: "unverified" } : h)) as never });
    const c = await checks(m);
    expect(c.find((x) => x.id === "holdings_valued")).toMatchObject({ level: "required" });
    expect(c.find((x) => x.id === "unverified_holdings")).toMatchObject({ level: "optional" });
  });

  it("never blocks on an account outside the proposal's scope", async () => {
    settled(m, () => {
      const s = store(m);
      m.useAtlasStore.setState({
        accounts: [...s.accounts, account("acc_outside", "Outside account")] as never,
        holdings: [...s.holdings, holding("h_outside", "Outside fund", "equity", 10_000, { currency: "EUR" }, "acc_outside")] as never,
      });
    });
    expect(await checks(m)).toEqual([]);
  });

  it("follows the validators: each finding comes from the validator that reads that input", async () => {
    const real = await import("@/engines/clientDiscovery");
    settled(m, (s) => s.setDiscoveryAnswer("liquidity", { need: "planned", amount: 15_000, timing: "within_1_year" }));
    expect(await ids(m)).toContain("w_ccy");
    vi.resetModules();
    vi.doMock("@/engines/clientDiscovery", async (orig) => ({ ...(await orig<typeof real>()), missingDetailsOf: () => [] }));
    vi.doMock("@/engines/allocationProposal", async (orig) => {
      const o = await orig<typeof import("@/engines/allocationProposal")>();
      return { ...o, briefReadiness: (c: Parameters<typeof o.briefReadiness>[0]) => ({ ...o.briefReadiness(c), issues: [] }) };
    });
    const mocked = (await import("@/engines/shareChecks")).shareChecks(store(m), { now: NOW });
    expect(mocked.map((x) => x.id)).not.toContain("w_ccy");
    vi.doUnmock("@/engines/clientDiscovery");
    vi.doUnmock("@/engines/allocationProposal");
  });
});
