import { describe, expect, it } from "vitest";
import { SEED_ADVISOR, SEED_CLIENT } from "@/data/seedClient";
import { SEED_ACCOUNTS } from "@/data/seedAccounts";
import { SEED_HOLDINGS } from "@/data/seedHoldings";
import { SEED_FX_RATES } from "@/data/seedFxRates";
import { sampleClient } from "@/data/sampleBrief";
import { discoveryFactsOf, evaluateWorkspaceReadiness, type WorkspaceReadinessInputs } from "@/engines/complianceEngine";
import { normalizeHoldings } from "@/engines/normalizationEngine";
import { concentratedPositions, generateInsights } from "@/engines/insightEngine";
import {
  discoveryOverview,
  presentedRiskAssessment,
  recordAnswer,
  recordAnswerState,
  recordReview,
  requiredDiscovery,
  reviewBlockers,
  setClarification,
  type DiscoveryFacts,
} from "@/engines/clientDiscovery";
import { briefFactsOf, discoveryTaskFacts, readinessTasks } from "@/engines/readinessTasks";
import { blankWorkspace } from "@/store/blankWorkspace";
import type { ClientProfile } from "@/domain/types";

// PR 2 (docs/roadmap/DISCOVERY_SCREENS.md): the required set gates the live workspace, resolution links per question,
// recommended items never block, and the overall assessment as the PDF presents it. Fictional data only.

const T = "2026-12-14T09:00:00.000Z";
const LATER = "2026-12-14T11:00:00.000Z";
const NOW = new Date("2026-12-14T12:00:00.000Z");
const none: DiscoveryFacts = { concentratedPositions: [] };

const ws = (client: ClientProfile, extra: Partial<WorkspaceReadinessInputs> = {}): WorkspaceReadinessInputs => ({
  client,
  advisor: SEED_ADVISOR,
  accounts: SEED_ACCOUNTS,
  holdings: SEED_HOLDINGS,
  recommendations: [],
  disclosures: [],
  fxRates: SEED_FX_RATES,
  sourceDocuments: [],
  now: NOW,
  ...extra,
});
const check = (c: ClientProfile, extra?: Partial<WorkspaceReadinessInputs>) => evaluateWorkspaceReadiness(ws(c, extra)).find((x) => x.code === "client_discovery");

/** Every required item answered and reviewed, for a client with no concentrated position. */
function complete(): ClientProfile {
  let c = blankWorkspace().client;
  c = recordAnswer(c, "objectives", { primary: "grow_wealth", secondary: [] }, T);
  c = recordAnswer(c, "timeHorizon", { years: 20 }, T);
  c = recordAnswer(c, "liquidity", { need: "none" }, T);
  c = recordAnswer(c, "income", { need: "none" }, T);
  c = recordAnswer(c, "lossWillingness", { level: "moderate" }, T);
  c = setClarification(c, "lossWillingness", "Would hold through a 20% fall; held in 2022.", T);
  c = recordAnswer(c, "lossAbility", { level: "moderate" }, T);
  c = setClarification(c, "lossAbility", "Pension covers essential spending.", T);
  c = recordAnswer(c, "taxSensitivity", { level: "moderate" }, T);
  c = recordAnswer(c, "securitiesToRetain", { securities: [] }, T);
  c = recordAnswer(c, "restrictedInvestments", { securities: [] }, T);
  c = recordAnswer(c, "behaviour", { declineResponse: "wait", feeling: "balance", tolerableFall: "10_20", pastDecline: "held" }, T);
  c = recordAnswer(c, "riskAssessment", { level: "moderate", rationale: "Both assessments moderate; held through 2022." }, T);
  return recordReview(c, T);
}

describe("concentration facts use the Insights rule", () => {
  it("the facts are the positions the Insights screen flags, keyed by identifier", () => {
    const normalized = normalizeHoldings(SEED_HOLDINGS, SEED_FX_RATES, "USD");
    const facts = discoveryFactsOf(SEED_HOLDINGS, SEED_FX_RATES, "USD");
    expect(facts.concentratedPositions.map((p) => p.key)).toEqual(concentratedPositions(normalized).map((p) => p.key));
    const flagged = generateInsights({ holdings: normalized, reportingCurrency: "USD" })
      .filter((i) => i.category === "concentration")
      .map((i) => i.relatedHoldingIds?.[0]);
    expect(concentratedPositions(normalized).map((p) => p.holdingId)).toEqual(flagged);
  });

  it("nothing is flagged while a holding is unvalued (the denominator is unknown)", () => {
    expect(discoveryFactsOf(SEED_HOLDINGS, [], "USD").concentratedPositions).toEqual([]);
  });
});

describe("the required set gates the live workspace (decision E5)", () => {
  it("a client with no discovery fails it, naming each required question", () => {
    const c = check(SEED_CLIENT)!;
    expect(c.passed).toBe(false);
    expect(c.label).toBe("Required discovery reviewed");
    for (const q of ["Objectives", "Overall risk assessment", "Response to a market decline"]) expect(c.detail).toContain(q);
  });

  it("the sample opens with its required discovery complete, positions included", () => {
    const facts = discoveryFactsOf(SEED_HOLDINGS, SEED_FX_RATES, "USD");
    const r = requiredDiscovery(sampleClient(T), facts);
    expect(r.items.filter((i) => i.issue)).toEqual([]);
    expect(check(sampleClient(T))!.passed).toBe(true);
  });

  it("a recommended question left open never fails it", () => {
    const c = complete();
    expect(check(c, { holdings: [] })!.passed).toBe(true);
    expect(discoveryOverview(c, none).recommendedOpen.length).toBeGreaterThan(0);
  });

  it("an approved version's frozen inputs aren't subject to it: they reissue as approved", () => {
    expect(evaluateWorkspaceReadiness(ws(SEED_CLIENT, { frozenVersion: true })).some((x) => x.code === "client_discovery")).toBe(false);
  });
});

describe("unified readiness: a direct link to each question, recommended items apart", () => {
  it("the required item links to each blocked question and the count stays the failing checks", () => {
    const client = SEED_CLIENT;
    const checks = evaluateWorkspaceReadiness(ws(client));
    const facts = discoveryTaskFacts(client, discoveryFactsOf(SEED_HOLDINGS, SEED_FX_RATES, "USD"));
    const v = readinessTasks(checks, { notDiscussed: 0, unreviewed: 0, conflicts: [], discovery: facts });
    expect(v.count).toBe(checks.filter((x) => !x.passed).length);
    const item = v.required.find((i) => i.code === "client_discovery")!;
    // Discovery guidance: the next step opens the guided questions on the first open item, with its own button.
    expect(item).toMatchObject({ stage: "client", href: "/engagement/client/goals?discovery=guided#discovery-guided", action: "Finish required questions" });
    expect(item.links!.map((l) => l.href)).toEqual(expect.arrayContaining(["/engagement/client/goals#dq-riskAssessment", "/engagement/client/goals#dq-behaviour"]));
    expect(item.links!.every((l) => l.issue.length > 0)).toBe(true);
  });

  it("recommended questions not discussed are optional, linked, and never counted", () => {
    const c = complete();
    const facts = discoveryTaskFacts(c, none);
    const v = readinessTasks([], { notDiscussed: 0, unreviewed: 0, conflicts: [], discovery: facts });
    expect(v.count).toBe(0);
    const opt = v.optional.find((i) => i.code === "discovery_recommended")!;
    expect(opt.kind).toBe("optional");
    expect(opt.links!.map((l) => l.href)).toContain("/engagement/client/goals#dq-household");
  });

  it("the new questions' conflicts and missing details are information", () => {
    const c = recordAnswer(complete(), "reserve", { amount: 30000 }, LATER);
    const v = readinessTasks([], { notDiscussed: 0, unreviewed: 0, conflicts: [], discovery: discoveryTaskFacts(c, none) });
    expect(v.info.find((i) => i.code === "discovery_notes")?.detail).toContain("Emergency reserve: the amount has no currency.");
  });
});

describe("the overall assessment as documents present it", () => {
  it("not assessed until reviewed; never a default", () => {
    expect(presentedRiskAssessment(blankWorkspace().client)).toEqual({ level: null });
    const recorded = recordAnswer(blankWorkspace().client, "riskAssessment", { level: "high", rationale: "x" }, T);
    expect(presentedRiskAssessment(recorded)).toEqual({ level: null });
  });

  it("the reviewed level with its review date; stale again reads not assessed", () => {
    const c = complete();
    expect(presentedRiskAssessment(c)).toEqual({ level: "moderate", reviewedAt: T });
    expect(presentedRiskAssessment(recordAnswer(c, "lossWillingness", { level: "low" }, LATER))).toEqual({ level: null });
  });
});

describe("rationale for willingness and capacity is required at review for new entries", () => {
  it("a new or changed answer without a rationale can't be reviewed; one with it can", () => {
    let c = recordAnswer(blankWorkspace().client, "lossWillingness", { level: "high" }, T);
    c = recordAnswer(c, "lossAbility", { level: "low" }, T);
    expect(reviewBlockers(c, ["lossWillingness", "lossAbility", "timeHorizon"]).map((b) => b.question)).toEqual(["lossWillingness", "lossAbility"]);
    c = setClarification(c, "lossWillingness", "Said she would sell after a 15% fall.", T);
    expect(reviewBlockers(c, ["lossWillingness", "lossAbility"]).map((b) => b.question)).toEqual(["lossAbility"]);
  });

  it("an answer reviewed before this PR, without a rationale, stays reviewed and isn't blocked", () => {
    const c = recordReview(recordAnswer(blankWorkspace().client, "lossWillingness", { level: "high" }, T), T);
    expect(reviewBlockers(c, ["lossWillingness"])).toEqual([]);
  });

  it("Unknown or Declined needs its note before review", () => {
    const c = recordAnswerState(blankWorkspace().client, "behaviour", "declined", " ", T);
    expect(reviewBlockers(c, ["behaviour"]).map((b) => b.question)).toEqual(["behaviour"]);
  });
});

describe("sections: progress per section, hidden questions excluded, answers kept", () => {
  it("each section counts its own required items and what is waiting for review", () => {
    const o = discoveryOverview(SEED_CLIENT, none);
    expect(o.sections.map((s) => s.id)).toEqual(["A", "B", "C", "D", "E"]);
    const c = o.sections.find((s) => s.id === "C")!;
    expect(c.required).toBe(4);
    expect(c.requiredDone).toBe(0);
    expect(c.questions.map((q) => q.id)).not.toContain("retirement");
  });

  it("hiding a conditional question keeps its recorded answer", () => {
    let c = recordAnswer(blankWorkspace().client, "retirement", { earners: [{ relationship: "client", retired: true }] }, T);
    const o = discoveryOverview(c, none);
    expect(o.sections.flatMap((s) => s.questions.map((q) => q.id))).not.toContain("retirement");
    expect(c.discovery?.retirement).toBeDefined();
    c = recordAnswer(c, "household", { members: [{ relationship: "client", age: 66, employment: "retired" }] }, T);
    expect(discoveryOverview(c, none).sections.find((s) => s.id === "B")!.questions.map((q) => q.id)).toContain("retirement");
  });
});

describe("PR 2: every readiness surface reads the same discovery facts (briefFactsOf)", () => {
  it("gives the screens and the clients list the per-question links, and drops the legacy counts' items", () => {
    const holdings = normalizeHoldings(SEED_HOLDINGS, SEED_FX_RATES, "USD");
    const facts = briefFactsOf(SEED_CLIENT, holdings);
    expect(facts.discovery).toBeDefined();
    expect(facts.discovery).toEqual(discoveryTaskFacts(SEED_CLIENT, discoveryFactsOf(SEED_HOLDINGS, SEED_FX_RATES, "USD")));
    const checks = evaluateWorkspaceReadiness({ client: SEED_CLIENT, advisor: SEED_ADVISOR, accounts: SEED_ACCOUNTS, holdings: SEED_HOLDINGS, recommendations: [], disclosures: [], fxRates: SEED_FX_RATES, sourceDocuments: [] } as WorkspaceReadinessInputs);
    const view = readinessTasks(checks, facts);
    const item = view.byStage.client.find((i) => i.code === "client_discovery")!;
    expect(item.links?.map((l) => l.href)).toContain("/engagement/client/goals#dq-objectives");
    expect([...view.optional, ...view.info].map((i) => i.code)).not.toContain("brief_not_discussed");
  });
});
