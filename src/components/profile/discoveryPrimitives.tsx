import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Input";
import { CURRENCIES } from "@/domain/currencyConfigs";
import {
  ALL_QUESTIONS,
  STATE_WORDS,
  answerState,
  answerValue,
  questionLabel,
  questionStatus,
  reviewCompletes,
  type DiscoveryFacts,
  type OverviewQuestion,
  type QuestionStatus,
} from "@/engines/clientDiscovery";
import type { ClientProfile, CurrencyCode, DiscoveryFrequency, DiscoveryLevel, DiscoveryQuestionId } from "@/domain/types";
import { cn } from "@/utils/cn";
import { discoveryFactsOf } from "@/engines/complianceEngine";
import { ChoiceButtons, type Choice } from "./ChoiceButtons";
import {
  PLAIN_STATUS_WORD,
  changedMessage,
  changedSinceShown,
  displayedClient,
  displayedFingerprints,
  explainQuestion,
  plainStatus,
  staleReason,
  type PendingEdits,
  type PlainStatus,
} from "./discoveryGuidance";

// PR 2 (docs/roadmap/DISCOVERY_SCREENS.md): the pieces every discovery editor shares. A question shows its requirement
// and what keeps it open only inside the sectioned questionnaire (the overview context); on Claude's question card it
// stays the plain editor it was.

export const NOT = "__not_discussed" as const;
export type Not = typeof NOT;
export const notChoice: Choice<Not> = {
  value: NOT,
  label: "Not discussed yet",
  reset: true,
};
export const LEVELS: Choice<DiscoveryLevel>[] = [
  { value: "low", label: "Low" },
  { value: "moderate", label: "Moderate" },
  { value: "high", label: "High" },
];
export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

/**
 * Task 6: where the editors are used. On Client objectives (the default) an answer is recorded and reviewed later; on
 * Claude's question card it is the advisor's reviewed answer to that question (answerReviewed), under its own IDs.
 */
export interface DiscoveryEditing {
  prefix: string;
  reviewed: boolean;
}
const Editing = React.createContext<DiscoveryEditing>({
  prefix: "dq",
  reviewed: false,
});
export const DiscoveryEditingProvider = Editing.Provider;
export function useEditing() {
  const e = React.useContext(Editing);
  const record = useAtlasStore((s) => s.setDiscoveryAnswer);
  const reviewed = useAtlasStore((s) => s.answerReviewed);
  const notDiscussed = useAtlasStore((s) => s.setDiscoveryNotDiscussed);
  return {
    P: e.prefix,
    setAnswer: e.reviewed ? reviewed : record,
    notDiscussed,
  };
}

/** The sectioned questionnaire's view of each question (requirement, open issue, gaps) and the portfolio facts. */
export interface DiscoveryOverviewValue {
  questions: Map<DiscoveryQuestionId, OverviewQuestion>;
  facts: DiscoveryFacts;
}
const Overview = React.createContext<DiscoveryOverviewValue | null>(null);
export const DiscoveryOverviewProvider = Overview.Provider;
export const useOverview = () => React.useContext(Overview);
/** False on the guided step, where Confirm & next is the review: the per-question Mark reviewed isn't shown there. */
const ReviewControl = React.createContext(true);
export const ReviewControlProvider = ReviewControl.Provider;

/**
 * Codex P2 on #178: the advisor's edits still being typed (a list not yet committed), by question. Each such field
 * registers how to read its pending value; a review control reads them all when it is pressed, so the fingerprint it
 * sends is what the advisor sees, own edits included.
 */
type PendingRegistry = Map<DiscoveryQuestionId, () => unknown>;
const Pending = React.createContext<PendingRegistry | null>(null);
export function PendingEditsProvider({ children }: { children: React.ReactNode }) {
  const [registry] = React.useState<PendingRegistry>(() => new Map());
  return <Pending.Provider value={registry}>{children}</Pending.Provider>;
}
function pendingOf(registry: PendingRegistry | null): PendingEdits {
  const out: Record<string, unknown> = {};
  for (const [q, read] of registry ?? []) {
    const v = read();
    if (v !== undefined) out[q] = v;
  }
  return out as PendingEdits;
}
/** Registers a field's pending value (undefined when nothing is pending) for as long as the field is on screen. */
export function useRegisterPending(q: DiscoveryQuestionId, read: () => unknown) {
  const registry = React.useContext(Pending);
  const latest = React.useRef(read);
  latest.current = read;
  React.useEffect(() => {
    if (!registry) return;
    const reader = () => latest.current();
    registry.set(q, reader);
    return () => {
      if (registry.get(q) === reader) registry.delete(q);
    };
  }, [registry, q]);
}

export interface ShownOnPress {
  /** The displayed answers with the advisor's own pending edits applied. */
  displayed: ClientProfile;
  pending: PendingEdits;
  /** Each reviewed question's fingerprint as displayed. */
  shown: Partial<Record<DiscoveryQuestionId, string>>;
  /** The portfolio's concentration facts the store records an edit with. */
  facts: DiscoveryFacts;
}
/**
 * Commits a field edit still being typed by moving focus from the field to the review control that was pressed. The
 * field's own blur handler records the edit synchronously, so the store holds it before the review runs.
 */
export function commitFieldEdit(control: EventTarget | null) {
  const active = typeof document === "undefined" ? null : document.activeElement;
  if (!(active instanceof HTMLElement) || active === control) return;
  active.blur();
  if (control instanceof HTMLElement) control.focus({ preventScroll: true });
}

/**
 * What was on screen when a review control was pressed (Codex P2 on #178). A mouse or touch press is read on pointerdown,
 * before a field's commit adopts another tab's save; a keyboard press (no pointer) reads the current render, which is
 * what the advisor sees. `questions` picks the answers to review from the displayed client, the advisor's own pending
 * edits included, so an edited answer that was reviewed is reviewed again on the same press (Codex P2 on 2f2f5c9).
 * The press keeps focus in the field until the click: committing the edit earlier could change the layout (a new
 * outstanding item) and move the control from under the pointer, losing the click. `take` commits the edit first.
 * Spread `bind` on the control and call `take` in its click handler.
 */
export function useShownOnPress(client: ClientProfile, questions: (displayed: ClientProfile) => readonly DiscoveryQuestionId[]) {
  const registry = React.useContext(Pending);
  const captured = React.useRef<ShownOnPress | null>(null);
  const compute = (): ShownOnPress => {
    const pending = pendingOf(registry);
    const s = useAtlasStore.getState();
    const facts = discoveryFactsOf(s.holdings, s.fxRates, s.client.proposalOutputCurrency, s.classifications);
    const displayed = displayedClient(client, pending, facts);
    return { displayed, pending, facts, shown: displayedFingerprints(client, questions(displayed), pending, facts) };
  };
  return {
    bind: {
      onPointerDown: () => {
        captured.current = compute();
      },
      onMouseDown: (e: React.MouseEvent) => {
        e.preventDefault();
      },
      onPointerCancel: () => {
        captured.current = null;
      },
    },
    take: (e: React.MouseEvent): ShownOnPress => {
      const c = e.detail > 0 ? captured.current : null;
      captured.current = null;
      const at = c ?? compute();
      commitFieldEdit(e.currentTarget);
      return at;
    },
  };
}

/**
 * A "changed in another tab" message, kept while any answer it names is still unreviewed. It is cleared once they are
 * all reviewed, so it never comes back later when the advisor edits one of those answers themselves.
 */
export function useChangedMessage<T extends { ids: readonly DiscoveryQuestionId[] }>(client: ClientProfile) {
  const [changed, setChanged] = React.useState<T | null>(null);
  const settled = changed !== null && changed.ids.every((q) => questionStatus(client, q) === "reviewed");
  React.useEffect(() => {
    if (settled) setChanged(null);
  }, [settled]);
  return [settled ? null : changed, setChanged] as const;
}

/** The recovery instruction for answers a section or bulk review left alone because they changed after being shown. */
export function changedSummary(changed: readonly DiscoveryQuestionId[], before: ClientProfile, after: ClientProfile): string | null {
  if (!changed.length) return null;
  if (changed.length === 1) return changedMessage(changed[0], changedSinceShown(before, after, changed[0]), "review");
  const names = changed.map(questionLabel);
  return `Not reviewed: ${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} changed in another tab after they were shown. Check them, then review again.`;
}

export function StatusBadge({ status, reviewedAt }: { status: QuestionStatus; reviewedAt?: string }) {
  if (status === "not_discussed") return <Badge tone="neutral">Not discussed yet</Badge>;
  if (status === "recorded") return <Badge tone="warning">Recorded · not reviewed</Badge>;
  if (status === "review_stale") return <Badge tone="warning">Changed since review</Badge>;
  return <Badge tone="positive">Reviewed{reviewedAt ? ` ${fmtDate(reviewedAt)}` : ""}</Badge>;
}

const REQUIREMENT_STYLE = {
  required: "bg-navy-50 text-navy-800 ring-navy-200",
  recommended: "bg-white text-ink-700 ring-ink-200",
  optional: "bg-white text-ink-500 ring-ink-100",
} as const;
const REQUIREMENT_WORD = {
  required: "Required",
  recommended: "Recommended",
  optional: "Optional",
} as const;

/** Required, Recommended or Optional, in sentence case: what the question means for readiness. */
export function RequirementTag({ requirement }: { requirement: OverviewQuestion["requirement"] }) {
  return (
    <span
      className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-2xs font-medium ring-1 ring-inset", REQUIREMENT_STYLE[requirement])}
      data-testid="requirement"
    >
      {REQUIREMENT_WORD[requirement]}
    </span>
  );
}

const PLAIN_STYLE: Record<PlainStatus, string> = {
  required: "bg-warning-50 text-warning-600 ring-warning-500/40",
  needs_review: "bg-navy-50 text-navy-800 ring-navy-200",
  complete: "bg-positive-50 text-positive-600 ring-positive-500/30",
  optional: "bg-white text-ink-500 ring-ink-200",
};

/**
 * Discovery guidance: one plain status per question. Required (information missing), Needs review (answered but not
 * reviewed, or changed since), Complete (answered and reviewed) or Optional (never blocks).
 */
export function PlainStatusBadge({ status }: { status: PlainStatus }) {
  return (
    <span
      className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-2xs font-medium ring-1 ring-inset", PLAIN_STYLE[status])}
      data-testid="plain-status"
      data-plain-status={status}
    >
      {PLAIN_STATUS_WORD[status]}
    </span>
  );
}

/**
 * The advisor's review of one answer: only on their click, and only when the review would complete it (the one review
 * rule, reviewCompletes, that Review section, Review all ready answers and Confirm & next also use).
 */
function MarkReviewed({ q, client, facts }: { q: DiscoveryQuestionId; client: ClientProfile; facts: DiscoveryFacts }) {
  const { P } = useEditing();
  const review = useAtlasStore((s) => s.recordDiscoveryReview);
  const press = useShownOnPress(client, () => [q]);
  // Set when the answer changed after it was shown (another tab): shown until the answer is reviewed.
  const [changedAt, setChanged] = useChangedMessage<{ ids: DiscoveryQuestionId[]; text: string }>(client);
  const changed = changedAt?.text ?? null;
  const check = reviewCompletes(client, q, facts);
  const L = questionLabel(q);
  const reason = check.ok ? null : check.reason.startsWith(`${L}: `) ? check.reason.charAt(L.length + 2).toUpperCase() + check.reason.slice(L.length + 3) : check.reason;
  const stale = questionStatus(client, q) === "review_stale";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-dashed border-ink-100 pt-2.5">
      <Button
        size="sm"
        variant="secondary"
        id={`${P}-${q}-review`}
        disabled={!check.ok}
        aria-describedby={`${P}-${q}-review-help`}
        {...press.bind}
        onClick={(e) => {
          const at = press.take(e);
          const r = review(at.shown);
          const text = r.changed.length ? changedSummary(r.changed, at.displayed, useAtlasStore.getState().client) : null;
          setChanged(text ? { ids: r.changed, text } : null);
        }}
        data-testid={`mark-reviewed-${q}`}
      >
        Mark reviewed
      </Button>
      <span id={`${P}-${q}-review-help`} className="text-2xs text-ink-500">
        {reason ? `Not yet: ${reason}` : stale ? "Changed since your review. Check the answer, then date your review again." : "Dates your review of this answer."}
      </span>
      {changed && questionStatus(client, q) !== "reviewed" && (
        <p role="alert" className="w-full text-2xs text-warning-600" data-testid={`review-changed-${q}`}>
          {changed}
        </p>
      )}
    </div>
  );
}

/** One question: heading, requirement, status, what keeps it open, and the editor (or its Unknown or Declined note). */
export function Question({
  q,
  client,
  title,
  help,
  why,
  children,
}: {
  q: DiscoveryQuestionId;
  client: ClientProfile;
  title: string;
  help?: string;
  /** For a conditional question: why it is shown for this client. */
  why?: string;
  children: React.ReactNode;
}) {
  const { P } = useEditing();
  const overview = useOverview();
  const ov = overview?.questions.get(q);
  const status = questionStatus(client, q);
  const state = answerState(client, q);
  const reviewedAt = client.discovery?.answers[q]?.review?.reviewedAt;
  const allowed = ALL_QUESTIONS.find((x) => x.id === q)!.states;
  const beyond = state === "unknown" || state === "declined";
  // What keeps a required item open, then any other gaps in what was recorded (never blocking unless required), without
  // the question's own name in front and without repeating what the status badge already says.
  const L = questionLabel(q);
  const strip = (x: string) => (x.startsWith(`${L}: `) ? x.charAt(L.length + 2).toUpperCase() + x.slice(L.length + 3) : x);
  const open = (ov && status !== "not_discussed" ? [...(ov.issue ? [ov.issue] : []), ...ov.details.filter((d) => d !== ov.issue)] : [])
    .filter((x) => !x.endsWith(": recorded but not reviewed by the advisor."))
    .map(strip);
  // What a review alone wouldn't settle (a concentrated position without an intent), from the same evaluator.
  const guidance = ov ? explainQuestion(client, ov, overview?.facts) : null;
  if (guidance?.kind === "information" && (status === "recorded" || status === "review_stale"))
    for (const m of guidance.missing) if (m !== "Then review it." && !open.includes(m)) open.push(m);
  const plain = ov ? plainStatus(client, ov, overview?.facts) : null;
  const showReview = React.useContext(ReviewControl);
  // Why a reviewed answer needs another review (on the guided step the step itself says so).
  const again = ov && showReview ? staleReason(client, q, overview?.facts) : null;
  return (
    <section
      aria-labelledby={`${P}-${q}`}
      className="space-y-2.5 scroll-mt-24 rounded-md transition-shadow data-[highlight=true]:ring-2 data-[highlight=true]:ring-gold-400 data-[highlight=true]:ring-offset-4"
      data-question={q}
      data-prefix={P}
      data-plain-status={plain ?? undefined}
      data-status={status}
      data-state={state}
      data-requirement={ov?.requirement}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={`${P}-${q}`} className="text-sm font-semibold text-ink-900">
          {title}
        </h3>
        {plain ? (
          <>
            <PlainStatusBadge status={plain} />
            {status === "reviewed" && reviewedAt && <span className="text-2xs text-ink-500">Reviewed {fmtDate(reviewedAt)}</span>}
            {ov!.requirement !== "required" && plain !== "optional" && <span className="text-2xs text-ink-500">Doesn’t block progress</span>}
          </>
        ) : (
          <StatusBadge status={status} reviewedAt={status === "reviewed" ? reviewedAt : undefined} />
        )}
      </div>
      {why && (
        <p className="text-2xs text-navy-700" data-testid={`why-${q}`}>
          {why}
        </p>
      )}
      {help && <p className="max-w-prose text-2xs text-ink-500">{help}</p>}
      {again && (
        <p className="max-w-prose text-2xs text-navy-700" data-testid={`stale-reason-${q}`}>
          {again}
        </p>
      )}
      {open.length > 0 && (
        <ul className="space-y-0.5 text-2xs text-warning-600" data-testid={`open-${q}`}>
          {open.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      {ov && beyond ? <StateNote q={q} client={client} state={state} /> : children}
      {ov && !beyond && allowed.length > 0 && (
        <div className="pt-1">
          <CantAnswer q={q} client={client} allowed={allowed} />
        </div>
      )}
      {ov && showReview && (status === "recorded" || status === "review_stale") && <MarkReviewed q={q} client={client} facts={overview!.facts} />}
    </section>
  );
}

const STATE_CHOICE: Record<"unknown" | "declined", string> = {
  unknown: "Doesn’t know, or not available yet",
  declined: "Chose not to say",
};

/** Unknown or Declined as recorded: the note saying why, editable, and the way back to recording an answer. */
function StateNote({ q, client, state }: { q: DiscoveryQuestionId; client: ClientProfile; state: "unknown" | "declined" }) {
  const { P, notDiscussed } = useEditing();
  const set = useAtlasStore((s) => s.setDiscoveryState);
  const note = client.discovery?.answers[q]?.note ?? "";
  return (
    <div className="rounded-md bg-slatey-50 px-3 py-2.5 ring-1 ring-inset ring-ink-100 space-y-2" data-testid={`state-${q}`}>
      <p className="text-[13px] text-ink-800">
        <span className="font-medium">{STATE_WORDS[state]}.</span> No value is recorded or assumed for this question.
      </p>
      <div>
        <Label htmlFor={`${P}-${q}-state-note`}>Why (needed before review)</Label>
        <Input id={`${P}-${q}-state-note`} value={note} onChange={(e) => set(q, state, e.target.value)} aria-invalid={!note.trim() || undefined} />
      </div>
      <button
        type="button"
        id={`${P}-${q}-answer-instead`}
        className="text-2xs font-medium text-navy-700 underline underline-offset-2 hover:text-navy-900"
        onClick={() => notDiscussed(q)}
      >
        Record an answer instead
      </button>
    </div>
  );
}

/** The quiet way to record that the client can't or won't answer, with the note it needs. */
function CantAnswer({ q, client, allowed }: { q: DiscoveryQuestionId; client: ClientProfile; allowed: ("unknown" | "declined")[] }) {
  const { P } = useEditing();
  const set = useAtlasStore((s) => s.setDiscoveryState);
  const [open, setOpen] = React.useState(false);
  const [choice, setChoice] = React.useState<"unknown" | "declined">(allowed[0]);
  const [note, setNote] = React.useState("");
  if (!open)
    return (
      <button
        type="button"
        className="text-2xs font-medium text-ink-600 underline decoration-ink-300 underline-offset-2 hover:text-ink-900"
        onClick={() => setOpen(true)}
        data-testid={`cant-answer-${q}`}
      >
        {allowed.includes("declined") ? "Client can’t or won’t answer" : "Client doesn’t know yet"}
      </button>
    );
  const replaces = answerValue(client, q) != null;
  return (
    <div className="rounded-md px-3 py-2.5 ring-1 ring-inset ring-ink-200 space-y-2">
      <p id={`${P}-${q}-state`} className="text-2xs font-medium text-ink-700">
        Record instead of an answer
      </p>
      {allowed.length > 1 && (
        <ChoiceButtons
          labelledBy={`${P}-${q}-state`}
          choices={allowed.map((s) => ({ value: s, label: STATE_CHOICE[s] }))}
          selected={[choice]}
          onSelect={setChoice}
        />
      )}
      <div>
        <Label htmlFor={`${P}-${q}-state-new`}>Why (required)</Label>
        <Input id={`${P}-${q}-state-new`} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {replaces && <p className="text-2xs text-warning-600">This replaces the answer recorded now.</p>}
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={!note.trim()}
          onClick={() => {
            set(q, choice, note.trim());
            setOpen(false);
            setNote("");
          }}
        >
          Record as {STATE_WORDS[choice].toLowerCase()}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

export function Clarification({
  q,
  client,
  label = "Clarification (optional)",
}: {
  q: Exclude<DiscoveryQuestionId, "otherConstraints">;
  client: ClientProfile;
  label?: string;
}) {
  const set = useAtlasStore((s) => s.setDiscoveryClarification);
  const { P } = useEditing();
  if (answerValue(client, q) == null) return null;
  return (
    <div>
      <Label htmlFor={`${P}-${q}-note`}>{label}</Label>
      <Input id={`${P}-${q}-note`} value={client.discovery?.answers[q]?.note ?? ""} onChange={(e) => set(q, e.target.value)} />
    </div>
  );
}

/** What a typed number means (PR #110 review): empty, a valid value of 0 or more, or invalid with the reason. */
export type NumberEdit = { kind: "empty" } | { kind: "valid"; value: number } | { kind: "invalid"; error: string };

/** Limits a number field checks before recording, matching the persisted schema (#159 review: ages are whole numbers from 0 to 130). */
export interface NumberLimits {
  min?: number;
  max?: number;
  integer?: boolean;
}

export function numberFieldEdit(text: string, limits: number | NumberLimits = 0): NumberEdit {
  const { min = 0, max, integer = false } = typeof limits === "number" ? { min: limits } : limits;
  const range = max !== undefined ? `Enter ${integer ? "a whole number" : "a number"} from ${min} to ${max}.` : null;
  const raw = text.replace(/[,\s]/g, "");
  if (raw === "") return { kind: "empty" };
  if (/^-/.test(raw)) return { kind: "invalid", error: range ?? `Enter ${min} or more.` };
  if (!/^\d+(\.\d*)?$/.test(raw))
    return {
      kind: "invalid",
      error: "Enter a number, for example 150000 or 150,000.",
    };
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min) return { kind: "invalid", error: range ?? `Enter ${min} or more.` };
  if (integer && !Number.isInteger(value)) return { kind: "invalid", error: range ?? "Enter a whole number." };
  if (max !== undefined && value > max) return { kind: "invalid", error: range! };
  return { kind: "valid", value };
}

/**
 * A number typed by the advisor: recorded when valid, never prefilled from an older value. An invalid or cleared
 * entry records no value (onValue(undefined)), so an older answer and its review can't stand behind a field that
 * shows something else; the typed text stays on screen with its error until it is corrected or cleared.
 */
export function NumberField({
  id,
  label,
  value,
  onValue,
  min = 0,
  max,
  integer = false,
}: {
  id: string;
  label: string;
  value: number | undefined;
  onValue: (n: number | undefined) => void;
} & NumberLimits) {
  const [text, setText] = React.useState(value == null ? "" : String(value));
  const limits: NumberLimits = { min, max, integer };
  const edit = numberFieldEdit(text, limits);
  // Follow the stored value when it changes elsewhere, but keep what the advisor is typing when it already says the same (or is invalid).
  React.useEffect(() => {
    setText((t) => {
      const e = numberFieldEdit(t, { min, max, integer });
      if (e.kind === "valid" && e.value === value) return t;
      if (e.kind === "invalid" && value == null) return t;
      return value == null ? "" : String(value);
    });
  }, [value, min, max, integer]);
  const errorId = `${id}-error`;
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        inputMode="decimal"
        value={text}
        aria-invalid={edit.kind === "invalid" || undefined}
        aria-describedby={edit.kind === "invalid" ? errorId : undefined}
        onChange={(e) => {
          setText(e.target.value);
          const next = numberFieldEdit(e.target.value, limits);
          onValue(next.kind === "valid" ? next.value : undefined);
        }}
      />
      {edit.kind === "invalid" && (
        <p id={errorId} role="alert" className="mt-1 text-2xs text-negative-600" data-testid={`${id}-invalid`}>
          {edit.error} Nothing is recorded until this is corrected.
        </p>
      )}
    </div>
  );
}

export function CurrencyField({
  id,
  label = "Currency",
  value,
  onValue,
}: {
  id: string;
  label?: string;
  value: CurrencyCode | undefined;
  onValue: (c: CurrencyCode | undefined) => void;
}) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Select id={id} value={value ?? ""} onChange={(e) => onValue((e.target.value || undefined) as CurrencyCode | undefined)}>
        <option value="">Not recorded</option>
        {CURRENCIES.map((c) => (
          <option key={c.code} value={c.code}>
            {c.code}
          </option>
        ))}
      </Select>
    </div>
  );
}

/** A select whose first option records nothing: a value is only ever the advisor's choice. */
export function OptionField<T extends string>({
  id,
  label,
  value,
  options,
  onValue,
}: {
  id: string;
  label: string;
  value: T | undefined;
  options: Record<T, string>;
  onValue: (v: T | undefined) => void;
}) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Select id={id} value={value ?? ""} onChange={(e) => onValue((e.target.value || undefined) as T | undefined)}>
        <option value="">Not recorded</option>
        {(Object.keys(options) as T[]).map((k) => (
          <option key={k} value={k}>
            {options[k]}
          </option>
        ))}
      </Select>
    </div>
  );
}

export function TextField({
  id,
  label,
  value,
  onValue,
  type = "text",
  multiline,
}: {
  id: string;
  label: string;
  value: string | undefined;
  onValue: (v: string | undefined) => void;
  type?: "text" | "date";
  multiline?: boolean;
}) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      {multiline ? (
        <Textarea id={id} rows={2} value={value ?? ""} onChange={(e) => onValue(e.target.value || undefined)} />
      ) : (
        <Input id={id} type={type} value={value ?? ""} onChange={(e) => onValue(e.target.value || undefined)} />
      )}
    </div>
  );
}

/** Yes, No or nothing recorded. */
export function YesNo({ id, label, value, onValue }: { id: string; label: string; value: boolean | undefined; onValue: (v: boolean | undefined) => void }) {
  return (
    <div>
      <p id={id} className="mb-1 text-2xs font-medium text-ink-700">
        {label}
      </p>
      <ChoiceButtons
        labelledBy={id}
        choices={[
          { value: "yes", label: "Yes" },
          { value: "no", label: "No" },
        ]}
        selected={value == null ? [] : [value ? "yes" : "no"]}
        onSelect={(c) => onValue(value === (c === "yes") ? undefined : c === "yes")}
      />
    </div>
  );
}

export const FREQUENCIES: Record<DiscoveryFrequency, string> = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  annually: "Annually",
};

/** A row in a list answer (a person, an income, a debt), with its remove control. */
export function Row({ label, onRemove, children }: { label: string; onRemove: () => void; children: React.ReactNode }) {
  return (
    <div className="rounded-md bg-white px-3 py-3 ring-1 ring-inset ring-ink-100" role="group" aria-label={label}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          className="text-2xs font-medium text-ink-500 underline underline-offset-2 hover:text-negative-600"
          onClick={onRemove}
          aria-label={`Remove ${label}`}
        >
          Remove
        </button>
      </div>
    </div>
  );
}

/** Read-only facts already on file, with where they are edited: never asked for again here. */
export function OnFile({ title, href, linkText, children }: { title: string; href?: string; linkText?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border-l-2 border-navy-300 bg-navy-50/50 px-3 py-2 text-2xs text-ink-700" data-testid="on-file">
      <p className="font-medium text-ink-800">{title}</p>
      <div className="mt-0.5">{children}</div>
      {href && (
        <a href={href} className="mt-1 inline-block font-medium text-navy-700 underline underline-offset-2 hover:text-navy-900">
          {linkText ?? "Edit where it is recorded"}
        </a>
      )}
    </div>
  );
}
