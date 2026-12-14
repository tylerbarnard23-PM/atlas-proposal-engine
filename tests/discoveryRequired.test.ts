import { describe, expect, it } from "vitest";
import { missingDetailsOf, recordAnswer, recordAnswerState, recordReview, requiredDiscovery, setClarification, type DiscoveryFacts } from "@/engines/clientDiscovery";
import { blankWorkspace } from "@/store/blankWorkspace";
import type { ClientProfile } from "@/domain/types";

// PR 1 (spec 3.4): the required set. Computed and tested here; the readiness gate adopts it in PR 2 with the screens.

const T = "2026-12-14T09:00:00.000Z";
const none: DiscoveryFacts = { concentratedPositions: [] };

/** Every required item answered, for a fictional household. */
function complete(): ClientProfile {
  let c = blankWorkspace().client;
  c = recordAnswer(c, "objectives", { primary: "grow_wealth", secondary: [] }, T);
  c = recordAnswer(c, "timeHorizon", { years: 20 }, T);
  c = recordAnswer(c, "liquidity", { need: "none" }, T);
  c = recordAnswer(c, "income", { need: "none" }, T);
  c = recordAnswer(c, "lossWillingness", { level: "moderate" }, T);
  c = recordAnswer(c, "lossAbility", { level: "moderate" }, T);
  c = recordAnswer(c, "behaviour", { declineResponse: "wait", feeling: "balance", tolerableFall: "10_20", pastDecline: "held" }, T);
  c = recordAnswer(c, "riskAssessment", { level: "moderate", rationale: "Held through 2022 and has a long horizon; both assessments moderate." }, T);
  c = recordAnswer(c, "taxSensitivity", { level: "moderate" }, T);
  c = recordAnswer(c, "securitiesToRetain", { securities: [] }, T);
  c = recordAnswer(c, "restrictedInvestments", { securities: [] }, T);
  return c;
}

describe("required set", () => {
  it("is ready only when every required item is reviewed", () => {
    expect(requiredDiscovery(complete(), none).ready).toBe(false);
    const r = requiredDiscovery(recordReview(complete(), T), none);
    expect(r.items.filter((x) => x.issue)).toEqual([]);
    expect(r.ready).toBe(true);
  });

  it("names each item that blocks, in the advisor's words", () => {
    const r = requiredDiscovery(blankWorkspace().client, none);
    expect(r.ready).toBe(false);
    expect(r.items.find((x) => x.question === "behaviour")!.issue).toMatch(/not discussed/);
    expect(r.items.find((x) => x.question === "riskAssessment")!.issue).toMatch(/not discussed/);
    expect(r.items.some((x) => x.question === "household")).toBe(false);
  });

  it("accepts Unknown or Declined for the behavioural questions only with a note", () => {
    let c = recordAnswerState(complete(), "behaviour", "declined", "", T);
    c = recordReview(c, T);
    expect(requiredDiscovery(c, none).items.find((x) => x.question === "behaviour")!.issue).toMatch(/note/);
    c = recordReview(recordAnswerState(c, "behaviour", "declined", "Prefers not to answer hypotheticals; see experience.", T), T);
    expect(requiredDiscovery(c, none).ready).toBe(true);
  });

  it("accepts Unknown for income and withdrawals only with a note", () => {
    let c = recordReview(recordAnswerState(complete(), "income", "unknown", "", T), T);
    expect(requiredDiscovery(c, none).items.find((x) => x.question === "income")!.issue).toMatch(/note/);
    c = recordReview(recordAnswerState(c, "income", "unknown", "Pension start date not yet known.", T), T);
    expect(requiredDiscovery(c, none).ready).toBe(true);
  });

  it("adds concentrated positions only when Stratovell finds one", () => {
    const found: DiscoveryFacts = { concentratedPositions: [{ key: "NVDA", label: "NVIDIA Corp", pct: 14.2 }] };
    const reviewed = recordReview(complete(), T);
    const r = requiredDiscovery(reviewed, found);
    expect(r.ready).toBe(false);
    expect(r.items.find((x) => x.question === "concentrations")!.issue).toMatch(/not discussed/);
    const answered = recordReview(recordAnswer(reviewed, "concentrations", { positions: [{ key: "NVDA", label: "NVIDIA Corp", intent: "reduce_gradually", reasons: ["low_cost_basis"] }] }, T), T);
    expect(requiredDiscovery(answered, found).ready).toBe(true);
  });

  it("an answer whose required detail is missing is not ready, even reviewed", () => {
    const c = recordReview(recordAnswer(complete(), "riskAssessment", { level: "moderate", rationale: "  " }, T), T);
    const r = requiredDiscovery(c, none);
    expect(r.ready).toBe(false);
    expect(r.items.find((x) => x.question === "riskAssessment")!.issue).toMatch(/rationale/);
  });

  it("keeps a clarification on an original question out of the required check", () => {
    const c = recordReview(setClarification(complete(), "objectives", "Grow for the grandchildren's education.", T), T);
    expect(requiredDiscovery(c, none).ready).toBe(true);
    expect(missingDetailsOf(c)).toEqual([]);
  });
});
