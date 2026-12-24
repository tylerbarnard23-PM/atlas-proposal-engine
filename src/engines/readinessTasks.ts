import type { ClientProfile, ComplianceCheck, DiscoveryQuestionId } from "@/domain/types";
import type { NormalizedHolding } from "@/engines/normalizationEngine";
import type { SecurityClassification } from "@/domain/classification";
import { clientBrief, discoveryOverview, extendedDiagnostics, type DiscoveryFacts } from "@/engines/clientDiscovery";
import { APPROVED_RECS_DETAIL, discoveryFactsOfNormalized } from "@/engines/complianceEngine";

// Task 2 (docs/roadmap/UNIFIED_READINESS.md): one readiness experience. This module adds no rule. It groups the shared
// evaluator's checks (evaluateWorkspaceReadiness) by the stage that resolves them, says what to do and why in a few
// words, and links to the page that resolves each. The count is the failing checks, nothing more and nothing less:
// every code has an entry, and an unknown one falls back to Proposal rather than being dropped. Optional improvements
// and information (from the client brief) are kept apart and never add to the count or gate anything.

export const READINESS_STAGES = ["client", "portfolio", "proposal", "deliver"] as const;
export type ReadinessStage = (typeof READINESS_STAGES)[number];
export const STAGE_LABEL: Record<ReadinessStage, string> = { client: "Client", portfolio: "Portfolio", proposal: "Proposal", deliver: "Deliver" };

/** required: gates the final PDF (a failing readiness check). optional: improves the proposal. info: nothing to do. */
export type ReadinessKind = "required" | "optional" | "info";

export interface ReadinessItem {
  /** The readiness check's code, or a brief item's own key. */
  code: string;
  kind: ReadinessKind;
  stage: ReadinessStage;
  /** What to do, in 25 words or fewer. */
  todo: string;
  /** The button that does it, in a few words (discovery guidance: no generic "Show me"). */
  action?: string;
  /** Why it matters, in 25 words or fewer. */
  why: string;
  /** The check's own detail, shown on demand. */
  detail?: string;
  /** The page (and anchor) that resolves it. */
  href: string;
  /** The page's name, for the link. */
  place: string;
  /** PR 2: a direct link to each question that resolves it, with what is open there. */
  links?: { label: string; href: string; issue: string }[];
}

interface Entry {
  stage: ReadinessStage;
  todo: string;
  /** The next-step button's words: the specific action, never a generic "Show me". */
  action: string;
  why: string;
  href: string;
  place: string;
}

const ACCOUNTS = { href: "/engagement/portfolio/accounts?review=1#holdings-review", place: "Portfolio › Accounts" };
const RECS = { href: "/engagement/proposal?step=review", place: "Proposal" };
/** 8j: opens the existing Start-a-new-proposal confirmation on the Proposal screen's review step (also the next action's). */
export const NEXT_PROPOSAL_HREF = "/engagement/proposal?step=review&next=1";
const FX = { href: "/market-data", place: "Firm › Exchange rates" };

export const READINESS_TABLE: Record<string, Entry> = {
  client_discovery: { stage: "client", todo: "Complete required discovery", action: "Finish required questions", why: "A personal proposal rests on the client's reviewed answers.", href: "/engagement/client/goals?discovery=guided#discovery-guided", place: "Client › Goals" },
  client_profile: { stage: "client", todo: "Complete the client profile", action: "Complete the profile", why: "The proposal is addressed to the client by name, base currency and country of residence.", href: "/engagement/client/profile", place: "Client › Profile" },
  output_currency: { stage: "client", todo: "Choose the proposal's output currency", action: "Choose the currency", why: "Every total in the proposal is stated in it.", href: "/engagement/client/profile", place: "Client › Profile" },
  accounts_present: { stage: "portfolio", todo: "Add at least one account", action: "Add an account", why: "A proposal needs the accounts it covers.", ...ACCOUNTS, href: "/engagement/portfolio/accounts" },
  holdings_present: { stage: "portfolio", todo: "Add or import holdings", action: "Upload statements", why: "The proposal starts from what the client holds today.", href: "/engagement/portfolio/statements", place: "Portfolio › Statements" },
  holdings_valued: { stage: "portfolio", todo: "Value every holding in the reporting currency", action: "Add exchange rates", why: "A holding with no exchange rate is left out of every total.", ...FX },
  imports_complete: { stage: "portfolio", todo: "Account for every imported statement", action: "Review the import", why: "A statement whose rows don't reach its own total can't be presented as the client's holdings.", ...ACCOUNTS },
  unverified_holdings: { stage: "portfolio", todo: "Confirm holding values", action: "Confirm values", why: "The proposal states these values as the client's holdings.", ...ACCOUNTS },
  stale_valuations: { stage: "portfolio", todo: "Review out-of-date values", action: "Review values", why: "An old value can misstate today's holdings; update it or confirm it.", ...ACCOUNTS },
  market_data: { stage: "portfolio", todo: "Review placeholder values", action: "Review values", why: "Placeholder prices aren't the client's real values.", ...ACCOUNTS },
  fx_current: { stage: "portfolio", todo: "Refresh or confirm the exchange rates in use", action: "Review rates", why: "A rate older than the 7-day policy, or unverified, can misstate converted values.", ...FX },
  fx_available: { stage: "portfolio", todo: "Add exchange rates for proposed trades", action: "Add exchange rates", why: "A trade with no rate to the reporting currency isn't applied.", ...FX },
  approved_recs: { stage: "proposal", todo: "Approve a recommendation and include it in the PDF", action: "Review recommendations", why: "The client proposal presents only what you approved.", ...RECS },
  keep_current: { stage: "proposal", todo: "Give the reason for keeping current holdings", action: "Give the reason", why: "Keeping the holdings is advice too; the proposal states why, without changes beside it.", ...RECS },
  trades_funded: { stage: "proposal", todo: "Fund proposed purchases", action: "Fund purchases", why: "A purchase larger than its account's cash can't be carried out.", ...RECS },
  recommendation_currency: { stage: "proposal", todo: "Confirm recommendation currencies", action: "Confirm currencies", why: "An older recommendation's currency label differs from the currency of its amounts.", ...RECS },
  recommendation_links: { stage: "proposal", todo: "Relink, reject or delete recommendations for holdings that are gone", action: "Fix recommendations", why: "A recommendation must refer to a holding and account in this engagement.", ...RECS },
  trade_groups_whole: { stage: "proposal", todo: "Approve each trade group whole", action: "Review trade groups", why: "Part of a trade group, or a rejected trade, would misstate the proposal.", ...RECS },
  funding_reserves: { stage: "proposal", todo: "Apply linked replacements whole and keep cash reserves", action: "Review funding", why: "Part of a linked replacement, or a breached reserve, misstates the proposal.", ...RECS },
  // FINAL_UI_UX_POLISH_PLAN.md 8m: the button performs the remedy the message names first.
  approved_in_proposal: { stage: "proposal", todo: "Prepare the next proposal, or bring approved recommendations into it", action: "Prepare the next proposal", why: "An approved recommendation outside the proposal would be issued with figures the preview never showed.", ...RECS, href: NEXT_PROPOSAL_HREF },
  approved_alternative: { stage: "proposal", todo: "Approve one alternative's actions", action: "Choose an alternative", why: "The proposal presents one alternative, not a mix of two.", ...RECS },
  actions_executable: { stage: "proposal", todo: "Correct approved actions that can't be carried out", action: "Correct actions", why: "Each approved action must be possible as entered, in saved order.", ...RECS },
  allocation_eligible: { stage: "proposal", todo: "Unapprove or correct allocation actions no longer eligible", action: "Review actions", why: "An allocation action must still fit the facts being issued.", ...RECS },
  allocation_executable: { stage: "proposal", todo: "Unapprove exploratory allocation proposals", action: "Review proposals", why: "An exploratory proposal (incomplete, or not fully evaluated) is never issued as a complete proposal.", ...RECS },
  allocation_current: { stage: "proposal", todo: "Re-review allocation strategies whose facts changed", action: "Re-review strategies", why: "The facts changed after the strategy was decided.", ...RECS, href: "/engagement/proposal?step=review#strategy-rereview" },
  strategy_terms: { stage: "proposal", todo: "Supply or review strategy minimums", action: "Review minimums", why: "A sleeve purchase needs its minimum supplied or your recorded review.", href: "/engagement/proposal/allocation", place: "Proposal › Allocation desk" },
  advisor_profile: { stage: "deliver", todo: "Add the advisor name and firm", action: "Add your details", why: "Your name and firm appear on every page.", href: "/firm-branding", place: "Firm › Firm & Branding" },
  disclosures_included: { stage: "deliver", todo: "Include the required disclosures", action: "Include disclosures", why: "The final PDF must carry every required disclosure.", href: "/assumptions-disclosures", place: "Firm › Disclosures" },
};

const FALLBACK: Omit<Entry, "todo" | "why" | "action"> = { stage: "proposal", href: "/engagement/deliver/review", place: "Deliver › Approve & present" };

/** The check's count, where its detail leads with one ("3 holding value(s) not yet confirmed"). */
const countIn = (c: ComplianceCheck) => {
  const n = c.detail?.match(/^(\d[\d,]*)\s/)?.[1];
  return n ? Number(n.replace(/,/g, "")) : null;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const COUNTED: Record<string, (n: number) => string> = {
  unverified_holdings: (n) => `Confirm values for ${plural(n, "holding")}`,
  stale_valuations: (n) => `Review ${plural(n, "out-of-date value")}`,
  market_data: (n) => `Review ${plural(n, "placeholder value")}`,
  client_discovery: (n) => `Complete ${plural(n, "required discovery question")}`,
};

/** Final polish P2: approved_recs in the words of its case; never "approve" before a recommendation exists. */
const APPROVED_RECS_STEP: Record<string, Pick<Entry, "todo" | "action"> & Partial<Pick<Entry, "href" | "place">>> = {
  [APPROVED_RECS_DETAIL.none]: { todo: "Prepare the recommendations with Claude, or write your own", action: "Prepare the proposal", href: "/engagement/proposal#prepare", place: "Proposal › Prepare" },
  [APPROVED_RECS_DETAIL.noneApproved]: { todo: "Approve a recommendation", action: "Review recommendations" },
  [APPROVED_RECS_DETAIL.notShown]: { todo: "Show the approved recommendations in the client proposal", action: "Include recommendations" },
};

function itemOf(c: ComplianceCheck, discovery?: DiscoveryTaskFacts): ReadinessItem {
  const e = READINESS_TABLE[c.code];
  const n = countIn(c);
  if (!e) return { code: c.code, kind: "required", ...FALLBACK, todo: c.label, why: c.detail ?? c.label, ...(c.detail ? { detail: c.detail } : {}) };
  const links = c.code === "client_discovery" && discovery?.blocked.length ? { links: discovery.blocked.map((b) => ({ label: b.label, href: questionHref(b.question), issue: b.issue })) } : {};
  const byDetail = c.code === "approved_recs" && c.detail ? APPROVED_RECS_STEP[c.detail] : undefined;
  return { code: c.code, kind: "required", ...e, todo: n != null && COUNTED[c.code] ? COUNTED[c.code](n) : e.todo, ...(c.detail ? { detail: c.detail } : {}), ...links, ...byDetail };
}

const OBJECTIVES = "/engagement/client/goals";
const questionHref = (q: DiscoveryQuestionId) => `${OBJECTIVES}#dq-${q}`;

/** PR 2: what unified readiness needs from discovery, from the engine (computed once by the caller). */
export interface DiscoveryTaskFacts {
  /** Required items open, each with what keeps it open. */
  blocked: { question: DiscoveryQuestionId; label: string; issue: string }[];
  /** Recommended questions shown for this client and not yet discussed. */
  recommendedOpen: { question: DiscoveryQuestionId; label: string }[];
  /** Answers recorded but not reviewed (or changed since), outside the required set. */
  unreviewed: { question: DiscoveryQuestionId; label: string }[];
  /** The new questions' conflicts and missing details: information only. */
  notes: string[];
}

export function discoveryTaskFacts(c: ClientProfile, facts: DiscoveryFacts): DiscoveryTaskFacts {
  const o = discoveryOverview(c, facts);
  const shown = o.sections.flatMap((s) => s.questions);
  const d = extendedDiagnostics(c);
  return {
    blocked: shown.filter((q) => q.requirement === "required" && q.issue != null).map((q) => ({ question: q.id, label: q.label, issue: q.issue! })),
    recommendedOpen: o.recommendedOpen,
    unreviewed: shown.filter((q) => q.requirement !== "required" && (q.status === "recorded" || q.status === "review_stale")).map((q) => ({ question: q.id, label: q.label })),
    notes: [...d.conflicts, ...d.missingDetails],
  };
}

/** What the client brief says, as counts (from clientBrief): never a readiness gate. */
export interface BriefFacts {
  notDiscussed: number;
  unreviewed: number;
  conflicts: string[];
  /** PR 2: discovery's required, recommended and informational items; when given, they replace the counts above. */
  discovery?: DiscoveryTaskFacts;
}

const BRIEF = { href: "/engagement/client/goals#client-discovery", place: "Client › Goals" };

/**
 * FINAL_UI_UX_POLISH_PLAN.md 8m: items that share a remedy (the same action and target) as one row with one button, in
 * the order the first of each appears. Display only: the count and the items are unchanged.
 */
export function foldReadiness(items: readonly ReadinessItem[]): ReadinessItem[][] {
  const rows = new Map<string, ReadinessItem[]>();
  for (const i of items) {
    const key = `${i.action}\u0000${i.href}`;
    rows.set(key, [...(rows.get(key) ?? []), i]);
  }
  return [...rows.values()];
}

export interface ReadinessView {
  /** Failing readiness checks: the only items that gate the final PDF. */
  required: ReadinessItem[];
  optional: ReadinessItem[];
  info: ReadinessItem[];
  /** Required items by stage. */
  byStage: Record<ReadinessStage, ReadinessItem[]>;
  /** The one count: required items, which equals the failing checks. */
  count: number;
  ready: boolean;
}

/**
 * PR 2: the brief facts every readiness surface passes (the screens' panel and the clients list), from the client and
 * the same normalized holdings the checks used, so their links and optional items agree.
 */
export function briefFactsOf(c: ClientProfile, holdings: NormalizedHolding[], classifications: readonly SecurityClassification[] = []): BriefFacts {
  const b = clientBrief(c);
  return { notDiscussed: b.notDiscussed.length, unreviewed: b.counts.answered - b.counts.reviewed, conflicts: b.conflicts, discovery: discoveryTaskFacts(c, discoveryFactsOfNormalized(holdings, classifications)) };
}

export function readinessTasks(checks: ComplianceCheck[], brief: BriefFacts): ReadinessView {
  const dq = brief.discovery;
  const required = checks.filter((c) => !c.passed).map((c) => itemOf(c, dq));
  const byStage = Object.fromEntries(READINESS_STAGES.map((s) => [s, required.filter((i) => i.stage === s)])) as Record<ReadinessStage, ReadinessItem[]>;
  const optional: ReadinessItem[] = [];
  const links = (qs: { question: DiscoveryQuestionId; label: string }[], issue: string) => qs.map((q) => ({ label: q.label, href: questionHref(q.question), issue }));
  if (dq) {
    if (dq.recommendedOpen.length)
      optional.push({ code: "discovery_recommended", kind: "optional", stage: "client", todo: `Discuss ${plural(dq.recommendedOpen.length, "recommended question")}`, action: "Discuss the questions", why: "They improve the analysis. Until then they are unknown, never assumed; they don't block.", ...BRIEF, links: links(dq.recommendedOpen, "Not discussed.") });
    if (dq.unreviewed.length)
      optional.push({ code: "discovery_unreviewed", kind: "optional", stage: "client", todo: `Review ${plural(dq.unreviewed.length, "answer")}`, action: "Review the answers", why: "Claude receives reviewed answers only.", ...BRIEF, links: links(dq.unreviewed, "Recorded but not reviewed.") });
  }
  // Without discovery's items (an older caller), the brief's counts stand in for them.
  if (!dq && brief.notDiscussed > 0)
    optional.push({ code: "brief_not_discussed", kind: "optional", stage: "client", todo: `Discuss ${plural(brief.notDiscussed, "open discovery question")}`, action: "Discuss the questions", why: "Claude and the proposal can rely only on what the client told you.", ...BRIEF });
  if (!dq && brief.unreviewed > 0)
    optional.push({ code: "brief_unreviewed", kind: "optional", stage: "client", todo: `Review ${plural(brief.unreviewed, "answer")}`, action: "Review the answers", why: "Claude receives reviewed answers only.", ...BRIEF });
  const info: ReadinessItem[] = brief.conflicts.length
    ? [{ code: "brief_conflicts", kind: "info", stage: "client", todo: `${plural(brief.conflicts.length, "possible conflict")} in the client's answers`, action: "See the conflicts", why: "The proposal lists them for discussion with the client.", detail: brief.conflicts.join("; "), href: "/engagement/client/goals#client-brief", place: "Client › Goals" }]
    : [];
  if (dq?.notes.length)
    info.push({ code: "discovery_notes", kind: "info", stage: "client", todo: `${plural(dq.notes.length, "note")} on the recommended answers`, action: "See the notes", why: "Information for your discussion with the client; nothing is blocked.", detail: dq.notes.join("; "), ...BRIEF });
  return { required, optional, info, byStage, count: required.length, ready: required.length === 0 };
}
