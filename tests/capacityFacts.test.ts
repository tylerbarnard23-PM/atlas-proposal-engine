import { describe, expect, it } from "vitest";
import type { ClientProfile, FxRate } from "@/domain/types";
import { recordAnswer, recordAnswerState, type DiscoveryValues } from "@/engines/clientDiscovery";
import { capacityFacts, type CapacityFactId } from "@/engines/capacityFacts";

// Spec 4.2: capacity facts, calculated from recorded answers and the valuation engine, never scored. A fact whose input
// is Unknown or Not discussed can't be calculated, and says so; amounts in other currencies go through the FX engine.
// Fictional figures only.

const NOW = new Date("2026-12-14T12:00:00Z");
const T = NOW.toISOString();
const blank = (): ClientProfile => ({ id: "client_fictional", proposalOutputCurrency: "USD", discovery: { answers: {} } }) as unknown as ClientProfile;
type A = { [Q in keyof DiscoveryValues]?: DiscoveryValues[Q] };
const client = (answers: A) => Object.entries(answers).filter(([, v]) => v !== undefined).reduce((c, [q, v]) => recordAnswer(c, q as keyof DiscoveryValues, v as never, T), blank());
const EURUSD: FxRate = { base: "EUR", quote: "USD", rate: 1.1, asOf: "2026-12-12", source: "Manual" } as FxRate;
const facts = (c: ClientProfile, investable: number | null = 1_000_000, fxRates: FxRate[] = []) => capacityFacts({ client: c, investable, reportingCurrency: "USD", fxRates, now: NOW });
const fact = (c: ClientProfile, id: CapacityFactId, investable?: number | null, fx?: FxRate[]) => facts(c, investable, fx).find((f) => f.id === id)!;

const OKAFOR: A = {
  liquidity: { need: "planned", amount: 150_000, currency: "USD", timing: "1_to_3_years" },
  income: { need: "needed", amount: 4_000, currency: "USD", frequency: "monthly" },
  reserve: { amount: 60_000, currency: "USD", location: "elsewhere" },
  cashFlow: {
    incomes: [
      { source: "employment", amount: 15_000, currency: "USD", frequency: "monthly", stability: "stable" },
      { source: "business", amount: 40_000, currency: "USD", frequency: "annually", stability: "variable" },
      { source: "government_benefit", amount: 1_000, currency: "USD", frequency: "monthly", stability: "stable" },
    ],
    essentialSpending: { amount: 10_000, currency: "USD", frequency: "monthly" },
  },
  otherLiabilities: { items: [{ type: "mortgage", balance: 300_000, currency: "USD", payment: 2_500, paymentFrequency: "monthly" }] },
  outsideAssets: { items: [{ type: "property", value: 900_000, currency: "USD", source: "client_estimate" }, { type: "held_away_account", value: 100_000, currency: "USD", source: "statement" }] },
  retirement: { earners: [{ relationship: "client", targetYear: 2036 }, { relationship: "spouse_partner", targetYear: 2034 }] },
};

describe("spec 4.2: capacity facts", () => {
  it("calculates every fact from the recorded answers, with its formula and inputs", () => {
    const c = client(OKAFOR);
    const by = Object.fromEntries(facts(c).map((f) => [f.id, f]));
    expect(by.money_needed_3y).toMatchObject({ value: 15, unit: "pct", inputs: ["liquidity", "investable_assets"] });
    expect(by.portfolio_income_need).toMatchObject({ value: 4.8, unit: "pct" });
    expect(by.reserve_months).toMatchObject({ value: 6, unit: "months" });
    // (180,000 employment + 12,000 benefits) ÷ 120,000 essential; the variable business income is not secure.
    expect(by.secure_income_cover.value).toBeCloseTo(1.6, 10);
    // 30,000 payments ÷ 232,000 gross income.
    expect(by.debt_service.value).toBeCloseTo((30_000 / 232_000) * 100, 10);
    // 900,000 ÷ (1,000,000 + 1,000,000 − 300,000).
    expect(by.outside_concentration.value).toBeCloseTo((900_000 / 1_700_000) * 100, 10);
    // The planned withdrawal falls due in one to three years: one year at the earliest, before retirement in 2034.
    expect(by.years_to_first_need).toMatchObject({ value: 1, unit: "years" });
    for (const f of facts(c)) {
      expect(f.reason).toBeNull();
      expect(f.formula.length).toBeGreaterThan(0);
    }
  });

  it("an input that is Unknown, Declined or not discussed can't be calculated, and says which", () => {
    let c = client({ ...OKAFOR, liquidity: undefined, cashFlow: undefined });
    c = recordAnswerState(c, "liquidity", "unknown", "The client hasn't decided.", T);
    c = recordAnswerState(c, "cashFlow", "declined", "Prefers not to say.", T);
    expect(fact(c, "money_needed_3y")).toMatchObject({ value: null, reason: "Can't calculate: Liquidity needs not recorded." });
    expect(fact(c, "reserve_months")).toMatchObject({ value: null, reason: "Can't calculate: Income and expenses not recorded." });
    expect(fact(c, "secure_income_cover").value).toBeNull();
    expect(fact(c, "debt_service").value).toBeNull();
    // Never a zero in place of a missing answer.
    for (const f of facts(c)) if (f.value === 0) expect(f.reason).toBeNull();
    expect(fact(blank(), "outside_concentration")).toMatchObject({ value: null, reason: "Can't calculate: Outside assets not recorded." });
  });

  it("release review: years to first need can't be calculated while retirement is Unknown, Declined, not discussed or missing a target year", () => {
    const planned = { liquidity: { need: "planned", amount: 100_000, currency: "USD", timing: "over_3_years" } } as A;
    for (const state of ["unknown", "declined"] as const) {
      const c = recordAnswerState(client(planned), "retirement", state, "Not settled yet.", T);
      expect(fact(c, "years_to_first_need")).toMatchObject({ value: null, reason: expect.stringMatching(/^Can't calculate: Retirement.* not recorded\.$/) });
    }
    expect(fact(client(planned), "years_to_first_need").value).toBeNull();
    const noYear = client({ ...planned, retirement: { earners: [{ relationship: "client" }] } } as A);
    expect(fact(noYear, "years_to_first_need")).toMatchObject({ value: null, reason: expect.stringMatching(/target year not recorded/) });
    // A retired earner, or every earner's target year, still gives the earliest need.
    expect(fact(client({ ...planned, retirement: { earners: [{ relationship: "client", retired: true }] } } as A), "years_to_first_need")).toMatchObject({ value: 0, reason: null });
    expect(fact(client({ ...planned, retirement: { earners: [{ relationship: "client", targetYear: 2040 }] } } as A), "years_to_first_need")).toMatchObject({ value: 3, reason: null });
  });

  it("an answer of no need is a recorded zero, not a missing value", () => {
    const c = client({ ...OKAFOR, liquidity: { need: "none" }, income: { need: "none" } });
    expect(fact(c, "money_needed_3y")).toMatchObject({ value: 0, reason: null });
    expect(fact(c, "portfolio_income_need")).toMatchObject({ value: 0, reason: null });
  });

  it("a ratio over investable assets needs the scope fully valued", () => {
    const c = client(OKAFOR);
    expect(fact(c, "money_needed_3y", null)).toMatchObject({ value: null, reason: "Can't calculate: investable assets in scope aren't fully valued." });
    expect(fact(c, "reserve_months", null).value).toBe(6);
  });

  it("converts through the FX engine with the rate's date, and can't calculate without a rate", () => {
    const c = client({ ...OKAFOR, reserve: { amount: 50_000, currency: "EUR", location: "elsewhere" } });
    expect(fact(c, "reserve_months")).toMatchObject({ value: null, reason: "Can't calculate: no EUR→USD rate." });
    const f = fact(c, "reserve_months", 1_000_000, [EURUSD]);
    expect(f.value).toBeCloseTo(5.5, 10);
    expect(f.rates).toEqual([{ pair: "EUR→USD", rate: 1.1, asOf: "2026-12-12" }]);
  });

  it("an amount with no currency or frequency is a detail not recorded, never assumed", () => {
    const c = client({ ...OKAFOR, income: { need: "needed", amount: 4_000, currency: "USD" } });
    expect(fact(c, "portfolio_income_need")).toMatchObject({ value: null, reason: "Can't calculate: Income needs: frequency not recorded." });
  });

  it("applies no threshold and derives no band", () => {
    const text = JSON.stringify(facts(client(OKAFOR)));
    expect(text).not.toMatch(/"(band|score|threshold|rating|status)"/);
  });
});
