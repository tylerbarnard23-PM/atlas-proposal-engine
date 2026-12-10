import * as React from "react";
import { Badge } from "./Badge";
import type { Holding, QuoteType, ValuationSource } from "@/domain/types";
import { cn } from "@/utils/cn";
import { formatCalendarDate } from "@/utils/formatting";

const QUOTE_TONE: Record<QuoteType, "positive" | "navy" | "warning" | "neutral" | "info" | "negative"> = {
  real_time: "positive",
  delayed: "navy",
  eod: "navy",
  reference: "info",
  manual: "warning",
  ocr_extracted: "warning",
  advisor_entered: "warning",
  mock: "negative",
};

const QUOTE_LABEL: Record<QuoteType, string> = {
  real_time: "Real-time",
  delayed: "Delayed",
  eod: "EOD",
  reference: "Reference",
  manual: "Manual",
  ocr_extracted: "OCR",
  advisor_entered: "Advisor",
  mock: "Fallback",
};

export function QuoteTypeBadge({ type, className }: { type: QuoteType; className?: string }) {
  return (
    <Badge tone={QUOTE_TONE[type]} className={cn(className)}>
      {QUOTE_LABEL[type]}
    </Badge>
  );
}

/**
 * Advisor UX phase 1 (finding 3 of the 4 December 2026 review): what a holding's source badge says. A holding read from
 * a statement is stored with the price type "manual" (no market quote), which read as MANUAL beside "Statement value"
 * elsewhere. Its valuation source is the statement, so that is what it says, with the statement's date. Display only:
 * the stored price type and valuation source are unchanged.
 */
export function holdingSourceLabel(h: Pick<Holding, "quoteType" | "valuationSource">): { kind: "statement"; label: string; asOf: string | null } | { kind: "quote"; type: QuoteType } {
  const type = h.quoteType ?? "manual";
  if (h.valuationSource?.kind === "statement" && type === "manual") {
    const asOf = h.valuationSource.asOf ? formatCalendarDate(h.valuationSource.asOf) : null;
    return { kind: "statement", label: asOf ? `Statement · ${asOf}` : "Statement", asOf };
  }
  return { kind: "quote", type };
}

export function HoldingSourceBadge({ holding, className }: { holding: Pick<Holding, "quoteType" | "valuationSource">; className?: string }) {
  const s = holdingSourceLabel(holding);
  if (s.kind === "quote") return <QuoteTypeBadge type={s.type} className={className} />;
  // The badge stays short (the holdings table's source column is narrow); the statement's date sits beneath it.
  return (
    <span className="inline-flex flex-col items-start gap-0.5" title={s.label} data-testid="holding-source-statement">
      <Badge tone="info" className={cn("whitespace-nowrap", className)}>
        Statement
      </Badge>
      {s.asOf && <span className="text-2xs text-ink-500 whitespace-nowrap">{s.asOf}</span>}
    </span>
  );
}

export function ValuationSourceLine({ source }: { source: ValuationSource }) {
  const label =
    source.kind === "statement"
      ? "Statement"
      : source.kind === "advisor_entered"
      ? "Advisor entered"
      : source.kind === "advisor_override"
      ? "Advisor override"
      : source.kind === "market_data"
      ? `Market data (recorded): ${source.providerName ?? "provider not recorded"}`
      : source.kind === "manual_valuation"
      ? "Manual valuation"
      : "Mock";
  return (
    <span className="text-xs text-ink-500">
      {label}
      {source.providerName && source.kind !== "market_data" ? ` · ${source.providerName}` : ""}
      {source.asOf ? ` · ${formatCalendarDate(source.asOf)}` : ""}
    </span>
  );
}
