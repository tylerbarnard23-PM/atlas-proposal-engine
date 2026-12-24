import type {
  ClientDiscovery,
  ClientProfile,
  DiscoveryAnswerState,
  DiscoveryBehaviour,
  DiscoveryCashFlow,
  DiscoveryConcentrations,
  DiscoveryExperience,
  DiscoveryHousehold,
  DiscoveryLevel,
  DiscoveryLiabilities,
  DiscoveryObjective,
  DiscoveryOutsideAssets,
  DiscoveryPreferences,
  CoreDiscoveryQuestionId,
  DiscoveryQuestionId,
  DiscoveryReserve,
  DiscoveryRetirement,
  DiscoveryRiskAssessment,
  DiscoveryState,
  DiscoveryTax,
  ExternalRiskProfile,
  PresentedClientBrief,
  PresentedRiskAssessment,
  RestrictedCategory,
} from "@/domain/types";
import { contentHash } from "./snapshotRecord";

// #109 — client discovery. The advisor records what was discussed with the
// client; nothing here is inferred. A question with no recorded state is "Not
// discussed yet", whatever an older field or a default says. Existing profile
// fields keep the value where their meaning is the same (time horizon, tax
// sensitivity, restricted investments: one source of truth); `client.discovery`
// holds the rest, each question's status and its review. An older field's
// value is never adopted as an answer: the advisor records it explicitly.
// A review stores the answer's content hash, so editing the answer makes it stale.
// The same brief is shown to the advisor and given to Stratovell AI.

export const OBJECTIVES: { id: DiscoveryObjective; label: string }[] = [
  { id: "preserve_wealth", label: "Preserve wealth" },
  { id: "generate_income", label: "Generate income" },
  { id: "grow_wealth", label: "Grow wealth" },
  { id: "reduce_concentration", label: "Reduce concentration" },
  { id: "fund_spending", label: "Fund upcoming spending" },
];
export const objectiveLabel = (o: DiscoveryObjective) => OBJECTIVES.find((x) => x.id === o)?.label ?? o;

export const QUESTIONS: { id: CoreDiscoveryQuestionId; label: string }[] = [
  { id: "objectives", label: "Objectives" },
  { id: "timeHorizon", label: "Time horizon" },
  { id: "liquidity", label: "Liquidity needs" },
  { id: "income", label: "Income needs" },
  { id: "lossWillingness", label: "Willingness to accept losses" },
  { id: "lossAbility", label: "Ability to absorb losses" },
  { id: "taxSensitivity", label: "Tax sensitivity" },
  { id: "securitiesToRetain", label: "Securities to retain" },
  { id: "restrictedInvestments", label: "Restricted investments" },
  { id: "otherConstraints", label: "Other constraints" },
];

// ---------------------------------------------------------------------------
// PR 1 of the evidence-based proposals plan (docs/roadmap/EVIDENCE_BASED_PROPOSALS.md section 3; impact note in
// docs/roadmap/DISCOVERY_ENGINE.md). The ten questions above keep their order, labels, canonical fields and answer
// hashes; the brief, its model-bound form and the share stay on them until the evidence register (PR 5). The full
// catalogue adds the new questions, each in one of five sections, with its requirement and the states it allows.
// Nothing here scores, proposes or defaults a level.
// ---------------------------------------------------------------------------

export type DiscoverySection = "A" | "B" | "C" | "D" | "E";
/** Conditional questions resolve to required, recommended or hidden through CONDITIONS. */
export type Requirement = "required" | "recommended" | "conditional" | "optional";
type StateBeyond = Exclude<DiscoveryState, "answered" | "not_discussed">;

export interface QuestionDefinition {
  id: DiscoveryQuestionId;
  label: string;
  section: DiscoverySection;
  requirement: Requirement;
  /** States allowed beyond Answered and Not discussed. */
  states: StateBeyond[];
}

const UD: StateBeyond[] = ["unknown", "declined"];
const U: StateBeyond[] = ["unknown"];
const label0 = (id: DiscoveryQuestionId) => QUESTIONS.find((x) => x.id === id)!.label;

/** Every question, in section order (spec 3.2). */
export const ALL_QUESTIONS: QuestionDefinition[] = [
  { id: "household", label: "Household", section: "A", requirement: "recommended", states: UD },
  { id: "cashFlow", label: "Income and expenses", section: "A", requirement: "recommended", states: UD },
  { id: "reserve", label: "Emergency reserve", section: "A", requirement: "recommended", states: U },
  { id: "otherLiabilities", label: "Liabilities", section: "A", requirement: "recommended", states: UD },
  { id: "outsideAssets", label: "Outside assets", section: "A", requirement: "recommended", states: UD },
  { id: "objectives", label: label0("objectives"), section: "B", requirement: "required", states: [] },
  { id: "timeHorizon", label: label0("timeHorizon"), section: "B", requirement: "required", states: [] },
  { id: "retirement", label: "Retirement", section: "B", requirement: "conditional", states: UD },
  { id: "income", label: label0("income"), section: "B", requirement: "required", states: U },
  { id: "liquidity", label: label0("liquidity"), section: "B", requirement: "required", states: U },
  { id: "lossWillingness", label: label0("lossWillingness"), section: "C", requirement: "required", states: [] },
  { id: "lossAbility", label: label0("lossAbility"), section: "C", requirement: "required", states: [] },
  { id: "behaviour", label: "Response to a market decline", section: "C", requirement: "required", states: UD },
  { id: "experience", label: "Investment experience", section: "C", requirement: "recommended", states: UD },
  { id: "externalProfiles", label: "External risk profiles", section: "C", requirement: "optional", states: [] },
  { id: "riskAssessment", label: "Overall risk assessment", section: "C", requirement: "required", states: [] },
  { id: "taxSensitivity", label: label0("taxSensitivity"), section: "D", requirement: "required", states: [] },
  { id: "taxCircumstances", label: "Tax circumstances", section: "D", requirement: "recommended", states: UD },
  { id: "concentrations", label: "Concentrated positions", section: "D", requirement: "conditional", states: U },
  { id: "securitiesToRetain", label: label0("securitiesToRetain"), section: "D", requirement: "required", states: [] },
  { id: "restrictedInvestments", label: label0("restrictedInvestments"), section: "D", requirement: "required", states: [] },
  { id: "preferences", label: "Investment preferences", section: "E", requirement: "recommended", states: U },
  { id: "otherConstraints", label: label0("otherConstraints"), section: "E", requirement: "optional", states: [] },
];
const DEF = new Map(ALL_QUESTIONS.map((q) => [q.id, q]));
export const questionLabel = (q: DiscoveryQuestionId) => DEF.get(q)!.label;

export const SECTION_LABEL: Record<DiscoverySection, string> = { A: "Household and finances", B: "Goals", C: "Risk", D: "Tax and holdings", E: "Preferences and other constraints" };
export const sectionsOf = () =>
  (Object.keys(SECTION_LABEL) as DiscoverySection[]).map((id) => ({ id, label: SECTION_LABEL[id], questions: ALL_QUESTIONS.filter((q) => q.section === id).map((q) => q.id) }));

export const TIMING_LABEL = { within_1_year: "within 1 year", "1_to_3_years": "in 1 to 3 years", over_3_years: "in more than 3 years" } as const;
export const FREQUENCY_LABEL = { monthly: "per month", quarterly: "per quarter", annually: "per year" } as const;

/** Each question's answer, as recorded (wherever it is stored). */
export interface DiscoveryValues {
  objectives: { primary: DiscoveryObjective; secondary: DiscoveryObjective[] };
  timeHorizon: { years: number };
  liquidity: NonNullable<ClientDiscovery["liquidity"]>;
  income: NonNullable<ClientDiscovery["income"]>;
  lossWillingness: { level: DiscoveryLevel };
  lossAbility: { level: DiscoveryLevel };
  taxSensitivity: { level: DiscoveryLevel };
  securitiesToRetain: { securities: string[] };
  restrictedInvestments: { securities: string[]; categories?: RestrictedCategory[] };
  otherConstraints: { text: string };
  household: DiscoveryHousehold;
  cashFlow: DiscoveryCashFlow;
  reserve: DiscoveryReserve;
  otherLiabilities: DiscoveryLiabilities;
  outsideAssets: DiscoveryOutsideAssets;
  retirement: DiscoveryRetirement;
  behaviour: DiscoveryBehaviour;
  experience: DiscoveryExperience;
  externalProfiles: { profiles: ExternalRiskProfile[] };
  riskAssessment: DiscoveryRiskAssessment;
  taxCircumstances: DiscoveryTax;
  concentrations: DiscoveryConcentrations;
  preferences: DiscoveryPreferences;
}

const stateOf = (c: ClientProfile, q: DiscoveryQuestionId): DiscoveryAnswerState | undefined => c.discovery?.answers[q];
const answered = (c: ClientProfile, q: DiscoveryQuestionId) => stateOf(c, q)?.status === "answered";
const isBeyond = (s: DiscoveryState | undefined): s is StateBeyond => s === "unknown" || s === "declined";

/** The answer's state: Answered only with a recorded value; Unknown and Declined are states, never values. */
export function answerState(c: ClientProfile, q: DiscoveryQuestionId): DiscoveryState {
  const s = stateOf(c, q)?.status;
  if (isBeyond(s)) return s;
  return answerValue(c, q) == null ? "not_discussed" : "answered";
}

/** The recorded answer, or null when the question isn't answered (not discussed, or no state). */
export function answerValue<Q extends DiscoveryQuestionId>(c: ClientProfile, q: Q): DiscoveryValues[Q] | null {
  if (!answered(c, q)) return null;
  const d = c.discovery!;
  const v: { [K in DiscoveryQuestionId]: () => DiscoveryValues[K] | null } = {
    objectives: () => (d.objectives ? { primary: d.objectives.primary, secondary: d.objectives.secondary } : null),
    timeHorizon: () => (Number.isFinite(c.timeHorizonYears) ? { years: c.timeHorizonYears } : null),
    liquidity: () => d.liquidity ?? null,
    income: () => d.income ?? null,
    lossWillingness: () => (d.lossWillingness ? { level: d.lossWillingness } : null),
    lossAbility: () => (d.lossAbility ? { level: d.lossAbility } : null),
    taxSensitivity: () => ({ level: c.taxSensitivity }),
    securitiesToRetain: () => ({ securities: d.securitiesToRetain ?? [] }),
    // Categories enter the value (and so the hash) only when recorded: an existing review stays valid.
    restrictedInvestments: () => ({ securities: c.restrictedSecurities ?? [], ...(d.restrictedCategories?.length ? { categories: d.restrictedCategories } : {}) }),
    otherConstraints: () => ({ text: d.otherConstraints ?? "" }),
    household: () => d.household ?? null,
    cashFlow: () => d.cashFlow ?? null,
    reserve: () => d.reserve ?? null,
    otherLiabilities: () => d.otherLiabilities ?? null,
    outsideAssets: () => d.outsideAssets ?? null,
    retirement: () => d.retirement ?? null,
    behaviour: () => d.behaviour ?? null,
    experience: () => d.experience ?? null,
    externalProfiles: () => (d.externalProfiles ? { profiles: d.externalProfiles } : null),
    riskAssessment: () => d.riskAssessment ?? null,
    taxCircumstances: () => d.tax ?? null,
    concentrations: () => d.concentrations ?? null,
    preferences: () => d.preferences ?? null,
  };
  return v[q]() as DiscoveryValues[Q] | null;
}

/**
 * The answer's content hash (value and clarification): what a review confirms. Unknown and Declined add `state`; an
 * answered or not-discussed question hashes exactly as before (an undefined key is not part of the canonical form).
 */
export function answerHash(c: ClientProfile, q: DiscoveryQuestionId): string {
  const s = stateOf(c, q)?.status;
  return contentHash({ q, value: answerValue(c, q), note: stateOf(c, q)?.note ?? null, state: isBeyond(s) ? s : undefined, basis: q === "riskAssessment" ? assessmentBasis(c) : undefined });
}

/**
 * What the overall assessment rests on (spec 4.1): the willingness and capacity assessments with their rationales, and
 * the client's own answers about a decline (or the note explaining an Unknown or Declined; Codex's review of a398769).
 * Part of the assessment's hash only, so changing any of them after the assessment was
 * reviewed asks for it to be reviewed again; the original ten questions' hashes are untouched.
 */
const ASSESSMENT_BASIS = ["lossWillingness", "lossAbility", "behaviour"] as const;
function assessmentBasis(c: ClientProfile) {
  return ASSESSMENT_BASIS.map((q) => [q, answerState(c, q), answerValue(c, q), stateOf(c, q)?.note ?? null]);
}

export type QuestionStatus = "not_discussed" | "recorded" | "reviewed" | "review_stale";

export function questionStatus(c: ClientProfile, q: DiscoveryQuestionId): QuestionStatus {
  if (answerState(c, q) === "not_discussed") return "not_discussed";
  const review = stateOf(c, q)?.review;
  if (!review) return "recorded";
  return review.answerHash === answerHash(c, q) ? "reviewed" : "review_stale";
}

const emptyDiscovery = (): ClientDiscovery => ({ answers: {} });

function withState(c: ClientProfile, q: DiscoveryQuestionId, patch: Partial<DiscoveryAnswerState> & { status: DiscoveryAnswerState["status"] }, now: string, discovery: Partial<ClientDiscovery> = {}): ClientProfile {
  const d = c.discovery ?? emptyDiscovery();
  const prev = d.answers[q];
  // A review is kept (it may become stale); "Not discussed yet" has nothing to review.
  const next: DiscoveryAnswerState = { ...(prev ?? {}), ...patch, updatedAt: now };
  if (next.status === "not_discussed") delete next.review;
  if (next.note !== undefined && next.note.trim() === "") delete next.note;
  return { ...c, discovery: { ...d, ...discovery, answers: { ...d.answers, [q]: next } } };
}

/**
 * Records an answer. Values with an existing profile field are written there;
 * the rest in `discovery`. Changing an answer leaves its review stale.
 *
 * Keep under Concentrated positions and an entry in Securities to retain are one fact (UI polish PR 5, 8o): recording
 * either answer updates the other in the same write. `facts` (the portfolio's concentrated positions) lets an entry in
 * Securities to retain record Keep for a concentrated position that has no intent yet.
 */
export function recordAnswer<Q extends DiscoveryQuestionId>(c0: ClientProfile, q: Q, value: DiscoveryValues[Q], now: string, facts?: DiscoveryFacts): ClientProfile {
  const v = value as DiscoveryValues[DiscoveryQuestionId];
  // An answer replacing Unknown or Declined: the note explained the missing information, so it doesn't carry over.
  const c = isBeyond(stateOf(c0, q)?.status) ? withoutNote(c0, q) : c0;
  const s = { status: "answered" as const };
  switch (q) {
    case "objectives": {
      const o = v as DiscoveryValues["objectives"];
      const secondary = [...new Set(o.secondary)].filter((x) => x !== o.primary);
      return withState(c, q, s, now, { objectives: { primary: o.primary, secondary } });
    }
    case "timeHorizon":
      return withState({ ...c, timeHorizonYears: (v as DiscoveryValues["timeHorizon"]).years }, q, s, now);
    case "liquidity":
      return withState(c, q, s, now, { liquidity: cleanMoney(v as DiscoveryValues["liquidity"], "planned") });
    case "income":
      return withState(c, q, s, now, { income: cleanMoney(v as DiscoveryValues["income"], "needed") });
    case "lossWillingness":
      return withState(c, q, s, now, { lossWillingness: (v as DiscoveryValues["lossWillingness"]).level });
    case "lossAbility":
      return withState(c, q, s, now, { lossAbility: (v as DiscoveryValues["lossAbility"]).level });
    case "taxSensitivity":
      return withState({ ...c, taxSensitivity: (v as DiscoveryValues["taxSensitivity"]).level }, q, s, now);
    case "securitiesToRetain": {
      const list = cleanList((v as DiscoveryValues["securitiesToRetain"]).securities);
      return keepFromRetain(withState(c, q, s, now, { securitiesToRetain: list }), list, now, facts);
    }
    case "restrictedInvestments": {
      const r = v as DiscoveryValues["restrictedInvestments"];
      const next = withState({ ...c, restrictedSecurities: cleanList(r.securities) }, q, s, now);
      const d = { ...next.discovery! };
      if (r.categories?.length) d.restrictedCategories = r.categories.map((x) => compact(x));
      else delete d.restrictedCategories;
      return { ...next, discovery: d };
    }
    case "otherConstraints":
      return withState(c, q, s, now, { otherConstraints: (v as DiscoveryValues["otherConstraints"]).text });
    case "externalProfiles":
      // As given: provider, date, result and scale are text; nothing is converted or re-scored.
      return withState(c, q, s, now, { externalProfiles: (v as DiscoveryValues["externalProfiles"]).profiles.map((x) => compact(x)) });
    case "taxCircumstances":
      return withState(c, q, s, now, { tax: compact(v as DiscoveryTax) });
    case "concentrations": {
      const conc = compact(v as DiscoveryConcentrations);
      return retainFromKeep(withState(c, q, s, now, { concentrations: conc }), conc, now);
    }
    default: {
      const key = OWN_FIELD[q]!;
      return withState(c, q, s, now, { [key]: compact(v as object) } as Partial<ClientDiscovery>);
    }
  }
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** An entry in Securities to retain names a concentrated position when it is the position's key or its label (trimmed, case ignored). */
export const namesPosition = (entry: string, p: { key: string; label: string }) => sameName(entry, p.key) || sameName(entry, p.label);

/**
 * Securities to retain after Concentrated positions was recorded: each Keep position is on the list, and no entry names
 * a position with another intent. Written (through the internal writer, so the sync doesn't run back) only on a change.
 */
function retainFromKeep(c: ClientProfile, conc: DiscoveryConcentrations, now: string): ClientProfile {
  const kept = conc.positions.filter((p) => p.intent === "keep");
  const other = conc.positions.filter((p) => p.intent !== "keep");
  const retain = answerValue(c, "securitiesToRetain")?.securities ?? [];
  const staying = retain.filter((r) => kept.some((p) => namesPosition(r, p)) || !other.some((p) => namesPosition(r, p)));
  const missing = kept.filter((p) => !retain.some((r) => namesPosition(r, p))).map((p) => p.key);
  if (!missing.length && staying.length === retain.length) return c;
  const base = isBeyond(stateOf(c, "securitiesToRetain")?.status) ? withoutNote(c, "securitiesToRetain") : c;
  return withState(base, "securitiesToRetain", { status: "answered" }, now, { securitiesToRetain: cleanList([...staying, ...missing]) });
}

/**
 * Concentrated positions after Securities to retain was recorded: a position the list names is Keep, and a Keep
 * position it no longer names is Undecided (its earlier intent isn't known). With the portfolio's facts, a concentrated
 * position the list names that has no intent yet is added as Keep. An Unknown or Declined answer holds no intent and is
 * left alone. Written only on a change.
 */
function keepFromRetain(c: ClientProfile, list: string[], now: string, facts?: DiscoveryFacts): ClientProfile {
  const state = answerState(c, "concentrations");
  if (state === "unknown" || state === "declined") return c;
  const current = state === "answered" ? answerValue(c, "concentrations") : undefined;
  const positions = current?.positions ?? [];
  const named = (p: { key: string; label: string }) => list.some((r) => namesPosition(r, p));
  const updated = positions.map((p) => (named(p) ? (p.intent === "keep" ? p : { ...p, intent: "keep" as const }) : p.intent === "keep" ? { ...p, intent: "undecided" as const } : p));
  const added = (facts?.concentratedPositions ?? [])
    .filter((f) => named(f) && !positions.some((p) => sameName(p.key, f.key)))
    .map((f) => ({ key: f.key, label: f.label, intent: "keep" as const, reasons: [] }));
  if (!added.length && updated.every((p, i) => p === positions[i])) return c;
  return withState(c, "concentrations", { status: "answered" }, now, { concentrations: compact({ ...current, positions: [...updated, ...added] }) });
}

/** Drops undefined keys at every depth, so a stored answer equals its saved and restored form. */
function compact<T>(x: T): T {
  if (Array.isArray(x)) return x.map((y) => compact(y)) as T;
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x as object).filter(([, y]) => y !== undefined).map(([k, y]) => [k, compact(y)])) as T;
  return x;
}

/** Each question's own field in `discovery` (the original profile-backed questions have none here). */
const OWN_FIELD: Partial<Record<DiscoveryQuestionId, keyof ClientDiscovery>> = {
  objectives: "objectives",
  liquidity: "liquidity",
  income: "income",
  lossWillingness: "lossWillingness",
  lossAbility: "lossAbility",
  securitiesToRetain: "securitiesToRetain",
  otherConstraints: "otherConstraints",
  household: "household",
  cashFlow: "cashFlow",
  reserve: "reserve",
  otherLiabilities: "otherLiabilities",
  outsideAssets: "outsideAssets",
  retirement: "retirement",
  behaviour: "behaviour",
  experience: "experience",
  externalProfiles: "externalProfiles",
  riskAssessment: "riskAssessment",
  taxCircumstances: "tax",
  concentrations: "concentrations",
  preferences: "preferences",
};

function withoutNote(c: ClientProfile, q: DiscoveryQuestionId): ClientProfile {
  const st = stateOf(c, q);
  if (!st?.note) return c;
  const { note: _n, ...rest } = st;
  void _n;
  return { ...c, discovery: { ...c.discovery!, answers: { ...c.discovery!.answers, [q]: rest } } };
}

/** Clears a question's own stored value (an Unknown, Declined or Not discussed question holds none). */
function clearOwn(c: ClientProfile, q: DiscoveryQuestionId): ClientProfile {
  if (!c.discovery) return c;
  const d = { ...c.discovery };
  const key = OWN_FIELD[q];
  if (key) delete d[key];
  if (q === "restrictedInvestments") delete d.restrictedCategories;
  return { ...c, discovery: d };
}

/**
 * Records Unknown or Declined, with its note. Refused (the client is returned unchanged) for a question that doesn't
 * allow that state. The question's stored value is cleared: Unknown is never a value.
 */
export function recordAnswerState(c: ClientProfile, q: DiscoveryQuestionId, state: StateBeyond, note: string, now: string): ClientProfile {
  if (!DEF.get(q)!.states.includes(state)) return c;
  return clearOwn(withState(c, q, { status: state, note }, now), q);
}

// "No need" carries no amount; a need keeps only what was stated (an amount without a currency is reported as missing, never defaulted).
function cleanMoney<T extends { need: string; amount?: number; currency?: string }>(m: T, needed: string): T {
  if (m.need !== needed) return { need: m.need } as T;
  const out = { ...m };
  if (out.amount == null || !Number.isFinite(out.amount) || out.amount < 0) delete out.amount;
  if (!out.currency) delete out.currency;
  for (const k of Object.keys(out) as (keyof T)[]) if (out[k] === undefined) delete out[k];
  return out;
}
const cleanList = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

/**
 * "Not discussed yet". Values held only by the questionnaire are cleared; an
 * existing profile field (shown elsewhere, e.g. the PDF) keeps its value but
 * is no longer read as the client's answer.
 */
export function markNotDiscussed(c: ClientProfile, q: DiscoveryQuestionId, now: string): ClientProfile {
  return clearOwn(withState(c, q, { status: "not_discussed" }, now), q);
}

/** The clarification recorded with an answer (other constraints are free text already). */
export function setClarification(c: ClientProfile, q: Exclude<DiscoveryQuestionId, "otherConstraints">, note: string, now: string): ClientProfile {
  const prev = stateOf(c, q);
  if (!prev || prev.status !== "answered") return c;
  return withState(c, q, { status: "answered", note }, now);
}

/** The advisor's review of every answered question, at `now` (unanswered ones have nothing to review). */
export function recordReview(c: ClientProfile, now: string, questions: DiscoveryQuestionId[] = ALL_QUESTIONS.map((x) => x.id)): ClientProfile {
  if (!c.discovery) return c;
  const answers = { ...c.discovery.answers };
  for (const q of questions) {
    const s = answers[q];
    if (s && answerState(c, q) !== "not_discussed") answers[q] = { ...s, review: { reviewedAt: now, answerHash: answerHash(c, q) } };
  }
  return { ...c, discovery: { ...c.discovery, answers } };
}

export function setAnalysisNote(c: ClientProfile, note: string): ClientProfile {
  const d = { ...(c.discovery ?? emptyDiscovery()) };
  if (note.trim()) d.analysisNote = note;
  else delete d.analysisNote;
  return { ...c, discovery: d };
}

// ---------------------------------------------------------------------------
// The client brief: recorded answers, unknowns, conflicts and missing details.
// ---------------------------------------------------------------------------

const money = (amount: number | undefined, currency: string | undefined) =>
  amount == null ? "amount not recorded" : `${currency ?? "[currency not recorded]"} ${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/** One answer in words, as the advisor and the model read it. */
export function describeAnswer(c: ClientProfile, q: DiscoveryQuestionId): string | null {
  const v = answerValue(c, q);
  if (v == null) return null;
  switch (q) {
    case "objectives": {
      const o = v as DiscoveryValues["objectives"];
      return `Primary: ${objectiveLabel(o.primary)}` + (o.secondary.length ? `; also: ${o.secondary.map(objectiveLabel).join(", ")}` : "");
    }
    case "timeHorizon":
      return `${(v as DiscoveryValues["timeHorizon"]).years} years`;
    case "liquidity": {
      const l = v as DiscoveryValues["liquidity"];
      return l.need === "none" ? "No planned withdrawals" : `Planned withdrawal: ${money(l.amount, l.currency)}, ${l.timing ? TIMING_LABEL[l.timing] : "timing not recorded"}`;
    }
    case "income": {
      const i = v as DiscoveryValues["income"];
      return i.need === "none" ? "No income needed from the portfolio" : `Income needed: ${money(i.amount, i.currency)} ${i.frequency ? FREQUENCY_LABEL[i.frequency] : "(frequency not recorded)"}`;
    }
    case "lossWillingness":
    case "lossAbility":
    case "taxSensitivity":
      return cap((v as { level: DiscoveryLevel }).level);
    case "securitiesToRetain":
    case "restrictedInvestments": {
      const s = (v as { securities: string[] }).securities;
      return s.length ? s.join(", ") : "None";
    }
    case "otherConstraints": {
      const t = (v as DiscoveryValues["otherConstraints"]).text.trim();
      return t || "None";
    }
    case "riskAssessment": {
      const r = v as DiscoveryRiskAssessment;
      return `${cap(r.level)}: ${r.rationale.trim() || "rationale not recorded"}` + (r.reconciliation?.trim() ? ` (reconciled: ${r.reconciliation.trim()})` : "");
    }
    case "behaviour": {
      const b = v as DiscoveryBehaviour;
      const parts = [
        b.declineResponse && `after a fall of about a fifth: ${BEHAVIOUR_WORDS.declineResponse[b.declineResponse]}`,
        b.feeling && BEHAVIOUR_WORDS.feeling[b.feeling],
        b.tolerableFall && `fall acceptable over a year: ${BEHAVIOUR_WORDS.tolerableFall[b.tolerableFall]}`,
        b.pastDecline && `in a past fall: ${BEHAVIOUR_WORDS.pastDecline[b.pastDecline]}${b.pastDeclineWhen?.trim() ? ` (${b.pastDeclineWhen.trim()})` : ""}`,
      ].filter(Boolean);
      return parts.length ? cap(parts.join("; ")) : "No answers recorded";
    }
    case "externalProfiles": {
      const ps = (v as DiscoveryValues["externalProfiles"]).profiles;
      return ps.length ? ps.map((p) => `${p.provider}${p.date ? ` (${p.date})` : ""}: ${p.result}${p.scale ? ` on ${p.scale}` : ""}`).join("; ") : "None";
    }
    default:
      // The other new questions are structured records; the screens (PR 2) and the evidence register (PR 5) present
      // them field by field. They are not in the shared brief.
      return "Recorded";
  }
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The client's own options in words (spec 3.2.1), never a level. */
export const BEHAVIOUR_WORDS = {
  declineResponse: { sell_most: "sell most or all", sell_some: "sell some", wait: "wait and do nothing", invest_more: "invest more", not_sure: "not sure" },
  feeling: { steady: "keeping the value steady matters most", balance: "a balance of steadiness and growth", growth: "long-term growth matters most" },
  tolerableFall: { under_5: "under 5%", "5_10": "5 to 10%", "10_20": "10 to 20%", "20_30": "20 to 30%", over_30: "more than 30%", not_sure: "not sure" },
  pastDecline: { sold_most: "sold most", sold_some: "sold some", held: "held", bought_more: "bought more", no_experience: "no such experience" },
} as const;

type ConcentrationIntent = DiscoveryConcentrations["positions"][number]["intent"];
/** A concentrated position's intent in words (the questionnaire's choices and the question card's summary). */
export const CONCENTRATION_INTENT_LABEL: Record<ConcentrationIntent, string> = { keep: "Keep", reduce_gradually: "Reduce gradually", reduce_now: "Reduce now", undecided: "Undecided" };

/**
 * Final usability task 1: a concentration answer position by position, as Claude's question card reads it ("Apple Inc.:
 * Keep; …"). `nameOf` reads a shared copy's label back as the holding's name. Not part of the shared brief's wording.
 */
export function concentrationWords(v: DiscoveryConcentrations, nameOf: (label: string) => string = (l) => l): string {
  return v.positions.length ? v.positions.map((p) => `${nameOf(p.label)}: ${CONCENTRATION_INTENT_LABEL[p.intent]}`).join("; ") : "No positions recorded";
}

/** Unknown and Declined in words: what the brief says instead of an answer. */
export const STATE_WORDS: Record<StateBeyond, string> = { unknown: "Unknown", declined: "Declined to share" };

export interface ClientBrief {
  answers: { question: DiscoveryQuestionId; label: string; status: Exclude<QuestionStatus, "not_discussed">; answer: string; clarification?: string; reviewedAt?: string }[];
  notDiscussed: { question: DiscoveryQuestionId; label: string }[];
  conflicts: string[];
  missingDetails: string[];
  analysisNote: string | null;
  /** Restricted investments on file that discovery hasn't confirmed: still a constraint. */
  restrictionsOnFile: string[];
  /** #123: answers withheld from a Use in Claude share until reviewed (a share's projection only; empty otherwise). */
  withheldFromShare: { question: DiscoveryQuestionId; label: string }[];
  counts: { answered: number; reviewed: number; stale: number; total: number };
  lastReviewedAt: string | null;
}

export function clientBrief(c: ClientProfile): ClientBrief {
  const answers: ClientBrief["answers"] = [];
  const notDiscussed: ClientBrief["notDiscussed"] = [];
  const withheld = new Set(c.discovery?.withheldFromShare ?? []);
  for (const { id, label } of QUESTIONS) {
    if (withheld.has(id)) continue;
    const status = questionStatus(c, id);
    if (status === "not_discussed") {
      notDiscussed.push({ question: id, label });
      continue;
    }
    const st = stateOf(c, id)!;
    const clarification = st.note?.trim() || undefined;
    const state = answerState(c, id);
    const answer = isBeyond(state) ? STATE_WORDS[state] : describeAnswer(c, id)!;
    answers.push({ question: id, label, status, answer, ...(clarification ? { clarification } : {}), ...(status === "reviewed" ? { reviewedAt: st.review!.reviewedAt } : {}) });
  }
  const reviewedTimes = answers.filter((a) => a.reviewedAt).map((a) => a.reviewedAt!).sort();
  return {
    answers,
    notDiscussed,
    // The shared brief stays on the original ten questions until the evidence register (PR 5).
    conflicts: coreConflicts(c),
    missingDetails: coreMissingDetails(c),
    analysisNote: c.discovery?.analysisNote?.trim() || null,
    withheldFromShare: QUESTIONS.filter((q) => withheld.has(q.id)).map(({ id, label }) => ({ question: id, label })),
    restrictionsOnFile: answerValue(c, "restrictedInvestments") == null ? cleanList(c.restrictedSecurities ?? []) : [],
    counts: {
      answered: answers.length,
      reviewed: answers.filter((a) => a.status === "reviewed").length,
      stale: answers.filter((a) => a.status === "review_stale").length,
      total: QUESTIONS.length,
    },
    lastReviewedAt: reviewedTimes.length ? reviewedTimes[reviewedTimes.length - 1] : null,
  };
}

const priorities = (c: ClientProfile): Set<DiscoveryObjective> => {
  const o = answerValue(c, "objectives");
  return new Set(o ? [o.primary, ...o.secondary] : []);
};

/**
 * Recorded answers that pull against each other: stated for the advisor to resolve, never resolved here. The original
 * ten questions only: the brief gate, the share checks and the allocation-basis fingerprint read this, so a new
 * question can't block or change them (Codex's review of 6f9556d). The new questions' diagnostics are
 * extendedDiagnostics, which the readiness integration (PR 2) reads with the screens that resolve them.
 */
export function conflictsOf(c: ClientProfile): string[] {
  return coreConflicts(c);
}

/** The new questions' conflicts and missing details: reported, never part of the legacy brief gate. */
export function extendedDiagnostics(c: ClientProfile): { conflicts: string[]; missingDetails: string[] } {
  return {
    conflicts: newConflicts(c),
    missingDetails: ALL_QUESTIONS.filter((q) => !QUESTIONS.some((x) => x.id === q.id)).flatMap((q) => detailIssues(c, q.id)),
  };
}

function coreConflicts(c: ClientProfile): string[] {
  const out: string[] = [];
  const p = priorities(c);
  const will = answerValue(c, "lossWillingness")?.level;
  const able = answerValue(c, "lossAbility")?.level;
  const income = answerValue(c, "income");
  const liquidity = answerValue(c, "liquidity");
  const retain = answerValue(c, "securitiesToRetain")?.securities ?? [];
  if (p.has("grow_wealth") && (will === "low" || able === "low")) {
    out.push(`Growing wealth is a stated priority, but the client's ${will === "low" ? "willingness to accept losses" : "ability to absorb losses"} is recorded as low.`);
  }
  if (will === "high" && able === "low") out.push("The client is willing to accept large losses but recorded as able to absorb only small ones.");
  if (p.has("preserve_wealth") && p.has("grow_wealth")) out.push("Preserving wealth and growing it are both priorities; which comes first decides how much risk is acceptable.");
  if (p.has("reduce_concentration") && retain.length > 0) out.push(`Reducing concentration is a priority, but the client wants to retain ${retain.join(", ")}; confirm whether a retained security is the concentrated one.`);
  if (p.has("generate_income") && income?.need === "none") out.push("Generating income is a priority, but no income is needed from the portfolio.");
  if (p.has("fund_spending") && liquidity?.need === "none") out.push("Funding upcoming spending is a priority, but no withdrawal is planned.");
  return out;
}

/**
 * PR #110 review: the amounts the advisor recorded as structured answers (a
 * planned withdrawal, an income need), each with its own currency and
 * context. The only figures in the brief that count as client-stated: free
 * text (constraints, clarifications, notes) never does.
 */
export function clientStatedAmounts(c: ClientProfile): { value: number; currency: string; label: string }[] {
  const out: { value: number; currency: string; label: string }[] = [];
  const liquidity = answerValue(c, "liquidity");
  if (liquidity?.need === "planned" && typeof liquidity.amount === "number" && Number.isFinite(liquidity.amount) && liquidity.currency) {
    out.push({ value: liquidity.amount, currency: liquidity.currency, label: `planned withdrawal${liquidity.timing ? ` (${liquidity.timing.replace(/_/g, " ")})` : ""}` });
  }
  const income = answerValue(c, "income");
  if (income?.need === "needed" && typeof income.amount === "number" && Number.isFinite(income.amount) && income.currency) {
    out.push({ value: income.amount, currency: income.currency, label: `income need${income.frequency ? ` (${income.frequency})` : ""}` });
  }
  return out;
}

/** Details an answer to the original ten questions leaves open, or questions an objective depends on that weren't discussed. */
export function missingDetailsOf(c: ClientProfile): string[] {
  return coreMissingDetails(c);
}

function coreMissingDetails(c: ClientProfile): string[] {
  const out: string[] = [];
  const p = priorities(c);
  const liquidity = answerValue(c, "liquidity");
  const income = answerValue(c, "income");
  if (liquidity?.need === "planned") {
    if (liquidity.amount == null) out.push("Planned withdrawal: amount not recorded.");
    if (!liquidity.currency) out.push("Planned withdrawal: currency not recorded.");
    if (!liquidity.timing) out.push("Planned withdrawal: timing not recorded.");
  }
  if (income?.need === "needed") {
    if (income.amount == null) out.push("Income need: amount not recorded.");
    if (!income.currency) out.push("Income need: currency not recorded.");
    if (!income.frequency) out.push("Income need: frequency not recorded.");
  }
  const said = (q: DiscoveryQuestionId, what: string) => (answerState(c, q) === "unknown" ? `${what} are unknown` : `${what} weren't discussed`);
  if (p.has("fund_spending") && !liquidity) out.push(`Funding upcoming spending is a priority, but ${said("liquidity", "liquidity needs")}.`);
  if (p.has("generate_income") && !income) out.push(`Generating income is a priority, but ${said("income", "income needs")}.`);
  return out;
}

/**
 * The brief as a proposal presents it (PR #110 review): the same brief the analysis used, without the advisor's
 * note for the analysis (an instruction to the AI, not a client fact). A version freezes this at approval.
 */
export function presentedClientBrief(c: ClientProfile): PresentedClientBrief {
  const { analysisNote: _note, ...b } = clientBrief(c);
  void _note;
  return { format: "discovery-brief-v1", ...b };
}

/**
 * The brief as Stratovell AI receives it (inside get_portfolio_overview). No
 * identity and never the private discovery notes; the caller redacts names in
 * free text as for every other model-bound result.
 */
export function modelBoundClientBrief(c: ClientProfile) {
  const b = clientBrief(c);
  const STATUS = { recorded: "recorded_not_reviewed", reviewed: "reviewed_by_advisor", review_stale: "changed_since_review" } as const;
  return {
    reviewed_answers: b.counts.reviewed,
    answered: b.counts.answered,
    questions: b.counts.total,
    last_reviewed: b.lastReviewedAt ? b.lastReviewedAt.slice(0, 10) : null,
    answers: b.answers.map((a) => ({ question: a.label, answer: a.answer, status: STATUS[a.status], ...(a.clarification ? { clarification: a.clarification } : {}) })),
    not_discussed: b.notDiscussed.map((x) => x.label),
    // #123: recorded in Stratovell but not reviewed (or changed since review), so not shared through Use in Claude.
    ...(b.withheldFromShare.length ? { withheld_until_reviewed: b.withheldFromShare.map((x) => x.label) } : {}),
    possible_conflicts: b.conflicts,
    missing_details: b.missingDetails,
    advisor_note_for_analysis: b.analysisNote,
    restricted_investments_on_file_not_confirmed: b.restrictionsOnFile,
    how_to_use:
      "These are the advisor's records of what the client said. A question not discussed is unknown: ask the advisor rather than assume it. " +
      "Amounts are client instructions with their own currency and period, not reserves the engines enforce. " +
      "Treat restricted investments on file as restricted until the advisor says otherwise." +
      (b.withheldFromShare.length ? " Answers withheld until reviewed are unknown here: ask the advisor to review them rather than assume them." : "") +
      // PR 1: said only when it applies, so a brief with neither state shares exactly as before.
      (QUESTIONS.some((q) => isBeyond(answerState(c, q.id)))
        ? " An answer of Unknown (the client doesn't know yet) or Declined (the client chose not to say) is not a value: never assume one in its place, and say what it leaves open."
        : ""),
  };
}

// ---------------------------------------------------------------------------
// PR 1: details, conflicts, conditions and the required set for the new questions.
// ---------------------------------------------------------------------------

const noCurrency = (xs: { amount?: number; value?: number; balance?: number; currency?: string }[]) => xs.some((x) => (x.amount ?? x.value ?? x.balance) != null && !x.currency);

/** What a recorded answer to a new question leaves open, in the advisor's words. Empty when nothing is missing. */
function detailIssues(c: ClientProfile, q: DiscoveryQuestionId): string[] {
  const v = answerValue(c, q);
  if (v == null) return [];
  const L = questionLabel(q);
  const out: string[] = [];
  switch (q) {
    case "behaviour": {
      const b = v as DiscoveryBehaviour;
      if (!b.declineResponse) out.push(`${L}: the response to a fall of about a fifth isn't recorded.`);
      if (!b.feeling) out.push(`${L}: how the client weighs steadiness against growth isn't recorded.`);
      if (!b.tolerableFall) out.push(`${L}: the acceptable fall over one year isn't recorded.`);
      if (!b.pastDecline) out.push(`${L}: past experience of a large fall isn't recorded.`);
      break;
    }
    case "riskAssessment": {
      const r = v as DiscoveryRiskAssessment;
      if (!r.rationale?.trim()) out.push(`${L}: rationale not recorded.`);
      const will = answerValue(c, "lossWillingness")?.level;
      const able = answerValue(c, "lossAbility")?.level;
      if (will && able && will !== able && !r.reconciliation?.trim()) out.push(`${L}: willingness and capacity differ, so how they were reconciled must be recorded.`);
      break;
    }
    case "cashFlow": {
      const f = v as DiscoveryCashFlow;
      const amounts = [...f.incomes, ...(f.essentialSpending ? [f.essentialSpending] : []), ...(f.discretionarySpending ? [f.discretionarySpending] : [])];
      if (noCurrency(amounts)) out.push(`${L}: an amount has no currency.`);
      if (f.incomes.some((x) => x.stability === "ends" && !x.endsOn)) out.push(`${L}: an income that ends has no end date.`);
      break;
    }
    case "reserve": {
      const r = v as DiscoveryReserve;
      if (noCurrency([r])) out.push(`${L}: the amount has no currency.`);
      if (r.location === "stratovell_account" && !r.accountId) out.push(`${L}: the account holding it isn't chosen.`);
      break;
    }
    case "otherLiabilities": {
      const l = v as DiscoveryLiabilities;
      if (noCurrency(l.items)) out.push(`${L}: a balance has no currency.`);
      if (l.items.some((x) => x.rateType === "variable" && !x.resetDate)) out.push(`${L}: a variable-rate debt has no rate reset date.`);
      break;
    }
    case "outsideAssets": {
      const a = v as DiscoveryOutsideAssets;
      if (noCurrency(a.items)) out.push(`${L}: a value has no currency.`);
      break;
    }
    case "retirement": {
      const r = v as DiscoveryRetirement;
      if (noCurrency([...(r.spendingGoal ? [r.spendingGoal] : []), ...(r.benefits ?? [])])) out.push(`${L}: an amount has no currency.`);
      break;
    }
  }
  return out;
}

const STEADY = { declineResponse: ["sell_most", "sell_some"], feeling: ["steady"], tolerableFall: ["under_5", "5_10"], pastDecline: ["sold_most", "sold_some"] } as const;
const GROWTH = { declineResponse: ["invest_more"], feeling: ["growth"], tolerableFall: ["20_30", "over_30"], pastDecline: ["bought_more"] } as const;
const BEHAVIOUR_PROMPT = { declineResponse: "after a fall of about a fifth they would", feeling: "", tolerableFall: "the fall they could live with over a year is", pastDecline: "in a past large fall they" } as const;

/**
 * The client's own answers beside the advisor's willingness level (spec 3.2.1): each answer that points the other way
 * from a high or low level is shown, for the advisor to look at. It is not a verdict and sets nothing.
 */
export function behaviourDifferences(c: ClientProfile): string[] {
  const b = answerValue(c, "behaviour");
  const will = answerValue(c, "lossWillingness")?.level;
  if (!b || !will || will === "moderate") return [];
  const against = will === "high" ? STEADY : GROWTH;
  const out: string[] = [];
  for (const k of Object.keys(against) as (keyof typeof STEADY)[]) {
    const answer = b[k] as string | undefined;
    if (!answer || !(against[k] as readonly string[]).includes(answer)) continue;
    const words = (BEHAVIOUR_WORDS[k] as Record<string, string>)[answer];
    out.push(`Willingness to accept losses is recorded as ${will}, but the client said ${BEHAVIOUR_PROMPT[k] ? `${BEHAVIOUR_PROMPT[k]} ${words}` : `"${words}"`}.`);
  }
  return out;
}

function newConflicts(c: ClientProfile): string[] {
  const out = [...behaviourDifferences(c)];
  const overall = answerValue(c, "riskAssessment")?.level;
  const will = answerValue(c, "lossWillingness")?.level;
  const able = answerValue(c, "lossAbility")?.level;
  if (overall && will && able && overall !== will && overall !== able) {
    out.push(`The overall risk assessment (${overall}) differs from both the willingness (${will}) and capacity (${able}) assessments.`);
  }
  return out;
}

/** Portfolio facts a condition needs, computed by the caller from the valuation engine (nothing is valued here). */
export interface DiscoveryFacts {
  /**
   * Positions at or above the single-issuer review level. `pct` is absent from a connector share's facts, which carry
   * the level reached but never a percentage (final usability task 1, addendum 3).
   */
  concentratedPositions: { key: string; label: string; pct?: number }[];
}

const RETIREMENT_EARNER_AGE = 50;

/**
 * The conditions table (spec 3.3): deterministic, read only from recorded answers and the facts given. Each returns
 * the requirement the conditional question takes, or "hidden".
 */
export const CONDITIONS: Record<"retirement" | "concentrations", (c: ClientProfile, f: DiscoveryFacts) => "required" | "recommended" | "hidden"> = {
  retirement: (c) => {
    const members = answerValue(c, "household")?.members ?? [];
    const retired = members.some((m) => m.employment === "retired");
    const earner50 = members.some((m) => (m.employment === "employed" || m.employment === "self_employed") && (m.age ?? 0) >= RETIREMENT_EARNER_AGE);
    const o = answerValue(c, "objectives");
    const spending = !!o && (o.primary === "fund_spending" || o.secondary.includes("fund_spending"));
    return retired || earner50 || spending ? "recommended" : "hidden";
  },
  concentrations: (c, f) => {
    if (f.concentratedPositions.length) return "required";
    const outside = answerValue(c, "outsideAssets")?.items ?? [];
    return outside.some((x) => x.type === "business_interest" || x.type === "property") ? "recommended" : "hidden";
  },
};

/** The question's requirement for this client: a conditional question resolves through CONDITIONS. */
export function requirement(c: ClientProfile, q: DiscoveryQuestionId, facts: DiscoveryFacts): "required" | "recommended" | "optional" | "hidden" {
  const r = DEF.get(q)!.requirement;
  if (r !== "conditional") return r;
  return CONDITIONS[q as keyof typeof CONDITIONS](c, facts);
}

/**
 * Each concentrated position Stratovell finds needs its own recorded intent (spec 3.2 D): an empty answer, one that
 * misses a position, or one reviewed before a position was found doesn't satisfy it. Matched by key, ignoring case.
 */
function uncoveredPositions(c: ClientProfile, facts: DiscoveryFacts): string | null {
  const keyOf = (k: string) => k.trim().toUpperCase();
  const addressed = new Set((answerValue(c, "concentrations")?.positions ?? []).filter((p) => p.intent).map((p) => keyOf(p.key)));
  const missing = facts.concentratedPositions.filter((p) => !addressed.has(keyOf(p.key)));
  return missing.length ? `${questionLabel("concentrations")}: no intent recorded for ${missing.map((p) => p.label).join(", ")}.` : null;
}

/** Which states satisfy a required item (spec 3.4); a state beyond Answered needs a note. */
const SATISFIED_BY: Partial<Record<DiscoveryQuestionId, StateBeyond[]>> = { behaviour: ["unknown", "declined"], income: ["unknown"], liquidity: ["unknown"], concentrations: ["unknown"] };

/**
 * The required set (spec 3.4): each required item for this client, with what blocks it, or null when it is satisfied.
 * Ready only when none blocks. Recommended items never block. Nothing here proposes a level.
 */
export function requiredDiscovery(c: ClientProfile, facts: DiscoveryFacts): { ready: boolean; items: { question: DiscoveryQuestionId; label: string; issue: string | null }[] } {
  const items = ALL_QUESTIONS.filter((q) => requirement(c, q.id, facts) === "required").map(({ id, label }) => {
    const state = answerState(c, id);
    const status = questionStatus(c, id);
    let issue: string | null = null;
    if (status === "not_discussed") issue = `${label}: not discussed.`;
    else if (isBeyond(state) && !(SATISFIED_BY[id] ?? []).includes(state)) issue = `${label}: ${STATE_WORDS[state].toLowerCase()} doesn't answer a required question.`;
    else if (isBeyond(state) && !stateOf(c, id)?.note?.trim()) issue = `${label}: ${STATE_WORDS[state]} needs a note saying why.`;
    else if (status === "recorded") issue = `${label}: recorded but not reviewed by the advisor.`;
    else if (status === "review_stale")
      issue = id === "riskAssessment" ? `${label}: it, or the willingness, capacity or decline answers it rests on, changed since the advisor's review; review it again.` : `${label}: changed since the advisor's review.`;
    else if (id === "concentrations" && state === "answered") issue = uncoveredPositions(c, facts);
    if (issue == null && status !== "not_discussed") issue = detailIssues(c, id)[0] ?? null;
    return { question: id, label, issue };
  });
  return { ready: items.every((x) => x.issue == null), items };
}

// ---------------------------------------------------------------------------
// PR 2 (docs/roadmap/DISCOVERY_SCREENS.md): what the screens, unified readiness and documents read. Nothing here
// scores, proposes or defaults a level.
// ---------------------------------------------------------------------------

/** The overall assessment as a document presents it: the reviewed level and its review date, or not assessed. */
export type { PresentedRiskAssessment };

export function presentedRiskAssessment(c: ClientProfile): PresentedRiskAssessment {
  const v = answerValue(c, "riskAssessment");
  const reviewedAt = stateOf(c, "riskAssessment")?.review?.reviewedAt;
  if (!v || !reviewedAt || questionStatus(c, "riskAssessment") !== "reviewed") return { level: null };
  return { level: v.level, reviewedAt };
}

const RATIONALE_AT_REVIEW: DiscoveryQuestionId[] = ["lossWillingness", "lossAbility"];

/**
 * Answers that can't be reviewed yet, with why: Unknown or Declined without its note, and a new or changed willingness
 * or capacity assessment without its rationale (the answer's note). An answer already reviewed is never listed, so a
 * review made before rationales were asked for stands until the answer changes.
 */
export function reviewBlockers(c: ClientProfile, questions: DiscoveryQuestionId[]): { question: DiscoveryQuestionId; label: string; reason: string }[] {
  const out: { question: DiscoveryQuestionId; label: string; reason: string }[] = [];
  for (const q of questions) {
    const status = questionStatus(c, q);
    if (status === "reviewed" || status === "not_discussed") continue;
    const state = answerState(c, q);
    const note = stateOf(c, q)?.note?.trim();
    if (isBeyond(state) && !note) out.push({ question: q, label: questionLabel(q), reason: `${STATE_WORDS[state]} needs a note saying why before it is reviewed.` });
    else if (state === "answered" && RATIONALE_AT_REVIEW.includes(q) && !note) out.push({ question: q, label: questionLabel(q), reason: "Add the rationale for this assessment before reviewing it." });
  }
  return out;
}

/**
 * Answers another answer rests on (20 Dec, Confirm & next): the overall risk assessment's fingerprint includes the
 * willingness, capacity and decline answers, and Keep on a concentrated position adds it to Securities to retain. The
 * questionnaire asks each dependency first (ALL_QUESTIONS order), so a guided pass reviews each answer once.
 */
export const DISCOVERY_DEPENDENCIES: Partial<Record<DiscoveryQuestionId, readonly DiscoveryQuestionId[]>> = {
  riskAssessment: ASSESSMENT_BASIS,
  securitiesToRetain: ["concentrations"],
};

export type ReviewCheck = { ok: true } | { ok: false; reason: string };

/**
 * The one review rule (20 Dec): whether the advisor's review of this answer, made now, would be accepted. Never for an
 * answer not discussed or already reviewed, or past a review blocker. A required question only when the evaluator would
 * then hold nothing open for it (asked of a reviewed copy, never written); other questions never block, so a review
 * dates them as before. Mark reviewed, Review section, Review all ready answers and Confirm & next all use it.
 */
export function reviewCompletes(c: ClientProfile, q: DiscoveryQuestionId, facts: DiscoveryFacts): ReviewCheck {
  const label = questionLabel(q);
  const status = questionStatus(c, q);
  if (status === "not_discussed") return { ok: false, reason: `${label}: not discussed yet.` };
  if (status === "reviewed") return { ok: false, reason: `${label}: already reviewed.` };
  const blocker = reviewBlockers(c, [q])[0];
  if (blocker) return { ok: false, reason: blocker.reason };
  if (requirement(c, q, facts) !== "required") return { ok: true };
  const issue = requiredDiscovery(recordReview(c, "1970-01-01T00:00:00.000Z", [q]), facts).items.find((i) => i.question === q)?.issue ?? null;
  return issue ? { ok: false, reason: issue } : { ok: true };
}

export interface OverviewQuestion {
  id: DiscoveryQuestionId;
  label: string;
  requirement: "required" | "recommended" | "optional";
  status: QuestionStatus;
  state: DiscoveryState;
  /** What keeps a required item open, or null. */
  issue: string | null;
  /** Gaps in what was recorded (never blocking for a question that isn't required). */
  details: string[];
}

export interface OverviewSection {
  id: DiscoverySection;
  label: string;
  questions: OverviewQuestion[];
  required: number;
  requiredDone: number;
  answered: number;
  toReview: number;
}

/**
 * Discovery by section (spec 3.1): the questions shown for this client (a hidden conditional question is left out,
 * its recorded answer kept), each with its requirement, status and what blocks it; per-section progress; and the
 * recommended questions not yet discussed.
 */
export function discoveryOverview(c: ClientProfile, facts: DiscoveryFacts): { sections: OverviewSection[]; ready: boolean; recommendedOpen: { question: DiscoveryQuestionId; label: string }[] } {
  const required = requiredDiscovery(c, facts);
  const issueOf = new Map(required.items.map((i) => [i.question, i.issue]));
  const sections = sectionsOf().map(({ id, label, questions }) => {
    const qs: OverviewQuestion[] = [];
    for (const q of questions) {
      const r = requirement(c, q, facts);
      if (r === "hidden") continue;
      qs.push({ id: q, label: questionLabel(q), requirement: r, status: questionStatus(c, q), state: answerState(c, q), issue: r === "required" ? issueOf.get(q) ?? null : null, details: detailIssues(c, q) });
    }
    const req = qs.filter((q) => q.requirement === "required");
    return {
      id,
      label,
      questions: qs,
      required: req.length,
      requiredDone: req.filter((q) => q.issue == null).length,
      answered: qs.filter((q) => q.status !== "not_discussed").length,
      toReview: qs.filter((q) => q.status === "recorded" || q.status === "review_stale").length,
    };
  });
  const recommendedOpen = sections.flatMap((s) => s.questions.filter((q) => q.requirement === "recommended" && q.status === "not_discussed").map((q) => ({ question: q.id, label: q.label })));
  return { sections, ready: required.ready, recommendedOpen };
}
