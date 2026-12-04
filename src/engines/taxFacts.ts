import type { Account, AccountTaxTreatment, AccountTaxTreatmentAnswer, Holding } from "@/domain/types";
import { accountTypeName } from "@/domain/accountTaxonomy";

// Advisor UX phase 1: the two tax facts an allocation question most often turns on, as the advisor records them. An
// account's tax treatment is a reviewed, structured record, never inferred from its type ("brokerage" alone says nothing
// about how it is taxed). A holding's cost basis reuses its existing field, in the holding's own currency; "unknown" is
// the advisor's explicit answer and is kept apart from "not recorded". Recording one form of the answer clears the other.

export const TAX_TREATMENT_LABEL: Record<AccountTaxTreatmentAnswer, string> = {
  taxable: "Taxable",
  tax_deferred: "Tax-deferred",
  tax_exempt: "Tax-exempt",
  unknown: "Unknown",
};
export const TAX_TREATMENTS: AccountTaxTreatment[] = ["taxable", "tax_deferred", "tax_exempt"];

export type FactStatus = "recorded" | "unknown" | "not_recorded";

export function taxTreatmentStatus(a: Pick<Account, "taxTreatment">): { status: FactStatus; value: AccountTaxTreatment | null; reviewedAt: string | null } {
  const t = a.taxTreatment;
  if (!t) return { status: "not_recorded", value: null, reviewedAt: null };
  if (t.value === "unknown") return { status: "unknown", value: null, reviewedAt: t.reviewedAt };
  return { status: "recorded", value: t.value, reviewedAt: t.reviewedAt };
}

export function costBasisStatus(h: Pick<Holding, "costBasis" | "costBasisUnknown" | "currency">): { status: FactStatus; amount: number | null; currency: string; recordedAt: string | null } {
  if (h.costBasis != null && Number.isFinite(h.costBasis)) return { status: "recorded", amount: h.costBasis, currency: h.currency, recordedAt: null };
  if (h.costBasisUnknown) return { status: "unknown", amount: null, currency: h.currency, recordedAt: h.costBasisUnknown.recordedAt };
  return { status: "not_recorded", amount: null, currency: h.currency, recordedAt: null };
}

/** The account with the advisor's reviewed tax treatment, dated `at`. */
export function withTaxTreatment(a: Account, value: AccountTaxTreatmentAnswer, at: string): Account {
  return { ...a, taxTreatment: { value, reviewedAt: at }, updatedAt: at };
}

/**
 * The one cost-basis precision rule (finding 3 on ef52acc): an amount in the holding's currency, in whole cents (at most
 * two decimal places). Entry accepts no more, the store records no more, and every comparison (what Claude had when it
 * asked, whether the advisor answered, a strategy's tax fingerprint) uses this same cents value. An amount stored with
 * more decimals by an import is compared at its cents value.
 */
export const COST_BASIS_DECIMALS = 2;
export const costBasisCents = (n: number): number => Math.round(n * 100);
const inWholeCents = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6 * Math.max(1, Math.abs(n));

/** A cost basis the advisor can record: a finite, non-negative amount in whole cents, in the holding's currency. */
export const validCostBasis = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && inWholeCents(n);

/**
 * The holding with the advisor's answer about its cost basis: an amount (in its own currency) or "unknown". Null when
 * the amount isn't one that can be recorded, so nothing changes.
 */
export function withCostBasis(h: Holding, basis: number | "unknown", at: string): Holding | null {
  if (basis === "unknown") {
    const { costBasis: _drop, ...rest } = h;
    void _drop;
    return { ...rest, costBasisUnknown: { recordedAt: at }, updatedAt: at };
  }
  if (!validCostBasis(basis)) return null;
  const { costBasisUnknown: _was, ...rest } = h;
  void _was;
  return { ...rest, costBasis: basis, updatedAt: at };
}

/** Cash has no cost basis to ask about. */
export const hasCostBasisQuestion = (h: Pick<Holding, "assetClass" | "isLiability">) => h.assetClass !== "cash" && h.assetClass !== "liability" && !h.isLiability;

/**
 * Codex's review of 54743d3 (finding 5): what an advisor typed as a cost basis, read strictly. Plain digits ("312500",
 * "312500.50") or digits grouped in threes with commas ("312,500", "1,250,000.75"), with at most two decimal places
 * (the precision rule above); anything else (a lone comma, "1,50", "10.005", a sign, letters, an empty entry) is
 * invalid and returns null, so a mistyped entry never becomes an amount.
 * An explicit zero ("0") is a valid amount, distinct from Unknown and from an invalid entry.
 */
export function parseCostBasisInput(text: string): number | null {
  const t = text.trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t.replace(/,/g, ""));
  return validCostBasis(n) ? n : null;
}

/** The message shown when an entry isn't an amount. */
export const COST_BASIS_INPUT_HELP = "Enter an amount like 312,500 or 312500.50 (zero or more, at most two decimal places).";

/**
 * Codex's review of 54743d3 (finding 3): how a new proposal names an account's type: the type alone ("Brokerage"), with
 * the tax treatment only when the advisor recorded one ("Brokerage · Tax-exempt"). Never inferred from the type.
 */
export function accountTypeAndTax(a: Pick<Account, "type" | "taxTreatment">): string {
  const t = taxTreatmentStatus(a);
  return t.status === "recorded" ? `${accountTypeName(a.type)} \u00b7 ${TAX_TREATMENT_LABEL[t.value!]}` : accountTypeName(a.type);
}
