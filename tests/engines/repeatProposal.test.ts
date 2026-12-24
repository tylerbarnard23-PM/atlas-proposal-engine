import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApprovedSnapshot, Recommendation } from "@/domain/types";
import { load, snapshotOf, store, type M } from "../support/allocationFixture";
import { addToProposal, decide, household, VXUS } from "../support/okaforTwoAccounts";

vi.mock("puppeteer-core", async () => (await import("../support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("../support/fakeChromium")).chromiumPathModule);
vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

// docs/roadmap/REPEAT_PROPOSALS.md: the real Claude.ai acceptance on 23 December 2026 restored a fictional Okafor
// workspace that already held an issued version 1, and Claude's new proposal from current holdings was added to version
// 1's approved actions. Taking those off the working proposal left them approved, so Approve version 2 still counted
// them. One proposal scope from preview to final PDF, and an explicit Start a new proposal. Fictional data only.

const T0 = new Date("2026-12-16T12:00:00Z");
let m: M & Awaited<ReturnType<typeof extra>>;
async function extra() {
  return { ...(await import("@/engines/bulkApproval")), ...(await import("@/engines/complianceEngine")), ...(await import("@/engines/shareChecks")), ...(await import("@/engines/tradeGroupIntegrity")) };
}
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  m = { ...(await load()), ...(await extra()) };
});
afterEach(() => vi.useRealTimers());

const byId = (id: string) => store(m).recommendations.find((r) => r.id === id)!;
const show = (id: string) => store(m).upsertRecommendation({ ...byId(id), includeInPdf: true });
/** The desk's preview of the working proposal: its asset-class weights, to one decimal. */
function preview() {
  const s = store(m);
  const d = m.evaluateDesk({ holdings: m.normalizeHoldings(s.holdings, s.fxRates, "USD"), accounts: s.accounts, recommendations: s.recommendations, draft: s.workingDraft, fx: { reportingCurrency: "USD", rates: s.fxRates }, view: "draft" });
  return Object.fromEntries(d.rows.map((r) => [r.assetClass, Math.round((r.proposedPct ?? 0) * 10) / 10]));
}
/** Version 1: Claude's two groups, added to the proposal, the strategy shown to the client, approved together. */
async function versionOne(): Promise<{ v1: ApprovedSnapshot; ids: string[] }> {
  household(m);
  const r = await decide(m);
  const { legs, strategy, result } = addToProposal(m, r);
  expect(result).toMatchObject({ ok: true });
  show(strategy.id);
  const done = store(m).approveRecommendationsAndVersion("Fictional first version.");
  if (!done.ok) throw new Error(done.reasons.join(" | "));
  return { v1: done.snapshot, ids: [strategy.id, ...legs.map((l) => l.id)] };
}
/** Claude's next decision from the workspace as it is, added to the proposal, its strategy shown. */
async function nextDecision() {
  const r = await decide(m);
  const added = addToProposal(m, r);
  expect(added.result).toMatchObject({ ok: true });
  show(added.strategy.id);
  return { r, ...added };
}
const frozen = () => JSON.stringify(store(m).snapshots);

describe("fresh proposal", () => {
  it("version 1 holds Claude's run and previews the targets", async () => {
    const { v1, ids } = await versionOne();
    expect(v1.version).toBe(1);
    expect(v1.inputs.recommendations.map((r) => r.id).sort()).toEqual([...ids].sort());
    expect(preview()).toEqual({ equity: 59.8, fixed_income: 35.4, cash: 4.8 });
  });
});

describe("repeat proposal: Start a new proposal", () => {
  it("sets version 1 aside from the working proposal without touching the version, the holdings or the targets", async () => {
    const { ids } = await versionOne();
    const before = { snapshots: frozen(), holdings: JSON.stringify(store(m).holdings), scope: store(m).workingDraft.scopeAccountIds, targets: store(m).workingDraft.targets, history: JSON.stringify(store(m).pdfHistory) };
    const out = store(m).startNewProposal();
    expect(out).toEqual({ ok: true, setAside: ids.length, version: 1 });
    expect(store(m).workingDraft.memberIds).toEqual([]);
    for (const id of ids) expect(byId(id)).toMatchObject({ approvedByAdvisor: false, includeInPdf: false, status: "draft" });
    expect(frozen()).toBe(before.snapshots);
    expect(JSON.stringify(store(m).holdings)).toBe(before.holdings);
    expect(JSON.stringify(store(m).pdfHistory)).toBe(before.history);
    expect(store(m).workingDraft.scopeAccountIds).toEqual(before.scope);
    expect(store(m).workingDraft.targets).toEqual(before.targets);
    // Nothing is approved, and the desk previews the current recorded holdings.
    expect(store(m).recommendations.filter((r) => r.approvedByAdvisor)).toEqual([]);
    expect(preview()).toEqual({ equity: 84.1, fixed_income: 11.1, cash: 4.8 });
    // Again, with nothing from a version left in the proposal: nothing changes.
    const again = JSON.stringify(store(m).recommendations);
    expect(store(m).startNewProposal()).toEqual({ ok: false, reason: expect.stringMatching(/nothing from an approved version/i) });
    expect(JSON.stringify(store(m).recommendations)).toBe(again);
  });

  it("is refused before any version is approved, and changes nothing", async () => {
    household(m);
    const r = await decide(m);
    addToProposal(m, r);
    const before = JSON.stringify(store(m));
    expect(store(m).startNewProposal()).toEqual({ ok: false, reason: expect.stringMatching(/no approved version/i) });
    expect(JSON.stringify(store(m))).toBe(before);
  });

  it("keeps work that isn't in a version: a new decision already in the proposal stays", async () => {
    const { ids } = await versionOne();
    // The production order: Claude's next decision arrives first (built on version 1), then the advisor starts anew.
    store(m).startNewProposal();
    const { strategy, legs } = await nextDecision();
    const kept = [strategy.id, ...legs.map((l) => l.id)];
    expect(store(m).startNewProposal()).toMatchObject({ ok: false });
    expect(store(m).workingDraft.memberIds.sort()).toEqual([...kept].sort());
    for (const id of ids) expect(store(m).workingDraft.memberIds).not.toContain(id);
  });

  it("Claude's next decision previews the targets, and version 2 holds only it; version 1 is byte-identical and still issues", async () => {
    const { v1, ids } = await versionOne();
    const v1Json = JSON.stringify(v1);
    store(m).startNewProposal();
    const { r, strategy, legs } = await nextDecision();
    // Stratovell evaluated the groups on the current recorded holdings, not on version 1's actions.
    expect(r.allocation.groups.map((g) => g.legIds.length)).toEqual([3, 3]);
    expect(preview()).toEqual({ equity: 59.8, fixed_income: 35.4, cash: 4.8 });
    const plan = m.approveVersionPlan(store(m), T0);
    if (!plan.ok) throw new Error(plan.reasons.join(" | "));
    const v2 = store(m).approveRecommendationsAndVersion("Fictional second version.");
    if (!v2.ok) throw new Error(v2.reasons.join(" | "));
    expect(v2.snapshot.version).toBe(2);
    expect(v2.snapshot.inputs.recommendations.map((x) => x.id).sort()).toEqual([strategy.id, ...legs.map((l) => l.id)].sort());
    for (const id of ids) expect(v2.snapshot.inputs.recommendations.map((x) => x.id)).not.toContain(id);
    // The approved result is the previewed one.
    const equity = v2.snapshot.results.proposed.byClass.find((c) => c.assetClass === "equity")!.value / v2.snapshot.results.proposed.total!;
    expect(Math.round(equity * 1000) / 10).toBe(59.8);
    expect(JSON.stringify(store(m).snapshots[0])).toBe(v1Json);
    expect(store(m).snapshots[0].fingerprint).toBe(v1.fingerprint);
    expect(m.readinessOk(m.snapshotReadiness(store(m).snapshots[0], T0))).toBe(true);
    expect(m.finalIssuanceBlockers(store(m).snapshots[0], T0)).toEqual([]);
  });

  it("a decision Claude made before the new proposal is refused when added afterwards (stale)", async () => {
    await versionOne();
    const r = await decide(m);
    store(m).startNewProposal();
    const { result } = addToProposal(m, r);
    expect(result).toMatchObject({ ok: false });
  });
});

describe("the production state: version 1's trades taken off the proposal but still approved", () => {
  async function productionState() {
    const out = await versionOne();
    for (const id of out.ids) store(m).setDraftMember(id, false);
    const next = await nextDecision();
    return { ...out, next };
  }

  it("Approve version gives one reason, naming the version and the recovery, never a rejected trade", async () => {
    await productionState();
    const plan = m.approveVersionPlan(store(m), T0);
    expect(plan.ok).toBe(false);
    if (plan.ok) return;
    expect(plan.reasons).toHaveLength(1);
    expect(plan.reasons[0]).toMatch(/^Approved recommendations are all in the proposal: 7 approved recommendations from version 1 aren.t in any proposal\./);
    expect(plan.reasons[0]).toMatch(/Prepare the next proposal/);
    expect(plan.reasons[0]).not.toMatch(/reject/i);
    // And nothing was approved or versioned.
    expect(store(m).snapshots).toHaveLength(1);
  });

  it("the workspace final PDF is refused for the same reason, and version 1 still issues", async () => {
    const { v1 } = await productionState();
    const s = store(m);
    const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
    const post = async (body: object) => {
      const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "p1" }) });
      return { status: res.status, ...(res.status === 200 ? {} : ((await res.json()) as { failing?: string[] })) };
    };
    const live = await post({ state: { client: s.client, advisor: s.advisor, accounts: s.accounts, holdings: s.holdings, recommendations: s.recommendations, sections: s.proposal.sections, disclosures: s.disclosures.filter((d) => s.proposal.disclosureIds.includes(d.id)), proposal: s.proposal, fxRates: s.fxRates, sourceDocuments: [], fxConfirmation: null, workingDraft: s.workingDraft, alternatives: s.alternatives }, timeZone: "UTC" });
    // Sent no versions, the route can't name one; it still refuses, because version 1's groups are approved outside
    // every proposal.
    expect(live.status).toBe(422);
    expect(live.failing).toContain("Trade groups approved whole");
    // Sent the versions' membership, the route names the same reason as the browser.
    const named = await post({ state: { client: s.client, advisor: s.advisor, accounts: s.accounts, holdings: s.holdings, recommendations: s.recommendations, sections: s.proposal.sections, disclosures: s.disclosures.filter((d) => s.proposal.disclosureIds.includes(d.id)), proposal: s.proposal, fxRates: s.fxRates, sourceDocuments: [], fxConfirmation: null, workingDraft: s.workingDraft, alternatives: s.alternatives, versions: s.snapshots }, timeZone: "UTC" });
    expect(named.status).toBe(422);
    expect(named.failing).toContain("Approved recommendations are all in the proposal");
    expect((await post({ snapshot: v1, timeZone: "UTC" })).status).toBe(200);
  });

  it("Codex P2 on 487fa18: an ungrouped version action left out of the proposal also refuses the workspace final PDF", async () => {
    household(m);
    const r = await decide(m);
    const { legs, strategy } = addToProposal(m, r);
    show(strategy.id);
    // An advisor-authored trade in no trade group, in version 1 with Claude's groups.
    const partial = legs.find((l) => l.relatedHoldingId === VXUS)!;
    const { allocationLeg: _leg, linked: _linked, proposedValue: _target, ...plain } = partial;
    const manual: Recommendation = { ...plain, id: "rec_okafor_manual_trim", title: "Advisor trim", actionAmount: 1000, actionAmountUnit: "amount", approvedByAdvisor: false };
    store(m).upsertRecommendation(manual);
    store(m).setDraftMember(manual.id, true);
    const v1 = store(m).approveRecommendationsAndVersion("Fictional first version.");
    if (!v1.ok) throw new Error(v1.reasons.join(" | "));
    // Only the ungrouped trade is taken off the proposal; it stays approved. Its groups stay whole, so no group check sees it.
    store(m).setDraftMember(manual.id, false);
    const s = store(m);
    expect(m.readinessOk(m.evaluateWorkspaceReadiness({ ...s, drafts: [s.workingDraft, ...s.alternatives], versions: s.snapshots, now: T0 } as never))).toBe(false);
    const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
    const res = await POST(
      new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", {
        method: "POST",
        body: JSON.stringify({ state: { client: s.client, advisor: s.advisor, accounts: s.accounts, holdings: s.holdings, recommendations: s.recommendations, sections: s.proposal.sections, disclosures: s.disclosures.filter((d) => s.proposal.disclosureIds.includes(d.id)), proposal: s.proposal, fxRates: s.fxRates, sourceDocuments: [], fxConfirmation: null, workingDraft: s.workingDraft, alternatives: s.alternatives, versions: s.snapshots }, timeZone: "UTC" }),
      }),
      { params: Promise.resolve({ id: "p1" }) }
    );
    expect(res.status).toBe(422);
    expect(((await res.json()) as { failing: string[] }).failing).toContain("Approved recommendations are all in the proposal");
  });

  it("a final client document needs an approved version: a workspace final without versions is refused, drafts and versions still issue", async () => {
    household(m);
    const r = await decide(m);
    const { legs, strategy } = addToProposal(m, r);
    show(strategy.id);
    const partial = legs.find((l) => l.relatedHoldingId === VXUS)!;
    const { allocationLeg: _leg, linked: _linked, proposedValue: _target, ...plain } = partial;
    store(m).upsertRecommendation({ ...plain, id: "rec_okafor_manual_trim", title: "Advisor trim", actionAmount: 1000, actionAmountUnit: "amount", approvedByAdvisor: false });
    store(m).setDraftMember("rec_okafor_manual_trim", true);
    const v1 = store(m).approveRecommendationsAndVersion("Fictional first version.");
    if (!v1.ok) throw new Error(v1.reasons.join(" | "));
    store(m).setDraftMember("rec_okafor_manual_trim", false);
    const s = store(m);
    const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
    const post = (variant: string, body: object, document?: string) =>
      POST(new Request(`http://localhost/api/proposals/p1/generate-pdf?variant=${variant}${document ? `&document=${document}` : ""}`, { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "p1" }) });
    const state = { client: s.client, advisor: s.advisor, accounts: s.accounts, holdings: s.holdings, recommendations: s.recommendations, sections: s.proposal.sections, disclosures: s.disclosures.filter((d) => s.proposal.disclosureIds.includes(d.id)), proposal: s.proposal, fxRates: s.fxRates, sourceDocuments: [], fxConfirmation: null, workingDraft: s.workingDraft, alternatives: s.alternatives };
    // The omission: no versions sent. A final client document is never made from the live workspace.
    const omitted = await post("final", { state, timeZone: "UTC" });
    expect(omitted.status).toBe(400);
    expect(((await omitted.json()) as { error: string }).error).toMatch(/approved version/);
    // Workspace drafts, the version's client proposal and advisor record, and its draft copy are unchanged.
    expect((await post("draft", { state, timeZone: "UTC" })).status).toBe(200);
    expect((await post("final", { snapshot: v1.snapshot, timeZone: "UTC" })).status).toBe(200);
    expect((await post("final", { snapshot: v1.snapshot, timeZone: "UTC" }, "advisor_record")).status).toBe(200);
    expect((await post("draft", { snapshot: v1.snapshot, timeZone: "UTC" })).status).toBe(200);
    expect(store(m).snapshots[0].fingerprint).toBe(v1.snapshot.fingerprint);
  });

  it("Start a new proposal clears it: version 2 holds only the new decision", async () => {
    const { ids, next } = await productionState();
    expect(store(m).startNewProposal()).toEqual({ ok: true, setAside: ids.length, version: 1 });
    const v2 = store(m).approveRecommendationsAndVersion("Fictional second version.");
    if (!v2.ok) throw new Error(v2.reasons.join(" | "));
    expect(v2.snapshot.inputs.recommendations.map((x) => x.id).sort()).toEqual([next.strategy.id, ...next.legs.map((l) => l.id)].sort());
  });
});

describe("repeat proposal after a backup restore (the production workspace)", () => {
  it("an issued version 1 exported and restored: Start a new proposal and version 2, version 1 unchanged", async () => {
    const { v1 } = await versionOne();
    const ids = m.DISCLOSURE_LIBRARY.map((d) => d.id);
    const exported = m.exportBackup(store(m) as never, T0, { disclosureIds: ids });
    if (!exported.ok) throw new Error(exported.errors.join("; "));
    store(m).startNewClient();
    const parsed = m.parseBackup(exported.text, { disclosureIds: ids });
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    expect(await store(m).restoreWorkspace(m.restoredState(parsed.backup, { advisor: store(m).advisor, disclosures: store(m).disclosures }, { replaceFirm: true }))).toEqual({ ok: true });
    expect(store(m).snapshots[0].fingerprint).toBe(v1.fingerprint);
    expect(store(m).startNewProposal()).toMatchObject({ ok: true, version: 1 });
    await nextDecision();
    expect(preview()).toEqual({ equity: 59.8, fixed_income: 35.4, cash: 4.8 });
    const v2 = store(m).approveRecommendationsAndVersion();
    if (!v2.ok) throw new Error(v2.reasons.join(" | "));
    expect(store(m).snapshots[0].fingerprint).toBe(v1.fingerprint);
    expect(m.finalIssuanceBlockers(store(m).snapshots[0], T0)).toEqual([]);
  });
});

describe("safeguards kept", () => {
  it("a genuinely incomplete group (a rejected trade) still blocks, with the rejected-trade advice, once per cause", async () => {
    household(m);
    const r = await decide(m);
    const { legs } = addToProposal(m, r);
    // Two legs of different groups written as approved while a leg of each is rejected (as an older backup can hold).
    const [a, b] = [legs[0], legs[3]];
    const forced = store(m).recommendations.map((x): Recommendation =>
      x.id === a.id || x.id === b.id ? { ...x, status: "excluded", rejectionReason: "Fictional." } : legs.some((l) => l.id === x.id) ? { ...x, approvedByAdvisor: true, status: "approved" } : x
    );
    const problems = m.issuedGroupProblems(forced, [store(m).workingDraft]);
    expect(problems).toHaveLength(2);
    const check = m.evaluateWorkspaceReadiness({ ...store(m), recommendations: forced, drafts: [store(m).workingDraft], now: T0 } as never).find((c) => c.code === "trade_groups_whole")!;
    expect(check.passed).toBe(false);
    expect(check.detail).toMatch(/reopen the rejected trade/);
  });

  it("identical group problems are reported once, with how many groups", () => {
    const leg = (id: string, g: string): Recommendation => ({ id, title: `Fictional ${id}`, type: "reduce", currency: "USD", rationale: "", priority: "medium", status: "approved", includeInPdf: false, approvedByAdvisor: true, linked: { groupId: g, legs: 3 }, createdAt: "", updatedAt: "" });
    const recs = [leg("a1", "g1"), leg("a2", "g1"), leg("b1", "g2"), leg("b2", "g2")];
    const draft = { ...store(m).workingDraft, memberIds: recs.map((x) => x.id) };
    expect(m.issuedGroupProblems(recs, [draft])).toEqual(["2 trade groups have 2 of their 3 trades: the others were deleted. Reject or delete the rest of each group."]);
  });

  it("approvals in one other alternative still pass; approvals in two alternatives still fail; without draft or version data the scope check is skipped", async () => {
    const { ids } = await versionOne();
    const scope = (drafts?: unknown[]) => m.evaluateWorkspaceReadiness({ ...store(m), now: T0, versions: store(m).snapshots, ...(drafts ? { drafts } : {}) } as never);
    const pass = (code: string, drafts?: unknown[]) => scope(drafts).find((c) => c.code === code)?.passed ?? true;
    const reviewed = { ...store(m).workingDraft, id: "draft_b", name: "Alternative B" };
    const empty = { ...store(m).workingDraft, memberIds: [] };
    expect(pass("approved_in_proposal", [empty, reviewed])).toBe(true);
    const split = [
      { ...reviewed, memberIds: ids.slice(0, 1) },
      { ...empty, id: "draft_c", name: "Alternative C", memberIds: ids.slice(1) },
    ];
    expect(pass("approved_alternative", split)).toBe(false);
    expect(pass("approved_in_proposal", [empty])).toBe(false);
    expect(scope(undefined).some((c) => c.code === "approved_in_proposal")).toBe(false);
    expect(m.evaluateWorkspaceReadiness({ ...store(m), now: T0, drafts: [empty] } as never).some((c) => c.code === "approved_in_proposal")).toBe(false);
  });

  it("an approval no version froze, outside every draft, is treated as before (no new check)", async () => {
    household(m);
    const r = await decide(m);
    const { legs } = addToProposal(m, r);
    // A one-off record approved on its row without joining the desk: not a version's action.
    const loose: Recommendation = { ...legs[0], id: "rec_loose", linked: undefined, allocationLeg: undefined, approvedByAdvisor: true, status: "approved" };
    const recs = [...store(m).recommendations, loose];
    const checks = m.evaluateWorkspaceReadiness({ ...store(m), recommendations: recs, drafts: [store(m).workingDraft], versions: store(m).snapshots, now: T0 } as never);
    expect(checks.some((c) => c.code === "approved_in_proposal")).toBe(false);
  });

  it("an approved version's own readiness (historical reprint) is unaffected", async () => {
    const { v1 } = await versionOne();
    expect(m.snapshotReadiness(v1, T0).find((c) => c.code === "approved_in_proposal")?.passed ?? true).toBe(true);
  });
});

describe("Claude's share says what the proposal already holds", () => {
  const scopeOverview = () => JSON.parse(m.executeTool(new m.CopilotContext(snapshotOf(m) as never, T0), "get_scope_overview", {}).content);

  it("before: version 1's actions are named as already in the proposal; after Start a new proposal: current recorded holdings", async () => {
    await versionOne();
    expect(scopeOverview().proposal_baseline).toMatch(/7 actions already in this proposal \(7 approved\)/);
    store(m).startNewProposal();
    expect(scopeOverview().proposal_baseline).toMatch(/^Current recorded holdings; no actions are in this proposal yet/);
  });

  it("the share checks suggest starting a new proposal while a version's actions are in it", async () => {
    await versionOne();
    const item = () => m.shareChecks(store(m) as never, { now: T0 }).find((c) => c.id === "new_proposal");
    expect(item()).toMatchObject({ level: "optional", fix: { kind: "new_proposal" } });
    expect(item()!.title).toMatch(/version 1/);
    store(m).startNewProposal();
    expect(item()).toBeUndefined();
  });
});
