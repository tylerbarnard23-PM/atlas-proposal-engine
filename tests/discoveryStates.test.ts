import { describe, expect, it } from "vitest";
import {
  ALL_QUESTIONS,
  answerHash,
  answerState,
  answerValue,
  clientBrief,
  describeAnswer,
  markNotDiscussed,
  modelBoundClientBrief,
  QUESTIONS,
  questionStatus,
  recordAnswer,
  recordAnswerState,
  recordReview,
  setClarification,
} from "@/engines/clientDiscovery";
import { briefReadiness } from "@/engines/allocationProposal";
import { blankWorkspace } from "@/store/blankWorkspace";
import type { ClientProfile } from "@/domain/types";

// PR 1 (evidence-based proposals, section 3): answer states Unknown and
// Declined, and the hash invariant. Fictional client only.

const T = "2026-12-14T09:00:00.000Z";
const LATER = "2026-12-14T10:00:00.000Z";

/** The same answers the golden hashes were recorded from, on the engine before this change. */
function original(): ClientProfile {
  let c = blankWorkspace().client;
  c = recordAnswer(c, "objectives", { primary: "grow_wealth", secondary: ["generate_income"] }, T);
  c = recordAnswer(c, "timeHorizon", { years: 15 }, T);
  c = recordAnswer(c, "liquidity", { need: "planned", amount: 40000, currency: "USD", timing: "1_to_3_years" }, T);
  c = recordAnswer(c, "income", { need: "needed", amount: 2500, currency: "CAD", frequency: "monthly" }, T);
  c = recordAnswer(c, "lossWillingness", { level: "moderate" }, T);
  c = recordAnswer(c, "lossAbility", { level: "high" }, T);
  c = recordAnswer(c, "taxSensitivity", { level: "high" }, T);
  c = recordAnswer(c, "securitiesToRetain", { securities: ["AAPL"] }, T);
  c = recordAnswer(c, "restrictedInvestments", { securities: ["XOM"] }, T);
  c = recordAnswer(c, "otherConstraints", { text: "No leverage." }, T);
  c = setClarification(c, "lossWillingness", "Sold after a 15% fall in 2020.", T);
  c = setClarification(c, "liquidity", "Home renovation.", T);
  return c;
}

// Recorded with the engine at d2d9a59, before Unknown, Declined or any new question existed.
const GOLDEN_ANSWERED = {
  objectives: "5073ef0ef06f2664",
  timeHorizon: "e55bf84699ee97a8",
  liquidity: "23fb826ecd76a094",
  income: "e373a055335fa68b",
  lossWillingness: "86656ad01c51ddce",
  lossAbility: "ef0b6f75d53d46bb",
  taxSensitivity: "ac99f01ce964be6e",
  securitiesToRetain: "80dac86c78d8bdc2",
  restrictedInvestments: "0eb7ca11c99094cb",
  otherConstraints: "9becfbbb482bc66d",
} as const;
const GOLDEN_BLANK = {
  objectives: "42bd0d83ab0da539",
  timeHorizon: "6f25fa57b41f15b5",
  liquidity: "def3c2a77c240391",
  income: "c568847e84fd78e0",
  lossWillingness: "332c9511b6aaa03f",
  lossAbility: "5db42c6ee096de88",
  taxSensitivity: "abffbaff8b76cb8d",
  securitiesToRetain: "39e112b1f68d5c83",
  restrictedInvestments: "909e29f0d73348e6",
  otherConstraints: "ae3604a58d853ad7",
} as const;

describe("hash invariant", () => {
  it("every existing answer hashes byte-identically, so every existing review stays reviewed", () => {
    const c = recordReview(original(), T);
    for (const q of QUESTIONS) {
      expect(answerHash(c, q.id), q.id).toBe(GOLDEN_ANSWERED[q.id]);
      expect(questionStatus(c, q.id), q.id).toBe("reviewed");
    }
    const blank = blankWorkspace().client;
    for (const q of QUESTIONS) expect(answerHash(blank, q.id), q.id).toBe(GOLDEN_BLANK[q.id]);
  });

  it("the original ten questions keep their order and labels; the new ones only extend the catalogue", () => {
    expect(QUESTIONS.map((q) => q.id)).toEqual(Object.keys(GOLDEN_ANSWERED));
    for (const q of QUESTIONS) expect(ALL_QUESTIONS.some((x) => x.id === q.id && x.label === q.label)).toBe(true);
    expect(ALL_QUESTIONS.length).toBeGreaterThan(QUESTIONS.length);
  });

  it("restriction categories enter the hash only when recorded", () => {
    const c = original();
    const withCategory = recordAnswer(c, "restrictedInvestments", { securities: ["XOM"], categories: [{ kind: "industry", scheme: "sec_sic", value: "1311", label: "Crude Petroleum & Natural Gas", appliesTo: "new_purchases" }] }, LATER);
    expect(answerHash(withCategory, "restrictedInvestments")).not.toBe(GOLDEN_ANSWERED.restrictedInvestments);
    const without = recordAnswer(withCategory, "restrictedInvestments", { securities: ["XOM"], categories: [] }, LATER);
    expect(answerHash(without, "restrictedInvestments")).toBe(GOLDEN_ANSWERED.restrictedInvestments);
    expect(answerValue(without, "restrictedInvestments")).toEqual({ securities: ["XOM"] });
  });
});

describe("Unknown and Declined", () => {
  it("records Unknown with a note on a question that allows it; it is a state, never a value", () => {
    const c = recordAnswerState(original(), "income", "unknown", "Pension amount not confirmed until March.", LATER);
    expect(answerState(c, "income")).toBe("unknown");
    expect(answerValue(c, "income")).toBeNull();
    expect(c.discovery!.income).toBeUndefined();
    expect(questionStatus(c, "income")).toBe("recorded");
    expect(describeAnswer(c, "income")).toBeNull();
  });

  it("hashes the state and note, so a review of Unknown goes stale when the note or state changes", () => {
    let c = recordAnswerState(blankWorkspace().client, "liquidity", "unknown", "Depends on the house sale.", T);
    const unknownHash = answerHash(c, "liquidity");
    expect(unknownHash).not.toBe(GOLDEN_BLANK.liquidity);
    c = recordReview(c, T, ["liquidity"]);
    expect(questionStatus(c, "liquidity")).toBe("reviewed");
    c = recordAnswerState(c, "liquidity", "unknown", "Depends on the house sale in June.", LATER);
    expect(questionStatus(c, "liquidity")).toBe("review_stale");
    c = recordAnswer(c, "liquidity", { need: "none" }, LATER);
    expect(answerState(c, "liquidity")).toBe("answered");
    expect(questionStatus(c, "liquidity")).toBe("review_stale");
  });

  it("Declined differs from Unknown", () => {
    const base = blankWorkspace().client;
    const u = recordAnswerState(base, "household", "unknown", "", T);
    const d = recordAnswerState(base, "household", "declined", "", T);
    expect(answerHash(u, "household")).not.toBe(answerHash(d, "household"));
    expect(answerState(d, "household")).toBe("declined");
  });

  it("refuses a state the question doesn't allow, leaving the client unchanged", () => {
    const c = original();
    for (const q of ["objectives", "timeHorizon", "lossWillingness", "lossAbility", "taxSensitivity", "securitiesToRetain", "restrictedInvestments", "riskAssessment"] as const) {
      expect(recordAnswerState(c, q, "unknown", "x", LATER), q).toBe(c);
    }
    expect(recordAnswerState(c, "income", "declined", "x", LATER)).toBe(c);
    expect(recordAnswerState(c, "behaviour", "declined", "Prefers not to say.", LATER)).not.toBe(c);
  });

  it("Unknown replaces an earlier answer's value; Not discussed clears the state and its review", () => {
    let c = recordReview(original(), T);
    c = recordAnswerState(c, "income", "unknown", "Waiting on the pension statement.", LATER);
    expect(c.discovery!.income).toBeUndefined();
    c = markNotDiscussed(c, "income", LATER);
    expect(answerState(c, "income")).toBe("not_discussed");
    expect(c.discovery!.answers.income!.review).toBeUndefined();
  });

  it("the brief says Unknown and Declined in words and keeps the note; the model is told not to assume them", () => {
    let c = recordAnswerState(original(), "income", "unknown", "Pension amount not confirmed.", LATER);
    c = recordReview(c, LATER);
    const brief = clientBrief(c);
    const income = brief.answers.find((a) => a.question === "income")!;
    expect(income.answer).toBe("Unknown");
    expect(income.clarification).toBe("Pension amount not confirmed.");
    expect(income.status).toBe("reviewed");
    const m = modelBoundClientBrief(c);
    const shared = m.answers.find((a) => a.question === "Income needs")!;
    expect(shared.answer).toBe("Unknown");
    expect(m.how_to_use).toMatch(/Unknown/);
  });

  it("Unknown with a note on planned withdrawals satisfies the existing brief gate; Unknown is never a value there", () => {
    let c = recordAnswerState(original(), "liquidity", "unknown", "Depends on the house sale.", LATER);
    c = recordReview(c, LATER);
    const r = briefReadiness(c);
    expect(r.issues.filter((x) => /Planned withdrawal|Liquidity/.test(x))).toEqual([]);
  });

  it("an earlier field's value is never read as the answer while the state is Unknown", () => {
    let c = recordAnswer(blankWorkspace().client, "timeHorizon", { years: 9 }, T);
    c = recordAnswerState(c, "income", "unknown", "", T);
    expect(answerValue(c, "income")).toBeNull();
    expect(describeAnswer(c, "income")).toBeNull();
  });
});
