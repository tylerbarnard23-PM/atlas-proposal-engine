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
  rationale: "Tax sensitivity is high and Apple, NVIDIA and Microsoft are about 57% of the joint account.",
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
