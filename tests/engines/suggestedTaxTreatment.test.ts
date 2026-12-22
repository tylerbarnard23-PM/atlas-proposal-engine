import { describe, expect, it } from "vitest";
import type { Account, AccountTaxTreatment, AccountType } from "@/domain/types";
import { ACCOUNT_TYPE_LABELS } from "@/domain/accountTaxonomy";
import { suggestedTaxTreatment, taxTreatmentSuggestion } from "@/engines/taxFacts";

// Final usability task 5 (docs/roadmap/FINAL_USABILITY.md): a tax treatment is suggested only when the recorded account
// type settles it on its own. Every other type, an unknown value and anything in the account's name gives no
// suggestion, and an account the advisor already answered (Unknown included) gets none. Synthetic data only.

/**
 * The whole table, one row per AccountType the domain allows (src/domain/types.ts). Controller ruling: only a type that
 * settles the treatment on its own suggests one. A brokerage account may be individual, joint, trust, entity or
 * custodial, and a 401(k) may hold Roth money, so neither does.
 */
const TABLE: Record<AccountType, AccountTaxTreatment | null> = {
  ira_traditional: "tax_deferred",
  ira_roth: "tax_exempt",
  // Ambiguous: the type alone doesn't say how the account is taxed.
  brokerage: null,
  "401k": null,
  pension: null,
  trust: null,
  joint: null,
  individual: null,
  bank_checking: null,
  bank_savings: null,
  custodial: null,
  corporate: null,
  foundation: null,
  endowment: null,
  insurance_policy_account: null,
  annuity_account: null,
  crypto_wallet: null,
  real_estate_portfolio: null,
  private_equity_account: null,
  private_credit_account: null,
  hedge_fund_account: null,
  business_ownership: null,
  liability_account: null,
  custom: null,
};

const account = (type: string, extra: Partial<Account> = {}): Account =>
  ({ id: "acc_t5", name: "Fictional account", type, baseCurrency: "USD", createdAt: "2026-12-01", updatedAt: "2026-12-01", ...extra }) as Account;

describe("suggestedTaxTreatment: the recorded account type only", () => {
  it("covers every account type the domain allows", () => {
    expect(Object.keys(TABLE).sort()).toEqual(Object.keys(ACCOUNT_TYPE_LABELS).sort());
  });

  it.each(Object.entries(TABLE))("%s → %s", (type, expected) => {
    expect(suggestedTaxTreatment(type)).toBe(expected);
  });

  it("gives nothing for an unknown, empty or missing type", () => {
    for (const t of ["", "unknown", "roth_401k", "403b", "IRA", "Traditional IRA", "taxable", "BROKERAGE", undefined, null]) expect(suggestedTaxTreatment(t as string)).toBeNull();
  });
});

describe("taxTreatmentSuggestion: an account's suggestion", () => {
  it("suggests from the type when nothing is recorded", () => {
    expect(taxTreatmentSuggestion(account("ira_traditional"))).toBe("tax_deferred");
    expect(taxTreatmentSuggestion(account("ira_roth"))).toBe("tax_exempt");
    expect(taxTreatmentSuggestion(account("brokerage"))).toBeNull();
    expect(taxTreatmentSuggestion(account("401k"))).toBeNull();
  });

  it("never reads the account's name", () => {
    expect(taxTreatmentSuggestion(account("custom", { name: "Daniel Okafor Rollover IRA — Traditional" }))).toBeNull();
    expect(taxTreatmentSuggestion(account("joint", { name: "Okafor Taxable Brokerage" }))).toBeNull();
    expect(taxTreatmentSuggestion(account("trust", { name: "Roth IRA", registration: "Roth IRA", notes: "Tax-exempt" }))).toBeNull();
    expect(taxTreatmentSuggestion(account("brokerage", { name: "Taxable Brokerage" }))).toBeNull();
    expect(taxTreatmentSuggestion(account("ira_traditional", { name: "Roth IRA" }))).toBe("tax_deferred");
  });

  it("gives none once the advisor has answered, Unknown included", () => {
    for (const value of ["taxable", "tax_deferred", "tax_exempt", "unknown"] as const)
      expect(taxTreatmentSuggestion(account("ira_traditional", { taxTreatment: { value, reviewedAt: "2026-12-10T10:00:00.000Z" } }))).toBeNull();
  });
});

// Final polish P1 (docs/roadmap/FINAL_POLISH.md): in the US, an account recorded as brokerage, joint, individual or
// custodial is an ordinary taxable registration (a retirement account has its own type), so Taxable is suggested for
// confirmation. Outside the US, or with no country recorded for the account or the client, nothing is suggested.
describe("final polish: US taxable registrations", () => {
  const US_TAXABLE = ["brokerage", "joint", "individual", "custodial"] as const;
  it.each(US_TAXABLE)("%s in the US → taxable", (type) => {
    expect(suggestedTaxTreatment(type, "US")).toBe("taxable");
    expect(taxTreatmentSuggestion(account(type, { country: "US" }))).toBe("taxable");
  });

  it.each(US_TAXABLE)("%s outside the US, or with no country → nothing", (type) => {
    for (const c of ["CA", "GB", "JP", "CH", undefined]) expect(suggestedTaxTreatment(type, c as never)).toBeNull();
    expect(taxTreatmentSuggestion(account(type))).toBeNull();
    expect(taxTreatmentSuggestion(account(type, { country: "CA" }), "US")).toBeNull();
  });

  it("the account's own country wins; the client's residence is used only when the account has none", () => {
    expect(taxTreatmentSuggestion(account("brokerage"), "US")).toBe("taxable");
    expect(taxTreatmentSuggestion(account("brokerage", { country: "GB" }), "US")).toBeNull();
  });

  it("every other type still suggests nothing in the US; the IRAs keep their suggestion", () => {
    for (const t of Object.keys(TABLE)) {
      if ((US_TAXABLE as readonly string[]).includes(t)) continue;
      expect(suggestedTaxTreatment(t, "US")).toBe(TABLE[t as AccountType]);
    }
  });

  it("an answered account gets no suggestion", () => {
    expect(taxTreatmentSuggestion(account("brokerage", { country: "US", taxTreatment: { value: "unknown", reviewedAt: "2026-12-10T10:00:00.000Z" } }))).toBeNull();
  });
});
