import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Recommendation } from "@/domain/types";
import { holding, load, runScripted, scripted, store, type M, type Prepared } from "../support/allocationFixture";
import { OKAFOR_ACC, VTI, okafor } from "../support/okaforFixture";

// Final usability task 3 (docs/roadmap/FINAL_USABILITY.md): one "Approve version" action. approveVersionPlan
// (src/engines/bulkApproval.ts) judges the active alternative's recommendations with the existing bulkApproval rule and
// runs the shared readiness on the workspace as it would be once they are approved; the store action re-reads the
// workspace when the advisor confirms and writes the approvals and the version together, or nothing. The fictional
// Okafor brokerage and IRA, desk targets 60 / 35 / 5, and the real-Claude run's two funded groups and six trades through
// the real agent loop with a scripted stand-in (no provider call). Fictional data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

const T0 = new Date("2026-12-16T12:00:00Z");
let m: M & Awaited<ReturnType<typeof loadAll>>;
async function loadAll() {
  return { ...(await load()), ...(await import("@/engines/bulkApproval")), ...(await import("@/engines/keepCurrent")), ...(await import("@/engines/recommendationAmounts")) };
}
let b: Awaited<ReturnType<typeof loadAll>>;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  b = await loadAll();
  m = b;
});
afterEach(() => {
  vi.useRealTimers();
  vi.doUnmock("@/engines/approvedSnapshot");
});

const IRA = "acc_okafor_ira";
const VXUS = "h_okafor_vxus";
const AGG = "h_okafor_agg";
const IRA_VTI = "h_ira_vti";
const IRA_VXUS = "h_ira_vxus";
const IRA_AGG = "h_ira_agg";
const STATEMENT = { valuationDate: "2026-11-30", valuationSource: { kind: "statement", asOf: "2026-11-30", confidence: "high", note: "From the fictional Okafor IRA statement" } };

function household() {
  okafor(m, (s) => {
    m.useAtlasStore.setState({
      accounts: [...s.accounts, { id: IRA, name: "Okafor Rollover IRA", type: "ira", baseCurrency: "USD", country: "US", asOf: "2026-11-30", createdAt: "2026-10-01T12:00:00Z", updatedAt: "2026-10-01T12:00:00Z" }] as never,
      holdings: [
        ...s.holdings,
        holding(IRA_VTI, "Vanguard Total Stock Market ETF", "equity", 272_460, { ...STATEMENT, identifier: { type: "ticker", value: "VTI" } }, IRA),
        holding(IRA_VXUS, "Vanguard Total Intl Stock ETF", "equity", 96_450, { ...STATEMENT, identifier: { type: "ticker", value: "VXUS" } }, IRA),
        holding(IRA_AGG, "iShares Core U.S. Aggregate Bond ETF", "fixed_income", 99_100, { ...STATEMENT, identifier: { type: "ticker", value: "AGG" } }, IRA),
        holding("h_ira_cash", "Cash & Money Market", "cash", 96_990, STATEMENT, IRA),
      ] as never,
    });
  });
  store(m).setDraftScope([OKAFOR_ACC, IRA]);
  for (const [c, pct] of Object.entries({ equity: 60, fixed_income: 35, cash: 5 })) store(m).setDraftTarget(c as never, pct);
}

const GROUPS = [
  {
    title: "Account 1: move equities into the bond fund",
    rationale: "Funded by the group's own sales.",
    legs: [
      { holding_id: VTI, change: "reduce", amount: 567_625 },
      { holding_id: VXUS, change: "reduce", amount: 41_250 },
      { holding_id: AGG, change: "increase", amount: 608_875 },
    ],
    evidence: ["client.objectives"],
  },
  {
    title: "Account 2: move equities into the bond fund",
    rationale: "Funded by the group's own sales and existing cash.",
    legs: [
      { holding_id: IRA_VTI, change: "reduce", amount: 272_460 },
      { holding_id: IRA_VXUS, change: "reduce", amount: 96_450 },
      { holding_id: IRA_AGG, change: "increase", amount: 369_872 },
    ],
    evidence: ["client.objectives"],
  },
];
const READ = { tools: [{ name: "get_portfolio_overview", input: {} }, { name: "get_scope_overview", input: {} }, { name: "get_client_evidence", input: {} }] };
const PROPOSE = {
  outcome: "propose_changes",
  headline: "Follow the advisor's 60 / 35 / 5 targets",
  rationale: "The reviewed brief doesn't contradict the advisor's target mix.",
  client_basis: [{ question: "objectives", supports: "Long-term growth with a moderate loss tolerance fits the target mix." }],
  proposed_weights: [
    { asset_class: "equity", pct: 60 },
    { asset_class: "fixed_income", pct: 35 },
    { asset_class: "cash", pct: 5 },
  ],
  alternative: { summary: "Keep more equity; not chosen because the targets reflect the reviewed brief." },
  groups: GROUPS,
};

/** Claude's decision through the real agent loop, then "Add to proposal" (the card adds the strategy and every selectable group). */
async function addedToProposal(): Promise<{ r: Prepared; legs: Recommendation[]; strategy: Recommendation }> {
  household();
  const r = await runScripted(m, scripted(m, [() => READ, () => ({ tools: [{ name: "propose_allocation", input: PROPOSE }] }), () => ({ text: "Decision returned." })]));
  const strategy = r.drafts.find((d) => d.id === r.allocation.strategyDraftId)!;
  const legs = r.drafts.filter((d) => r.allocation.groups.some((g) => g.legIds.includes(d.id)));
  expect(store(m).acceptAgentDrafts([strategy, ...legs], r.context)).toMatchObject({ ok: true });
  return { r, legs, strategy };
}
const byId = (id: string) => store(m).recommendations.find((r) => r.id === id)!;
/** The advisor chooses which explanations the client sees (the "Show in client proposal" control); approval never does. */
const show = (ids: string[]) => {
  for (const id of ids) store(m).upsertRecommendation({ ...byId(id), includeInPdf: true });
};

describe("approveVersionPlan: eligibility and the version gates together, changing nothing", () => {
  it("Okafor after Add to proposal: ok, with the strategy record and the run's six trades", async () => {
    const { legs, strategy } = await addedToProposal();
    expect(legs).toHaveLength(6);
    show([strategy.id]);
    const before = JSON.stringify(store(m));
    const plan = b.approveVersionPlan(store(m), T0);
    if (!plan.ok) throw new Error(plan.reasons.join(" | "));
    expect(plan.ids.sort()).toEqual([strategy.id, ...legs.map((l) => l.id)].sort());
    expect(plan.ids.filter((id) => legs.some((l) => l.id === id))).toHaveLength(6);
    // Pure: nothing approved, no version.
    expect(JSON.stringify(store(m))).toBe(before);
    expect(store(m).snapshots).toEqual([]);
  });

  it("an unfunded purchase in the proposal: refused with that reason, and nothing is approved", async () => {
    const { legs, strategy } = await addedToProposal();
    show([strategy.id]);
    // The advisor writes a purchase of AGG in the IRA with no sale or cash to fund it.
    const AGG_LEG = legs.find((l) => l.relatedHoldingId === IRA_AGG)!;
    store(m).upsertRecommendation({ ...AGG_LEG, id: "rec_unfunded_t3", title: "Buy more AGG (fictional, unfunded)", actionAmount: 900_000, allocationLeg: undefined, linked: undefined, origin: { kind: "advisor" } });
    store(m).setDraftMember("rec_unfunded_t3", true);
    const plan = b.approveVersionPlan(store(m), T0);
    expect(plan.ok).toBe(false);
    if (plan.ok) return;
    expect(plan.reasons).toEqual([expect.stringMatching(/^Proposed trades are funded: Okafor Rollover IRA short /)]);
    expect(store(m).recommendations.filter((r) => r.approvedByAdvisor)).toEqual([]);
    const done = store(m).approveRecommendationsAndVersion("Fictional.");
    expect(done.ok).toBe(false);
    expect(store(m).recommendations.filter((r) => r.approvedByAdvisor)).toEqual([]);
    expect(store(m).snapshots).toEqual([]);
  });

  it("one recommendation saved without an amount: refused with bulkApproval's reason, every other record left pending", async () => {
    const { legs, strategy } = await addedToProposal();
    show([strategy.id]);
    store(m).upsertRecommendation({ ...legs[0], id: "rec_sizeless_t3", title: "Trim VTI (fictional, no amount)", type: "reduce", actionAmount: undefined, proposedValue: undefined, allocationLeg: undefined, linked: undefined, origin: { kind: "advisor" } });
    store(m).setDraftMember("rec_sizeless_t3", true);
    expect(m.needsIntentRestatement(byId("rec_sizeless_t3"))).toBe(true);
    const plan = b.approveVersionPlan(store(m), T0);
    expect(plan).toEqual({ ok: false, reasons: [expect.stringMatching(/“Trim VTI \(fictional, no amount\)” needs an explicit amount/)] });
    expect(store(m).approveRecommendationsAndVersion().ok).toBe(false);
    expect(store(m).recommendations.filter((r) => r.approvedByAdvisor)).toEqual([]);
    expect(store(m).snapshots).toEqual([]);
  });
});

describe("the store action: one transaction, revalidated when confirmed", () => {
  it("approves every eligible record and creates version 1 in one write; excluded prose stays excluded", async () => {
    const { legs, strategy } = await addedToProposal();
    show([strategy.id]);
    const writes = vi.fn();
    const unsubscribe = m.useAtlasStore.subscribe(writes);
    const done = store(m).approveRecommendationsAndVersion("Fictional first version.");
    unsubscribe();
    if (!done.ok) throw new Error(done.reasons.join(" | "));
    expect(writes).toHaveBeenCalledTimes(1);
    expect(done.snapshot.version).toBe(1);
    expect(store(m).snapshots.map((s) => s.version)).toEqual([1]);
    for (const id of [strategy.id, ...legs.map((l) => l.id)]) expect(byId(id)).toMatchObject({ approvedByAdvisor: true, status: "approved" });
    // The advisor left the trades' prose out of the client proposal: approving the version never puts it in.
    for (const l of legs) expect(byId(l.id).includeInPdf).toBe(false);
    expect(byId(strategy.id).includeInPdf).toBe(true);
    expect(done.snapshot.inputs.recommendations.filter((r) => r.includeInPdf).map((r) => r.id)).toEqual([strategy.id]);
  });

  it("with no explanation shown to the client the shared readiness refuses, and says so; nothing changes", async () => {
    await addedToProposal();
    const before = JSON.stringify(store(m).recommendations);
    const done = store(m).approveRecommendationsAndVersion();
    expect(done.ok).toBe(false);
    if (!done.ok) expect(done.reasons.join(" ")).toMatch(/At least one approved recommendation included in PDF/);
    expect(JSON.stringify(store(m).recommendations)).toBe(before);
    expect(store(m).snapshots).toEqual([]);
  });

  it("revalidation: a record made ineligible after the dialog opened (another tab) refuses the whole set", async () => {
    const { legs, strategy } = await addedToProposal();
    show([strategy.id]);
    // The dialog opens on a plan that passes.
    expect(b.approveVersionPlan(store(m), T0).ok).toBe(true);
    // Before the advisor confirms, the client's restrictions change: the IRA's AGG purchase is now refused.
    store(m).setDiscoveryAnswer("restrictedInvestments", { securities: ["iShares Core U.S. Aggregate Bond ETF"] });
    store(m).recordDiscoveryReview();
    const done = store(m).approveRecommendationsAndVersion();
    expect(done.ok).toBe(false);
    expect(store(m).recommendations.filter((r) => r.approvedByAdvisor)).toEqual([]);
    expect(store(m).snapshots).toEqual([]);
    void legs;
  });

  it("atomic: a version gate that refuses, or an error, after the plan passes leaves no approval and no version", async () => {
    await addedToProposal();
    show([store(m).recommendations.find((r) => r.allocationStrategy)!.id]);
    const before = JSON.stringify(store(m));
    // The plan passes; the version gate itself then refuses (simulated), and then throws.
    vi.resetModules();
    vi.doMock("@/engines/approvedSnapshot", async (orig) => ({ ...(await orig<typeof import("@/engines/approvedSnapshot")>()), buildSnapshot: () => ({ ok: false, failing: ["Simulated gate"] }) }));
    const refusing = await loadAll();
    refusing.useAtlasStore.setState(JSON.parse(before));
    const r1 = refusing.useAtlasStore.getState().approveRecommendationsAndVersion();
    expect(r1).toEqual({ ok: false, reasons: ["Simulated gate"] });
    expect(JSON.stringify(refusing.useAtlasStore.getState().recommendations)).toBe(JSON.stringify(JSON.parse(before).recommendations));
    expect(refusing.useAtlasStore.getState().snapshots).toEqual([]);

    vi.resetModules();
    vi.doMock("@/engines/approvedSnapshot", async (orig) => ({
      ...(await orig<typeof import("@/engines/approvedSnapshot")>()),
      buildSnapshot: () => {
        throw new Error("Simulated failure mid-way");
      },
    }));
    const throwing = await loadAll();
    throwing.useAtlasStore.setState(JSON.parse(before));
    expect(() => throwing.useAtlasStore.getState().approveRecommendationsAndVersion()).toThrow(/mid-way/);
    expect(throwing.useAtlasStore.getState().recommendations.filter((r) => r.approvedByAdvisor)).toEqual([]);
    expect(throwing.useAtlasStore.getState().snapshots).toEqual([]);
  });

  it("an earlier version and a Keep current stay exactly as they were; a version that already matches isn't approved again", async () => {
    const { strategy } = await addedToProposal();
    show([strategy.id]);
    const v1 = store(m).approveRecommendationsAndVersion("Fictional first version.");
    if (!v1.ok) throw new Error(v1.reasons.join(" | "));
    const frozen = JSON.stringify(store(m).snapshots[0]);
    const again = b.approveVersionPlan(store(m), T0);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.reasons.join(" ")).toMatch(/Version 1 already matches/);
    expect(store(m).approveRecommendationsAndVersion().ok).toBe(false);
    expect(store(m).snapshots).toHaveLength(1);
    expect(JSON.stringify(store(m).snapshots[0])).toBe(frozen);
    // A Keep current outside the active alternative is never touched.
    const keep: Recommendation = { ...m.keepCurrentDraft(m.newRecommendation("USD")), id: "rec_keep_t3", rationale: "", origin: { kind: "advisor" } };
    m.useAtlasStore.setState({ recommendations: [...store(m).recommendations, keep] });
    const plan = b.approveVersionPlan(store(m), T0);
    expect(plan.ok).toBe(false);
    expect(byId("rec_keep_t3")).toEqual(keep);
    expect(JSON.stringify(store(m).snapshots[0])).toBe(frozen);
  });

  it("an unreasoned Keep current in the alternative refuses with the card's reason", async () => {
    const { strategy } = await addedToProposal();
    show([strategy.id]);
    const keep: Recommendation = { ...m.keepCurrentDraft(m.newRecommendation("USD")), id: "rec_keep_t3b", rationale: "", origin: { kind: "advisor" } };
    m.useAtlasStore.setState({ recommendations: [...store(m).recommendations, keep] });
    store(m).setDraftMember(keep.id, true);
    const plan = b.approveVersionPlan(store(m), T0);
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.reasons).toContainEqual(expect.stringMatching(/needs the reason for keeping the current holdings/));
    expect(store(m).recommendations.filter((r) => r.approvedByAdvisor)).toEqual([]);
  });
});

describe("fix round 1: approval never puts prose in the client proposal, and confirms what the advisor saw", () => {
  it("approveAllRecommendations approves but leaves 'Show in client proposal' exactly as stored", async () => {
    const { legs, strategy } = await addedToProposal();
    show([strategy.id]);
    expect(store(m).approveAllRecommendations([strategy.id, ...legs.map((l) => l.id)])).toBe(7);
    for (const l of legs) expect(byId(l.id)).toMatchObject({ approvedByAdvisor: true, status: "approved", includeInPdf: false });
    expect(byId(strategy.id)).toMatchObject({ approvedByAdvisor: true, includeInPdf: true });
  });

  it("the pending set changed after the dialog showed it: refused with a plain message, nothing written", async () => {
    const { legs, strategy } = await addedToProposal();
    show([strategy.id]);
    const shown = [strategy.id, ...legs.map((l) => l.id)];
    // Another tab adds a recommendation to the alternative before the advisor confirms.
    store(m).upsertRecommendation({ ...m.newRecommendation("USD"), id: "rec_late_t3", title: "Review the IRA beneficiary (fictional)", type: "custom", rationale: "Fictional.", origin: { kind: "advisor" } });
    store(m).setDraftMember("rec_late_t3", true);
    const before = JSON.stringify(store(m));
    const done = store(m).approveRecommendationsAndVersion("Fictional.", shown);
    expect(done).toEqual({ ok: false, reasons: [expect.stringMatching(/^The list changed after you opened this\. Nothing was approved: review the updated list and approve again\.$/)] });
    expect(JSON.stringify(store(m))).toBe(before);
    // A record approved meanwhile on its row also changes the set.
    m.useAtlasStore.setState(JSON.parse(before));
    store(m).setDraftMember("rec_late_t3", false);
    store(m).upsertRecommendation({ ...byId(legs[0].id), approvedByAdvisor: true, status: "approved" });
    expect(store(m).approveRecommendationsAndVersion(undefined, shown).ok).toBe(false);
    expect(store(m).snapshots).toEqual([]);
    // The same set as shown (order aside) goes through.
    const ok = store(m).approveRecommendationsAndVersion(undefined, shown.filter((id) => id !== legs[0].id).reverse());
    if (!ok.ok) throw new Error(ok.reasons.join(" | "));
    expect(ok.snapshot.version).toBe(1);
  });

  it("the dialog's confirm shows a thrown error as a reason (nothing written) instead of staying silent", async () => {
    const { confirmApproval } = await import("@/components/recommendations/ApproveVersion");
    const thrown = confirmApproval(() => {
      throw new Error("Storage is full");
    }, "", []);
    expect(thrown).toEqual({ ok: false, reasons: ["The version couldn't be approved: Storage is full. Nothing was approved."] });
    const refused = confirmApproval(() => ({ ok: false, reasons: ["Simulated gate"] }), "", []);
    expect(refused).toEqual({ ok: false, reasons: ["Simulated gate"] });
    const passed = { ok: true as const, approved: ["a"], snapshot: { version: 2 } as never };
    const calls: unknown[] = [];
    expect(confirmApproval((...a) => (calls.push(a), passed), "note", ["a"])).toBe(passed);
    expect(calls).toEqual([["note", ["a"]]]);
  });
});
