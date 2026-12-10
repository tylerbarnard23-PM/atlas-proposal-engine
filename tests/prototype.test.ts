import { describe, expect, it } from "vitest";
import { recordAnswer, recordReview } from "@/engines/clientDiscovery";
import { withTaxTreatment, withCostBasis } from "@/engines/taxFacts";
import { approveProposal, mixOf, readinessOf, rebuildGroup, runDecision, shareChecks, type ProtoWorkspace } from "@/prototype/engine";
import { importedWorkspace, PROPOSAL, PROPOSAL_TRIMMED, QUESTION_RETAIN } from "@/prototype/scenario";
import { IRA, JOINT, pendingDividendHolding } from "@/prototype/okafor";

// Redesign prototype (/prototype): its figures, checks and simulated Claude go through the production engines and
// tools. These tests pin that wiring on the fictional Okafor household.

const NOW = new Date("2026-12-10T15:00:00Z");
const at = NOW.toISOString();

function discovered(currency?: "USD"): ProtoWorkspace {
  const ws = importedWorkspace(at);
  let c = ws.client;
  c = recordAnswer(c, "objectives", { primary: "grow_wealth", secondary: ["reduce_concentration"] }, at);
  c = recordAnswer(c, "timeHorizon", { years: 15 }, at);
  c = recordAnswer(c, "liquidity", { need: "planned", amount: 15_000, timing: "within_1_year", ...(currency ? { currency } : {}) }, at);
  c = recordAnswer(c, "income", { need: "none" }, at);
  c = recordAnswer(c, "lossWillingness", { level: "moderate" }, at);
  c = recordAnswer(c, "lossAbility", { level: "high" }, at);
  c = recordAnswer(c, "taxSensitivity", { level: "high" }, at);
  c = recordAnswer(c, "restrictedInvestments", { securities: [] }, at);
  return { ...ws, client: c, holdings: [...ws.holdings, pendingDividendHolding()] };
}

const shared = (ws: ProtoWorkspace, answered = true): ProtoWorkspace => ({
  ...ws,
  client: recordReview(answered ? recordAnswer(ws.client, "securitiesToRetain", { securities: [] }, at) : ws.client, at),
  accounts: ws.accounts.map((a) => withTaxTreatment(a, a.id === IRA ? "tax_deferred" : "taxable", at)),
});

describe("redesign prototype on the production engines", () => {
  it("flags a withdrawal without a currency as required before sharing, and cost basis as recordable unknown", () => {
    const checks = shareChecks(discovered(), { discrepancyOpen: true });
    const by = (id: string) => checks.find((c) => c.id === id);
    expect(by("w_ccy")?.level).toBe("required");
    expect(by("discrepancy")?.level).toBe("required");
    expect(by(`tax_${JOINT}`)?.level).toBe("unknown_ok");
    expect(by("basis")?.title).toBe("Cost basis missing on 3 taxable holdings");
    const fixed = shareChecks(shared(discovered("USD")), { discrepancyOpen: false });
    expect(fixed.filter((c) => c.level === "required")).toEqual([]);
  });

  it("asks its question through propose_allocation, and a sale waits for securities to retain", () => {
    const unanswered = shared(discovered("USD"), false);
    const run = runDecision(unanswered, QUESTION_RETAIN, "today", NOW);
    expect(run.ok).toBe(true);
    expect(run.question?.text).toContain("keep");
    expect(runDecision(unanswered, PROPOSAL_TRIMMED, "today", NOW).groups[0].problem).toContain("Securities to retain");
    expect(run.drafts).toEqual([]);
  });

  it("refuses the six-leg plan under today's five-record limit, and accepts it under the proposed group limit", () => {
    const ws = shared(discovered("USD"));
    const today = runDecision(ws, PROPOSAL, "today", NOW);
    expect(today.ok).toBe(false);
    expect(today.error).toContain("at most 5 records");
    const trimmed = runDecision(ws, PROPOSAL_TRIMMED, "today", NOW);
    expect(trimmed.ok).toBe(true);
    expect(trimmed.groups.map((g) => g.problem)).toEqual([null]);
    expect(trimmed.drafts).toHaveLength(5);
    const proposed = runDecision(ws, PROPOSAL, "proposed", NOW);
    expect(proposed.ok).toBe(true);
    expect(proposed.groups.map((g) => g.problem)).toEqual([null, null]);
    expect(proposed.drafts).toHaveLength(7);
    expect(proposed.drafts[0].allocationStrategy?.groupIds).toEqual(proposed.groups.map((g) => g.id));
    expect(proposed.drafts.every((d) => !d.approvedByAdvisor && !d.includeInPdf)).toBe(true);
    // The full plan lands closer to Claude's mix than the trimmed one.
    const legs = (r: typeof proposed) => r.drafts.slice(1);
    const full = mixOf(ws, legs(proposed), null).rows.find((r) => r.assetClass === "equity")!.resultPct;
    const cut = mixOf(ws, legs(trimmed), null).rows.find((r) => r.assetClass === "equity")!.resultPct;
    expect(full).toBeLessThan(cut);
    expect(Math.abs(full - 76)).toBeLessThan(1);
  });

  it("counts readiness from the shared evaluator", () => {
    const ws = shared(discovered("USD"));
    const r = readinessOf(ws, NOW);
    expect(r.ready).toBe(false);
    expect(r.open.map((c) => c.code)).toContain("unverified_holdings");
    expect(r.open.map((c) => c.code)).toContain("approved_recs");
    const withBasis = withCostBasis(ws.holdings[0], "unknown", at);
    expect(withBasis?.costBasisUnknown).toBeTruthy();
  });

  it("rebuilds an edited group through the engines and approves it into readiness", () => {
    const ws = shared(discovered("USD"));
    const run = runDecision(ws, PROPOSAL, "proposed", NOW);
    const defs = run.groups.map((g, i) => rebuildGroup(ws, { ...g, legs: PROPOSAL.groups![i].legs }, undefined, NOW));
    expect(defs.map((d) => d.problem)).toEqual([null, null]);
    const unfunded = rebuildGroup(ws, { ...defs[0], legs: defs[0].legs.map((l) => (l.holdingId === "h_p_agg" ? { ...l, amount: 900_000 } : l)) }, undefined, NOW);
    expect(unfunded.problem).toBeTruthy();
    const confirmed = { ...ws, holdings: ws.holdings.map((h) => ({ ...h, advisorVerification: "advisor_reviewed" as const })) };
    const done = approveProposal(confirmed, run.drafts[0], defs, NOW);
    const r = readinessOf(done, NOW);
    expect(r.open.map((c) => `${c.code}: ${c.detail ?? c.label}`)).toEqual([]);
  });
});
