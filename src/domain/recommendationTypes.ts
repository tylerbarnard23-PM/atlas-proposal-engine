import type { RecommendationType } from "./types";

/**
 * Final usability task 3: every recommendation type in plain, sentence-case words. A display label only: the stored
 * value (the key) never changes. Typed as a complete record, so a type added to the domain must be labelled here.
 */
export const RECOMMENDATION_TYPE_LABEL: Record<RecommendationType, string> = {
  buy: "Buy",
  sell: "Sell",
  hold: "Hold",
  reduce: "Reduce",
  increase: "Increase",
  rebalance: "Rebalance",
  transfer: "Transfer",
  raise_cash: "Raise cash",
  increase_diversification: "Increase diversification",
  reduce_concentration: "Reduce concentration",
  adjust_risk_level: "Adjust risk level",
  add_income_strategy: "Add an income strategy",
  add_downside_protection: "Add downside protection",
  replace_high_fee_fund: "Replace a high-fee fund",
  currency_hedge: "Hedge currency",
  tax_loss_harvest: "Harvest tax losses",
  improve_asset_location: "Improve asset location",
  consolidate_accounts: "Consolidate accounts",
  pay_down_debt: "Pay down debt",
  refinance_liability: "Refinance a liability",
  add_insurance_coverage: "Add insurance coverage",
  review_private_valuation: "Review a private valuation",
  review_source_data: "Review source data",
  refresh_market_data: "Refresh market data",
  request_updated_statement: "Request an updated statement",
  custom: "Other",
};

/** The picker's groups, in the order an advisor reaches for them. Each type appears once; none is left out. */
export const RECOMMENDATION_TYPE_GROUPS: { label: string; types: RecommendationType[] }[] = [
  { label: "Trades", types: ["buy", "sell", "hold", "reduce", "increase", "rebalance", "transfer", "raise_cash"] },
  { label: "Portfolio shape", types: ["increase_diversification", "reduce_concentration", "adjust_risk_level", "add_income_strategy", "add_downside_protection", "replace_high_fee_fund", "currency_hedge"] },
  { label: "Tax", types: ["tax_loss_harvest", "improve_asset_location"] },
  { label: "Accounts, debt and insurance", types: ["consolidate_accounts", "pay_down_debt", "refinance_liability", "add_insurance_coverage"] },
  { label: "Data and review", types: ["review_private_valuation", "review_source_data", "refresh_market_data", "request_updated_statement"] },
  { label: "Other", types: ["custom"] },
];

/** A type's label; an unknown stored value (from an older or edited backup) is shown as written, never re-typed. */
export const typeLabel = (t: string): string => RECOMMENDATION_TYPE_LABEL[t as RecommendationType] ?? t.replace(/_/g, " ");
