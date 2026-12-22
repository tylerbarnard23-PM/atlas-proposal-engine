import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Recommendation } from "@/domain/types";
import { load, store, type M } from "../support/allocationFixture";
import { addedToProposal } from "../support/okaforDecision";

// Final polish P1 (docs/roadmap/FINAL_POLISH.md): "Include all eligible in the client proposal". One explicit action turns
// on "Show in client proposal" for every eligible record of the working proposal, with bulkApproval's rule; a linked or
// Claude trade group is all or nothing; rejected, excluded and example records are never included; it approves nothing.
// The fictional Okafor household and the real-Claude run's six trades, through the real agent loop (no provider call).

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

const T0 = new Date("2026-12-22T12:00:00Z");
async function loadAll() {
  return { ...(await load()), ...(await import("@/engines/bulkApproval")), ...(await import("@/engines/recommendationAmounts")) };
}
let m: M & Awaited<ReturnType<typeof loadAll>>;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  m = await loadAll();
});
afterEach(() => vi.useRealTimers());

const byId = (id: string) => store(m).recommendations.find((r) => r.id === id)!;
const shown = () => store(m).recommendations.filter((r) => r.includeInPdf).map((r) => r.id).sort();

describe("includeAllPlan", () => {
  it("Okafor after Add to proposal: every record of the decision, none shown before", async () => {
    const { legs, strategy } = await addedToProposal(m);
    expect(shown()).toEqual([]);
    const plan = m.includeAllPlan(store(m));
    expect(plan.ids.sort()).toEqual([strategy.id, ...legs.map((l) => l.id)].sort());
    expect(plan.skipped).toEqual([]);
  });

  it("leaves a record already shown out of the plan, and approves nothing", async () => {
    const { legs } = await addedToProposal(m);
    store(m).upsertRecommendation({ ...byId(legs[0].id), includeInPdf: true });
    const plan = m.includeAllPlan(store(m));
    expect(plan.ids).not.toContain(legs[0].id);
    expect(store(m).recommendations.some((r) => r.approvedByAdvisor)).toBe(false);
  });

  it("a trade group with one ineligible leg is skipped as a whole, with the leg's reason", async () => {
    const { legs } = await addedToProposal(m);
    const group = legs[0].allocationLeg!.groupId;
    const groupLegs = legs.filter((l) => l.allocationLeg?.groupId === group);
    const others = legs.filter((l) => l.allocationLeg?.groupId !== group);
    // A record whose origin wasn't recorded is never included in bulk (bulkApproval's unknownPending).
    m.useAtlasStore.setState({ recommendations: store(m).recommendations.map((r) => (r.id === groupLegs[1].id ? ({ ...r, origin: undefined } as Recommendation) : r)) });
    const plan = m.includeAllPlan(store(m));
    for (const l of groupLegs) expect(plan.ids).not.toContain(l.id);
    for (const l of others) expect(plan.ids).toContain(l.id);
    expect(plan.skipped.map((s) => s.id).sort()).toEqual(groupLegs.map((l) => l.id).sort());
    expect(plan.skipped.find((s) => s.id === groupLegs[1].id)!.reason).toMatch(/no recorded origin/);
    expect(plan.skipped.find((s) => s.id === groupLegs[0].id)!.reason).toMatch(/same trade group/);
  });

  it("a rejected record stays out and stays hidden", async () => {
    const { legs } = await addedToProposal(m);
    // A standalone advisor record, rejected: it leaves the working draft and is never included.
    store(m).upsertRecommendation({ ...legs[0], id: "rec_advisor_rej", title: "Trim VTI (fictional)", allocationLeg: undefined, linked: undefined, origin: { kind: "advisor" } });
    store(m).rejectRecommendation("rec_advisor_rej", "Not needed");
    const r = store(m).includeAllEligible(m.includeAllPlan(store(m)).ids);
    expect(r.ok).toBe(true);
    expect(byId("rec_advisor_rej").includeInPdf).toBe(false);
    expect(byId("rec_advisor_rej").status).toBe("excluded");
  });

  it("an example record is never included", async () => {
    await addedToProposal(m);
    store(m).upsertRecommendation({ ...m.newRecommendation("USD"), id: "rec_example_x", title: "Scripted example (fictional)", type: "custom", rationale: "Fictional.", origin: { kind: "example", source: "scripted_demo" } as never });
    expect(m.includeAllPlan(store(m)).ids).not.toContain("rec_example_x");
  });
});

describe("store.includeAllEligible", () => {
  it("turns on only includeInPdf for the planned records, then Approve version passes where it was refused", async () => {
    const { legs, strategy } = await addedToProposal(m);
    const refused = m.approveVersionPlan(store(m), T0);
    expect(refused.ok).toBe(false);
    const before = new Map(store(m).recommendations.map((r) => [r.id, r]));
    const ids = m.includeAllPlan(store(m)).ids;
    const r = store(m).includeAllEligible(ids);
    expect(r).toEqual({ ok: true, included: ids });
    for (const id of [strategy.id, ...legs.map((l) => l.id)]) {
      const now = byId(id);
      const { includeInPdf: _a, updatedAt: _b, ...rest } = now;
      const { includeInPdf: _c, updatedAt: _d, ...was } = before.get(id)!;
      expect(now.includeInPdf).toBe(true);
      expect(rest).toEqual(was);
    }
    expect(store(m).snapshots).toHaveLength(0);
    expect(m.approveVersionPlan(store(m), T0).ok).toBe(true);
  });

  it("refuses a stale confirmation and changes nothing", async () => {
    const { legs } = await addedToProposal(m);
    const ids = m.includeAllPlan(store(m)).ids;
    store(m).upsertRecommendation({ ...byId(legs[0].id), includeInPdf: true });
    const before = JSON.stringify(store(m).recommendations);
    const r = store(m).includeAllEligible(ids);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(store(m).recommendations)).toBe(before);
  });
});
