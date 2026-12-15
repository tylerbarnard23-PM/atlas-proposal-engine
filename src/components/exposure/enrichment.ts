// PR 8 (docs/roadmap/OKAFOR_ACCEPTANCE.md): the lookup Portfolio › Exposure starts by itself, and what the advisor is
// told. Kept out of the component so it is tested on its own. Only identifiers are sent (lookupBody); the store
// records what a source stated, and only where nothing of the advisor's or Claude's is recorded.
import type { ProvenanceSource, SecurityClassification } from "@/domain/classification";
import type { Holding } from "@/domain/types";
import { enrichmentBatches, enrichmentPlan, enrichmentRecords, type EnrichmentPlan } from "@/engines/classificationEnrichment";
import type { SourcedSecurityFacts } from "@/securityData/lookup";
import { formatCalendarDate } from "@/utils/formatting";
import { lookupBody } from "./classificationReview";

export type EnrichmentOutcome =
  | { kind: "idle" }
  | {
      kind: "done";
      recorded: { key: string; name: string }[];
      notAvailable: { key: string; name: string; notes: string[] }[];
      /** Found by a source, but its security type is neither on the statement nor stated by SEC EDGAR: nothing recorded. */
      needsType: { key: string; name: string }[];
      kept: string[];
      text: string;
    }
  | { kind: "off" | "error"; text: string };

const SOURCE_LABEL: Partial<Record<ProvenanceSource, string>> = {
  sec_edgar: "SEC EDGAR",
  sec_nport: "SEC EDGAR (N-PORT)",
  openfigi: "OpenFIGI identifiers",
  synthetic_fixture: "synthetic recorded responses (not real data)",
};
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

function summary(
  recorded: SecurityClassification[],
  names: Map<string, string>,
  notAvailable: { name: string; notes: string[] }[],
  needsType: { name: string }[],
  kept: string[],
  skipped: EnrichmentPlan["skipped"]
): string {
  const parts: string[] = [];
  if (recorded.length) {
    const sources = [...new Set(recorded.map((r) => SOURCE_LABEL[r.provenance.source] ?? r.provenance.source))];
    const dates = [...new Set(recorded.map((r) => formatCalendarDate(r.provenance.retrievedAt)))];
    parts.push(`Recorded ${recorded.length} classification${recorded.length === 1 ? "" : "s"} from ${list(sources)}, retrieved ${list(dates)}: ${recorded.map((r) => names.get(r.key) ?? r.key).join(", ")}.`);
  }
  if (notAvailable.length) parts.push(`Not available from any public source: ${notAvailable.map((n) => (n.notes.length ? `${n.name} (${n.notes.join(" ")})` : n.name)).join("; ")}.`);
  if (needsType.length)
    parts.push(`Found, but the statement doesn't say what kind of security it is, so nothing was recorded: ${needsType.map((n) => n.name).join(", ")}. Use Review in the list below to record it.`);
  if (kept.length) parts.push(`${kept.length} kept as you recorded ${kept.length === 1 ? "it" : "them"}.`);
  if (skipped.some((s) => s.reason === "cash")) parts.push("Cash isn't looked up.");
  const noId = skipped.filter((s) => s.reason === "no_identifier");
  if (noId.length) parts.push(`Not looked up (no ticker, ISIN or CUSIP on the statement): ${noId.map((s) => s.name).join(", ")}.`);
  return parts.join(" ");
}

/**
 * One pass over the holdings not yet tried in this tab. A key is marked tried once a source answered for it, so a
 * failure is retried by Look up again, never automatically.
 */
export async function runEnrichment(deps: {
  holdings: readonly Holding[];
  classifications: readonly SecurityClassification[];
  tried: Set<string>;
  post: (body: string) => Promise<{ status: number; json: () => Promise<unknown> }>;
  record: (records: SecurityClassification[]) => { recorded: string[]; kept: string[] };
}): Promise<EnrichmentOutcome> {
  const plan = enrichmentPlan(deps.holdings, deps.classifications, deps.tried);
  if (plan.targets.length === 0) return { kind: "idle" };
  const results: SourcedSecurityFacts[] = [];
  for (const batch of enrichmentBatches(plan.targets)) {
    let status: number;
    let body: { code?: string; error?: string; results?: SourcedSecurityFacts[] };
    try {
      const res = await deps.post(lookupBody(batch));
      status = res.status;
      body = ((await res.json().catch(() => ({}))) ?? {}) as typeof body;
    } catch {
      return { kind: "error", text: "The public data lookup couldn't reach the server. Look up again, or review each holding to enter it yourself." };
    }
    if (status === 503 && body.code === "security_data_off")
      return { kind: "off", text: "Public data lookup is off in this environment. Unclassified holdings stay Not available; review each to enter it yourself." };
    if (status !== 200 || !Array.isArray(body.results)) return { kind: "error", text: `The public data lookup failed${body.error ? `: ${body.error}` : ""}. Look up again, or review each holding to enter it yourself.` };
    results.push(...body.results);
  }
  for (const t of plan.targets) deps.tried.add(t.key);
  const { records, notAvailable, needsType } = enrichmentRecords(plan.targets, deps.holdings, results);
  const written = records.length ? deps.record(records) : { recorded: [], kept: [] };
  const names = new Map(plan.targets.map((t) => [t.key, deps.holdings.find((h) => h.id === t.holdingIds[0])?.assetName ?? t.key] as const));
  const recorded = records.filter((r) => written.recorded.includes(r.key));
  return {
    kind: "done",
    recorded: recorded.map((r) => ({ key: r.key, name: names.get(r.key)! })),
    notAvailable,
    needsType,
    kept: written.kept,
    text: summary(recorded, names, notAvailable, needsType, written.kept, plan.skipped),
  };
}

/**
 * Found in the Okafor run (docs/roadmap/OKAFOR_ACCEPTANCE.md): one lookup at a time, always for the client shown.
 * A lookup answered after the client changed writes nothing, marks nothing tried and shows nothing; a run asked for
 * while one is running happens once it ends (with the state as it is then), never dropped.
 */
export function enrichmentRunner(deps: {
  current: () => { clientId: string; holdings: readonly Holding[]; classifications: readonly SecurityClassification[] };
  tried: (clientId: string) => Set<string>;
  post: (body: string) => Promise<{ status: number; json: () => Promise<unknown> }>;
  record: (clientId: string, records: SecurityClassification[]) => { recorded: string[]; kept: string[] };
  show: (clientId: string, outcome: EnrichmentOutcome) => void;
  busy?: (running: boolean) => void;
}): { run: () => Promise<void>; idle: () => Promise<void> } {
  let active: Promise<void> | null = null;
  let again = false;
  const loop = async () => {
    deps.busy?.(true);
    try {
      do {
        again = false;
        const { clientId, holdings, classifications } = deps.current();
        const tried = new Set(deps.tried(clientId));
        const next = await runEnrichment({
          holdings,
          classifications,
          tried,
          post: deps.post,
          record: (records) => (deps.current().clientId === clientId ? deps.record(clientId, records) : { recorded: [], kept: [] }),
        });
        if (deps.current().clientId !== clientId) {
          again = true;
          continue;
        }
        for (const k of tried) deps.tried(clientId).add(k);
        if (next.kind !== "idle") deps.show(clientId, next);
      } while (again);
    } finally {
      deps.busy?.(false);
    }
  };
  const run = () => {
    if (active) {
      again = true;
      return active;
    }
    active = loop().finally(() => (active = null));
    return active;
  };
  return { run, idle: async () => { while (active) await active; } };
}

type RunnerDeps = Parameters<typeof enrichmentRunner>[0];
const IDLE: EnrichmentOutcome = { kind: "idle" };

/**
 * PR 8 (#165 review): the tab's one enrichment coordinator. Every Exposure mount subscribes to it, so leaving Exposure
 * during a lookup and coming back never starts a second lookup beside the first, and an answer is shown by whichever
 * mount is open when it arrives. The last outcome is kept per client: switching clients never carries one across.
 */
export function enrichmentHub(deps: Omit<RunnerDeps, "show" | "busy">) {
  const listeners = new Set<() => void>();
  const last = new Map<string, EnrichmentOutcome>();
  let running = false;
  const notify = () => listeners.forEach((l) => l());
  const runner = enrichmentRunner({
    ...deps,
    show: (id, outcome) => {
      last.set(id, outcome);
      notify();
    },
    busy: (r) => {
      running = r;
      notify();
    },
  });
  return {
    run: runner.run,
    idle: runner.idle,
    running: () => running,
    outcome: (clientId: string): EnrichmentOutcome => last.get(clientId) ?? IDLE,
    forget: (clientId: string) => {
      last.delete(clientId);
      notify();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
export type EnrichmentHub = ReturnType<typeof enrichmentHub>;

let TAB: EnrichmentHub | null = null;
/** The tab's hub, made on first use from `make`; later calls return the same one. */
export function tabEnrichment(make: () => Omit<RunnerDeps, "show" | "busy">): EnrichmentHub {
  return (TAB ??= enrichmentHub(make()));
}

/**
 * Launch configuration (docs/roadmap/LAUNCH_CONFIGURATION.md): whether this server offers the holdings lookup, asked
 * once per tab. Anything but a clear yes means no: the screen then shows no lookup control or status.
 */
export function holdingsLookupAvailability(get: () => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>): () => Promise<boolean> {
  let answer: Promise<boolean> | null = null;
  return () =>
    (answer ??= (async () => {
      try {
        const r = await get();
        if (!r.ok) return false;
        return ((await r.json()) as { holdingsLookup?: unknown })?.holdingsLookup === true;
      } catch {
        return false;
      }
    })());
}
