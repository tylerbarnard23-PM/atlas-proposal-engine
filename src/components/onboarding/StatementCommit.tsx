"use client";

import * as React from "react";
import { AlertTriangle, Loader2, XCircle } from "lucide-react";
import { saveStatementImport, useAtlasStore } from "@/store/useStore";
import { Button } from "@/components/ui/Button";
import type { ExtractionResult } from "@/domain/types";
import type { ImportReview } from "@/engines/importCompleteness";
import { extractionToWorkspace } from "@/ingestion/documents/toWorkspace";
import { OVERLAP_REASON_LABELS, attributionProblem, decisionProblem, planStatementImport, type StatementAccountPlan, type StatementDecision } from "@/engines/importOverlap";
import { rowsAgainstTotal } from "@/engines/importCompleteness";
import { matchShownRows, statementConfirmedNotice, type ShownStatementRow } from "@/engines/statementSuggestions";
import { formatCalendarDate } from "@/utils/formatting";
import { accountLabel, holdingsTotal, nativeTotal } from "./HouseholdAccounts";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const o0 = (p: { overlaps: { account: { name: string } }[] }) => p.overlaps[0];

/**
 * Statement-first onboarding: before anything is saved, where the statement goes and what it changes: each account it
 * adds, or an existing account it may overlap, which changes only by the advisor's explicit choice. Cancel discards the
 * statement on screen and writes nothing.
 *
 * The review of 95a80e2: a document whose rows can't be attributed to its accounts stops here; an existing account's
 * holdings are replaced only by a complete, reconciled account; and success is reported only once the save has landed.
 * If it doesn't land, the statement stays here for the advisor to add again against the household as now saved.
 */
export function StatementCommit({
  result,
  file,
  review,
  confirmValues = null,
  household,
  onCancel,
  onCommitted,
}: {
  result: ExtractionResult;
  file: File;
  review: ImportReview;
  /** Final usability task 5: the rows the advisor confirmed at the end of the review (fix round 1: only these are recorded). */
  confirmValues?: ShownStatementRow[] | null;
  household: string | null;
  onCancel: () => void;
  onCommitted: (summary: string) => void;
}) {
  const client = useAtlasStore((s) => s.client);
  const accounts = useAtlasStore((s) => s.accounts);
  const holdings = useAtlasStore((s) => s.holdings);
  const fxRates = useAtlasStore((s) => s.fxRates);
  const rc = client.proposalOutputCurrency || "USD";
  const imported = React.useMemo(
    () => extractionToWorkspace(result, { fileName: file.name, sizeBytes: file.size, reportingCurrency: rc, country: client.reportingCountry, review }),
    [result, file, rc, client.reportingCountry, review]
  );
  const plan = React.useMemo(() => planStatementImport(imported, { accounts, holdings }), [imported, accounts, holdings]);
  // Choices by the statement account's position (its records are rebuilt when the review changes).
  const [choices, setChoices] = React.useState<Record<number, StatementDecision>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const decisions = Object.fromEntries(plan.map((p, i) => [p.incoming.id, choices[i]]));
  const unattributed = attributionProblem(imported);
  const problem =
    unattributed ??
    (!household ? "Name the household first." : null) ??
    (imported.holdings.length === 0 ? "This statement has no holdings to add." : null) ??
    decisionProblem(plan, decisions);
  const updates = plan.filter((_, i) => choices[i]?.kind === "update").length;

  async function commit() {
    setError(null);
    const names = plan.map((p, i) => {
      const c = choices[i];
      const target = c?.kind === "update" ? accounts.find((a) => a.id === c.accountId) : undefined;
      return target ? `updated ${target.name} (${plural(p.holdings.length, "holding")})` : `added ${p.incoming.name} (${plural(p.holdings.length, "holding")})`;
    });
    setSaving(true);
    try {
      const r = await saveStatementImport(imported, decisions);
      if (r.ok) {
        // Recorded only once the statement is saved, with the bulk confirm's own record, and only for the rows the review
        // showed, matched to this conversion by their source rows (confirmStatementValues).
        const confirmed = confirmValues?.length ? useAtlasStore.getState().confirmStatementValues(imported.sourceDocument.id, matchShownRows(imported.holdings, confirmValues)).length : 0;
        const values = confirmValues?.length ? ` ${statementConfirmedNotice(confirmed, imported.sourceDocument.statementDate ?? null, confirmValues.length - confirmed)}` : "";
        return onCommitted(`${file.name}: ${names.join("; ")}, in ${household}. Saved in this browser.${values}`);
      }
      // Another tab's save may have changed the household: the advisor chooses again against it.
      if (r.why === "refused" || r.why === "dropped") setChoices({});
      setError(r.error);
    } catch (e) {
      setError(`The statement wasn't added: ${e instanceof Error ? e.message : String(e)}. The household is as it was; add it again.`);
    } finally {
      setSaving(false);
    }
  }

  if (unattributed) {
    return (
      <div className="space-y-3 rounded-md bg-negative-50 ring-1 ring-inset ring-negative-600/30 p-4" data-testid="statement-commit">
        <p role="alert" className="flex items-start gap-2 text-[14px] text-ink-900" data-testid="statement-unattributed">
          <XCircle className="h-4 w-4 mt-0.5 shrink-0 text-negative-600" aria-hidden />
          <span>{unattributed}</span>
        </p>
        <Button variant="secondary" onClick={onCancel} data-testid="cancel-statement">
          Choose another statement
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-md bg-slatey-50 ring-1 ring-inset ring-ink-100 p-4" data-testid="statement-commit">
      <p className="text-[14px] text-ink-900">
        Destination: <strong data-testid="commit-destination">{household ?? "name the household above"}</strong>
        {result.clientNameDetected && <span className="text-ink-600"> · the statement names {result.clientNameDetected}</span>}
      </p>
      <ul className="space-y-3">
        {plan.map((p, i) => {
          // The review of bad7482: an account in another currency shows its own amount, and its converted value labelled.
          const native = nativeTotal(p.holdings, rc);
          const converted = holdingsTotal(p.holdings, fxRates, rc).text;
          const total = native ? `${native} (${converted} converted)` : converted;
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
                    <label key={o.account.id} className={`flex items-start gap-2 text-[13px] ${p.replaceBlocked.length ? "text-ink-500" : "text-ink-900"}`}>
                      <input
                        type="radio"
                        name={`overlap-${i}`}
                        disabled={p.replaceBlocked.length > 0}
                        checked={choices[i]?.kind === "update" && choices[i].accountId === o.account.id}
                        onChange={() => setChoices((c) => ({ ...c, [i]: { kind: "update", accountId: o.account.id } }))}
                        data-testid="overlap-update"
                      />
                      <span>
                        Update {o.account.name} with this statement: its {plural(o.existingHoldings, "holding")} are replaced by this statement&apos;s {p.holdings.length}.
                      </span>
                    </label>
                  ))}
                  {p.replaceBlocked.length > 0 && <UpdateBlocked plan={p} />}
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
        <Button onClick={commit} disabled={!!problem || saving} iconLeft={saving ? <Loader2 className="h-4 w-4 animate-spin" /> : undefined} data-testid="commit-statement">
          {saving ? "Saving…" : `Add to ${household ?? "the household"}`}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={saving} data-testid="cancel-statement">
          Cancel
        </Button>
        {problem && (
          <span className="text-2xs text-ink-600" data-testid="commit-blocked">
            {problem}
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="flex items-start gap-2 text-[13px] text-negative-600" data-testid="commit-error">
          <XCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden /> {error}
        </p>
      )}
    </div>
  );
}

/**
 * Why Update isn't available for a statement account (#140: one explanation of the existing decision). A statement
 * not exactly matching a total printed in cents gets one warning with the currency, the amount short or over, and why
 * an update needs the cent; a total whose currency can't be established says so; anything else wasn't read completely.
 */
export function UpdateBlocked({ plan: p }: { plan: StatementAccountPlan }) {
  const saved = `${o0(p).account.name}'s saved positions are kept.`;
  if (p.blockedBy?.kind === "cents") {
    const b = p.blockedBy;
    return (
      <p className="flex items-start gap-2 rounded-md bg-paper ring-1 ring-inset ring-warning-500/40 p-2 text-[13px] text-ink-800" data-testid="update-blocked" data-reason="cents">
        <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-warning-600" aria-hidden />
        <span>
          <span className="font-medium">Update isn&apos;t available:</span> the rows {rowsAgainstTotal(b.stated, b.extracted, b.currency)}. An update
          replaces saved positions, so it must match its statement total to the cent. {saved}
        </span>
      </p>
    );
  }
  const currency = p.blockedBy?.kind === "currency";
  return (
    <div className="rounded-md bg-paper ring-1 ring-inset ring-negative-600/30 p-2 text-[13px] text-ink-800" data-testid="update-blocked" data-reason={currency ? "currency" : "incomplete"}>
      <p className="font-medium text-negative-600">
        {currency
          ? "Update isn't available: this statement's total can't be checked, so it could erase saved positions."
          : "Update isn't available: this statement wasn't read completely, so it could erase saved positions."}
      </p>
      <ul className="mt-1 list-disc pl-5">
        {p.replaceBlocked.map((b) => (
          <li key={b}>{b[0].toUpperCase() + b.slice(1)}.</li>
        ))}
      </ul>
      <p className="mt-1 text-ink-600">
        {saved} {currency ? "Upload a statement whose total can be checked, then update it." : "Resolve the rows above, or upload a complete copy of the statement, then update it."}
      </p>
    </div>
  );
}
