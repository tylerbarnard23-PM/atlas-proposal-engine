import {
  DISCOVERY_DEPENDENCIES,
  SECTION_LABEL,
  answerHash,
  answerState,
  answerValue,
  discoveryOverview,
  questionLabel,
  questionStatus,
  recordAnswer,
  namesPosition,
  recordReview,
  requiredDiscovery,
  reviewBlockers,
  type DiscoveryFacts,
  type DiscoverySection,
  type DiscoveryValues,
  type OverviewQuestion,
  type OverviewSection,
  type ReviewCheck,
} from "@/engines/clientDiscovery";
import { contentHash } from "@/engines/snapshotRecord";
import type { ClientProfile, DiscoveryQuestionId, FxRate, Holding } from "@/domain/types";
import type { SecurityClassification } from "@/domain/classification";
import { discoveryFactsOf } from "@/engines/complianceEngine";

// Discovery guidance (docs/roadmap/DISCOVERY_GUIDANCE.md): what the advisor still has to do, read from the discovery
// evaluator. Which required questions are open, and how many, is the evaluator's answer (discoveryOverview's issue and
// requiredDone, the same values the client_discovery readiness check and unified readiness use). This module only
// explains each open item in plain words, says what kind of work it needs and names the field that resolves it.
// It reads and never writes: no answer, level or review is ever made here.

/** One status word per question: what it means for progress. */
export type PlainStatus = "required" | "needs_review" | "complete" | "optional";
export const PLAIN_STATUS_WORD: Record<PlainStatus, string> = { required: "Required", needs_review: "Needs review", complete: "Complete", optional: "Optional" };

/** What an open required question needs from the advisor. */
export type WorkKind = "answer" | "information" | "rationale" | "review";
const ACTION: Record<WorkKind, string> = { answer: "Answer", information: "Add details", rationale: "Add rationale", review: "Review" };

export interface OutstandingItem {
  question: DiscoveryQuestionId;
  label: string;
  section: DiscoverySection;
  sectionLabel: string;
  kind: WorkKind;
  /** Required while information is missing; Needs review once only the advisor's review is left. */
  status: "required" | "needs_review";
  /** What is missing, in the evaluator's words without the question's name in front. The first is what to do now. */
  missing: string[];
  /** The button's words. */
  action: string;
  /** The field that resolves it, as an id after the editor's prefix (`dq-<field>`), or null when the first empty control does. */
  field: string | null;
}

export interface DiscoveryGuidance {
  items: OutstandingItem[];
  /** Required questions shown for this client. */
  required: number;
  /** Required questions the evaluator no longer holds open. */
  complete: number;
  ready: boolean;
}

/** The evaluator's sentence without "<Question>: " in front, starting with a capital. */
function plain(label: string, text: string): string {
  const s = text.startsWith(`${label}: `) ? text.slice(label.length + 2) : text;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const NOT_SATISFYING = "doesn't answer a required question.";
const ANSWER_FIELD: Partial<Record<DiscoveryQuestionId, string>> = {
  timeHorizon: "timeHorizon-years",
  securitiesToRetain: "securitiesToRetain-list",
  restrictedInvestments: "restrictedInvestments-list",
};

/** Where a detail the evaluator reports is entered, when a single field holds it. */
function detailField(q: DiscoveryQuestionId, detail: string): { kind: WorkKind; field: string | null } {
  if (q === "riskAssessment" && /rationale not recorded/.test(detail)) return { kind: "rationale", field: "riskAssessment-rationale" };
  if (q === "riskAssessment" && /reconciled/.test(detail)) return { kind: "rationale", field: "riskAssessment-reconciliation" };
  return { kind: "information", field: null };
}

/**
 * What the evaluator would still hold open if this answer were reviewed now. The evaluator reports one issue per
 * question and puts "not reviewed" first, so an answer that misses a concentrated position would otherwise only say so
 * after the advisor reviewed it. Asked of a copy (the same recordReview the store uses), never written.
 */
function afterReview(c: ClientProfile, q: DiscoveryQuestionId, facts: DiscoveryFacts | undefined): string | null {
  if (!facts) return null;
  return requiredDiscovery(recordReview(c, "1970-01-01T00:00:00.000Z", [q]), facts).items.find((i) => i.question === q)?.issue ?? null;
}

/** How one open required question is explained; null when the evaluator holds it complete. */
function explain(c: ClientProfile, q: OverviewQuestion, blocker: string | undefined, facts?: DiscoveryFacts): Omit<OutstandingItem, "section" | "sectionLabel"> | null {
  if (q.requirement !== "required" || q.issue == null) return null;
  const base = { question: q.id, label: q.label };
  const make = (kind: WorkKind, missing: string[], field: string | null, action = ACTION[kind]) => ({
    ...base,
    kind,
    status: kind === "review" ? ("needs_review" as const) : ("required" as const),
    missing,
    action,
    field,
  });
  if (q.status === "not_discussed") return make("answer", ["Not discussed yet."], ANSWER_FIELD[q.id] ?? null);
  const issue = plain(q.label, q.issue);
  const beyond = q.state === "unknown" || q.state === "declined";
  if (beyond && q.issue.endsWith(NOT_SATISFYING)) return make("answer", [issue], `${q.id}-answer-instead`, "Record an answer");
  if (beyond && !c.discovery?.answers[q.id]?.note?.trim()) return make("information", [issue], `${q.id}-state-note`, "Add the reason");
  if (blocker) return make("rationale", [blocker], `${q.id}-note`);
  // Missing details come before the review: reviewing alone wouldn't complete the question.
  const details = q.details.map((d) => plain(q.label, d));
  if (details.length) {
    const { kind, field } = detailField(q.id, q.details[0]);
    return make(kind, details, field);
  }
  if (q.status === "recorded" || q.status === "review_stale") {
    const remains = afterReview(c, q.id, facts);
    if (remains) return make("information", [plain(q.label, remains), "Then review it."], null);
    return make("review", [issue], `${q.id}-review`);
  }
  // Reviewed but still open (a concentrated position without an intent): the evaluator's sentence says what.
  return make("information", [issue], null);
}

/** Every open required question for this client, in questionnaire order, with the evaluator's count. */
export function outstandingDiscovery(c: ClientProfile, overview: { sections: OverviewSection[]; ready: boolean }, facts?: DiscoveryFacts): DiscoveryGuidance {
  const all = overview.sections.flatMap((s) => s.questions);
  const blockers = new Map(
    reviewBlockers(
      c,
      all.map((q) => q.id),
    ).map((b) => [b.question, b.reason]),
  );
  const items: OutstandingItem[] = [];
  for (const s of overview.sections)
    for (const q of s.questions) {
      const e = explain(c, q, blockers.get(q.id), facts);
      if (e) items.push({ ...e, section: s.id, sectionLabel: SECTION_LABEL[s.id] });
    }
  return {
    items,
    required: overview.sections.reduce((n, s) => n + s.required, 0),
    complete: overview.sections.reduce((n, s) => n + s.requiredDone, 0),
    ready: overview.ready,
  };
}

/** One question's explanation, for its own editor: what is still needed, or null when nothing is. */
export function explainQuestion(c: ClientProfile, q: OverviewQuestion, facts?: DiscoveryFacts) {
  return explain(c, q, reviewBlockers(c, [q.id])[0]?.reason, facts);
}

/** The plain status of any question shown: required ones from the evaluator's issue, others never block. */
export function plainStatus(c: ClientProfile, q: OverviewQuestion, facts?: DiscoveryFacts): PlainStatus {
  if (q.requirement === "required") {
    if (q.issue == null) return "complete";
    const blocker = reviewBlockers(c, [q.id])[0]?.reason;
    return explain(c, q, blocker, facts)?.status ?? "required";
  }
  if (q.status === "not_discussed") return "optional";
  return q.status === "reviewed" ? "complete" : "needs_review";
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/**
 * Why an answer the advisor reviewed needs another review (20 Dec), read from the answers' own dates: the supporting
 * answers the overall risk assessment rests on that changed after its review, the positions Keep added to Securities to
 * retain, or the review date. Null unless the answer changed since its review. Never writes.
 */
export function staleReason(c: ClientProfile, q: DiscoveryQuestionId, facts?: DiscoveryFacts): string | null {
  if (questionStatus(c, q) !== "review_stale") return null;
  const answers = c.discovery?.answers;
  const reviewedAt = answers?.[q]?.review?.reviewedAt;
  if (!reviewedAt) return null;
  const changedAfter = (d: DiscoveryQuestionId) => (answers?.[d]?.updatedAt ?? "") > reviewedAt;
  if (q === "riskAssessment") {
    const changed = (DISCOVERY_DEPENDENCIES.riskAssessment ?? []).filter(changedAfter);
    if (changed.length)
      return `${list(changed.map(questionLabel))} changed after your review, and your assessment rests on ${changed.length === 1 ? "it" : "them"}. Check the assessment, then confirm it again.`;
  }
  if (q === "securitiesToRetain" || q === "concentrations") {
    // Keep and Securities to retain are one fact (UI polish PR 5, 8o): the same timestamp means one write changed both.
    const other = q === "securitiesToRetain" ? "concentrations" : "securitiesToRetain";
    const at = answers?.[q]?.updatedAt;
    if (at && at === answers?.[other]?.updatedAt) {
      const retain = answerValue(c, "securitiesToRetain")?.securities ?? [];
      const kept = (answerValue(c, "concentrations")?.positions ?? []).filter((p) => p.intent === "keep" && retain.some((r) => namesPosition(r, p)));
      const names = kept.map((p) => p.label?.trim() || facts?.concentratedPositions.find((f) => f.key.trim().toUpperCase() === p.key.trim().toUpperCase())?.label || p.key);
      const what = q === "securitiesToRetain" ? "Check the list, then confirm it again." : "Check the positions, then confirm them again.";
      return names.length
        ? `Changed together with ${questionLabel(other)}: Keep for ${list(names)} is recorded in both. ${what}`
        : `Changed together with ${questionLabel(other)}. ${what}`;
    }
  }
  return `Changed since your review on ${day(reviewedAt)}. Check the answer, then confirm it again.`;
}

/**
 * UI polish PR 5 (8d): the one line of guidance at the top of an open section, from its state: what the advisor does
 * next in this section. The section header keeps its status; the questionnaire header keeps the one overall count.
 */
export function sectionGuidance(s: Pick<OverviewSection, "required" | "requiredDone" | "questions">): string {
  if (s.required === 0) return "Nothing here is required. Record what the client tells you.";
  if (s.requiredDone >= s.required)
    return s.questions.some((q) => q.requirement !== "required") ? "Complete. Any questions below are optional." : "Complete. Every required answer is reviewed.";
  const required = s.questions.filter((q) => q.requirement === "required");
  if (required.some((q) => q.status === "not_discussed")) return "Record the client's answer to each required question, then review it.";
  return "Check each answer, then review the section.";
}

/** Guided mode's next step: the next open question after this one in questionnaire order, then an earlier one. */
export function guidedNext(guide: Pick<DiscoveryGuidance, "items">, order: DiscoveryQuestionId[], q: DiscoveryQuestionId): DiscoveryQuestionId | null {
  const at = order.indexOf(q);
  const open = guide.items.map((i) => i.question).filter((x) => x !== q);
  return open.find((x) => order.indexOf(x) > at) ?? open[0] ?? null;
}

/**
 * The advisor's own edits still being typed (a list not yet committed), by question. Applied to what is displayed with
 * the store's own recordAnswer, so a fingerprint covers exactly what the advisor sees on screen.
 */
export type PendingEdits = Partial<{ [Q in DiscoveryQuestionId]: DiscoveryValues[Q] }>;

/** What the advisor sees: the displayed answers with their own pending edits applied (no other tab's change). */
export function displayedClient(displayed: ClientProfile, pending: PendingEdits = {}, facts?: DiscoveryFacts): ClientProfile {
  let c = displayed;
  // With the portfolio's facts, as the store records the edit (a Keep added through Securities to retain, PR 5 8o).
  for (const [q, v] of Object.entries(pending) as [DiscoveryQuestionId, DiscoveryValues[DiscoveryQuestionId]][]) {
    if (v !== undefined) c = recordAnswer(c, q, v, "1970-01-01T00:00:00.000Z", facts);
  }
  return c;
}

/**
 * Codex P2 on #178: the fingerprint of each listed answer as the advisor sees it, taken when a review control is pressed
 * and before any commit can adopt another tab's save. A review is dated only if the answer still has this fingerprint.
 */
export function displayedFingerprints(displayed: ClientProfile, questions: readonly DiscoveryQuestionId[], pending: PendingEdits = {}, facts?: DiscoveryFacts): Partial<Record<DiscoveryQuestionId, string>> {
  const c = displayedClient(displayed, pending, facts);
  return Object.fromEntries(questions.map((q) => [q, answerHash(c, q)]));
}

const BASIS_OF = (q: DiscoveryQuestionId) => (q === "riskAssessment" ? (DISCOVERY_DEPENDENCIES.riskAssessment ?? []) : []);
const same = (a: unknown, b: unknown) => contentHash(a ?? null) === contentHash(b ?? null);

/**
 * What changed in an answer's fingerprint between what was shown and what is on file now, in the advisor's words: "the
 * answer", "the clarification", "its status", or the supporting answer the overall assessment rests on.
 */
export function changedSinceShown(before: ClientProfile, after: ClientProfile, q: DiscoveryQuestionId): string[] {
  const parts: string[] = [];
  if (!same(answerValue(before, q), answerValue(after, q))) parts.push("the answer");
  if (!same(before.discovery?.answers[q]?.note, after.discovery?.answers[q]?.note)) parts.push("the clarification");
  if (answerState(before, q) !== answerState(after, q)) parts.push("its status");
  for (const d of BASIS_OF(q)) {
    const tuple = (c: ClientProfile) => [answerState(c, d), answerValue(c, d), c.discovery?.answers[d]?.note ?? null];
    if (!same(tuple(before), tuple(after))) parts.push(questionLabel(d));
  }
  return parts;
}

/**
 * The recovery instruction when an answer changed after it was shown: what changed, then check it and press again, in
 * the words of the control pressed (Confirm & next confirms; Mark reviewed and the section and bulk reviews review).
 */
export function changedMessage(q: DiscoveryQuestionId, parts: string[], action: "confirm" | "review" = "confirm"): string {
  const [lead, again] = action === "confirm" ? ["Not confirmed", "confirm again"] : ["Not reviewed", "review it again"];
  if (!parts.length) return `${lead}: this answer changed after it was shown, perhaps in another tab. Check it, then ${again}.`;
  const basis = parts.filter((p) => BASIS_OF(q).some((d) => questionLabel(d) === p));
  const rests = basis.length ? `, and your assessment rests on ${basis.length === 1 ? "it" : "them"}` : "";
  return `${lead}: ${list(parts)} changed in another tab after this was shown${rests}. Check it, then ${again}.`;
}

export type GuidedConfirmResult = { ok: true } | { ok: false; reason: string; changed?: true };

/**
 * Confirm & next (Codex P2 on #178): the expected fingerprint is what was displayed when the advisor pressed, with their
 * own pending edit, never the store after the commit (which may have adopted another tab's save). The pending edit is
 * then committed and the store dates the review only if the answer on file still has that fingerprint. When it doesn't,
 * the reason names what changed.
 */
export function guidedConfirm(args: {
  question: DiscoveryQuestionId;
  displayed: ClientProfile;
  pending: PendingEdits;
  commitPending: () => void;
  confirm: (question: DiscoveryQuestionId, shownHash: string) => ReviewCheck;
  current: () => ClientProfile;
  facts?: DiscoveryFacts;
}): GuidedConfirmResult {
  const { question: q, displayed, pending } = args;
  const shownClient = displayedClient(displayed, pending, args.facts);
  const shown = answerHash(shownClient, q);
  args.commitPending();
  const result = args.confirm(q, shown);
  if (result.ok) return result;
  const now = args.current();
  if (answerHash(now, q) === shown) return result;
  return { ok: false, reason: changedMessage(q, changedSinceShown(shownClient, now, q)), changed: true };
}

/**
 * Final polish P2: the one discovery progress figure shown outside the questionnaire, from the evaluator's required
 * set (the same count the questionnaire shows). Replaces the legacy "N of 10 objectives answered / reviewed" figures.
 */
export function discoveryCountText(g: Pick<DiscoveryGuidance, "ready" | "required" | "complete">): string {
  return g.ready ? `All ${g.required} required discovery questions complete` : `${g.complete} of ${g.required} required discovery questions complete`;
}

/**
 * Final polish P2 (acceptance run, 22 Dec): an approved version's discovery count, from the client profile and holdings
 * it froze, by the same evaluator the live screens use. Null for a version approved before the discovery questionnaire,
 * which keeps its older wording. Display only: the version and its documents are unchanged.
 */
export function frozenDiscoveryCountText(s: {
  inputs: { client: ClientProfile; holdings: Holding[]; fxRates: FxRate[]; classifications?: readonly SecurityClassification[] };
}): string | null {
  const c = s.inputs.client;
  if (!c.discovery) return null;
  const facts = discoveryFactsOf(s.inputs.holdings, s.inputs.fxRates, c.proposalOutputCurrency || "USD", s.inputs.classifications ?? []);
  return discoveryCountText(outstandingDiscovery(c, discoveryOverview(c, facts), facts));
}
