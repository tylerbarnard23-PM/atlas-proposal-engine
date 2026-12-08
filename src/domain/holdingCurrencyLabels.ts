// Holding currency labels (#137, docs/roadmap/HOLDING_CURRENCY_LABELS.md): the client PDF's holdings appendix. A version
// approved from this change on freezes this marker in its inputs: its appendix prints the value in original currency, the
// approved value and the reporting value, each with its currency code. A version without it reprints its appendix exactly as it
// was approved, as the client brief, accounts wording and delivery layout markers do.
export const HOLDING_CURRENCY_LABELS = "original-approved-reporting-v1" as const;
export type HoldingCurrencyLabels = typeof HOLDING_CURRENCY_LABELS;
