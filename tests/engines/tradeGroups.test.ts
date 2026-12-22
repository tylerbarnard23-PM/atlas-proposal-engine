import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { load, store, type M } from "../support/allocationFixture";
import { addedToProposal } from "../support/okaforDecision";

// Final polish P1: Recommendations presents Claude's implementation groups as one decision each (tradeGroups), with the
// per-trade records kept for editing on demand. The fictional Okafor household and the real-Claude run's two groups.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

const T0 = new Date("2026-12-22T12:00:00Z");
async function loadAll() {
  return { ...(await load()), ...(await import("@/engines/recommendationGroups")), ...(await import("@/engines/recommendationAmounts")) };
}
let m: M & Awaited<ReturnType<typeof loadAll>>;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  m = await loadAll();
});
afterEach(() => vi.useRealTimers());

describe("tradeGroups", () => {
  it("one entry per Claude group, legs in their order, each with the decision that holds it", async () => {
    const { legs, strategy } = await addedToProposal(m);
    const groups = m.tradeGroups(store(m).recommendations, store(m));
    expect(groups).toHaveLength(2);
    expect(groups.flatMap((g) => g.legs.map((l) => l.id))).toEqual(legs.map((l) => l.id));
    for (const g of groups) {
      expect(g.legs).toHaveLength(3);
      expect(g.strategy?.id).toBe(strategy.id);
      expect(g.accounts).toHaveLength(1);
    }
    expect(groups[0].title).toMatch(/^Reduce .+; buy more .+$/);
  });

  it("a record that belongs to no group is not returned; a group cut down to one trade is still a group", async () => {
    const { legs } = await addedToProposal(m);
    store(m).upsertRecommendation({ ...m.newRecommendation("USD"), id: "rec_alone", title: "Review the beneficiary (fictional)", type: "custom", rationale: "Fictional.", origin: { kind: "advisor" } });
    for (const l of legs.slice(1, 3)) store(m).removeRecommendation(l.id);
    const groups = m.tradeGroups(store(m).recommendations, store(m));
    expect(groups.flatMap((g) => g.legs.map((l) => l.id))).not.toContain("rec_alone");
    expect(groups[0].legs.map((l) => l.id)).toEqual([legs[0].id]);
  });
});
