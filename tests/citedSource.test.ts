import { describe, expect, it } from "vitest";
import { citedSource } from "@/copilot/citations";

// Found in the Okafor run (docs/roadmap/OKAFOR_ACCEPTANCE.md): "Show evidence" said the advisor's overall risk
// assessment was "calculated by Stratovell from the recorded holdings". Stratovell never assigns or calculates risk;
// the assessment, willingness and capacity are the advisor's own reviewed answers. A two-word question
// (client.loss_willingness) also found no review, because the snake-case ref wasn't read back as its question.
const reviewedAt = "2026-12-15T10:00:00.000Z";
const answers = {
  lossWillingness: { review: { reviewedAt } },
  lossAbility: { review: { reviewedAt } },
  riskAssessment: { review: { reviewedAt } },
  concentrations: { review: { reviewedAt } },
} as never;

describe("citedSource: where a cited fact comes from, in words", () => {
  it("the risk records are the advisor's reviewed answers, never a Stratovell calculation", () => {
    for (const ref of ["risk.overall", "risk.willingness", "risk.capacity"]) expect(citedSource(ref, answers)).toBe("you reviewed it on Dec 15, 2026");
  });
  it("a snake-case question ref finds its review", () => {
    expect(citedSource("client.loss_willingness", answers)).toBe("you reviewed it on Dec 15, 2026");
    expect(citedSource("client.concentrations.H1", answers)).toBe("you reviewed it on Dec 15, 2026");
  });
  it("an unreviewed answer names no source", () => {
    expect(citedSource("client.liquidity", answers)).toBeNull();
    expect(citedSource("risk.overall", {} as never)).toBeNull();
  });
  it("only what Stratovell computes is called a calculation, each from what it is computed from", () => {
    expect(citedSource("exposure.industry.d", answers)).toBe("calculated by Stratovell from the recorded holdings");
    expect(citedSource("capacity.investable_assets", answers)).toBe("calculated by Stratovell from your recorded answers and the holdings in scope");
    expect(citedSource("restriction.1", answers)).toBe("a restriction you recorded");
    expect(citedSource("gap.liquidity_not_discussed", answers)).toBe("an open item in your recorded answers");
    expect(citedSource("conflict.abc123", answers)).toBe("found by Stratovell in your recorded answers");
  });
});
