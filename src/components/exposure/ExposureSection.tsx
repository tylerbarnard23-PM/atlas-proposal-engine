"use client";

import * as React from "react";
import Link from "next/link";
import { useAtlasStore } from "@/store/useStore";
import { useNormalizedHoldings } from "@/hooks/useNormalizedHoldings";
import { useFxNow } from "@/hooks/useFxNow";
import { evaluateDesk } from "@/engines/allocationDesk";
import { evaluateExposure, type ExposureDimension, type IndustryLevel } from "@/engines/exposureEngine";
import { classificationKey } from "@/engines/securityClassification";
import { Card, CardBody } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { formatCalendarDate, formatCurrency, formatPercent } from "@/utils/formatting";
import { cn } from "@/utils/cn";
import { industryCoverageBase } from "@/engines/versionExposure";
import { BasisLegend, BucketRows, basesIn } from "./ExposureBars";
import { ClassificationReview } from "./ClassificationReview";
import { Concentration } from "./Concentration";
import { holdingsLookupAvailability, tabEnrichment, type EnrichmentOutcome } from "./enrichment";
import { DIMENSIONS, LEVELS, dimensionTabs, hasKnownData, industryLevelsApply } from "./exposureView";

// PR 4 (spec 7.4): Portfolio › Exposure. Read-only over the shared desk evaluator and the exposure engine: current
// holdings against the working draft, in the accounts the proposal covers. Nothing here calculates on its own.

// PR 8: what this tab has already asked the public sources, per client: switching clients never carries it across. A
// failure isn't marked tried, so it is asked again only by Look up again.
const TRIED = new Map<string, Set<string>>();
const triedFor = (clientId: string) => TRIED.get(clientId) ?? TRIED.set(clientId, new Set()).get(clientId)!;
// One coordinator for the tab, shared by every Exposure mount: one lookup at a time, always for the client shown when
// it starts (enrichmentRunner); a remount while a lookup is pending joins it rather than starting another.
const hub = () =>
  tabEnrichment(() => ({
    current: () => {
      const s = useAtlasStore.getState();
      return { clientId: s.client.id, holdings: s.holdings, classifications: s.classifications };
    },
    tried: triedFor,
    post: (body) => fetch("/api/security-data", { method: "POST", headers: { "content-type": "application/json" }, body }),
    record: (_id, records) => useAtlasStore.getState().enrichClassifications(records),
  }));
const subscribe = (listener: () => void) => hub().subscribe(listener);
// Launch configuration (docs/roadmap/LAUNCH_CONFIGURATION.md): the lookup runs, and its status shows, only where the
// server offers it. Elsewhere the screen shows no lookup control, status or setup message.
const lookupAvailable = holdingsLookupAvailability(() => fetch("/api/security-data", { cache: "no-store" }));
const IDLE_OUTCOME: EnrichmentOutcome = { kind: "idle" };

function useEnrichment() {
  const clientId = useAtlasStore((s) => s.client.id);
  const holdings = useAtlasStore((s) => s.holdings);
  const classifications = useAtlasStore((s) => s.classifications);
  const outcome = React.useSyncExternalStore(subscribe, () => hub().outcome(clientId), () => IDLE_OUTCOME);
  const running = React.useSyncExternalStore(subscribe, () => hub().running(), () => false);
  const [available, setAvailable] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    void lookupAvailable().then((a) => live && setAvailable(a));
    return () => {
      live = false;
    };
  }, []);
  // Runs by itself for holdings not yet tried; once tried, a key waits for Look up again.
  React.useEffect(() => {
    if (!available || hub().outcome(clientId).kind === "off") return;
    void hub().run();
  }, [available, clientId, holdings, classifications]);
  const again = () => {
    TRIED.delete(clientId);
    hub().forget(clientId);
    void hub().run();
  };
  return { available, outcome, running, again };
}

function EnrichmentStatus({ available, outcome, running, again }: ReturnType<typeof useEnrichment>) {
  if (!available || outcome.kind === "off" || (!running && outcome.kind === "idle")) return null;
  const retry = outcome.kind === "error" || (outcome.kind === "done" && outcome.notAvailable.length > 0);
  return (
    <div role="status" data-testid="enrichment-status" className={cn("flex flex-col gap-2 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-start sm:justify-between", outcome.kind === "error" ? "border-negative-200 bg-negative-50 text-negative-700" : "border-navy-100 bg-navy-50/70 text-ink-800")}>
      <p className="max-w-3xl">
        <span className="font-medium text-ink-900">Public data. </span>
        {running ? "Looking up supported holdings by ticker, ISIN or CUSIP only; nothing else is sent." : outcome.kind === "idle" ? "" : outcome.text}
      </p>
      {retry && !running && (
        <Button size="sm" variant="secondary" onClick={again} className="shrink-0">
          Look up again
        </Button>
      )}
    </div>
  );
}

export default function ExposureSection() {
  const enrichment = useEnrichment();
  const holdings = useAtlasStore((s) => s.holdings);
  const normalized = useNormalizedHoldings();
  const now = useFxNow();
  const accounts = useAtlasStore((s) => s.accounts);
  const recommendations = useAtlasStore((s) => s.recommendations);
  const draft = useAtlasStore((s) => s.workingDraft);
  const fxRates = useAtlasStore((s) => s.fxRates);
  const classifications = useAtlasStore((s) => s.classifications);
  const reportingCurrency = normalized.reportingCurrency;

  const [dimension, setDimension] = React.useState<ExposureDimension>("asset_class");
  const [level, setLevel] = React.useState<IndustryLevel>("division");
  const [reviewing, setReviewing] = React.useState<{ key: string; positionId: string; name: string } | null>(null);

  const desk = React.useMemo(
    () => evaluateDesk({ holdings: normalized.holdings, accounts, recommendations, draft, fx: { reportingCurrency, rates: fxRates, now }, view: "draft" }),
    [normalized.holdings, accounts, recommendations, draft, fxRates, reportingCurrency, now]
  );
  const exposure = React.useMemo(() => evaluateExposure({ desk, holdings, classifications, industryLevel: level, recommendations }), [desk, holdings, classifications, level, recommendations]);
  const tabs = dimensionTabs(exposure.dimensions);
  const shown = tabs.some((t) => t.id === dimension) ? dimension : "asset_class";
  const view = exposure.dimensions[shown];
  const money = (n: number) => formatCurrency(n, reportingCurrency, { compact: true });
  const legend = basesIn(view.buckets);
  const meta = DIMENSIONS.find((d) => d.id === shown)!;
  const charted = hasKnownData(view);
  const proposedDiffers = exposure.totals.proposed !== exposure.totals.current || desk.positions.some((p) => p.current !== p.proposed);
  const holdingById = new Map(holdings.map((h) => [h.id, h] as const));
  const review = (positionId: string, name: string) => {
    const h = holdingById.get(positionId);
    setReviewing({ key: classificationKey(h ?? { id: positionId }), positionId, name });
  };

  if (desk.positions.length === 0 && desk.unvalued.length === 0) {
    return (
      <Card>
        <CardBody className="py-10 text-center">
          <p className="text-base font-semibold text-ink-900">No holdings in the proposal&apos;s accounts yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-600">Add a statement or holdings to see the proposal&apos;s exposure here.</p>
          <Link href="/engagement/portfolio/statements" className="mt-4 inline-block text-sm font-medium text-navy-700 underline-offset-4 hover:underline">
            Add a statement
          </Link>
        </CardBody>
      </Card>
    );
  }

  const top = exposure.concentration.slice(0, 10);
  const scoped = desk.scope.accounts;
  const scopeText =
    scoped.length === 0 ? "No accounts in scope" : scoped.length <= 3 ? scoped.map((a) => a.name).join(", ") : `${scoped.length} accounts ${desk.scope.chosen ? "chosen for the proposal" : "in scope"}`;
  const coverage = view.coverage.current;
  const coverageText =
    shown === "asset_class"
      ? "Every valued holding has an asset class."
      : coverage == null
        ? shown === "industry"
          ? "No single-company holdings, so industry doesn't apply."
          : "Nothing here has this kind of data."
        : `${shown === "industry" ? "Industry data covers" : shown === "geography" ? "Issuer country data covers" : "Currency data covers"} ${formatPercent(coverage, 0)} of ${view.coverage.of === "single_company" ? industryCoverageBase(view.coverage) : "the portfolio"}${shown === "geography" ? " (cash aside)" : ""}.`;

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-ink-900">Exposure</h2>
        <p className="max-w-2xl text-sm text-ink-600">
          {scopeText}: {money(exposure.totals.current)} today
          {proposedDiffers ? `, ${money(exposure.totals.proposed)} with the working draft` : ". The working draft changes nothing yet, so one bar shows today"}.{" "}
          <Link href="/engagement/proposal/allocation" className="font-medium text-navy-700 underline-offset-4 hover:underline">
            Change accounts or the draft
          </Link>
        </p>
      </header>

      <EnrichmentStatus {...enrichment} />

      <div role="tablist" aria-label="Exposure dimension" className="flex gap-1 overflow-x-auto rounded-lg bg-slatey-100 p-1">
        {tabs.map((d) => (
          <button
            key={d.id}
            role="tab"
            aria-selected={d.id === shown}
            onClick={() => setDimension(d.id)}
            className={cn(
              "shrink-0 rounded-md px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-400",
              d.id === shown ? "bg-white font-semibold text-ink-900 shadow-sm" : "text-ink-600 hover:text-ink-900"
            )}
          >
            {d.label}
          </button>
        ))}
      </div>

      <Card>
        <CardBody className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="max-w-2xl">
              <p className="text-sm font-medium text-ink-900">{coverageText}</p>
              <p className="mt-0.5 text-xs text-ink-500">{meta.note}</p>
            </div>
            {shown === "industry" && industryLevelsApply(view.buckets) && (
              <label className="flex shrink-0 items-center gap-2 text-xs text-ink-600">
                Group by
                <select className="rounded-md border border-ink-200 bg-white px-2 py-1 text-xs" value={level} onChange={(e) => setLevel(e.target.value as IndustryLevel)}>
                  {LEVELS.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {charted ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 pb-2">
                <BasisLegend present={legend.bases} notApplicable={legend.notApplicable} />
                {proposedDiffers && <p className="text-xs text-ink-500">Thin bar today, thick bar with the working draft</p>}
              </div>
              <BucketRows buckets={view.buckets} totals={exposure.totals} compare={proposedDiffers} />
            </>
          ) : (
            <p className="text-sm text-ink-600" data-testid="exposure-none-known">
              Nothing is recorded for this yet{view.gaps.length ? ": review the holdings listed below to record it." : "."}
            </p>
          )}
        </CardBody>
      </Card>

      {view.suggestions.length > 0 && (
        <section aria-labelledby="exp-suggestions" className="rounded-lg border border-dashed border-gold-300 bg-gold-50/60 p-4">
          <h3 id="exp-suggestions" className="text-sm font-semibold text-ink-900">
            Claude suggests, not counted
          </h3>
          <p className="mt-0.5 text-xs text-ink-600">These stay in Not available until you accept them in the review.</p>
          <ul className="mt-2 space-y-1.5">
            {view.suggestions.map((s) => (
              <li key={s.positionId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  {s.name}: <span className="text-ink-700">{s.label}</span> <span className="text-ink-500">({money(s.current)})</span>
                </span>
                <Button size="sm" variant="ghost" onClick={() => review(s.positionId, s.name)}>
                  Review
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {view.gaps.length > 0 && (
        <Card>
          <CardBody>
            <h3 className="text-sm font-semibold text-ink-900">Unclassified and not available</h3>
            <p className="mt-0.5 text-xs text-ink-500">Shown as Not available above, never as zero. Review each to record its source or enter it yourself.</p>
            <ul className="mt-2 divide-y divide-ink-100">
              {view.gaps.map((g) => (
                <li key={g.positionId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>
                    <span className="text-ink-900">{g.name}</span>
                    <span className="block text-xs text-ink-500">
                      {g.reason}; {money(g.current)}
                    </span>
                  </span>
                  <Button size="sm" variant="secondary" onClick={() => review(g.positionId, g.name)} aria-label={`Review ${g.name}`}>
                    Review
                  </Button>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}

      <Concentration rows={top} lookThrough={exposure.lookThrough} compare={proposedDiffers} />

      {exposure.unvalued.length > 0 && (
        <p className="rounded-md bg-warning-50 px-3 py-2 text-sm text-warning-600">
          Not valued, so left out of every figure above: {exposure.unvalued.map((u) => u.name).join(", ")}. Add an exchange rate to include them.
        </p>
      )}

      {exposure.sources.length > 0 && (
        <footer className="text-xs text-ink-500">
          Sources: {exposure.sources.map((s) => (s.asOf ? `${s.label} (${formatCalendarDate(s.asOf)})` : s.label)).join("; ")}.
        </footer>
      )}

      <Drawer open={!!reviewing} onClose={() => setReviewing(null)} title="Classification review">
        {reviewing && <ClassificationReview key={reviewing.key} keyName={reviewing.key} holding={holdingById.get(reviewing.positionId)} name={reviewing.name} lookupAvailable={enrichment.available} />}
      </Drawer>
    </div>
  );
}
