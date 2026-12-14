import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import { useNormalizedHoldings } from "@/hooks/useNormalizedHoldings";
import { useFxNow } from "@/hooks/useFxNow";
import { evaluateDesk } from "@/engines/allocationDesk";
import { capacityFacts, type CapacityFact, type CapacityInput } from "@/engines/capacityFacts";
import { questionLabel } from "@/engines/clientDiscovery";
import type { ClientProfile } from "@/domain/types";

// Spec 4.2: the capacity facts beside the advisor's capacity assessment. Calculated from the recorded answers and the
// investable assets the allocation desk values (the one engine Claude's evidence reads too); never scored. Neutral
// type only: no threshold, band or colour that reads as good or bad, and a fact missing an input says which.

const inputLabel = (i: CapacityInput) => (i === "investable_assets" ? "investable assets in scope" : questionLabel(i));

export function capacityValueText(f: CapacityFact): string {
  if (f.value == null) return f.reason ?? "Can't calculate.";
  switch (f.unit) {
    case "pct":
      return `${f.value.toFixed(1)}%`;
    case "ratio":
      return `${f.value.toFixed(1)}×`;
    case "months":
      return `${f.value.toFixed(1)} months`;
    case "years":
      return `${f.value} ${f.value === 1 ? "year" : "years"}`;
  }
}

export function CapacityFactsList({ facts }: { facts: CapacityFact[] }) {
  return (
    <div className="rounded-md border border-ink-100 p-3" data-testid="capacity-facts">
      <p className="text-xs text-ink-600">Capacity facts: calculated, not scored. Weigh them in your own assessment above.</p>
      <dl className="mt-2 divide-y divide-ink-100">
        {facts.map((f) => (
          <div key={f.id} className="grid gap-x-4 gap-y-0.5 py-2 sm:grid-cols-[minmax(0,14rem)_1fr]" data-fact={f.id} data-calculated={f.value != null}>
            <dt className="text-sm text-ink-800">{f.label}</dt>
            <dd className="min-w-0">
              <span className={f.value == null ? "text-sm text-ink-600" : "text-sm font-semibold tabular-nums text-ink-900"}>{capacityValueText(f)}</span>
              <span className="block text-xs text-ink-500">
                {f.formula}. From: {f.inputs.map(inputLabel).join(", ")}.
                {f.rates.length > 0 && <> Rates: {f.rates.map((r) => `${r.pair} ${r.rate} (${r.asOf})`).join(", ")}.</>}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The facts for the current workspace: the desk's scope total (draft view), or not available while a position is unvalued. */
export function CapacityFacts({ client }: { client: ClientProfile }) {
  const normalized = useNormalizedHoldings();
  const now = useFxNow();
  const accounts = useAtlasStore((s) => s.accounts);
  const recommendations = useAtlasStore((s) => s.recommendations);
  const draft = useAtlasStore((s) => s.workingDraft);
  const fxRates = useAtlasStore((s) => s.fxRates);
  const reportingCurrency = normalized.reportingCurrency;
  const facts = React.useMemo(() => {
    const desk = evaluateDesk({ holdings: normalized.holdings, accounts, recommendations, draft, fx: { reportingCurrency, rates: fxRates, now }, view: "draft" });
    const investable = desk.unvalued.length || desk.totals.current == null ? null : desk.totals.current;
    return capacityFacts({ client, investable, reportingCurrency, fxRates, now });
  }, [client, normalized.holdings, accounts, recommendations, draft, fxRates, reportingCurrency, now]);
  return <CapacityFactsList facts={facts} />;
}
