import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import type { ApprovedSnapshot } from "@/domain/types";
import { load, store, type M } from "../support/allocationFixture";
import { addToProposal, decide, household } from "../support/okaforTwoAccounts";

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

// FINAL_UI_UX_POLISH_PLAN.md, PR 2 (8a, 8l, 8m): recommendation review around one clear next action. The approval takes
// up the include step in the same write, the dialog shows the preview's own figures, reject and reopen are one click on
// the card, and two messages say the step that is really next. No gate, calculation or stored field changes. The
// fictional Okafor brokerage and IRA with desk targets 60 / 35 / 5, and Claude's two funded groups through the real
// agent loop with a scripted stand-in (no provider call). Fictional data only.

const T0 = new Date("2026-12-16T12:00:00Z");
async function extra() {
  return {
    ...(await import("@/engines/bulkApproval")),
    ...(await import("@/engines/approvedSnapshot")),
    ...(await import("@/engines/complianceEngine")),
    ...(await import("@/engines/readinessTasks")),
    ...(await import("@/engines/keepOrMove")),
    ...(await import("react-dom/server")),
    ...(await import("@/components/recommendations/KeepOrMovePanel")),
    ...(await import("@/components/recommendations/ApproveVersion")),
  };
}
let m: M & Awaited<ReturnType<typeof extra>>;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  m = { ...(await load()), ...(await extra()) };
});
afterEach(() => vi.useRealTimers());

const byId = (id: string) => store(m).recommendations.find((r) => r.id === id)!;
/** Claude's decision added to the proposal and nothing shown in the client proposal yet: the Okafor v2 starting point. */
async function claudeDraftAdded() {
  household(m);
  const r = await decide(m);
  const added = addToProposal(m, r);
  expect(added.result).toMatchObject({ ok: true });
  return { ...added, ids: [added.strategy.id, ...added.legs.map((l) => l.id)] };
}
const pendingIds = () => store(m).workingDraft.memberIds.filter((id) => !byId(id).approvedByAdvisor);
const keepOrMove = () => {
  const s = store(m);
  return m.compareKeepAndMove({ holdings: m.normalizeHoldings(s.holdings, s.fxRates, "USD"), accounts: s.accounts, recommendations: s.recommendations, draft: s.workingDraft, fx: { reportingCurrency: "USD", rates: s.fxRates } });
};
const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
/** The rows of one side as read (asset class, weight, model), from markup that marks them with data-testid `${id}-row`. */
const rows = (html: string, id: string) => [...html.matchAll(new RegExp(`<tr[^>]*data-testid="${id}-row"[^>]*>(.*?)</tr>`, "g"))].map((x) => text(x[1]));

describe("8l: approving takes up the include step in the same write", () => {
  it("with nothing shown yet, approval is refused alone, and passes with the eligible explanations included", async () => {
    const { ids } = await claudeDraftAdded();
    const alone = m.approveVersionPlan(store(m), T0);
    expect(alone).toMatchObject({ ok: false });
    const include = m.includeAllPlan(store(m)).ids;
    expect(include.length).toBeGreaterThan(0);
    const plan = m.approveVersionPlan(store(m), T0, { include });
    expect(plan).toMatchObject({ ok: true });
    if (!plan.ok) return;
    for (const id of include) expect(plan.recommendations.find((r) => r.id === id)).toMatchObject({ includeInPdf: true, approvedByAdvisor: true });
    expect(plan.ids.sort()).toEqual([...ids].sort());
  });

  it("the store writes the include, the approvals and the version together", async () => {
    const { ids } = await claudeDraftAdded();
    const include = m.includeAllPlan(store(m)).ids;
    const done = store(m).approveRecommendationsAndVersion("Fictional version.", pendingIds(), include);
    if (!done.ok) throw new Error(done.reasons.join(" | "));
    const snap: ApprovedSnapshot = done.snapshot;
    expect(snap.version).toBe(1);
    for (const id of include) expect(snap.inputs.recommendations.find((r) => r.id === id)).toMatchObject({ includeInPdf: true, approvedByAdvisor: true });
    for (const id of ids) expect(byId(id)).toMatchObject({ approvedByAdvisor: true });
  });

  it("an include list that changed meanwhile writes nothing", async () => {
    await claudeDraftAdded();
    const include = m.includeAllPlan(store(m)).ids;
    const before = JSON.stringify(store(m).recommendations);
    const out = store(m).approveRecommendationsAndVersion(undefined, pendingIds(), include.slice(1));
    expect(out).toMatchObject({ ok: false, reasons: [expect.stringMatching(/changed after you opened this/)] });
    expect(JSON.stringify(store(m).recommendations)).toBe(before);
    expect(store(m).snapshots).toEqual([]);
  });

  it("without an include list, approving changes no explanation (as before)", async () => {
    const { strategy } = await claudeDraftAdded();
    store(m).upsertRecommendation({ ...byId(strategy.id), includeInPdf: true });
    const hidden = store(m).workingDraft.memberIds.filter((id) => !byId(id).includeInPdf);
    const done = store(m).approveRecommendationsAndVersion(undefined, pendingIds());
    expect(done).toMatchObject({ ok: true });
    for (const id of hidden) expect(byId(id).includeInPdf).toBe(false);
  });
});

describe("8l: the approval dialog shows the preview's own figures", () => {
  it("the same rows, rounding, funding line and trade count as the Keep or move panel's Move side", async () => {
    await claudeDraftAdded();
    const data = keepOrMove();
    const panel = m.renderToStaticMarkup(React.createElement(m.KeepOrMovePanel, { data, approvedNow: "", onKeepCurrent: () => {} }));
    const dialog = m.renderToStaticMarkup(React.createElement(m.VersionFigures, { data }));
    const want = rows(panel, "kom-move");
    // This household's preview to one decimal (repeatProposal.test.ts asserts the same 59.8 / 35.4 / 4.8). The browser
    // journey's Okafor household checks the plan's 60.0 / 35.0 / 5.0 in the dialog.
    expect(want.map((r) => r.split(" ").slice(-2, -1)[0])).toEqual(["59.8%", "35.4%", "4.8%"]);
    expect(rows(dialog, "version-figures")).toEqual(want);
    const funding = (html: string, id: string) => text(html.match(new RegExp(`data-testid="${id}-funding"[^>]*>(.*?)</div>`))![1]);
    expect(funding(dialog, "version-figures")).toBe(funding(panel, "kom-move"));
    expect(text(dialog)).toContain(`${data.move.actions.length} trades`);
  });
});

describe("Codex review of a719e27 (P2): the dialog's figures are what the version will hold", () => {
  it("an example in the working proposal is left out of the figures, as approval and the snapshot leave it out", async () => {
    const { legs } = await claudeDraftAdded();
    const EXAMPLE = "rec_pr2_example_trade";
    store(m).upsertRecommendation({ ...byId(legs[0].id), id: EXAMPLE, title: "Example trade (fictional)", origin: { kind: "example", source: "test_client" }, linked: undefined, approvedByAdvisor: false, status: "draft", includeInPdf: false });
    store(m).setDraftMember(EXAMPLE, true);
    // The draft preview applies the example's trade; the version won't.
    expect(keepOrMove().move.actions.map((a) => a.id)).toContain(EXAMPLE);
    const include = m.includeAllPlan(store(m)).ids;
    const plan = m.approveVersionPlan(store(m), T0, { include });
    if (!plan.ok) throw new Error(plan.reasons.join(" | "));
    const s = store(m);
    const figures = m.versionFigures({ holdings: m.normalizeHoldings(s.holdings, s.fxRates, "USD"), accounts: s.accounts, recommendations: plan.recommendations, draft: s.workingDraft, alternatives: s.alternatives, fx: { reportingCurrency: "USD", rates: s.fxRates } });
    expect(figures.move.actions.map((a) => a.id)).not.toContain(EXAMPLE);
    expect(figures.move.actions.map((a) => a.id).sort()).toEqual(plan.recommendations.filter((r) => r.approvedByAdvisor).map((r) => r.id).sort());
    const done = store(m).approveRecommendationsAndVersion(undefined, pendingIds().filter((id) => id !== EXAMPLE), include);
    if (!done.ok) throw new Error(done.reasons.join(" | "));
    const saved = done.snapshot.results.proposed;
    const savedPct = new Map(saved.byClass.map((c) => [c.assetClass, ((c.value / saved.total!) * 100).toFixed(1)] as const));
    const shownPct = new Map(figures.move.rows.filter((r) => r.pct != null && Math.abs(r.pct) > 1e-9).map((r) => [r.assetClass, r.pct!.toFixed(1)] as const));
    expect(shownPct).toEqual(savedPct);
    // The dialog states the count without claiming it is the preview's.
    const dialog = m.renderToStaticMarkup(React.createElement(m.VersionFigures, { data: figures }));
    expect(text(dialog)).toMatch(new RegExp(`After approval ?: ${figures.move.actions.length} trades\\.`));
    expect(text(dialog)).not.toMatch(/as the Keep or move preview shows/);
  });
});

describe("Codex review of c248dfc (P2): the dialog's figures use the alternative the version will save", () => {
  it("approved records held by another alternative are evaluated on that alternative's model, as the snapshot is", async () => {
    await claudeDraftAdded();
    const include = m.includeAllPlan(store(m)).ids;
    const plan = m.approveVersionPlan(store(m), T0, { include });
    if (!plan.ok) throw new Error(plan.reasons.join(" | "));
    const s = store(m);
    const approved = plan.recommendations.filter((r) => r.approvedByAdvisor).map((r) => r.id);
    // The approved records sit in an alternative with its own model; the working draft holds nothing pending.
    const alt = { ...s.workingDraft, id: "alt_pr2_other", name: "Other alternative", memberIds: approved, targets: { equity: 50, fixed_income: 45, cash: 5 } };
    const working = { ...s.workingDraft, memberIds: [] };
    const { reviewedAlternative } = await import("@/engines/approvedSnapshot");
    expect(reviewedAlternative({ recommendations: plan.recommendations, workingDraft: working, alternatives: [alt] }).id).toBe(alt.id);
    const fx = { reportingCurrency: "USD", rates: s.fxRates };
    const figures = m.versionFigures({ holdings: m.normalizeHoldings(s.holdings, s.fxRates, "USD"), accounts: s.accounts, recommendations: plan.recommendations, draft: working, alternatives: [alt], fx });
    const model = new Map(figures.move.rows.map((r) => [r.assetClass, r.targetPct] as const));
    expect(model.get("equity")).toBe(50);
    expect(model.get("fixed_income")).toBe(45);
    expect(figures.move.actions.map((a) => a.id).sort()).toEqual([...approved].sort());
  });
});

describe("8m: approved_recs after Prepare the next proposal", () => {
  it("says to prepare the recommendations, not to approve one, while only version history is left (the gate is unchanged)", async () => {
    await claudeDraftAdded();
    const include = m.includeAllPlan(store(m)).ids;
    expect(store(m).approveRecommendationsAndVersion(undefined, pendingIds(), include)).toMatchObject({ ok: true });
    expect(store(m).startNewProposal()).toMatchObject({ ok: true });
    const recs = m.workspaceReadiness(store(m), T0).find((c) => c.code === "approved_recs")!;
    expect(recs.passed).toBe(false);
    expect(recs.detail).toBe(m.APPROVED_RECS_DETAIL.none);
    const item = m.readinessTasks([recs], { notDiscussed: 0, unreviewed: 0, conflicts: [] }).required.find((i) => i.code === "approved_recs")!;
    expect(item.todo).toBe("Prepare the recommendations with Claude, or write your own");
  });
});

describe("8a: reject and reopen are one click each", () => {
  it("reopening a recommendation rejected from the working proposal puts it back where it was", async () => {
    const { legs } = await claudeDraftAdded();
    const order = [...store(m).workingDraft.memberIds];
    const id = legs[1].id;
    const at = order.indexOf(id);
    store(m).rejectRecommendation(id);
    expect(store(m).workingDraft.memberIds).not.toContain(id);
    store(m).reopenRecommendation(id, { intoWorkingProposal: { draftId: store(m).workingDraft.id, at } });
    expect(store(m).workingDraft.memberIds).toEqual(order);
    expect(byId(id)).toMatchObject({ status: "draft", rejectionReason: undefined });
  });

  it("Codex review of 856a175 (P2): Reopen restores the place only in the alternative it was rejected from", async () => {
    const { legs } = await claudeDraftAdded();
    const fromA = store(m).workingDraft.id;
    const id = legs[1].id;
    const at = store(m).workingDraft.memberIds.indexOf(id);
    store(m).rejectRecommendation(id);
    // The advisor switches to another alternative before clicking Reopen (another screen, or another tab).
    store(m).duplicateDraft("Alternative B");
    const b = store(m).workingDraft;
    expect(b.id).not.toBe(fromA);
    const bMembers = [...b.memberIds];
    store(m).reopenRecommendation(id, { intoWorkingProposal: { draftId: fromA, at } });
    expect(store(m).workingDraft.memberIds).toEqual(bMembers);
    expect(store(m).workingDraft.memberIds).not.toContain(id);
    expect(byId(id)).toMatchObject({ status: "draft" });
    // The page remembers which alternative each record was rejected from.
    const fs = await import("node:fs");
    const page = fs.readFileSync("src/app/recommendations/page.tsx", "utf8");
    const body = page.slice(page.indexOf("function rejectOnCard"), page.indexOf("// Rejected ones sink to the bottom"));
    expect(body).toMatch(/workingDraft\.id/);
    expect(body).toMatch(/intoWorkingProposal: \{ draftId/);
  });

  it("Codex review of a719e27 (P2): a version's recommendation rejected on the card would become history, unless exempt", async () => {
    const { legs } = await claudeDraftAdded();
    const include = m.includeAllPlan(store(m)).ids;
    expect(store(m).approveRecommendationsAndVersion(undefined, pendingIds(), include)).toMatchObject({ ok: true });
    const id = legs[0].id;
    store(m).rejectRecommendation(id);
    const { versionHistory } = await import("@/engines/proposalScope");
    const s = store(m);
    expect(versionHistory(s.recommendations, [s.workingDraft, ...s.alternatives], s.snapshots).ids.has(id)).toBe(true);
    // The page passes the records rejected on this visit as exempt, so the card keeps Reopen and Add a reason.
    expect(versionHistory(s.recommendations, [s.workingDraft, ...s.alternatives], s.snapshots, new Set([id])).ids.has(id)).toBe(false);
    const fs = await import("node:fs");
    const page = fs.readFileSync("src/app/recommendations/page.tsx", "utf8");
    const memo = page.slice(page.indexOf("const history = React.useMemo"), page.indexOf("const historyShown"));
    expect(memo).toMatch(/rejectedHere\.keys\(\)/);
    expect(memo).toMatch(/rejectedHere\]/);
  });

  it("reopening without a position leaves the working proposal as it is (as before)", async () => {
    const { legs } = await claudeDraftAdded();
    store(m).rejectRecommendation(legs[0].id);
    const after = [...store(m).workingDraft.memberIds];
    store(m).reopenRecommendation(legs[0].id);
    expect(store(m).workingDraft.memberIds).toEqual(after);
  });
});
