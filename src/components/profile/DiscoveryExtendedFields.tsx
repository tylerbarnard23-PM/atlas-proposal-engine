import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import { Button } from "@/components/ui/Button";
import { Label, Textarea } from "@/components/ui/Input";
import { BEHAVIOUR_WORDS, CONCENTRATION_INTENT_LABEL, answerValue, describeAnswer } from "@/engines/clientDiscovery";
import { discoveryFactsOf } from "@/engines/complianceEngine";
import { TAX_TREATMENT_LABEL, taxTreatmentStatus } from "@/engines/taxFacts";
import { getCountryConfig } from "@/domain/countryConfigs";
import { sectionHref } from "@/lib/legacyRoutes";
import { formatCurrencyCode } from "@/utils/formatting";
import type {
  ClientProfile,
  CurrencyCode,
  DiscoveryBehaviour,
  DiscoveryQuestionId,
  DiscoveryCashFlow,
  DiscoveryConcentrations,
  DiscoveryExperience,
  DiscoveryHousehold,
  DiscoveryLiabilities,
  DiscoveryOutsideAssets,
  DiscoveryPreferences,
  DiscoveryReserve,
  DiscoveryRetirement,
  DiscoveryTax,
  DiscoveryVehicle,
  ExternalRiskProfile,
  HouseholdRelationship,
  StatedAmount,
} from "@/domain/types";
import { ChoiceButtons, type Choice } from "./ChoiceButtons";
import { signedAmountStep, signedAmountView, type SignedAmountAction, type SignedAmountState } from "./signedAmount";
import {
  Clarification,
  CurrencyField,
  FREQUENCIES,
  LEVELS,
  NOT,
  NumberField,
  OnFile,
  OptionField,
  Question,
  Row,
  TextField,
  YesNo,
  notChoice,
  useEditing,
  useOverview,
} from "./discoveryPrimitives";

// PR 2 (docs/roadmap/DISCOVERY_SCREENS.md): editors for the thirteen questions added by the discovery engine. Each
// records only what the advisor enters: a field left empty records nothing, an amount keeps its own currency and
// period, and no level, score or default is ever proposed. Facts already on file are shown, never asked for again.

const RELATIONSHIP: Record<HouseholdRelationship, string> = {
  client: "Client",
  spouse_partner: "Spouse or partner",
  child: "Child",
  parent: "Parent",
  other: "Other",
};
const EMPLOYMENT = {
  employed: "Employed",
  self_employed: "Self-employed",
  retired: "Retired",
  not_working: "Not working",
  other: "Other",
} as const;
const INCOME_SOURCE = {
  employment: "Employment",
  business: "Business",
  pension: "Pension",
  government_benefit: "Government benefit",
  rental: "Rental",
  other: "Other",
} as const;
const STABILITY = {
  stable: "Stable",
  variable: "Varies",
  ends: "Ends on a date",
} as const;
const LIABILITY = {
  mortgage: "Mortgage",
  loan: "Loan",
  credit_line: "Line of credit",
  other: "Other",
} as const;
const OUTSIDE = {
  held_away_account: "Account held elsewhere",
  property: "Property",
  business_interest: "Business interest",
  pension: "Pension",
  insurance_cash_value: "Insurance cash value",
  other: "Other",
} as const;
const SOURCE = {
  statement: "From a statement",
  client_estimate: "Client’s estimate",
} as const;
const PRODUCTS: Choice<DiscoveryExperience["products"][number]>[] = [
  { value: "individual_stocks", label: "Individual stocks" },
  { value: "funds", label: "Funds" },
  { value: "bonds", label: "Bonds" },
  { value: "alternatives", label: "Alternatives" },
  { value: "options_leverage", label: "Options or leverage" },
];
const DECISIONS = {
  client: "Client decides",
  client_with_advisor: "Client decides with an advisor",
  delegated: "Delegated to an advisor",
} as const;
const FILING = {
  single: "Single",
  joint: "Joint",
  separate: "Separate",
  head_of_household: "Head of household",
  other: "Other",
} as const;
const VEHICLES: Choice<DiscoveryVehicle>[] = [
  { value: "individual_stocks", label: "Individual stocks" },
  { value: "etfs", label: "ETFs" },
  { value: "mutual_funds", label: "Mutual funds" },
  { value: "bonds_to_maturity", label: "Bonds held to maturity" },
];
const INTENT: Choice<DiscoveryConcentrations["positions"][number]["intent"]>[] = (["keep", "reduce_gradually", "reduce_now", "undecided"] as const).map((value) => ({
  value,
  label: CONCENTRATION_INTENT_LABEL[value],
}));
const REASONS: Choice<DiscoveryConcentrations["positions"][number]["reasons"][number]>[] = [
  { value: "low_cost_basis", label: "Low cost basis" },
  { value: "employer_stock", label: "Employer stock" },
  { value: "lock_up", label: "Lock-up" },
  { value: "attachment", label: "Attachment" },
  { value: "other", label: "Other" },
];

const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
const replaceAt = <T,>(xs: T[], i: number, patch: Partial<T>) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x));
const removeAt = <T,>(xs: T[], i: number) => xs.filter((_, j) => j !== i);
const fields3 = "grid grid-cols-1 gap-3 sm:grid-cols-3";

/** "Not discussed yet", and "None" for a list the client can say is empty. */
function Start({
  q,
  labelledBy,
  answered,
  empty,
  noneLabel,
  onNone,
}: {
  q: DiscoveryQuestionId;
  labelledBy: string;
  answered: boolean;
  empty: boolean;
  noneLabel?: string;
  onNone?: () => void;
}) {
  const { notDiscussed } = useEditing();
  const choices: Choice<string>[] = [notChoice, ...(noneLabel ? [{ value: "none", label: noneLabel, shortcut: true }] : [])];
  return (
    <ChoiceButtons
      labelledBy={labelledBy}
      choices={choices}
      selected={[!answered ? NOT : empty && noneLabel ? "none" : ""]}
      onSelect={(c) => (c === NOT ? notDiscussed(q) : onNone?.())}
    />
  );
}

function AddButton({ onClick, children, testId }: { onClick: () => void; children: React.ReactNode; testId?: string }) {
  return (
    <Button size="sm" variant="secondary" onClick={onClick} data-testid={testId}>
      {children}
    </Button>
  );
}

function StatedAmountFields({
  id,
  label,
  value,
  onValue,
}: {
  id: string;
  label: string;
  value: StatedAmount | undefined;
  onValue: (v: StatedAmount | undefined) => void;
}) {
  const v = value ?? {};
  const set = (patch: Partial<StatedAmount>) => {
    const next = { ...v, ...patch };
    onValue(next.amount == null && !next.currency && !next.frequency ? undefined : next);
  };
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-2xs font-medium text-ink-700">{label}</legend>
      <div className={fields3}>
        <NumberField id={`${id}-amount`} label="Amount" value={v.amount} onValue={(n) => set({ amount: n })} />
        <CurrencyField id={`${id}-currency`} value={v.currency} onValue={(c) => set({ currency: c })} />
        <OptionField id={`${id}-frequency`} label="Period" value={v.frequency} options={FREQUENCIES} onValue={(f) => set({ frequency: f })} />
      </div>
    </fieldset>
  );
}

// ---------------------------------------------------------------------------
// Section A: household and finances
// ---------------------------------------------------------------------------

export function HouseholdField({ client }: { client: ClientProfile }) {
  const { P, setAnswer } = useEditing();
  const v = answerValue(client, "household");
  const members = v?.members ?? [];
  const save = (m: DiscoveryHousehold["members"]) => setAnswer("household", { members: m });
  const next: HouseholdRelationship = !members.some((m) => m.relationship === "client")
    ? "client"
    : !members.some((m) => m.relationship === "spouse_partner")
      ? "spouse_partner"
      : "child";
  return (
    <Question q="household" client={client} title="Household" help="Each person by relationship and age. No names or dates of birth are recorded.">
      <Start q="household" labelledBy={`${P}-household`} answered={!!v} empty={members.length === 0} />
      {members.map((m, i) => (
        <Row key={i} label={`${RELATIONSHIP[m.relationship]} ${i + 1}`} onRemove={() => save(removeAt(members, i))}>
          <OptionField
            id={`${P}-household-${i}-rel`}
            label="Relationship"
            value={m.relationship}
            options={RELATIONSHIP}
            onValue={(r) => r && save(replaceAt(members, i, { relationship: r }))}
          />
          <NumberField id={`${P}-household-${i}-age`} label="Age" integer max={130} value={m.age} onValue={(n) => save(replaceAt(members, i, { age: n }))} />
          <OptionField
            id={`${P}-household-${i}-work`}
            label="Employment"
            value={m.employment}
            options={EMPLOYMENT}
            onValue={(e) => save(replaceAt(members, i, { employment: e }))}
          />
          <YesNo
            id={`${P}-household-${i}-dep`}
            label="Financially dependent"
            value={m.dependant}
            onValue={(d) => save(replaceAt(members, i, { dependant: d }))}
          />
        </Row>
      ))}
      <AddButton onClick={() => save([...members, { relationship: next }])} testId="add-household">
        Add a person
      </AddButton>
      <Clarification q="household" client={client} />
    </Question>
  );
}

export function CashFlowField({ client }: { client: ClientProfile }) {
  const { P, setAnswer } = useEditing();
  const v = answerValue(client, "cashFlow");
  const cf: DiscoveryCashFlow = v ?? { incomes: [] };
  const save = (patch: Partial<DiscoveryCashFlow>) => setAnswer("cashFlow", { ...cf, ...patch });
  const incomes = cf.incomes;
  return (
    <Question
      q="cashFlow"
      client={client}
      title="Income and expenses"
      help="Each income as stated, with its currency and period, and the household’s essential and discretionary spending."
    >
      <Start q="cashFlow" labelledBy={`${P}-cashFlow`} answered={!!v} empty={false} />
      {incomes.map((x, i) => (
        <Row key={i} label={`Income ${i + 1}`} onRemove={() => save({ incomes: removeAt(incomes, i) })}>
          <OptionField
            id={`${P}-cashFlow-${i}-source`}
            label="Source"
            value={x.source}
            options={INCOME_SOURCE}
            onValue={(s) => s && save({ incomes: replaceAt(incomes, i, { source: s }) })}
          />
          <NumberField
            id={`${P}-cashFlow-${i}-amount`}
            label="Amount"
            value={x.amount}
            onValue={(n) => save({ incomes: replaceAt(incomes, i, { amount: n }) })}
          />
          <CurrencyField id={`${P}-cashFlow-${i}-currency`} value={x.currency} onValue={(c) => save({ incomes: replaceAt(incomes, i, { currency: c }) })} />
          <OptionField
            id={`${P}-cashFlow-${i}-frequency`}
            label="Period"
            value={x.frequency}
            options={FREQUENCIES}
            onValue={(f) => save({ incomes: replaceAt(incomes, i, { frequency: f }) })}
          />
          <OptionField
            id={`${P}-cashFlow-${i}-stability`}
            label="Stability"
            value={x.stability}
            options={STABILITY}
            onValue={(s) =>
              save({
                incomes: replaceAt(incomes, i, {
                  stability: s,
                  ...(s !== "ends" ? { endsOn: undefined } : {}),
                  ...(s !== "variable" ? { typicalLowYear: undefined } : {}),
                }),
              })
            }
          />
          {x.stability === "ends" && (
            <TextField
              id={`${P}-cashFlow-${i}-ends`}
              type="date"
              label="Ends on"
              value={x.endsOn}
              onValue={(d) => save({ incomes: replaceAt(incomes, i, { endsOn: d }) })}
            />
          )}
          {x.stability === "variable" && (
            <NumberField
              id={`${P}-cashFlow-${i}-low`}
              label="Amount in a low year"
              value={x.typicalLowYear}
              onValue={(n) => save({ incomes: replaceAt(incomes, i, { typicalLowYear: n }) })}
            />
          )}
        </Row>
      ))}
      <AddButton onClick={() => save({ incomes: [...incomes, { source: "employment" }] })} testId="add-income">
        Add an income
      </AddButton>
      <div className="space-y-4">
        <StatedAmountFields
          id={`${P}-cashFlow-essential`}
          label="Essential spending"
          value={cf.essentialSpending}
          onValue={(a) => save({ essentialSpending: a })}
        />
        <StatedAmountFields
          id={`${P}-cashFlow-discretionary`}
          label="Discretionary spending"
          value={cf.discretionarySpending}
          onValue={(a) => save({ discretionarySpending: a })}
        />
      </div>
      <Clarification q="cashFlow" client={client} />
    </Question>
  );
}

export function ReserveField({ client }: { client: ClientProfile }) {
  const { P, setAnswer } = useEditing();
  const accounts = useAtlasStore((s) => s.accounts);
  const v = answerValue(client, "reserve");
  const r: DiscoveryReserve = v ?? {};
  const save = (patch: Partial<DiscoveryReserve>) => setAnswer("reserve", { ...r, ...patch });
  return (
    <Question
      q="reserve"
      client={client}
      title="Emergency reserve"
      help="Cash the client keeps for emergencies. Information only: Stratovell doesn’t set aside or protect this cash in a proposal."
    >
      <Start q="reserve" labelledBy={`${P}-reserve`} answered={!!v} empty={false} />
      <div className={fields3}>
        <NumberField id={`${P}-reserve-amount`} label="Amount" value={r.amount} onValue={(n) => save({ amount: n })} />
        <CurrencyField id={`${P}-reserve-currency`} value={r.currency} onValue={(c) => save({ currency: c })} />
        <NumberField id={`${P}-reserve-months`} label="Target (months of spending)" value={r.targetMonths} onValue={(n) => save({ targetMonths: n })} />
        <OptionField
          id={`${P}-reserve-location`}
          label="Held"
          value={r.location}
          options={{
            stratovell_account: "In an account here",
            elsewhere: "Elsewhere",
          }}
          onValue={(l) =>
            save({
              location: l,
              ...(l !== "stratovell_account" ? { accountId: undefined } : {}),
            })
          }
        />
        {r.location === "stratovell_account" && (
          <OptionField
            id={`${P}-reserve-account`}
            label="Account"
            value={r.accountId}
            options={Object.fromEntries(accounts.map((a) => [a.id, a.name]))}
            onValue={(a) => save({ accountId: a })}
          />
        )}
      </div>
      <Clarification q="reserve" client={client} />
    </Question>
  );
}

export function LiabilitiesField({ client }: { client: ClientProfile }) {
  const { P, setAnswer } = useEditing();
  const holdings = useAtlasStore((s) => s.holdings);
  const imported = holdings.filter((h) => h.assetClass === "liability");
  const v = answerValue(client, "otherLiabilities");
  const items = v?.items ?? [];
  const save = (xs: DiscoveryLiabilities["items"]) => setAnswer("otherLiabilities", { items: xs });
  return (
    <Question q="otherLiabilities" client={client} title="Liabilities" help="Debts not already imported from a statement, with their rate and terms.">
      {imported.length > 0 && (
        <OnFile title="Already imported, not asked for again" href={sectionHref("portfolio", "accounts")} linkText="Edit in Accounts">
          {imported.map((h) => `${h.assetName} (${formatCurrencyCode(Math.abs(h.nativeMarketValue), h.currency)})`).join("; ")}
        </OnFile>
      )}
      <Start
        q="otherLiabilities"
        labelledBy={`${P}-otherLiabilities`}
        answered={!!v}
        empty={items.length === 0}
        noneLabel={imported.length ? "No others" : "None"}
        onNone={() => save([])}
      />
      {items.map((x, i) => (
        <Row key={i} label={`${LIABILITY[x.type]} ${i + 1}`} onRemove={() => save(removeAt(items, i))}>
          <OptionField
            id={`${P}-liab-${i}-type`}
            label="Type"
            value={x.type}
            options={LIABILITY}
            onValue={(t) => t && save(replaceAt(items, i, { type: t }))}
          />
          <NumberField id={`${P}-liab-${i}-balance`} label="Balance" value={x.balance} onValue={(n) => save(replaceAt(items, i, { balance: n }))} />
          <CurrencyField id={`${P}-liab-${i}-currency`} value={x.currency} onValue={(c) => save(replaceAt(items, i, { currency: c }))} />
          <NumberField id={`${P}-liab-${i}-payment`} label="Payment" value={x.payment} onValue={(n) => save(replaceAt(items, i, { payment: n }))} />
          <OptionField
            id={`${P}-liab-${i}-freq`}
            label="Payment period"
            value={x.paymentFrequency}
            options={FREQUENCIES}
            onValue={(f) => save(replaceAt(items, i, { paymentFrequency: f }))}
          />
          <NumberField id={`${P}-liab-${i}-rate`} label="Rate (%)" value={x.rate} onValue={(n) => save(replaceAt(items, i, { rate: n }))} />
          <OptionField
            id={`${P}-liab-${i}-ratetype`}
            label="Rate type"
            value={x.rateType}
            options={{ fixed: "Fixed", variable: "Variable" }}
            onValue={(t) =>
              save(
                replaceAt(items, i, {
                  rateType: t,
                  ...(t !== "variable" ? { resetDate: undefined } : {}),
                }),
              )
            }
          />
          {x.rateType === "variable" && (
            <TextField
              id={`${P}-liab-${i}-reset`}
              type="date"
              label="Rate resets on"
              value={x.resetDate}
              onValue={(d) => save(replaceAt(items, i, { resetDate: d }))}
            />
          )}
          <TextField id={`${P}-liab-${i}-end`} type="date" label="Ends on" value={x.endDate} onValue={(d) => save(replaceAt(items, i, { endDate: d }))} />
        </Row>
      ))}
      <AddButton onClick={() => save([...items, { type: "mortgage" }])} testId="add-liability">
        Add a debt
      </AddButton>
      <Clarification q="otherLiabilities" client={client} />
    </Question>
  );
}

export function OutsideAssetsField({ client }: { client: ClientProfile }) {
  const { P, setAnswer } = useEditing();
  const v = answerValue(client, "outsideAssets");
  const items = v?.items ?? [];
  const save = (xs: DiscoveryOutsideAssets["items"]) => setAnswer("outsideAssets", { items: xs });
  const add = (source: "statement" | "client_estimate") => save([...items, { type: "held_away_account", source }]);
  return (
    <Question
      q="outsideAssets"
      client={client}
      title="Outside assets"
      help="Assets held elsewhere. They inform the conversation and are never included in the proposal."
    >
      <Start q="outsideAssets" labelledBy={`${P}-outsideAssets`} answered={!!v} empty={items.length === 0} noneLabel="None" onNone={() => save([])} />
      {items.map((x, i) => (
        <Row key={i} label={`${OUTSIDE[x.type]} ${i + 1}`} onRemove={() => save(removeAt(items, i))}>
          <OptionField
            id={`${P}-outside-${i}-type`}
            label="Type"
            value={x.type}
            options={OUTSIDE}
            onValue={(t) => t && save(replaceAt(items, i, { type: t }))}
          />
          <TextField id={`${P}-outside-${i}-desc`} label="Description" value={x.description} onValue={(d) => save(replaceAt(items, i, { description: d }))} />
          <OptionField
            id={`${P}-outside-${i}-source`}
            label="Source"
            value={x.source}
            options={SOURCE}
            onValue={(s) => s && save(replaceAt(items, i, { source: s }))}
          />
          <NumberField id={`${P}-outside-${i}-value`} label="Value" value={x.value} onValue={(n) => save(replaceAt(items, i, { value: n }))} />
          <CurrencyField id={`${P}-outside-${i}-currency`} value={x.currency} onValue={(c) => save(replaceAt(items, i, { currency: c }))} />
          <TextField id={`${P}-outside-${i}-asof`} type="date" label="As of" value={x.asOf} onValue={(d) => save(replaceAt(items, i, { asOf: d }))} />
        </Row>
      ))}
      <div className="flex flex-wrap gap-2">
        <AddButton onClick={() => add("statement")} testId="add-outside-statement">
          Add from a statement
        </AddButton>
        <AddButton onClick={() => add("client_estimate")} testId="add-outside-estimate">
          Add the client’s estimate
        </AddButton>
      </div>
      <Clarification q="outsideAssets" client={client} />
    </Question>
  );
}

// ---------------------------------------------------------------------------
// Section B: goals (retirement, shown only when relevant)
// ---------------------------------------------------------------------------

function retirementWhy(client: ClientProfile): string {
  const members = answerValue(client, "household")?.members ?? [];
  const o = answerValue(client, "objectives");
  const reasons: string[] = [];
  if (members.some((m) => m.employment === "retired")) reasons.push("a household member is retired");
  if (members.some((m) => (m.employment === "employed" || m.employment === "self_employed") && (m.age ?? 0) >= 50)) reasons.push("an earner is 50 or older");
  if (o && (o.primary === "fund_spending" || o.secondary.includes("fund_spending"))) reasons.push("funding spending is an objective");
  return `Shown because ${reasons.join(" and ")}.`;
}

export function RetirementField({ client }: { client: ClientProfile }) {
  const { P, setAnswer } = useEditing();
  const v = answerValue(client, "retirement");
  const r: DiscoveryRetirement = v ?? { earners: [] };
  const save = (patch: Partial<DiscoveryRetirement>) => setAnswer("retirement", { ...r, ...patch });
  const benefits = r.benefits ?? [];
  return (
    <Question
      q="retirement"
      client={client}
      title="Retirement"
      why={retirementWhy(client)}
      help="When each earner expects to retire, the spending goal and any pension or government benefits, as stated."
    >
      <Start q="retirement" labelledBy={`${P}-retirement`} answered={!!v} empty={false} />
      {r.earners.map((x, i) => (
        <Row key={i} label={`Earner ${i + 1}`} onRemove={() => save({ earners: removeAt(r.earners, i) })}>
          <OptionField
            id={`${P}-ret-${i}-rel`}
            label="Relationship"
            value={x.relationship}
            options={RELATIONSHIP}
            onValue={(rel) => rel && save({ earners: replaceAt(r.earners, i, { relationship: rel }) })}
          />
          <YesNo
            id={`${P}-ret-${i}-retired`}
            label="Already retired"
            value={x.retired}
            onValue={(b) => save({ earners: replaceAt(r.earners, i, { retired: b }) })}
          />
          {!x.retired && (
            <NumberField
              integer
              id={`${P}-ret-${i}-year`}
              label="Target retirement year"
              value={x.targetYear}
              onValue={(n) => save({ earners: replaceAt(r.earners, i, { targetYear: n }) })}
            />
          )}
        </Row>
      ))}
      <AddButton
        onClick={() =>
          save({
            earners: [...r.earners, { relationship: r.earners.length ? "spouse_partner" : "client" }],
          })
        }
        testId="add-earner"
      >
        Add an earner
      </AddButton>
      <StatedAmountFields id={`${P}-ret-goal`} label="Retirement spending goal" value={r.spendingGoal} onValue={(a) => save({ spendingGoal: a })} />
      {benefits.map((b, i) => (
        <Row key={i} label={`Benefit ${i + 1}`} onRemove={() => save({ benefits: removeAt(benefits, i) })}>
          <OptionField
            id={`${P}-ben-${i}-type`}
            label="Benefit"
            value={b.type}
            options={{ pension: "Pension", government: "Government" }}
            onValue={(t) => t && save({ benefits: replaceAt(benefits, i, { type: t }) })}
          />
          <NumberField id={`${P}-ben-${i}-amount`} label="Amount" value={b.amount} onValue={(n) => save({ benefits: replaceAt(benefits, i, { amount: n }) })} />
          <CurrencyField id={`${P}-ben-${i}-currency`} value={b.currency} onValue={(c) => save({ benefits: replaceAt(benefits, i, { currency: c }) })} />
          <OptionField
            id={`${P}-ben-${i}-freq`}
            label="Period"
            value={b.frequency}
            options={FREQUENCIES}
            onValue={(f) => save({ benefits: replaceAt(benefits, i, { frequency: f }) })}
          />
          <NumberField
            integer
            id={`${P}-ben-${i}-start`}
            label="Starts (year)"
            value={b.startYear}
            onValue={(n) => save({ benefits: replaceAt(benefits, i, { startYear: n }) })}
          />
        </Row>
      ))}
      <AddButton onClick={() => save({ benefits: [...benefits, { type: "pension" }] })} testId="add-benefit">
        Add a benefit
      </AddButton>
      <Clarification q="retirement" client={client} />
    </Question>
  );
}

// ---------------------------------------------------------------------------
// Section C: risk
// ---------------------------------------------------------------------------

const BEHAVIOUR_PROMPTS: {
  key: Exclude<keyof DiscoveryBehaviour, "pastDeclineWhen">;
  prompt: string;
}[] = [
  {
    key: "declineResponse",
    prompt: "If the portfolio fell by about a fifth over a few months, the client would…",
  },
  { key: "feeling", prompt: "Which matters most to the client?" },
  {
    key: "tolerableFall",
    prompt: "The largest fall over one year the client says they could accept",
  },
  { key: "pastDecline", prompt: "In a past large market fall, the client…" },
];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function BehaviourField({ client }: { client: ClientProfile }) {
  const { P, setAnswer } = useEditing();
  const v = answerValue(client, "behaviour");
  const b: DiscoveryBehaviour = v ?? {};
  const save = (patch: Partial<DiscoveryBehaviour>) => setAnswer("behaviour", { ...b, ...patch });
  return (
    <Question
      q="behaviour"
      client={client}
      title="Response to a market decline"
      help="The client’s own answers, recorded as given. Stratovell doesn’t score them or turn them into a level."
    >
      <Start q="behaviour" labelledBy={`${P}-behaviour`} answered={!!v} empty={false} />
      {BEHAVIOUR_PROMPTS.map(({ key, prompt }) => {
        const words = BEHAVIOUR_WORDS[key] as Record<string, string>;
        return (
          <div key={key} className="space-y-1">
            <p id={`${P}-behaviour-${key}`} className="text-[13px] text-ink-800">
              {prompt}
            </p>
            <ChoiceButtons
              labelledBy={`${P}-behaviour-${key}`}
              choices={Object.entries(words).map(([value, label]) => ({
                value,
                label: cap(label),
              }))}
              selected={b[key] ? [b[key] as string] : []}
              onSelect={(x) =>
                save({
                  [key]: b[key] === x ? undefined : x,
                } as Partial<DiscoveryBehaviour>)
              }
            />
          </div>
        );
      })}
      {b.pastDecline && b.pastDecline !== "no_experience" && (
        <TextField
          id={`${P}-behaviour-when`}
          label="When was that? (in the client’s words)"
          value={b.pastDeclineWhen}
          onValue={(w) => save({ pastDeclineWhen: w })}
        />
      )}
      <Clarification q="behaviour" client={client} />
    </Question>
  );
}

export function ExperienceField({ client }: { client: ClientProfile }) {
  const { P, setAnswer } = useEditing();
  const v = answerValue(client, "experience");
  const e: DiscoveryExperience = v ?? { products: [] };
  const save = (patch: Partial<DiscoveryExperience>) => setAnswer("experience", { ...e, ...patch });
  return (
    <Question q="experience" client={client} title="Investment experience">
      <Start q="experience" labelledBy={`${P}-experience`} answered={!!v} empty={false} />
      <div className="w-40">
        <NumberField id={`${P}-experience-years`} label="Years investing" value={e.years} onValue={(n) => save({ years: n })} />
      </div>
      <p id={`${P}-experience-products`} className="text-2xs font-medium text-ink-700">
        Has invested in
      </p>
      <ChoiceButtons
        labelledBy={`${P}-experience-products`}
        multiple
        choices={PRODUCTS}
        selected={e.products}
        onSelect={(p) => save({ products: toggle(e.products, p) })}
      />
      <p id={`${P}-experience-decisions`} className="text-2xs font-medium text-ink-700">
        Investment decisions
      </p>
      <ChoiceButtons
        labelledBy={`${P}-experience-decisions`}
        choices={Object.entries(DECISIONS).map(([value, label]) => ({
          value: value as keyof typeof DECISIONS,
          label,
        }))}
        selected={e.decisions ? [e.decisions] : []}
        onSelect={(d) => save({ decisions: e.decisions === d ? undefined : d })}
      />
      <Clarification q="experience" client={client} />
    </Question>
  );
}

export function ExternalProfilesField({ client }: { client: ClientProfile }) {
  const { P, setAnswer } = useEditing();
  const v = answerValue(client, "externalProfiles");
  const profiles = v?.profiles ?? [];
  const save = (xs: ExternalRiskProfile[]) => setAnswer("externalProfiles", { profiles: xs });
  return (
    <Question
      q="externalProfiles"
      client={client}
      title="External risk profiles"
      help="A result from another questionnaire or document, recorded exactly as given. It isn’t converted to a Stratovell level or used to set one."
    >
      <Start q="externalProfiles" labelledBy={`${P}-externalProfiles`} answered={!!v} empty={profiles.length === 0} noneLabel="None" onNone={() => save([])} />
      {profiles.map((x, i) => (
        <Row key={i} label={`External profile ${i + 1}`} onRemove={() => save(removeAt(profiles, i))}>
          <TextField
            id={`${P}-ext-${i}-provider`}
            label="Provider or tool"
            value={x.provider}
            onValue={(t) => save(replaceAt(profiles, i, { provider: t ?? "" }))}
          />
          <TextField id={`${P}-ext-${i}-result`} label="Result, as given" value={x.result} onValue={(t) => save(replaceAt(profiles, i, { result: t ?? "" }))} />
          <TextField id={`${P}-ext-${i}-scale`} label="Its scale (if stated)" value={x.scale} onValue={(t) => save(replaceAt(profiles, i, { scale: t }))} />
          <TextField id={`${P}-ext-${i}-date`} type="date" label="Date" value={x.date} onValue={(t) => save(replaceAt(profiles, i, { date: t }))} />
          <TextField
            id={`${P}-ext-${i}-doc`}
            label="Document reference"
            value={x.documentRef}
            onValue={(t) => save(replaceAt(profiles, i, { documentRef: t }))}
          />
        </Row>
      ))}
      <AddButton onClick={() => save([...profiles, { provider: "", result: "" }])} testId="add-external">
        Add a profile
      </AddButton>
    </Question>
  );
}

const LEVEL_WORD = { low: "Low", moderate: "Moderate", high: "High" } as const;

/**
 * The advisor's overall assessment: no level is preselected, suggested or calculated. The rationale is typed first if
 * the advisor likes (kept on screen) and recorded with the level once one is chosen.
 */
export function RiskAssessmentField({ client }: { client: ClientProfile }) {
  const { P, setAnswer, notDiscussed } = useEditing();
  const v = answerValue(client, "riskAssessment");
  const will = answerValue(client, "lossWillingness");
  const able = answerValue(client, "lossAbility");
  // Codex review of a2b2028 (P2-2): the rationale and reconciliation are saved with the level, so they wait for it.
  // Before a level is chosen they are locked, never held in this editor's own state where Confirm & next, leaving the
  // page or a reload would lose them.
  const rationale = v?.rationale ?? "";
  const reconciliation = v?.reconciliation ?? "";
  const differ = !!will && !!able && will.level !== able.level;
  const levelFirst = !v ? `${P}-riskAssessment-level-first` : undefined;
  const write = (patch: { rationale?: string; reconciliation?: string }) => {
    if (!v) return;
    const next = { ...v, ...patch };
    setAnswer("riskAssessment", {
      level: next.level,
      rationale: next.rationale,
      ...(next.reconciliation?.trim() ? { reconciliation: next.reconciliation } : {}),
    });
  };
  const note = (q: "lossWillingness" | "lossAbility") => client.discovery?.answers[q]?.note?.trim();
  const behaviour = describeAnswer(client, "behaviour");
  const external = answerValue(client, "externalProfiles")?.profiles ?? [];
  return (
    <Question
      q="riskAssessment"
      client={client}
      title="Overall risk assessment"
      help="Your assessment, with your reasons. Stratovell doesn’t calculate, suggest or default a level."
    >
      <OnFile title="What it rests on">
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
          <dt className="text-ink-500">Willingness</dt>
          <dd>{will ? `${LEVEL_WORD[will.level]}${note("lossWillingness") ? `: ${note("lossWillingness")}` : ""}` : "Not recorded"}</dd>
          <dt className="text-ink-500">Capacity</dt>
          <dd>{able ? `${LEVEL_WORD[able.level]}${note("lossAbility") ? `: ${note("lossAbility")}` : ""}` : "Not recorded"}</dd>
          <dt className="text-ink-500">Decline responses</dt>
          <dd>{behaviour ?? "Not recorded"}</dd>
          {external.length > 0 && (
            <>
              <dt className="text-ink-500">External profiles</dt>
              <dd>{external.map((x) => `${x.provider || "Unnamed"}: ${x.result || "no result"}${x.scale ? ` (${x.scale})` : ""}`).join("; ")}</dd>
            </>
          )}
        </dl>
      </OnFile>
      <ChoiceButtons
        labelledBy={`${P}-riskAssessment`}
        choices={[{ ...notChoice, label: "Not assessed yet" }, ...LEVELS] as Choice<string>[]}
        selected={[v ? v.level : NOT]}
        onSelect={(l) =>
          l === NOT
            ? notDiscussed("riskAssessment")
            : setAnswer("riskAssessment", {
                level: l as (typeof LEVELS)[number]["value"],
                rationale,
                ...(reconciliation.trim() ? { reconciliation } : {}),
              })
        }
      />
      <div>
        <Label htmlFor={`${P}-riskAssessment-rationale`}>Rationale (required)</Label>
        {levelFirst && (
          <p id={levelFirst} className="mb-1 text-2xs text-ink-500">
            Choose a level first. The rationale is saved with it.
          </p>
        )}
        <Textarea
          id={`${P}-riskAssessment-rationale`}
          rows={2}
          value={rationale}
          disabled={!v}
          aria-describedby={levelFirst}
          onChange={(e) => write({ rationale: e.target.value })}
        />
      </div>
      {differ && (
        <div>
          <Label htmlFor={`${P}-riskAssessment-reconciliation`}>
            Willingness ({LEVEL_WORD[will!.level]}) and capacity ({LEVEL_WORD[able!.level]}) differ: how you reconciled them (required)
          </Label>
          <Textarea
            id={`${P}-riskAssessment-reconciliation`}
            rows={2}
            value={reconciliation}
            disabled={!v}
            aria-describedby={levelFirst}
            onChange={(e) => write({ reconciliation: e.target.value })}
          />
        </div>
      )}
    </Question>
  );
}

// ---------------------------------------------------------------------------
// Section D: tax and holdings
// ---------------------------------------------------------------------------

type Money = { amount: number; currency?: CurrencyCode };

function SignedAmount({ id, label, value, onValue }: { id: string; label: string; value: Money | undefined; onValue: (v: Money | undefined) => void }) {
  // The chosen sign and currency live beside the stored amount (#159 review): choosing Loss before typing the amount,
  // or clearing and retyping it, keeps it a loss.
  const [chosen, setChosen] = React.useState<Pick<SignedAmountState, "sign" | "currency">>({});
  const state: SignedAmountState = { value, ...chosen };
  const view = signedAmountView(state);
  const step = (action: SignedAmountAction) => {
    const next = signedAmountStep(state, action);
    setChosen({ sign: next.sign, currency: next.currency });
    if (JSON.stringify(next.value ?? null) !== JSON.stringify(value ?? null)) onValue(next.value);
  };
  return (
    <fieldset className="space-y-1.5">
      <legend id={`${id}-legend`} className="text-2xs font-medium text-ink-700">
        {label}
      </legend>
      <ChoiceButtons
        labelledBy={`${id}-legend`}
        choices={[
          { value: "gain", label: "Gain" },
          { value: "loss", label: "Loss" },
        ]}
        selected={view.sign ? [view.sign] : []}
        onSelect={(s) => step({ kind: "sign", sign: s === "loss" ? "loss" : "gain" })}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <NumberField id={`${id}-amount`} label="Amount" value={view.abs} onValue={(n) => step({ kind: "amount", amount: n })} />
        <CurrencyField id={`${id}-currency`} value={view.currency} onValue={(c) => step({ kind: "currency", currency: c })} />
      </div>
    </fieldset>
  );
}

/** Accounts grouped by their recorded tax treatment, so a long account list reads as a few lines. */
function treatmentGroups(accounts: { name: string; taxTreatment?: Parameters<typeof taxTreatmentStatus>[0]["taxTreatment"] }[]): [string, string[]][] {
  const groups = new Map<string, string[]>();
  for (const a of accounts) {
    const s = taxTreatmentStatus(a);
    const label = s.status === "recorded" && s.value ? TAX_TREATMENT_LABEL[s.value] : s.status === "unknown" ? "Unknown" : "Not recorded";
    groups.set(label, [...(groups.get(label) ?? []), a.name]);
  }
  return [...groups];
}

export function TaxCircumstancesField({ client }: { client: ClientProfile }) {
  const { P, setAnswer } = useEditing();
  const accounts = useAtlasStore((s) => s.accounts);
  const v = answerValue(client, "taxCircumstances");
  const t: DiscoveryTax = v ?? {};
  const save = (patch: Partial<DiscoveryTax>) => setAnswer("taxCircumstances", { ...t, ...patch });
  const residency = client.taxResidency ? getCountryConfig(client.taxResidency).name : "Not recorded";
  return (
    <Question q="taxCircumstances" client={client} title="Tax circumstances" help="As the client stated them. Stratovell doesn’t calculate tax.">
      <OnFile title="On file" href={sectionHref("client", "profile")} linkText="Edit residency in Profile; tax treatment in Accounts">
        <p>Tax residency: {residency}</p>
        {accounts.length > 0 && (
          <ul>
            {treatmentGroups(accounts).map(([label, names]) => (
              <li key={label}>
                Account tax treatment, {label.toLowerCase()}: {names.length > 3 ? `${names.length} accounts` : names.join(", ")}
              </li>
            ))}
          </ul>
        )}
      </OnFile>
      <Start q="taxCircumstances" labelledBy={`${P}-taxCircumstances`} answered={!!v} empty={false} />
      <div className={fields3}>
        <OptionField id={`${P}-tax-filing`} label="Filing status" value={t.filingStatus} options={FILING} onValue={(f) => save({ filingStatus: f })} />
        <NumberField id={`${P}-tax-rate`} label="Marginal rate (%)" max={100} value={t.marginalRate} onValue={(n) => save({ marginalRate: n })} />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SignedAmount
          id={`${P}-tax-gains`}
          label="Expected realised gains or losses this year"
          value={t.expectedGains}
          onValue={(g) => save({ expectedGains: g })}
        />
        <fieldset className="space-y-1.5">
          <legend className="text-2xs font-medium text-ink-700">Loss carry-forward</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <NumberField
              id={`${P}-tax-carry-amount`}
              label="Amount"
              value={t.lossCarryForward?.amount}
              onValue={(n) =>
                save({
                  lossCarryForward:
                    n == null
                      ? undefined
                      : {
                          amount: n,
                          ...(t.lossCarryForward?.currency ? { currency: t.lossCarryForward.currency } : {}),
                        },
                })
              }
            />
            <CurrencyField
              id={`${P}-tax-carry-currency`}
              value={t.lossCarryForward?.currency}
              onValue={(c) =>
                t.lossCarryForward &&
                save({
                  lossCarryForward: {
                    amount: t.lossCarryForward.amount,
                    ...(c ? { currency: c } : {}),
                  },
                })
              }
            />
          </div>
        </fieldset>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <YesNo id={`${P}-tax-charity`} label="Plans charitable giving" value={t.charitableIntent} onValue={(b) => save({ charitableIntent: b })} />
        <YesNo id={`${P}-tax-gift`} label="Open to gifting appreciated securities" value={t.giftAppreciated} onValue={(b) => save({ giftAppreciated: b })} />
      </div>
      <Clarification q="taxCircumstances" client={client} />
    </Question>
  );
}

type Position = DiscoveryConcentrations["positions"][number];
const keyOf = (k: string) => k.trim().toUpperCase();

/**
 * The flagged positions: the questionnaire's own facts, or, where there is no questionnaire around the field (Claude's
 * question card, final usability task 1), the same evaluation of this workspace with its classification records.
 */
function useConcentratedPositions() {
  const overview = useOverview();
  const holdings = useAtlasStore((s) => s.holdings);
  const fxRates = useAtlasStore((s) => s.fxRates);
  const currency = useAtlasStore((s) => s.client.proposalOutputCurrency);
  const classifications = useAtlasStore((s) => s.classifications);
  return React.useMemo(
    () => overview?.facts.concentratedPositions ?? discoveryFactsOf(holdings, fxRates, currency, classifications).concentratedPositions,
    [overview, holdings, fxRates, currency, classifications]
  );
}

export function ConcentrationsField({ client }: { client: ClientProfile }) {
  const { P, setAnswer } = useEditing();
  const facts = useConcentratedPositions();
  const v = answerValue(client, "concentrations");
  const positions = v?.positions ?? [];
  const find = (key: string) => positions.find((p) => keyOf(p.key) === keyOf(key));
  const upsert = (key: string, label: string, patch: Partial<Position>) => {
    const existing = find(key);
    const next = existing
      ? positions.map((p) => (p === existing ? { ...p, ...patch } : p))
      : [
          ...positions,
          {
            key,
            label,
            intent: patch.intent ?? "undecided",
            reasons: [],
            ...patch,
          } as Position,
        ];
    setAnswer("concentrations", { positions: next });
  };
  const others = positions.filter((p) => !facts.some((f) => keyOf(f.key) === keyOf(p.key)));
  const why = facts.length
    ? `Required because ${facts.length === 1 ? "this position is" : "these positions are"} 8% or more of the portfolio: ${facts.map((f) => (f.pct != null ? `${f.label} (${f.pct.toFixed(1)}%)` : f.label)).join(", ")}.`
    : "Shown because the client has a business interest or property outside the portfolio.";
  const [newLabel, setNewLabel] = React.useState("");
  const rows: { key: string; label: string; pct?: number; p?: Position }[] = [
    ...facts.map((f) => ({
      key: f.key,
      label: f.label,
      pct: f.pct,
      p: find(f.key),
    })),
    ...others.map((p) => ({ key: p.key, label: p.label, p })),
  ];
  return (
    <Question
      q="concentrations"
      client={client}
      title="Concentrated positions"
      why={why}
      help="The client’s intent for each position. “Keep” and Securities to retain are one instruction: changing either updates the other."
    >
      <Start q="concentrations" labelledBy={`${P}-concentrations`} answered={!!v} empty={false} />
      {rows.map(({ key, label, pct, p }) => {
        const id = `${P}-conc-${key.replace(/[^A-Za-z0-9]/g, "_")}`;
        return (
          <div key={key} className="rounded-md bg-white px-3 py-3 ring-1 ring-inset ring-ink-100 space-y-2" data-testid="concentration-row">
            <p className="text-[13px] font-medium text-ink-900">
              {label}
              {pct != null && <span className="ml-2 font-normal text-ink-500">{pct.toFixed(1)}% of the portfolio</span>}
              {!p?.intent && pct != null && <span className="ml-2 text-2xs font-medium text-warning-600">Intent not recorded</span>}
            </p>
            <p id={`${id}-intent`} className="text-2xs font-medium text-ink-700">
              Intent
            </p>
            <ChoiceButtons labelledBy={`${id}-intent`} choices={INTENT} selected={p ? [p.intent] : []} onSelect={(i) => upsert(key, label, { intent: i })} />
            {p && (
              <>
                <p id={`${id}-reasons`} className="text-2xs font-medium text-ink-700">
                  Reasons (optional)
                </p>
                <ChoiceButtons
                  labelledBy={`${id}-reasons`}
                  multiple
                  choices={REASONS}
                  selected={p.reasons}
                  onSelect={(r) => upsert(key, label, { reasons: toggle(p.reasons, r) })}
                />
                <TextField
                  id={`${id}-constraints`}
                  label="Constraints (for example, a lock-up end date)"
                  value={p.constraints}
                  onValue={(c) => upsert(key, label, { constraints: c })}
                />
              </>
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-full sm:w-64">
          <Label htmlFor={`${P}-conc-new`}>Another position (outside the portfolio)</Label>
          <input
            id={`${P}-conc-new`}
            className="h-9 w-full rounded-md border border-ink-200 bg-white px-3 text-sm text-ink-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
          />
        </div>
        <AddButton
          onClick={() => {
            const label = newLabel.trim();
            if (!label || find(label)) return;
            upsert(label, label, { intent: "undecided" });
            setNewLabel("");
          }}
          testId="add-concentration"
        >
          Add position
        </AddButton>
      </div>
      <Clarification q="concentrations" client={client} />
    </Question>
  );
}

// ---------------------------------------------------------------------------
// Section E: preferences
// ---------------------------------------------------------------------------

export function PreferencesField({ client }: { client: ClientProfile }) {
  const { P, setAnswer } = useEditing();
  const v = answerValue(client, "preferences");
  const p: DiscoveryPreferences = v ?? {};
  const save = (patch: Partial<DiscoveryPreferences>) => setAnswer("preferences", { ...p, ...patch });
  const veh = p.vehicles ?? { prefer: [], avoid: [] };
  const setVeh = (side: "prefer" | "avoid", x: DiscoveryVehicle) => {
    const other = side === "prefer" ? "avoid" : "prefer";
    const next = {
      ...veh,
      [side]: toggle(veh[side], x),
      [other]: veh[other].filter((y) => y !== x),
    };
    save({
      vehicles: next.prefer.length || next.avoid.length ? next : undefined,
    });
  };
  return (
    <Question
      q="preferences"
      client={client}
      title="Investment preferences"
      help="Preferences guide the proposal; they aren’t enforced restrictions. Record restrictions under Restricted investments."
    >
      <Start q="preferences" labelledBy={`${P}-preferences`} answered={!!v} empty={false} />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="space-y-1">
          <p id={`${P}-pref-prefer`} className="text-2xs font-medium text-ink-700">
            Prefers
          </p>
          <ChoiceButtons labelledBy={`${P}-pref-prefer`} multiple choices={VEHICLES} selected={veh.prefer} onSelect={(x) => setVeh("prefer", x)} />
        </div>
        <div className="space-y-1">
          <p id={`${P}-pref-avoid`} className="text-2xs font-medium text-ink-700">
            Would rather avoid
          </p>
          <ChoiceButtons labelledBy={`${P}-pref-avoid`} multiple choices={VEHICLES} selected={veh.avoid} onSelect={(x) => setVeh("avoid", x)} />
        </div>
      </div>
      <div className="space-y-1">
        <p id={`${P}-pref-management`} className="text-2xs font-medium text-ink-700">
          Management style
        </p>
        <ChoiceButtons
          labelledBy={`${P}-pref-management`}
          choices={[
            { value: "passive", label: "Passive" },
            { value: "active", label: "Active" },
            { value: "either", label: "Either" },
          ]}
          selected={p.management ? [p.management] : []}
          onSelect={(m) =>
            save({
              management: p.management === m ? undefined : (m as DiscoveryPreferences["management"]),
            })
          }
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <YesNo id={`${P}-pref-income`} label="Prefers income-producing investments" value={p.incomeProducing} onValue={(b) => save({ incomeProducing: b })} />
        <YesNo id={`${P}-pref-home`} label="Prefers home-country investments" value={p.homeCountry} onValue={(b) => save({ homeCountry: b })} />
      </div>
      <TextField id={`${P}-pref-values`} label="Values-based preferences" multiline value={p.values} onValue={(t) => save({ values: t })} />
      <Clarification q="preferences" client={client} />
    </Question>
  );
}
