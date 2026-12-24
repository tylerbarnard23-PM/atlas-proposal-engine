import type {
  ClientProfile,
  AdvisorProfile,
  Account,
  Holding,
  Recommendation,
  Disclosure,
  ComplianceCheck,
  FxConfirmation,
  FxRate,
  SourceDocument,
  WorkingDraft,
} from "@/domain/types";
import { describeLink, linksNeedingReview } from "./recommendationLinks";
import { applyRecommendationsToProposed, cashShortfallsOf, reserveStatus, type BlockedUnit, type CashShortfall, type ReserveStatus, type UnresolvedConversion } from "./proposalEngine";
import { normalizeHoldings } from "./normalizationEngine";
import { missingPairs, valuationSummary, type ValuationSummary } from "./valuationTotals";
import { describeImportIssue, importIssues, type ImportIssue } from "./importCompleteness";
import { openCurrencyReviews } from "./recommendationAmounts";
import { describeFreshness, fxFreshness, type FxFreshness } from "./fxPolicy";
import { unreviewedSleeveTerms } from "./strategyProposals";
import { strategiesNeedingReview } from "./allocationBasis";
import { executionProblems } from "./allocationDesk";
import { approvedLegProblems, isExploratory } from "./allocationProposal";
import { keepCurrentProblems, type KeepCurrentProblems } from "./keepCurrent";
import { issuedGroupProblems, mentionsRejection } from "./tradeGroupIntegrity";
import { approvedOutsideProposals, outsideProposalDetail, versionHistory, type VersionMembers } from "./proposalScope";
import { requiredDiscovery, type DiscoveryFacts } from "./clientDiscovery";
import { concentratedPositions } from "./insightEngine";
import type { NormalizedHolding } from "./normalizationEngine";
import type { SecurityClassification } from "@/domain/classification";

export interface ReadinessInputs {
  /** PR 2: the required discovery set for a live workspace (absent on an approved version's frozen inputs: not checked). */
  discovery?: ReturnType<typeof requiredDiscovery>;
  /** Recommendation builder: approved Keep current recommendations, any without a reason, and approved changes beside them. Absent: not checked. */
  keepCurrent?: KeepCurrentProblems;
  client: ClientProfile;
  advisor: AdvisorProfile;
  accounts: Account[];
  holdings: Holding[];
  recommendations: Recommendation[];
  disclosures: Disclosure[];
  unverifiedHoldingsCount: number;
  staleValuationsCount: number;
  marketDataIssuesCount: number;
  insightsReviewedCount: number;
  totalInsightsCount: number;
  // Accounts whose proposed cash goes negative (purchases exceed cash).
  cashShortfalls?: CashShortfall[];
  // Approved recommendations that couldn't be applied for lack of an FX rate.
  unresolvedConversions?: UnresolvedConversion[];
  // Holdings that couldn't be valued in the reporting currency.
  valuation?: ValuationSummary;
  // Imported documents whose rows don't account for the whole document.
  importIssues?: ImportIssue[];
  // Age and confirmation of the exchange rates the calculations use (#26).
  fxFreshness?: FxFreshness;
  /** D2: approved units left out whole, and reserve breaches, in the approved proposal. */
  blockedUnits?: BlockedUnit[];
  reserveBreaches?: ReserveStatus[];
  /** D2: names of the alternatives that hold approved actions, when more than one. */
  approvedAlternatives?: string[];
  /** D2a: approved sleeve purchases whose minimum wasn't supplied and has no recorded advisor review. */
  unreviewedSleeveTerms?: { title: string; manager: string; name: string }[];
  /** #119: approved allocation strategies, and those whose material facts changed since the decision or last re-review. */
  allocationReview?: { approved: number; stale: { title: string; changes: string[] }[] };
  /**
   * #119 (re-review finding 1): approved position changes, and why any can't be carried out as entered
   * (executionProblems over the approved actions in saved order). Absent: not checked.
   */
  execution?: { actions: number; problems: string[] };
  /** #119: approved actions from an allocation proposal, and why any is no longer eligible (approvedLegProblems). */
  allocationLegs?: { checked: number; problems: string[] };
  /** Codex review of 29264cb: approved or shown records that are rejected or in an incomplete trade group (tradeGroupIntegrity). */
  tradeGroups?: string[];
  /** PR 6b: approved or in-PDF records of allocation decisions, and the titles of those that are exploratory. */
  allocationExecutable?: { checked: number; exploratory: string[] };
  /** REPEAT_PROPOSALS.md: why approved actions are outside every proposal (outsideProposalDetail), when any are. */
  outsideProposal?: string;
  /**
   * FINAL_UI_UX_POLISH_PLAN.md 8m: recommendations that are only an approved version's history (versionHistory). They
   * don't count as the working list in approved_recs' detail, so guidance after Prepare the next proposal says to prepare
   * the recommendations, not to approve one. The check's pass or fail is unchanged.
   */
  historyIds?: ReadonlySet<string>;
}

/** Final polish P2: why approved_recs fails, as its detail. */
export const APPROVED_RECS_DETAIL = {
  none: "No recommendations yet",
  noneApproved: "None approved yet",
  notShown: "Approved, but none shown in the client proposal",
} as const;

export function evaluateReadiness(inp: ReadinessInputs): ComplianceCheck[] {
  const checks: ComplianceCheck[] = [];
  checks.push({
    code: "client_profile",
    label: "Client profile complete",
    passed: !!inp.client.fullName && !!inp.client.baseCurrency && !!inp.client.countryOfResidence,
  });
  checks.push({
    code: "advisor_profile",
    label: "Advisor profile complete",
    passed: !!inp.advisor.name && !!inp.advisor.firmName,
  });
  checks.push({
    code: "accounts_present",
    label: "At least one account added",
    passed: inp.accounts.length > 0,
  });
  checks.push({
    code: "holdings_present",
    label: "At least one holding added",
    passed: inp.holdings.length > 0,
  });
  checks.push({
    code: "output_currency",
    label: "Output currency selected",
    passed: !!inp.client.proposalOutputCurrency,
  });
  // PR 2 (decision E5): a personal proposal needs every required discovery item reviewed. Recommended items never block.
  if (inp.discovery) {
    const open = inp.discovery.items.filter((i) => i.issue != null);
    checks.push({
      code: "client_discovery",
      label: "Required discovery reviewed",
      passed: open.length === 0,
      detail: open.length ? `${open.length} required discovery question${open.length === 1 ? "" : "s"} open: ${open.map((i) => i.issue).join(" ")}` : undefined,
    });
  }
  const valuation = inp.valuation;
  checks.push({
    code: "holdings_valued",
    label: "All holdings valued in the reporting currency",
    passed: !valuation || valuation.complete,
    detail:
      valuation && !valuation.complete
        ? `${valuation.net.unvaluedCount} not valued: ${missingPairs(valuation.net, inp.client.proposalOutputCurrency).join(", ")} rate missing`
        : undefined,
  });
  const issues = inp.importIssues ?? [];
  checks.push({
    code: "imports_complete",
    label: "Imported documents fully accounted for",
    passed: issues.length === 0,
    detail: issues.length > 0 ? issues.map(describeImportIssue).join("; ") : undefined,
  });
  checks.push({
    code: "unverified_holdings",
    label: "All holding values confirmed",
    passed: inp.unverifiedHoldingsCount === 0,
    detail: inp.unverifiedHoldingsCount > 0 ? `${inp.unverifiedHoldingsCount} holding value(s) not yet confirmed` : undefined,
  });
  checks.push({
    code: "stale_valuations",
    label: "Out-of-date values reviewed",
    passed: inp.staleValuationsCount === 0,
    detail: inp.staleValuationsCount > 0 ? `${inp.staleValuationsCount} out-of-date value(s) not yet reviewed` : undefined,
  });
  checks.push({
    code: "market_data",
    label: "Placeholder values reviewed",
    passed: inp.marketDataIssuesCount === 0,
    detail: inp.marketDataIssuesCount > 0 ? `${inp.marketDataIssuesCount} placeholder value(s) not yet reviewed` : undefined,
  });
  // Final polish P2: the detail says which case it is, so guidance never asks for an approval before a recommendation
  // exists. The gate is unchanged.
  const recsPassed = inp.recommendations.some((r) => r.approvedByAdvisor && r.includeInPdf);
  const live = inp.recommendations.filter((r) => r.status !== "excluded" && !inp.historyIds?.has(r.id));
  checks.push({
    code: "approved_recs",
    label: "At least one approved recommendation included in PDF",
    passed: recsPassed,
    ...(recsPassed
      ? {}
      : { detail: live.length === 0 ? APPROVED_RECS_DETAIL.none : live.some((r) => r.approvedByAdvisor) ? APPROVED_RECS_DETAIL.notShown : APPROVED_RECS_DETAIL.noneApproved }),
  });
  // Recommendation builder: a Keep current (a portfolio-wide hold) is issued only with the advisor's reason
  // and with no other approved recommendation changing holdings beside it. Listed only when one is approved.
  const keep = inp.keepCurrent;
  if (keep && keep.approved.length > 0) {
    const quote = (r: Recommendation) => `“${r.title.trim() || "Keep current holdings"}”`;
    const problems = [
      ...keep.unreasoned.map((r) => `${quote(r)} has no reason: add why the current holdings are kept on its card in Recommendations`),
      ...(keep.changes.length > 0
        ? [
            `${keep.approved.map(quote).join(", ")} keeps the current holdings, but ${keep.changes.length} other approved recommendation${keep.changes.length === 1 ? " changes" : "s change"} them: ${keep.changes.map(quote).join(", ")}. Unapprove the Keep current or the changes`,
          ]
        : []),
    ];
    checks.push({
      code: "keep_current",
      label: "Keep current holdings has a reason and no approved changes beside it",
      passed: problems.length === 0,
      detail: problems.length > 0 ? problems.join("; ") : undefined,
    });
  }
  // Saved before amounts had their own currency (#24): the old label differs
  // from the currency the amounts were calculated in, and the advisor hasn't
  // said which is meant. Confirming holdings doesn't touch this.
  const reviews = openCurrencyReviews(inp.recommendations);
  checks.push({
    code: "recommendation_currency",
    label: "Recommendation currencies confirmed",
    passed: reviews.length === 0,
    detail:
      reviews.length > 0
        ? reviews.map((r) => `${r.title}: calculated in ${r.currencyReview!.calculatedIn}, saved label ${r.currencyReview!.legacyLabel}`).join("; ")
        : undefined,
  });
  // A recommendation whose holding or account was removed is kept for review
  // (engines/recommendationLinks): what it would do can't be shown, so the
  // final PDF waits until the advisor relinks, rejects or deletes it.
  const orphaned = linksNeedingReview(inp);
  checks.push({
    code: "recommendation_links",
    label: "Recommendations linked to current holdings and accounts",
    passed: orphaned.length === 0,
    detail: orphaned.length > 0 ? `${orphaned.map(describeLink).join("; ")}. Relink, reject or delete it in Recommendations.` : undefined,
  });
  const shortfalls = inp.cashShortfalls ?? [];
  checks.push({
    code: "trades_funded",
    label: "Proposed trades are funded",
    passed: shortfalls.length === 0,
    detail:
      shortfalls.length > 0
        ? shortfalls.map((s) => `${s.accountName} short ${Math.round(s.shortfall).toLocaleString()}`).join("; ")
        : undefined,
  });
  // D2: a linked replacement or proposed-investment purchase is applied whole
  // or not at all, and an account's eligible cash keeps its reserve.
  const blockedUnits = inp.blockedUnits ?? [];
  const breaches = inp.reserveBreaches ?? [];
  const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  checks.push({
    code: "funding_reserves",
    label: "Linked replacements applied whole and cash reserves kept",
    passed: blockedUnits.length === 0 && breaches.length === 0,
    detail:
      blockedUnits.length + breaches.length > 0
        ? [
            ...blockedUnits.map((b) => b.reason),
            ...breaches.map((b) => {
              // A reserve is shown in the currency it was stated in, never one guessed.
              const reserve = b.reserveCurrency ? `${b.reserveCurrency} ${money(b.reserve)}` : `${money(b.reserve)} (currency unknown)`;
              return b.problem === "removed"
                ? `${b.accountName}: its eligible cash ${b.cashHoldingId} was removed; choose its eligible cash again (reserve ${reserve} kept)`
                : b.problem === "not_cash"
                ? `${b.accountName}: its eligible cash ${b.cashHoldingId} is no longer a cash line in this account; choose its eligible cash again (reserve ${reserve} kept)`
                : b.problem === "reserve_currency"
                ? b.reserveCurrency
                  ? `${b.accountName}: its eligible cash ${b.cashHoldingId} is valued in ${b.sourceCurrency}, but its reserve was set in ${b.reserveCurrency}; restate the reserve in ${b.sourceCurrency} (reserve ${reserve} kept, not converted)`
                  : `${b.accountName}: its reserve ${reserve} has no recorded currency; restate it in ${b.sourceCurrency}`
                : b.available == null
                ? `${b.accountName}: eligible cash unknown, so its ${reserve} reserve can't be confirmed`
                : `${b.accountName}: eligible cash ${b.currency} ${money(b.available)} is below its ${reserve} reserve`;
            }),
          ].join("; ")
        : undefined,
  });
  // Codex review of 29264cb (P1, P2): a trade group is issued whole or not at all, and a rejected trade never. Listed only
  // when there is a problem (the store's guard prevents one; an older backup or a direct write can hold it).
  const groupProblems = inp.tradeGroups ?? [];
  if (groupProblems.length > 0) {
    checks.push({
      code: "trade_groups_whole",
      label: "Trade groups approved whole",
      passed: false,
      // REPEAT_PROPOSALS.md: reopening is advised only when a trade was actually rejected.
      detail: mentionsRejection(groupProblems) ? `${groupProblems.join(" ")} Unapprove the group, or reopen the rejected trade and approve the group again.` : groupProblems.join(" "),
    });
  }
  // REPEAT_PROPOSALS.md: an approved action outside every proposal is never issued beside the proposal being approved
  // (the preview and Claude's share don't apply it). Listed only when one is, as one sentence with the way out.
  if (inp.outsideProposal) {
    checks.push({ code: "approved_in_proposal", label: "Approved recommendations are all in the proposal", passed: false, detail: inp.outsideProposal });
  }
  const mixed = inp.approvedAlternatives ?? [];
  checks.push({
    code: "approved_alternative",
    label: "Approved actions come from one alternative",
    passed: mixed.length <= 1,
    detail: mixed.length > 1 ? `Approved actions are in ${mixed.join(", ")}. Approve one alternative's actions for the PDF.` : undefined,
  });
  // D2a: an unsupplied strategy minimum is reviewed by the advisor before the
  // final PDF; the review is recorded as such, never as verified eligibility.
  // #119 (re-review finding 1): the approved actions, replayed in saved order by the shared evaluator, must each be
  // what it applies: a sale beyond the position at that point (say, one that only fitted beside an unapproved
  // purchase) is refused here, so a version and the final PDF (both routes) never present it as done.
  if (inp.execution && inp.execution.actions > 0) {
    checks.push({
      code: "actions_executable",
      label: "Approved actions can be carried out as entered",
      passed: inp.execution.problems.length === 0,
      detail: inp.execution.problems.length > 0 ? `${inp.execution.problems.join(" ")} Change or unapprove that action, or approve the action it depends on.` : undefined,
    });
  }
  // #119: approved actions from an allocation proposal stay eligible against the facts being issued (retained,
  // locked up, restricted, closed out or out of scope since). Re-reviewing the strategy doesn't clear this.
  if (inp.allocationLegs && inp.allocationLegs.checked > 0) {
    checks.push({
      code: "allocation_eligible",
      label: "Allocation actions still eligible",
      passed: inp.allocationLegs.problems.length === 0,
      detail:
        inp.allocationLegs.problems.length > 0
          ? `${inp.allocationLegs.problems.join(" ")} Unapprove or remove that action (a linked group as a whole), or correct what's recorded and review it again.`
          : undefined,
    });
  }
  // PR 6b: an exploratory decision (Claude marked it incomplete, or Stratovell couldn't evaluate it) is never part of
  // a complete executable proposal, however its records came to be approved (for example, from an older backup).
  if (inp.allocationExecutable && inp.allocationExecutable.checked > 0) {
    const x = inp.allocationExecutable.exploratory;
    checks.push({
      code: "allocation_executable",
      label: "Allocation proposals executable",
      passed: x.length === 0,
      detail:
        x.length > 0
          ? `${x.map((t) => `"${t}"`).join(", ")} ${x.length === 1 ? "is" : "are"} exploratory, so ${x.length === 1 ? "it" : "they"} can't be approved or issued. Unapprove ${x.length === 1 ? "it" : "them"} and prepare a new allocation proposal on complete facts.`
          : undefined,
    });
  }
  // #119 (review finding 4): an approved allocation strategy is current only while the facts it was decided on
  // (its scope, the reviewed brief, its holdings and values, the rates) are; otherwise the advisor re-reviews it.
  if (inp.allocationReview && inp.allocationReview.approved > 0) {
    const stale = inp.allocationReview.stale;
    checks.push({
      code: "allocation_current",
      label: "Allocation strategies reviewed against current facts",
      passed: stale.length === 0,
      detail:
        stale.length > 0
          ? `${stale.map((s) => `"${s.title}": ${s.changes.join(", ")} changed since it was decided`).join("; ")}. Re-review it on the Proposal screen (with a note), or prepare a new allocation proposal.`
          : undefined,
    });
  }
  const terms = inp.unreviewedSleeveTerms ?? [];
  checks.push({
    code: "strategy_terms",
    label: "Strategy minimums supplied or reviewed",
    passed: terms.length === 0,
    detail:
      terms.length > 0
        ? `${terms.map((t) => `${t.manager} — ${t.name}`).join("; ")}: minimum not supplied. Record the advisor's review on the sleeve in the Allocation desk.`
        : undefined,
  });
  const unresolved = inp.unresolvedConversions ?? [];
  if (inp.fxFreshness) {
    checks.push({
      code: "fx_current",
      label: "Exchange rates current",
      passed: inp.fxFreshness.current,
      detail: describeFreshness(inp.fxFreshness),
    });
  }
  checks.push({
    code: "fx_available",
    label: "Exchange rates available for proposed trades",
    passed: unresolved.length === 0,
    detail:
      unresolved.length > 0
        ? [...new Set(unresolved.map((u) => `${u.currency}/${u.reportingCurrency}`))].join(", ") + " rate missing"
        : undefined,
  });
  checks.push({
    code: "disclosures_included",
    label: "Required disclosures included",
    passed: inp.disclosures.length > 0,
  });
  return checks;
}

export function readinessOk(checks: ComplianceCheck[]): boolean {
  return checks.every((c) => c.passed);
}

// --- Workspace-level readiness --------------------------------------------
// One place that derives the counts above from the workspace, so the
// dashboard, Proposal Builder, PDF Preview, the Copilot and the PDF API all
// agree on what blocks a final PDF.

export type ReviewReason = "unverified" | "stale" | "mock";

export interface HoldingNeedingReview {
  holding: Holding;
  reasons: ReviewReason[];
}

// A holding the advisor has looked at (reviewed, approved, locked or
// rejected) no longer blocks the PDF for staleness or mock pricing: the
// checklist asks for those to be *reviewed*, not eliminated.
function isReviewed(h: Holding): boolean {
  return h.advisorVerification !== "unverified";
}

export function holdingsNeedingReview(holdings: Holding[]): HoldingNeedingReview[] {
  const out: HoldingNeedingReview[] = [];
  for (const h of holdings) {
    if (isReviewed(h)) continue;
    const reasons: ReviewReason[] = ["unverified"];
    if (h.priceFreshness === "stale") reasons.push("stale");
    if (h.valuationSource.kind === "mock") reasons.push("mock");
    out.push({ holding: h, reasons });
  }
  return out;
}

/**
 * PR 2: the portfolio facts discovery's conditions read (concentrated positions, by the Insights rule). Final usability
 * task 1: with the engagement's classification records, as every surface passes them.
 */
export function discoveryFactsOfNormalized(holdings: NormalizedHolding[], classifications: readonly SecurityClassification[] = []): DiscoveryFacts {
  return { concentratedPositions: concentratedPositions(holdings, classifications).map(({ key, label, pct }) => ({ key, label, pct })) };
}

export function discoveryFactsOf(holdings: Holding[], fxRates: FxRate[], reportingCurrency: string, classifications: readonly SecurityClassification[] = []): DiscoveryFacts {
  return discoveryFactsOfNormalized(normalizeHoldings(holdings, fxRates, reportingCurrency), classifications);
}

export interface WorkspaceReadinessInputs {
  client: ClientProfile;
  advisor: AdvisorProfile;
  accounts: Account[];
  holdings: Holding[];
  recommendations: Recommendation[];
  disclosures: Disclosure[];
  /** Rates used to express proposed trades in each holding's own currency. */
  fxRates: FxRate[];
  /** Imported documents, to check each import accounted for its whole document. */
  sourceDocuments: SourceDocument[];
  /** The advisor's confirmation of stale rates in use, if any (#26). */
  fxConfirmation?: FxConfirmation | null;
  /** The clock for rate age and confirmation expiry; the server's own when omitted. */
  now?: Date;
  /** D2: the working draft and the other alternatives, to tell whether approvals mix them. */
  drafts?: WorkingDraft[];
  /** #119: an approved version's frozen inputs (its approval reviewed what it froze; see strategyChanges). */
  frozenVersion?: boolean;
  /**
   * Codex review of 7a98738 (P1): the workspace's security classifications, for the client's restricted categories on an
   * approved purchase. Without them, asset-class and security-type restrictions still apply from the holding.
   */
  classifications?: readonly SecurityClassification[];
  /**
   * Final usability task 1: a shared copy's own discovery facts (the browser's household-wide concentrated positions),
   * passed only by Claude's tools on a connector share; every other caller recomputes them from the holdings.
   */
  discoveryFacts?: DiscoveryFacts;
  /** REPEAT_PROPOSALS.md: the approved versions, only to name the version an action outside every proposal comes from. */
  versions?: readonly VersionMembers[];
}

export function evaluateWorkspaceReadiness(ws: WorkspaceReadinessInputs): ComplianceCheck[] {
  const fx = { reportingCurrency: ws.client.proposalOutputCurrency, rates: ws.fxRates };
  // Value the holdings here, from their amounts and the current rates, rather
  // than trusting any reporting value they arrive with: the UI, the PDF route
  // and the Copilot then all gate on the same valuation.
  const holdings = normalizeHoldings(ws.holdings, ws.fxRates, fx.reportingCurrency);
  const pending = holdingsNeedingReview(holdings);
  // REPEAT_PROPOSALS.md: an approved version's actions left outside every proposal fail one check of their own, and every
  // other check judges the proposal being approved without them (as the preview and Claude's share do).
  const outside = approvedOutsideProposals(ws.recommendations, ws.drafts, ws.versions) ?? [];
  const outsideIds = new Set(outside.map((r) => r.id));
  const recommendations = outside.length ? ws.recommendations.map((r) => (outsideIds.has(r.id) ? { ...r, approvedByAdvisor: false, includeInPdf: false } : r)) : ws.recommendations;
  const approved = recommendations.filter((r) => r.approvedByAdvisor);
  const proposed = applyRecommendationsToProposed(holdings, approved, ws.accounts, fx);
  const approvedIds = new Set(approved.map((r) => r.id));
  const approvedAlternatives = (ws.drafts ?? []).filter((d) => d.memberIds.some((id) => approvedIds.has(id))).map((d) => d.name);
  return evaluateReadiness({
    // PR 2: the live workspace's required discovery; an approved version keeps what it was approved with.
    discovery: ws.frozenVersion ? undefined : requiredDiscovery(ws.client, ws.discoveryFacts ?? discoveryFactsOfNormalized(holdings, ws.classifications)),
    // An action that would take an investment below zero is reported by the executability check instead.
    blockedUnits: proposed.blocked.filter((b) => b.cause !== "below_zero"),
    reserveBreaches: reserveStatus(proposed.holdings, ws.accounts).filter((r) => r.breached),
    approvedAlternatives,
    unreviewedSleeveTerms: unreviewedSleeveTerms(approved),
    allocationReview: {
      approved: approved.filter((r) => r.allocationStrategy).length,
      stale: strategiesNeedingReview({ client: ws.client, accounts: ws.accounts, holdings: ws.holdings, fxRates: ws.fxRates, reportingCurrency: fx.reportingCurrency, recommendations: recommendations, drafts: ws.drafts ?? [] }, { frozen: ws.frozenVersion }),
    },
    execution: {
      actions: approved.filter((r) => r.relatedHoldingId).length,
      problems: executionProblems({ holdings, accounts: ws.accounts, fx, actions: approved }),
    },
    allocationLegs: approvedLegProblems({ holdings, accounts: ws.accounts, client: ws.client, fx, recommendations: recommendations, drafts: ws.drafts ?? [], classifications: ws.frozenVersion ? null : (ws.classifications ?? []) }),
    allocationExecutable: (() => {
      const issued = recommendations.filter((r) => (r.approvedByAdvisor || r.includeInPdf) && (r.allocationStrategy || r.allocationLeg));
      return { checked: issued.length, exploratory: [...new Set(issued.filter((r) => isExploratory(r, recommendations, ws.client)).map((r) => r.title))] };
    })(),
    cashShortfalls: cashShortfallsOf(proposed.holdings, ws.accounts, fx),
    keepCurrent: keepCurrentProblems({ holdings, accounts: ws.accounts, recommendations: recommendations, fx }),
    tradeGroups: issuedGroupProblems(recommendations, ws.drafts),
    unresolvedConversions: proposed.unresolved,
    valuation: valuationSummary(holdings),
    importIssues: importIssues(ws.sourceDocuments ?? [], ws.holdings),
    fxFreshness: fxFreshness({
      holdings: ws.holdings,
      accounts: ws.accounts,
      recommendations: recommendations,
      fxRates: ws.fxRates,
      reportingCurrency: fx.reportingCurrency,
      confirmation: ws.fxConfirmation ?? null,
      now: ws.now ?? new Date(),
    }),
    ...ws,
    recommendations,
    outsideProposal: outside.length ? outsideProposalDetail(outside, ws.versions) : undefined,
    historyIds: versionHistory(recommendations, ws.drafts, ws.versions?.map((v) => ({ ...v, approvedAt: "" }))).ids,
    holdings,
    disclosures: ws.disclosures.filter((d) => d.required),
    unverifiedHoldingsCount: pending.length,
    staleValuationsCount: pending.filter((p) => p.reasons.includes("stale")).length,
    marketDataIssuesCount: pending.filter((p) => p.reasons.includes("mock")).length,
    insightsReviewedCount: 0,
    totalInsightsCount: 0,
  });
}
