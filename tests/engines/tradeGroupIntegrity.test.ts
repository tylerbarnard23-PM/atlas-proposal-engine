import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Recommendation } from "@/domain/types";
import { load, store, type M } from "../support/allocationFixture";
import { addedToProposal } from "../support/okaforDecision";

// Codex review of 29264cb (P1 and P2 on #180), docs/roadmap/FINAL_POLISH.md "trade-group approval integrity": a trade
// group is approved and included whole or not at all, judged on the complete recommendation set, never on a view. A
// rejected record is approved again only after the advisor reopens it. The fictional Okafor household and the real-Claude
// run's two groups of three trades, through the real agent loop (no provider call).

vi.mock("puppeteer-core", async () => (await import("../support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("../support/fakeChromium")).chromiumPathModule);
vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

const T0 = new Date("2026-12-22T12:00:00Z");
async function loadAll() {
  return {
    ...(await load()),
    ...(await import("@/engines/bulkApproval")),
    ...(await import("@/engines/approvedSnapshot")),
    ...(await import("@/engines/allocationDesk")),
  };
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
type Setup = Awaited<ReturnType<typeof addedToProposal>> & { group: string; groupLegs: Recommendation[]; others: Recommendation[] };
async function setup(): Promise<Setup> {
  const s = await addedToProposal(m);
  const group = s.legs[0].allocationLeg!.groupId;
  return { ...s, group, groupLegs: s.legs.filter((l) => l.allocationLeg?.groupId === group), others: s.legs.filter((l) => l.allocationLeg?.groupId !== group) };
}
/** What the group card's handler wrote before the fix: every leg it was given, approved. */
const approveLegsOneByOne = (legs: Recommendation[]) => {
  for (const l of legs) store(m).upsertRecommendation({ ...byId(l.id), approvedByAdvisor: true, status: "approved" });
};
const failing = () => m.workspaceReadiness(store(m), T0).filter((c) => !c.passed);

describe("individual approval", () => {
  it("a rejected record isn't approved by an approval write: reopening it comes first", async () => {
    const { groupLegs } = await setup();
    store(m).rejectRecommendation(groupLegs[1].id, "Keep this position");
    store(m).upsertRecommendation({ ...byId(groupLegs[1].id), approvedByAdvisor: true });
    expect(byId(groupLegs[1].id)).toMatchObject({ approvedByAdvisor: false, status: "excluded" });
    store(m).reopenRecommendation(groupLegs[1].id);
    expect(byId(groupLegs[1].id).status).toBe("draft");
  });

  it("a leg whose group has a rejected trade can't be approved on its own", async () => {
    const { groupLegs } = await setup();
    store(m).rejectRecommendation(groupLegs[1].id, "Keep this position");
    store(m).upsertRecommendation({ ...byId(groupLegs[0].id), approvedByAdvisor: true, status: "approved" });
    expect(byId(groupLegs[0].id).approvedByAdvisor).toBe(false);
  });

  it("a leg of an intact group is still approved on its own row", async () => {
    const { groupLegs } = await setup();
    store(m).upsertRecommendation({ ...byId(groupLegs[0].id), approvedByAdvisor: true, status: "approved" });
    expect(byId(groupLegs[0].id).approvedByAdvisor).toBe(true);
  });
});

describe("grouped approval (setTradeGroupApproval)", () => {
  it("approves every trade of a complete group in one write", async () => {
    const { group, groupLegs, others } = await setup();
    expect(store(m).setTradeGroupApproval(group, true)).toEqual({ ok: true, ids: groupLegs.map((l) => l.id) });
    for (const l of groupLegs) expect(byId(l.id)).toMatchObject({ approvedByAdvisor: true, status: "approved" });
    for (const l of others) expect(byId(l.id).approvedByAdvisor).toBe(false);
    expect(store(m).setTradeGroupApproval(group, false)).toMatchObject({ ok: true });
    for (const l of groupLegs) expect(byId(l.id).approvedByAdvisor).toBe(false);
  });

  it("refuses a group with a rejected trade, whatever the view, and writes nothing", async () => {
    const { group, groupLegs } = await setup();
    store(m).rejectRecommendation(groupLegs[2].id, "Keep this position");
    const before = JSON.stringify(store(m).recommendations);
    const r = store(m).setTradeGroupApproval(group, true);
    expect(r.ok).toBe(false);
    expect(r.ok ? [] : r.reasons.join(" ")).toMatch(/rejected/);
    expect(JSON.stringify(store(m).recommendations)).toBe(before);
  });

  it("the card's old per-leg writes (All recommendations view, rejected leg included) approve nothing", async () => {
    const { groupLegs } = await setup();
    store(m).rejectRecommendation(groupLegs[2].id, "Keep this position");
    approveLegsOneByOne(groupLegs);
    for (const l of groupLegs) expect(byId(l.id).approvedByAdvisor).toBe(false);
    expect(byId(groupLegs[2].id).status).toBe("excluded");
  });

  it("a rejected trade doesn't reach the approved allocation", async () => {
    const { groupLegs } = await setup();
    store(m).rejectRecommendation(groupLegs[2].id, "Keep this position");
    approveLegsOneByOne(groupLegs);
    store(m).setTradeGroupApproval(groupLegs[0].allocationLeg!.groupId, true);
    const approved = m.deskActions(store(m).recommendations, store(m).workingDraft, "approved").map((r) => r.id);
    expect(approved).not.toContain(groupLegs[2].id);
    expect(approved).toEqual([]);
  });

  it("a group with a missing trade (deleted) is refused", async () => {
    const { group, groupLegs } = await setup();
    store(m).removeRecommendation(groupLegs[1].id);
    const r = store(m).setTradeGroupApproval(group, true);
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.reasons.join(" ")).toMatch(/2 of its 3 trades/);
  });
});

describe("Approve all eligible (approveAllRecommendations)", () => {
  it("never approves part of a group: a group with a rejected trade stays unapproved, the other group is approved", async () => {
    const { groupLegs, others, strategy } = await setup();
    store(m).rejectRecommendation(groupLegs[0].id, "Keep this position");
    store(m).approveAllRecommendations();
    for (const l of groupLegs) expect(byId(l.id).approvedByAdvisor).toBe(false);
    for (const l of others) expect(byId(l.id).approvedByAdvisor).toBe(true);
    expect(byId(strategy.id).approvedByAdvisor).toBe(true);
  });

  it("ids covering only part of a group (a filtered view) approve none of that group", async () => {
    const { groupLegs } = await setup();
    store(m).approveAllRecommendations([groupLegs[0].id, groupLegs[1].id]);
    for (const l of groupLegs) expect(byId(l.id).approvedByAdvisor).toBe(false);
  });
});

describe("Include all eligible (includeAllPlan)", () => {
  it("a group with a rejected trade is skipped whole, judged on the complete set", async () => {
    const { groupLegs, others, strategy } = await setup();
    store(m).rejectRecommendation(groupLegs[1].id, "Keep this position");
    const plan = m.includeAllPlan(store(m));
    for (const l of groupLegs) expect(plan.ids).not.toContain(l.id);
    for (const l of others) expect(plan.ids).toContain(l.id);
    expect(plan.ids).toContain(strategy.id);
    const skipped = plan.skipped.filter((s) => groupLegs.some((l) => l.id === s.id));
    expect(skipped.map((s) => s.id).sort()).toEqual([groupLegs[0].id, groupLegs[2].id].sort());
    expect(skipped[0].reason).toMatch(/rejected/);
    store(m).includeAllEligible(plan.ids);
    for (const l of groupLegs) expect(byId(l.id).includeInPdf).toBe(false);
  });
});

describe("version approval (approveVersionPlan, approveRecommendationsAndVersion)", () => {
  it("refuses while a group has a rejected trade, naming it, and writes nothing", async () => {
    const { groupLegs } = await setup();
    store(m).includeAllEligible(m.includeAllPlan(store(m)).ids);
    store(m).rejectRecommendation(groupLegs[1].id, "Keep this position");
    const plan = m.approveVersionPlan(store(m), T0);
    expect(plan.ok).toBe(false);
    expect(plan.ok ? "" : plan.reasons.join(" ")).toMatch(/trade group.*rejected/i);
    const before = JSON.stringify(store(m).recommendations);
    expect(store(m).approveRecommendationsAndVersion(undefined, []).ok).toBe(false);
    expect(JSON.stringify(store(m).recommendations)).toBe(before);
    expect(store(m).snapshots).toHaveLength(0);
  });

  it("a complete decision still approves as one version", async () => {
    const { legs, strategy } = await setup();
    store(m).includeAllEligible(m.includeAllPlan(store(m)).ids);
    const plan = m.approveVersionPlan(store(m), T0);
    expect(plan.ok).toBe(true);
    const r = store(m).approveRecommendationsAndVersion(undefined, plan.ok ? plan.ids : []);
    expect(r.ok).toBe(true);
    for (const id of [strategy.id, ...legs.map((l) => l.id)]) expect(byId(id).approvedByAdvisor).toBe(true);
    expect(store(m).snapshots).toHaveLength(1);
  });
});

describe("readiness (Approve version and the final PDF)", () => {
  it("an approved rejected record, as an older backup could hold, fails Trade groups approved whole", async () => {
    const { groupLegs } = await setup();
    store(m).setTradeGroupApproval(groupLegs[0].allocationLeg!.groupId, true);
    // Written directly, past the store's guard: the state the P1 finding produced.
    m.useAtlasStore.setState({ recommendations: store(m).recommendations.map((r) => (r.id === groupLegs[1].id ? { ...r, status: "excluded" as const } : r)) });
    const f = failing().find((c) => c.code === "trade_groups_whole");
    expect(f?.detail).toMatch(/rejected/);
  });

  it("an intact workspace doesn't list the check", async () => {
    await setup();
    expect(m.workspaceReadiness(store(m), T0).some((c) => c.code === "trade_groups_whole")).toBe(false);
  });
});

describe("a rejected trade left approved (older backup or direct write)", () => {
  async function broken() {
    const { groupLegs } = await setup();
    store(m).includeAllEligible(m.includeAllPlan(store(m)).ids);
    expect(store(m).setTradeGroupApproval(groupLegs[0].allocationLeg!.groupId, true).ok).toBe(true);
    m.useAtlasStore.setState({ recommendations: store(m).recommendations.map((r) => (r.id === groupLegs[1].id ? { ...r, status: "excluded" as const } : r)) });
  }

  it("Approve version's gate (buildSnapshot) refuses it", async () => {
    await broken();
    const built = m.buildSnapshot(store(m), { now: T0, id: "ver_x" });
    expect(built.ok).toBe(false);
    expect(built.ok ? [] : built.failing).toContain("Trade groups approved whole");
  });

  it("the final-PDF route refuses it", async () => {
    await broken();
    const s = JSON.parse(JSON.stringify(store(m)));
    const state = { client: s.client, advisor: s.advisor, accounts: s.accounts, holdings: s.holdings, recommendations: s.recommendations, sections: s.proposal.sections, disclosures: s.disclosures, proposal: s.proposal, fxRates: s.fxRates, sourceDocuments: [], fxConfirmation: null, workingDraft: s.workingDraft, alternatives: s.alternatives };
    const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
    const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify({ state }) }), { params: Promise.resolve({ id: "p1" }) });
    expect(res.status).toBe(422);
    expect(((await res.json()) as { failing: string[] }).failing).toContain("Trade groups approved whole");
  });
});

// Codex review of 0338a02 (P2): rejecting a trade takes it out of the working proposal and reopening it doesn't bring it
// back. Its group then sits partly in the proposal it belongs to. Approving the group (All recommendations view) must not
// approve the outside trade, and the shared readiness gate (Approve version on Deliver, the final-PDF route) must refuse a
// version whose approved group isn't wholly in the proposal being approved.
describe("a group partly outside the proposal it belongs to", () => {
  async function reopenedOutside() {
    const s = await setup();
    const outside = s.groupLegs[0];
    store(m).rejectRecommendation(outside.id);
    store(m).reopenRecommendation(outside.id);
    expect(store(m).workingDraft.memberIds).not.toContain(outside.id);
    expect(byId(outside.id).status).toBe("draft");
    return { ...s, outside };
  }
  const notInProposal = /isn.t in the working proposal: add the whole group or none of it/;

  it("group approval refuses it, says why, and writes nothing", async () => {
    const { group, groupLegs } = await reopenedOutside();
    const before = JSON.stringify(store(m).recommendations);
    const res = store(m).setTradeGroupApproval(group, true);
    expect(res.ok).toBe(false);
    expect(res.ok ? "" : res.reasons.join(" ")).toMatch(notInProposal);
    expect(JSON.stringify(store(m).recommendations)).toBe(before);
    expect(groupLegs.some((l) => byId(l.id).approvedByAdvisor)).toBe(false);
  });

  it("a leg of that group can't be approved on its own either", async () => {
    const { groupLegs } = await reopenedOutside();
    store(m).upsertRecommendation({ ...byId(groupLegs[1].id), approvedByAdvisor: true, status: "approved" });
    expect(byId(groupLegs[1].id).approvedByAdvisor).toBe(false);
  });

  async function approvedAnyway() {
    const s = await reopenedOutside();
    const ids = new Set(s.groupLegs.map((l) => l.id));
    // As an older backup or a direct write could hold it: the whole group approved, one trade outside the proposal.
    m.useAtlasStore.setState({ recommendations: store(m).recommendations.map((r) => (ids.has(r.id) ? { ...r, approvedByAdvisor: true, status: "approved" as const } : r)) });
    return s;
  }

  it("readiness fails Trade groups approved whole, naming the outside trade", async () => {
    const { outside } = await approvedAnyway();
    const check = failing().find((c) => c.code === "trade_groups_whole");
    expect(check?.detail).toMatch(notInProposal);
    expect(check?.detail).toContain(outside.title.trim());
  });

  it("Approve version's gate (buildSnapshot, used by Deliver) refuses it", async () => {
    await approvedAnyway();
    const built = m.buildSnapshot(store(m), { now: T0, id: "ver_x" });
    expect(built.ok).toBe(false);
    expect(built.ok ? [] : built.failing).toContain("Trade groups approved whole");
  });

  it("the final-PDF route refuses it", async () => {
    await approvedAnyway();
    const s = JSON.parse(JSON.stringify(store(m)));
    const state = { client: s.client, advisor: s.advisor, accounts: s.accounts, holdings: s.holdings, recommendations: s.recommendations, sections: s.proposal.sections, disclosures: s.disclosures, proposal: s.proposal, fxRates: s.fxRates, sourceDocuments: [], fxConfirmation: null, workingDraft: s.workingDraft, alternatives: s.alternatives };
    const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
    const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify({ state }) }), { params: Promise.resolve({ id: "p1" }) });
    expect(res.status).toBe(422);
    expect(((await res.json()) as { failing: string[] }).failing).toContain("Trade groups approved whole");
  });

  it("once the advisor adds the trade back, the whole group approves and readiness doesn't list the check", async () => {
    const { group, groupLegs, outside } = await reopenedOutside();
    store(m).setDraftMember(outside.id, true);
    const res = store(m).setTradeGroupApproval(group, true);
    expect(res.ok).toBe(true);
    expect(groupLegs.every((l) => byId(l.id).approvedByAdvisor)).toBe(true);
    expect(m.workspaceReadiness(store(m), T0).some((c) => c.code === "trade_groups_whole")).toBe(false);
  });
});

// Codex review of 74a9fed (P2): a group none of whose trades is in any proposal (every leg rejected and reopened, or the
// whole group taken off the desk) was judged like a workspace with no membership data at all, and passed. When the
// workspace's proposals are known, such a group is refused until the advisor adds it back. A workspace without
// membership data (an old backup sent to the route without drafts) is still judged on the complete set alone.
describe("a group no proposal holds", () => {
  const inNoProposal = /trade group isn.t in any proposal: add the whole group to the working proposal before approving it/;

  it("group approval refuses it after every leg was rejected and reopened, and writes nothing", async () => {
    const { group, groupLegs } = await setup();
    for (const l of groupLegs) {
      store(m).rejectRecommendation(l.id);
      store(m).reopenRecommendation(l.id);
    }
    expect(groupLegs.some((l) => store(m).workingDraft.memberIds.includes(l.id))).toBe(false);
    const before = JSON.stringify(store(m).recommendations);
    const res = store(m).setTradeGroupApproval(group, true);
    expect(res.ok).toBe(false);
    expect(res.ok ? "" : res.reasons.join(" ")).toMatch(inNoProposal);
    expect(JSON.stringify(store(m).recommendations)).toBe(before);
  });

  async function approvedThenTakenOff() {
    const s = await setup();
    store(m).includeAllEligible(m.includeAllPlan(store(m)).ids);
    expect(store(m).setTradeGroupApproval(s.group, true).ok).toBe(true);
    for (const l of s.groupLegs) store(m).setDraftMember(l.id, false);
    expect(s.groupLegs.every((l) => byId(l.id).approvedByAdvisor && !store(m).workingDraft.memberIds.includes(l.id))).toBe(true);
    return s;
  }

  it("an approved group taken off the desk fails Trade groups approved whole", async () => {
    await approvedThenTakenOff();
    expect(failing().find((c) => c.code === "trade_groups_whole")?.detail).toMatch(inNoProposal);
  });

  it("Approve version's gate (buildSnapshot, used by Deliver) refuses it", async () => {
    await approvedThenTakenOff();
    const built = m.buildSnapshot(store(m), { now: T0, id: "ver_x" });
    expect(built.ok).toBe(false);
    expect(built.ok ? [] : built.failing).toContain("Trade groups approved whole");
  });

  it("the final-PDF route refuses it", async () => {
    await approvedThenTakenOff();
    const s = JSON.parse(JSON.stringify(store(m)));
    const state = { client: s.client, advisor: s.advisor, accounts: s.accounts, holdings: s.holdings, recommendations: s.recommendations, sections: s.proposal.sections, disclosures: s.disclosures, proposal: s.proposal, fxRates: s.fxRates, sourceDocuments: [], fxConfirmation: null, workingDraft: s.workingDraft, alternatives: s.alternatives };
    const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
    const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify({ state }) }), { params: Promise.resolve({ id: "p1" }) });
    expect(res.status).toBe(422);
    expect(((await res.json()) as { failing: string[] }).failing).toContain("Trade groups approved whole");
  });

  it("without membership data (no drafts given) the group is judged on the complete set alone", async () => {
    const { groupLegs } = await approvedThenTakenOff();
    const { issuedGroupProblems } = await import("@/engines/tradeGroupIntegrity");
    expect(issuedGroupProblems(store(m).recommendations)).toEqual([]);
    expect(issuedGroupProblems(store(m).recommendations, [])).toEqual([]);
    expect(issuedGroupProblems(store(m).recommendations, [store(m).workingDraft]).join(" ")).toMatch(inNoProposal);
    expect(groupLegs.length).toBeGreaterThan(1);
  });

  it("once the advisor adds the group back, readiness doesn't list the check", async () => {
    const { groupLegs } = await approvedThenTakenOff();
    for (const l of groupLegs) store(m).setDraftMember(l.id, true);
    expect(m.workspaceReadiness(store(m), T0).some((c) => c.code === "trade_groups_whole")).toBe(false);
  });
});

describe("membership applies to approved groups only", () => {
  it("a group only shown in the PDF, in no proposal, isn't newly blocked (an older workspace keeps working)", async () => {
    const { groupLegs } = await setup();
    const ids = new Set(groupLegs.map((l) => l.id));
    m.useAtlasStore.setState({
      recommendations: store(m).recommendations.map((r) => (ids.has(r.id) ? { ...r, includeInPdf: true, approvedByAdvisor: false } : r)),
      workingDraft: { ...store(m).workingDraft, memberIds: store(m).workingDraft.memberIds.filter((x) => !ids.has(x)) },
    });
    const { issuedGroupProblems } = await import("@/engines/tradeGroupIntegrity");
    expect(issuedGroupProblems(store(m).recommendations, [store(m).workingDraft, ...store(m).alternatives])).toEqual([]);
  });
});
