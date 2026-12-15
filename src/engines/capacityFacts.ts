// Spec 4.2 (EVIDENCE_BASED_PROPOSALS.md): capacity facts, calculated, never scored. Each is computed only from recorded
// answers and the investable assets the shared desk values; each names its inputs and formula. A fact whose input is
// Unknown, Declined or not discussed can't be calculated and says which input; nothing is assumed, no threshold is
// applied and no band is derived. Amounts in other currencies go only through the FX engine, with the rate's date.
import type { ClientProfile, CurrencyCode, DiscoveryFrequency, DiscoveryQuestionId, FxRate } from "@/domain/types";
import { answerValue, questionLabel, type DiscoveryValues } from "./clientDiscovery";
import { resolveFxRate } from "./currencyEngine";

export type CapacityFactId = "money_needed_3y" | "portfolio_income_need" | "reserve_months" | "secure_income_cover" | "debt_service" | "outside_concentration" | "years_to_first_need";
export type CapacityInput = DiscoveryQuestionId | "investable_assets";

export interface CapacityFact {
  id: CapacityFactId;
  label: string;
  /** pct: percent; ratio: times; months and years as named. */
  unit: "pct" | "ratio" | "months" | "years";
  /** null when it can't be calculated (then `reason` says why). */
  value: number | null;
  reason: string | null;
  formula: string;
  inputs: CapacityInput[];
  /** The rates used, each with its date (none when every amount is in the reporting currency). */
  rates: { pair: string; rate: number; asOf: string }[];
}

export interface CapacityInputs {
  client: ClientProfile;
  /** Investable assets in scope from the shared desk, in the reporting currency; null when the scope isn't fully valued. */
  investable: number | null;
  reportingCurrency: CurrencyCode;
  fxRates: FxRate[];
  now: Date;
}

const PER_YEAR: Record<DiscoveryFrequency, number> = { monthly: 12, quarterly: 4, annually: 1 };
/** Earliest year a planned withdrawal can fall due, by its recorded timing (the timing is a range, not a date). */
const EARLIEST_YEAR = { within_1_year: 0, "1_to_3_years": 1, over_3_years: 3 } as const;

/** A calculation that stops at the first input it can't use; the message is the fact's reason. */
class CannotCalculate extends Error {}
const cannot = (why: string): never => {
  throw new CannotCalculate(`Can't calculate: ${why}.`);
};

class Calc {
  readonly rates: CapacityFact["rates"] = [];
  constructor(private readonly i: CapacityInputs) {}

  /** The recorded answer, or the reason it can't be used (Unknown, Declined and not discussed have no value). */
  answer<Q extends DiscoveryQuestionId>(q: Q): DiscoveryValues[Q] {
    return answerValue(this.i.client, q) ?? cannot(`${questionLabel(q)} not recorded`);
  }
  get investable(): number {
    const v = this.i.investable;
    return v != null && Number.isFinite(v) && v > 0 ? v : cannot("investable assets in scope aren't fully valued");
  }
  /** An amount in the reporting currency, through the FX engine. */
  money(q: DiscoveryQuestionId, what: string, x: { amount?: number; currency?: CurrencyCode }): number {
    if (x.amount == null || !Number.isFinite(x.amount)) cannot(`${questionLabel(q)}: ${what} amount not recorded`);
    if (!x.currency) cannot(`${questionLabel(q)}: ${what} currency not recorded`);
    const to = this.i.reportingCurrency;
    if (x.currency === to) return x.amount!;
    const r = resolveFxRate(this.i.fxRates, x.currency!, to) ?? cannot(`no ${x.currency}→${to} rate`);
    const pair = `${x.currency}→${to}`;
    if (!this.rates.some((y) => y.pair === pair)) this.rates.push({ pair, rate: r.rate, asOf: r.asOf.slice(0, 10) });
    return x.amount! * r.rate;
  }
  annual(q: DiscoveryQuestionId, what: string, x: { amount?: number; currency?: CurrencyCode; frequency?: DiscoveryFrequency }): number {
    const m = this.money(q, what, x);
    if (!x.frequency) cannot(`${questionLabel(q)}: ${what === "the" ? "" : `${what} `}frequency not recorded`);
    return m * PER_YEAR[x.frequency!];
  }
  essentialPerYear(): number {
    const f = this.answer("cashFlow");
    const e = f.essentialSpending ?? cannot(`${questionLabel("cashFlow")}: essential spending not recorded`);
    const v = this.annual("cashFlow", "essential spending", e);
    return v > 0 ? v : cannot(`${questionLabel("cashFlow")}: essential spending recorded as zero`);
  }
}

interface Spec {
  id: CapacityFactId;
  label: string;
  unit: CapacityFact["unit"];
  formula: string;
  inputs: CapacityInput[];
  run: (c: Calc, i: CapacityInputs) => number;
}

const pct = (a: number, b: number) => (a / b) * 100;

const SPECS: Spec[] = [
  {
    id: "money_needed_3y",
    label: "Money needed within 3 years",
    unit: "pct",
    formula: "Planned withdrawals due within 3 years ÷ investable assets in scope",
    inputs: ["liquidity", "investable_assets"],
    run: (c) => {
      const l = c.answer("liquidity");
      if (l.need === "none") return pct(0, c.investable);
      if (!l.timing) cannot(`${questionLabel("liquidity")}: timing not recorded`);
      const due = l.timing === "over_3_years" ? 0 : c.money("liquidity", "the withdrawal", l);
      return pct(due, c.investable);
    },
  },
  {
    id: "portfolio_income_need",
    label: "Portfolio income need",
    unit: "pct",
    formula: "Annual income need from the portfolio ÷ investable assets in scope",
    inputs: ["income", "investable_assets"],
    run: (c) => {
      const n = c.answer("income");
      return pct(n.need === "none" ? 0 : c.annual("income", "the", n), c.investable);
    },
  },
  {
    id: "reserve_months",
    label: "Reserve coverage",
    unit: "months",
    formula: "Emergency reserve ÷ monthly essential spending",
    inputs: ["reserve", "cashFlow"],
    run: (c) => c.money("reserve", "the reserve", c.answer("reserve")) / (c.essentialPerYear() / 12),
  },
  {
    id: "secure_income_cover",
    label: "Spending covered by secure income",
    unit: "ratio",
    formula: "(Pensions + government benefits + stable employment income) ÷ essential spending, per year",
    inputs: ["cashFlow"],
    run: (c) => {
      const f = c.answer("cashFlow");
      const secure = f.incomes.filter((x) => x.source === "pension" || x.source === "government_benefit" || (x.source === "employment" && x.stability === "stable"));
      const income = secure.reduce((t, x) => t + c.annual("cashFlow", "an income's", x), 0);
      return income / c.essentialPerYear();
    },
  },
  {
    id: "debt_service",
    label: "Debt service",
    unit: "pct",
    formula: "Annual debt payments ÷ gross annual income",
    inputs: ["otherLiabilities", "cashFlow"],
    run: (c) => {
      const items = c.answer("otherLiabilities").items;
      const payments = items.reduce((t, x) => t + c.annual("otherLiabilities", "a payment's", { amount: x.payment, currency: x.currency, frequency: x.paymentFrequency }), 0);
      const income = c.answer("cashFlow").incomes.reduce((t, x) => t + c.annual("cashFlow", "an income's", x), 0);
      return income > 0 ? pct(payments, income) : cannot(`${questionLabel("cashFlow")}: no income recorded`);
    },
  },
  {
    id: "outside_concentration",
    label: "Outside concentration",
    unit: "pct",
    formula: "Largest single outside asset ÷ (investable assets in scope + outside assets − recorded liabilities)",
    inputs: ["outsideAssets", "otherLiabilities", "investable_assets"],
    run: (c) => {
      const assets = c.answer("outsideAssets").items.map((x) => c.money("outsideAssets", "an asset's", { amount: x.value, currency: x.currency }));
      const debts = c.answer("otherLiabilities").items.map((x) => c.money("otherLiabilities", "a balance's", { amount: x.balance, currency: x.currency }));
      const base = c.investable + assets.reduce((t, x) => t + x, 0) - debts.reduce((t, x) => t + x, 0);
      return base > 0 ? pct(assets.length ? Math.max(...assets) : 0, base) : cannot("recorded liabilities exceed the assets in this calculation");
    },
  },
  {
    id: "years_to_first_need",
    label: "Years to first need",
    unit: "years",
    formula: "The earliest planned withdrawal (by its recorded timing, at the earliest) or retirement target year, in years from now",
    inputs: ["liquidity", "retirement"],
    run: (c, i) => {
      const l = c.answer("liquidity");
      const out: number[] = [];
      if (l.need === "planned") out.push(l.timing ? EARLIEST_YEAR[l.timing] : cannot(`${questionLabel("liquidity")}: timing not recorded`));
      // Release review: retirement is an input like liquidity. Unknown, Declined, not discussed, or an earner still
      // working with no target year, stops the fact; it is never read as no retirement need.
      for (const e of c.answer("retirement").earners) {
        if (e.retired) out.push(0);
        else if (e.targetYear != null && Number.isFinite(e.targetYear)) out.push(Math.max(0, e.targetYear - i.now.getUTCFullYear()));
        else cannot(`${questionLabel("retirement")}: an earner's target year not recorded`);
      }
      return out.length ? Math.min(...out) : cannot("no planned withdrawal or retirement year recorded");
    },
  },
];

/** Every capacity fact for the client, in the spec's order. */
export function capacityFacts(i: CapacityInputs): CapacityFact[] {
  return SPECS.map((s) => {
    const c = new Calc(i);
    try {
      const value = s.run(c, i);
      return { id: s.id, label: s.label, unit: s.unit, value, reason: null, formula: s.formula, inputs: s.inputs, rates: c.rates };
    } catch (e) {
      if (!(e instanceof CannotCalculate)) throw e;
      return { id: s.id, label: s.label, unit: s.unit, value: null, reason: e.message, formula: s.formula, inputs: s.inputs, rates: [] };
    }
  });
}
