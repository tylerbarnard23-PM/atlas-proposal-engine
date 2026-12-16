import {
  SECTION_LABEL,
  recordReview,
  requiredDiscovery,
  reviewBlockers,
  type DiscoveryFacts,
  type DiscoverySection,
  type OverviewQuestion,
  type OverviewSection,
} from "@/engines/clientDiscovery";
import type { ClientProfile, DiscoveryQuestionId } from "@/domain/types";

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
