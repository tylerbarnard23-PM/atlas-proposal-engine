"use client";

import * as React from "react";
import { AlertTriangle } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import { Button } from "@/components/ui/Button";
import type { ExtractionResult } from "@/domain/types";
import type { ImportReview } from "@/engines/importCompleteness";
import { extractionToWorkspace } from "@/ingestion/documents/toWorkspace";
import { OVERLAP_REASON_LABELS, decisionProblem, planStatementImport, type StatementDecision } from "@/engines/importOverlap";
import { formatCalendarDate } from "@/utils/formatting";
import { accountLabel, holdingsTotal } from "./HouseholdAccounts";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Statement-first onboarding: before anything is saved, where the statement goes and what it changes: each account it
 * adds, or an existing account it may overlap, which changes only by the advisor's explicit choice. Cancel discards the
 * statement on screen and writes nothing.
 */
export function StatementCommit({
  result,
  file,
  review,
  household,
  onCancel,
  onCommitted,
}: {
  result: ExtractionResult;
  file: File;
  review: ImportReview;
  household: string | null;
  onCancel: () => void;
  onCommitted: (summary: string) => void;
}) {
  const client = useAtlasStore((s) => s.client);
  const accounts = useAtlasStore((s) => s.accounts);
  const holdings = useAtlasStore((s) => s.holdings);
  const fxRates = useAtlasStore((s) => s.fxRates);
  const apply = useAtlasStore((s) => s.applyStatementImport);
  const rc = client.proposalOutputCurrency || "USD";
  const imported = React.useMemo(
    () => extractionToWorkspace(result, { fileName: file.name, sizeBytes: file.size, reportingCurrency: rc, country: client.reportingCountry, review }),
    [result, file, rc, client.reportingCountry, review]
  );
  const plan = React.useMemo(() => planStatementImport(imported, { accounts, holdings }), [imported, accounts, holdings]);
  // Choices by the statement account's position (its records are rebuilt when the review changes).
  const [choices, setChoices] = React.useState<Record<number, StatementDecision>>({});
  const [error, setError] = React.useState<string | null>(null);
  const decisions = Object.fromEntries(plan.map((p, i) => [p.incoming.id, choices[i]]));
  const problem =
    (!household ? "Name the household first." : null) ??
    (imported.holdings.length === 0 ? "This statement has no holdings to add." : null) ??
    decisionProblem(plan, decisions);
  const updates = plan.filter((_, i) => choices[i]?.kind === "update").length;

  function commit() {
    setError(null);
    const r = apply(imported, decisions);
    if (!r.ok) return setError(r.error);
    const names = plan.map((p, i) => {
      const c = choices[i];
      const target = c?.kind === "update" ? accounts.find((a) => a.id === c.accountId) : undefined;
      return target ? `updated ${target.name} (${plural(p.holdings.length, "holding")})` : `added ${p.incoming.name} (${plural(p.holdings.length, "holding")})`;
    });
    onCommitted(`${file.name}: ${names.join("; ")}, in ${household}.`);
  }

  return (
    <div className="space-y-3 rounded-md bg-slatey-50 ring-1 ring-inset ring-ink-100 p-4" data-testid="statement-commit">
      <p className="text-[14px] text-ink-900">
        Destination: <strong data-testid="commit-destination">{household ?? "name the household above"}</strong>
        {result.clientNameDetected && <span className="text-ink-600"> · the statement names {result.clientNameDetected}</span>}
      </p>
      <ul className="space-y-3">
        {plan.map((p, i) => {
          const total = holdingsTotal(p.holdings, fxRates, rc).text;
          const asOf = p.incoming.asOf ? `, as of ${formatCalendarDate(p.incoming.asOf)}` : "";
          return (
            <li key={i} className="space-y-2" data-testid="statement-account">
              <p className="text-[13px] text-ink-900">
                <strong>{accountLabel(p.incoming)}</strong>: {plural(p.holdings.length, "holding")}, {total}
                {asOf}
              </p>
              {p.overlaps.length === 0 ? (
                <p className="text-[13px] text-ink-700" data-testid="account-will-add">
                  Will be added as a new account.
                </p>
              ) : (
                <fieldset className="space-y-2 rounded-md bg-warning-50 ring-1 ring-inset ring-warning-500/30 p-3" data-testid="account-overlap">
                  <legend className="sr-only">What to do with {p.incoming.name}</legend>
                  {p.overlaps.map((o) => (
                    <p key={o.account.id} className="flex items-start gap-2 text-[13px] text-ink-800">
                      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-warning-600" aria-hidden />
                      <span>
                        May already be in this household as <strong>{accountLabel(o.account)}</strong>: {o.reasons.map((r) => OVERLAP_REASON_LABELS[r]).join(", ")}
                        {o.matchedPositions > 0 && `; ${o.matchedPositions} of ${p.holdings.length} positions already there`}. It now holds{" "}
                        {plural(o.existingHoldings, "holding")}, {holdingsTotal(holdings.filter((h) => h.accountId === o.account.id), fxRates, rc).text}. Adding both would count
                        them twice.
                      </span>
                    </p>
                  ))}
                  {p.overlaps.map((o) => (
                    <label key={o.account.id} className="flex items-start gap-2 text-[13px] text-ink-900">
                      <input
                        type="radio"
                        name={`overlap-${i}`}
                        checked={choices[i]?.kind === "update" && choices[i].accountId === o.account.id}
                        onChange={() => setChoices((c) => ({ ...c, [i]: { kind: "update", accountId: o.account.id } }))}
                        data-testid="overlap-update"
                      />
                      <span>
                        Update {o.account.name} with this statement: its {plural(o.existingHoldings, "holding")} are replaced by this statement&apos;s {p.holdings.length}.
                      </span>
                    </label>
                  ))}
                  <label className="flex items-start gap-2 text-[13px] text-ink-900">
                    <input type="radio" name={`overlap-${i}`} checked={choices[i]?.kind === "add"} onChange={() => setChoices((c) => ({ ...c, [i]: { kind: "add" } }))} data-testid="overlap-add" />
                    <span>Add as a separate account: only if it is a different account. Both count in the household total.</span>
                  </label>
                </fieldset>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-[13px] text-ink-700" data-testid="commit-summary">
        {plural(plan.length - updates, "account")} to add{updates ? `, ${plural(updates, "account")} to update` : ""}. Nothing is saved until you add it.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={commit} disabled={!!problem} data-testid="commit-statement">
          Add to {household ?? "the household"}
        </Button>
        <Button variant="secondary" onClick={onCancel} data-testid="cancel-statement">
          Cancel
        </Button>
        {problem && (
          <span className="text-2xs text-ink-600" data-testid="commit-blocked">
            {problem}
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-negative-600">
          {error}
        </p>
      )}
    </div>
  );
}
