import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import { Card, CardBody, CardFooter, CardHeader, CardSubtitle, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Input";
import { CURRENCIES } from "@/domain/currencyConfigs";
import { OBJECTIVES, answerValue, discoveryOverview, reviewBlockers, type OverviewSection } from "@/engines/clientDiscovery";
import { discoveryFactsOfNormalized } from "@/engines/complianceEngine";
import { useNormalizedHoldings } from "@/hooks/useNormalizedHoldings";
import type { ClientProfile, DiscoveryLevel, DiscoveryObjective, DiscoveryQuestionId } from "@/domain/types";
import { cn } from "@/utils/cn";
import { CapacityFacts } from "./CapacityFacts";
import { ChoiceButtons, type Choice } from "./ChoiceButtons";
import { Clarification, DiscoveryOverviewProvider, LEVELS, NOT, NumberField, Question, notChoice, useEditing, type Not } from "./discoveryPrimitives";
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
  const facts = React.useMemo(() => discoveryFactsOfNormalized(holdings), [holdings]);
  const overview = React.useMemo(() => discoveryOverview(client, facts), [client, facts]);
  const required = overview.sections.reduce((n, s) => n + s.required, 0);
  const requiredDone = overview.sections.reduce((n, s) => n + s.requiredDone, 0);
  return { client, facts, overview, required, requiredDone };
}

/** Which answers a review can date now: recorded or changed, and not held back by a missing note or rationale. */
function reviewable(client: ClientProfile, sections: OverviewSection[]) {
  const qs = sections.flatMap((s) => s.questions);
  const blockers = reviewBlockers(
    client,
    qs.map((q) => q.id),
  );
  const blocked = new Set(blockers.map((b) => b.question));
  return {
    ids: qs.filter((q) => (q.status === "recorded" || q.status === "review_stale") && !blocked.has(q.id)).map((q) => q.id),
    blockers,
  };
}

/** Required progress as one tick per required item: filled once the item no longer blocks. */
function Ticks({ done, total, className }: { done: number; total: number; className?: string }) {
  if (total === 0) return null;
  return (
    <span className={cn("flex gap-0.5", className)} aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={cn("h-1 flex-1 rounded-full", i < done ? "bg-gold-500" : "bg-ink-100")} />
      ))}
    </span>
  );
}

export function DiscoveryQuestionnaire() {
  const { client, facts, overview, required, requiredDone } = useDiscoveryOverview();
  const recordReview = useAtlasStore((s) => s.recordDiscoveryReview);
  const questions = React.useMemo(() => new Map(overview.sections.flatMap((s) => s.questions.map((q) => [q.id, q] as const))), [overview]);
  const all = overview.sections.flatMap((s) => s.questions);
  const answered = all.filter((q) => q.status !== "not_discussed").length;
  const reviewed = all.filter((q) => q.status === "reviewed").length;
  const stale = all.filter((q) => q.status === "review_stale").length;
  const { ids } = reviewable(client, overview.sections);
  return (
    <DiscoveryOverviewProvider value={{ questions, facts }}>
      <Card id="client-discovery">
        <CardHeader className="space-y-3">
          <div>
            <CardTitle>Client discovery</CardTitle>
            <CardSubtitle>
              Record what the client told you. Every question starts as “Not discussed yet”; nothing is filled in for you. Required items must be answered and
              reviewed before approval; recommended and optional ones never block.
            </CardSubtitle>
          </div>
          <div className="space-y-1.5" data-testid="discovery-progress">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-[13px]">
              <span className="font-medium text-ink-900">
                {overview.ready ? "Required discovery complete" : `${requiredDone} of ${required} required items complete`}
              </span>
              {overview.recommendedOpen.length > 0 && (
                <span className="text-2xs text-ink-500">{overview.recommendedOpen.length} recommended not discussed yet (doesn’t block)</span>
              )}
            </div>
            <Ticks done={requiredDone} total={required} />
          </div>
        </CardHeader>
        <CardBody className="lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-8">
          <nav aria-label="Discovery sections" className="mb-6 lg:sticky lg:top-24 lg:mb-0 lg:self-start">
            <ul className="flex flex-wrap gap-2 lg:flex-col lg:gap-1">
              {overview.sections.map((s) => (
                <li key={s.id}>
                  <a
                    href={`#discovery-${s.id}`}
                    className="block rounded-md px-2.5 py-1.5 ring-1 ring-inset ring-ink-100 hover:bg-slatey-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300 lg:ring-0"
                    data-testid={`section-link-${s.id}`}
                  >
                    <span className="block text-[13px] font-medium text-ink-900">{s.label}</span>
                    <span className="block text-2xs text-ink-500">{s.required ? `${s.requiredDone} of ${s.required} required` : "Nothing required"}</span>
                    <Ticks done={s.requiredDone} total={s.required} className="mt-1 hidden w-full lg:flex" />
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="min-w-0 space-y-12">
            {overview.sections.map((s) => (
              <DiscoverySection key={s.id} section={s} client={client} />
            ))}
          </div>
        </CardBody>
        <CardFooter className="flex flex-wrap items-center gap-3">
          <span className="text-[13px] text-ink-700" data-testid="discovery-summary">
            {answered} of {all.length} answered · {reviewed} reviewed
            {stale ? ` · ${stale} changed since review` : ""}
          </span>
          <Button size="sm" onClick={() => recordReview(ids)} disabled={ids.length === 0} aria-describedby="discovery-review-help" data-testid="record-review">
            Review all ready answers{ids.length > 0 ? ` (${ids.length})` : ""}
          </Button>
          <span id="discovery-review-help" className="text-2xs text-ink-500">
            Dates your review of each answer that is ready. Changing an answer later marks it “Changed since review”.
          </span>
        </CardFooter>
      </Card>
    </DiscoveryOverviewProvider>
  );
}

function DiscoverySection({ section: s, client }: { section: OverviewSection; client: ClientProfile }) {
  const recordReview = useAtlasStore((st) => st.recordDiscoveryReview);
  const { ids, blockers } = reviewable(client, [s]);
  return (
    <section id={`discovery-${s.id}`} aria-labelledby={`discovery-${s.id}-title`} className="scroll-mt-24 space-y-7" data-section={s.id}>
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-ink-100 pb-3">
        <div>
          <h2 id={`discovery-${s.id}-title`} className="text-base font-semibold text-ink-900">
            {s.label}
          </h2>
          <p className="text-2xs text-ink-500">
            {s.required ? `${s.requiredDone} of ${s.required} required complete` : "Nothing here is required"}
            {s.toReview ? ` · ${s.toReview} to review` : ""}
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={ids.length === 0}
          onClick={() => recordReview(ids)}
          data-testid={`review-section-${s.id}`}
          aria-describedby={blockers.length ? `discovery-${s.id}-blockers` : undefined}
        >
          Review section{ids.length ? ` (${ids.length})` : ""}
        </Button>
      </header>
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
      {s.questions.map((q) => (
        <DiscoveryField key={q.id} q={q.id} client={client} />
      ))}
    </section>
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
  const commit = () => {
    if (text === shown && !v) return;
    const list = text
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    if (list.length > 0 || v) setAnswer(q, { securities: list });
  };
  return (
    <Question q={q} client={client} title={title} help={help}>
      <ChoiceButtons
        labelledBy={`${P}-${q}`}
        choices={[notChoice, { value: "none", label: "None" }] as Choice<string>[]}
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
        choices={[notChoice, { value: "none", label: "None" }] as Choice<string>[]}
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
