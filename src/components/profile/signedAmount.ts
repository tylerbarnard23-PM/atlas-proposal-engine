import type { CurrencyCode } from "@/domain/types";

// A gain-or-loss amount in discovery (#159 review). The sign and currency the advisor chooses are kept apart from
// the amount, so choosing Loss (or a currency) before typing the amount, or clearing and retyping it, can never turn
// a loss into a gain. The stored value is a signed amount; nothing is recorded until an amount is entered.

export type Sign = "gain" | "loss";
export interface SignedMoney {
  amount: number;
  currency?: CurrencyCode;
}
export interface SignedAmountState {
  value: SignedMoney | undefined;
  /** The sign and currency chosen while there is no amount (or before one is typed). */
  sign?: Sign;
  currency?: CurrencyCode;
}
export type SignedAmountAction = { kind: "sign"; sign: Sign } | { kind: "currency"; currency: CurrencyCode | undefined } | { kind: "amount"; amount: number | undefined };

/** What the form shows: the stored value's sign and currency, else the advisor's choices. Zero carries no sign. */
export function signedAmountView(s: SignedAmountState): { sign?: Sign; abs?: number; currency?: CurrencyCode } {
  const stored: Sign | undefined = s.value && s.value.amount !== 0 ? (s.value.amount < 0 ? "loss" : "gain") : undefined;
  return { sign: stored ?? s.sign, abs: s.value ? Math.abs(s.value.amount) : undefined, currency: s.value?.currency ?? s.currency };
}

export function signedAmountStep(s: SignedAmountState, a: SignedAmountAction): SignedAmountState {
  const view = signedAmountView(s);
  const money = (abs: number, sign: Sign | undefined, currency: CurrencyCode | undefined): SignedMoney => ({ amount: sign === "loss" ? -abs : abs, ...(currency ? { currency } : {}) });
  switch (a.kind) {
    case "sign":
      return { value: view.abs === undefined ? undefined : money(view.abs, a.sign, view.currency), sign: a.sign, currency: view.currency };
    case "currency":
      return { value: view.abs === undefined ? undefined : money(view.abs, view.sign, a.currency), sign: view.sign, currency: a.currency };
    case "amount":
      return { value: a.amount === undefined ? undefined : money(a.amount, view.sign, view.currency), sign: view.sign, currency: view.currency };
  }
}
