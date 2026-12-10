import type { NormalizedHolding } from "./normalizationEngine";
import { formatCurrency, formatCurrencyCode } from "@/utils/formatting";

// Holding currency labels (#137, docs/roadmap/HOLDING_CURRENCY_LABELS.md). A holding carries up to three amounts, each
// in its own currency: the value in original currency (nativeMarketValue, in the holding's currency: from a statement, a
// manual entry or an advisor correction), the approved value
// (proposalApprovedValue, in its own currency; the value used when present) and the reporting value (converted from the
// valuation currency). Display only: this reads the amounts normalizeHoldings produced and calculates nothing.

type LabelOptions = {
  /** Table form ("CAD 170.0K"). */
  compact?: boolean;
  /** Print the code for the reporting currency too ("USD 108,000.00"), where a table mixes currencies. */
  codes?: boolean;
};

/**
 * An amount labelled so its currency can't be mistaken: its code ("CAD 25.00") unless it is in the reporting currency,
 * which keeps the report's own symbol ("$25.00"). "$" alone is used by USD, CAD, AUD and others.
 */
export function moneyIn(amount: number | null | undefined, currency: string, reportingCurrency: string, opts: LabelOptions = {}): string {
  if (amount == null || !Number.isFinite(amount)) return "—";
  return currency === reportingCurrency && !opts.codes ? formatCurrency(amount, currency, { compact: opts.compact }) : formatCurrencyCode(amount, currency, { compact: opts.compact });
}

export interface HoldingAmountLabels {
  /** The value in original currency: the holding's own, from a statement, a manual entry or an advisor correction. */
  original: string;
  /** The approved value in its own currency, when the holding has one. */
  approved: string | null;
  /** The reporting value; null when there is no rate to convert the value used. */
  reporting: string | null;
  /** The currency the reporting value was converted from; null when no conversion was needed or possible. */
  convertedFrom: string | null;
  /** The missing pair ("CAD/USD") when the value used couldn't be converted. */
  missingRate: string | null;
}

export function holdingAmountLabels(h: Pick<NormalizedHolding, "nativeMarketValue" | "currency" | "proposalApprovedValue" | "reportingMarketValue" | "valuation">, reportingCurrency: string, opts: LabelOptions = {}): HoldingAmountLabels {
  const v = h.valuation;
  const valued = v.status === "valued" && typeof h.reportingMarketValue === "number" && Number.isFinite(h.reportingMarketValue);
  return {
    original: moneyIn(h.nativeMarketValue, h.currency, reportingCurrency, opts),
    approved: h.proposalApprovedValue ? moneyIn(h.proposalApprovedValue.amount, h.proposalApprovedValue.currency, reportingCurrency, opts) : null,
    reporting: valued ? moneyIn(h.reportingMarketValue as number, reportingCurrency, reportingCurrency, opts) : null,
    convertedFrom: valued && v.currency !== reportingCurrency ? v.currency : null,
    missingRate: valued ? null : `${v.currency}/${reportingCurrency}`,
  };
}

/** The reporting value as a line: "$108,000.00 converted from EUR", "Not converted: no CAD/USD rate", or the value alone. */
export function reportingLine(l: HoldingAmountLabels, reportingCurrency: string): string {
  if (l.reporting == null) return `Not converted: no ${l.missingRate} rate, so not valued in ${reportingCurrency}`;
  return l.convertedFrom ? `${l.reporting} converted from ${l.convertedFrom}` : l.reporting;
}
