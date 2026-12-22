"use client";

import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import { costBasisMissingIds } from "@/engines/taxFacts";
import { Button } from "@/components/ui/Button";

// Final polish P1: one explicit action records every missing cost basis in a taxable account as Unknown. It asks first,
// names the holdings, and never touches a recorded amount or an earlier Unknown (the store re-checks the list).

export function RecordMissingCostBasis({ compact = false }: { compact?: boolean }) {
  const accounts = useAtlasStore((s) => s.accounts);
  const holdings = useAtlasStore((s) => s.holdings);
  const record = useAtlasStore((s) => s.recordMissingCostBasisUnknown);
  const ids = React.useMemo(() => costBasisMissingIds({ accounts, holdings }), [accounts, holdings]);
  const [asking, setAsking] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  if (ids.length === 0) return note ? <p className="text-[13px] text-positive-700" role="status">{note}</p> : null;
  const name = (id: string) => holdings.find((h) => h.id === id)?.assetName ?? "Unnamed holding";
  const label = `Record ${ids.length} missing cost ${ids.length === 1 ? "basis" : "bases"} as Unknown`;
  return (
    <div className="text-[13px] text-ink-700" data-testid="record-missing-cost-basis">
      {!compact && !asking && (
        <p className="mb-1.5">
          {ids.length} {ids.length === 1 ? "holding" : "holdings"} in taxable accounts {ids.length === 1 ? "has" : "have"} no cost basis recorded. A sale there can&apos;t show its tax facts until each is entered or marked Unknown.
        </p>
      )}
      {!asking ? (
        <Button size="sm" variant="secondary" onClick={() => { setNote(null); setAsking(true); }} data-testid="record-missing-cost-basis-open">
          {label}
        </Button>
      ) : (
        <div className="rounded-md bg-slatey-50 px-3 py-2 ring-1 ring-inset ring-ink-100" role="group" aria-label={label}>
          <p className="font-medium text-ink-900">Record Unknown for these holdings?</p>
          <ul className="mt-1 list-disc pl-5" data-testid="record-missing-cost-basis-list">
            {ids.map((id) => (
              <li key={id}>{name(id)}</li>
            ))}
          </ul>
          <p className="mt-1 text-ink-600">Cost bases already recorded, as an amount or as Unknown, stay as they are. You can enter an amount later on each holding.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => {
                const r = record(ids);
                setAsking(false);
                setNote(r.ok ? `Recorded Unknown for ${r.recorded.length} ${r.recorded.length === 1 ? "holding" : "holdings"}.` : r.reason);
              }}
              data-testid="record-missing-cost-basis-confirm"
            >
              Record as Unknown
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {note && <p className="mt-1 text-[13px] text-warning-700" role="status">{note}</p>}
    </div>
  );
}
