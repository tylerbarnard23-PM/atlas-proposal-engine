import type { Account, AllocationStrategy, AssetClass, ClassWeight, ClientProfile, CoreDiscoveryQuestionId, CurrencyCode, DiscoveryQuestionId, Recommendation, WorkingDraft } from "@/domain/types";
import { ASSET_CLASS_LABELS } from "@/domain/assetTaxonomy";
import type { NormalizedHolding } from "./normalizationEngine";
import type { FxContext } from "./proposalEngine";
import { reportingValue } from "./valuationTotals";
import { candidateProblems, evaluateDesk, EXPLICIT_SALE, positionEditRecommendation, PURCHASE_TYPES, scopeAccountIds, scopeCandidates, type DeskResult } from "./allocationDesk";
import { strategyAlternative } from "./allocationBasis";
import { draftedInAllocationTask } from "./recommendationOrigin";
import { applyWithActionRecord } from "./proposalEngine";
import { contentHash } from "./snapshotRecord";
import { conflictsOf, missingDetailsOf, QUESTIONS, questionLabel, questionStatus } from "./clientDiscovery";
export { weightProblems, strategyRecordProblems } from "./allocationBasis";

// #119 — Prepare allocation proposal. Stratovell AI returns one structured
// decision for the active alternative's investment scope: propose a mix,
// maintain the current mix (a justified hold), or ask a specific question.
// This module only reads. It checks the decision (brief readiness, weights,
// each leg's eligibility) and builds implementation legs as ordinary position
// edits on holdings already owned; every figure comes from the shared desk
// evaluator (evaluateDesk / candidateProblems), so the Copilot tool, the
// page's live selection and the PDF agree. The AI's weights are its judgment:
// never written to the advisor's desk targets, never presented as achieved.

export type AllocationOutcome = "propose" | "maintain" | "ask";

/** What the workspace offers the decision: the active alternative, its holdings (normalized at current rates) and the client. */
export interface ProposalInputs {
  holdings: NormalizedHolding[];
  accounts: Account[];
  recommendations: Recommendation[];
  draft: WorkingDraft;
  fx: FxContext;
  client: ClientProfile;
}

/** A decision's implementation group, as the AI returned it: legs on holdings already owned, in one account. */
export interface GroupInput {
  title: string;
  rationale: string;
  legs: { holdingId: string; change: "reduce" | "increase"; amount: number }[];
}

export interface DecisionInput {
  outcome: AllocationOutcome;
  headline: string;
  rationale: string;
  objectiveRefs: CoreDiscoveryQuestionId[];
  proposedWeights?: ClassWeight[];
  alternative?: { summary: string; weights?: ClassWeight[] };
  question?: { text: string; decides: string };
  groups?: GroupInput[];
}

// PR 6a (EVIDENCE_BASED_PROPOSALS.md 8.2, the owner's 14 December decision): one decision carries at most 12 groups,
// 6 legs per group and 40 legs in total, plus its strategy record; a request carries at most 5 one-off drafts besides.
// Over any limit the whole decision is refused, the limit named; nothing is truncated. Tool descriptions read these.
export const MAX_GROUPS = 12;
export const MAX_LEGS_PER_GROUP = 6;
export const MAX_DECISION_LEGS = 40;
export const MAX_ONE_OFF_DRAFTS = 5;
const label = (c: AssetClass) => ASSET_CLASS_LABELS[c] ?? c;
// "+ 0" turns a negative zero into zero, so a $0 change is never shown as "-$0.00".
const round1 = (n: number) => Math.round(n * 10) / 10 + 0;
const cents = (n: number) => Math.round(n * 100) / 100 + 0;

// ---------------------------------------------------------------------------
// Brief readiness
// ---------------------------------------------------------------------------

/**
 * The questions whose answers can reverse any allocation decision (the owner's
 * materiality rule): objectives, time horizon, willingness and ability to take
 * losses, and planned spending. Restrictions and securities to retain decide
 * whether a particular purchase or sale is eligible (see legProblem); the rest
 * stay visibly unknown unless they matter (an unanswered income need is a
 * missing detail when income is an objective).
 */
export const MATERIAL_QUESTIONS: DiscoveryQuestionId[] = ["objectives", "timeHorizon", "lossWillingness", "lossAbility", "liquidity"];

const statusIssue = (c: ClientProfile, id: DiscoveryQuestionId): string | null => {
  // #123: an answer withheld from a Use in Claude share until reviewed is unknown here, and said so.
  if (c.discovery?.withheldFromShare?.includes(id)) return `${questionLabel(id)}: recorded in Stratovell but not reviewed (or changed since review), so withheld from this share.`;
  const s = questionStatus(c, id);
  if (s === "not_discussed") return `${questionLabel(id)}: not discussed.`;
  if (s === "recorded") return `${questionLabel(id)}: recorded but not reviewed by the advisor.`;
  if (s === "review_stale") return `${questionLabel(id)}: changed since the advisor's review.`;
  return null;
};

/**
 * Whether the client brief supports a personalized mix (or a justified hold):
 * the material questions answered and reviewed, with no conflict or missing
 * detail. Otherwise the decision must be one specific question. Other
 * questions not reviewed are returned as `unknowns`: shown, never assumed.
 */
export function briefReadiness(c: ClientProfile): { ready: boolean; issues: string[]; unknowns: string[] } {
  const issues: string[] = [];
  for (const id of MATERIAL_QUESTIONS) {
    const x = statusIssue(c, id);
    if (x) issues.push(x);
  }
  for (const x of conflictsOf(c)) issues.push(`Possible conflict: ${x}`);
  for (const x of missingDetailsOf(c)) issues.push(`Missing detail: ${x}`);
  const unknowns = QUESTIONS.filter((q) => !MATERIAL_QUESTIONS.includes(q.id))
    .map((q) => statusIssue(c, q.id))
    .filter((x): x is string => x != null);
  return { ready: issues.length === 0, issues, unknowns };
}

// ---------------------------------------------------------------------------
// The scope's recorded mix
// ---------------------------------------------------------------------------

/** The active alternative through the shared evaluator (its draft view), optionally with extra actions added last. */
export function deskWith(inp: ProposalInputs, extra: Recommendation[] = []): DeskResult {
  const ids = new Set(extra.map((r) => r.id));
  return evaluateDesk({
    holdings: inp.holdings,
    accounts: inp.accounts,
    recommendations: [...inp.recommendations.filter((r) => !ids.has(r.id)), ...extra],
    draft: { ...inp.draft, memberIds: [...inp.draft.memberIds.filter((x) => !ids.has(x)), ...ids] },
    fx: inp.fx,
    view: "draft",
  });
}

/** Weights of the recorded holdings in scope (the evaluator's current column), largest first. Exact: round only for display. */
export function recordedWeights(desk: DeskResult): ClassWeight[] {
  return desk.rows.filter((r) => r.current > 0.005 && r.currentPct != null).map((r) => ({ assetClass: r.assetClass, pct: r.currentPct! }));
}

/** In-scope holdings the decision can't value or classify: listed, never normalized away. */
export function scopeExceptions(inp: ProposalInputs, desk: DeskResult) {
  const inScope = new Set(desk.scope.accountIds);
  return {
    unvalued: desk.unvalued,
    unclassified: inp.holdings.filter((h) => inScope.has(h.accountId) && !h.isLiability && h.assetClass === "custom").map((h) => ({ id: h.id, name: h.assetName })),
  };
}

// ---------------------------------------------------------------------------
// Implementation groups
// ---------------------------------------------------------------------------

const norm = (s: string) => s.trim().toLowerCase();
const namedIn = (h: NormalizedHolding, list: string[]) => {
  const names = new Set(list.map(norm).filter(Boolean));
  return names.has(norm(h.assetName)) || (!!h.identifier?.value && names.has(norm(h.identifier.value)));
};
const reviewed = (c: ClientProfile, q: DiscoveryQuestionId) => questionStatus(c, q) === "reviewed";

/**
 * Why one leg can't be used, or null. Only holdings already owned, in scope and
 * valued; restrictions are checked in the trade's direction (finding 2): a
 * retained, locked-up or illiquid holding, or one with recorded restrictions,
 * can't fund a sale; a restricted security or recorded restrictions block a
 * purchase. Where eligibility is unclear the reason says what to confirm.
 */
/**
 * PR 6b: what Stratovell can't evaluate for a leg, or null: an unidentified security (no such holding), one with no
 * usable value in the reporting currency (unvalued), or one whose value the advisor hasn't confirmed (unreviewed). A
 * group with such a leg makes its decision exploratory. Eligibility (retain, restricted, lock-up, funding) is an
 * evaluated result, not this.
 */
export function legUnevaluable(inp: Pick<ProposalInputs, "holdings" | "fx">, leg: GroupInput["legs"][number]): string | null {
  const h = inp.holdings.find((x) => x.id === leg.holdingId);
  if (!h) return `No holding ${leg.holdingId}: Stratovell can't identify it.`;
  if (h.assetClass !== "cash" && reportingValue(h) == null) return `${h.assetName} has no usable value in ${inp.fx.reportingCurrency}.`;
  if (h.advisorVerification === "unverified") return `${h.assetName}'s value isn't confirmed by the advisor yet.`;
  return null;
}

/** PR 6b: whether a record belongs to an exploratory decision (its strategy, or one of its legs). */
export const isExploratory = (r: Pick<Recommendation, "allocationStrategy" | "allocationLeg">) => !!r.allocationStrategy?.exploratory || r.allocationLeg?.exploratory === true;

export function legProblem(inp: Pick<ProposalInputs, "holdings" | "client" | "fx">, desk: { scope: Pick<DeskResult["scope"], "accountIds"> }, leg: GroupInput["legs"][number]): string | null {
  const h = inp.holdings.find((x) => x.id === leg.holdingId);
  if (!h) return `No holding ${leg.holdingId}: this version implements with holdings already owned; a new security isn't proposed.`;
  if (!desk.scope.accountIds.includes(h.accountId)) return `${h.assetName} is outside the selected investment scope.`;
  if (h.isLiability || h.assetClass === "liability") return `${h.assetName} is a liability.`;
  if (h.assetClass === "cash") return `${h.assetName} is cash: cash moves only as the other legs' offset.`;
  if (reportingValue(h) == null) return `${h.assetName} has no usable value in ${inp.fx.reportingCurrency}.`;
  // Re-review finding 5: "already owned" means owned now. Zero units, or nothing left of its value, is a closed-out
  // line, not a holding to buy into. A valued holding whose units were never recorded is still owned.
  const noUnits = h.quantity != null && h.quantity <= 0;
  const noValue = !((reportingValue(h) ?? 0) > 0.005);
  if (noUnits || noValue)
    return `${h.assetName} isn't held any more (${[noUnits ? "zero units" : "", noValue ? "zero value" : ""].filter(Boolean).join(", ")}): this version implements with holdings already owned; a new position isn't proposed.`;
  if (!Number.isFinite(leg.amount) || leg.amount <= 0) return `The amount for ${h.assetName} must be positive.`;
  const restriction = h.restrictions?.trim();
  const c = inp.client;
  if (leg.change === "reduce") {
    if (namedIn(h, c.discovery?.securitiesToRetain ?? [])) return `${h.assetName} is a security the client wants to retain, so it can't fund a sale.`;
    if (h.liquidity === "lockup" || h.liquidity === "illiquid")
      return `${h.assetName} is recorded as ${h.liquidity === "lockup" ? "a lock-up" : "illiquid"}${restriction ? ` ("${restriction}")` : ""}, so it can't fund a sale now. Confirm with the client and custodian when it can be sold before using it.`;
    if (restriction) return `${h.assetName} has recorded restrictions ("${restriction}"): confirm it can be sold now before using it to fund this.`;
    if (!reviewed(c, "securitiesToRetain")) return `Securities to retain weren't reviewed with the client: confirm ${h.assetName} may be sold before using it.`;
  } else {
    if (namedIn(h, c.restrictedSecurities ?? [])) return `${h.assetName} is a restricted investment for this client, so it can't be bought.`;
    if (restriction) return `${h.assetName} has recorded restrictions ("${restriction}"): confirm it can be bought before using it here.`;
    if (h.liquidity === "lockup" || h.liquidity === "illiquid") return `${h.assetName} is recorded as ${h.liquidity === "lockup" ? "a lock-up" : "illiquid"}: confirm it accepts new investment before using it here.`;
    if (!reviewed(c, "restrictedInvestments")) return `Restricted investments weren't reviewed with the client: confirm ${h.assetName} may be bought before using it.`;
  }
  return null;
}

/** A group's legs as recommendations: ordinary position edits; a group of two or more legs is one linked unit (applied whole or not at all). */
export function groupLegs(inp: ProposalInputs, group: GroupInput, ids: { group: string; leg: (i: number) => string }, now: string): Recommendation[] {
  const linked = group.legs.length > 1 ? { groupId: ids.group, legs: group.legs.length } : undefined;
  return group.legs.map((leg, i) => {
    const h = inp.holdings.find((x) => x.id === leg.holdingId)!;
    const rec = positionEditRecommendation({ holding: h, kind: leg.change, amount: cents(leg.amount), reportingCurrency: inp.fx.reportingCurrency, id: ids.leg(i), now });
    return { ...rec, rationale: group.rationale, ...(linked ? { linked } : {}), allocationLeg: { groupId: ids.group } };
  });
}

/** The ID of a group's i-th action, deterministic for one decision. */
export const legIdOf = (groupId: string, i: number) => `rec_ai_${contentHash({ gid: groupId, i })}`;

/**
 * Which recommendations implement an allocation proposal, with their group: marked ones, and records saved before the
 * marker, recognised from a strategy's groups (a linked group's actions, or a one-action group's deterministic ID).
 */
export function allocationLegGroups(recommendations: Recommendation[]): Map<string, string> {
  const groups = new Set(recommendations.flatMap((r) => r.allocationStrategy?.groupIds ?? []));
  const singles = new Map([...groups].map((g) => [legIdOf(g, 0), g] as const));
  const out = new Map<string, string>();
  for (const r of recommendations) {
    if (r.allocationStrategy) continue;
    const group = r.allocationLeg?.groupId ?? (r.linked && groups.has(r.linked.groupId) ? r.linked.groupId : singles.get(r.id));
    if (group) out.set(r.id, group);
  }
  return out;
}

/**
 * Why approved allocation actions are no longer eligible against these facts, or none: the rule applied when they were
 * proposed (legProblem: in scope, owned, not retained, locked up or restricted, reviewed), in the direction the
 * evaluator applies each one. A re-review of the strategy doesn't change this. An action counts as an allocation
 * action by its marker, by a strategy's groups, or by its saved task provenance (draftedInAllocationTask), which
 * still holds when no strategy record is beside it. Actions an advisor wrote themselves aren't judged here.
 */
export function approvedLegProblems(input: {
  holdings: NormalizedHolding[];
  accounts: Account[];
  client: ClientProfile;
  fx: FxContext;
  recommendations: Recommendation[];
  drafts: WorkingDraft[];
}): { checked: number; problems: string[] } {
  const legs = allocationLegGroups(input.recommendations);
  const approved = input.recommendations.filter((r) => r.approvedByAdvisor);
  // A leg whose holding is gone is already reported as an unresolved link.
  const allocationAction = (r: Recommendation) => !r.allocationStrategy && (legs.has(r.id) || draftedInAllocationTask(r));
  const checked = approved.filter((r) => allocationAction(r) && input.holdings.some((h) => h.id === r.relatedHoldingId));
  if (checked.length === 0) return { checked: 0, problems: [] };
  const run = applyWithActionRecord(input.holdings, approved, input.accounts, input.fx);
  const problems = checked.flatMap((r) => {
    const done = run.applied.find((x) => x.recommendationId === r.id);
    const moved = done ? done.after - done.before : 0;
    // As applied; one left unapplied, or with nothing to move, is judged as what it says it does.
    const change = moved < -0.005 ? "reduce" : moved > 0.005 ? "increase" : EXPLICIT_SALE.has(r.type) ? "reduce" : PURCHASE_TYPES.has(r.type) ? "increase" : null;
    if (!change) return [];
    const alternative = strategyAlternative(r.id, input.drafts);
    const accountIds = alternative ? scopeAccountIds(input.accounts, alternative) : scopeCandidates(input.accounts).map((a) => a.id);
    const problem = legProblem(input, { scope: { accountIds } }, { holdingId: r.relatedHoldingId!, change, amount: 1 });
    return problem ? [problem] : [];
  });
  return { checked: checked.length, problems: [...new Set(problems)] };
}

export interface GroupCheck {
  /** Why it can't be implemented (leg eligibility, one account, or the evaluator), or null. */
  problem: string | null;
}

/** A group on its own in the active alternative: its legs' eligibility, one account, then the evaluator's gate. */
export function checkGroup(inp: ProposalInputs, desk: DeskResult, group: GroupInput, legs: Recommendation[] | null): GroupCheck {
  if (group.legs.length === 0) return { problem: "The group has no actions." };
  for (const leg of group.legs) {
    const p = legProblem(inp, desk, leg);
    if (p) return { problem: p };
  }
  const accounts = new Set(group.legs.map((l) => inp.holdings.find((h) => h.id === l.holdingId)!.accountId));
  if (accounts.size > 1) return { problem: "A group's actions must be in one account (its sale funds its purchase there)." };
  if (!legs) return { problem: "The group couldn't be built." };
  const problems = candidateProblems({ holdings: inp.holdings, accounts: inp.accounts, recommendations: inp.recommendations, draft: inp.draft, candidates: legs, fx: inp.fx });
  return { problem: problems.length ? problems.join(" ") : null };
}

// ---------------------------------------------------------------------------
// What a selection produces
// ---------------------------------------------------------------------------

export interface MixRow {
  assetClass: AssetClass;
  label: string;
  /** Recorded holdings in scope. */
  currentPct: number;
  currentAmount: number;
  /** The AI's proposed weight (judgment), or null when there is none. */
  proposedPct: number | null;
  /** Proposed minus recorded (the proposal's change), in percentage points and in money of the recorded scope; null without a proposal. */
  changePts: number | null;
  changeAmount: number | null;
  /** The evaluator's result for the active alternative with the selected actions. */
  resultPct: number;
  resultAmount: number;
  /** Proposed minus result, in percentage points of the result's scope; null without a proposal. */
  gapPts: number | null;
  gapAmount: number | null;
  /** The class needs more than it gets and no existing, eligible holding in scope could take it: a new security would be needed. */
  noEligibleCandidate: boolean;
}

export interface SelectionResult {
  rows: MixRow[];
  totals: { current: number; result: number };
  /** Why the selection can't all be applied together (spending the same cash twice, a shortfall, a reserve, a blocked unit). */
  problems: string[];
  /** Actions already in the alternative before the selection (their effect is in the result too). */
  existingActions: number;
}

/** Existing in-scope holdings of a class that could take a purchase (valued, not restricted, not cash or a liability). */
export function eligibleBuyers(inp: ProposalInputs, desk: DeskResult, c: AssetClass) {
  return inp.holdings.filter((h) => h.assetClass === c && legProblem(inp, desk, { holdingId: h.id, change: "increase", amount: 1 }) == null);
}

/** The mix the active alternative reaches with `legs` added, beside the recorded mix and the AI's proposal, with the gap per class. */
export function evaluateSelection(inp: ProposalInputs, legs: Recommendation[], proposed: ClassWeight[] | null): SelectionResult {
  const before = deskWith(inp);
  const after = deskWith(inp, legs);
  const problems = legs.length ? candidateProblems({ holdings: inp.holdings, accounts: inp.accounts, recommendations: inp.recommendations, draft: inp.draft, candidates: legs, fx: inp.fx }) : [];
  const proposedBy = new Map((proposed ?? []).map((w) => [w.assetClass, w.pct] as const));
  const classes = new Set<AssetClass>([...before.rows.map((r) => r.assetClass), ...after.rows.map((r) => r.assetClass), ...proposedBy.keys()]);
  const pct = (v: number, t: number) => (t > 0 ? (v / t) * 100 : 0);
  const rows: MixRow[] = [...classes].map((c) => {
    const b = before.rows.find((r) => r.assetClass === c);
    const a = after.rows.find((r) => r.assetClass === c);
    const currentAmount = b?.current ?? 0;
    const resultAmount = a?.proposed ?? 0;
    const resultPct = pct(resultAmount, after.totals.proposed);
    const p = proposed ? proposedBy.get(c) ?? 0 : null;
    const gapPts = p == null ? null : p - resultPct;
    const needsMore = gapPts != null && gapPts > 0.05 && c !== "cash";
    const currentPct = pct(currentAmount, before.totals.current);
    return {
      assetClass: c,
      label: label(c),
      currentPct: round1(currentPct),
      currentAmount: cents(currentAmount),
      proposedPct: p,
      changePts: p == null ? null : round1(p - currentPct),
      changeAmount: p == null ? null : cents(((p - currentPct) / 100) * before.totals.current),
      resultPct: round1(resultPct),
      resultAmount: cents(resultAmount),
      gapPts: gapPts == null ? null : round1(gapPts),
      gapAmount: gapPts == null ? null : cents((gapPts / 100) * after.totals.proposed),
      noEligibleCandidate: needsMore && eligibleBuyers(inp, before, c).length === 0,
    };
  });
  rows.sort((x, y) => y.currentAmount - x.currentAmount || (y.proposedPct ?? 0) - (x.proposedPct ?? 0) || x.label.localeCompare(y.label));
  return { rows, totals: { current: cents(before.totals.current), result: cents(after.totals.proposed) }, problems, existingActions: before.actions.length };
}

// ---------------------------------------------------------------------------
// The strategy record
// ---------------------------------------------------------------------------

/** The advisory record of the decision (no position change): a "rebalance" for a proposed mix, a "hold" for maintaining it. */
export function strategyRecommendation(input: {
  id: string;
  decision: DecisionInput & { outcome: "propose" | "maintain" };
  currentWeights: ClassWeight[];
  groupIds: string[];
  basis: AllocationStrategy["basis"];
  clientBasis: NonNullable<AllocationStrategy["clientBasis"]>;
  /** PR 5c: what Claude cited (v2 decisions only). */
  citations?: AllocationStrategy["citations"];
  /** PR 6b: set when the decision is exploratory. */
  exploratory?: AllocationStrategy["exploratory"];
  now: string;
}): Recommendation {
  const { decision: d } = input;
  const proposedWeights = d.outcome === "maintain" ? input.currentWeights : d.proposedWeights ?? [];
  return {
    id: input.id,
    title: d.headline,
    type: d.outcome === "maintain" ? "hold" : "rebalance",
    currency: input.basis.reportingCurrency,
    rationale: d.rationale,
    priority: "medium",
    status: "draft",
    includeInPdf: false,
    approvedByAdvisor: false,
    allocationStrategy: {
      outcome: d.outcome,
      proposedWeights,
      currentWeights: input.currentWeights,
      objectiveRefs: d.objectiveRefs,
      clientBasis: input.clientBasis,
      ...(d.alternative ? { alternative: d.alternative } : {}),
      groupIds: input.groupIds,
      basis: input.basis,
      ...(input.citations ? { citations: input.citations } : {}),
      ...(input.exploratory ? { exploratory: input.exploratory } : {}),
    },
    createdAt: input.now,
    updatedAt: input.now,
  };
}

/**
 * An approved strategy beside what the approved actions achieve: the weights
 * when proposed, the AI's proposed weights, the result (the evaluator's rows
 * for the version) and what is not implemented. Never a target shown as a result.
 */
export function strategyResultRows(strategy: AllocationStrategy, result: { assetClass: AssetClass; proposedPct: number | null }[]) {
  const classes = new Set<AssetClass>([...strategy.currentWeights.map((w) => w.assetClass), ...strategy.proposedWeights.map((w) => w.assetClass), ...result.filter((r) => (r.proposedPct ?? 0) > 0.005).map((r) => r.assetClass)]);
  return [...classes]
    .map((c) => {
      const proposed = strategy.proposedWeights.find((w) => w.assetClass === c)?.pct ?? 0;
      const achieved = result.find((r) => r.assetClass === c)?.proposedPct ?? 0;
      const gap = round1(proposed - achieved);
      return { assetClass: c, label: label(c), whenProposed: strategy.currentWeights.find((w) => w.assetClass === c)?.pct ?? 0, proposed, result: round1(achieved), notImplementedPts: Math.abs(gap) < 0.05 ? 0 : gap };
    })
    .sort((a, b) => b.whenProposed - a.whenProposed || b.proposed - a.proposed);
}

/** The reporting currency label for amounts. */
export const money = (n: number, ccy: CurrencyCode) => `${ccy} ${n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
