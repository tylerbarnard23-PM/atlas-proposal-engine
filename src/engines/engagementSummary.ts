// The client list (docs/roadmap/MULTI_CLIENT_MANAGEMENT.md section 6): one row per engagement, read from its saved
// workspace text. Status, stage and next action come from the same engines the engagement's own top bar and stage rail
// use (readiness, proposal status, version facts), so the list and the engagement never disagree. The list never loads
// the store (loading it saves a workspace), and it never computes a status for a workspace it can't read as this build's.
//
// Ruling (MC3): the list's status is computed without Claude share facts (they live on the server and are per tab);
// a separate "Shared with Claude" tag comes from this browser's share list.

import type { AtlasState } from "@/store/useStore";
import { blankWorkspace, STORE_READS_AS_IS_SINCE, STORE_VERSION } from "@/store/blankWorkspace";
import { carriedAdvisor, DELETED_MARKER_VERSION, isDeletedMarker, type EngagementEntry } from "./engagements";
import type { AdvisorProfile } from "@/domain/types";
import { evaluateWorkspaceReadiness } from "./complianceEngine";
import { normalizeHoldings } from "./normalizationEngine";
import { briefFactsOf, READINESS_STAGES, readinessTasks, type ReadinessStage } from "./readinessTasks";
import { latestVersionFacts, readinessPillState, stageMarkers, type PillTone } from "./deliverState";
import { proposalFactsOf, proposalStatus } from "./proposalStatus";
import { snapshotStatus } from "./approvedSnapshot";
import { hasPortfolioEvidence, nextAction } from "./nextAction";
import { withReturn } from "@/lib/returnLink";
import { HOME } from "@/lib/legacyRoutes";

export type RowCondition = "ok" | "missing" | "deleted" | "unreadable" | "older" | "newer";
/** The first stage with work left; "done" once the proposal is delivered. */
export type RowStage = ReadinessStage | "done";

export interface EngagementRow {
  id: string;
  key: string;
  clientId: string;
  /** The advisor's label, else the household or client name. */
  name: string;
  /** The client's own name when a label is shown instead. */
  clientName: string | null;
  /** The advisor's own name for the client in the list, or null (UI polish PR 7: it travels in the client's backup). */
  label: string | null;
  archived: boolean;
  createdAt: string;
  lastOpenedAt: string | null;
  condition: RowCondition;
  stage: RowStage | null;
  pill: { tone: PillTone; text: string } | null;
  /** The engagement's next action, opened in that engagement. */
  next: { label: string; href: string } | null;
  accounts: number;
  holdings: number;
  approvedVersions: number;
  pdfRecords: number;
  accountNames: string[];
  /** Folded text the search matches. */
  searchText: string;
}

const UNNAMED = "New client (unnamed)";

/** Case- and accent-insensitive form for search. */
export const foldText = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** An in-app link opened in this engagement's tab binding (a full page load). */
export function inEngagement(href: string, id: string): string {
  const hash = href.indexOf("#");
  const path = hash < 0 ? href : href.slice(0, hash);
  const frag = hash < 0 ? "" : href.slice(hash);
  return `${path}${path.includes("?") ? "&" : "?"}e=${encodeURIComponent(id)}${frag}`;
}

type Saved = { state?: Partial<AtlasState> | null; version?: unknown; stratovellDeleted?: unknown };

export function summarizeEngagement(entry: EngagementEntry, raw: string | null, opts: { now: Date; lastOpenedAt?: string | null }): EngagementRow {
  const row: EngagementRow = {
    id: entry.id,
    key: entry.key,
    clientId: entry.clientId,
    name: entry.label ?? UNNAMED,
    clientName: null,
    label: entry.label,
    archived: !!entry.archivedAt,
    createdAt: entry.createdAt,
    lastOpenedAt: opts.lastOpenedAt ?? null,
    condition: "ok",
    stage: null,
    pill: null,
    next: null,
    accounts: 0,
    holdings: 0,
    approvedVersions: 0,
    pdfRecords: 0,
    accountNames: [],
    searchText: foldText(entry.label ?? ""),
  };
  if (raw == null) return { ...row, condition: "missing" };
  if (isDeletedMarker(raw)) return { ...row, condition: "deleted" };
  let saved: Saved;
  try {
    saved = JSON.parse(raw) as Saved;
  } catch {
    return { ...row, condition: "unreadable" };
  }
  const s = saved?.state;
  if (!s || typeof s !== "object" || !s.client) return { ...row, condition: "unreadable" };

  const own = (s.client.householdName || s.client.fullName || "").trim() || null;
  const accounts = Array.isArray(s.accounts) ? s.accounts : [];
  const named: EngagementRow = {
    ...row,
    name: entry.label ?? own ?? UNNAMED,
    clientName: entry.label ? own : null,
    accounts: accounts.length,
    holdings: Array.isArray(s.holdings) ? s.holdings.length : 0,
    approvedVersions: Array.isArray(s.snapshots) ? s.snapshots.length : 0,
    pdfRecords: Array.isArray(s.pdfHistory) ? s.pdfHistory.length : 0,
    accountNames: accounts.map((a) => a?.name).filter((n): n is string => typeof n === "string"),
  };
  named.searchText = foldText([entry.label, s.client.fullName, s.client.householdName, ...named.accountNames].filter(Boolean).join(" "));

  const version = typeof saved.version === "number" ? saved.version : 0;
  if (version > STORE_VERSION && version < DELETED_MARKER_VERSION) return { ...named, condition: "newer" };
  // An older workspace is updated by the store when it opens; its status isn't guessed here.
  if (version < STORE_READS_AS_IS_SINCE) return { ...named, condition: "older", next: { label: "Open to update", href: inEngagement("/dashboard", entry.id) } };

  try {
    const state = s as AtlasState;
    const holdings = normalizeHoldings(state.holdings, state.fxRates, state.client.proposalOutputCurrency);
    const checks = evaluateWorkspaceReadiness({
      drafts: [state.workingDraft, ...(state.alternatives ?? [])],
      client: state.client,
      advisor: state.advisor,
      accounts: state.accounts,
      holdings,
      recommendations: state.recommendations,
      disclosures: state.disclosures,
      fxRates: state.fxRates,
      sourceDocuments: state.sourceDocuments,
      fxConfirmation: state.fxConfirmation,
      now: opts.now,
      classifications: state.classifications,
      versions: state.snapshots ?? [],
    });
    const view = readinessTasks(checks, briefFactsOf(state.client, holdings, state.classifications));
    const latest = latestVersionFacts(state.snapshots ?? [], state.pdfHistory ?? [], (v) => snapshotStatus(v, state, opts.now).kind === "matches");
    const proposal = proposalFactsOf({
      share: null,
      inputRevision: "",
      waitingCopy: false,
      recommendations: state.recommendations,
      memberIds: state.workingDraft.memberIds,
      returnedIds: null,
      approvedNeedsReview: view.byStage.proposal.some((i) => i.code === "allocation_current" || i.code === "allocation_eligible"),
      latest,
    });
    const status = proposalStatus(proposal);
    const done = stageMarkers({ view, holdings: state.holdings.length, status });
    const counts = { accounts: state.accounts.length, holdings: state.holdings.length };
    const action = nextAction({ holdings: state.holdings.length, view, latest, proposal });
    return {
      ...named,
      stage: READINESS_STAGES.find((st) => !done[st]) ?? "done",
      // Final usability task 7: a new client's row says where to start, as its pill does.
      pill: readinessPillState(view, latest, proposal, hasPortfolioEvidence(counts)),
      // Task 6: the firm-details step opens the Firm page with a way back to the clients home.
      next: { label: action.label, href: inEngagement(withReturn(action.href, HOME, entry.id), entry.id) },
    };
  } catch {
    return { ...named, condition: "unreadable" };
  }
}

export interface RowFilter {
  query: string;
  show: "active" | "archived" | "all";
  stage: RowStage | "any";
  sharedOnly: boolean;
}

const recency = (r: EngagementRow) => r.lastOpenedAt ?? r.createdAt;

/** The rows a filter shows, most recently opened (else created) first. */
export function filterRows(rows: EngagementRow[], f: RowFilter, sharedIds: ReadonlySet<string>): EngagementRow[] {
  const terms = foldText(f.query).split(/\s+/).filter(Boolean);
  return rows
    .filter((r) => (f.show === "all" ? true : f.show === "archived" ? r.archived : !r.archived))
    .filter((r) => f.stage === "any" || r.stage === f.stage)
    .filter((r) => !f.sharedOnly || sharedIds.has(r.id))
    .filter((r) => terms.every((t) => r.searchText.includes(t)))
    .sort((a, b) => recency(b).localeCompare(recency(a)));
}

/** A saved workspace's state, when this build reads its version as is; null otherwise. */
function readableState(from: string | null): Partial<AtlasState> | null {
  if (!from || isDeletedMarker(from)) return null;
  try {
    const v = JSON.parse(from) as Saved;
    if (typeof v?.version === "number" && v.version >= STORE_READS_AS_IS_SINCE && v.version <= STORE_VERSION && v.state && typeof v.state === "object") return v.state;
  } catch {
    return null;
  }
  return null;
}

/** Task 6: the allow-listed advisor and firm-branding fields a saved workspace lends a new client (null: none). */
export function firmOfWorkspace(from: string | null): AdvisorProfile | null {
  return carriedAdvisor(readableState(from)?.advisor);
}

/**
 * A new engagement's saved workspace: a blank client, with the advisor and firm (the allow-listed fields only, task 6),
 * strategies, models and approved list of the engagement the list was opened from (D2: firm settings stay in each
 * workspace), in the store's own envelope.
 */
export function newEngagementText(from: string | null, now: Date): { text: string; clientId: string } {
  const fresh = blankWorkspace();
  fresh.proposal = { ...fresh.proposal, createdAt: now.toISOString(), updatedAt: now.toISOString() };
  const source = readableState(from);
  const advisor = carriedAdvisor(source?.advisor);
  const state: AtlasState =
    source && advisor
      ? {
          ...fresh,
          advisor,
          strategies: Array.isArray(source.strategies) ? source.strategies : [],
          models: Array.isArray(source.models) ? source.models : [],
          // PR 6c-3: the advisor's approved list is reference data too.
          approvedList: Array.isArray(source.approvedList) ? source.approvedList : [],
          proposal: { ...fresh.proposal, advisorId: advisor.id },
        }
      : fresh;
  return { text: JSON.stringify({ state, version: STORE_VERSION }), clientId: state.client.id };
}
