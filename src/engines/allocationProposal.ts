import type { Account, AllocationStrategy, ApprovedListEntry, ApprovedSecurity, AssetClass, AssetType, CandidateIdentifierRef, CandidateRecord, CandidateReview, ClassWeight, ClientProfile, CoreDiscoveryQuestionId, CurrencyCode, DiscoveryQuestionId, Recommendation, WorkingDraft } from "@/domain/types";
import { ASSET_CLASS_LABELS, ASSET_TYPE_LABELS } from "@/domain/assetTaxonomy";
import { CURRENCIES } from "@/domain/currencyConfigs";
import type { NormalizedHolding } from "./normalizationEngine";
import type { FxContext } from "./proposalEngine";
import { reportingValue } from "./valuationTotals";
import { candidateProblems, evaluateDesk, EXPLICIT_SALE, positionEditRecommendation, PURCHASE_TYPES, scopeAccountIds, scopeCandidates, type DeskResult } from "./allocationDesk";
import { strategyAlternative } from "./allocationBasis";
import { modelKind } from "./keepOrMove";
import { draftedInAllocationTask } from "./recommendationOrigin";
import { applyWithActionRecord, rateToReporting } from "./proposalEngine";
import { contentHash } from "./snapshotRecord";
import { conflictsOf, missingDetailsOf, QUESTIONS, questionLabel, questionStatus } from "./clientDiscovery";
import { canHaveIndustry, classificationFor, classificationKey, trustedField } from "./securityClassification";
import type { SecurityClassification } from "@/domain/classification";
export { weightProblems, strategyRecordProblems } from "./allocationBasis";

// #119 — Prepare allocation proposal. Stratovell AI returns one structured
// decision for the active alternative's investment scope: propose a mix,
// maintain the current mix (a justified hold), or ask a specific question.
// This module only reads. It checks the decision (brief readiness, weights,
// each leg's eligibility) and builds implementation legs as ordinary position
// edits on holdings already owned; every figure comes from the shared desk
// evaluator (evaluateDesk / candidateProblems), so the Copilot tool, the
// page's live selection and the PDF agree. The AI's weights are never written
// to the advisor's desk targets and never presented as achieved. Final
// usability task 2: Claude is asked to follow the advisor's valid recorded
// targets; followsTargets compares them with what the engines calculate.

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
/** A leg that changes a holding already owned. */
export interface HoldingLeg {
  holdingId: string;
  change: "reduce" | "increase";
  amount: number;
}
/** PR 6c-1: a purchase of a security not held (a candidate), into one account, sized in the reporting currency. */
export interface CandidateLeg {
  candidate: CandidateRecord;
  accountId: string;
  name: string;
  change: "increase";
  amount: number;
}
export type DecisionLeg = HoldingLeg | CandidateLeg;
export const isCandidateLeg = (l: DecisionLeg): l is CandidateLeg => "candidate" in l;

export interface GroupInput {
  title: string;
  rationale: string;
  legs: DecisionLeg[];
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
const namedIn = (h: Pick<NormalizedHolding, "assetName" | "identifier">, list: string[]) => {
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
export function legUnevaluable(inp: Pick<ProposalInputs, "holdings" | "fx">, leg: DecisionLeg): string | null {
  // PR 6c-1: a candidate's gaps are computed from its record (candidateGaps), so its review can clear them.
  if (isCandidateLeg(leg)) return null;
  const h = inp.holdings.find((x) => x.id === leg.holdingId);
  if (!h) return `No holding ${leg.holdingId}: Stratovell can't identify it.`;
  if (h.assetClass !== "cash" && reportingValue(h) == null) return `${h.assetName} has no usable value in ${inp.fx.reportingCurrency}.`;
  if (h.advisorVerification === "unverified") return `${h.assetName}'s value isn't confirmed by the advisor yet.`;
  return null;
}

// ---------------------------------------------------------------------------
// PR 6c-1: candidates (securities not held)
// ---------------------------------------------------------------------------

/** What the candidate is called: the SEC issuer name, else its identifier, else Claude's description. */
export function candidateName(c: CandidateRecord): string {
  const id = c.review?.identifier ?? c.identifier;
  if (c.resolution?.issuerName) return `${c.resolution.issuerName}${id ? ` (${id.value})` : ""}`;
  // PR 6c-3: an approved-list purchase is called what the advisor named it.
  if (c.approved?.name) return `${c.approved.name}${id ? ` (${id.value})` : ""}`;
  if (id) return id.value;
  const d = (c.description ?? "New candidate").trim();
  return d.length > 80 ? `${d.slice(0, 77)}...` : d;
}

const candidateNamed = (c: CandidateRecord, list: string[]) => {
  const names = new Set(list.map(norm).filter(Boolean));
  const id = c.review?.identifier ?? c.identifier;
  const ids = c.resolution?.identifiers;
  return [id?.value, c.resolution?.issuerName, c.approved?.name, ids?.figi, ids?.compositeFigi].some((x) => !!x && names.has(norm(x)));
};

/**
 * Whether the client's restrictions allow buying the candidate: "blocked" (named, or in a restricted category by what
 * is known), "unchecked" (a restricted category needs a classification that isn't recorded yet), or null. Claude's
 * suggested asset class can block a purchase but never clears one.
 */
export function candidateRestriction(client: ClientProfile, c: CandidateRecord): { kind: "blocked" | "unchecked"; text: string } | null {
  const name = candidateName(c);
  if (candidateNamed(c, client.restrictedSecurities ?? [])) return { kind: "blocked", text: `${name} is a restricted investment for this client, so it can't be bought.` };
  const reviewedCats = reviewed(client, "restrictedInvestments") ? (client.discovery?.restrictedCategories ?? []) : [];
  const cls = c.review?.classification;
  const industries = [cls?.industry, c.resolution?.industry].filter((i): i is NonNullable<typeof i> => !!i);
  for (const cat of reviewedCats) {
    const value = norm(cat.value);
    if (cat.kind === "asset_class") {
      const known = [cls?.assetClass, c.suggested.assetClass].filter(Boolean).map((x) => norm(x!));
      if (known.includes(value)) return { kind: "blocked", text: `${name} is in a restricted category for this client (${cat.label}), so it can't be bought.` };
      if (!cls) return { kind: "unchecked", text: `The restricted category "${cat.label}" can't be checked until ${name}'s classification is recorded.` };
    } else if (cat.kind === "security_type") {
      if (cls && norm(cls.securityType) === value) return { kind: "blocked", text: `${name} is in a restricted category for this client (${cat.label}), so it can't be bought.` };
      if (!cls) return { kind: "unchecked", text: `The restricted category "${cat.label}" can't be checked until ${name}'s security type is recorded.` };
    } else if (cat.kind === "industry") {
      // Codex review of ac050d7: checked only against an industry in the restriction's own scheme; another scheme leaves it unchecked.
      const scheme = cat.scheme ?? "sec_sic";
      const known =
        scheme === "sec_sic"
          ? industries.filter((i) => i.scheme === "sec_sic" && !!i.code).map((i) => norm(i.code!))
          : [...industries.filter((i) => i.scheme === "advisor_category").map((i) => norm(i.label)), ...(cls?.advisorCategory ? [norm(cls.advisorCategory)] : [])];
      if (known.includes(value)) return { kind: "blocked", text: `${name} is in a restricted industry for this client (${cat.label}), so it can't be bought.` };
      if (known.length === 0) return { kind: "unchecked", text: `The restricted industry "${cat.label}" can't be checked until ${name}'s ${scheme === "sec_sic" ? "industry code (SIC)" : "industry category"} is recorded.` };
    }
  }
  return null;
}

/**
 * PR 7 (RECOMMENDATION_EXPERIENCE.md): whether the client's restrictions allow buying more of a holding already owned.
 * "blocked": the client named it, or it is in a restricted category by its recorded class and type or a verified or
 * advisor-entered industry. "unchecked": a restricted category needs a classification that isn't recorded, or is only
 * Claude's suggestion ("Can't check", never "no conflict"). Restrictions not reviewed with the client are legProblem's.
 */
export function legRestriction(client: ClientProfile, h: RestrictionHolding, record: SecurityClassification | undefined): { kind: "blocked" | "unchecked"; text: string } | null {
  if (!reviewed(client, "restrictedInvestments")) return null;
  const name = h.assetName;
  if (namedIn(h, client.restrictedSecurities ?? [])) return { kind: "blocked", text: `${name} is a restricted investment for this client, so it can't be bought.` };
  const unchecked = (what: string, cat: string) => ({ kind: "unchecked" as const, text: `Can't check: not classified. The restricted ${what} "${cat}" can't be checked until ${name}'s classification is verified or entered by you.` });
  const assetClass = trustedField(record, "assetClass") ?? h.assetClass;
  const securityType = trustedField(record, "securityType") ?? h.assetType;
  const industry = trustedField(record, "industry");
  // A conflict found wins over a category that can't be checked.
  let open: { kind: "unchecked"; text: string } | null = null;
  for (const cat of client.discovery?.restrictedCategories ?? []) {
    const value = norm(cat.value);
    if (cat.kind === "asset_class") {
      if (norm(assetClass) === value) return { kind: "blocked", text: `${name} is in a restricted category for this client (${cat.label}), so it can't be bought.` };
    } else if (cat.kind === "security_type") {
      if (!securityType) open ??= unchecked("category", cat.label);
      else if (norm(securityType) === value) return { kind: "blocked", text: `${name} is in a restricted category for this client (${cat.label}), so it can't be bought.` };
    } else if (cat.kind === "industry") {
      // Checked only in the restriction's own scheme; a fund or other holding without an industry can't be checked.
      const scheme = cat.scheme ?? "sec_sic";
      const known = !securityType || !canHaveIndustry(securityType) || !industry ? null : scheme === "sec_sic" ? (industry.scheme === "sec_sic" && industry.code ? norm(industry.code) : null) : industry.scheme === "advisor_category" ? norm(industry.label) : null;
      if (known == null) open ??= unchecked("industry", cat.label);
      else if (known === value) return { kind: "blocked", text: `${name} is in a restricted industry for this client (${cat.label}), so it can't be bought.` };
    }
  }
  return open;
}

/** What the restriction check reads of a holding (a stored or a normalized one). */
export type RestrictionHolding = Pick<NormalizedHolding, "id" | "assetName" | "assetClass" | "assetType" | "identifier">;

/**
 * Codex review of 7a98738 (P1): why the client's restrictions now refuse buying more of a holding already owned, or
 * null. legRestriction with the holding's current classification; only "blocked" refuses ("unchecked" stays the
 * working paper's warning, as when the group is selected).
 */
export function purchaseRestriction(client: ClientProfile, h: RestrictionHolding, classifications: readonly SecurityClassification[] = []): string | null {
  const x = legRestriction(client, h, classificationFor(classifications, classificationKey(h)));
  return x?.kind === "blocked" ? x.text : null;
}

/**
 * Codex review of 7a98738 (P1): why approving this record is refused by a restricted purchase, or null. A leg is judged
 * by its own group's purchases of holdings already owned; a strategy by every group of its decision. Records outside an
 * allocation decision aren't judged here (as approvedLegProblems). Unapproving, rejecting and deleting are never refused.
 */
export function approvalRestriction(
  r: Recommendation,
  ws: { recommendations: Recommendation[]; client: ClientProfile; holdings: readonly RestrictionHolding[]; classifications?: readonly SecurityClassification[] }
): string | null {
  const legGroups = allocationLegGroups([...ws.recommendations.filter((x) => x.id !== r.id), r]);
  const groupOf = (x: Recommendation) => x.allocationLeg?.groupId ?? legGroups.get(x.id);
  const own = groupOf(r);
  const groups = new Set(r.allocationStrategy ? r.allocationStrategy.groupIds : own ? [own] : []);
  if (groups.size === 0) return null;
  const members = [...ws.recommendations.filter((x) => x.id !== r.id), r].filter((x) => !x.allocationStrategy && groups.has(groupOf(x) ?? ""));
  for (const x of members) {
    if (!PURCHASE_TYPES.has(x.type) || !x.relatedHoldingId) continue;
    const h = ws.holdings.find((y) => y.id === x.relatedHoldingId);
    const text = h ? purchaseRestriction(ws.client, h, ws.classifications) : null;
    if (text) return text;
  }
  return null;
}

/**
 * PR 6c-1 (8.3): what keeps a candidate purchase from being executable, in the order the advisor resolves it, or []
 * (also for any record that isn't a candidate). With the client, the restriction check is included.
 */
export function candidateGaps(rec: Pick<Recommendation, "destination">, client?: ClientProfile): string[] {
  const c = rec.destination?.candidate;
  if (!c) return [];
  const gaps: string[] = [];
  const r = c.review;
  if (!r) gaps.push(c.identifier ? "Confirm the candidate's identification." : "Give the candidate's identifier and confirm its identification.");
  else if (!(r.identifier ?? c.identifier)) gaps.push("Give the candidate's identifier and confirm its identification.");
  if (!r?.valuation) gaps.push("Record a valuation input: price, currency, date and source.");
  if (!r?.classification) gaps.push(c.resolution?.sources.some((s) => s.source === "sec_edgar") ? "Record its classification from SEC EDGAR or your own (Claude's suggested class doesn't count)." : "Record its classification (Claude's suggested class doesn't count).");
  if (client) {
    const x = candidateRestriction(client, c);
    if (x) gaps.push(x.text);
  }
  return gaps;
}

/** Codex review of ac050d7: the label of a SIC code the advisor entered themselves (never SEC EDGAR's description). */
export const ADVISOR_SIC_LABEL = "Entered by the advisor";

/** The industry schemes the client's reviewed restrictions need a candidate's industry in (to ask only for those). */
export function restrictionIndustrySchemes(client: ClientProfile | undefined): { sic: boolean; category: boolean } {
  const cats = client && reviewed(client, "restrictedInvestments") ? (client.discovery?.restrictedCategories ?? []) : [];
  const industry = cats.filter((c) => c.kind === "industry");
  return { sic: industry.some((c) => (c.scheme ?? "sec_sic") === "sec_sic"), category: industry.some((c) => c.scheme === "advisor_category") };
}

/** PR 6c-1: what the advisor enters to review a candidate (the times are Stratovell's). */
export type CandidateReviewInput = Omit<CandidateReview, "identifiedAt" | "reviewedAt">;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const IDENTIFIER = /^[A-Za-z0-9.\-/]{1,40}$/;

/**
 * PR 6c-1: the advisor's review of a candidate, validated, applied to its record: identification confirmed, a valuation
 * input (a positive price with its currency, date and source) and a classification from SEC EDGAR or the advisor
 * (never Claude's suggestion). The destination takes the reviewed class. It never approves; a record approved before
 * a re-review returns to review.
 */
export function reviewedCandidate(rec: Recommendation | undefined, input: CandidateReviewInput, now: string): { ok: true; rec: Recommendation } | { ok: false; error: string } {
  const c = rec?.destination?.candidate;
  if (!rec || !c) return { ok: false, error: "There is no candidate purchase with that ID." };
  if (input?.classification?.source === "sec_edgar" && !c.resolution?.sources.some((s) => s.source === "sec_edgar")) return { ok: false, error: "SEC EDGAR didn't identify this candidate, so its classification is your own." };
  const checked = checkedReviewFields(input?.valuation, input?.classification, now, c.resolution?.industry);
  if (!checked.ok) return checked;
  const id = input.identifier ?? c.identifier;
  if (!id) return { ok: false, error: "Give the candidate's identifier (ticker, ISIN, CUSIP or FIGI)." };
  if (!validIdentifier(id)) return { ok: false, error: "The identifier isn't valid." };
  const review: CandidateReview = {
    identifiedAt: now,
    ...(input.identifier ? { identifier: { type: input.identifier.type, value: input.identifier.value.trim().toUpperCase() } } : {}),
    valuation: checked.valuation,
    classification: checked.classification,
    reviewedAt: now,
  };
  const candidate = { ...c, review };
  return {
    ok: true,
    rec: {
      ...rec,
      destination: { ...rec.destination!, name: candidateName(candidate), assetClass: review.classification.assetClass, candidate },
      ...(rec.approvedByAdvisor ? { approvedByAdvisor: false, status: "needs_review" as const, includeInPdf: false } : {}),
      updatedAt: now,
    },
  };
}

/**
 * PR 6c-3: the valuation input and the classification, validated once for a candidate's review and an approved-list
 * entry: a positive price with its currency, date (not in the future) and source; a classification from SEC EDGAR (its
 * industry is the one SEC EDGAR returned, never typed in) or the advisor (never Claude's suggestion), whose own industry
 * is an advisor category or a four-digit SEC SIC code they entered (Codex review of ac050d7), never a vendor's.
 */
function checkedReviewFields(
  v: CandidateReviewInput["valuation"] | undefined,
  cls: CandidateReviewInput["classification"] | undefined,
  now: string,
  secIndustry?: CandidateReview["classification"]["industry"]
): { ok: true; valuation: CandidateReview["valuation"]; classification: CandidateReview["classification"] } | { ok: false; error: string } {
  if (!v || !(typeof v.price === "number" && Number.isFinite(v.price) && v.price > 0)) return { ok: false, error: "Enter the price as a positive number." };
  if (!CURRENCIES.some((x) => x.code === v.currency)) return { ok: false, error: "Choose the price's currency." };
  if (typeof v.asOf !== "string" || !ISO_DAY.test(v.asOf) || Number.isNaN(Date.parse(`${v.asOf}T00:00:00Z`)) || new Date(`${v.asOf}T00:00:00Z`).toISOString().slice(0, 10) !== v.asOf)
    return { ok: false, error: "Enter the price's date as YYYY-MM-DD." };
  if (v.asOf > now.slice(0, 10)) return { ok: false, error: "The price's date can't be in the future." };
  if (typeof v.source !== "string" || !v.source.trim() || v.source.length > 200) return { ok: false, error: "Say where the price comes from (up to 200 characters)." };
  if (!cls || (cls.source !== "sec_edgar" && cls.source !== "advisor")) return { ok: false, error: "The classification must come from SEC EDGAR or be your own; Claude's suggestion doesn't count." };
  if (!(cls.assetClass in ASSET_CLASS_LABELS) || cls.assetClass === "liability") return { ok: false, error: "Choose the asset class." };
  if (!(cls.securityType in ASSET_TYPE_LABELS)) return { ok: false, error: "Choose the security type." };
  const own = cls.source === "advisor" ? cls.industry : undefined;
  if (own && !(own.scheme === "advisor_category" ? typeof own.label === "string" && !!own.label.trim() && own.label.length <= 80 : own.scheme === "sec_sic" && typeof own.code === "string" && /^\d{4}$/.test(own.code)))
    return { ok: false, error: "Your industry is your own category or a four-digit SEC SIC code you entered; it can't be a vendor's." };
  const industry = cls.source === "sec_edgar" ? secIndustry : own && (own.scheme === "sec_sic" ? { scheme: "sec_sic" as const, code: own.code!, label: ADVISOR_SIC_LABEL } : { scheme: "advisor_category" as const, label: own.label.trim() });
  const category = typeof cls.advisorCategory === "string" ? cls.advisorCategory.trim() : "";
  if (category.length > 80) return { ok: false, error: "Keep your industry category to 80 characters." };
  return {
    ok: true,
    valuation: { price: v.price, currency: v.currency, asOf: v.asOf, source: v.source.trim() },
    classification: { source: cls.source, assetClass: cls.assetClass as AssetClass, securityType: cls.securityType as AssetType, ...(industry ? { industry } : {}), ...(category ? { advisorCategory: category } : {}) },
  };
}

const validIdentifier = (id: CandidateIdentifierRef | undefined): id is CandidateIdentifierRef =>
  !!id && ["ticker", "isin", "cusip", "figi"].includes(id.type) && typeof id.value === "string" && IDENTIFIER.test(id.value.trim());

/** PR 6c-3: what the advisor enters for an approved-list entry (the ID and date are Stratovell's). */
export type ApprovedSecurityInput = Omit<ApprovedSecurity, "id" | "updatedAt">;

/** PR 6c-3: the most entries the approved list holds. */
export const MAX_APPROVED_LIST = 100;

/**
 * PR 6c-3: an approved-list entry, validated with the candidate review's rules: a name, an identifier, a valuation
 * input and the advisor's own classification. The problems, or the entry.
 */
export function approvedSecurity(input: ApprovedSecurityInput | undefined, id: string, now: string): { ok: true; entry: ApprovedSecurity } | { ok: false; error: string } {
  const name = typeof input?.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 120) return { ok: false, error: "Give the security's name (up to 120 characters)." };
  if (!validIdentifier(input?.identifier)) return { ok: false, error: "Give a valid identifier (ticker, ISIN, CUSIP or FIGI: letters, digits, '.', '-' or '/')." };
  if (input!.classification?.source !== "advisor") return { ok: false, error: "An approved-list classification is your own; Claude's suggestion or a vendor's doesn't count." };
  const checked = checkedReviewFields(input!.valuation, input!.classification, now);
  if (!checked.ok) return checked;
  return {
    ok: true,
    entry: {
      id,
      name,
      identifier: { type: input!.identifier.type, value: input!.identifier.value.trim().toUpperCase() },
      valuation: checked.valuation,
      classification: { ...checked.classification, source: "advisor" },
      updatedAt: now,
    },
  };
}

/** PR 6c-3: what Claude may see of the list: refs in order, never the price or its source; the in-app run names every entry. */
export function approvedListEntries(list: ApprovedSecurity[] | undefined): ApprovedListEntry[] {
  return (list ?? []).map((e, i) => ({
    id: e.id,
    ref: `approved.A${i + 1}`,
    name: e.name,
    identifier: { ...e.identifier },
    assetClass: e.classification.assetClass,
    securityType: e.classification.securityType,
    ...(e.classification.industry ? { industry: { ...e.classification.industry } } : {}),
    ...(e.classification.advisorCategory ? { advisorCategory: e.classification.advisorCategory } : {}),
    valuation: { currency: e.valuation.currency, asOf: e.valuation.asOf },
    updatedAt: e.updatedAt,
  }));
}

/**
 * PR 6c-3: an accepted purchase from the approved list takes the entry as its review, but only when the entry still
 * has the date it had when Claude saw it. Changed or removed since, it stays unreviewed for the advisor to review.
 */
export function withApprovedEntry(rec: Recommendation, list: ApprovedSecurity[] | undefined): Recommendation {
  const c = rec.destination?.candidate;
  if (!c || c.origin !== "approved" || !c.approved) return rec;
  const e = (list ?? []).find((x) => x.id === c.approved!.id);
  if (!e || e.updatedAt !== c.approved.updatedAt) {
    const { review: _drop, ...unreviewed } = c;
    return { ...rec, destination: { ...rec.destination!, candidate: unreviewed } };
  }
  const candidate: CandidateRecord = {
    ...c,
    identifier: { ...e.identifier },
    approved: { id: e.id, name: e.name, updatedAt: e.updatedAt },
    suggested: { assetClass: e.classification.assetClass },
    review: { identifiedAt: e.updatedAt, valuation: { ...e.valuation }, classification: structuredClone(e.classification), reviewedAt: e.updatedAt },
  };
  const name = candidateName(candidate);
  const money = `${rec.currency} ${(rec.actionAmount ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  return { ...rec, title: `Buy ${money} of ${name} (from your approved list)`, destination: { ...rec.destination!, name, assetClass: e.classification.assetClass, candidate } };
}

/** The groups of the decision a record belongs to (its strategy's), or its own group. */
function decisionGroups(r: Pick<Recommendation, "allocationStrategy" | "allocationLeg">, recs: Pick<Recommendation, "allocationStrategy">[]): Set<string> | null {
  if (r.allocationStrategy) return new Set(r.allocationStrategy.groupIds);
  const gid = r.allocationLeg?.groupId;
  if (!gid) return null;
  const strategy = recs.find((x) => x.allocationStrategy?.groupIds.includes(gid));
  return new Set(strategy ? strategy.allocationStrategy!.groupIds : [gid]);
}

/**
 * PR 6b: whether a record belongs to an exploratory decision (its strategy, or one of its legs). PR 6c-1: also, given
 * the records, while any candidate in its decision has a gap: computed, so the advisor's review clears it.
 */
export function isExploratory(r: Pick<Recommendation, "allocationStrategy" | "allocationLeg" | "destination">, recs?: Pick<Recommendation, "allocationStrategy" | "allocationLeg" | "destination">[], client?: ClientProfile): boolean {
  if (r.allocationStrategy?.exploratory || r.allocationLeg?.exploratory === true) return true;
  const groups = recs ? decisionGroups(r, recs) : null;
  if (!groups) return candidateGaps(r, client).length > 0;
  return recs!.some((x) => !!x.allocationLeg && groups.has(x.allocationLeg.groupId) && candidateGaps(x, client).length > 0) || candidateGaps(r, client).length > 0;
}

function candidateLegProblem(inp: Pick<ProposalInputs, "holdings" | "client" | "fx"> & { accounts?: Account[] }, desk: { scope: Pick<DeskResult["scope"], "accountIds"> }, leg: CandidateLeg): string | null {
  if (leg.change !== "increase") return `${leg.name} isn't held, so it can only be bought.`;
  if (!desk.scope.accountIds.includes(leg.accountId)) return `The account for ${leg.name} is outside the selected investment scope.`;
  const account = inp.accounts?.find((a) => a.id === leg.accountId);
  if (inp.accounts && (!account || account.isLiabilityAccount)) return `The account for ${leg.name} isn't a supported investment account.`;
  if (!Number.isFinite(leg.amount) || leg.amount <= 0) return `The amount for ${leg.name} must be positive.`;
  const x = candidateRestriction(inp.client, leg.candidate);
  if (x?.kind === "blocked") return x.text;
  if (!reviewed(inp.client, "restrictedInvestments")) return `Restricted investments weren't reviewed with the client: confirm ${leg.name} may be bought before using it.`;
  return null;
}

export function legProblem(inp: Pick<ProposalInputs, "holdings" | "client" | "fx"> & { accounts?: Account[] }, desk: { scope: Pick<DeskResult["scope"], "accountIds"> }, leg: DecisionLeg): string | null {
  if (isCandidateLeg(leg)) return candidateLegProblem(inp, desk, leg);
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
    if (isCandidateLeg(leg)) return { ...candidateRecommendation(inp, leg, ids.leg(i), now), rationale: group.rationale, ...(linked ? { linked } : {}), allocationLeg: { groupId: ids.group } };
    const h = inp.holdings.find((x) => x.id === leg.holdingId)!;
    const rec = positionEditRecommendation({ holding: h, kind: leg.change, amount: cents(leg.amount), reportingCurrency: inp.fx.reportingCurrency, id: ids.leg(i), now });
    return { ...rec, rationale: group.rationale, ...(linked ? { linked } : {}), allocationLeg: { groupId: ids.group } };
  });
}

/**
 * PR 6c-1: a candidate purchase as a D2 destination in its account, in the currency of the account's eligible cash
 * (the amount converted from the reporting currency at the recorded rate). Claude's class is only a suggestion until
 * the advisor's review sets the class.
 */
export function candidateRecommendation(inp: Pick<ProposalInputs, "holdings" | "accounts" | "fx">, leg: CandidateLeg, id: string, now: string): Recommendation {
  const account = inp.accounts.find((a) => a.id === leg.accountId);
  const cash = inp.holdings.find((h) => h.id === account?.funding?.cashHoldingId);
  const currency = cash?.currency ?? inp.fx.reportingCurrency;
  const rate = rateToReporting(inp.fx, currency);
  const amount = cents(currency === inp.fx.reportingCurrency || rate == null ? leg.amount : leg.amount / rate);
  const money = `${currency} ${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  return {
    id,
    title: `Buy ${money} of ${leg.name} ${leg.candidate.origin === "approved" ? "(from your approved list)" : "(new candidate)"}`,
    type: "buy",
    relatedAccountId: leg.accountId,
    actionAmount: amount,
    actionAmountUnit: "amount",
    currency,
    rationale: "",
    priority: "medium",
    status: "draft",
    includeInPdf: false,
    approvedByAdvisor: false,
    destination: { id: `dest_${id}`, name: leg.name, assetClass: leg.candidate.review?.classification.assetClass ?? leg.candidate.suggested.assetClass, accountId: leg.accountId, currency, candidate: leg.candidate },
    createdAt: now,
    updatedAt: now,
  };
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
  /**
   * Codex review of 7a98738 (P1): the current classifications, for the client's restricted categories on a purchase
   * (purchaseRestriction). Null for an approved version's own readiness, which keeps the rule it was approved under.
   */
  classifications?: readonly SecurityClassification[] | null;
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
    const problem =
      legProblem(input, { scope: { accountIds } }, { holdingId: r.relatedHoldingId!, change, amount: 1 }) ??
      (change === "increase" && input.classifications !== null ? purchaseRestriction(input.client, input.holdings.find((h) => h.id === r.relatedHoldingId)!, input.classifications) : null);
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
  const accounts = new Set(group.legs.map((l) => (isCandidateLeg(l) ? l.accountId : inp.holdings.find((h) => h.id === l.holdingId)!.accountId)));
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
// Final usability task 2: the advisor's recorded targets beside the engines' result
// ---------------------------------------------------------------------------

/**
 * Final usability task 2 (docs/roadmap/FINAL_USABILITY.md): how far, in percentage points of the in-scope total, the
 * engines' calculated weight of an asset class may be from the advisor's target for that class to count as on target:
 * |calculated proposed % − target %| ≤ 1.0, applied to every class. A proposal is described as aligned with the targets
 * only when every class is within it. No earlier "on target" band exists in the engines or the PDF (the 0.05-point
 * cut-offs in evaluateSelection and strategyResultRows are display rounding, not a band).
 */
export const TARGET_ALIGNMENT_TOLERANCE_PTS = 1.0;
/** Claude's weight differs from a target when they differ at the one-decimal precision weights are shown in. */
const SAME_WEIGHT_PTS = 0.05;

/**
 * Why the active alternative has no valid recorded target mix, or null when it has one: at least one target recorded;
 * no target on a class that isn't an investment class; the targets total 100 within the desk's own complete-model
 * rounding (modelKind: 99.95 to 100.05); every class held in scope has a target (0 is a target); and the scope is fully
 * valued. Only valid recorded targets are followed and compared.
 */
export function recordedTargetProblem(inp: ProposalInputs, desk: DeskResult = deskWith(inp)): string | null {
  const targets = Object.entries(inp.draft.targets).filter((e): e is [AssetClass, number] => typeof e[1] === "number" && Number.isFinite(e[1]));
  if (targets.length === 0) return "No target mix is recorded for this alternative.";
  const notInvestment = targets.filter(([c, pct]) => c === "liability" && pct > 0).map(([c]) => label(c));
  if (notInvestment.length) return `A target is set on ${notInvestment.join(", ")}, which isn't an investment asset class.`;
  const sum = targets.reduce((a, [, pct]) => a + pct, 0);
  if (modelKind(sum) !== "complete") return `The targets total ${round1(sum)}%, not 100%.`;
  const missing = desk.rows.filter((r) => r.current > 0.005 && inp.draft.targets[r.assetClass] == null).map((r) => label(r.assetClass));
  if (missing.length) return `No target is recorded for ${missing.join(", ")}, which ${missing.length > 1 ? "are" : "is"} held in scope (0 is a target).`;
  if (desk.unvalued.length || !(desk.totals.current > 0))
    return `The investment scope isn't fully valued (${desk.unvalued.length ? `${desk.unvalued.map((u) => u.name).join(", ")} without a usable value in ${inp.fx.reportingCurrency}` : "nothing in it is valued"}), so the targets can't be measured.`;
  return null;
}

/** One asset class: the advisor's target beside the engines' calculated weight for the decision. */
export interface TargetClassCheck {
  assetClass: AssetClass;
  /** The advisor's target (0 for a class the targets leave out, since valid targets total 100). */
  targetPct: number;
  /** The evaluator's weight for the alternative with the decision's feasible actions: exact, round only for display. */
  proposedPct: number;
  /** proposedPct − targetPct, in percentage points (positive: above the target). Exact. */
  diffPts: number;
  /** |diffPts| ≤ TARGET_ALIGNMENT_TOLERANCE_PTS. */
  withinTolerance: boolean;
}

/** A class outside the tolerance, and why, from facts the engines already know (never a guess). */
export interface TargetDeviation {
  assetClass: AssetClass;
  diffPts: number;
  reasons: string[];
}

/** Final usability task 2: the decision measured against valid recorded targets. */
export interface FollowsTargets {
  status: "checked";
  /** The advisor's recorded targets for the active alternative. */
  targets: Partial<Record<AssetClass, number>>;
  /** The engines' calculated weights for the alternative with the decision's feasible actions (exact). */
  proposed: Partial<Record<AssetClass, number>>;
  perClass: TargetClassCheck[];
  /** The largest |diffPts|. */
  maxDiffPts: number;
  /** Every class within the tolerance (the measured answer on its own; not enough to call the decision aligned). */
  allClassesWithinTolerance: boolean;
  /**
   * The only case described as aligned with the targets: every class within the tolerance, and a complete, executable
   * decision: not exploratory, no candidate waiting for review, no refused group, no purchase the client's restrictions
   * refuse now, and the actions apply together.
   */
  aligned: boolean;
  tolerancePts: number;
  /** Why the decision is exploratory ("Exploratory: it can't be described as aligned until …"), or null. */
  exploratory: string | null;
  /** Securities the client doesn't hold that still need the advisor's review (candidateGaps), by name. */
  pendingCandidates: string[];
  /** Every group the engines refused (1-based, in the decision's order), whether or not a class is off its target. */
  refusedGroups: { index: number; title: string; problem: string }[];
  /**
   * Final usability task 3, Codex round 1: the purchases among the measured actions that the client's restrictions refuse
   * now, in the approval guard's words (approvalRestriction on each action, read on the workspace as it is). A
   * restriction recorded after the decision is caught here though the stored groups carry no problem for it.
   */
  restrictedPurchases: string[];
  /** Why the feasible actions can't all be applied together (funding, shortfall, reserve, blocked unit). */
  combinedProblems: string[];
  /** Claude's proposed weights (a hold's are the current weights) differ from the targets in some class. */
  claudeWeightsDifferFromTargets: boolean;
  /**
   * They differ and the decision carries no explanation: shown to the advisor, never refused. The check is global: any
   * client_basis or cited-basis text counts as the explanation (Stratovell can't judge whether it addresses the departure).
   */
  unexplainedDeparture: boolean;
  deviations: TargetDeviation[];
}

/** There is nothing valid to follow: the reason is shown, and Claude's weights are its judgment. */
export interface NoValidTargets {
  status: "no_valid_targets";
  reason: string;
}

export type FollowsTargetsResult = FollowsTargets | NoValidTargets;

/**
 * What followsTargets reads of a decision. An AllocationRunView (the decision as stored and reviewed) satisfies it, so
 * the comparison is derived when read, from the stored decision and the engines, and never stored itself.
 */
export interface TargetDecision {
  /** Claude's weights; a hold proposes the current weights; null for a question. */
  proposedWeights: ClassWeight[] | null;
  /** The cited client answers and how each supports the decision. */
  clientBasis: { label?: string; supports: string }[];
  /** Facts cited by ref (risk.*, capacity.*), with how each supports the decision. */
  citations?: { basis: { ref: string; supports: string }[] };
  /** Set when the decision is exploratory: Claude marked it incomplete, or Stratovell couldn't evaluate a group. */
  exploratory?: { claude: string | null; stratovell: string[] } | null;
  /**
   * The decision's groups, in order; a group the engines refused carries its problem. Its legs tell which classes it
   * touches: a holding leg by the holding's class, a candidate leg by `assetClass` when given.
   */
  groups: { title: string; problem: string | null; legs?: { holdingId: string | null; assetClass?: AssetClass }[] }[];
}

/**
 * Final usability task 2: the advisor's valid recorded targets beside what the engines calculate for the decision (the
 * shared evaluator's draft view with `legs`, the decision's feasible actions, added: the run evaluateSelection makes).
 * Null for a question (no weights). Without valid targets, the reason. A class outside the tolerance is explained from
 * the engines' own findings: Claude's departure from the target and its client_basis (or none), holdings of the class
 * that can't be sold or bought (legProblem: a block when no holding of the class can move, else a contributing factor),
 * no eligible existing holding to buy, and a refused group that touches the class. Combined problems, refused groups,
 * candidates waiting for review and an exploratory decision are reported once, and each keeps it from being aligned.
 * Reads only; generates no trade.
 */
export function followsTargets(
  inp: ProposalInputs,
  decision: TargetDecision,
  legs: Recommendation[],
  opts: { classifications?: readonly SecurityClassification[] } = {}
): FollowsTargetsResult | null {
  if (!decision.proposedWeights) return null;
  const before = deskWith(inp);
  const problem = recordedTargetProblem(inp, before);
  if (problem) return { status: "no_valid_targets", reason: problem };
  const after = deskWith(inp, legs);
  const targets = inp.draft.targets;
  const perClass: TargetClassCheck[] = after.rows
    .filter((r) => r.targetPct != null || r.proposed > 0.005)
    .map((r) => {
      const targetPct = r.targetPct ?? 0;
      const proposedPct = r.proposedPct ?? 0;
      const diffPts = r.driftPts ?? proposedPct - targetPct;
      return { assetClass: r.assetClass, targetPct, proposedPct, diffPts, withinTolerance: Math.abs(diffPts) <= TARGET_ALIGNMENT_TOLERANCE_PTS };
    });
  const claude = new Map(decision.proposedWeights.map((w) => [w.assetClass, w.pct] as const));
  const departed = (c: AssetClass) => Math.abs((claude.get(c) ?? 0) - (targets[c] ?? 0)) > SAME_WEIGHT_PTS;
  // Global: any class departs, and any basis text at all counts as the explanation.
  const differs = [...new Set<AssetClass>([...claude.keys(), ...(Object.keys(targets) as AssetClass[])])].some(departed);
  const basis = [...decision.clientBasis.map((b) => (b.label ? `${b.label}: ${b.supports}` : b.supports)), ...(decision.citations?.basis ?? []).map((b) => b.supports)];
  const explanations = [...new Set(basis.map((b) => b.trim()).filter(Boolean))];

  // What keeps the decision from being complete and executable, whatever the measured weights.
  const marked = decision.exploratory;
  const why = [...(marked?.claude ? [`Claude marked it incomplete: ${marked.claude}`] : []), ...(marked?.stratovell ?? []).map((x) => `Stratovell couldn't evaluate ${x}`)];
  if (!why.length && legs.some((l) => l.allocationLeg?.exploratory === true)) why.push("its actions are marked exploratory");
  const exploratory = marked || why.length ? `Exploratory: it can't be described as aligned until the facts are complete (${why.join("; ") || "marked exploratory"}).` : null;
  const pendingCandidates = [...new Set(legs.filter((l) => candidateGaps(l, inp.client).length > 0).map((l) => l.destination?.name ?? l.title))];
  const refusedGroups = decision.groups.flatMap((g, i) => (g.problem ? [{ index: i + 1, title: g.title, problem: g.problem }] : []));
  // The approval guard's own restriction check, on each measured action with its group as the workspace holds it now.
  const withLegs = [...inp.recommendations.filter((r) => !legs.some((l) => l.id === r.id)), ...legs];
  const guard = { recommendations: withLegs, client: inp.client, holdings: inp.holdings, classifications: opts.classifications };
  const restrictedPurchases = [...new Set(legs.map((l) => approvalRestriction(l, guard)).filter((t): t is string => t != null))];
  const combinedProblems = legs.length ? candidateProblems({ holdings: inp.holdings, accounts: inp.accounts, recommendations: inp.recommendations, draft: inp.draft, candidates: legs, fx: inp.fx }) : [];
  // The classes a refused group touches; null when a leg's class can't be told (a candidate with no class given).
  const touches = (g: TargetDecision["groups"][number]): Set<AssetClass> | null => {
    if (!g.legs?.length) return null;
    const out = new Set<AssetClass>();
    for (const l of g.legs) {
      const c = l.holdingId ? inp.holdings.find((h) => h.id === l.holdingId)?.assetClass : l.assetClass;
      if (!c) return null;
      out.add(c);
    }
    return out;
  };
  const refusedTouching = refusedGroups.map((r) => ({ text: `"${r.title}" couldn't be used: ${r.problem}`, classes: touches(decision.groups[r.index - 1]) }));

  const inScope = new Set(before.scope.accountIds);
  const deviations: TargetDeviation[] = perClass
    .filter((c) => !c.withinTolerance)
    .map((c) => {
      const reasons: string[] = [];
      const name = label(c.assetClass);
      if (departed(c.assetClass)) {
        const pct = (n: number) => `${round1(n).toFixed(1)}%`;
        const said = `Claude proposed ${pct(claude.get(c.assetClass) ?? 0)} instead of your ${pct(c.targetPct)} target`;
        reasons.push(explanations.length ? `${said}. Its client basis: ${explanations.join(" ")}` : `${said}, and gave no client_basis to explain it.`);
      }
      // Above the target the class needs sales; below it, purchases. Cash moves only as the other legs' offset.
      const change = c.diffPts > 0 ? "reduce" : "increase";
      if (c.assetClass !== "cash") {
        const owned = inp.holdings.filter((h) => h.assetClass === c.assetClass && inScope.has(h.accountId) && !h.isLiability && (reportingValue(h) ?? 0) > 0.005);
        const blocked = owned.map((h) => legProblem(inp, before, { holdingId: h.id, change, amount: 1 })).filter((p): p is string => p != null);
        if (change === "increase" && eligibleBuyers(inp, before, c.assetClass).length === 0) {
          reasons.push(`No ${name} holding already owned in scope can take a purchase: a security the client doesn't hold would be needed.`, ...blocked);
        } else if (blocked.length && blocked.length === owned.length) {
          reasons.push(`No ${name} holding in scope can be ${change === "reduce" ? "sold" : "bought"}.`, ...blocked);
        } else {
          // Some holdings of the class can still move: a blocked one limits the change, it doesn't block it.
          for (const p of blocked) reasons.push(`${p} Other ${name} holdings in scope can still be ${change === "reduce" ? "sold" : "bought"}, so this limits the change but doesn't block it.`);
        }
      }
      for (const r of refusedTouching) {
        if (!r.classes) reasons.push(`${r.text} (a security in it has no recorded class, so it is listed for every class off its target)`);
        else if (r.classes.has(c.assetClass)) reasons.push(r.text);
      }
      const unique = [...new Set(reasons)];
      return { assetClass: c.assetClass, diffPts: c.diffPts, reasons: unique.length ? unique : [`The actions returned don't move ${name} to your target.`] };
    });
  const maxDiffPts = perClass.reduce((a, c) => Math.max(a, Math.abs(c.diffPts)), 0);
  const allClassesWithinTolerance = perClass.every((c) => c.withinTolerance);
  return {
    status: "checked",
    targets: { ...targets },
    proposed: Object.fromEntries(perClass.map((c) => [c.assetClass, c.proposedPct])),
    perClass,
    maxDiffPts,
    allClassesWithinTolerance,
    aligned: allClassesWithinTolerance && !exploratory && pendingCandidates.length === 0 && refusedGroups.length === 0 && restrictedPurchases.length === 0 && combinedProblems.length === 0,
    tolerancePts: TARGET_ALIGNMENT_TOLERANCE_PTS,
    exploratory,
    pendingCandidates,
    refusedGroups,
    restrictedPurchases,
    combinedProblems,
    claudeWeightsDifferFromTargets: differs,
    unexplainedDeparture: differs && explanations.length === 0,
    deviations,
  };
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
