import { ACCOUNT_WORDING } from "@/domain/accountTaxonomy";
import { CLIENT_SECTIONS } from "@/domain/clientSections";
import { CLIENT_WORDING } from "@/domain/clientWording";
import type { SecurityClassification } from "@/domain/classification";
import { DELIVERY_LAYOUT } from "@/domain/deliveryLayout";
import { HOLDING_CURRENCY_LABELS } from "@/domain/holdingCurrencyLabels";
import { RECORD_LAYOUT } from "@/domain/recordLayout";
import type {
  Account,
  AdvisorProfile,
  ApprovedSnapshot,
  ClientProfile,
  ComplianceCheck,
  Disclosure,
  FxConfirmation,
  FxRate,
  Holding,
  ModelRevision,
  Proposal,
  ProposalSection,
  Recommendation,
  SnapshotInputs,
  SourceDocument,
  StrategyRevision,
  WorkingDraft,
} from "@/domain/types";
import { currentDisclosure } from "@/domain/disclosureLibrary";
import { evaluateWorkspaceReadiness, readinessOk } from "./complianceEngine";
import { forReadiness } from "./importCompleteness";
import { normalizeHoldings } from "./normalizationEngine";
import { recordInputBasis } from "./allocationDesk";
import { classificationFor, classificationKey } from "./securityClassification";
import { findRevision } from "./strategyProposals";
import { checkSnapshot, projectSnapshotInputs } from "./workspaceBackup";
import { presentedClientBrief, presentedRiskAssessment } from "./clientDiscovery";
import { approvedBeforeZeroFloor, canonicalJson, contentHash, snapshotDraft, snapshotFingerprint, snapshotResults } from "./snapshotRecord";
import type { ProposalPdfTemplateProps, SnapshotPresentation } from "@/pdf/templates/ProposalPdfTemplate";

// D3 — review once, present consistently (R19/R20/R21 minimum). An approved
// version freezes the economic package the shared readiness passed on: the
// records the evaluator and the template read, the approved actions in saved
// order, the exact rates and the library revisions they use. Approving a
// version is a separate act from approving actions or drafting: it changes
// nothing else. The meeting view and every document from a version render
// from its frozen inputs with the shared template, never from the live
// workspace. A local application record, not a tamper-proof book of record.

/** The workspace a version is captured from (the store's data). */
export interface SnapshotSource {
  client: ClientProfile;
  advisor: AdvisorProfile;
  accounts: Account[];
  holdings: Holding[];
  recommendations: Recommendation[];
  proposal: Proposal;
  proposalSections: ProposalSection[];
  /** The disclosure library; the proposal's included and every required one are frozen. */
  disclosures: Disclosure[];
  fxRates: FxRate[];
  fxConfirmation: FxConfirmation | null;
  sourceDocuments: SourceDocument[];
  workingDraft: WorkingDraft;
  alternatives: WorkingDraft[];
  strategies: StrategyRevision[];
  models: ModelRevision[];
  snapshots: ApprovedSnapshot[];
  /** PR 3: the engagement's security classifications (a version freezes the ones its holdings use). */
  classifications?: SecurityClassification[];
}

/** The live readiness the app gates on (the same call as the PDF Preview and the route). */
export function workspaceReadiness(ws: SnapshotSource, now: Date): ComplianceCheck[] {
  return evaluateWorkspaceReadiness({
    client: ws.client,
    advisor: ws.advisor,
    accounts: ws.accounts,
    holdings: ws.holdings,
    recommendations: ws.recommendations,
    disclosures: ws.disclosures,
    fxRates: ws.fxRates,
    sourceDocuments: ws.sourceDocuments,
    fxConfirmation: ws.fxConfirmation,
    now,
    drafts: [ws.workingDraft, ...ws.alternatives],
    classifications: ws.classifications,
    versions: ws.snapshots,
  });
}

/** The alternative that owns the approved actions (readiness allows only one), else the active one. */
export function reviewedAlternative(ws: Pick<SnapshotSource, "recommendations" | "workingDraft" | "alternatives">): WorkingDraft {
  const approved = new Set(ws.recommendations.filter((r) => r.approvedByAdvisor).map((r) => r.id));
  return [ws.workingDraft, ...ws.alternatives].find((d) => d.memberIds.some((id) => approved.has(id))) ?? ws.workingDraft;
}

type Captured = Pick<ApprovedSnapshot, "alternative" | "inputs">;

/**
 * PR 4: the records for the version's holdings and proposed destinations, sorted by key; nothing when none is used.
 * Each is the record exposure uses for that security (the one key rule), so the version shows what was reviewed.
 */
function usedClassifications(ws: SnapshotSource, approved: Recommendation[]): { classifications?: SecurityClassification[] } {
  const keys = [...ws.holdings.map((h) => classificationKey(h)), ...approved.flatMap((r) => (r.destination ? [classificationKey({ id: r.destination.id })] : []))];
  const list = ws.classifications ?? [];
  const used = [...new Set(keys.map((k) => classificationFor(list, k)).filter((c): c is SecurityClassification => !!c))].sort((a, b) => a.key.localeCompare(b.key));
  return used.length ? { classifications: structuredClone(used) } : {};
}

/** What a version made now would hold (no gate, no identity). */
function capture(ws: SnapshotSource, now: Date): Captured {
  const reportingCurrency = ws.client.proposalOutputCurrency;
  const draft = reviewedAlternative(ws);
  const approved = ws.recommendations.filter((r) => r.approvedByAdvisor);
  const included = new Set(ws.proposal.disclosureIds);
  // The model the alternative is pinned to, and every strategy revision it or an approved sleeve names.
  const model = draft.model ? findRevision(ws.models, draft.model.id, draft.model.revision) : undefined;
  const strategyKeys = new Set<string>();
  for (const w of model?.strategyWeights ?? []) strategyKeys.add(`${w.strategyId}@${w.strategyRevision}`);
  for (const r of approved) if (r.destination?.strategy) strategyKeys.add(`${r.destination.strategy.id}@${r.destination.strategy.revision}`);
  const inputs: SnapshotInputs = projectSnapshotInputs({
    client: ws.client,
    advisor: ws.advisor,
    accounts: ws.accounts,
    holdings: ws.holdings,
    recommendations: approved,
    proposal: ws.proposal,
    sections: ws.proposalSections,
    // Frozen with their text as shown today: a later library change doesn't rewrite this version.
    disclosures: ws.disclosures.filter((d) => included.has(d.id) || d.required).map(currentDisclosure),
    fxRates: ws.fxRates,
    fxConfirmation: ws.fxConfirmation,
    sourceDocuments: ws.sourceDocuments.map(forReadiness),
    models: model ? [model] : [],
    strategies: ws.strategies.filter((s) => strategyKeys.has(`${s.id}@${s.revision}`)),
    // #109: the brief this version presents, frozen now (its presence marks the brief rendering).
    clientBrief: presentedClientBrief(ws.client),
    // Codex's review of 54743d3 (finding 3): this version names accounts by type and recorded tax treatment.
    accountWording: ACCOUNT_WORDING,
    // PR 2: the overall risk assessment this version presents (the reviewed level and date; approval requires it reviewed).
    riskAssessment: presentedRiskAssessment(ws.client),
    // Proposal delivery: this version's client PDF leads with Your Proposal; its working record is the advisor record.
    deliveryLayout: DELIVERY_LAYOUT,
    // #137: this version's holdings appendix names the currency of each amount (statement, approved, reporting).
    holdingCurrencyLabels: HOLDING_CURRENCY_LABELS,
    // PR 7: this version's advisor record prints Claude's reasoning and the exposure; its client PDF states the strategy.
    recordLayout: RECORD_LAYOUT,
    // Final usability task 8: this version's client PDF leaves out what recorded evidence shows doesn't apply.
    clientSections: CLIENT_SECTIONS,
    // UI polish PR 3: this version's client PDF prints the client's words, not the workflow's.
    clientWording: CLIENT_WORDING,
    // PR 4: the classifications its exposure reads, only when it uses any (a version without them is unchanged).
    ...usedClassifications(ws, approved),
  });
  const inputBasis = recordInputBasis(
    { holdings: normalizeHoldings(ws.holdings, ws.fxRates, reportingCurrency), accounts: ws.accounts, actions: approved, fxRates: ws.fxRates, reportingCurrency },
    now.toISOString()
  );
  return {
    alternative: structuredClone({ id: draft.id, name: draft.name, scopeAccountIds: draft.scopeAccountIds, targets: draft.targets, model: draft.model ?? null, inputBasis }),
    inputs,
  };
}

export type BuildSnapshot = { ok: true; snapshot: ApprovedSnapshot } | { ok: false; failing: string[] };

/**
 * The next approved version, only when the shared readiness passes now.
 * Creates the record only; the caller appends it.
 */
export function buildSnapshot(ws: SnapshotSource, opts: { now: Date; id: string; note?: string }): BuildSnapshot {
  const checks = workspaceReadiness(ws, opts.now);
  if (!readinessOk(checks)) return { ok: false, failing: checks.filter((c) => !c.passed).map((c) => c.label) };
  const { alternative, inputs } = capture(ws, opts.now);
  const note = opts.note?.trim();
  const base = {
    id: opts.id,
    version: Math.max(0, ...ws.snapshots.map((s) => s.version)) + 1,
    approvedAt: opts.now.toISOString(),
    approvedBy: { advisorId: ws.advisor.id, name: ws.advisor.name },
    ...(note ? { note } : {}),
    alternative,
    inputs,
  };
  return { ok: true, snapshot: { ...base, results: snapshotResults(base), fingerprint: snapshotFingerprint(base) } };
}

/** The shared readiness on a version's own inputs, at `now` (the server's clock when issuing). Inputs are never refreshed. */
export function snapshotReadiness(s: ApprovedSnapshot, now: Date): ComplianceCheck[] {
  const i = s.inputs;
  return evaluateWorkspaceReadiness({
    client: i.client,
    advisor: i.advisor,
    accounts: i.accounts,
    holdings: i.holdings,
    recommendations: i.recommendations,
    disclosures: i.disclosures,
    fxRates: i.fxRates,
    sourceDocuments: i.sourceDocuments,
    fxConfirmation: i.fxConfirmation,
    now,
    drafts: [snapshotDraft(s)],
    frozenVersion: true,
  });
}

const PARTS: { key: keyof SnapshotInputs | "alternative"; label: string }[] = [
  { key: "holdings", label: "holdings" },
  { key: "accounts", label: "accounts or funding" },
  { key: "recommendations", label: "approved actions" },
  { key: "fxRates", label: "exchange rates" },
  { key: "fxConfirmation", label: "exchange-rate confirmation" },
  { key: "strategies", label: "strategy revisions" },
  { key: "models", label: "model revision" },
  { key: "alternative", label: "alternative, scope or targets" },
  { key: "disclosures", label: "disclosures" },
  { key: "sections", label: "sections" },
  { key: "proposal", label: "proposal" },
  { key: "client", label: "client profile" },
  { key: "clientBrief", label: "client brief" },
  { key: "advisor", label: "advisor or firm" },
  { key: "sourceDocuments", label: "imports" },
  { key: "classifications", label: "security classifications" },
];

export type SnapshotStatus = { kind: "matches" } | { kind: "changed"; parts: string[] };

/**
 * Whether the workspace still holds what a version froze. Compared on
 * contents; the derived input record is ignored. A change never
 * touches the version: the advisor approves a new one.
 */
export function snapshotStatus(s: ApprovedSnapshot, ws: SnapshotSource, now: Date): SnapshotStatus {
  const live = capture(ws, now);
  // The input basis is derived from the holdings and rates compared below, so it isn't compared twice.
  const comparable = (c: Captured) => {
    const { inputBasis: _derived, ...alternative } = c.alternative;
    void _derived;
    return { inputs: c.inputs, alternative };
  };
  const a = comparable(s);
  const b = comparable(live);
  // A version approved before the brief was frozen has none: it is compared on what it holds (its client profile
  // still covers the brief's answers), so it never reports a change it can't have.
  if (s.inputs.clientBrief === undefined) delete (b.inputs as Partial<SnapshotInputs>).clientBrief;
  // Likewise a version approved before the accounts wording marker: its wording isn't a change in the workspace.
  if (s.inputs.accountWording === undefined) delete (b.inputs as Partial<SnapshotInputs>).accountWording;
  // And one approved before the overall risk assessment was frozen (PR 2): its answer is still in its client profile.
  if (s.inputs.riskAssessment === undefined) delete (b.inputs as Partial<SnapshotInputs>).riskAssessment;
  // And a version approved before the delivery layout marker.
  if (s.inputs.deliveryLayout === undefined) delete (b.inputs as Partial<SnapshotInputs>).deliveryLayout;
  // And one approved before the holding currency labels (#137).
  if (s.inputs.holdingCurrencyLabels === undefined) delete (b.inputs as Partial<SnapshotInputs>).holdingCurrencyLabels;
  // And one approved before the record layout marker (PR 7).
  if (s.inputs.recordLayout === undefined) delete (b.inputs as Partial<SnapshotInputs>).recordLayout;
  // And one approved before the client PDF's section choice marker (final usability task 8).
  if (s.inputs.clientSections === undefined) delete (b.inputs as Partial<SnapshotInputs>).clientSections;
  // And one approved before the client PDF's wording marker (UI polish PR 3).
  if (s.inputs.clientWording === undefined) delete (b.inputs as Partial<SnapshotInputs>).clientWording;
  // Release review: and one that froze no classification (approved before Exposure, or before any record for its
  // securities): a record added later, by the advisor or by automatic enrichment, isn't a change to what it approved.
  if (s.inputs.classifications === undefined) delete (b.inputs as Partial<SnapshotInputs>).classifications;
  // #141 review: an import frozen without its currency reason (approved under #139) isn't changed by the reason now read
  // from its saved extraction; only the explanation was added, never its status or figures.
  const frozenDocs = new Map((s.inputs.sourceDocuments ?? []).map((d) => [d.id, d]));
  b.inputs = {
    ...b.inputs,
    sourceDocuments: (b.inputs.sourceDocuments ?? []).map((d) => {
      const frozen = frozenDocs.get(d.id)?.importCompleteness;
      if (!frozen || frozen.currencyProblem || !d.importCompleteness?.currencyProblem) return d;
      const { currencyProblem: _added, ...kept } = d.importCompleteness;
      void _added;
      return { ...d, importCompleteness: kept };
    }),
  };
  if (contentHash(a) === contentHash(b)) return { kind: "matches" };
  const parts = PARTS.filter(({ key }) =>
    key === "alternative" ? canonicalJson(a.alternative) !== canonicalJson(b.alternative) : canonicalJson(a.inputs[key]) !== canonicalJson(b.inputs[key])
  ).map((p) => p.label);
  return { kind: "changed", parts };
}

/**
 * Why final issuance would refuse this version at `now`, or nothing: the version's own record must still check out,
 * and the shared readiness must pass on its frozen inputs. The final-PDF route decides with this, and the meeting view
 * and draft copy report it.
 */
export function finalIssuanceBlockers(s: ApprovedSnapshot, now: Date): { label: string; detail?: string }[] {
  const record = checkSnapshot(s);
  if (!record.ok) return [{ label: "The version's record", detail: record.error }];
  return snapshotReadiness(record.snapshot, now)
    .filter((c) => !c.passed)
    .map(({ label, detail }) => ({ label, detail }));
}

/**
 * The template's props for a version: its frozen inputs and figures, at its approval time, labelled with how it is
 * presented. Readiness is rerun when the document is viewed or exported (`issuedAt`, else now); the meeting view and a
 * draft copy also say when final issuance would refuse the version.
 */
export function snapshotTemplateProps(
  s: ApprovedSnapshot,
  opts: { variant: "draft" | "final"; presentation: SnapshotPresentation; issuedAt?: string; timeZone?: string }
): ProposalPdfTemplateProps {
  const i = s.inputs;
  const checkedAt = opts.issuedAt ?? new Date().toISOString();
  const blockers = opts.presentation === "issued" ? [] : finalIssuanceBlockers(s, new Date(checkedAt));
  return {
    client: i.client,
    advisor: i.advisor,
    accounts: i.accounts,
    holdings: i.holdings,
    recommendations: i.recommendations,
    sections: i.sections,
    disclosures: i.disclosures,
    proposal: i.proposal,
    fxRates: i.fxRates,
    fxConfirmation: i.fxConfirmation,
    strategies: i.strategies,
    models: i.models,
    modelPin: s.alternative.model,
    // #109: present the frozen brief when this version has one; a version approved before it renders as it always did.
    clientBrief: i.clientBrief,
    // Codex's review of 54743d3 (finding 3): an older version reprints its accounts' wording exactly as approved.
    ...(i.accountWording ? { accountWording: i.accountWording } : {}),
    // PR 2: only a version approved with it prints the overall risk assessment row; an older one reprints as approved.
    ...(i.riskAssessment ? { riskAssessment: i.riskAssessment } : {}),
    // Proposal delivery: only a version approved with the marker gets the client-story layout; an older one reprints as approved.
    ...(i.deliveryLayout ? { deliveryLayout: i.deliveryLayout } : {}),
    // #137: only a version approved with the marker gets the labelled holdings appendix; an older one reprints as approved.
    ...(i.holdingCurrencyLabels ? { holdingCurrencyLabels: i.holdingCurrencyLabels } : {}),
    // PR 7: only a version approved with the marker gets the evidence pages and the strategy paragraph, read from its frozen
    // classifications; an older one reprints as approved.
    ...(i.recordLayout ? { recordLayout: i.recordLayout, classifications: i.classifications ?? [] } : {}),
    // Final usability task 8: only a version approved with the marker gets the concise client PDF; an older one reprints its
    // full section set as approved.
    ...(i.clientSections ? { clientSections: i.clientSections } : {}),
    // UI polish PR 3: only a version approved with the marker gets the client wording; an older one reprints its words as
    // approved.
    ...(i.clientWording ? { clientWording: i.clientWording } : {}),
    // A version approved before investments were kept at zero or more is shown as it was approved.
    ...(approvedBeforeZeroFloor(s) ? { evaluator: { allowBelowZero: true } } : {}),
    variant: opts.variant,
    // Proposal delivery: the advisor record is its own document; every other presentation is the client's.
    document: opts.presentation === "advisor_record" ? "advisor_record" : "client",
    sourceDocuments: i.sourceDocuments,
    now: s.approvedAt,
    timeZone: opts.timeZone,
    snapshot: {
      id: s.id,
      version: s.version,
      approvedAt: s.approvedAt,
      approvedBy: s.approvedBy,
      note: s.note,
      fingerprint: s.fingerprint,
      alternativeName: s.alternative.name,
      scopeAccountIds: s.alternative.scopeAccountIds,
      inputBasis: s.alternative.inputBasis,
      readiness: snapshotReadiness(s, new Date(checkedAt)),
      ...(blockers.length ? { blocked: { checkedAt, reasons: blockers } } : {}),
      presentation: opts.presentation,
      issuedAt: opts.issuedAt,
    },
  };
}

/** The name a document from a version is saved under. */
export function snapshotFileName(s: ApprovedSnapshot, variant: "draft" | "final", issuedAt: Date, document: "client" | "advisor_record" = "client"): string {
  const name = (s.inputs.client.householdName ?? s.inputs.client.fullName).replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (document === "advisor_record") return `SAMPLE_${name}_Advisor_Record_v${s.version}_${issuedAt.toISOString().slice(0, 10)}.pdf`;
  return `SAMPLE_${name}_${variant === "draft" ? "Draft_" : ""}Wealth_Proposal_v${s.version}_${issuedAt.toISOString().slice(0, 10)}.pdf`;
}
