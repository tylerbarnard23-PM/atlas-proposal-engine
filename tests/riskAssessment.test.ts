import { describe, expect, it } from "vitest";
import * as discovery from "@/engines/clientDiscovery";
import { answerValue, behaviourDifferences, extendedDiagnostics, recordAnswer, recordReview, requiredDiscovery } from "@/engines/clientDiscovery";

const missingDetailsOf = (c: Parameters<typeof extendedDiagnostics>[0]) => extendedDiagnostics(c).missingDetails;
const conflictsOf = (c: Parameters<typeof extendedDiagnostics>[0]) => extendedDiagnostics(c).conflicts;
import { blankWorkspace } from "@/store/blankWorkspace";

// PR 1 (spec section 4): the advisor's assessment, recorded with a rationale; nothing scored, proposed or defaulted.

const T = "2026-12-14T09:00:00.000Z";
const blank = () => blankWorkspace().client;

describe("overall risk assessment", () => {
  it("is recorded as the advisor states it, with the rationale; nothing is derived", () => {
    const c = recordAnswer(blank(), "riskAssessment", { level: "low", rationale: "Needs the money within three years." }, T);
    expect(answerValue(c, "riskAssessment")).toEqual({ level: "low", rationale: "Needs the money within three years." });
  });

  it("requires a reconciliation when willingness and capacity differ, and doesn't when they agree", () => {
    let c = recordAnswer(blank(), "lossWillingness", { level: "high" }, T);
    c = recordAnswer(c, "lossAbility", { level: "low" }, T);
    c = recordAnswer(c, "riskAssessment", { level: "low", rationale: "Capacity governs." }, T);
    expect(missingDetailsOf(c)).toContain("Overall risk assessment: willingness and capacity differ, so how they were reconciled must be recorded.");
    c = recordAnswer(c, "riskAssessment", { level: "low", rationale: "Capacity governs.", reconciliation: "Adopted capacity: the deposit for the house is due next year." }, T);
    expect(missingDetailsOf(c).filter((x) => /reconciled/.test(x))).toEqual([]);
    let agree = recordAnswer(blank(), "lossWillingness", { level: "moderate" }, T);
    agree = recordAnswer(agree, "lossAbility", { level: "moderate" }, T);
    agree = recordAnswer(agree, "riskAssessment", { level: "moderate", rationale: "Both moderate." }, T);
    expect(missingDetailsOf(agree).filter((x) => /reconciled/.test(x))).toEqual([]);
  });

  it("states a difference between the adopted level and the two assessments as a conflict, never resolves it", () => {
    let c = recordAnswer(blank(), "lossWillingness", { level: "low" }, T);
    c = recordAnswer(c, "lossAbility", { level: "low" }, T);
    c = recordAnswer(c, "riskAssessment", { level: "high", rationale: "Client insists." }, T);
    expect(conflictsOf(c).some((x) => /overall risk assessment \(high\)/i.test(x))).toBe(true);
    expect(answerValue(c, "riskAssessment")!.level).toBe("high");
  });

  it("proposes no level: no export computes, suggests or defaults one", () => {
    const names = Object.keys(discovery);
    for (const n of names) expect(n).not.toMatch(/score|suggest|propose|default|band|infer/i);
    const r = requiredDiscovery(blank(), { concentratedPositions: [] });
    expect(JSON.stringify(r)).not.toMatch(/"level"/);
  });
});

describe("behavioural answers and external profiles", () => {
  it("records the client's own options, never mapping them to a level", () => {
    const c = recordAnswer(blank(), "behaviour", { declineResponse: "sell_some", feeling: "steady", tolerableFall: "5_10", pastDecline: "sold_some", pastDeclineWhen: "March 2020, in a panic" }, T);
    expect(answerValue(c, "behaviour")).toEqual({ declineResponse: "sell_some", feeling: "steady", tolerableFall: "5_10", pastDecline: "sold_some", pastDeclineWhen: "March 2020, in a panic" });
    expect(JSON.stringify(c.discovery)).not.toMatch(/"level"/);
  });

  it("lists a missing behavioural answer as a missing detail", () => {
    const c = recordAnswer(blank(), "behaviour", { declineResponse: "wait", feeling: "growth" }, T);
    expect(missingDetailsOf(c)).toEqual(expect.arrayContaining(["Response to a market decline: the acceptable fall over one year isn't recorded.", "Response to a market decline: past experience of a large fall isn't recorded."]));
  });

  it("shows the client's answers beside the advisor's willingness level, as differences to look at, not a verdict", () => {
    let c = recordAnswer(blank(), "behaviour", { declineResponse: "sell_most", feeling: "steady", tolerableFall: "under_5", pastDecline: "sold_most" }, T);
    c = recordAnswer(c, "lossWillingness", { level: "high" }, T);
    const d = behaviourDifferences(c);
    expect(d.length).toBeGreaterThan(0);
    expect(d[0]).toMatch(/willingness .* high/i);
    expect(behaviourDifferences(recordAnswer(c, "lossWillingness", { level: "low" }, T))).toEqual([]);
  });

  it("keeps an external profile exactly as given: provider, date, result and scale, no conversion", () => {
    const profile = { provider: "Fictional Risk Tools Ltd", date: "2026-11-02", result: "62 / 100 (Balanced Growth)", scale: "0 to 100", documentRef: "Questionnaire PDF from the client's previous advisor" };
    const c = recordReview(recordAnswer(blank(), "externalProfiles", { profiles: [profile] }, T), T);
    expect(answerValue(c, "externalProfiles")).toEqual({ profiles: [profile] });
    expect(JSON.stringify(c.discovery)).not.toMatch(/moderate|"level"/);
  });
});
