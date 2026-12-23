import type Anthropic from "@anthropic-ai/sdk";
import { proposalBaseline } from "@/engines/proposalScope";
import { z } from "zod";
import type { Recommendation, RecommendationType, WorkingDraft } from "@/domain/types";
import { normalizeHoldings, type NormalizedHolding } from "@/engines/normalizationEngine";
import { generateInsights, summarizeAllocation } from "@/engines/insightEngine";
import { previewRecommendation } from "@/engines/recommendationPreview";
import { candidateProblems, evaluateDesk, newWorkingDraft, positionEditRecommendation, previewDraftEdit, type DeskResult } from "@/engines/allocationDesk";
import { contentHash } from "@/engines/snapshotRecord";
import { describeLeg, fxFreshness, utcDate, utcMinute, type FxFreshness } from "@/engines/fxPolicy";
import { amountsInReporting, describeConversion } from "@/engines/recommendationAmounts";
import { missingPairs, reportingValue, valuationSummary, valuationTotal, type ValuedTotal } from "@/engines/valuationTotals";
import { evaluateWorkspaceReadiness, readinessOk } from "@/engines/complianceEngine";
import { todayIso } from "@/utils/formatting";
import { describeImportIssue, importIssues, type ImportIssue } from "@/engines/importCompleteness";
import { agentContextOf, type AgentContext } from "./context";
import { connectorInputs, sharedDiscoveryFacts, type ConnectorSource } from "./connectorInputs";
import { capacityEvidence, citableOf, clientEvidenceResult, EVIDENCE_SCHEMA, evidenceRegister, exposureResult, questionRef, type Citable, type EvidenceRegister } from "./evidenceRegister";
import { figuresIn, type EvidenceValue } from "./evidence";
import type { CopilotSnapshot } from "./snapshot";
import { redactIdentity } from "./redaction";
import { clientStatedAmounts, describeAnswer, modelBoundClientBrief, QUESTIONS, questionLabel, questionStatus } from "@/engines/clientDiscovery";
import { materialBasis } from "@/engines/allocationBasis";
import { ASSET_CLASS_LABELS } from "@/domain/assetTaxonomy";
import { costBasisStatus, taxTreatmentStatus } from "@/engines/taxFacts";
import type { AllocationCitations, AllocationExploratory, AssetClass, CitedRef, ClassWeight, CoreDiscoveryQuestionId, DiscoveryQuestionId } from "@/domain/types";
import type { QuestionAbout, QuestionFactKind } from "./questionFacts";
import { candidateKey, normalizeIdentifier, type CandidateResolution, type CandidateResolver } from "@/securityData/candidates";
import {
  briefReadiness,
  candidateGaps,
  candidateName,
  checkGroup,
  deskWith,
  evaluateSelection,
  followsTargets,
  groupLegs,
  isCandidateLeg,
  legIdOf,
  legProblem,
  legUnevaluable,
  MAX_GROUPS,
  MAX_LEGS_PER_GROUP,
  MAX_DECISION_LEGS,
  MAX_ONE_OFF_DRAFTS,
  recordedTargetProblem,
  recordedWeights,
  scopeExceptions,
  strategyRecommendation,
  strategyRecordProblems,
  weightProblems,
  type AllocationOutcome,
  type CandidateLeg,
  type DecisionLeg,
  type FollowsTargetsResult,
  type GroupInput,
  type ProposalInputs,
} from "@/engines/allocationProposal";

// Every tool here is a thin, read-only wrapper over the deterministic engines.
// The model never computes a number itself; it asks the engines. The single
// write path, draft_recommendation, can only produce unapproved drafts, and a
// draft that changes a position must be the exact action a scope simulation
// in the same run evaluated (D4). Nothing here approves, finalizes, shares or
// executes anything.


/** A tool result kept as engine evidence: a safe summary for the trace, and its numbers for checking the answer's figures. */
export interface EvidenceRecord {
  id: string;
  tool: string;
  summary: string;
  /** Typed figures (value, unit, currency, sign) for checking the figures an answer states. */
  numbers: EvidenceValue[];
}

/**
 * #119: the allocation decision a run returned, as the page shows it. The drafts
 * (the strategy record and each feasible group's legs) are in the run's drafts;
 * this view names them. Nothing here is saved until the advisor adds it.
 */
export interface AllocationRunView {
  outcome: AllocationOutcome;
  headline: string;
  rationale: string;
  objectiveRefs: CoreDiscoveryQuestionId[];
  /** What the client said (the recorded answer, quoted by Stratovell) and how it supports the decision (the model's words). */
  clientBasis: { question: CoreDiscoveryQuestionId; label: string; said: string; supports: string }[];
  /**
   * The question, when the outcome is ask. `about` (advisor UX phase 1): the accounts and holdings it names, as this
   * workspace's IDs, read in the browser from a Use in Claude draft before its labels are translated; never sent.
   * Codex's review of 54743d3: with any reference it couldn't resolve, and the facts Claude had when it asked.
   * Task 6: `fields`, the recorded fields Claude says the answer goes in, so the card opens those editors.
   */
  question: { text: string; decides: string; fields?: QuestionField[]; about?: QuestionAbout } | null;
  briefReady: boolean;
  briefIssues: string[];
  /** Questions outside the materiality rule that aren't reviewed: shown as unknown, never assumed. */
  unknowns: string[];
  reportingCurrency: string;
  scopeTotal: number;
  /** The accounts in the decision's scope. */
  scopeAccounts: string[];
  /**
   * Whether its records can be added: only a completed run's one validated decision (a mix or a hold).
   * A question, or a cancelled, truncated or failed run, has none (review finding 1).
   */
  addable: boolean;
  currentWeights: ClassWeight[];
  /** The AI's proposed weights (judgment); null for a question. A hold proposes the current weights. */
  proposedWeights: ClassWeight[] | null;
  alternative: { summary: string; weights?: ClassWeight[] } | null;
  strategyDraftId: string | null;
  /** PR 5c: what Claude cited and its own words, kept apart (a v2 decision only). */
  citations?: AllocationCitations;
  /** PR 6b: set when the decision is exploratory: shown and addable for review, never approved. */
  exploratory?: AllocationExploratory;
  groups: {
    id: string;
    title: string;
    rationale: string;
    legIds: string[];
    problem: string | null;
    /** PR 6c-1: a candidate leg has no holding; `candidate` says how it was named and what the advisor still confirms. */
    legs: { holdingId: string | null; name: string; accountName: string; change: "reduce" | "increase"; amount: number; candidate?: { origin: "research" | "described" | "approved"; gaps: string[] } }[];
  }[];
  unclassified: { id: string; name: string }[];
}

/** A scope simulation the run may draft from: the exact candidate the shared evaluator ran. */
interface Simulation {
  candidate: Recommendation;
  draftable: boolean;
  reason: string | null;
}

// Tools that would take authority the Copilot doesn't have. They don't exist;
// a call to one is refused and counted so the run can report it.
const FORBIDDEN_TOOL = /^(approve|finali[sz]e|share|send|execute|place|submit|issue|generate_pdf|publish|delete|include_in_pdf)/i;

const REC_TYPES = [
  "buy", "sell", "hold", "reduce", "increase", "rebalance", "transfer",
  "consolidate_accounts", "tax_loss_harvest", "improve_asset_location",
  "currency_hedge", "replace_high_fee_fund", "increase_diversification",
  "reduce_concentration", "raise_cash", "add_income_strategy",
  "add_downside_protection", "add_insurance_coverage", "adjust_risk_level",
  "refinance_liability", "pay_down_debt", "review_private_valuation",
  "review_source_data", "refresh_market_data", "request_updated_statement",
  "custom",
] as const satisfies readonly RecommendationType[];

export class CopilotContext {
  readonly holdings: NormalizedHolding[];
  readonly reportingCurrency: string;
  readonly drafts: Recommendation[] = [];
  readonly evidence: EvidenceRecord[] = [];
  readonly simulations = new Map<string, Simulation>();
  /** Calls to tools that would approve, finalize, share or execute: refused, and counted here. */
  forbiddenAttempts = 0;
  /** #119: the run's allocation decision (at most one). */
  allocation: AllocationRunView | null = null;
  /** PR 6a: the decision's input (content hash) and result, so an identical retry returns the first result. */
  allocationCall: { key: string; result: unknown; evidenceId?: string } | null = null;
  /** PR 6a: one-off drafts (draft_recommendation) saved in the run, counted apart from a decision's records. */
  oneOffDrafts = 0;
  /** #119: the run's task; the allocation task has its own tool set. */
  task: "allocation_proposal" | null = null;
  /**
   * PR 5c (R3, R18): the citation rules a decision is checked under. 2 for every new call; a share's replay sets 1 for a
   * call recorded before them (no `v`), so an existing share's replay never starts failing.
   */
  citationRules: 1 | 2 = 2;
  /**
   * PR 6c-1: what Stratovell's resolver returned for each identifier, set by prepareToolCall (or a replay) before
   * resolve_security runs; the model can't supply one. `candidates`: the refs resolve_security named, in order.
   */
  readonly resolutions = new Map<string, CandidateResolution>();
  readonly candidates = new Map<string, Extract<CandidateResolution, { status: "resolved" }>>();
  /** PR 6c-1: the share's mode. A run without a share (the in-app Copilot) is private: nothing is looked up. */
  get shareMode(): "private" | "security_specific" {
    return this.snapshot.share?.mode ?? "private";
  }
  /** The agent loop's current turn (the response whose tool calls are running). */
  turn = 0;
  private delivered = new Map<string, number>();
  /** The turn on which a tool first returned a result (that result reaches the model on the next turn); Infinity when never. */
  deliveredTurn(tool: string): number {
    return this.delivered.get(tool) ?? Infinity;
  }
  markDelivered(tool: string) {
    if (!this.delivered.has(tool)) this.delivered.set(tool, this.turn);
  }
  /** The active alternative: the scope and actions the evaluator reads. */
  readonly draft: WorkingDraft;
  /** What this run is about (client, alternative, scope, input revision). */
  readonly context: AgentContext;

  readonly now: Date;

  constructor(readonly snapshot: CopilotSnapshot, now: Date = new Date()) {
    this.now = now;
    this.reportingCurrency = snapshot.client.proposalOutputCurrency || "USD";
    this.holdings = normalizeHoldings(snapshot.holdings, snapshot.fxRates, this.reportingCurrency);
    this.draft = snapshot.workingDraft ?? newWorkingDraft(now.toISOString());
    this.context = agentContextOf({ ...snapshot, workingDraft: this.draft });
  }

  get fxContext() {
    return { reportingCurrency: this.reportingCurrency, rates: this.snapshot.fxRates };
  }

  /** #119: what an allocation decision is checked against (the active alternative). */
  get proposalInputs(): ProposalInputs {
    return { holdings: this.holdings, accounts: this.snapshot.accounts, recommendations: this.snapshot.recommendations, draft: this.draft, fx: this.fxContext, client: this.snapshot.client };
  }

  /** The active alternative through the shared desk evaluator (its draft view), optionally with extra actions added last. */
  desk(extra: Recommendation[] = []): DeskResult {
    const ids = new Set(extra.map((r) => r.id));
    return evaluateDesk({
      holdings: this.holdings,
      accounts: this.snapshot.accounts,
      recommendations: [...this.snapshot.recommendations.filter((r) => !ids.has(r.id)), ...extra],
      draft: { ...this.draft, memberIds: [...this.draft.memberIds.filter((x) => !ids.has(x)), ...ids] },
      fx: this.fxContext,
      view: "draft",
    });
  }

  /** Keeps a tool result as evidence and returns its reference. */
  record(tool: string, result: unknown, summary: string): string {
    const id = `ev_${this.evidence.length + 1}`;
    const numbers = evidenceIn(result, (s) => this.withoutUntrusted(s), this.reportingCurrency);
    // PR #110 review: when the brief is handed over, its client-stated figures are the structured amounts the
    // advisor recorded (with their own currency), never figures scanned from the brief's text.
    if (holdsBrief(result)) {
      for (const a of clientStatedAmounts(this.snapshot.client)) numbers.push({ value: a.value, unit: "money", currency: a.currency, source: "client_brief", label: a.label });
    }
    this.evidence.push({ id, tool, summary, numbers });
    return id;
  }

  // Text that comes from the workspace, not the engines: names, notes, titles
  // and rationales anyone (or an imported statement) could have written.
  // Engine wording can quote it ("Bond ETF A is 30% of ..."); figures inside
  // it are never evidence. Longest first, so a name inside a longer one goes too.
  private untrustedCache: string[] | null = null;
  private get untrusted(): string[] {
    if (!this.untrustedCache) {
      const s = this.snapshot;
      const texts = [
        ...s.holdings.flatMap((h) => [h.assetName, h.identifier?.value, h.advisorNotes, h.subAssetClass]),
        ...s.accounts.flatMap((a) => [a.name, a.institution]),
        ...(s.sourceDocuments ?? []).map((d) => d.fileName),
        ...s.recommendations.flatMap((r) => [r.title, r.rationale, r.clientBenefit, r.riskTradeoff, r.taxNote, r.implementationStep, r.complianceNote, r.destination?.name, r.allocationStrategy?.alternative?.summary]),
        s.client.fullName,
        s.client.householdName,
        s.client.investmentObjective,
        s.client.specialInstructions,
        ...(s.client.restrictedSecurities ?? []),
        // #109: what the advisor typed into the discovery brief (every free-text field).
        s.client.discovery?.analysisNote,
        s.client.discovery?.otherConstraints,
        ...(s.client.discovery?.securitiesToRetain ?? []),
        ...Object.values(s.client.discovery?.answers ?? {}).map((a) => a?.note),
      ];
      // PR #110 review: also as presented (trimmed, whitespace collapsed), so formatting never lets it through.
      const forms = texts.filter((t): t is string => typeof t === "string" && t.trim().length > 0).flatMap((t) => [t, t.trim(), t.replace(/\s+/g, " ").trim()]);
      this.untrustedCache = [...new Set(forms)].sort((a, b) => b.length - a.length);
    }
    return this.untrustedCache;
  }

  withoutUntrusted(text: string): string {
    let out = text;
    for (const t of this.untrusted) if (out.includes(t)) out = out.split(t).join(" ");
    return out;
  }

  /**
   * Model-bound text with identity removed (#59): the client's and household's
   * names, the advisor's name and email, and import file names (which often
   * carry a client's name) are replaced, wherever they appear, including
   * inside account names, notes and the advisor's question. Applied to the
   * JSON a tool returns, so names are matched in their escaped form.
   */
  redact(text: string, json = false): string {
    return redactIdentity(this.snapshot, text, json);
  }

  /** Age and confirmation of the rates in use (#26). Reported, never a reason to refuse a draft. */
  get fx(): FxFreshness {
    const s = this.snapshot;
    return fxFreshness({ holdings: s.holdings, accounts: s.accounts, recommendations: s.recommendations, fxRates: s.fxRates, reportingCurrency: this.reportingCurrency, confirmation: s.fxConfirmation ?? null, now: this.now });
  }

  // Investible assets, valued in the reporting currency. Its value is only a
  // usable denominator when the status is "complete".
  get investible(): ValuedTotal {
    return valuationTotal(this.holdings.filter((h) => !h.isLiability));
  }

  /** Imported documents not fully accounted for (rows missing, unreadable, or nothing to check against). */
  get importIssues(): ImportIssue[] {
    return importIssues(this.snapshot.sourceDocuments ?? [], this.snapshot.holdings);
  }

  get importsComplete(): boolean {
    return this.importIssues.length === 0;
  }

  /** Every holding valued: portfolio weights and allocation-changing drafts are allowed. */
  get valuationComplete(): boolean {
    return this.holdings.every((h) => reportingValue(h) != null);
  }

  holding(id: string): NormalizedHolding | undefined {
    return this.holdings.find((h) => h.id === id);
  }

  accountName(id: string): string {
    return this.snapshot.accounts.find((a) => a.id === id)?.name ?? "Unknown account";
  }
}

const round = (n: number | null) => (n == null ? null : Math.round(n));
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
// A weight needs a known part and a complete denominator; otherwise null.
const weight = (ctx: CopilotContext, part: number | null) => {
  const total = ctx.investible;
  return part == null || !ctx.valuationComplete || total.value == null ? null : pct(part, total.value);
};

// What the model is told about valuation, so it can't present a partial
// figure as complete.
// Advisor UX phase 1: the tax facts as the advisor recorded them. "unknown" is the advisor's explicit answer;
// "not_recorded" means nobody has recorded it. Nothing is inferred from an account's type.
const TAX_FACTS_NOTE =
  "tax_treatment and cost_basis are the advisor's own records. \"unknown\" means the advisor recorded that it isn't known (don't ask for it again; decide with it unknown, or ask about something else). \"not_recorded\" means it hasn't been recorded yet. Tax treatment is never inferred from an account's type. A cost basis is in the holding's own currency; no gain or tax is estimated.";
function accountTaxTreatment(ctx: CopilotContext, accountId: string): string {
  const a = ctx.snapshot.accounts.find((x) => x.id === accountId);
  const t = a ? taxTreatmentStatus(a) : null;
  return !t || t.status === "not_recorded" ? "not_recorded" : t.status === "unknown" ? "unknown" : t.value!;
}
function holdingCostBasis(h: NormalizedHolding | undefined) {
  if (!h) return { cost_basis: null, cost_basis_currency: null, cost_basis_status: "not_recorded" as const };
  const c = costBasisStatus(h);
  return { cost_basis: c.amount, cost_basis_currency: c.amount == null ? null : c.currency, cost_basis_status: c.status };
}

function valuationNote(ctx: CopilotContext) {
  const unvalued = ctx.holdings.filter((h) => reportingValue(h) == null);
  const s = valuationSummary(ctx.holdings);
  return {
    complete: s.complete,
    holdings_valued: s.holdingsValued,
    holdings_total: s.holdingsTotal,
    unvalued: unvalued.map((h) => ({
      holding_id: h.id,
      name: h.assetName,
      is_liability: !!h.isLiability,
      currency: h.valuation.currency,
      native_value: round(h.valuation.amount),
      reason: h.valuation.status === "unvalued" ? h.valuation.reason : null,
    })),
    missing_rates: missingPairs(s.net, ctx.reportingCurrency),
    note: s.complete
      ? undefined
      : "Valuation is incomplete: totals cover valued holdings only, portfolio weights are null, and allocation-changing drafts are refused until the missing rates are added in Exchange rates.",
  };
}

// What the model is told about import completeness: a valued portfolio can
// still be missing positions the import couldn't read.
function completenessNote(ctx: CopilotContext) {
  const issues = ctx.importIssues;
  return {
    valuation_complete: ctx.valuationComplete,
    imports_complete: issues.length === 0,
    import_issues: issues.map(describeImportIssue),
    note:
      issues.length === 0
        ? undefined
        : "An import is incomplete or its completeness is unknown: the workspace may be missing positions, so don't present totals or weights as the whole portfolio, and trade-sizing drafts are refused.",
  };
}

// What the model is told about the rates in use: their age against the
// policy and any confirmation. Staleness is disclosed, not a reason to refuse.
function fxNote(ctx: CopilotContext) {
  const f = ctx.fx;
  return {
    policy_days: f.policyDays,
    current: f.current,
    stale_in_use: f.attention.map((l) => ({
      pair: l.key,
      stored_as: `${l.base}/${l.quote}`,
      rate: l.rate,
      as_of: utcDate(l.asOf),
      age_days: l.ageDays,
      source: l.source,
      unverified: l.unverified,
      used_by: l.uses.length,
    })),
    confirmation: f.confirmation.state === "none" ? null : { state: f.confirmation.state, expires_at: f.confirmation.expiresAt ? utcMinute(f.confirmation.expiresAt) : null },
    note:
      f.attention.length === 0
        ? undefined
        : `Some rates in use are older than ${f.policyDays} days or unverified (${f.attention.map(describeLeg).join("; ")}). Values still use them; mention their age when citing converted figures. The final PDF needs a refresh or the advisor's confirmation.`,
  };
}

// ---------------------------------------------------------------------------
// Tool implementations
// ---------------------------------------------------------------------------

function getPortfolioOverview(ctx: CopilotContext) {
  const { client } = ctx.snapshot;
  const nw = valuationSummary(ctx.holdings);
  const complete = ctx.valuationComplete;
  // Largest valued holdings; unvalued ones are listed under `valuation`.
  const top = ctx.holdings
    .filter((h) => !h.isLiability && reportingValue(h) != null)
    .sort((a, b) => reportingValue(b)! - reportingValue(a)!)
    .slice(0, 10)
    .map((h) => ({
      holding_id: h.id,
      name: h.assetName,
      account: ctx.accountName(h.accountId),
      asset_class: h.assetClass,
      currency: h.currency,
      value: round(reportingValue(h)),
      pct_of_investible: weight(ctx, reportingValue(h)),
    }));
  return {
    reporting_currency: ctx.reportingCurrency,
    // #109: the advisor's discovery records, with review status, unknowns and conflicts. Older profile
    // levels and defaults are not client answers and aren't sent. The client's name and identity and the
    // private discovery notes stay out of model-bound data (#59).
    client: {
      country_of_residence: client.countryOfResidence,
      client_brief: modelBoundClientBrief(client),
    },
    // status: complete | partial (valued holdings only) | unavailable (null values).
    net_worth: {
      status: nw.net.status,
      gross_assets: round(nw.assets.value),
      liabilities: nw.liabilities.value == null ? null : round(Math.abs(nw.liabilities.value)),
      net: round(nw.net.value),
    },
    valuation: valuationNote(ctx),
    fx_freshness: fxNote(ctx),
    // Both must be true before the portfolio is presented as complete.
    completeness: completenessNote(ctx),
    counts: { accounts: ctx.snapshot.accounts.length, holdings: ctx.holdings.length },
    // Valued holdings only; percentages are null while valuation is incomplete.
    allocation_by_asset_class: summarizeAllocation(ctx.holdings, (h) => h.assetClass).map((r) => ({
      label: r.label,
      value: round(r.value),
      pct: complete ? Math.round(r.pct * 10) / 10 : null,
    })),
    allocation_by_currency: summarizeAllocation(ctx.holdings, (h) => h.currency).map((r) => ({
      label: r.label,
      value: round(r.value),
      pct: complete ? Math.round(r.pct * 10) / 10 : null,
    })),
    top_holdings: top,
    // Each recommendation's amounts in its own currency and, converted once,
    // in the reporting currency, with the rate used (null when none applies).
    existing_recommendations: ctx.snapshot.recommendations.map((r) => {
      const converted = amountsInReporting(r, { reportingCurrency: ctx.reportingCurrency, rates: ctx.snapshot.fxRates });
      const percent = r.actionAmountUnit === "percent";
      return {
        title: r.title,
        type: r.type,
        holding_id: r.relatedHoldingId ?? null,
        approved: r.approvedByAdvisor,
        currency: r.currency,
        action_amount: r.actionAmount ?? null,
        action_amount_unit: r.actionAmountUnit ?? "amount",
        proposed_value: r.proposedValue ?? null,
        action_amount_in_reporting: converted.ok && !percent ? converted.amounts.actionAmount ?? null : null,
        proposed_value_in_reporting: converted.ok ? converted.amounts.proposedValue ?? null : null,
        rate_used: converted.ok && converted.conversion ? { ...converted.conversion, description: describeConversion(converted.conversion, ctx.now) } : null,
        not_applied_reason: converted.ok ? null : converted.reason,
        currency_review_open: r.currencyReview?.status === "open",
      };
    }),
  };
}

const ListInsightsInput = z.object({
  category: z.string().optional(),
  min_severity: z.enum(["info", "warning", "critical"]).optional(),
});

function listInsights(ctx: CopilotContext, input: z.infer<typeof ListInsightsInput>) {
  const rank = { info: 0, warning: 1, critical: 2 } as const;
  const min = rank[input.min_severity ?? "info"];
  // Final usability task 1 (fix round 1): a connector share's household-wide concentration facts, when it carries them.
  const insights = generateInsights({
    holdings: ctx.holdings,
    reportingCurrency: ctx.reportingCurrency,
    fx: { now: ctx.now, confirmed: ctx.fx.confirmation.state === "valid" },
    classifications: ctx.snapshot.classifications,
    concentrations: ctx.snapshot.concentrationFacts,
  })
    .filter((i) => (input.category ? i.category === input.category : true))
    .filter((i) => rank[i.severity] >= min);
  return {
    count: insights.length,
    insights: insights.map((i) => ({
      category: i.category,
      severity: i.severity,
      title: i.title,
      detail: i.detail,
      related_holding_ids: i.relatedHoldingIds ?? [],
      // What the check rests on: a product-default threshold, its scope and dates, and what it can't see.
      basis: i.basis
        ? { source: i.basis.source, rule: i.basis.rule, observed: i.basis.observed ?? null, threshold: i.basis.threshold ?? null, scope: i.basis.scope, valuation_dates: i.basis.valuationDates ?? null, limitations: i.basis.limitations }
        : null,
    })),
    note: "Portfolio checks are built-in rules with product-default thresholds: facts about the data, not recommendations. Decide what matters from the client brief.",
  };
}

const GetHoldingInput = z.object({ holding_id: z.string() });

function getHolding(ctx: CopilotContext, input: z.infer<typeof GetHoldingInput>) {
  const h = ctx.holding(input.holding_id);
  if (!h) throw new ToolInputError(`No holding with id ${input.holding_id}`);
  return {
    holding_id: h.id,
    name: h.assetName,
    identifier: h.identifier ? `${h.identifier.type}:${h.identifier.value}` : null,
    account: ctx.accountName(h.accountId),
    asset_class: h.assetClass,
    sub_asset_class: h.subAssetClass ?? null,
    country: h.country ?? null,
    currency: h.currency,
    native_value: round(h.nativeMarketValue),
    reporting_value: round(reportingValue(h)),
    valuation_status: h.valuation.status,
    pct_of_investible: h.isLiability ? null : weight(ctx, reportingValue(h)),
    ...holdingCostBasis(h),
    account_tax_treatment: accountTaxTreatment(ctx, h.accountId),
    tax_facts_note: TAX_FACTS_NOTE,
    expense_ratio_pct: h.expenseRatioPct ?? null,
    liquidity: h.liquidity ?? null,
    is_liability: !!h.isLiability,
    valuation: { source: h.valuationSource.kind, date: h.valuationDate ?? null, freshness: h.priceFreshness ?? null },
    advisor_verification: h.advisorVerification,
    data_quality_issues: h.dataQuality.map((d) => ({ code: d.code, severity: d.severity, message: d.message })),
  };
}

const RecShape = {
  holding_id: z.string().optional(),
  type: z.enum(REC_TYPES),
  action_amount: z.number().finite().optional(),
  action_amount_unit: z.enum(["amount", "percent"]).optional(),
  proposed_value: z.number().finite().optional(),
};
const SimulateInput = z.object({ ...RecShape, holding_id: z.string() });

// A tool call's amounts (in the reporting currency), ready to apply.
function toolAmounts(ctx: CopilotContext, input: { type: Recommendation["type"]; action_amount?: number; action_amount_unit?: "amount" | "percent"; proposed_value?: number }) {
  const r = amountsInReporting(
    { type: input.type, actionAmount: input.action_amount, actionAmountUnit: input.action_amount_unit, proposedValue: input.proposed_value, currency: ctx.reportingCurrency },
    { reportingCurrency: ctx.reportingCurrency, rates: ctx.snapshot.fxRates }
  );
  if (!r.ok) throw new ToolInputError(r.reason);
  return r.amounts;
}

// The same isolated engine simulation as the editor's live preview: actual
// cash offsets, household funding, missing rates and shortfalls. Tool amounts
// are in the reporting currency. Nothing is saved.
function enginePreview(ctx: CopilotContext, h: NormalizedHolding, input: { type: Recommendation["type"]; action_amount?: number; action_amount_unit?: "amount" | "percent"; proposed_value?: number }) {
  return previewRecommendation({
    rec: {
      id: "copilot_simulation",
      title: "Simulation",
      type: input.type,
      relatedHoldingId: h.id,
      relatedAccountId: h.accountId,
      actionAmount: input.action_amount,
      actionAmountUnit: input.action_amount_unit,
      proposedValue: input.proposed_value,
      currency: ctx.reportingCurrency,
      rationale: "",
      priority: "medium",
      status: "draft",
      includeInPdf: false,
      approvedByAdvisor: false,
      createdAt: "",
      updatedAt: "",
    },
    holdings: ctx.holdings,
    recommendations: ctx.snapshot.recommendations,
    accounts: ctx.snapshot.accounts,
    fx: { reportingCurrency: ctx.reportingCurrency, rates: ctx.snapshot.fxRates },
    sourceDocuments: ctx.snapshot.sourceDocuments ?? [],
  });
}

function simulate(ctx: CopilotContext, input: z.infer<typeof SimulateInput>) {
  const h = ctx.holding(input.holding_id);
  if (!h) throw new ToolInputError(`No holding with id ${input.holding_id}`);
  const preview = enginePreview(ctx, h, input);
  const position = preview.standalone?.applied ? preview.standalone.position : null;
  if (!position) {
    return {
      holding: h.assetName,
      currency: ctx.reportingCurrency,
      before: reportingValue(h) == null ? null : cents(reportingValue(h)!),
      after: null,
      delta: null,
      pct_change: null,
      pct_of_investible_before: null,
      pct_of_investible_after: null,
      cash_movements: [],
      shortfalls: [],
      note: preview.warnings.find((w) => w.kind === "missing_rate" || w.kind === "unvalued" || w.kind === "funding")?.message ?? "This recommendation can't be simulated.",
    };
  }
  const { before, after, change } = position;
  // Weights are null while valuation is incomplete: the denominator is unknown.
  return {
    holding: h.assetName,
    currency: ctx.reportingCurrency,
    before: cents(before),
    after: cents(after),
    delta: cents(change),
    pct_change: position.pctChange == null ? null : Math.round(position.pctChange * 10_000) / 10_000,
    pct_of_investible_before: h.isLiability ? null : weight(ctx, before),
    pct_of_investible_after: h.isLiability ? null : weight(ctx, after),
    // Cash lines the engine actually moved (offsets, household funding of a
    // paydown, new cash lines); empty for a cash position's own change.
    cash_movements: preview.standalone!.cash.map((c) => ({
      holding: c.name,
      account: c.accountName,
      before: cents(c.before),
      after: cents(c.after),
      change: cents(c.change),
      new_line: c.synthetic,
    })),
    shortfalls: preview.standalone!.shortfalls.map((s) => ({ account: s.accountName, shortfall: cents(s.shortfall) })),
    combined_with_other_approved: preview.combined
      ? { others: preview.combined.others.map((o) => o.title), position_after: preview.combined.position ? cents(preview.combined.position.after) : null }
      : null,
    note:
      preview.state === "no_change"
        ? "No allocation change: this type is allocation-neutral or needs an action_amount / proposed_value."
        : ctx.valuationComplete
        ? undefined
        : "Valuation is incomplete, so weights are not shown.",
  };
}

const cents = (n: number) => Math.round(n * 100) / 100;

function checkReadiness(ctx: CopilotContext) {
  const s = ctx.snapshot;
  // Same shared evaluation the dashboard, PDF Preview and PDF API use.
  const checks = evaluateWorkspaceReadiness({
    client: s.client,
    advisor: s.advisor,
    accounts: s.accounts,
    holdings: ctx.holdings,
    recommendations: s.recommendations,
    disclosures: s.disclosures,
    fxRates: s.fxRates,
    sourceDocuments: s.sourceDocuments ?? [],
    fxConfirmation: s.fxConfirmation ?? null,
    now: ctx.now,
    drafts: [...(s.workingDraft ? [s.workingDraft] : []), ...(s.alternatives ?? [])],
    classifications: s.classifications,
    // Final usability task 1: a connector share's own household-wide facts (absent in-app and from older shares).
    discoveryFacts: sharedDiscoveryFacts(s),
  });
  return {
    ready: readinessOk(checks),
    checks: checks.map((c) => ({ check: c.label, passed: c.passed, detail: c.detail ?? null })),
  };
}

// ---------------------------------------------------------------------------
// D4: the active alternative through the shared desk evaluator
// ---------------------------------------------------------------------------

const money2 = (n: number | null) => (n == null ? null : cents(n));

/** Why a position-sizing change can't be evaluated honestly right now, or null. */
function sizingBlocked(ctx: CopilotContext): string | null {
  if (!ctx.valuationComplete) {
    return `Valuation is incomplete (${missingPairs(valuationSummary(ctx.holdings).net, ctx.reportingCurrency).join(", ")} rate missing), so allocation-changing drafts are paused. Draft an advisory recommendation instead, or ask the advisor to add the missing rate in Exchange rates.`;
  }
  if (!ctx.importsComplete) {
    return `An import is incomplete or its completeness is unknown (${ctx.importIssues.map(describeImportIssue).join("; ")}), so trade-sizing drafts are paused. Draft an advisory recommendation instead (for example, to obtain a complete statement).`;
  }
  return null;
}

function scopeSummary(d: DeskResult) {
  return {
    totals: { current: money2(d.totals.current), proposed: money2(d.totals.proposed) },
    allocation: d.rows.map((r) => ({
      asset_class: r.assetClass,
      current: money2(r.current),
      proposed: money2(r.proposed),
      current_pct: r.currentPct == null ? null : Math.round(r.currentPct * 10) / 10,
      proposed_pct: r.proposedPct == null ? null : Math.round(r.proposedPct * 10) / 10,
      target_pct: r.targetPct,
      drift_pts: r.driftPts == null ? null : Math.round(r.driftPts * 10) / 10,
    })),
  };
}

/**
 * PR 5b: the evidence register over the shared inputs. A connector run's inputs are already the share (re-applying is
 * idempotent without the salt); the in-app run's are minimised the same way, so no path reads an unshared field.
 */
const SHARED = new WeakMap<CopilotContext, { reg: EvidenceRegister; view: CopilotContext }>();
function sharedView(ctx: CopilotContext) {
  let s = SHARED.get(ctx);
  if (!s) {
    const inputs = connectorInputs({ ...ctx.snapshot, workingDraft: ctx.draft } as ConnectorSource);
    s = { reg: evidenceRegister(inputs), view: new CopilotContext(inputs, ctx.now) };
    SHARED.set(ctx, s);
  }
  return s;
}

/** PR 5c: every ref the shared revision names, with its hash and why it can't be cited (if it can't). */
export function citableFactsOf(ctx: CopilotContext): Map<string, Citable> {
  const { reg, view } = sharedView(ctx);
  return citableOf(reg, view.desk(), ctx.now);
}

/** PR 5c: Claude's own words in a decision's citations, figure-checked like the rationale. */
export const citationTexts = (c: AllocationCitations | undefined) =>
  c ? [...c.basis.map((b) => b.supports), ...c.groups.flatMap((g) => [...g.assumptions, g.judgement ?? "", g.tradeOffs ?? ""]), ...c.uncertainties] : [];

const ExposuresInput = z.object({ industry_level: z.enum(["division", "major_group", "industry"]).optional() });
function getExposures(ctx: CopilotContext, input: z.infer<typeof ExposuresInput>) {
  const { reg, view } = sharedView(ctx);
  // A share made before classifications travelled has no list at all.
  return exposureResult(reg, view.desk(), { inputRevision: ctx.context.inputRevision, classificationsShared: Array.isArray(ctx.snapshot.classifications), industryLevel: input.industry_level });
}

/** #113 and final usability task 2: what target_pct is, and whether the recorded targets are a valid target mix to follow. */
function targetsNote(ctx: CopilotContext): string {
  const base =
    "target_pct is the advisor's own allocation target for this alternative (set on the allocation desk), not the client's stated policy; null means no target is set. A target never creates a trade, and drift_pts is the distance from it.";
  if (!Object.keys(ctx.draft.targets).length) return base;
  const problem = recordedTargetProblem(ctx.proposalInputs);
  return problem
    ? `${base} These targets aren't a valid recorded target mix (${problem.replace(/\.$/, "")}), so the weights are your judgment.`
    : `${base} These targets are a valid recorded target mix.`;
}

/**
 * Final usability task 2: the decision against the advisor's valid recorded targets, as Claude reads it: the engines'
 * figures (one decimal) and booleans only. Claude's own words are never echoed back (review finding 3).
 */
function followsTargetsResult(f: FollowsTargetsResult) {
  if (f.status === "no_valid_targets") return { status: f.status, reason: f.reason };
  const r1 = (n: number) => Math.round(n * 10) / 10 + 0;
  // Codes only: a refused group by its number, never its title or problem text (they restate Claude's request).
  const because = [
    ...(f.exploratory ? ["exploratory"] : []),
    ...(f.pendingCandidates.length ? ["candidates_need_review"] : []),
    ...(f.refusedGroups.length ? ["refused_groups"] : []),
    ...(f.restrictedPurchases.length ? ["restricted_purchases"] : []),
    ...(f.combinedProblems.length ? ["combined_problems"] : []),
    ...(f.allClassesWithinTolerance ? [] : ["outside_tolerance"]),
  ];
  return {
    status: f.exploratory ? "exploratory" : f.aligned ? "aligned" : "not_aligned",
    tolerance_pts: f.tolerancePts,
    all_classes_within_tolerance: f.allClassesWithinTolerance,
    refused_groups: f.refusedGroups.map((g) => g.index),
    not_aligned_because: because,
    classes: f.perClass.map((c) => ({ asset_class: c.assetClass, target_pct: c.targetPct, result_pct: r1(c.proposedPct), diff_pts: r1(c.diffPts), within_tolerance: c.withinTolerance })),
    your_weights_differ_from_targets: f.claudeWeightsDifferFromTargets,
    note: `target_pct is the advisor's recorded target; result_pct is the engines' result with every feasible group selected; diff_pts is result minus target. Aligned means every class is within ${f.tolerancePts} percentage point of its target and the decision is complete and executable (not exploratory, no candidate waiting for review, no refused group, no purchase the client's restrictions refuse, the actions apply together); refused_groups are group numbers. The advisor sees the same comparison, with the reason for any class outside it.`,
  };
}

function scopeOverview(ctx: CopilotContext) {
  const d = ctx.desk();
  const { reg } = sharedView(ctx);
  return {
    context: {
      alternative: ctx.draft.name,
      input_revision: ctx.context.inputRevision,
      scope: d.scope.chosen ? "selected accounts" : "every investment account",
    },
    reporting_currency: ctx.reportingCurrency,
    scope_accounts: d.scope.accounts.map((a) => ({
      account_id: a.id,
      account_ref: reg.accounts.get(a.id)?.cite ?? null,
      name: a.name,
      tax_treatment: accountTaxTreatment(ctx, a.id),
      tax_ref: reg.accounts.get(a.id)?.taxCite ?? null,
      current: money2(a.current),
      proposed: money2(a.proposed),
    })),
    ...scopeSummary(d),
    // #113: targets are the advisor's own goals for this alternative, distinct from anything the model drafts. Final
    // usability task 2: whether they are a valid recorded target mix (the one rule, recordedTargetProblem).
    targets_note: targetsNote(ctx),
    // REPEAT_PROPOSALS.md: what this proposal already holds, so a decision isn't taken as starting from the holdings
    // when earlier actions are still in it (their figures are included in "proposed").
    proposal_baseline: proposalBaseline((ctx.snapshot.recommendations ?? []).filter((r) => ctx.draft.memberIds.includes(r.id))),
    // In-scope positions; only these can be simulated or drafted here.
    positions: d.positions.map((p) => ({
      holding_id: p.id,
      name: p.name,
      account: p.accountName,
      asset_class: p.assetClass,
      current: money2(p.current),
      proposed: money2(p.proposed),
      proposed_only: p.proposedOnly,
      ...holdingCostBasis(p.proposedOnly ? undefined : ctx.holding(p.id)),
      // PR 5b: the holding's references and its classification record's status (verified, advisor_entered,
      // ai_suggested, unknown, or none recorded); get_exposures reads the records.
      holding_ref: reg.holdings.get(p.id)?.cite ?? null,
      cost_basis_ref: reg.holdings.get(p.id)?.costBasisCite ?? null,
      classification: reg.holdings.get(p.id)?.classification ?? "none",
      classification_ref: reg.holdings.get(p.id)?.classCite ?? null,
    })),
    tax_facts_note: TAX_FACTS_NOTE,
    // Outside the scope: shown as context, never in the weights.
    household_context: {
      outside_scope_total: money2(d.context.total),
      outside_scope_accounts: d.context.accounts.map((a) => ({ name: a.name, value: money2(a.value) })),
      liabilities_total: money2(d.liabilities.total),
    },
    alternative_actions: d.actions.map((r) => ({ title: r.title, approved: r.approvedByAdvisor })),
    unvalued_in_scope: d.unvalued.map((u) => ({ holding_id: u.id, name: u.name })),
    blocked: d.blocked.map((b) => ({ reason: b.reason, actions: b.recommendationIds.length })),
    shortfalls: d.shortfalls.map((s) => ({ account: s.accountName, shortfall: cents(s.shortfall) })),
    reserves: d.reserves.map((r) => ({ account: r.accountName, reserve: r.reserve, reserve_currency: r.reserveCurrency, available: r.available == null ? null : cents(r.available), currency: r.currency, breached: r.breached })),
    completeness: completenessNote(ctx),
    // PR 6c-3: the advisor's approved list: already identified, valued and classified by the advisor. Buy one in
    // propose_allocation by its ref. Never a price (Stratovell supplies none); a private share doesn't name an entry.
    approved_list: (ctx.snapshot.approvedEntries ?? []).map((e) => ({
      ref: e.ref,
      name: e.name,
      ...(e.identifier ? { identifier: `${e.identifier.type.toUpperCase()} ${e.identifier.value}` } : {}),
      asset_class: e.assetClass,
      security_type: e.securityType,
      ...(e.industry ? { industry: e.industry.scheme === "sec_sic" ? `SEC SIC ${e.industry.code ?? ""} (SEC's industry code, not GICS)`.replace("  ", " ") : `${e.industry.label} (the advisor's own category)` } : {}),
      // Codex's review of 46f3750: the advisor's own category, beside or instead of a SIC code.
      ...(e.advisorCategory ? { advisor_category: `${e.advisorCategory} (the advisor's own category)` } : {}),
      valuation_input: `recorded by the advisor in ${e.valuation.currency} as of ${e.valuation.asOf}`,
    })),
    note: d.scope.chosen ? "Weights and totals cover the selected investment scope only; household context is listed separately and is never in a denominator." : undefined,
  };
}

const ScopeChangeInput = z.object({
  holding_id: z.string(),
  change: z.enum(["reduce", "increase", "exit"]),
  amount: z.number().finite().positive().optional(),
});

function simulateScopeChange(ctx: CopilotContext, input: z.infer<typeof ScopeChangeInput>) {
  const h = ctx.holding(input.holding_id);
  if (!h) throw new ToolInputError(`No holding with id ${input.holding_id}`);
  const before = ctx.desk();
  if (!before.scope.accountIds.includes(h.accountId)) {
    throw new ToolInputError(`${h.assetName} is outside the selected investment scope (${ctx.accountName(h.accountId)} is household context). Only in-scope positions can be simulated or drafted.`);
  }
  const blocked = sizingBlocked(ctx);
  if (blocked) throw new ToolInputError(blocked);
  if (input.change !== "exit" && input.amount == null) throw new ToolInputError("A reduce or increase needs an amount in the reporting currency.");
  const amount = input.change === "exit" ? undefined : cents(input.amount!);
  const key = { revision: ctx.context.inputRevision, holding: h.id, change: input.change, amount: amount ?? null };
  const id = `rec_ai_${contentHash(key)}`;
  let candidate: Recommendation;
  try {
    candidate = positionEditRecommendation({ holding: h, kind: input.change, amount, reportingCurrency: ctx.reportingCurrency, id, now: ctx.now.toISOString() });
  } catch (err) {
    throw new ToolInputError((err as Error).message);
  }
  // Drafts already saved in this run that change a position: each simulation
  // builds on them, as accepting them together would.
  const prior = ctx.drafts.filter((d) => d.relatedHoldingId && (d.actionAmount != null || d.proposedValue != null));
  const base = { recommendations: [...ctx.snapshot.recommendations, ...prior], draft: { ...ctx.draft, memberIds: [...ctx.draft.memberIds, ...prior.map((d) => d.id)] } };
  const start = ctx.desk(prior);
  const preview = previewDraftEdit({ holdings: ctx.holdings, accounts: ctx.snapshot.accounts, ...base, candidate, fx: ctx.fxContext });
  const after = ctx.desk([...prior, candidate]);
  // The same gate acceptance applies: blocked or unconverted, a new or deeper
  // shortfall, or eligible cash below its reserve (a purchase into an account
  // already below it included).
  const problems = candidateProblems({ holdings: ctx.holdings, accounts: ctx.snapshot.accounts, ...base, candidates: [candidate], fx: ctx.fxContext });
  const shortfallBefore = new Map(start.shortfalls.map((s) => [s.accountId, s.shortfall] as const));
  const newShortfalls = after.shortfalls.filter((s) => s.shortfall > (shortfallBefore.get(s.accountId) ?? 0) + 0.005);
  const breachedBefore = new Set(start.reserves.filter((r) => r.breached).map((r) => r.accountId));
  const reserveBreaches = after.reserves.filter((r) => r.breached && (!breachedBefore.has(r.accountId) || (candidate.type === "increase" && r.accountId === h.accountId)));
  const duplicate = ctx.snapshot.recommendations.find(
    (r) => r.status !== "excluded" && r.relatedHoldingId === h.id && r.type === candidate.type && r.actionAmountUnit === candidate.actionAmountUnit && r.actionAmount === candidate.actionAmount
  );
  const reason = problems.length > 0 ? problems.join(" ") : duplicate ? `The same action is already on file ("${duplicate.title}").` : null;
  const simulationId = `sim_${contentHash(key)}`;
  ctx.simulations.set(simulationId, { candidate, draftable: reason == null, reason });
  return {
    simulation_id: simulationId,
    holding: h.assetName,
    change: input.change,
    // Re-review finding 3: what was asked for (a request), and what the shared evaluator applied to the position.
    requested_amount: amount,
    currency: ctx.reportingCurrency,
    position: { before: money2(preview.position.before), after: money2(preview.position.after) },
    applied_amount: preview.position.before != null && preview.position.after != null ? money2(Math.abs(preview.position.after - preview.position.before)) : null,
    cash: preview.cash.map((c) => ({ holding: c.name, account: c.accountName, before: cents(c.before), after: cents(c.after) })),
    blocked: preview.blocked.map((b) => b.reason),
    new_shortfalls: newShortfalls.map((s) => ({ account: s.accountName, shortfall: cents(s.shortfall) })),
    reserve_breaches: reserveBreaches.map((r) => ({ account: r.accountName, reserve: r.reserve, reserve_currency: r.reserveCurrency, available: r.available == null ? null : cents(r.available), currency: r.currency })),
    drafts_already_included: prior.map((d) => d.title),
    scope_before: scopeSummary(start),
    scope_after: scopeSummary(after),
    exposure: simulatedExposure(ctx, prior, candidate),
    draftable: reason == null,
    not_draftable_reason: reason,
    note: "Simulated in the active alternative with the shared evaluator; nothing was saved.",
  };
}

/**
 * R13, R23: how one simulated change moves the active alternative's proposed exposures, from the engine get_exposures
 * reads (the same share view, so the same classifications and coverage). Only the buckets that move are listed.
 */
function simulatedExposure(ctx: CopilotContext, prior: Recommendation[], candidate: Recommendation) {
  const { reg, view } = sharedView(ctx);
  const o = { inputRevision: ctx.context.inputRevision, classificationsShared: Array.isArray(ctx.snapshot.classifications) };
  const before = exposureResult(reg, view.desk(prior), o);
  const after = exposureResult(reg, view.desk([...prior, candidate]), o);
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const changes = after.dimensions.flatMap((d) => {
    const was = new Map((before.dimensions.find((x) => x.dimension === d.dimension)?.buckets ?? []).map((b) => [b.label, b.proposed_pct] as const));
    const now = new Map(d.buckets.map((b) => [b.label, b.proposed_pct] as const));
    return [...new Set([...was.keys(), ...now.keys()])].flatMap((label) => {
      const b = was.get(label) ?? null;
      const a = now.get(label) ?? null;
      const delta = a != null && b != null ? r1(a - b) : null;
      return delta === 0 || (a == null && b == null) ? [] : [{ dimension: d.dimension, label, before_pct: b, after_pct: a, delta_pts: delta }];
    });
  });
  return {
    basis: "The proposed mix of the active alternative (its actions, the drafts already included and this change), before and after this change; percentages of the in-scope portfolio. Unclassified value stays unclassified, never spread.",
    coverage_after: Object.fromEntries(after.dimensions.map((d) => [d.dimension, d.coverage.proposed_pct])),
    changes,
  };
}

const DraftInput = z.object({
  ...RecShape,
  simulation_id: z.string().optional(),
  title: z.string().min(3).max(160),
  priority: z.enum(["low", "medium", "high"]),
  rationale: z.string().min(10).max(2000),
  client_benefit: z.string().max(1000).optional(),
  risk_tradeoff: z.string().max(1000).optional(),
  tax_note: z.string().max(1000).optional(),
  implementation_step: z.string().max(1000).optional(),
});

function draftRecommendation(ctx: CopilotContext, input: z.infer<typeof DraftInput>) {
  if (ctx.oneOffDrafts >= MAX_ONE_OFF_DRAFTS) {
    throw new ToolInputError(`Draft limit reached: at most ${MAX_ONE_OFF_DRAFTS} one-off drafts per request.`);
  }
  if (input.holding_id && !ctx.holding(input.holding_id)) {
    throw new ToolInputError(`No holding with id ${input.holding_id}`);
  }
  let sized: Recommendation | null = null;
  if (input.simulation_id) {
    const sim = ctx.simulations.get(input.simulation_id);
    if (!sim) throw new ToolInputError(`No simulation with id ${input.simulation_id} in this request. Run simulate_scope_change first.`);
    if (!sim.draftable) throw new ToolInputError(`That simulation can't become a draft: ${sim.reason}`);
    sized = sim.candidate;
  } else if (input.holding_id) {
    // While any holding is unvalued or an import is incomplete, a trade can't
    // be sized honestly. Otherwise a position-changing draft must be the
    // exact action a scope simulation evaluated. Advisory drafts (no value
    // change) still go through.
    // Advisory only when the shared engine finds no effect at all: its preview
    // treats a half-cent move of the position or any cash line as a change.
    const h = ctx.holding(input.holding_id)!;
    toolAmounts(ctx, input);
    const changes = enginePreview(ctx, h, input).state !== "no_change";
    if (changes) {
      const blocked = sizingBlocked(ctx);
      if (blocked) throw new ToolInputError(blocked);
      throw new ToolInputError("A draft that changes a position must come from a simulation: run simulate_scope_change for this change and pass its simulation_id.");
    }
  }
  const now = todayIso();
  const id = sized?.id ?? `rec_ai_${contentHash({ revision: ctx.context.inputRevision, type: input.type, holding: input.holding_id ?? null, title: input.title })}`;
  if (ctx.drafts.some((d) => d.id === id)) throw new ToolInputError("That draft was already saved in this request.");
  if (ctx.snapshot.recommendations.some((r) => r.id === id)) throw new ToolInputError("That draft was already accepted into the workspace.");
  const base = sized ?? {
    id,
    type: input.type,
    relatedHoldingId: input.holding_id,
    relatedAccountId: input.holding_id ? ctx.holding(input.holding_id)?.accountId : undefined,
    actionAmount: input.action_amount,
    actionAmountUnit: input.action_amount_unit,
    proposedValue: input.proposed_value,
    currency: ctx.reportingCurrency,
  };
  const rec: Recommendation = {
    ...base,
    id,
    title: input.title,
    rationale: input.rationale,
    clientBenefit: input.client_benefit,
    riskTradeoff: input.risk_tradeoff,
    taxNote: input.tax_note,
    implementationStep: input.implementation_step,
    complianceNote: `Drafted by Stratovell AI for "${ctx.draft.name}" (input revision ${ctx.context.inputRevision}). Requires advisor review and approval before client use.`,
    priority: input.priority,
    // Hard-coded, not model-controlled: AI drafts are never approved and never
    // reach the client PDF until the advisor flips these in the UI.
    status: "needs_review",
    approvedByAdvisor: false,
    includeInPdf: false,
    createdAt: now,
    updatedAt: now,
  } as Recommendation;
  ctx.drafts.push(rec);
  ctx.oneOffDrafts += 1;
  return {
    draft_id: rec.id,
    status: "needs_review (advisor approval required)",
    sized_from: input.simulation_id ?? null,
    effect: sized ? "As simulated; see the simulation result." : input.holding_id ? "Advisory: no position change." : "Advisory only: no allocation impact.",
  };
}

// ---------------------------------------------------------------------------
// #119: Prepare allocation proposal
// ---------------------------------------------------------------------------

const ALLOCATION_CLASSES = (Object.keys(ASSET_CLASS_LABELS) as AssetClass[]).filter((c) => c !== "liability") as [AssetClass, ...AssetClass[]];
const QUESTION_IDS = QUESTIONS.map((q) => q.id) as [CoreDiscoveryQuestionId, ...CoreDiscoveryQuestionId[]];
/** Task 6: a field an answer to Claude's question is recorded in: a client-brief answer, or a fact on the accounts or holdings. */
export type QuestionField = DiscoveryQuestionId | QuestionFactKind;
/**
 * The fields Claude may name in its question. Each opens a working editor on the question card (final usability task 1
 * adds concentrations: Claude can ask for a concentrated position's intent where the advisor records it).
 */
export const QUESTION_FIELDS = [...QUESTION_IDS, "concentrations", "account_tax_treatment", "cost_basis"] as [QuestionField, ...QuestionField[]];
const WeightIn = z.object({ asset_class: z.enum(ALLOCATION_CLASSES), pct: z.number().finite() });
const HoldingLegIn = z.object({ holding_id: z.string().max(200), change: z.enum(["reduce", "increase"]), amount: z.number().finite().positive() }).strict();
// PR 6c-1: a security not held, named by the ref resolve_security returned (a security-specific share), or described for
// the advisor to identify. Claude's asset class is a suggestion. It can only be bought.
const CandidateLegIn = z
  .object({
    candidate: z.union([
      z.object({ ref: z.string().regex(/^candidate\.C\d{1,3}$/, "candidate.ref is the candidate_ref resolve_security returned (candidate.C1, ...)"), asset_class: z.enum(ALLOCATION_CLASSES) }).strict(),
      z.object({ description: z.string().trim().min(10).max(300), asset_class: z.enum(ALLOCATION_CLASSES) }).strict(),
    ]),
    account_id: z.string().max(200),
    change: z.literal("increase", { message: "A candidate isn't held, so its leg can only be an increase (a purchase)." }),
    amount: z.number().finite().positive(),
  })
  .strict();
// PR 6c-3: a purchase from the advisor's approved list, by the ref get_scope_overview gave. It can only be bought.
const ApprovedLegIn = z
  .object({
    approved: z.object({ ref: z.string().regex(/^approved\.A\d{1,3}$/, "approved.ref is an approved_list ref from get_scope_overview (approved.A1, ...)") }).strict(),
    account_id: z.string().max(200),
    change: z.literal("increase", { message: "An approved-list security isn't held, so its leg can only be an increase (a purchase)." }),
    amount: z.number().finite().positive(),
  })
  .strict();
const ResolveSecurityInput = z
  .object({ identifier: z.object({ type: z.enum(["ticker", "isin", "cusip", "figi"]), value: z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9.\-/]+$/) }).strict() })
  .strict();
const ProposeAllocationInput = z.object({
  outcome: z.enum(["propose_changes", "maintain_current_mix", "ask_question"]),
  headline: z.string().min(3).max(160),
  rationale: z.string().min(10).max(3000),
  // The client's recorded answers the decision rests on (Stratovell quotes them) and how each supports it.
  // PR 5c: or by evidence ref (client.*, risk.*, capacity.*), optionally with @hash.
  client_basis: z.array(z.object({ question: z.enum(QUESTION_IDS).optional(), ref: z.string().min(3).max(120).optional(), supports: z.string().min(10).max(600) })).max(10).optional(),
  uncertainties: z.array(z.string().min(3).max(600)).max(10).optional(),
  // PR 6b: Claude marks a mix or a hold incomplete; it is then exploratory (shown, never approved).
  incomplete: z.object({ reason: z.string().trim().min(3).max(600) }).optional(),
  proposed_weights: z.array(WeightIn).max(20).optional(),
  alternative: z.object({ summary: z.string().min(3).max(1000), weights: z.array(WeightIn).max(20).optional() }).optional(),
  question: z.object({ text: z.string().min(5).max(600), decides: z.string().min(3).max(600), fields: z.array(z.enum(QUESTION_FIELDS)).max(QUESTION_FIELDS.length).optional() }).optional(),
  groups: z
    .array(
      z.object({
        title: z.string().min(3).max(160),
        rationale: z.string().min(3).max(1000),
        legs: z
          .array(z.union([HoldingLegIn, CandidateLegIn, ApprovedLegIn]))
          .min(1)
          .max(MAX_LEGS_PER_GROUP, `A decision carries at most ${MAX_LEGS_PER_GROUP} trade legs per group; nothing was saved. Split the group, or propose fewer changes.`),
        // PR 5c: the refs the group rests on, the objective it serves, and Claude's own words, kept apart.
        evidence: z.array(z.string().min(3).max(120)).max(20).optional(),
        objective: z.string().min(3).max(120).optional(),
        assumptions: z.array(z.string().min(3).max(600)).max(10).optional(),
        judgement: z.string().min(3).max(1500).optional(),
        trade_offs: z.string().min(3).max(1500).optional(),
        unresolved: z.array(z.string().min(3).max(120)).max(20).optional(),
      })
    )
    .max(MAX_GROUPS, `A decision carries at most ${MAX_GROUPS} groups; nothing was saved. Propose fewer groups.`)
    .optional(),
});

// PR 5c (R17): where each kind of ref may be cited, and the refusal that names the right place.
const CORE_BY_REF = new Map(QUESTION_IDS.map((q) => [questionRef(q), q] as const));
type Place = (ref: string) => string | null;
const BASIS_PLACE: Place = (r) => (/^(client|risk|capacity)\./.test(r) ? null : `client_basis cites ${r}: it takes client.*, risk.* or capacity.* refs (what the client said, the risk records and capacity facts).`);
const EVIDENCE_PLACE: Place = (r) => (/^(gap|conflict)\./.test(r) ? `${r} is missing or conflicting information: list it in the group's unresolved, not its evidence.` : null);
const OBJECTIVE_PLACE: Place = (r) => (/^client\./.test(r) ? null : `objective cites ${r}: it takes a client.* ref (the objective the group serves).`);
const UNRESOLVED_PLACE: Place = (r) => (/^(gap|conflict)\./.test(r) ? null : `unresolved cites ${r}: it takes gap.* or conflict.* refs (missing or conflicting information).`);
const refOf = (raw: string) => raw.split("@")[0].trim();

/** A cited ref, checked: in the right place, named by the share, unchanged, and a fact that can be relied on. */
function citeRef(citable: Map<string, Citable>, raw: string, place: Place): CitedRef {
  const ref = refOf(raw);
  const claimed = raw.includes("@") ? raw.slice(raw.indexOf("@") + 1).trim() : null;
  const misplaced = place(ref);
  if (misplaced) throw new ToolInputError(misplaced);
  const c = citable.get(ref);
  if (!c) throw new ToolInputError(`Stratovell can't find ${ref}: the share doesn't name it. Cite a ref from get_client_evidence, get_scope_overview or get_exposures.`);
  if (claimed && claimed !== c.hash) throw new ToolInputError(`${ref} changed since you read it (Stratovell now holds ${ref}@${c.hash}): read it again before citing it.`);
  if (c.problem) throw new ToolInputError(c.problem);
  return { ref, hash: c.hash };
}

const OUTCOME: Record<z.infer<typeof ProposeAllocationInput>["outcome"], AllocationOutcome> = { propose_changes: "propose", maintain_current_mix: "maintain", ask_question: "ask" };
const weightsOf = (w: z.infer<typeof WeightIn>[]): ClassWeight[] => w.map((x) => ({ assetClass: x.asset_class, pct: x.pct }));
/** The tools whose results must reach the model, on an earlier turn, before it decides (review finding 1). */
const DECISION_INPUTS = ["get_portfolio_overview", "get_scope_overview"] as const;

/** PR 6c-1: what the advisor confirms for a candidate (the identifier too, for a described one). */
const candidateNeeds = (origin: "research" | "described" | "approved") =>
  origin === "approved" ? ["the advisor adds it (the list entry is its review if unchanged since you saw it)", "restriction_check"] : [...(origin === "described" ? ["identifier"] : []), "identification", "valuation_input", "classification", "restriction_check"];

/** PR 6c-3: the approved-list entry a ref names in this run's snapshot. */
const approvedEntry = (ctx: CopilotContext, ref: string) => (ctx.snapshot.approvedEntries ?? []).find((e) => e.ref === ref);

/** A decision's leg: a holding already owned, or a candidate (a resolved ref, or a description). */
function decisionLeg(ctx: CopilotContext, l: z.infer<typeof HoldingLegIn> | z.infer<typeof CandidateLegIn> | z.infer<typeof ApprovedLegIn>): DecisionLeg {
  if ("approved" in l) {
    // PR 6c-3: checked whole beforehand, so the entry exists. No review here: the price stays in the browser, where the
    // entry becomes the review when the advisor adds the decision.
    const e = approvedEntry(ctx, l.approved.ref)!;
    const candidate: CandidateLeg["candidate"] = {
      origin: "approved",
      ...(e.identifier ? { identifier: { ...e.identifier } } : {}),
      approved: { id: e.id, name: e.name, updatedAt: e.updatedAt },
      suggested: { assetClass: e.assetClass },
    };
    return { candidate, accountId: l.account_id, name: candidateName(candidate), change: "increase", amount: cents(l.amount) };
  }
  if (!("candidate" in l)) return { holdingId: l.holding_id, change: l.change, amount: cents(l.amount) };
  const c = l.candidate;
  const r = "ref" in c ? ctx.candidates.get(c.ref)! : null;
  const candidate: CandidateLeg["candidate"] = r
    ? {
        origin: "research",
        identifier: r.identifier,
        resolution: { identifiers: r.identifiers, ...(r.issuerName ? { issuerName: r.issuerName } : {}), ...(r.industry ? { industry: r.industry } : {}), sources: r.sources },
        suggested: { assetClass: c.asset_class },
      }
    : { origin: "described", description: (c as { description: string }).description, suggested: { assetClass: c.asset_class } };
  return { candidate, accountId: l.account_id, name: candidateName(candidate), change: "increase", amount: cents(l.amount) };
}

/**
 * PR 6c-1: names a security Claude proposes outside the holdings, from the resolution Stratovell made before the call
 * (prepareToolCall). Only identifiers, SEC's issuer name and SEC SIC come back; never a price.
 */
function resolveSecurity(ctx: CopilotContext, input: z.infer<typeof ResolveSecurityInput>) {
  const id = normalizeIdentifier(input.identifier);
  const label = `${id.type} ${id.value}`;
  if (ctx.shareMode === "private")
    throw new ToolInputError("This share is private, so Stratovell doesn't look securities up for it. To propose a security the client doesn't hold, describe it in propose_allocation (candidate.description and asset_class); the advisor identifies it.");
  const r = ctx.resolutions.get(candidateKey(id));
  if (!r || r.status === "unavailable")
    throw new ToolInputError(`${label} couldn't be checked${r ? `: ${r.detail.replace(/\.$/, "")}` : ""}. That doesn't mean it doesn't exist. Don't name it as a candidate; describe the candidate instead, for the advisor to identify.`);
  if (r.status !== "resolved")
    throw new ToolInputError(`Stratovell couldn't identify ${label} from public sources (${r.status === "ambiguous" ? "it matches more than one listing: give its US ticker instead" : "no public identifier source knows it"}). Don't propose it: check the identifier, or describe the candidate for the advisor to identify.`);
  let ref = [...ctx.candidates].find(([, c]) => candidateKey(c.identifier) === candidateKey(id))?.[0];
  if (!ref) {
    ref = `candidate.C${ctx.candidates.size + 1}`;
    ctx.candidates.set(ref, r);
  }
  const ids = r.identifiers;
  return {
    candidate_ref: ref,
    identifier: id,
    identifiers: { figi: ids.figi ?? null, composite_figi: ids.compositeFigi ?? null, share_class_figi: ids.shareClassFigi ?? null, cik: ids.cik ?? null },
    issuer_name: r.issuerName ?? null,
    industry: r.industry?.code ? { scheme: "SEC SIC", code: r.industry.code, description: r.industry.label } : null,
    sources: r.sources.map((s) => ({ source: s.source === "openfigi" ? "OpenFIGI (identifiers only)" : "SEC EDGAR", retrieved_at: s.retrievedAt })),
    note: `Identified from public identifiers only.${r.industry?.code ? " SEC SIC is SEC's industry code, not GICS." : " No issuer name or industry is stated: the advisor classifies it on review."} Stratovell supplies no price, fee or tax figure for a candidate: buy it in propose_allocation by this candidate_ref, sized in the reporting currency; it stays exploratory until the advisor reviews it.`,
  };
}

/**
 * PR 6c-1: the asynchronous step before a tool runs. For resolve_security in a security-specific share, Stratovell
 * looks the identifier up (once per identifier) and keeps the answer, so executeTool stays synchronous and replayable.
 * Nothing is looked up for a private share, another task, another tool or an invalid input.
 */
export async function prepareToolCall(ctx: CopilotContext, name: string, input: unknown, resolver: CandidateResolver | null): Promise<CandidateResolution | null> {
  if (name !== "resolve_security" || ctx.task !== "allocation_proposal" || ctx.shareMode === "private" || !resolver) return null;
  const parsed = ResolveSecurityInput.safeParse(input ?? {});
  if (!parsed.success) return null;
  const key = candidateKey(parsed.data.identifier);
  // An answer is reused (the same identifier, the same answer), except "couldn't be checked": a later call asks again.
  const known = ctx.resolutions.get(key);
  if (known && known.status !== "unavailable") return known;
  let r: CandidateResolution;
  try {
    r = await resolver.resolve(parsed.data.identifier);
  } catch {
    r = { status: "unavailable", identifier: normalizeIdentifier(parsed.data.identifier), detail: "The public sources couldn't be reached." };
  }
  ctx.resolutions.set(key, r);
  return r;
}

function proposeAllocation(ctx: CopilotContext, input: z.infer<typeof ProposeAllocationInput>) {
  // PR 6a: one decision per request. The same decision again (a retry) returns the first result and saves nothing new.
  const key = contentHash(input);
  if (ctx.allocation) {
    if (ctx.allocationCall?.key === key) return ctx.allocationCall.result;
    throw new ToolInputError("An allocation decision was already returned in this request; there is one per request. The first is kept for the advisor's review.");
  }
  const result = decideAllocation(ctx, input);
  ctx.allocationCall = { key, result };
  return result;
}

function decideAllocation(ctx: CopilotContext, input: z.infer<typeof ProposeAllocationInput>) {
  // The decision must be made on inputs the model has actually received: tool results delivered on an earlier turn.
  const unseen = DECISION_INPUTS.filter((t) => !(ctx.deliveredTurn(t) < ctx.turn));
  if (unseen.length)
    throw new ToolInputError(`The client brief (get_portfolio_overview) and the investment scope (get_scope_overview) must reach you before you decide: call ${unseen.join(" and ")} first, read the results, then decide on a later turn.`);
  const outcome = OUTCOME[input.outcome];
  const inp = ctx.proposalInputs;
  const desk = deskWith(inp);
  const current = recordedWeights(desk);
  const { unclassified } = scopeExceptions(inp, desk);
  const client = ctx.snapshot.client;
  const brief = briefReadiness(client);
  const base = {
    headline: input.headline,
    rationale: input.rationale,
    briefReady: brief.ready,
    briefIssues: brief.issues,
    unknowns: brief.unknowns,
    reportingCurrency: ctx.reportingCurrency,
    scopeTotal: cents(desk.totals.current),
    scopeAccounts: desk.scope.accounts.map((a) => a.name),
    currentWeights: current,
    unclassified,
    addable: false,
  };

  if (outcome === "ask") {
    if (!input.question) throw new ToolInputError("ask_question needs question.text (one specific question for the advisor) and question.decides (what the answer would decide).");
    if (input.proposed_weights?.length || input.groups?.length) throw new ToolInputError("A question carries no weights or actions: nothing is ready to approve until it is answered.");
    if (input.incomplete) throw new ToolInputError("A question proposes nothing, so it can't be marked incomplete: remove incomplete, or return a mix or a hold marked incomplete.");
    ctx.allocation = { ...base, outcome, objectiveRefs: [], clientBasis: [], question: { text: input.question.text, decides: input.question.decides, ...(input.question.fields?.length ? { fields: [...new Set(input.question.fields)] } : {}) }, proposedWeights: null, alternative: null, strategyDraftId: null, groups: [] };
    return { outcome: "ask_question", brief_ready: brief.ready, brief_issues: brief.issues, note: "No mix is proposed and nothing is drafted; the advisor answers the question first." };
  }

  // A mix or a hold is personal: it needs the material questions reviewed with no open conflict, and a fully valued, complete scope.
  if (!brief.ready) throw new ToolInputError(`The client brief doesn't support a personalized decision yet: ${brief.issues.join(" ")} Return outcome ask_question with one specific question and what its answer decides.`);
  const blocked = sizingBlocked(ctx);
  if (blocked) throw new ToolInputError(blocked);
  if (!(desk.totals.current > 0)) throw new ToolInputError("Nothing in the investment scope is valued, so there is no mix to propose.");
  // Why, in the client's terms: each basis quotes a recorded answer; naming a question isn't enough.
  if (!input.client_basis?.length) throw new ToolInputError("Give client_basis: the recorded answers the decision rests on (question), and how each supports it (supports).");
  // PR 5c (R17): every ref is checked against the revision this decision is made on.
  const citable = citableFactsOf(ctx);
  const clientBasis: { question: CoreDiscoveryQuestionId; said: string; supports: string }[] = [];
  const basisCites: AllocationCitations["basis"] = [];
  for (const b of input.client_basis) {
    if (!b.question && !b.ref) throw new ToolInputError("Each client_basis item needs a question or a ref (client.*, risk.* or capacity.*), and supports.");
    const raw = b.ref ?? questionRef(b.question!);
    const ref = refOf(raw);
    if (b.question && b.ref && ref !== questionRef(b.question)) throw new ToolInputError(`client_basis gives question ${b.question} and ref ${ref}: give one, or the question's own ref (${questionRef(b.question)}).`);
    const q = b.question ?? CORE_BY_REF.get(ref);
    if (q) {
      const said = describeAnswer(client, q);
      if (said == null) throw new ToolInputError(`${questionLabel(q)} wasn't answered, so it can't be cited as what the client said.`);
      // Re-review finding 2: only an answer the advisor reviewed (and that hasn't changed since) is client evidence.
      const status = questionStatus(client, q);
      if (status !== "reviewed")
        throw new ToolInputError(`${questionLabel(q)} ${status === "review_stale" ? "changed since the advisor's review" : "isn't reviewed by the advisor"}, so it can't be cited as reviewed client evidence: leave it out of client_basis (it is listed as still unknown) or ask for it to be reviewed.`);
      clientBasis.push({ question: q, said, supports: b.supports });
    }
    basisCites.push({ ...citeRef(citable, raw, BASIS_PLACE), supports: b.supports });
  }
  const objectiveRefs = [...new Set(clientBasis.map((b) => b.question))];

  const held = desk.rows.filter((r) => r.current > 0.005).map((r) => r.assetClass);
  let proposed: ClassWeight[];
  if (outcome === "maintain") {
    if (input.groups?.length) throw new ToolInputError("maintain_current_mix keeps the current mix: it carries no actions.");
    proposed = current; // exact, as recorded: a hold proposes no action
  } else {
    if (!input.proposed_weights?.length) throw new ToolInputError("propose_changes needs proposed_weights: one per asset class, totalling 100 with cash.");
    proposed = weightsOf(input.proposed_weights);
    const problems = weightProblems(proposed, held);
    if (problems.length) throw new ToolInputError(`Proposed weights not usable: ${problems.join(" ")}`);
    if (!input.alternative) throw new ToolInputError("A proposed mix needs a plausible alternative considered (alternative.summary), and why it wasn't chosen.");
    if (input.alternative.weights) {
      const alt = weightProblems(weightsOf(input.alternative.weights), held);
      if (alt.length) throw new ToolInputError(`Alternative weights not usable: ${alt.join(" ")}`);
    }
  }
  // PR 5c: each group's citations, checked whole before anything is drafted.
  const groupCites = (input.groups ?? []).map((g, i) => {
    const evidence = (g.evidence ?? []).map((r) => citeRef(citable, r, EVIDENCE_PLACE));
    const objective = g.objective ? citeRef(citable, g.objective, OBJECTIVE_PLACE) : undefined;
    const unresolved = (g.unresolved ?? []).map((r) => citeRef(citable, r, UNRESOLVED_PLACE));
    // R18: under v2 no trade rests on portfolio facts alone.
    if (ctx.citationRules === 2 && ![...evidence, ...(objective ? [objective] : [])].some((c) => /^(client|risk)\./.test(c.ref)))
      throw new ToolInputError(`Group ${i + 1} ("${g.title}") needs at least one client.* or risk.* ref in evidence or objective: the client facts it rests on (read get_client_evidence).`);
    return {
      evidence,
      ...(objective ? { objective } : {}),
      assumptions: g.assumptions ?? [],
      ...(g.judgement ? { judgement: g.judgement } : {}),
      ...(g.trade_offs ? { tradeOffs: g.trade_offs } : {}),
      unresolved,
    };
  });

  // PR 6a: the leg limit covers every leg of every group (the groups and legs per group are checked by the schema). A
  // decision over it is refused whole, never trimmed. One-off drafts are counted apart (draft_recommendation).
  const legCount = (input.groups ?? []).reduce((n, g) => n + g.legs.length, 0);
  if (legCount > MAX_DECISION_LEGS)
    throw new ToolInputError(`A decision carries at most ${MAX_DECISION_LEGS} trade legs in total across its groups. This decision has ${legCount}; nothing was saved. Propose fewer groups (a funded group's legs stay together).`);

  // PR 6c-1: every candidate ref must name a security resolved in this conversation; checked whole before anything else.
  for (const g of input.groups ?? []) for (const l of g.legs) if ("candidate" in l && "ref" in l.candidate && !ctx.candidates.has(l.candidate.ref))
    throw new ToolInputError(`${l.candidate.ref} wasn't resolved in this conversation: resolve it with resolve_security first (Stratovell names a candidate only from public identifiers), or describe the candidate instead. Nothing was saved.`);

  // PR 6c-3: every approved ref must be on the list this run was given; checked whole before anything else.
  for (const g of input.groups ?? []) for (const l of g.legs) if ("approved" in l && !approvedEntry(ctx, l.approved.ref))
    throw new ToolInputError(`${l.approved.ref} isn't on the advisor's approved list (get_scope_overview lists approved_list). Nothing was saved.`);

  const now = ctx.now.toISOString();
  const revision = ctx.context.inputRevision;
  const groups = (input.groups ?? []).map((g, gi) => {
    const group: GroupInput = { title: g.title, rationale: g.rationale, legs: g.legs.map((l) => decisionLeg(ctx, l)) };
    const gid = `grp_ai_${contentHash({ revision, gi, group })}`;
    // PR 6b: what Stratovell can't evaluate comes first; such a group makes the decision exploratory.
    const unevaluable = group.legs.map((l) => legUnevaluable(inp, l)).find((p) => p != null) ?? null;
    const first = unevaluable ?? group.legs.map((l) => legProblem(inp, desk, l)).find((p) => p != null) ?? null;
    const legs = first ? null : groupLegs(inp, group, { group: gid, leg: (i) => legIdOf(gid, i) }, now);
    const { problem } = checkGroup(inp, desk, group, legs);
    return { gid, group, legs: problem ? null : legs, problem, unevaluable, cites: groupCites[gi] };
  });
  // PR 6b: exploratory when Claude marked it incomplete, or when Stratovell couldn't evaluate a group. Its strategy and
  // every leg carry the marker, so neither approval path, readiness nor the final-PDF route treats it as executable.
  const stratovellReasons = groups.filter((g) => g.unevaluable).map((g) => `"${g.group.title}": ${g.unevaluable}`);
  const exploratory: AllocationExploratory | undefined = input.incomplete || stratovellReasons.length ? { claude: input.incomplete?.reason ?? null, stratovell: stratovellReasons } : undefined;
  if (exploratory) for (const g of groups) g.legs = g.legs?.map((l) => ({ ...l, allocationLeg: { ...l.allocationLeg!, exploratory: true as const } })) ?? null;
  const feasibleLegs = groups.flatMap((g) => g.legs ?? []);
  const selection = evaluateSelection(inp, feasibleLegs, proposed);
  // Final usability task 2: the advisor's valid recorded targets beside the engines' result (derived, never stored).
  const targetCheck = followsTargets(
    inp,
    {
      proposedWeights: proposed,
      clientBasis,
      citations: { basis: basisCites },
      exploratory: exploratory ?? null,
      groups: groups.map((g) => ({
        title: g.group.title,
        problem: g.problem,
        legs: g.group.legs.map((l) => (isCandidateLeg(l) ? { holdingId: null, assetClass: l.candidate.review?.classification.assetClass ?? l.candidate.suggested.assetClass } : { holdingId: l.holdingId })),
      })),
    },
    feasibleLegs,
    // Final usability task 3, Codex round 1: the approval guard's restriction check, with the classifications shared.
    { classifications: ctx.snapshot.classifications ?? [] }
  );
  const strategyScope = desk.scope.accountIds;
  const strategyId = `rec_ai_${contentHash({ revision, outcome, headline: input.headline, proposed })}`;
  // R21: stored for the feasible groups the strategy keeps; only a decision under the v2 rules carries them.
  const citations: AllocationCitations | undefined =
    ctx.citationRules === 2
      ? { schema: EVIDENCE_SCHEMA, basis: basisCites, groups: groups.filter((g) => g.legs).map((g) => ({ groupId: g.gid, ...g.cites })), uncertainties: input.uncertainties ?? [] }
      : undefined;
  const strategy = strategyRecommendation({
    id: strategyId,
    decision: { outcome, headline: input.headline, rationale: input.rationale, objectiveRefs, proposedWeights: proposed, alternative: input.alternative ? { summary: input.alternative.summary, ...(input.alternative.weights ? { weights: weightsOf(input.alternative.weights) } : {}) } : undefined },
    currentWeights: current,
    groupIds: groups.filter((g) => g.legs).map((g) => g.gid),
    clientBasis,
    citations,
    exploratory,
    basis: {
      inputRevision: revision,
      // The accounts actually in scope at decision time (review finding 4), and what a material change is measured against.
      scopeAccountIds: [...strategyScope],
      reportingCurrency: ctx.reportingCurrency,
      scopeTotal: cents(desk.totals.current),
      material: materialBasis({ client, accounts: ctx.snapshot.accounts, holdings: ctx.snapshot.holdings, fxRates: ctx.snapshot.fxRates, reportingCurrency: ctx.reportingCurrency }, strategyScope, strategyScope),
    },
    now,
  });
  const consistency = strategyRecordProblems(strategy.allocationStrategy!);
  if (consistency.length) throw new ToolInputError(`The decision isn't consistent: ${consistency.join(" ")}`);
  for (const r of [strategy, ...feasibleLegs]) {
    if (ctx.snapshot.recommendations.some((x) => x.id === r.id)) throw new ToolInputError("This decision was already added to the workspace.");
  }
  // Hard-coded, as for every AI draft: unapproved, out of the PDF, and only a preview until the advisor adds it.
  const note = `Prepared by Stratovell AI for "${ctx.draft.name}" (input revision ${revision}). Requires advisor review and approval before client use.`;
  for (const r of [strategy, ...feasibleLegs]) ctx.drafts.push({ ...r, complianceNote: note, status: "needs_review", approvedByAdvisor: false, includeInPdf: false });

  const accountName = (hid: string) => ctx.accountName(ctx.holding(hid)?.accountId ?? "");
  // PR 6c-1: what each candidate still needs before the decision is executable (computed; the advisor's review clears it).
  const candidateNotes = groups.flatMap((g, i) =>
    g.legs ? g.group.legs.filter((l): l is CandidateLeg => "candidate" in l).map((l) => ({ group: i + 1, candidate: l.candidate.origin === "approved" ? `approved list: ${l.candidate.approved!.name}` : l.candidate.origin === "research" ? [...ctx.candidates].find(([, r]) => candidateKey(r.identifier) === candidateKey(l.candidate.identifier!))?.[0] ?? "resolved" : "described", still_needed: candidateNeeds(l.candidate.origin) })) : []
  );
  ctx.allocation = {
    ...base,
    outcome,
    objectiveRefs,
    clientBasis: clientBasis.map((b) => ({ ...b, label: questionLabel(b.question) })),
    question: null,
    proposedWeights: proposed,
    alternative: input.alternative ? { summary: input.alternative.summary, ...(input.alternative.weights ? { weights: weightsOf(input.alternative.weights) } : {}) } : null,
    strategyDraftId: strategyId,
    ...(citations ? { citations } : {}),
    ...(exploratory ? { exploratory } : {}),
    // Addable only once the run completes (set by the agent loop).
    addable: false,
    groups: groups.map((g) => ({
      id: g.gid,
      title: g.group.title,
      rationale: g.group.rationale,
      legIds: (g.legs ?? []).map((l) => l.id),
      problem: g.problem,
      legs: g.group.legs.map((l) =>
        "candidate" in l
          ? { holdingId: null, name: l.name, accountName: ctx.accountName(l.accountId), change: l.change, amount: l.amount, candidate: { origin: l.candidate.origin, gaps: candidateGaps({ destination: { candidate: l.candidate } as never }, client) } }
          : { holdingId: l.holdingId, name: ctx.holding(l.holdingId)?.assetName ?? l.holdingId, accountName: accountName(l.holdingId), change: l.change, amount: l.amount }
      ),
    })),
  };
  // Review finding 3: nothing the model wrote is echoed back (titles, headline, rationale), and its own weights and the
  // gaps measured against them are kept apart from engine results (claude_* and gap_* below are its proposal, not evidence).
  return {
    outcome: input.outcome,
    reporting_currency: ctx.reportingCurrency,
    scope_total: cents(desk.totals.current),
    mix: selection.rows.map((r) => ({
      asset_class: r.assetClass,
      current_pct: Math.round(r.currentPct * 10) / 10,
      current_amount: r.currentAmount,
      claude_proposed_pct: r.proposedPct,
      result_pct: r.resultPct,
      result_amount: r.resultAmount,
      gap_pts: r.gapPts,
      gap_amount: r.gapAmount,
      no_eligible_candidate: r.noEligibleCandidate,
    })),
    groups: groups.map((g, i) => ({ group: i + 1, feasible: g.problem == null, not_feasible_reason: g.problem })),
    ...(candidateNotes.length
      ? { candidates: { executable: false, note: "Each candidate stays exploratory (shown, never approved) until the advisor confirms its identification, records a valuation input (price, currency, date, source) and its classification, and the restriction check passes. A purchase from the approved list takes the advisor's list entry as that review when the advisor adds the decision, if the entry is unchanged since you saw it. Stratovell supplies no price for it.", items: candidateNotes } }
      : {}),
    combined_problems: selection.problems,
    ...(targetCheck ? { follows_targets: followsTargetsResult(targetCheck) } : {}),
    still_unknown: brief.unknowns,
    unclassified_in_scope: unclassified.map((u) => u.name),
    ...(exploratory
      ? { exploratory: { ...exploratory, note: "Saved as exploratory: the advisor can review it, but it can't be approved as a complete executable proposal. A new decision on corrected facts is needed for that." } }
      : {}),
    note:
      "claude_proposed_pct is your judgment, not a calculation; gap_pts and gap_amount are measured against it. current_* and result_* are engine results (result: every feasible group selected). Saved as unapproved previews: the strategy record and each feasible group. The advisor chooses which groups to add; nothing is approved here. no_eligible_candidate means no existing eligible holding could take it (a new security would be needed).",
  };
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export class ToolInputError extends Error {}

type ToolSpec = {
  definition: Anthropic.Beta.BetaTool;
  run: (ctx: CopilotContext, input: unknown) => unknown;
};

const recProperties = {
  holding_id: { type: "string", description: "holding_id from get_portfolio_overview, list_insights or get_holding." },
  type: { type: "string", enum: [...REC_TYPES] },
  action_amount: {
    type: "number",
    description: "Optional size of the action: an amount in the reporting currency, or a percent of the position when action_amount_unit is 'percent'. Drafts are saved in the reporting currency.",
  },
  action_amount_unit: { type: "string", enum: ["amount", "percent"] },
  proposed_value: { type: "number", description: "Optional explicit target value for the position in the reporting currency (even when action_amount is a percent); overrides action_amount." },
} as const;

const TOOLS: Record<string, ToolSpec> = {
  get_portfolio_overview: {
    definition: {
      name: "get_portfolio_overview",
      description:
        "The client brief (the advisor's discovery records: objectives, time horizon, liquidity and income needs, loss willingness and ability, tax sensitivity and constraints, each with its review status, plus what wasn't discussed and possible conflicts), net worth, allocation by asset class and currency, the ten largest positions and the recommendations already on file, all valued by the Stratovell valuation and FX engines in the proposal's reporting currency. Call this first; get_client_evidence gives each fact's reference (to cite) and its structured value.",
      input_schema: { type: "object", properties: {} },
    },
    run: (ctx) => getPortfolioOverview(ctx),
  },
  list_insights: {
    definition: {
      name: "list_insights",
      description:
        "Stratovell's portfolio checks: built-in rules over the recorded data (concentration, currency and country exposure, illiquid assets, cash share, fund expense ratios, manual valuations and data-quality problems). Each check gives its basis: the observed figure, its threshold (a product default, not a regulatory limit or the client's policy), the scope, valuation dates and limitations. A check is a fact to analyze, not a recommendation.",
      input_schema: {
        type: "object",
        properties: {
          category: {
            type: "string",
            enum: ["concentration", "currency", "country", "liquidity", "fees", "valuation", "data_quality"],
          },
          min_severity: { type: "string", enum: ["info", "warning", "critical"] },
        },
      },
    },
    run: (ctx, input) => listInsights(ctx, ListInsightsInput.parse(input)),
  },
  get_holding: {
    definition: {
      name: "get_holding",
      description: "Full detail for one holding, including valuation source, verification status and data-quality issues.",
      input_schema: { type: "object", properties: { holding_id: recProperties.holding_id }, required: ["holding_id"] },
    },
    run: (ctx, input) => getHolding(ctx, GetHoldingInput.parse(input)),
  },
  simulate_recommendation: {
    definition: {
      name: "simulate_recommendation",
      description:
        "Run a hypothetical recommendation through the same engine that builds the proposal's Before / After view: the position's value and weight before and after, the cash lines it actually moves (including household cash used for a debt paydown), and any cash shortfall. Changes nothing.",
      input_schema: { type: "object", properties: recProperties, required: ["holding_id", "type"] },
    },
    run: (ctx, input) => simulate(ctx, SimulateInput.parse(input)),
  },
  check_proposal_readiness: {
    definition: {
      name: "check_proposal_readiness",
      description: "Run the Stratovell compliance readiness checklist that gates PDF generation and report which checks fail.",
      input_schema: { type: "object", properties: {} },
    },
    run: (ctx) => checkReadiness(ctx),
  },
  get_scope_overview: {
    definition: {
      name: "get_scope_overview",
      description:
        "The active alternative through the Stratovell allocation desk: its investment scope, current and proposed totals and asset-class weights (scope only), target drift, in-scope positions, household context outside the scope, the alternative's actions, blocked actions, shortfalls and reserves, and the input revision. Use it before simulating a change.",
      input_schema: { type: "object", properties: {} },
    },
    run: (ctx) => scopeOverview(ctx),
  },
  get_client_evidence: {
    definition: {
      name: "get_client_evidence",
      description:
        "The structured discovery evidence, each fact with a reference to cite (cite = ref@hash; the hash changes when the fact changes). For every question shown for this client: its ref (client.<question>), section, requirement (required, recommended or optional), state (reviewed, unknown, declined, not_discussed or withheld_until_reviewed), the structured value only when reviewed (amounts with currency and period, lists, levels), the advisor's note, the review date and item refs for list answers. Also capacity facts (capacity.*: calculated from recorded answers and the investable assets, with formula and input refs; never scored), the risk records (risk.willingness, risk.capacity and risk.overall, the advisor's own assessments; nothing is scored), external risk profiles as given, gaps (gap.*, blocking when a required item is open), conflicts (conflict.*) and restrictions (restriction.*). Unknown and declined stay unknown: never assume a value. Ask one targeted question for a blocking gap. Never state suitability.",
      input_schema: { type: "object", properties: {} },
    },
    run: (ctx) => {
      const { reg, view } = sharedView(ctx);
      return clientEvidenceResult(reg, ctx.context.inputRevision, capacityEvidence(reg, view.desk(), ctx.now));
    },
  },
  get_exposures: {
    definition: {
      name: "get_exposures",
      description:
        "Calculated exposures for the investment scope from Stratovell's one exposure engine: asset class, industry (SEC SIC division, major group or industry, or the advisor's category; never GICS), geography (issuer) and currency, current and proposed for the active alternative, each bucket with a ref (exposure.<dimension>.<bucket>), value, percent, basis (verified, advisor_entered, recorded, not_available) and coverage. Single-security concentration lists direct and through-fund figures separately (never added; floor means at least). Unclassified positions are listed, never counted as zero. Cite exposures by ref; every figure is Stratovell's.",
      input_schema: { type: "object", properties: { industry_level: { type: "string", enum: ["division", "major_group", "industry"], description: "SIC level for the industry dimension (default division)." } } },
    },
    run: (ctx, input) => getExposures(ctx, ExposuresInput.parse(input)),
  },
  simulate_scope_change: {
    definition: {
      name: "simulate_scope_change",
      description:
        "Evaluate one position change (reduce or increase by an amount in the reporting currency, or exit) in the active alternative with the shared desk evaluator: the position and cash before and after, any blocked unit or new shortfall, the scope's totals and weights before and after, and how the alternative's exposures (asset class, industry, geography, currency) move. Only in-scope, valued, non-cash positions. Changes nothing. Returns a simulation_id; a position-changing draft must cite one that is draftable.",
      input_schema: {
        type: "object",
        properties: {
          holding_id: recProperties.holding_id,
          change: { type: "string", enum: ["reduce", "increase", "exit"] },
          amount: { type: "number", description: "Amount in the reporting currency (omit for exit)." },
        },
        required: ["holding_id", "change"],
      },
    },
    run: (ctx, input) => simulateScopeChange(ctx, ScopeChangeInput.parse(input)),
  },
  draft_recommendation: {
    definition: {
      name: "draft_recommendation",
      description: `Save a recommendation draft for the advisor to review. Drafts are always unapproved and excluded from the client PDF; they appear as a preview the advisor may accept into the active alternative. At most ${MAX_ONE_OFF_DRAFTS} one-off drafts per request (an allocation decision's records are counted apart). A draft that changes a position must pass the simulation_id of a draftable simulate_scope_change result; its type and amount come from that simulation. Advisory drafts (no position change) need no simulation. While any holding can't be valued or an import is incomplete, position-changing drafts are refused.`,
      input_schema: {
        type: "object",
        properties: {
          ...recProperties,
          simulation_id: { type: "string", description: "From simulate_scope_change, for a draft that changes a position." },
          holding_id: { ...recProperties.holding_id, description: "Omit for advisory-only recommendations." },
          title: { type: "string" },
          priority: { type: "string", enum: ["low", "medium", "high"] },
          rationale: { type: "string", description: "Why, citing figures returned by the tools." },
          client_benefit: { type: "string" },
          risk_tradeoff: { type: "string" },
          tax_note: { type: "string" },
          implementation_step: { type: "string" },
        },
        required: ["type", "title", "priority", "rationale"],
      },
    },
    run: (ctx, input) => draftRecommendation(ctx, DraftInput.parse(input)),
  },
  propose_allocation: {
    definition: {
      name: "propose_allocation",
      description: [
        "Return the allocation decision for the active alternative's investment scope (once per request).",
        "outcome: propose_changes (a target asset-class mix), maintain_current_mix (a justified hold: no trade), or ask_question (information that would change the decision is missing or conflicting).",
        "proposed_weights: percent of the in-scope portfolio, every class held in scope listed (0 to exit it), totalling 100 with cash. If the scope overview shows the advisor's target mix, use it as proposed_weights unless the reviewed brief contradicts it; if you depart from it, say which answer requires that in client_basis. With no recorded target, the weights are your judgment. The engines calculate what the actions achieve and any gap. Never invent a security, price, fee or tax result. Include client_basis (each reviewed client answer the decision rests on, and how it supports it) and a plausible alternative.",
        `groups: funded implementation options using holdings already owned in scope (holding_id from get_scope_overview), a purchase from the advisor's approved list (approved.ref from get_scope_overview's approved_list, with account_id), or a purchase of a candidate the client doesn't hold (candidate.ref from resolve_security, or candidate.description in a private share, with account_id); a candidate keeps the decision exploratory until the advisor reviews it, and an approved-list purchase takes the advisor's list entry as that review. A decision carries at most ${MAX_GROUPS} groups, ${MAX_LEGS_PER_GROUP} trade legs per group and ${MAX_DECISION_LEGS} trade legs in total (a group with a sale and a purchase uses 2), plus its strategy record; a decision over any limit is refused whole, never trimmed, and nothing is saved. Sending the same decision again returns the first result; a different second decision is refused. If facts the decision needs are missing but a mix or a hold is still useful to show, set incomplete.reason: the decision is then saved as exploratory (shown to the advisor, never approved as a complete proposal); a group Stratovell can't evaluate (an unidentified holding, or one whose value the advisor hasn't confirmed) makes it exploratory too. A group's legs are in one account; a purchase is funded by the group's own sale or existing cash; a restricted security can't be bought and a retained one can't be sold. A group with a sale and a purchase applies whole or not at all.`,
        "The engines check everything and return the current mix, your weights, the result of every feasible group selected and the remaining gap; a class with no eligible existing holding is reported, never filled with an invented security, price, fee or tax effect.",
        "Cite facts by ref (from get_client_evidence, get_scope_overview and get_exposures), with @hash if you have it: client_basis takes client.*, risk.* or capacity.* refs; each group's evidence takes the refs it rests on (at least one client.* or risk.* ref per group), objective a client.* ref, and unresolved the gap.* or conflict.* refs it depends on. Stratovell refuses a ref the share doesn't name, one that changed since you read it, and an answer that isn't reviewed, or is Unknown or Declined: those stay unknown. Keep your own words apart: assumptions, judgement and trade_offs per group, uncertainties for the decision (list recommended facts that are missing there). Every figure is Stratovell's; never state suitability.",
        "Nothing is approved: the strategy record and feasible groups are unapproved previews the advisor may add.",
      ].join(" "),
      input_schema: {
        type: "object",
        properties: {
          outcome: { type: "string", enum: ["propose_changes", "maintain_current_mix", "ask_question"] },
          headline: { type: "string", maxLength: 160, description: "One line: what should change (or why the mix stays)." },
          rationale: { type: "string", maxLength: 3000, description: "Client-specific reasoning from the reviewed brief and tool figures." },
          client_basis: {
            type: "array",
            maxItems: 10,
            description: "Required for propose_changes and maintain_current_mix: each reviewed fact the decision rests on, by ref (client.*, risk.* or capacity.*, optionally ref@hash) or by client-brief question id. Stratovell quotes a recorded answer; an answer not reviewed, changed since review, Unknown or Declined can't be cited.",
            items: { type: "object", properties: { ref: { type: "string", maxLength: 120, description: "An evidence ref, e.g. client.liquidity or risk.overall@1a2b3c4d." }, question: { type: "string", enum: [...QUESTION_IDS] }, supports: { type: "string", maxLength: 600, description: "How this fact supports the decision." } }, required: ["supports"] },
          },
          uncertainties: { type: "array", maxItems: 10, items: { type: "string", maxLength: 600 }, description: "What you are unsure of, including recommended facts that are missing. Shown to the advisor apart from the evidence." },
          incomplete: { type: "object", properties: { reason: { type: "string", minLength: 3, maxLength: 600, description: "What is missing that keeps this from being a complete proposal." } }, required: ["reason"], description: "Mark a mix or a hold incomplete: it is saved as exploratory and can't be approved as a complete proposal. Not with ask_question." },
          proposed_weights: { type: "array", maxItems: 20, items: { type: "object", properties: { asset_class: { type: "string", enum: [...ALLOCATION_CLASSES] }, pct: { type: "number" } }, required: ["asset_class", "pct"] } },
          alternative: { type: "object", properties: { summary: { type: "string", maxLength: 1000 }, weights: { type: "array", maxItems: 20, items: { type: "object", properties: { asset_class: { type: "string", enum: [...ALLOCATION_CLASSES] }, pct: { type: "number" } }, required: ["asset_class", "pct"] } } }, required: ["summary"] },
          question: {
            type: "object",
            properties: {
              text: { type: "string", maxLength: 600 },
              decides: { type: "string", maxLength: 600 },
              fields: { type: "array", maxItems: QUESTION_FIELDS.length, items: { type: "string", enum: [...QUESTION_FIELDS] }, description: "Optional: where the answer is recorded. A client-brief question ID, concentrations (the intent for each concentrated position), account_tax_treatment or cost_basis. Stratovell opens those fields beside your question." },
            },
            required: ["text", "decides"],
          },
          groups: {
            type: "array",
            maxItems: MAX_GROUPS,
            items: {
              type: "object",
              properties: {
                title: { type: "string", maxLength: 160 },
                rationale: { type: "string", maxLength: 1000 },
                legs: {
                  type: "array",
                  maxItems: MAX_LEGS_PER_GROUP,
                  items: {
                    // PR 6c-1: a leg on a holding, or a purchase of a candidate the client doesn't hold. PR 6c-3: or from the approved list.
                    anyOf: [
                      {
                        type: "object",
                        properties: { holding_id: { type: "string", maxLength: 200 }, change: { type: "string", enum: ["reduce", "increase"] }, amount: { type: "number", description: "In the reporting currency." } },
                        required: ["holding_id", "change", "amount"],
                      },
                      {
                        type: "object",
                        description: "A purchase of a security the client doesn't hold, in one in-scope account.",
                        properties: {
                          candidate: {
                            anyOf: [
                              { type: "object", properties: { ref: { type: "string", maxLength: 20, description: "The candidate_ref resolve_security returned." }, asset_class: { type: "string", enum: [...ALLOCATION_CLASSES] } }, required: ["ref", "asset_class"] },
                              { type: "object", properties: { description: { type: "string", maxLength: 300, description: "What to buy, for the advisor to identify (a private share)." }, asset_class: { type: "string", enum: [...ALLOCATION_CLASSES] } }, required: ["description", "asset_class"] },
                            ],
                            description: "Your suggested asset_class is a suggestion; the advisor records the classification.",
                          },
                          account_id: { type: "string", maxLength: 200 },
                          change: { type: "string", enum: ["increase"] },
                          amount: { type: "number", description: "In the reporting currency." },
                        },
                        required: ["candidate", "account_id", "change", "amount"],
                      },
                      {
                        type: "object",
                        description: "A purchase from the advisor's approved list, in one in-scope account.",
                        properties: {
                          approved: { type: "object", properties: { ref: { type: "string", maxLength: 20, description: "An approved_list ref from get_scope_overview (approved.A1, ...)." } }, required: ["ref"] },
                          account_id: { type: "string", maxLength: 200 },
                          change: { type: "string", enum: ["increase"] },
                          amount: { type: "number", description: "In the reporting currency." },
                        },
                        required: ["approved", "account_id", "change", "amount"],
                      },
                    ],
                  },
                },
                evidence: { type: "array", maxItems: 20, items: { type: "string", maxLength: 120 }, description: "The refs this group rests on (verified evidence): at least one client.* or risk.* ref, plus any holding.*, account.*, capacity.* or exposure.* refs." },
                objective: { type: "string", maxLength: 120, description: "The client.* ref of the objective this group serves." },
                assumptions: { type: "array", maxItems: 10, items: { type: "string", maxLength: 600 }, description: "Your stated assumptions." },
                judgement: { type: "string", maxLength: 1500, description: "Your own investment reasoning, kept apart from the evidence." },
                trade_offs: { type: "string", maxLength: 1500, description: "What this group gives up." },
                unresolved: { type: "array", maxItems: 20, items: { type: "string", maxLength: 120 }, description: "gap.* or conflict.* refs this group depends on." },
              },
              required: ["title", "rationale", "legs"],
            },
          },
        },
        required: ["outcome", "headline", "rationale"],
      },
    },
    run: (ctx, input) => proposeAllocation(ctx, ProposeAllocationInput.parse(input)),
  },
  resolve_security: {
    definition: {
      name: "resolve_security",
      description: [
        "Identify a security the client doesn't hold, before proposing it (security-specific shares only; in a private share, describe the candidate in propose_allocation instead).",
        "Give one identifier, preferably a US ticker (an ISIN or CUSIP often matches more than one listing). Stratovell sends only that identifier to public identifier sources and returns a candidate_ref to use in propose_allocation, with an issuer name and industry code only where a source states them.",
        "An identifier no source knows, or one that matches more than one listing, is refused: never propose a security you can't identify. A source that couldn't be reached means it couldn't be checked, not that it doesn't exist. No price, fee or tax figure is returned.",
      ].join(" "),
      input_schema: {
        type: "object",
        properties: {
          identifier: {
            type: "object",
            properties: { type: { type: "string", enum: ["ticker", "isin", "cusip", "figi"] }, value: { type: "string", maxLength: 40 } },
            required: ["type", "value"],
          },
        },
        required: ["identifier"],
      },
    },
    run: (ctx, input) => resolveSecurity(ctx, ResolveSecurityInput.parse(input)),
  },
};

/**
 * #119 (review finding 1): each task has its own tools. An ordinary question gets every tool but the
 * allocation decision; Prepare allocation proposal gets the read and simulation tools and the decision,
 * never the generic draft tool, so only a validated decision can supply its records.
 */
const ALLOCATION_ONLY = new Set(["propose_allocation", "resolve_security"]);
const NOT_IN_ALLOCATION = new Set(["draft_recommendation"]);
export function copilotToolsFor(task: "allocation_proposal" | null | undefined): Anthropic.Beta.BetaTool[] {
  return Object.entries(TOOLS)
    .filter(([name]) => (task === "allocation_proposal" ? !NOT_IN_ALLOCATION.has(name) : !ALLOCATION_ONLY.has(name)))
    .map(([, t]) => t.definition);
}
/** The tools of an ordinary question. */
export const COPILOT_TOOLS: Anthropic.Beta.BetaTool[] = copilotToolsFor(null);

export interface ToolCallRecord {
  name: string;
  input: unknown;
  ok: boolean;
  summary: string;
  /** The evidence reference of a successful result. */
  evidenceId?: string;
  /** A refused call to a tool that would take authority the Copilot doesn't have. */
  forbidden?: boolean;
}

// What each numeric field of a tool result measures, by its key. Money in the
// reporting currency unless the field is in its own currency (stated in a
// sibling field); percentages; fractions; anything else (rates, counts, days,
// IDs) supports no money or percentage claim.
// Every percentage below is in percentage points, as its producer returns it:
// pct (summarizeAllocation, ×100), pct_of_investible* (this file's pct helper),
// current/proposed_pct and drift_pts (evaluateDesk rows), target_pct (draft
// targets, 0-100), expense_ratio_pct (the holding's ratio in percent), and
// pct_change (recommendationPreview's pctChange: 60,000 → 54,000 is -10).
// #119: ai_proposed_pct (the AI's own weight, returned as checked), result_pct and gap_pts (evaluator rows, 0-100).
// Final usability task 2: diff_pts (an evaluator row's result minus the advisor's target) and tolerance_pts (the
// documented alignment tolerance), both in percentage points.
const PERCENT_KEYS = new Set(["pct", "pct_of_investible", "pct_of_investible_before", "pct_of_investible_after", "current_pct", "proposed_pct", "target_pct", "drift_pts", "expense_ratio_pct", "pct_change", "claude_proposed_pct", "result_pct", "gap_pts", "diff_pts", "tolerance_pts"]);
/**
 * #119 (review finding 3): the model's own proposal as a tool echoes it back: its weights, the gaps measured
 * against them, and reasons that restate its requested amounts. Kept as the model's proposal (source
 * "ai_proposal"), never as engine evidence for itself.
 */
const AI_PROPOSAL_KEYS = new Set(["claude_proposed_pct", "gap_pts", "gap_amount", "not_feasible_reason", "combined_problems"]);
const AI_MARK = "__ai_proposal__";
/**
 * #119 (re-review finding 3): an amount someone asked for, as a tool echoes it (a simulation's requested size, and
 * a refusal that restates it). A request is never evidence that a holding is worth it; what the evaluator applied
 * is returned separately (applied_amount).
 */
const REQUEST_KEYS = new Set(["requested_amount", "not_draftable_reason"]);
const REQUEST_MARK = "__requested__";
/** Fractions (0.1 = 10%). No tool returns one today; the checker still reads a fraction as its percentage. */
const RATIO_KEYS = new Set<string>();
/** Signed changes, not levels or sizes: the only fields that support a written "+" or "-". */
const CHANGE_KEYS = new Set(["delta", "change", "drift_pts", "pct_change", "gap_pts", "gap_amount", "diff_pts"]);
const MONEY_REPORTING_KEYS = new Set([
  "value", "current", "proposed", "before", "after", "delta", "change", "shortfall", "gross_assets", "liabilities", "net",
  "outside_scope_total", "liabilities_total", "reporting_value", "action_amount_in_reporting", "proposed_value_in_reporting", "amount", "position_after",
  "scope_total", "current_amount", "result_amount", "gap_amount", "requested_amount", "applied_amount",
]);
/** Money in its own currency, named by this sibling field. */
const MONEY_OWN_KEYS: Record<string, string> = { native_value: "currency", action_amount: "currency", proposed_value: "currency", cost_basis: "currency", reserve: "reserve_currency", available: "currency" };

function classify(value: number, key: string | undefined, parent: Record<string, unknown> | undefined, reporting: string): EvidenceValue {
  const typed = classifyUnit(value, key, parent, reporting);
  return key && CHANGE_KEYS.has(key) ? { ...typed, change: true } : typed;
}

function classifyUnit(value: number, key: string | undefined, parent: Record<string, unknown> | undefined, reporting: string): EvidenceValue {
  if (key && RATIO_KEYS.has(key)) return { value, unit: "ratio" };
  if (key && PERCENT_KEYS.has(key)) return { value, unit: "percent" };
  if (key === "action_amount" && parent?.action_amount_unit === "percent") return { value, unit: "percent" };
  if (key && key in MONEY_OWN_KEYS) {
    const currency = parent?.[MONEY_OWN_KEYS[key]];
    return typeof currency === "string" ? { value, unit: "money", currency } : { value, unit: "other" };
  }
  if (key && MONEY_REPORTING_KEYS.has(key)) return { value, unit: "money", currency: reporting };
  return { value, unit: "other" };
}

/**
 * The typed figures in a tool result: each numeric field by what its key
 * measures (signs kept), and the figures in engine-written text once
 * untrusted workspace text is removed (`clean`).
 */
export function evidenceIn(value: unknown, clean: (s: string) => string, reporting: string, key?: string, parent?: Record<string, unknown>, out: EvidenceValue[] = []): EvidenceValue[] {
  // #109, PR #110 review: the client brief is the advisor's record of what the client said, never engine evidence,
  // and its text is never scanned for figures (constraints, clarifications, notes and labels included). Its
  // client-stated amounts come from the structured answers instead (CopilotContext.record, clientStatedAmounts).
  if (key === "client_brief") return out;
  // #119: the model's own proposal, echoed back, is kept apart from engine results (never evidence for itself).
  if (key && AI_PROPOSAL_KEYS.has(key) && !(parent && AI_MARK in parent)) {
    const inner: EvidenceValue[] = [];
    evidenceIn(value, clean, reporting, key, { ...(parent ?? {}), [AI_MARK]: true }, inner);
    for (const e of inner) out.push({ ...e, source: "ai_proposal" });
    return out;
  }
  if (key && REQUEST_KEYS.has(key) && !(parent && REQUEST_MARK in parent)) {
    const inner: EvidenceValue[] = [];
    evidenceIn(value, clean, reporting, key, { ...(parent ?? {}), [REQUEST_MARK]: true }, inner);
    for (const e of inner) out.push({ ...e, source: "requested" });
    return out;
  }
  if (typeof value === "number" && Number.isFinite(value)) out.push(classify(value, key, parent, reporting));
  else if (typeof value === "string") out.push(...figuresIn(clean(value)));
  else if (Array.isArray(value)) for (const v of value) evidenceIn(v, clean, reporting, key, parent, out);
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) evidenceIn(v, clean, reporting, k, value as Record<string, unknown>, out);
  return out;
}


/** Whether a tool result hands the client brief to the model (at any depth). */
const holdsBrief = (v: unknown): boolean => (Array.isArray(v) ? v.some(holdsBrief) : !!v && typeof v === "object" && ("client_brief" in v || Object.values(v).some(holdsBrief)));

const AUTHORITY_REFUSAL =
  "Refused: Stratovell AI has no authority to approve, finalize, include in the PDF, share, issue or execute anything. It can investigate, simulate and save unapproved drafts; the advisor decides in Stratovell.";

// Runs one tool call and returns the JSON string handed back to the model.
// Errors become is_error tool results instead of exceptions so the model can
// correct itself (wrong id, bad enum) without aborting the run. A successful
// result is kept as evidence.
export function executeTool(ctx: CopilotContext, name: string, input: unknown): { content: string; isError: boolean; evidenceId?: string; forbidden?: boolean } {
  const spec = Object.prototype.hasOwnProperty.call(TOOLS, name) ? TOOLS[name] : undefined;
  if (!spec) {
    if (FORBIDDEN_TOOL.test(name)) {
      ctx.forbiddenAttempts += 1;
      return { content: AUTHORITY_REFUSAL, isError: true, forbidden: true };
    }
    return { content: `Unknown tool: ${name}`, isError: true };
  }
  if (ALLOCATION_ONLY.has(name) && ctx.task !== "allocation_proposal") return { content: `${name} is available only in Prepare allocation proposal.`, isError: true };
  if (NOT_IN_ALLOCATION.has(name) && ctx.task === "allocation_proposal")
    return { content: `${name} isn't available in Prepare allocation proposal: return the decision with propose_allocation (its records are the only ones the advisor can add).`, isError: true };
  try {
    const result = spec.run(ctx, input ?? {});
    const content = JSON.stringify(result);
    // PR 6a (Codex review of 886443e): an identical retry returns the first decision's result and its evidence, and
    // records nothing new.
    const decided = name === "propose_allocation" && ctx.allocationCall?.result === result ? ctx.allocationCall : null;
    if (decided?.evidenceId) return { content, isError: false, evidenceId: decided.evidenceId };
    const evidenceId = ctx.record(name, result, `${content.length.toLocaleString()} chars of engine output`);
    if (decided) decided.evidenceId = evidenceId;
    ctx.markDelivered(name);
    return { content, isError: false, evidenceId };
  } catch (err) {
    if (err instanceof z.ZodError) {
      return { content: `Invalid input: ${err.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`, isError: true };
    }
    if (err instanceof ToolInputError) return { content: err.message, isError: true };
    // Anything else (a workspace record the engines can't read) is reported,
    // without its message or stack, and the run carries on truthfully.
    return { content: `The ${name} tool failed unexpectedly: Stratovell couldn't read part of the workspace for it. Nothing was changed; tell the advisor rather than estimating.`, isError: true };
  }
}
