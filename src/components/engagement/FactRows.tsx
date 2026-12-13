"use client";

import * as React from "react";
import { Check, Pencil } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import type { Account, AccountTaxTreatmentAnswer, Holding } from "@/domain/types";
import { COST_BASIS_DECIMALS, COST_BASIS_INPUT_HELP, TAX_TREATMENTS, TAX_TREATMENT_LABEL, costBasisStatus, parseCostBasisInput, taxTreatmentStatus } from "@/engines/taxFacts";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Input";
import { formatCurrency, formatTimestampDate } from "@/utils/formatting";

// Advisor UX phase 1 (#126): an account's tax treatment and a holding's cost basis, answered beside Claude's question.
// Each answer is saved to the account or holding itself, so Accounts & Assets, the next share and the proposal all
// read the same value. Nothing is inferred: an account's tax treatment is only what the advisor confirms. An amount is
// read strictly (Codex's review of 54743d3, finding 5). Task 6: used by the question card.

const UNKNOWN_NOTE = "Unknown (recorded by you)";

function OnFile({ value, when, onChange, testId }: { value: string; when: string | null; onChange: () => void; testId: string }) {
  return (
    <span className="flex flex-wrap items-center gap-2" data-testid={testId} data-state="on-file">
      <Check className="h-3.5 w-3.5 text-positive-600" aria-hidden />
      <span className="text-ink-900">
        <span className="text-ink-500">On file: </span>
        <strong>{value}</strong>
        {when && <span className="text-ink-500"> · {when}</span>}
      </span>
      <button type="button" onClick={onChange} className="inline-flex items-center gap-1 text-[13px] text-navy-700 underline underline-offset-2">
        <Pencil className="h-3 w-3" aria-hidden />
        Change
      </button>
    </span>
  );
}

export function TaxTreatmentRow({ account }: { account: Account }) {
  const record = useAtlasStore((s) => s.recordAccountTaxTreatment);
  const t = taxTreatmentStatus(account);
  const [editing, setEditing] = React.useState(false);
  const [choice, setChoice] = React.useState<AccountTaxTreatmentAnswer | "">("");
  const onFile = t.status !== "not_recorded" && !editing;
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px]" data-testid="answer-account" data-account-id={account.id}>
      <span>
        <span className="font-medium text-ink-900">{account.name}</span>
        <span className="text-ink-500"> · {account.baseCurrency}</span>
      </span>
      {onFile ? (
        <OnFile
          value={t.status === "recorded" ? TAX_TREATMENT_LABEL[t.value!] : UNKNOWN_NOTE}
          when={t.reviewedAt ? `reviewed ${formatTimestampDate(t.reviewedAt)}` : null}
          onChange={() => {
            setChoice(t.status === "recorded" ? t.value! : "unknown");
            setEditing(true);
          }}
          testId="answer-account-on-file"
        />
      ) : (
        <span className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={`tax-${account.id}`}>
            Tax treatment of {account.name}
          </label>
          <Select id={`tax-${account.id}`} className="h-8 w-44" value={choice} onChange={(e) => setChoice(e.target.value as AccountTaxTreatmentAnswer | "")} data-testid="answer-account-select">
            <option value="">Choose…</option>
            {TAX_TREATMENTS.map((v) => (
              <option key={v} value={v}>
                {TAX_TREATMENT_LABEL[v]}
              </option>
            ))}
            <option value="unknown">Unknown</option>
          </Select>
          <Button
            size="sm"
            disabled={!choice}
            onClick={() => {
              if (!choice) return;
              record(account.id, choice);
              setEditing(false);
            }}
            data-testid="answer-account-save"
          >
            Save
          </Button>
          {editing && (
            <button type="button" className="text-[13px] text-navy-700 underline underline-offset-2" onClick={() => setEditing(false)}>
              Cancel
            </button>
          )}
        </span>
      )}
    </li>
  );
}

export function CostBasisRow({ holding, accountName }: { holding: Holding; accountName: string }) {
  const record = useAtlasStore((s) => s.recordHoldingCostBasis);
  const c = costBasisStatus(holding);
  const [editing, setEditing] = React.useState(false);
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const onFile = c.status !== "not_recorded" && !editing;
  // Codex's review of 54743d3 (finding 5): the entry is read strictly; an invalid one is refused, never turned into an amount.
  function save(entry: string | "unknown") {
    const basis = entry === "unknown" ? "unknown" : parseCostBasisInput(entry);
    if (basis === null) return setError(`${COST_BASIS_INPUT_HELP} If it isn't known, choose Unknown.`);
    if (!record(holding.id, basis)) return setError("This holding is no longer in the engagement.");
    setError(null);
    setEditing(false);
    setText("");
  }
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px]" data-testid="answer-holding" data-holding-id={holding.id}>
      <span>
        <span className="font-medium text-ink-900">{holding.assetName}</span>
        <span className="text-ink-500">
          {" "}
          · {accountName} · value {formatCurrency(holding.nativeMarketValue, holding.currency)}
        </span>
      </span>
      {onFile ? (
        <OnFile
          value={c.status === "recorded" ? formatCurrency(c.amount!, c.currency) : UNKNOWN_NOTE}
          when={c.recordedAt ? `recorded ${formatTimestampDate(c.recordedAt)}` : null}
          onChange={() => {
            // Prefilled at the recorded precision (whole cents), so saving it unchanged is valid and changes no fact.
            setText(c.amount != null ? c.amount.toFixed(COST_BASIS_DECIMALS).replace(/\.00$/, "") : "");
            setEditing(true);
          }}
          testId="answer-holding-on-file"
        />
      ) : (
        <span className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={`basis-${holding.id}`}>
            Cost basis of {holding.assetName} in {holding.currency}
          </label>
          <span className="text-ink-500">{holding.currency}</span>
          <Input
            id={`basis-${holding.id}`}
            inputMode="decimal"
            className="h-8 w-36"
            placeholder="Cost basis"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            aria-invalid={error ? true : undefined}
            onKeyDown={(e) => {
              if (e.key === "Enter" && text.trim()) save(text);
            }}
            data-testid="answer-holding-input"
          />
          <Button size="sm" disabled={!text.trim()} onClick={() => save(text)} data-testid="answer-holding-save">
            Save
          </Button>
          <Button size="sm" variant="secondary" onClick={() => save("unknown")} data-testid="answer-holding-unknown">
            Unknown
          </Button>
          {editing && (
            <button type="button" className="text-[13px] text-navy-700 underline underline-offset-2" onClick={() => setEditing(false)}>
              Cancel
            </button>
          )}
          {error && (
            <span role="alert" className="w-full text-right text-[12px] text-negative-600">
              {error}
            </span>
          )}
        </span>
      )}
    </li>
  );
}
