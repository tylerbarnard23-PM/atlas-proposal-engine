import { newWorkingDraft } from "@/engines/allocationDesk";
import { ADVISOR, holdingOf, LINES, okaforAccounts, okaforClient, JOINT, IRA } from "./okafor";
import type { ProtoWorkspace, SimDecision } from "./engine";

// Redesign prototype: the simulated Claude's scripted decisions for the Okafor engagement. They are prototype data,
// written to exercise the production tools: Stratovell checks each one exactly as it checks Claude's.

export function importedWorkspace(now: string): ProtoWorkspace {
  return {
    client: okaforClient(),
    advisor: { ...ADVISOR },
    accounts: okaforAccounts(),
    holdings: LINES.map(holdingOf),
    recommendations: [],
    draft: { ...newWorkingDraft(now), name: "Okafor proposal", scopeAccountIds: [JOINT, IRA] },
  };
}

/** First reply: the cost basis on the concentrated positions decides where the de-risking happens. */
export const QUESTION_COST_BASIS: SimDecision = {
  outcome: "ask_question",
  headline: "Cost basis needed before trimming the concentrated positions",
  rationale: "Tax sensitivity is high and Apple, NVIDIA and Microsoft are about 57% of the household's investments.",
  question: {
    text: "Roughly what is the cost basis of Apple and NVIDIA in the joint brokerage account?",
    decides: "How much to trim in the taxable account versus shifting the mix inside the IRA.",
  },
};

/** Optional second question (prototype control): positions the clients want to keep. */
export const QUESTION_RETAIN: SimDecision = {
  outcome: "ask_question",
  headline: "Positions to keep",
  rationale: "The plan trims single-company positions; the brief doesn't say whether any must be kept.",
  question: {
    text: "Do Daniel and Priya want to keep any position regardless of the plan, for example Microsoft?",
    decides: "Which concentrated positions can be trimmed.",
  },
};

/** Prototype control: Claude asks, after the first share, to confirm the withdrawal's currency and amount. */
export const QUESTION_WITHDRAWAL: SimDecision = {
  outcome: "ask_question",
  headline: "Withdrawal currency",
  rationale: "The planned withdrawal sets how much cash to keep and in which currency.",
  question: {
    text: "Which currency will the planned withdrawal be spent in, and is the amount still right?",
    decides: "How much cash to keep, and in which currency.",
  },
};

const BASIS = [
  { question: "objectives", supports: "Long-term growth stays the aim, so equities remain the largest share." },
  { question: "timeHorizon", supports: "A 15-year horizon supports a growth-weighted mix." },
  { question: "lossWillingness", supports: "Moderate willingness to accept losses argues for less single-stock risk." },
  { question: "liquidity", supports: "The planned withdrawal is covered by cash already held." },
  { question: "taxSensitivity", supports: "Most of the bond shift happens inside the IRA, where it realizes no tax." },
];

const JOINT_GROUP = {
  title: "Trim single-stock concentration in the joint account",
  rationale: "Apple and NVIDIA are 22% and 19% of the household. Trims fund international equity and core bonds.",
  legs: [
    { holdingId: "h_p_aapl", change: "reduce" as const, amount: 250_000 },
    { holdingId: "h_p_nvda", change: "reduce" as const, amount: 200_000 },
    { holdingId: "h_p_vxus", change: "increase" as const, amount: 200_000 },
    { holdingId: "h_p_agg", change: "increase" as const, amount: 250_000 },
  ],
};

const IRA_GROUP = {
  title: "Shift the IRA toward bonds",
  rationale: "Rebalancing inside the IRA realizes no tax.",
  legs: [
    { holdingId: "h_p_vfiax", change: "reduce" as const, amount: 150_000 },
    { holdingId: "h_p_vbtlx", change: "increase" as const, amount: 150_000 },
  ],
};

export const PROPOSAL: SimDecision = {
  outcome: "propose_changes",
  headline: "Reduce single-stock risk and move toward a 76 / 21 / 3 mix",
  rationale: "Keeps growth as the aim while bringing the three largest single-company positions down and adding bonds mainly inside the IRA.",
  proposed_weights: [
    { asset_class: "equity", pct: 76 },
    { asset_class: "fixed_income", pct: 21 },
    { asset_class: "cash", pct: 3 },
  ],
  alternative: { summary: "A 65 / 32 / 3 mix. Not chosen: the 15-year horizon and growth objective support more equity." },
  client_basis: BASIS,
  groups: [JOINT_GROUP, IRA_GROUP],
};

/** What Claude resubmitted under today's five-record limit: the IRA group dropped. */
export const PROPOSAL_TRIMMED: SimDecision = { ...PROPOSAL, groups: [JOINT_GROUP] };

/** When the clients keep the single-company positions (and drop reducing concentration): trim the index fund and the IRA instead. */
export const PROPOSAL_KEEP: SimDecision = {
  outcome: "propose_changes",
  headline: "Keep the company positions and move toward a 77 / 20 / 3 mix",
  rationale: "Daniel and Priya keep Apple, NVIDIA and Microsoft, so bonds are added from the index fund and inside the IRA.",
  proposed_weights: [
    { asset_class: "equity", pct: 77 },
    { asset_class: "fixed_income", pct: 20 },
    { asset_class: "cash", pct: 3 },
  ],
  alternative: { summary: "Trimming the company positions. Not chosen: the clients want to keep them." },
  client_basis: [...BASIS, { question: "securitiesToRetain", supports: "The clients keep the three company positions, so no sale touches them." }],
  groups: [
    {
      title: "Add bonds from the index fund in the joint account",
      rationale: "The broad index fund funds the bond purchase; the company positions stay.",
      legs: [
        { holdingId: "h_p_vti", change: "reduce", amount: 200_000 },
        { holdingId: "h_p_agg", change: "increase", amount: 200_000 },
      ],
    },
    IRA_GROUP,
  ],
};

/** Above this planned withdrawal the cash already held in the joint account no longer covers it (prototype script). */
export const CASH_COVERS = 100_000;

/** A larger withdrawal: the same trims, with part of the proceeds kept as cash for it. */
export const PROPOSAL_CASH: SimDecision = {
  ...PROPOSAL,
  headline: "Reduce single-stock risk, keep cash for the withdrawal: a 76 / 18 / 6 mix",
  rationale: "The planned withdrawal is larger than the cash held, so part of the trim stays in cash until it is needed.",
  proposed_weights: [
    { asset_class: "equity", pct: 76 },
    { asset_class: "fixed_income", pct: 18 },
    { asset_class: "cash", pct: 6 },
  ],
  alternative: { summary: "Selling bonds for the withdrawal. Not chosen: it would move the mix further from the brief." },
  client_basis: BASIS.map((b) => (b.question === "liquidity" ? { ...b, supports: "The planned withdrawal is kept in cash from the trims." } : b)),
  groups: [{ ...JOINT_GROUP, legs: JOINT_GROUP.legs.map((l) => (l.holdingId === "h_p_agg" ? { ...l, amount: 130_000 } : l)) }, IRA_GROUP],
};

/** The weights a decision proposes, as the advisor reads them ("76 / 21 / 3"). */
export const weightsText = (d: SimDecision) => (d.proposed_weights ?? []).map((w) => w.pct).join(" / ");
