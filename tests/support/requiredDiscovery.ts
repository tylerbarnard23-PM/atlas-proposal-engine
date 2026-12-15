import type { ClientProfile, DiscoveryQuestionId } from "@/domain/types";
import { answerState, recordAnswer, recordAnswerState, recordReview, type DiscoveryValues } from "@/engines/clientDiscovery";

// PR 2 (docs/roadmap/DISCOVERY_SCREENS.md): the required items the discovery screens added, for fixtures written before
// them. A version can't be approved, nor a final PDF issued, until they're answered and reviewed (decision E5). The
// concentration answer is Unknown with a note, which satisfies the item whatever positions a test's holdings produce.
// Fictional data only.

type Setters = {
  setDiscoveryAnswer: <Q extends DiscoveryQuestionId>(question: Q, value: DiscoveryValues[Q]) => void;
  setDiscoveryState: (question: DiscoveryQuestionId, state: "unknown" | "declined", note: string) => void;
};

export const BEHAVIOUR: DiscoveryValues["behaviour"] = { declineResponse: "wait", feeling: "balance", tolerableFall: "10_20", pastDecline: "held" };
export const ASSESSMENT: DiscoveryValues["riskAssessment"] = {
  level: "moderate",
  rationale: "Fixture: the advisor's documented assessment for this test.",
  reconciliation: "Fixture: willingness and capacity were discussed and reconciled with the client.",
};
export const CONCENTRATION_NOTE = "Fixture: concentration intent not part of this test.";

/** In a store: records the three new required answers (the caller's own review then covers them). */
export function answerRequiredDiscovery(s: Setters) {
  s.setDiscoveryAnswer("behaviour", BEHAVIOUR);
  s.setDiscoveryAnswer("riskAssessment", ASSESSMENT);
  s.setDiscoveryState("concentrations", "unknown", CONCENTRATION_NOTE);
}

/** On a client: the same answers, reviewed. Leaves every other answer and review as it was. */
export function withRequiredDiscovery(c: ClientProfile, now: string): ClientProfile {
  let x = recordAnswer(c, "behaviour", BEHAVIOUR, now);
  x = recordAnswer(x, "riskAssessment", ASSESSMENT, now);
  x = recordAnswerState(x, "concentrations", "unknown", CONCENTRATION_NOTE, now);
  return recordReview(x, now, ["behaviour", "riskAssessment", "concentrations"]);
}

/** The ten original questions' required answers, as neutral fixture values. */
const CORE: { [Q in "objectives" | "timeHorizon" | "liquidity" | "income" | "lossWillingness" | "lossAbility" | "taxSensitivity" | "securitiesToRetain" | "restrictedInvestments"]: DiscoveryValues[Q] } = {
  objectives: { primary: "grow_wealth", secondary: [] },
  timeHorizon: { years: 10 },
  liquidity: { need: "none" },
  income: { need: "none" },
  lossWillingness: { level: "moderate" },
  lossAbility: { level: "moderate" },
  taxSensitivity: { level: "moderate" },
  securitiesToRetain: { securities: [] },
  restrictedInvestments: { securities: [] },
};

/**
 * For a story that recorded no discovery (written before the required set gated approval): answers every required
 * question it left not discussed, and reviews them. Answers the test recorded itself are kept as they are.
 */
export function completeRequiredDiscovery(get: () => Setters & { client: ClientProfile; recordDiscoveryReview: () => void }) {
  const open = (q: DiscoveryQuestionId) => answerState(get().client, q) === "not_discussed";
  for (const q of Object.keys(CORE) as (keyof typeof CORE)[]) if (open(q)) get().setDiscoveryAnswer(q, CORE[q] as never);
  if (open("behaviour")) get().setDiscoveryAnswer("behaviour", BEHAVIOUR);
  if (open("riskAssessment")) get().setDiscoveryAnswer("riskAssessment", ASSESSMENT);
  if (open("concentrations")) get().setDiscoveryState("concentrations", "unknown", CONCENTRATION_NOTE);
  get().recordDiscoveryReview();
}

/** The same on a client (no store): every required question left not discussed is answered, then all are reviewed. */
export function withCompleteRequiredDiscovery(c: ClientProfile, now: string): ClientProfile {
  let x = c;
  const open = (q: DiscoveryQuestionId) => answerState(x, q) === "not_discussed";
  for (const q of Object.keys(CORE) as (keyof typeof CORE)[]) if (open(q)) x = recordAnswer(x, q, CORE[q] as never, now);
  if (open("behaviour")) x = recordAnswer(x, "behaviour", BEHAVIOUR, now);
  if (open("riskAssessment")) x = recordAnswer(x, "riskAssessment", ASSESSMENT, now);
  if (open("concentrations")) x = recordAnswerState(x, "concentrations", "unknown", CONCENTRATION_NOTE, now);
  return recordReview(x, now);
}
