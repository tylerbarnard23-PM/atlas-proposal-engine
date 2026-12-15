import { describe, expect, it } from "vitest";
import { ALL_QUESTIONS, CONDITIONS, recordAnswer, recordAnswerState, requirement, sectionsOf, type DiscoveryFacts } from "@/engines/clientDiscovery";
import { blankWorkspace } from "@/store/blankWorkspace";

// PR 1 (spec 3.2 and 3.3): sections, requirements and the deterministic conditions table. Fictional client only.

const T = "2026-12-14T09:00:00.000Z";
const none: DiscoveryFacts = { concentratedPositions: [] };
const blank = () => blankWorkspace().client;

describe("sections and requirements", () => {
  it("places every question in one of the five sections, in the spec's order", () => {
    const s = sectionsOf();
    expect(s.map((x) => x.id)).toEqual(["A", "B", "C", "D", "E"]);
    expect(s.flatMap((x) => x.questions).sort()).toEqual(ALL_QUESTIONS.map((q) => q.id).sort());
    expect(s.find((x) => x.id === "C")!.questions).toEqual(["lossWillingness", "lossAbility", "behaviour", "experience", "externalProfiles", "riskAssessment"]);
  });

  it("marks the required, recommended and optional questions as the spec does", () => {
    const c = blank();
    const req = ALL_QUESTIONS.filter((q) => requirement(c, q.id, none) === "required").map((q) => q.id);
    expect(req.sort()).toEqual(["behaviour", "income", "liquidity", "lossAbility", "lossWillingness", "objectives", "restrictedInvestments", "riskAssessment", "securitiesToRetain", "taxSensitivity", "timeHorizon"].sort());
    expect(requirement(c, "household", none)).toBe("recommended");
    expect(requirement(c, "experience", none)).toBe("recommended");
    expect(requirement(c, "externalProfiles", none)).toBe("optional");
    expect(requirement(c, "otherConstraints", none)).toBe("optional");
  });
});

describe("conditions", () => {
  it("lists each condition in the engine's own table", () => {
    expect(Object.keys(CONDITIONS).sort()).toEqual(["concentrations", "retirement"]);
  });

  it("hides retirement until a retired member, an earner aged 50 or over, or Fund upcoming spending", () => {
    expect(requirement(blank(), "retirement", none)).toBe("hidden");
    const young = recordAnswer(blank(), "household", { members: [{ relationship: "client", age: 44, employment: "employed" }] }, T);
    expect(requirement(young, "retirement", none)).toBe("hidden");
    const earner50 = recordAnswer(blank(), "household", { members: [{ relationship: "client", age: 50, employment: "self_employed" }] }, T);
    expect(requirement(earner50, "retirement", none)).toBe("recommended");
    const notEarning60 = recordAnswer(blank(), "household", { members: [{ relationship: "spouse_partner", age: 60, employment: "not_working" }] }, T);
    expect(requirement(notEarning60, "retirement", none)).toBe("hidden");
    const retired = recordAnswer(blank(), "household", { members: [{ relationship: "spouse_partner", employment: "retired" }] }, T);
    expect(requirement(retired, "retirement", none)).toBe("recommended");
    const spending = recordAnswer(blank(), "objectives", { primary: "fund_spending", secondary: [] }, T);
    expect(requirement(spending, "retirement", none)).toBe("recommended");
  });

  it("requires concentrated positions only when Stratovell finds one; an outside business or property only recommends it", () => {
    expect(requirement(blank(), "concentrations", none)).toBe("hidden");
    const found: DiscoveryFacts = { concentratedPositions: [{ key: "NVDA", label: "NVIDIA Corp", pct: 14.2 }] };
    expect(requirement(blank(), "concentrations", found)).toBe("required");
    const business = recordAnswer(blank(), "outsideAssets", { items: [{ type: "business_interest", value: 900_000, currency: "USD", source: "client_estimate" }] }, T);
    expect(requirement(business, "concentrations", none)).toBe("recommended");
    const account = recordAnswer(blank(), "outsideAssets", { items: [{ type: "held_away_account", value: 50_000, currency: "USD", source: "statement" }] }, T);
    expect(requirement(account, "concentrations", none)).toBe("hidden");
  });

  it("reads conditions only from recorded answers: a household answer that is Unknown triggers nothing", () => {
    const c = recordAnswerState(blank(), "household", "unknown", "Partner's details to follow.", T);
    expect(requirement(c, "retirement", none)).toBe("hidden");
  });
});
