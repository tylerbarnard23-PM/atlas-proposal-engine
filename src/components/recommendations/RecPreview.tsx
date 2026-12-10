"use client";

import * as React from "react";
import { AlertTriangle, Calculator } from "lucide-react";
import type { RecommendationPreview, Movement, RecommendationFunding } from "@/engines/recommendationPreview";
import { formatCurrency } from "@/utils/formatting";
import { cn } from "@/utils/cn";
import { describeMovement, fundingAccount, fundingDetail, signedMoney, signedPct, summarizePreview } from "./recEffect";
import type { MissingTaxFact } from "@/engines/actionTaxFacts";
import { TaxFactsNote } from "./TaxFactsNote";

// The editor's live preview: this recommendation simulated with the complete
// proposal engine, before anything is saved. Updates as the holding, action,
// amount, percentage, currency or target change.

const STATE_LABEL: Record<RecommendationPreview["state"], { text: string; tone: string }> = {
  simulated: { text: "Simulated, not saved", tone: "bg-navy-50 text-navy-700 ring-navy-200" },
  no_change: { text: "No change", tone: "bg-slatey-100 text-ink-700 ring-ink-200" },
  advisory: { text: "Advisory only", tone: "bg-slatey-100 text-ink-700 ring-ink-200" },
  linked: { text: "Linked, see Allocation desk", tone: "bg-navy-50 text-navy-700 ring-navy-200" },
  missing_holding: { text: "Can't be applied", tone: "bg-warning-50 text-warning-600 ring-warning-500/40" },
  cannot_apply: { text: "Can't be applied", tone: "bg-warning-50 text-warning-600 ring-warning-500/40" },
};

const money = (n: number, cur: string) => (n < 0 ? `−${formatCurrency(-n, cur)}` : formatCurrency(n, cur));

// Beside the action: what the position is now, what it would be, the net change, and the account supplying
// the cash (or receiving it). One engine simulation; the saved card and the PDF print the same text.
function Figures({ m, funding, cur }: { m: Movement; funding: RecommendationFunding | null; cur: string }) {
  const tone = m.change < 0 ? "text-negative-600" : m.change > 0 ? "text-positive-600" : undefined;
  const short = funding?.status === "underfunded";
  const cells: { label: string; id: string; value: string; detail?: string; tone?: string }[] = [
    { label: "Current value", id: "current-value", value: money(m.before, cur) },
    { label: "Proposed value", id: "proposed-value", value: money(m.after, cur) },
    { label: "Net change", id: "net-change", value: signedMoney(m.change, cur), detail: signedPct(m.pctChange), tone },
  ];
  if (funding) {
    cells.push({
      label: short ? "Funding account (underfunded)" : funding.status === "proceeds" ? "Cash goes to" : "Funding account",
      id: "funding",
      value: funding.status === "proceeds" ? funding.accounts.map((a) => a.name).join(", ") : fundingAccount(funding),
      detail: fundingDetail(funding, cur) || undefined,
      tone: short ? "text-warning-600" : undefined,
    });
  }
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 mt-2">
      {cells.map((c) => (
        <div key={c.id} data-testid={`preview-${c.id}`} data-status={c.id === "funding" ? funding?.status : undefined}>
          <dt className="text-2xs uppercase tracking-wider text-ink-500">{c.label}</dt>
          <dd className={cn("text-[15px] font-semibold tabular text-ink-900", c.tone)}>{c.value}</dd>
          {c.detail && <dd className={cn("text-[12px] tabular text-ink-600", c.id === "funding" && short && "text-warning-600")}>{c.detail}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** `taxFacts`: the missing tax facts this action turns on (actionTaxFacts), shown beside its figures. */
export function RecPreview({ preview, taxFacts = [] }: { preview: RecommendationPreview; taxFacts?: MissingTaxFact[] }) {
  const cur = preview.reportingCurrency;
  const summary = summarizePreview(preview);
  const state = STATE_LABEL[preview.state];
  const s = preview.standalone;
  // The reason it can't be applied is already the headline.
  const warnings = preview.warnings.filter((w) => !(preview.state === "cannot_apply" && (w.kind === "missing_rate" || w.kind === "unvalued" || w.kind === "funding")));
  return (
    <section aria-label="Live preview" className="rounded-lg ring-1 ring-inset ring-navy-200 bg-white p-3 space-y-3" data-testid="rec-preview">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-900">
          <Calculator className="h-4 w-4 text-navy-600" /> Live preview
        </div>
        <span className={cn("text-2xs font-medium uppercase tracking-wider rounded-full px-2 py-0.5 ring-1 ring-inset", state.tone)}>{state.text}</span>
      </div>

      {preview.holding && (
        <div className="text-[12px] text-ink-600">
          <span className="font-medium text-ink-900">{preview.holding.name}</span> · {preview.holding.accountName}
          {preview.holding.valueDate ? ` · value as of ${preview.holding.valueDate}` : ""} · reported in {cur}
        </div>
      )}

      <div className="text-[12px] text-ink-700">{summary.headline}</div>

      {s?.applied && s.position && <Figures m={s.position} funding={preview.funding} cur={cur} />}
      <TaxFactsNote facts={taxFacts} testId="preview-tax-facts" />

      {s?.applied && summary.cash && <div className="text-[12px] text-ink-700 tabular">{summary.cash}</div>}

      {preview.amounts && <div className="text-[12px] text-ink-600 tabular">Amount: {preview.amounts}.</div>}

      {preview.targetOverridesAction && (
        <div className="text-[12px] text-ink-600">The target value takes precedence; the action amount is ignored.</div>
      )}

      {preview.combined && (
        <div className="rounded-md bg-slatey-50 ring-1 ring-inset ring-ink-200 p-2.5 text-[12px] text-ink-700 space-y-1">
          <div className="font-semibold text-ink-800">
            Combined with {preview.combined.others.length} other approved recommendation{preview.combined.others.length === 1 ? "" : "s"}, in proposal
            order: {preview.combined.others.map((o) => o.title).join("; ")}
          </div>
          {preview.combined.position && <div className="tabular">{describeMovement(preview.combined.position, cur)}</div>}
          <div className="tabular">Adding this recommendation changes the combined result by {signedMoney(preview.combined.thisChange, cur)}</div>
          {preview.combined.cash.length > 0 && (
            <div className="tabular">
              Cash:{" "}
              {preview.combined.cash
                .map((c) => (c.synthetic ? `new cash line in ${c.accountName} ${money(c.after, cur)}` : `${c.name} ${money(c.before, cur)} → ${money(c.after, cur)}`))
                .join("; ")}
            </div>
          )}
          {preview.combined.shortfalls.length > 0 && (
            <div className="tabular text-warning-600">
              Shortfall: {preview.combined.shortfalls.map((sf) => `${sf.accountName} short ${formatCurrency(sf.shortfall, cur)}`).join("; ")}
            </div>
          )}
        </div>
      )}

      {warnings.length > 0 && (
        <ul className="space-y-1.5">
          {warnings.map((w, i) => (
            <li key={i} role="alert" className="flex items-start gap-1.5 text-[12px] text-ink-800">
              <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-warning-500" />
              <span>
                {w.message}
                {w.blocksFinal && <span className="ml-1.5 text-2xs font-semibold uppercase tracking-wider text-warning-600">Blocks final PDF</span>}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="text-2xs text-ink-500">Preview only: nothing is saved, approved or applied to the holdings until you save and approve.</div>
    </section>
  );
}
