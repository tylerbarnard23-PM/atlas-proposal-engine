import * as React from "react";
import Link from "next/link";
import { useAtlasStore } from "@/store/useStore";
import { ArrowRight, Check, ChevronRight } from "lucide-react";
import { Card, CardBody, CardHeader, CardSubtitle, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Input";
import { CURRENCIES } from "@/domain/currencyConfigs";
import {
  OBJECTIVES,
  STATE_WORDS,
  answerState,
  answerValue,
  concentrationWords,
  describeAnswer,
  discoveryOverview,
  questionLabel,
  questionStatus,
  reviewBlockers,
  reviewCompletes,
  type DiscoveryFacts,
  type DiscoverySection,
  type OverviewSection,
} from "@/engines/clientDiscovery";
import { discoveryFactsOfNormalized } from "@/engines/complianceEngine";
import { useNormalizedHoldings } from "@/hooks/useNormalizedHoldings";
import type { ClientProfile, DiscoveryLevel, DiscoveryObjective, DiscoveryQuestionId } from "@/domain/types";
import { cn } from "@/utils/cn";
import { CapacityFacts } from "./CapacityFacts";
import { ChoiceButtons, type Choice } from "./ChoiceButtons";
import {
  Clarification,
  DiscoveryOverviewProvider,
  LEVELS,
  NOT,
  NumberField,
  OnFile,
  PendingEditsProvider,
  Question,
  ReviewControlProvider,
  changedSummary,
  commitFieldEdit,
  fmtDate,
  notChoice,
  useEditing,
  useOverview,
  useRegisterPending,
  useShownOnPress,
  useChangedMessage,
  type Not,
} from "./discoveryPrimitives";
import { guidedConfirm, guidedNext, outstandingDiscovery, staleReason, type DiscoveryGuidance } from "./discoveryGuidance";
import { focusQuestion, useDiscoveryMode } from "./discoveryNavigation";
import { DiscoveryCount, ModeSwitch, OutstandingList } from "./DiscoveryOutstanding";
import {
  BehaviourField,
  CashFlowField,
  ConcentrationsField,
  ExperienceField,
  ExternalProfilesField,
  HouseholdField,
  LiabilitiesField,
  OutsideAssetsField,
  PreferencesField,
  ReserveField,
  RetirementField,
  RiskAssessmentField,
  TaxCircumstancesField,
} from "./DiscoveryExtendedFields";

export { DiscoveryEditingProvider, StatusBadge, numberFieldEdit, type DiscoveryEditing, type NumberEdit } from "./discoveryPrimitives";

// #109, PR 2 (docs/roadmap/DISCOVERY_SCREENS.md): the advisor-completed discovery questionnaire, in five sections.
// Every question starts at "Not discussed yet"; an answer exists only when the advisor records one, and an older
// profile value is never adopted without the advisor's action. Values with an existing field of the same meaning are
// written there (one source of truth). Editing an answer leaves its review stale until reviewed. Conditional questions
// appear only when the conditions table says they apply; required items block readiness, recommended ones never do.

const LEVEL_TEXT: Record<"lossWillingness" | "lossAbility" | "taxSensitivity", { title: string; help: string }> = {
  lossWillingness: {
    title: "Willingness to accept losses",
    help: "Your assessment of how large a decline the client is willing to accept, with your rationale.",
  },
  lossAbility: {
    title: "Ability to absorb losses",
    help: "Your assessment of how large a decline the client’s finances could absorb without changing their plans. Separate from willingness.",
  },
  taxSensitivity: {
    title: "Tax sensitivity",
    help: "How much taxes on gains or income matter to this client.",
  },
};
const LIST_TEXT: Record<"securitiesToRetain" | "restrictedInvestments", { title: string; help: string }> = {
  securitiesToRetain: {
    title: "Securities to retain",
    help: "Holdings the client wants to keep (for example, inherited or sentimental positions).",
  },
  restrictedInvestments: {
    title: "Restricted investments",
    help: "Securities or kinds of investment the client won’t hold.",
  },
};

/** One discovery question's editor, as Client objectives shows it (Task 6: also on Claude's question card). */
export function DiscoveryField({ q, client }: { q: DiscoveryQuestionId; client: ClientProfile }) {
  switch (q) {
    case "objectives":
      return <Objectives client={client} />;
    case "timeHorizon":
      return <TimeHorizon client={client} />;
    case "liquidity":
    case "income":
      return <MoneyNeed q={q} client={client} />;
    case "lossWillingness":
    case "lossAbility":
    case "taxSensitivity":
      return <LevelQuestion q={q} client={client} {...LEVEL_TEXT[q]} />;
    case "securitiesToRetain":
    case "restrictedInvestments":
      return <ListQuestion q={q} client={client} {...LIST_TEXT[q]} />;
    case "otherConstraints":
      return <OtherConstraints client={client} />;
    case "household":
      return <HouseholdField client={client} />;
    case "cashFlow":
      return <CashFlowField client={client} />;
    case "reserve":
      return <ReserveField client={client} />;
    case "otherLiabilities":
      return <LiabilitiesField client={client} />;
    case "outsideAssets":
      return <OutsideAssetsField client={client} />;
    case "retirement":
      return <RetirementField client={client} />;
    case "behaviour":
      return <BehaviourField client={client} />;
    case "experience":
      return <ExperienceField client={client} />;
    case "externalProfiles":
      return <ExternalProfilesField client={client} />;
    case "riskAssessment":
      return <RiskAssessmentField client={client} />;
    case "taxCircumstances":
      return <TaxCircumstancesField client={client} />;
    case "concentrations":
      return <ConcentrationsField client={client} />;
    case "preferences":
      return <PreferencesField client={client} />;
  }
}

/** The questionnaire's view for this client: sections, required progress and the portfolio facts its conditions use. */
export function useDiscoveryOverview() {
  const client = useAtlasStore((s) => s.client);
  const { holdings } = useNormalizedHoldings();
  const classifications = useAtlasStore((s) => s.classifications);
  const facts = React.useMemo(() => discoveryFactsOfNormalized(holdings, classifications), [holdings, classifications]);
  const overview = React.useMemo(() => discoveryOverview(client, facts), [client, facts]);
  const guide = React.useMemo(() => outstandingDiscovery(client, overview, facts), [client, overview, facts]);
  const required = guide.required;
  const requiredDone = guide.complete;
  return { client, facts, overview, guide, required, requiredDone };
}

/**
 * Which answers a review can date now, by the one review rule (reviewCompletes) every review control uses. Statuses are
 * read from the client given, so a review control can pass the displayed client (its own pending edits applied).
 */
function reviewable(client: ClientProfile, sections: OverviewSection[], facts: DiscoveryFacts) {
  const qs = sections.flatMap((s) => s.questions.map((q) => q.id));
  const blockers = reviewBlockers(client, qs);
  return {
    ids: qs.filter((q) => {
      const st = questionStatus(client, q);
      return (st === "recorded" || st === "review_stale") && reviewCompletes(client, q, facts).ok;
    }),
    blockers,
  };
}

/**
 * Review section and Review all ready answers (Codex P2 on #178): each sends the answers as displayed when pressed, so
 * one another tab changed meanwhile is left unreviewed, and says what changed until those answers are reviewed.
 */
function useReviewChanged(client: ClientProfile, ids: (displayed: ClientProfile) => DiscoveryQuestionId[]) {
  const press = useShownOnPress(client, ids);
  const [changed, setChanged] = useChangedMessage<{ ids: DiscoveryQuestionId[]; text: string }>(client);
  return {
    bind: press.bind,
    message: changed?.text ?? null,
    review: (e: React.MouseEvent, record: (shown: Partial<Record<DiscoveryQuestionId, string>>) => { changed: DiscoveryQuestionId[] }) => {
      const at = press.take(e);
      if (Object.keys(at.shown).length === 0) return;
      const r = record(at.shown);
      const text = changedSummary(r.changed, at.displayed, useAtlasStore.getState().client);
      setChanged(text ? { ids: r.changed, text } : null);
    },
  };
}

/** Answers already on file that bear on a question, shown beside it in guided mode (read-only). */
const RELATED: Partial<Record<DiscoveryQuestionId, DiscoveryQuestionId[]>> = {
  timeHorizon: ["objectives"],
  income: ["liquidity", "timeHorizon"],
  liquidity: ["income", "timeHorizon"],
  lossWillingness: ["behaviour", "lossAbility"],
  lossAbility: ["timeHorizon", "liquidity", "income", "lossWillingness"],
  behaviour: ["lossWillingness"],
  securitiesToRetain: ["concentrations", "restrictedInvestments"],
  restrictedInvestments: ["securitiesToRetain"],
  concentrations: ["securitiesToRetain", "objectives"],
  taxSensitivity: ["taxCircumstances"],
};

/** Where the client summary at the end of guided mode continues to (the page's Proposal link). */
export interface DiscoveryContinue {
  href: string;
  label: string;
}

export function DiscoveryQuestionnaire({ continueTo }: { continueTo?: DiscoveryContinue }) {
  // The view lives in the address (useSearchParams), which needs a Suspense boundary in a static build.
  // The pending-edits registry wraps the whole questionnaire: its own bulk control reads it too (Codex P2 on bbdc0f9).
  return (
    <React.Suspense fallback={null}>
      <PendingEditsProvider>
        <Questionnaire continueTo={continueTo} />
      </PendingEditsProvider>
    </React.Suspense>
  );
}

function Questionnaire({ continueTo }: { continueTo?: DiscoveryContinue }) {
  const { client, facts, overview, guide } = useDiscoveryOverview();
  const { mode, current, go } = useDiscoveryMode();
  const recordReview = useAtlasStore((s) => s.recordDiscoveryReview);
  const questions = React.useMemo(() => new Map(overview.sections.flatMap((s) => s.questions.map((q) => [q.id, q] as const))), [overview]);
  const sectionOf = React.useMemo(() => new Map(overview.sections.flatMap((s) => s.questions.map((q) => [q.id, s.id] as const))), [overview]);
  const outstanding = React.useMemo(() => new Set(guide.items.map((i) => i.question)), [guide]);
  const { ids } = reviewable(client, overview.sections, facts);
  const bulk = useReviewChanged(client, (displayed) => reviewable(displayed, overview.sections, facts).ids);
  // A section with an open required question starts open; a complete one starts closed. The advisor's own choice then
  // stands: a section never closes under them while they work in it.
  const [expanded, setExpanded] = React.useState<Set<DiscoverySection>>(
    () => new Set(overview.sections.filter((s) => s.questions.some((q) => outstanding.has(q.id))).map((s) => s.id)),
  );
  const [onlyOutstanding, setOnlyOutstanding] = React.useState(false);
  const toggle = (id: DiscoverySection) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Goes to the exact field: in guided mode as that step, otherwise by opening its section (and leaving the filter when
  // the question isn't outstanding), then scrolling, ringing it and focusing the control that resolves it.
  const latest = React.useRef({ mode, guide, sectionOf, onlyOutstanding, outstanding, questions });
  latest.current = { mode, guide, sectionOf, onlyOutstanding, outstanding, questions };
  const openQuestion = React.useCallback(
    (q: DiscoveryQuestionId, field: string | null) => {
      const l = latest.current;
      if (l.mode === "guided") {
        go("guided", q);
        return;
      }
      const s = l.sectionOf.get(q);
      if (s) setExpanded((prev) => (prev.has(s) ? prev : new Set(prev).add(s)));
      if (l.onlyOutstanding && !l.outstanding.has(q)) setOnlyOutstanding(false);
      focusQuestion(q, field);
    },
    [go],
  );

  // A link to a question (#dq-<id>, from readiness, sharing or Claude's question) or a section (#discovery-<A-E>) lands
  // on it, its section opened first.
  React.useEffect(() => {
    const land = () => {
      const hash = window.location.hash;
      const q = /^#dq-([A-Za-z]+)(?:-|$)/.exec(hash)?.[1] as DiscoveryQuestionId | undefined;
      const l = latest.current;
      if (q && l.questions.has(q)) {
        if (l.mode === "guided") return;
        openQuestion(q, l.guide.items.find((i) => i.question === q)?.field ?? null);
        return;
      }
      const s = /^#discovery-([A-E])$/.exec(hash)?.[1] as DiscoverySection | undefined;
      if (s) {
        setExpanded((prev) => new Set(prev).add(s));
        window.setTimeout(() => document.getElementById(`discovery-${s}`)?.scrollIntoView({ block: "start" }), 50);
      }
    };
    land();
    window.addEventListener("hashchange", land);
    return () => window.removeEventListener("hashchange", land);
  }, [openQuestion]);

  return (
    <DiscoveryOverviewProvider value={{ questions, facts }}>
      <Card id="client-discovery" className="scroll-mt-24">
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <CardTitle>Client discovery</CardTitle>
              <CardSubtitle>Record what the client told you. Nothing is filled in for you.</CardSubtitle>
            </div>
            <ModeSwitch mode={mode} onMode={(m) => go(m, m === "guided" ? guide.items[0]?.question : null)} />
          </div>
          <DiscoveryCount guide={guide} />
          <details className="group text-2xs text-ink-600" data-testid="discovery-how">
            <summary className="cursor-pointer list-none font-medium text-navy-700 underline underline-offset-2 hover:text-navy-900">How this works</summary>
            <ul className="mt-1.5 max-w-prose list-disc space-y-1 pl-4">
              <li>Every question starts as “Not discussed yet”. An answer exists only when you record it, and it saves as you type.</li>
              <li>
                <strong className="font-medium">Required</strong> questions must be answered and reviewed before a proposal can be approved.{" "}
                <strong className="font-medium">Needs review</strong> means answered but not yet reviewed, or changed since your review.{" "}
                <strong className="font-medium">Complete</strong> means answered and reviewed. <strong className="font-medium">Optional</strong> questions never
                block progress.
              </li>
              <li>“Unknown” or “Declined” needs a note saying why. Willingness and capacity need your rationale before you review them.</li>
              <li>You can draft a preliminary proposal at any time; approval waits for required discovery.</li>
            </ul>
          </details>
        </CardHeader>
        {mode === "guided" ? (
          <CardBody>
            <GuidedStep client={client} overview={overview} guide={guide} facts={facts} current={current} go={go} continueTo={continueTo} />
          </CardBody>
        ) : (
          <>
            <CardBody className="space-y-4">
              <OutstandingList items={guide.items} onOpen={(i) => openQuestion(i.question, i.field)} />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-ink-800">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-navy-700"
                    checked={onlyOutstanding}
                    onChange={(e) => setOnlyOutstanding(e.target.checked)}
                    data-testid="outstanding-only"
                  />
                  Outstanding only
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <span id="discovery-review-help" className="hidden text-2xs text-ink-500 sm:inline">
                    Dates your review of each answer that is ready.
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    {...bulk.bind}
                    onClick={(e) => bulk.review(e, recordReview)}
                    disabled={ids.length === 0}
                    aria-describedby="discovery-review-help"
                    data-testid="record-review"
                  >
                    Review all ready answers{ids.length > 0 ? ` (${ids.length})` : ""}
                  </Button>
                </div>
                {bulk.message && (
                  <p role="alert" className="w-full text-2xs text-warning-600" data-testid="record-review-changed">
                    {bulk.message}
                  </p>
                )}
              </div>
            </CardBody>
            <div className="border-t border-ink-100">
              {overview.sections.map((s) => (
                <DiscoverySection
                  key={s.id}
                  section={s}
                  client={client}
                  expanded={onlyOutstanding ? s.questions.some((q) => outstanding.has(q.id)) : expanded.has(s.id)}
                  onToggle={() => toggle(s.id)}
                  onlyOutstanding={onlyOutstanding}
                  outstanding={outstanding}
                />
              ))}
            </div>
          </>
        )}
      </Card>
    </DiscoveryOverviewProvider>
  );
}

function sectionState(s: OverviewSection): { text: string; tone: "complete" | "open" | "none" } {
  if (s.required === 0) return { text: "Nothing required", tone: "none" };
  const open = s.required - s.requiredDone;
  if (open === 0) return { text: "Complete", tone: "complete" };
  return { text: `${s.requiredDone} of ${s.required} required complete`, tone: "open" };
}

function DiscoverySection({
  section: s,
  client,
  expanded,
  onToggle,
  onlyOutstanding,
  outstanding,
}: {
  section: OverviewSection;
  client: ClientProfile;
  expanded: boolean;
  onToggle: () => void;
  onlyOutstanding: boolean;
  outstanding: Set<DiscoveryQuestionId>;
}) {
  const recordReview = useAtlasStore((st) => st.recordDiscoveryReview);
  const facts = useOverview()?.facts ?? { concentratedPositions: [] };
  const { ids, blockers } = reviewable(client, [s], facts);
  const press = useReviewChanged(client, (displayed) => reviewable(displayed, [s], facts).ids);
  const state = sectionState(s);
  const required = s.questions.filter((q) => q.requirement === "required");
  const others = s.questions.filter((q) => q.requirement !== "required");
  const hasOutstanding = required.some((q) => outstanding.has(q.id));
  return (
    <section
      id={`discovery-${s.id}`}
      aria-labelledby={`discovery-${s.id}-title`}
      className="scroll-mt-24 border-b border-ink-100 last:border-b-0"
      data-section={s.id}
      data-expanded={expanded}
      hidden={onlyOutstanding && !hasOutstanding}
    >
      <h2 id={`discovery-${s.id}-title`} className="text-base font-semibold text-ink-900">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={`discovery-${s.id}-body`}
          onClick={onToggle}
          data-testid={`section-toggle-${s.id}`}
          className="flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-slatey-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-navy-300"
        >
          <ChevronRight className={cn("h-4 w-4 shrink-0 text-ink-500 transition-transform", expanded && "rotate-90")} aria-hidden />
          <span className="min-w-0 flex-1">{s.label}</span>
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 text-2xs font-medium",
              state.tone === "complete" ? "text-positive-600" : state.tone === "open" ? "text-warning-600" : "text-ink-500",
            )}
            data-testid={`section-state-${s.id}`}
          >
            {state.tone === "complete" && <Check className="h-3.5 w-3.5" aria-hidden />}
            {state.text}
            {s.toReview > 0 && <span className="font-normal text-ink-500"> · {s.toReview} to review</span>}
          </span>
        </button>
      </h2>
      <div id={`discovery-${s.id}-body`} hidden={!expanded} className="space-y-7 px-5 pb-6 pt-1">
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={ids.length === 0}
            {...press.bind}
            onClick={(e) => press.review(e, recordReview)}
            data-testid={`review-section-${s.id}`}
            aria-describedby={blockers.length ? `discovery-${s.id}-blockers` : undefined}
          >
            Review section{ids.length ? ` (${ids.length})` : ""}
          </Button>
        </div>
        {press.message && (
          <p role="alert" className="text-right text-2xs text-warning-600" data-testid={`review-section-changed-${s.id}`}>
            {press.message}
          </p>
        )}
        {blockers.length > 0 && (
          <div
            id={`discovery-${s.id}-blockers`}
            className="rounded-md bg-warning-50 px-3 py-2 text-2xs text-warning-600 ring-1 ring-inset ring-warning-500/30"
            data-testid={`blockers-${s.id}`}
          >
            <p className="font-medium">Not ready to review yet</p>
            <ul className="mt-0.5 space-y-0.5">
              {blockers.map((b) => (
                <li key={b.question}>
                  <a href={`#dq-${b.question}`} className="font-medium underline underline-offset-2">
                    {b.label}
                  </a>
                  : {b.reason}
                </li>
              ))}
            </ul>
          </div>
        )}
        {required.map((q) => (
          <div key={q.id} hidden={onlyOutstanding && !outstanding.has(q.id)}>
            <DiscoveryField q={q.id} client={client} />
          </div>
        ))}
        {others.length > 0 && (
          <div className="space-y-7 rounded-md bg-slatey-50/60 px-4 py-4 ring-1 ring-inset ring-ink-100" hidden={onlyOutstanding} data-testid={`optional-group-${s.id}`}>
            <p className="text-2xs text-ink-600">
              <span className="font-medium text-ink-800">Recommended and optional.</span> Worth discussing; these never block progress.
            </p>
            {others.map((q) => (
              <DiscoveryField key={q.id} q={q.id} client={client} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * Guided mode (20 Dec, Confirm & next): one required question at a time. Its one primary action is the advisor's review
 * of the answer on screen: Confirm & next commits a field still being typed, records the review of that exact answer
 * (its fingerprint) only when the evaluator would then hold the question complete, and moves on to the next open
 * question. Otherwise it stays, says what is missing and focuses the field. Finish is offered only when confirming
 * completes required discovery; the step ends on a summary of what was confirmed.
 */
function GuidedStep({
  client,
  overview,
  guide,
  facts,
  current,
  go,
  continueTo,
}: {
  client: ClientProfile;
  overview: { sections: OverviewSection[] };
  guide: DiscoveryGuidance;
  facts: DiscoveryFacts;
  current: DiscoveryQuestionId | null;
  go: (m: "guided" | "full", q?: DiscoveryQuestionId | null) => void;
  continueTo?: DiscoveryContinue;
}) {
  const order = overview.sections.flatMap((s) => s.questions.map((q) => q.id));
  const required = overview.sections.flatMap((s) => s.questions.filter((q) => q.requirement === "required").map((q) => q.id));
  const items = guide.items;
  const q = current && order.includes(current) ? current : (items[0]?.question ?? null);
  const item = q ? (items.find((i) => i.question === q) ?? null) : null;
  const [notYet, setNotYet] = React.useState<{ q: DiscoveryQuestionId; text: string } | null>(null);
  // What Confirm & next confirms: this step's answer as displayed when pressed (Codex P2 on #178).
  const press = useShownOnPress(client, () => (q ? [q] : []));
  // Focus what resolves this step whenever the step changes (not on every keystroke): the missing field, or Confirm & next
  // when only the advisor's review is left.
  const target = item?.kind === "review" ? "confirm" : (item?.field ?? null);
  const targetRef = React.useRef(target);
  targetRef.current = target;
  const focusStep = React.useCallback((at: DiscoveryQuestionId) => {
    if (targetRef.current !== "confirm") return focusQuestion(at, targetRef.current);
    document.getElementById("discovery-guided")?.scrollIntoView({ block: "start" });
    document.getElementById("dq-guided-confirm")?.focus({ preventScroll: true });
  }, []);
  React.useEffect(() => {
    if (q) focusStep(q);
  }, [q, focusStep]);
  // Opened without a question in the address (a readiness link): pin the first one, so the step stays put until the
  // advisor confirms it.
  React.useEffect(() => {
    if (!current && q) go("guided", q);
  }, [current, q, go]);
  if (!q) return <GuidedSummary client={client} required={required} go={go} continueTo={continueTo} />;

  const next = guidedNext(guide, order, q);
  const at = required.indexOf(q);
  const previous = at > 0 ? required[at - 1] : (required.filter((r) => order.indexOf(r) < order.indexOf(q)).pop() ?? null);
  const section = overview.sections.find((s) => s.questions.some((x) => x.id === q))!;
  const related = (RELATED[q] ?? []).filter((r) => order.includes(r));
  const check = item ? reviewCompletes(client, q, facts) : ({ ok: true } as const);
  const finishes = item ? check.ok && items.length === 1 : items.length === 0;
  const label = finishes ? "Confirm & finish" : next ? "Confirm & next" : "Confirm answer";
  const why = staleReason(client, q, facts);
  const shownNotYet = notYet?.q === q ? notYet.text : null;

  const confirm = (e: React.MouseEvent) => {
    // Codex P2 on #178: the answer is confirmed as displayed when the advisor pressed, with their own list still being
    // typed; the list is then committed when its field loses focus, and the review is dated only if nothing else changed.
    const at = press.take(e);
    const result = guidedConfirm({
      question: q,
      displayed: at.displayed,
      pending: at.pending,
      commitPending: () => commitFieldEdit(e.currentTarget),
      confirm: (question, shown) => useAtlasStore.getState().confirmDiscoveryAnswer(question, shown),
      current: () => useAtlasStore.getState().client,
      facts: at.facts,
    });
    const now = useAtlasStore.getState().client;
    const after = outstandingDiscovery(now, discoveryOverview(now, facts), facts);
    if (!result.ok && result.changed) {
      setNotYet({ q, text: result.reason.replace(/^Not confirmed: (.)/, (_, c: string) => c.toUpperCase()) });
      focusQuestion(q, null);
      return;
    }
    if (!result.ok) {
      const open = after.items.find((i) => i.question === q);
      const L = questionLabel(q);
      const reason = result.reason.startsWith(`${L}: `) ? result.reason.charAt(L.length + 2).toUpperCase() + result.reason.slice(L.length + 3) : result.reason;
      setNotYet({ q, text: open && open.kind !== "review" ? open.missing.filter((m) => m !== "Then review it.").join(" ") : reason });
      focusQuestion(q, open && open.kind !== "review" ? open.field : null);
      return;
    }
    setNotYet(null);
    go("guided", guidedNext(after, order, q));
  };
  return (
    <div
      id="discovery-guided"
      data-testid="discovery-guided"
      data-question={q}
      className="scroll-mt-24 space-y-5"
      // A link to this view (the next-step bar's Finish required questions) focuses the container; pass focus on to
      // what the current question needs, whichever runs last.
      onFocus={(e) => {
        if (e.target === e.currentTarget) focusStep(q);
      }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[13px] font-medium text-navy-800" data-testid="guided-position">
          {/* How many are left, which only ever goes down as the advisor works (a "1 of n" total would shrink). */}
          {item ? `${items.length} required ${items.length === 1 ? "question" : "questions"} left` : items.length ? `This one is done · ${items.length} left` : "This one is done"}
          <span className="font-normal text-ink-500"> · {section.label}</span>
        </p>
      </div>
      {why && (
        <p className="rounded-md bg-navy-50/60 px-3 py-2 text-[13px] text-navy-800" data-testid="guided-why">
          {why}
        </p>
      )}
      {item ? (
        <div className="rounded-md border-l-2 border-gold-500 bg-gold-50/40 px-3 py-2 text-[13px] text-ink-800" data-testid="guided-missing">
          <span className="font-medium">What’s needed: </span>
          {item.kind === "review" ? `Your review. Check the answer below, then select ${label}.` : item.missing.join(" ")}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-md bg-positive-50 px-3 py-2 text-[13px] text-positive-600" data-testid="guided-missing">
          <Check className="h-4 w-4" aria-hidden /> This question is complete.
        </div>
      )}
      {related.length > 0 && (
        <OnFile title="Related answers on file">
          <dl className="grid grid-cols-1 gap-x-4 gap-y-0.5 sm:grid-cols-[auto_1fr]" data-testid="guided-related">
            {related.map((r) => (
              <React.Fragment key={r}>
                <dt className="text-ink-500">{questionLabel(r)}</dt>
                <dd>{describeAnswer(client, r) ?? "Not recorded yet"}</dd>
              </React.Fragment>
            ))}
          </dl>
        </OnFile>
      )}
      <ReviewControlProvider value={false}>
        <DiscoveryField q={q} client={client} />
      </ReviewControlProvider>
      <div className="space-y-2 border-t border-ink-100 pt-4">
        {shownNotYet && (
          <p role="alert" className="rounded-md bg-warning-50 px-3 py-2 text-[13px] text-warning-700" data-testid="guided-not-yet">
            <span className="font-medium">Not confirmed yet. </span>
            {shownNotYet}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1">
            <Button variant="ghost" size="sm" disabled={!previous} onClick={() => previous && go("guided", previous)} data-testid="guided-previous">
              Previous
            </Button>
            {next && !finishes && (
              <Button variant="ghost" size="sm" onClick={() => go("guided", next)} data-testid="guided-skip">
                Skip for now
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1 text-2xs text-ink-500">
              <Check className="h-3.5 w-3.5" aria-hidden /> Answers save as you type
            </span>
            <Button size="lg" id="dq-guided-confirm" {...press.bind} onClick={confirm} data-testid="guided-confirm" aria-describedby={next && !finishes ? "dq-guided-next" : undefined}>
              {label} <ArrowRight className="ml-1 h-4 w-4" aria-hidden />
            </Button>
          </div>
        </div>
        {next && !finishes && (
          <p id="dq-guided-next" className="text-right text-2xs text-ink-500" data-testid="guided-next-name">
            Next: {questionLabel(next)}
          </p>
        )}
      </div>
    </div>
  );
}

/** The end of guided mode: every required answer as confirmed, each with a way back to it, then Proposal. */
function GuidedSummary({
  client,
  required,
  go,
  continueTo,
}: {
  client: ClientProfile;
  required: DiscoveryQuestionId[];
  go: (m: "guided" | "full", q?: DiscoveryQuestionId | null) => void;
  continueTo?: DiscoveryContinue;
}) {
  return (
    <div id="discovery-guided" data-testid="discovery-guided" data-done="true" className="space-y-4 py-1">
      <div className="flex items-start gap-3">
        <Check className="h-8 w-8 shrink-0 rounded-full bg-positive-50 p-1.5 text-positive-600" aria-hidden />
        <div>
          <p className="font-serif text-[19px] text-ink-900">Required discovery is complete</p>
          <p className="text-[13px] text-ink-600">Here is what you confirmed. Recommended questions are in the full questionnaire.</p>
        </div>
      </div>
      <dl className="divide-y divide-ink-100 rounded-md ring-1 ring-inset ring-ink-100" data-testid="guided-summary">
        {required.map((r) => {
          const state = answerState(client, r);
          // Concentrated positions in words (each position and its intent); the brief's own wording elsewhere is unchanged.
          const positions = r === "concentrations" ? answerValue(client, "concentrations") : null;
          const text = (positions ? concentrationWords(positions) : describeAnswer(client, r)) ?? (state === "unknown" || state === "declined" ? STATE_WORDS[state] : "Not recorded");
          const reviewedAt = client.discovery?.answers[r]?.review?.reviewedAt;
          return (
            <div key={r} className="grid grid-cols-[1fr_auto] gap-x-3 px-3 py-2 sm:grid-cols-[12rem_1fr_auto]">
              <dt className="text-2xs font-medium text-ink-500 sm:text-[13px]">{questionLabel(r)}</dt>
              <dd className="col-start-1 text-[13px] text-ink-900 sm:col-start-2">
                {text}
                {reviewedAt && <span className="block text-2xs text-ink-500">Reviewed {fmtDate(reviewedAt)}</span>}
              </dd>
              <dd className="col-start-2 row-span-2 row-start-1 self-center sm:col-start-3 sm:row-span-1">
                <Button variant="ghost" size="sm" onClick={() => go("guided", r)} data-testid={`guided-edit-${r}`} aria-label={`Edit ${questionLabel(r)}`}>
                  Edit
                </Button>
              </dd>
            </div>
          );
        })}
      </dl>
      <div className="flex flex-wrap items-center gap-3">
        {continueTo && (
          <Link
            href={continueTo.href}
            className="inline-flex h-11 items-center gap-1.5 rounded-md bg-navy-700 px-5 text-[15px] font-medium text-white hover:bg-navy-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300"
            data-testid="guided-continue"
          >
            {continueTo.label} <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
        <Button variant="secondary" size="sm" onClick={() => go("full")} data-testid="guided-view-full">
          View full questionnaire
        </Button>
      </div>
    </div>
  );
}

function Objectives({ client }: { client: ClientProfile }) {
  const { P, setAnswer, notDiscussed } = useEditing();
  const v = answerValue(client, "objectives");
  const choices: Choice<DiscoveryObjective | Not>[] = [notChoice, ...OBJECTIVES.map((o) => ({ value: o.id, label: o.label }))];
  const record = (primary: DiscoveryObjective, secondary: DiscoveryObjective[]) => setAnswer("objectives", { primary, secondary });
  return (
    <Question q="objectives" client={client} title="Primary objective">
      <ChoiceButtons
        labelledBy={`${P}-objectives`}
        choices={choices}
        selected={[v ? v.primary : NOT]}
        onSelect={(o) => (o === NOT ? notDiscussed("objectives") : record(o, v?.secondary ?? []))}
      />
      {v && (
        <>
          <p id={`${P}-objectives-secondary`} className="text-2xs font-medium text-ink-700">
            Secondary priorities (optional)
          </p>
          <ChoiceButtons
            labelledBy={`${P}-objectives-secondary`}
            multiple
            choices={OBJECTIVES.filter((o) => o.id !== v.primary).map((o) => ({
              value: o.id,
              label: o.label,
            }))}
            selected={v.secondary}
            onSelect={(o) => record(v.primary, v.secondary.includes(o) ? v.secondary.filter((x) => x !== o) : [...v.secondary, o])}
          />
        </>
      )}
      <Clarification q="objectives" client={client} />
    </Question>
  );
}

function TimeHorizon({ client }: { client: ClientProfile }) {
  const { P, setAnswer, notDiscussed } = useEditing();
  const v = answerValue(client, "timeHorizon");
  return (
    <Question
      q="timeHorizon"
      client={client}
      title="Time horizon"
      help="Years until the client expects to need most of this money. Typing a number records the answer."
    >
      <div className="flex flex-wrap items-end gap-3">
        <ChoiceButtons labelledBy={`${P}-timeHorizon`} choices={[notChoice]} selected={v ? [] : [NOT]} onSelect={() => notDiscussed("timeHorizon")} />
        <div className="w-32">
          <NumberField
            id={`${P}-timeHorizon-years`}
            label="Years"
            value={v?.years}
            onValue={(n) => (n == null ? notDiscussed("timeHorizon") : setAnswer("timeHorizon", { years: n }))}
          />
        </div>
      </div>
      <Clarification q="timeHorizon" client={client} />
    </Question>
  );
}

function MoneyNeed({ q, client }: { q: "liquidity" | "income"; client: ClientProfile }) {
  const { P, setAnswer, notDiscussed } = useEditing();
  const liquidity = q === "liquidity";
  const v = answerValue(client, q);
  const needed = liquidity ? "planned" : "needed";
  const choices: Choice<string>[] = [
    notChoice,
    {
      value: "none",
      label: liquidity ? "No planned withdrawals" : "No income needed",
    },
    {
      value: needed,
      label: liquidity ? "Planned withdrawal" : "Income needed",
    },
  ];
  const current = v ?? null;
  const record = (patch: Record<string, unknown>) => setAnswer(q, { ...(current ?? { need: needed }), ...patch } as never);
  return (
    <Question
      q={q}
      client={client}
      title={liquidity ? "Liquidity needs" : "Income needs"}
      help={
        liquidity
          ? "Money the client plans to take out, with its currency and timing. A client instruction: it doesn’t reserve cash in any account."
          : "Regular income the client needs from the portfolio, with its currency and frequency when known. A client instruction, not a reserve."
      }
    >
      <ChoiceButtons
        labelledBy={`${P}-${q}`}
        choices={choices}
        selected={[current ? current.need : NOT]}
        onSelect={(c) => (c === NOT ? notDiscussed(q) : setAnswer(q, { need: c } as never))}
      />
      {current && current.need === needed && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <NumberField id={`${P}-${q}-amount`} label="Amount (if known)" value={current.amount} onValue={(n) => record({ amount: n })} />
          <div>
            <Label htmlFor={`${P}-${q}-currency`}>Currency</Label>
            <Select id={`${P}-${q}-currency`} value={current.currency ?? ""} onChange={(e) => record({ currency: e.target.value || undefined })}>
              <option value="">Not recorded</option>
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <p id={`${P}-${q}-period`} className="text-2xs font-medium text-ink-700 mb-1">
              {liquidity ? "Timing" : "Frequency"}
            </p>
            {liquidity ? (
              <ChoiceButtons
                labelledBy={`${P}-${q}-period`}
                choices={[
                  { value: "within_1_year", label: "Within 1 year" },
                  { value: "1_to_3_years", label: "1–3 years" },
                  { value: "over_3_years", label: "Over 3 years" },
                ]}
                selected={"timing" in current && current.timing ? [current.timing] : []}
                onSelect={(t) => record({ timing: t })}
              />
            ) : (
              <ChoiceButtons
                labelledBy={`${P}-${q}-period`}
                choices={[
                  { value: "monthly", label: "Monthly" },
                  { value: "quarterly", label: "Quarterly" },
                  { value: "annually", label: "Annually" },
                ]}
                selected={"frequency" in current && current.frequency ? [current.frequency] : []}
                onSelect={(f) => record({ frequency: f })}
              />
            )}
          </div>
        </div>
      )}
      <Clarification q={q} client={client} />
    </Question>
  );
}

function LevelQuestion({
  q,
  client,
  title,
  help,
}: {
  q: "lossWillingness" | "lossAbility" | "taxSensitivity";
  client: ClientProfile;
  title: string;
  help: string;
}) {
  const { P, setAnswer, notDiscussed } = useEditing();
  const v = answerValue(client, q);
  return (
    <Question q={q} client={client} title={title} help={help}>
      <ChoiceButtons
        labelledBy={`${P}-${q}`}
        choices={[notChoice, ...LEVELS] as Choice<DiscoveryLevel | Not>[]}
        selected={[v ? v.level : NOT]}
        onSelect={(l) => (l === NOT ? notDiscussed(q) : setAnswer(q, { level: l }))}
      />
      <Clarification q={q} client={client} label={q === "taxSensitivity" ? undefined : "Rationale (needed before review)"} />
      {q === "lossAbility" && <CapacityFacts client={client} />}
    </Question>
  );
}

function ListQuestion({ q, client, title, help }: { q: "securitiesToRetain" | "restrictedInvestments"; client: ClientProfile; title: string; help: string }) {
  const { P, setAnswer, notDiscussed } = useEditing();
  const v = answerValue(client, q);
  const onFile = q === "restrictedInvestments" ? (client.restrictedSecurities ?? []) : [];
  // Typed as a comma-separated list; recorded when the field is left, and only
  // if the advisor changed it (restrictions already on file are shown, never
  // adopted or dropped silently).
  const shown = (v?.securities ?? onFile).join(", ");
  const [text, setText] = React.useState(shown);
  React.useEffect(() => setText(shown), [shown]);
  // What leaving the field would record (nothing when unchanged): also what a review control counts as on screen while
  // the list is still being typed (Codex P2 on #178).
  const pending = (): { securities: string[] } | undefined => {
    if (text === shown && !v) return undefined;
    const list = text
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    return list.length > 0 || v ? { securities: list } : undefined;
  };
  useRegisterPending(q, pending);
  const commit = () => {
    const next = pending();
    if (next) setAnswer(q, next);
  };
  return (
    <Question q={q} client={client} title={title} help={help}>
      <ChoiceButtons
        labelledBy={`${P}-${q}`}
        choices={[notChoice, { value: "none", label: "None", shortcut: true }] as Choice<string>[]}
        selected={[v ? (v.securities.length === 0 ? "none" : "") : NOT]}
        onSelect={(c) => {
          if (c === NOT) return notDiscussed(q);
          if (onFile.length > 0 && !confirm(`Record that the client has no restricted investments? This clears ${onFile.join(", ")} from the profile.`)) return;
          setAnswer(q, { securities: [] });
        }}
      />
      {!v && onFile.length > 0 && (
        <p className="text-2xs text-warning-600">On file before discovery, not confirmed with the client: {onFile.join(", ")}. Still treated as restricted.</p>
      )}
      <div>
        <Label htmlFor={`${P}-${q}-list`}>
          {v
            ? "Securities (comma-separated)"
            : onFile.length
              ? "Edit the list to record the client’s answer"
              : "Or type them (comma-separated) to record the answer"}
        </Label>
        <Input id={`${P}-${q}-list`} value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
      </div>
      <Clarification q={q} client={client} />
    </Question>
  );
}

function OtherConstraints({ client }: { client: ClientProfile }) {
  const { P, setAnswer, notDiscussed } = useEditing();
  const v = answerValue(client, "otherConstraints");
  return (
    <Question
      q="otherConstraints"
      client={client}
      title="Other constraints"
      help="Anything else that limits the proposal (for example, a lock-up, an employer’s trading window or an ESG preference)."
    >
      <ChoiceButtons
        labelledBy={`${P}-otherConstraints`}
        choices={[notChoice, { value: "none", label: "None", shortcut: true }] as Choice<string>[]}
        selected={[v ? (v.text.trim() ? "" : "none") : NOT]}
        onSelect={(c) => {
          if (c === NOT) return notDiscussed("otherConstraints");
          setAnswer("otherConstraints", { text: "" });
        }}
      />
      <div>
        <Label htmlFor={`${P}-otherConstraints-text`}>{v ? "Constraints" : "Or type them to record the answer"}</Label>
        <Textarea
          id={`${P}-otherConstraints-text`}
          rows={2}
          value={v ? v.text : ""}
          onChange={(e) => setAnswer("otherConstraints", { text: e.target.value })}
        />
      </div>
    </Question>
  );
}
