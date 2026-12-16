"use client";

import * as React from "react";
import { ChevronRight } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Input";
import type { Recommendation, RecommendationStatus, RecommendationType } from "@/domain/types";
import { RECOMMENDATION_TYPE_GROUPS, RECOMMENDATION_TYPE_LABEL, typeLabel } from "@/domain/recommendationTypes";
import { useNormalizedHoldings } from "@/hooks/useNormalizedHoldings";
import { useFxNow } from "@/hooks/useFxNow";
import { linkToHolding } from "@/engines/recommendationLinks";
import { hasReason, isKeepCurrent } from "@/engines/keepCurrent";
import { previewRecommendation } from "@/engines/recommendationPreview";
import { actionTaxFacts } from "@/engines/actionTaxFacts";
import { RecPreview } from "./RecPreview";
import { RecCurrencyField } from "./RecCurrencyField";

/** The holding picker's entry for a removed account link (never saved as a holding). */
const REMOVED_ACCOUNT = "__removed_account__";

const STATUS_LABEL: Record<Exclude<RecommendationStatus, "excluded">, string> = {
  draft: "Draft",
  needs_review: "Needs review",
  approved: "Approved",
  implemented: "Implemented",
};

/**
 * Final usability task 3: the status values Approved doesn't carry, for this record's approval. Approved and rejected
 * belong to the Approved checkbox and to Reject; the select only records progress (draft or needs review before
 * approval, implemented after it). A stored value outside those, from an earlier workspace, is listed as it is.
 */
export function progressOptions(r: Pick<Recommendation, "approvedByAdvisor" | "status">): Exclude<RecommendationStatus, "excluded">[] {
  const base: Exclude<RecommendationStatus, "excluded">[] = r.approvedByAdvisor ? ["approved", "implemented"] : ["draft", "needs_review"];
  return r.status !== "excluded" && !base.includes(r.status) ? [...base, r.status] : base;
}

/** The status an approval change leaves: approving records "approved" (unless already implemented); unapproving, "draft". */
export function statusAfterApproval(r: Pick<Recommendation, "status">, approved: boolean): RecommendationStatus {
  if (r.status === "excluded") return r.status;
  if (approved) return r.status === "implemented" ? r.status : "approved";
  return r.status === "approved" || r.status === "implemented" ? "draft" : r.status;
}

/** The recommendation editor (the Edit drawer on Recommendations). */
export function RecForm({
  value,
  wasApproved,
  onChange,
  onSave,
  onRemove,
}: {
  value: Recommendation;
  wasApproved: boolean;
  onChange: (p: Partial<Recommendation>) => void;
  onSave: () => void;
  onRemove: () => void;
}) {
  const { holdings, reportingCurrency } = useNormalizedHoldings();
  const fxRates = useAtlasStore((s) => s.fxRates);
  const now = useFxNow();
  const fx = React.useMemo(() => ({ reportingCurrency, rates: fxRates, now }), [reportingCurrency, fxRates, now]);
  const accounts = useAtlasStore((s) => s.accounts);
  const accountById = React.useMemo(() => Object.fromEntries(accounts.map((a) => [a.id, a])), [accounts]);
  const savedRecs = useAtlasStore((s) => s.recommendations);
  const sourceDocuments = useAtlasStore((s) => s.sourceDocuments);
  // Live: the edited recommendation (not yet saved) simulated with the
  // complete engine; its saved version is replaced by id, never added twice.
  const preview = React.useMemo(
    () => previewRecommendation({ rec: value, holdings, recommendations: savedRecs, accounts, fx, sourceDocuments }),
    [value, holdings, savedRecs, accounts, fx, sourceDocuments]
  );
  const targetSet = value.proposedValue != null;
  const keep = isKeepCurrent(value);
  // An account-only recommendation whose account was removed: shown, so None can clear it.
  const removedAccountOnly = !value.relatedHoldingId && !!value.relatedAccountId && !accountById[value.relatedAccountId];
  const id = React.useId();
  const known = value.type in RECOMMENDATION_TYPE_LABEL;

  return (
    <div className="space-y-3">
      <Label htmlFor={`${id}-title`}>Title</Label>
      <Input id={`${id}-title`} value={value.title} onChange={(e) => onChange({ title: e.target.value })} />
      <Label htmlFor={`${id}-type`}>Type</Label>
      <Select id={`${id}-type`} data-testid="rec-type" value={value.type} onChange={(e) => onChange({ type: e.target.value as RecommendationType })}>
        {/* An unknown stored type (an earlier or edited workspace) stays selected as it is, never re-typed. */}
        {!known && <option value={value.type}>{typeLabel(value.type)}</option>}
        {RECOMMENDATION_TYPE_GROUPS.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.types.map((t) => (
              <option key={t} value={t}>
                {RECOMMENDATION_TYPE_LABEL[t]}
              </option>
            ))}
          </optgroup>
        ))}
      </Select>
      <RecCurrencyField value={value} fx={fx} onChange={(next) => onChange(next)} />

      <div className="border-t border-ink-100 pt-3">
        <Label htmlFor={`${id}-holding`}>Linked holding</Label>
        <Select
          id={`${id}-holding`}
          value={value.relatedHoldingId ?? (removedAccountOnly ? REMOVED_ACCOUNT : "")}
          onChange={(e) => {
            if (e.target.value === REMOVED_ACCOUNT) return;
            // Holding and account links change together (engines/recommendationLinks).
            onChange(linkToHolding(value, e.target.value || undefined, { holdings, accounts }));
          }}
        >
          <option value="">— None (advisory only) —</option>
          {value.relatedHoldingId && !holdings.some((h) => h.id === value.relatedHoldingId) && (
            <option value={value.relatedHoldingId}>Removed holding ({value.relatedHoldingId}): choose a current one or None</option>
          )}
          {removedAccountOnly && <option value={REMOVED_ACCOUNT}>Removed account ({value.relatedAccountId}): choose a holding or None</option>}
          {holdings.map((h) => {
            const acct = accountById[h.accountId];
            return (
              <option key={h.id} value={h.id}>
                {h.assetName} {h.identifier ? `(${h.identifier.value})` : ""} · {acct?.name ?? "—"}
              </option>
            );
          })}
        </Select>

        <div className="grid grid-cols-1 gap-3 mt-3 sm:grid-cols-2">
          <div>
            <Label htmlFor={`${id}-amount`}>Action amount (optional)</Label>
            <div className="flex gap-1.5">
              <Input
                id={`${id}-amount`}
                type="number"
                value={value.actionAmount ?? ""}
                onChange={(e) => onChange({ actionAmount: e.target.value === "" ? undefined : Number(e.target.value) })}
                placeholder={value.actionAmountUnit === "percent" ? "e.g. 40 for 40%" : value.type === "rebalance" ? "Signed (negative trims)" : "e.g. 50000"}
                disabled={(!value.relatedHoldingId && value.type !== "buy") || targetSet}
                aria-label="Action amount"
              />
              <Select className="w-20" value={value.actionAmountUnit ?? "amount"} onChange={(e) => onChange({ actionAmountUnit: e.target.value as "amount" | "percent" })} aria-label="Action amount unit">
                <option value="amount">{value.currency}</option>
                <option value="percent">%</option>
              </Select>
            </div>
            <div className={`text-2xs mt-1 ${targetSet ? "text-warning-600 font-medium" : "text-ink-500"}`} data-testid="action-amount-note">
              {targetSet
                ? "Ignored while a target value is set: the target takes precedence. Clear the target to use an action amount."
                : value.actionAmountUnit === "percent"
                ? "Percent of the linked holding's current value."
                : `Absolute amount in ${value.currency}.`}
            </div>
          </div>
          <div>
            <Label htmlFor={`${id}-target`}>Proposed value (override)</Label>
            <Input
              id={`${id}-target`}
              type="number"
              value={value.proposedValue ?? ""}
              onChange={(e) => onChange({ proposedValue: e.target.value === "" ? undefined : Number(e.target.value) })}
              placeholder="e.g. 0 to fully sell"
              disabled={!value.relatedHoldingId}
              aria-label="Proposed value"
            />
            <div className="text-2xs text-ink-500 mt-1">In {value.currency}. Wins over the action amount if both are set.</div>
          </div>
        </div>

        <div className="mt-3">
          <RecPreview preview={preview} taxFacts={actionTaxFacts(value, { holdings, accounts, preview })} />
        </div>
      </div>

      <Label htmlFor={`${id}-rationale`}>{keep ? "Reason for keeping the current holdings (required)" : "Rationale"}</Label>
      <Textarea id={`${id}-rationale`} rows={4} value={value.rationale} onChange={(e) => onChange({ rationale: e.target.value })} aria-label={keep ? "Reason for keeping the current holdings" : "Rationale"} />
      {keep && (
        <div className="text-2xs text-ink-500" data-testid="keep-current-note">
          A proposal that keeps the current holdings: no holding or cash changes. The reason is printed first in the proposal. It can&apos;t be approved
          without one, or issued beside approved changes.
        </div>
      )}
      <Label htmlFor={`${id}-benefit`}>Client benefit</Label>
      <Textarea id={`${id}-benefit`} rows={2} value={value.clientBenefit ?? ""} onChange={(e) => onChange({ clientBenefit: e.target.value })} />
      <Label htmlFor={`${id}-risk`}>Risk / tradeoff</Label>
      <Textarea id={`${id}-risk`} rows={2} value={value.riskTradeoff ?? ""} onChange={(e) => onChange({ riskTradeoff: e.target.value })} />
      <Label htmlFor={`${id}-tax`}>Tax note</Label>
      <Textarea id={`${id}-tax`} rows={2} value={value.taxNote ?? ""} onChange={(e) => onChange({ taxNote: e.target.value })} />
      <Label htmlFor={`${id}-step`}>Implementation step</Label>
      <Textarea id={`${id}-step`} rows={2} value={value.implementationStep ?? ""} onChange={(e) => onChange({ implementationStep: e.target.value })} />

      <div className="border-t border-ink-100 pt-3 space-y-3">
        <label className="flex min-h-11 items-start gap-2.5 text-[13px]">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-navy-700"
            data-testid="rec-form-approved"
            checked={value.approvedByAdvisor && !(keep && !hasReason(value))}
            disabled={keep && !hasReason(value)}
            onChange={(e) => onChange({ approvedByAdvisor: e.target.checked, status: statusAfterApproval(value, e.target.checked) })}
          />
          <span>
            <span className="block font-medium text-ink-900">Approved</span>
            <span className="block text-2xs text-ink-500">
              Approving applies this recommendation to the Before / After allocation straight away.
              {wasApproved && " Changing its amounts, currency, linked holding or type clears the approval when you save; approve it again afterwards."}
            </span>
          </span>
        </label>
        <label className="flex min-h-11 items-start gap-2.5 text-[13px]">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-navy-700" data-testid="rec-form-client-facing" checked={value.includeInPdf} onChange={(e) => onChange({ includeInPdf: e.target.checked })} />
          <span>
            <span className="block font-medium text-ink-900">Show this explanation in the client proposal</span>
            <span className="block text-2xs text-ink-500">
              Prints its rationale in the client proposal. When it&apos;s off, an approved recommendation still counts in the figures, and its explanation appears only in the advisor record. Approving never turns this on.
            </span>
          </span>
        </label>
      </div>

      <details className="group rounded-md ring-1 ring-inset ring-ink-100" data-testid="rec-form-more">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-3 text-[13px] font-medium text-ink-700 hover:text-ink-900 [&::-webkit-details-marker]:hidden">
          <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" aria-hidden />
          More options
        </summary>
        <div className="grid grid-cols-1 gap-3 px-3 pb-3 sm:grid-cols-2">
          <div>
            <Label htmlFor={`${id}-priority`}>Priority</Label>
            <Select id={`${id}-priority`} value={value.priority} onChange={(e) => onChange({ priority: e.target.value as Recommendation["priority"] })}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </Select>
          </div>
          {value.status === "excluded" ? (
            <p className="text-[13px] text-ink-600 sm:pt-6">Rejected. Reopen it from its row to change its progress.</p>
          ) : (
            <div>
              <Label htmlFor={`${id}-progress`}>Progress</Label>
              <Select id={`${id}-progress`} name="progress" value={value.status} onChange={(e) => onChange({ status: e.target.value as RecommendationStatus })}>
                {progressOptions(value).map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </Select>
              <p className="mt-1 text-2xs text-ink-500">For your own tracking. Approval is the Approved box above.</p>
            </div>
          )}
        </div>
      </details>

      <div className="flex gap-2 pt-3 border-t border-ink-100">
        <Button onClick={onSave}>Save</Button>
        <Button variant="ghost" onClick={onRemove}>
          Delete
        </Button>
      </div>
    </div>
  );
}
