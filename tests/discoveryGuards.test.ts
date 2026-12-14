import { describe, expect, it } from "vitest";
import {
  ALL_QUESTIONS,
  answerHash,
  answerValue,
  clientStatedAmounts,
  conflictsOf,
  describeAnswer,
  extendedDiagnostics,
  missingDetailsOf,
  QUESTIONS,
  questionStatus,
  recordAnswer,
  recordAnswerState,
  recordReview,
  requiredDiscovery,
  setClarification,
  type DiscoveryFacts,
} from "@/engines/clientDiscovery";
import { briefReadiness } from "@/engines/allocationProposal";
import { blankWorkspace } from "@/store/blankWorkspace";
import type { ClientProfile, DiscoveryQuestionId } from "@/domain/types";

// Corrections to PR 1 (#158): Codex's review of 6f9556d and the owner's four checks. Fictional household only.

const T = "2026-12-14T09:00:00.000Z";
const LATER = "2026-12-14T11:00:00.000Z";
const none: DiscoveryFacts = { concentratedPositions: [] };

/** A reviewed brief on the original ten questions, the state every existing client can reach today. */
function reviewedCore(): ClientProfile {
  let c = blankWorkspace().client;
  c = recordAnswer(c, "objectives", { primary: "grow_wealth", secondary: [] }, T);
  c = recordAnswer(c, "timeHorizon", { years: 20 }, T);
  c = recordAnswer(c, "liquidity", { need: "none" }, T);
  c = recordAnswer(c, "income", { need: "none" }, T);
  c = recordAnswer(c, "lossWillingness", { level: "high" }, T);
  c = recordAnswer(c, "lossAbility", { level: "high" }, T);
  c = recordAnswer(c, "taxSensitivity", { level: "moderate" }, T);
  c = recordAnswer(c, "securitiesToRetain", { securities: [] }, T);
  c = recordAnswer(c, "restrictedInvestments", { securities: [] }, T);
  return recordReview(c, T);
}

/** Every required item answered and reviewed. */
function complete(): ClientProfile {
  let c = reviewedCore();
  c = recordAnswer(c, "lossWillingness", { level: "moderate" }, T);
  c = recordAnswer(c, "lossAbility", { level: "moderate" }, T);
  c = recordAnswer(c, "behaviour", { declineResponse: "wait", feeling: "balance", tolerableFall: "10_20", pastDecline: "held" }, T);
  c = recordAnswer(c, "riskAssessment", { level: "moderate", rationale: "Held through 2022; long horizon; both assessments moderate." }, T);
  return recordReview(c, T);
}

describe("Codex P2: the legacy brief gate stays on the original ten questions", () => {
  it("a recommended answer left incomplete doesn't block the brief, the share or the basis", () => {
    const before = reviewedCore();
    expect(briefReadiness(before).ready).toBe(true);
    // A reserve amount without a currency, as a restored v12 backup can hold, and a behaviour answer that points the
    // other way from a high willingness: both are diagnostics, neither has a screen yet.
    let c = recordAnswer(before, "reserve", { amount: 30000 }, LATER);
    c = recordAnswer(c, "behaviour", { declineResponse: "sell_most" }, LATER);
    const r = briefReadiness(c);
    expect(r.issues).toEqual([]);
    expect(r.ready).toBe(true);
    // The functions the share checks and the allocation-basis fingerprint read are unchanged.
    expect(conflictsOf(c)).toEqual(conflictsOf(before));
    expect(missingDetailsOf(c)).toEqual(missingDetailsOf(before));
  });

  it("the extended diagnostics are still reported, separately", () => {
    let c = recordAnswer(reviewedCore(), "reserve", { amount: 30000 }, LATER);
    c = recordAnswer(c, "behaviour", { declineResponse: "sell_most" }, LATER);
    const d = extendedDiagnostics(c);
    expect(d.missingDetails).toContain("Emergency reserve: the amount has no currency.");
    expect(d.conflicts.some((x) => /willingness to accept losses is recorded as high/i.test(x))).toBe(true);
  });

  it("the material checks are not weakened: a core gap still blocks", () => {
    const c = recordAnswer(reviewedCore(), "liquidity", { need: "planned", amount: 50000 }, LATER);
    const r = briefReadiness(recordReview(c, LATER));
    expect(r.ready).toBe(false);
    expect(r.issues).toEqual(expect.arrayContaining(["Missing detail: Planned withdrawal: currency not recorded."]));
  });
});

describe("the overall assessment is re-reviewed when what it rests on changes", () => {
  it("changing willingness, capacity or the client's decline answers after review makes it stale", () => {
    const c = complete();
    expect(questionStatus(c, "riskAssessment")).toBe("reviewed");
    expect(requiredDiscovery(c, none).ready).toBe(true);
    for (const [q, v] of [
      ["lossWillingness", { level: "high" }],
      ["lossAbility", { level: "low" }],
      ["behaviour", { declineResponse: "sell_some", feeling: "balance", tolerableFall: "10_20", pastDecline: "held" }],
    ] as [DiscoveryQuestionId, never][]) {
      const changed = recordReview(recordAnswer(c, q, v, LATER), LATER, [q]);
      expect(questionStatus(changed, q), q).toBe("reviewed");
      expect(questionStatus(changed, "riskAssessment"), q).toBe("review_stale");
      const item = requiredDiscovery(changed, none).items.find((x) => x.question === "riskAssessment")!;
      expect(item.issue, q).toMatch(/review/i);
      // Reviewing the assessment again clears the stale review; where willingness and capacity now differ, the
      // reconciliation is what remains.
      const again = requiredDiscovery(recordReview(changed, LATER, ["riskAssessment"]), none).items.find((x) => x.question === "riskAssessment")!.issue;
      if (q === "behaviour") expect(again).toBeNull();
      else expect(again).toMatch(/reconciled/);
    }
  });

  it("Codex P2 on a398769: changing a rationale it rests on, or the note on an Unknown or Declined decline answer, makes it stale", () => {
    let c = setClarification(complete(), "lossWillingness", "Said she would hold through a 20% fall.", T);
    c = setClarification(c, "lossAbility", "Pension covers essential spending.", T);
    c = recordReview(c, T);
    expect(questionStatus(c, "riskAssessment")).toBe("reviewed");
    for (const q of ["lossWillingness", "lossAbility"] as const) {
      const changed = recordReview(setClarification(c, q, "Revised after the second meeting.", LATER), LATER, [q]);
      expect(questionStatus(changed, q), q).toBe("reviewed");
      expect(questionStatus(changed, "riskAssessment"), q).toBe("review_stale");
      expect(requiredDiscovery(changed, none).ready, q).toBe(false);
    }
    for (const state of ["unknown", "declined"] as const) {
      const base = recordReview(recordAnswerState(c, "behaviour", state, "Client preferred not to say.", T), T);
      expect(questionStatus(base, "riskAssessment"), state).toBe("reviewed");
      const changed = recordReview(recordAnswerState(base, "behaviour", state, "Client will think about it before the next meeting.", LATER), LATER, ["behaviour"]);
      expect(questionStatus(changed, "behaviour"), state).toBe("reviewed");
      expect(questionStatus(changed, "riskAssessment"), state).toBe("review_stale");
    }
  });

  it("an unrelated change leaves it reviewed", () => {
    const c = recordReview(recordAnswer(complete(), "timeHorizon", { years: 25 }, LATER), LATER, ["timeHorizon"]);
    expect(questionStatus(c, "riskAssessment")).toBe("reviewed");
  });

  it("the original ten questions' hashes don't depend on the assessment", () => {
    const c = complete();
    const changed = recordAnswer(c, "riskAssessment", { level: "low", rationale: "Changed view." }, LATER);
    for (const q of QUESTIONS) expect(answerHash(changed, q.id), q.id).toBe(answerHash(c, q.id));
  });
});

describe("concentrated positions: each position found is addressed", () => {
  const two: DiscoveryFacts = { concentratedPositions: [{ key: "NVDA", label: "NVIDIA Corp", pct: 14 }, { key: "AAPL", label: "Apple Inc", pct: 9 }] };
  const issue = (c: ClientProfile, f: DiscoveryFacts) => requiredDiscovery(c, f).items.find((x) => x.question === "concentrations")!.issue;

  it("an empty answer doesn't satisfy it", () => {
    const c = recordReview(recordAnswer(complete(), "concentrations", { positions: [] }, LATER), LATER);
    expect(issue(c, two)).toMatch(/NVIDIA Corp.*Apple Inc|Apple Inc.*NVIDIA Corp/);
  });

  it("an answer that misses a position names it", () => {
    const c = recordReview(recordAnswer(complete(), "concentrations", { positions: [{ key: "NVDA", label: "NVIDIA Corp", intent: "reduce_gradually", reasons: [] }] }, LATER), LATER);
    expect(issue(c, two)).toMatch(/Apple Inc/);
    expect(issue(c, two)).not.toMatch(/NVIDIA/);
  });

  it("every position addressed and reviewed satisfies it, matched by key whatever its case", () => {
    const c = recordReview(
      recordAnswer(complete(), "concentrations", { positions: [{ key: "nvda", label: "NVIDIA", intent: "keep", reasons: ["low_cost_basis"] }, { key: "AAPL", label: "Apple", intent: "undecided", reasons: [] }] }, LATER),
      LATER,
    );
    expect(issue(c, two)).toBeNull();
  });

  it("a position found after the review isn't covered by the earlier answer", () => {
    const c = recordReview(
      recordAnswer(complete(), "concentrations", { positions: [{ key: "NVDA", label: "NVIDIA", intent: "keep", reasons: [] }, { key: "AAPL", label: "Apple", intent: "keep", reasons: [] }] }, LATER),
      LATER,
    );
    const three: DiscoveryFacts = { concentratedPositions: [...two.concentratedPositions, { key: "MSFT", label: "Microsoft Corp", pct: 8.4 }] };
    expect(issue(c, three)).toMatch(/Microsoft Corp/);
  });

  it("Unknown with a note, reviewed, satisfies it (spec 3.4); without a note it doesn't", () => {
    const withNote = recordReview(recordAnswerState(complete(), "concentrations", "unknown", "Client to decide after the tax review.", LATER), LATER);
    expect(issue(withNote, two)).toBeNull();
    const bare = recordReview(recordAnswerState(complete(), "concentrations", "unknown", " ", LATER), LATER);
    expect(issue(bare, two)).toMatch(/note/);
  });

  it("an unreviewed or stale answer doesn't satisfy it", () => {
    const recorded = recordAnswer(complete(), "concentrations", { positions: [{ key: "NVDA", label: "NVIDIA", intent: "keep", reasons: [] }, { key: "AAPL", label: "Apple", intent: "keep", reasons: [] }] }, LATER);
    expect(issue(recorded, two)).toMatch(/not reviewed/);
    const stale = recordAnswer(recordReview(recorded, LATER), "concentrations", { positions: [{ key: "NVDA", label: "NVIDIA", intent: "reduce_now", reasons: [] }, { key: "AAPL", label: "Apple", intent: "keep", reasons: [] }] }, "2026-12-14T12:00:00.000Z");
    expect(issue(stale, two)).toMatch(/changed since/);
  });
});

describe("Unknown and Declined are never values", () => {
  it("no question allowing them yields a value, a stated amount or a description while in that state", () => {
    let c = complete();
    c = recordAnswer(c, "income", { need: "needed", amount: 2000, currency: "USD", frequency: "monthly" }, T);
    c = recordAnswer(c, "liquidity", { need: "planned", amount: 50000, currency: "USD", timing: "within_1_year" }, T);
    for (const q of ALL_QUESTIONS) {
      for (const s of q.states.filter((x): x is "unknown" | "declined" => x === "unknown" || x === "declined")) {
        const u = recordAnswerState(c, q.id, s, "Client to confirm.", LATER);
        expect(answerValue(u, q.id), `${q.id} ${s}`).toBeNull();
        expect(describeAnswer(u, q.id), `${q.id} ${s}`).toBeNull();
      }
    }
    const u = recordAnswerState(recordAnswerState(c, "income", "unknown", "x", LATER), "liquidity", "unknown", "x", LATER);
    expect(clientStatedAmounts(u)).toEqual([]);
  });

  it("no extended diagnostic or condition reads a value from them", () => {
    let c = recordAnswer(complete(), "household", { members: [{ relationship: "client", age: 62, employment: "retired" }] }, T);
    c = recordAnswerState(c, "household", "declined", "Prefers not to say.", LATER);
    expect(requiredDiscovery(c, none).items.some((x) => x.question === "retirement")).toBe(false);
    expect(extendedDiagnostics(recordAnswerState(complete(), "behaviour", "declined", "Would not say.", LATER)).conflicts).toEqual([]);
  });
});
