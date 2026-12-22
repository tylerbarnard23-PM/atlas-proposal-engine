import type { Account, AccountTaxTreatment, AccountTaxTreatmentAnswer, AccountType, CountryCode, Holding } from "@/domain/types";
import { accountTypeName } from "@/domain/accountTaxonomy";
import { resolveValuation } from "./valuationEngine";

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

/**
 * A holding's cost basis as every reader sees it (the re-review of 06b9e91): the answer card, the consent preview, what
 * is shared, Claude's tools and the re-review check all read this one cents value (`costBasisAmount`). The stored record
 * is never rewritten: an import's raw amount stays as it was read.
 */
export function costBasisStatus(h: Pick<Holding, "costBasis" | "costBasisUnknown" | "currency">): { status: FactStatus; amount: number | null; currency: string; recordedAt: string | null } {
  if (h.costBasis != null && Number.isFinite(h.costBasis)) return { status: "recorded", amount: costBasisAmount(h.costBasis), currency: h.currency, recordedAt: null };
  if (h.costBasisUnknown) return { status: "unknown", amount: null, currency: h.currency, recordedAt: h.costBasisUnknown.recordedAt };
  return { status: "not_recorded", amount: null, currency: h.currency, recordedAt: null };
}

export type GainLossUnknown = "basis_not_recorded" | "basis_unknown" | "value_in_other_currency" | "value_not_finite" | "recorded_figure_disagrees";
export type GainLoss = { status: "known"; amount: number; currency: string } | { status: "unknown"; reason: GainLossUnknown };

/**
 * Final usability task 8a (controller ruling 4): a holding's one unrealised gain or loss figure. The value used (the
 * resolver's) less the recorded cost basis (`costBasisStatus`, in cents), in the holding's own currency, to the cent.
 * Unknown when the basis isn't recorded or is Unknown, when the value used is in another currency or isn't a number, or
 * when a figure recorded on the holding says loss where this says none (or the reverse). No reader compares a value
 * with a basis itself.
 */
export function unrealizedGainLoss(h: Holding): GainLoss {
  const basis = costBasisStatus(h);
  if (basis.status !== "recorded" || basis.amount == null) return { status: "unknown", reason: basis.status === "unknown" ? "basis_unknown" : "basis_not_recorded" };
  const value = resolveValuation(h);
  if (value.currency !== basis.currency) return { status: "unknown", reason: "value_in_other_currency" };
  if (!Number.isFinite(value.amount)) return { status: "unknown", reason: "value_not_finite" };
  const amount = costBasisCents(value.amount - basis.amount) / 100 || 0;
  const recorded = h.unrealizedGainLoss;
  if (typeof recorded === "number" && Number.isFinite(recorded) && recorded < 0 !== amount < 0) return { status: "unknown", reason: "recorded_figure_disagrees" };
  return { status: "known", amount, currency: basis.currency };
}

/**
 * Final usability task 5: the tax treatment the recorded account type settles on its own, or null. Only a traditional
 * IRA (tax-deferred) and a Roth IRA (tax-exempt) do. Every other type gives none (controller ruling): a brokerage account
 * may be individual, joint, trust, entity or custodial, a 401(k) may hold Roth money, and the rest are ownership forms,
 * banking, insurance, alternatives or liabilities; anything that isn't a known type gives none too. Only the structured
 * type is read, never a name. A suggestion is never a record: it is shown with Confirm, and Confirm records it with
 * withTaxTreatment, exactly as choosing it does.
 */
const SUGGESTED_TAX_TREATMENT: Partial<Record<AccountType, AccountTaxTreatment>> = {
  ira_traditional: "tax_deferred",
  ira_roth: "tax_exempt",
};
/**
 * Final polish P1: in the US an account recorded as one of these is an ordinary taxable registration (retirement and
 * education accounts have their own types), so Taxable is suggested. Elsewhere these types say nothing on their own.
 */
const US_TAXABLE_TYPES: ReadonlySet<string> = new Set<AccountType>(["brokerage", "joint", "individual", "custodial"]);

/** The treatment the recorded account type settles on its own (with its country, for US registrations), or null. */
export function suggestedTaxTreatment(type: AccountType | string | null | undefined, country?: CountryCode | null): AccountTaxTreatment | null {
  if (typeof type !== "string") return null;
  if (Object.prototype.hasOwnProperty.call(SUGGESTED_TAX_TREATMENT, type)) return SUGGESTED_TAX_TREATMENT[type as AccountType]!;
  return country === "US" && US_TAXABLE_TYPES.has(type) ? "taxable" : null;
}

/**
 * The suggestion shown for an account: none once the advisor has answered (Unknown included). The account's own
 * country decides; the client's residence only when the account records none. Never read from the account's name.
 */
export function taxTreatmentSuggestion(a: Pick<Account, "type" | "taxTreatment" | "country">, residence?: CountryCode | null): AccountTaxTreatment | null {
  return taxTreatmentStatus(a).status === "not_recorded" ? suggestedTaxTreatment(a.type, a.country ?? residence ?? null) : null;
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
/** The same value as an amount (100.004 reads 100, 312500.505 reads 312500.51): what is shown, shared and compared. */
export const costBasisAmount = (n: number): number => {
  const v = costBasisCents(n) / 100;
  return Object.is(v, -0) ? 0 : v;
};
// Whole cents up to floating-point representation error only (a few units in the last place of the amount in cents),
// never a fraction of a cent: the re-review of ae608a8 found 500000.004 accepted by a tolerance that grew with the
// amount. 0.1 + 0.2 and 1,234,567.89 are whole cents; 500000.004 and 100.004 are not.
const inWholeCents = (n: number) => {
  const c = n * 100;
  return Math.abs(c - Math.round(c)) <= 1e-9 + Math.abs(c) * Number.EPSILON * 8;
};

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

/**
 * The same validation for every advisor write to the store (the card, Add holding, a holding's edit, a patch): a cost
 * basis that is new or changed must be one that can be recorded. One left exactly as it was stored (an import's raw
 * amount, kept by an unrelated edit or an Undo) passes unchanged; a cleared one is a removal, not an amount.
 */
export function costBasisWriteAllowed(before: Pick<Holding, "costBasis"> | undefined, after: Pick<Holding, "costBasis">): boolean {
  const next = after.costBasis;
  if (next == null) return true;
  if (before && Object.is(before.costBasis, next)) return true;
  return validCostBasis(next);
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

/**
 * Final polish P1: the holdings in a taxable account whose cost basis isn't recorded at all (no amount and no Unknown),
 * in the holdings' order. A brokerage account with no recorded treatment counts as taxable, as the share checks count it.
 * The bulk "record as Unknown" action writes only these, so it never overwrites an amount or an earlier Unknown.
 */
export function costBasisMissingIds(ws: { accounts: Account[]; holdings: Holding[] }): string[] {
  const taxable = new Set(
    ws.accounts
      .filter((a) => {
        const t = taxTreatmentStatus(a);
        return t.value === "taxable" || (t.status === "not_recorded" && a.type === "brokerage");
      })
      .map((a) => a.id)
  );
  return ws.holdings.filter((h) => taxable.has(h.accountId) && hasCostBasisQuestion(h) && costBasisStatus(h).status === "not_recorded").map((h) => h.id);
}
