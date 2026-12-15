import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { BONDS, EQUITY, NOW, holding, load, portfolio, runScripted, scripted, snapshotOf, store, textOf, type M } from "./support/allocationFixture";

// PR 6b (docs/roadmap/COMPLETE_PROPOSALS.md, EVIDENCE_BASED_PROPOSALS.md 8.2): a decision Claude marks incomplete, or
// one Stratovell can't evaluate (an unidentified, unvalued or unreviewed security; a missing exchange rate), is saved
// as exploratory: shown and addable for review, never approved, so never part of a complete executable proposal.
// Fictional data only; no provider call.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));
vi.mock("puppeteer-core", async () => (await import("./support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("./support/fakeChromium")).chromiumPathModule);
vi.hoisted(() => {
  const data = new Map<string, string>();
  const s = {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
  (globalThis as { window?: unknown }).window = { localStorage: s, location: { search: "" } };
});

beforeEach(() => {
  vi.resetModules();
  (globalThis as { window: { localStorage: Storage } }).window.localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const W = [
  { asset_class: "equity", pct: 68 },
  { asset_class: "fixed_income", pct: 27 },
  { asset_class: "cash", pct: 5 },
];
const shift = (from: string, to: string, amount = 10_000) => ({
  title: "Move part of the equity fund into bonds",
  rationale: "Funded within the same account by the group's own sale.",
  legs: [
    { holding_id: from, change: "reduce", amount },
    { holding_id: to, change: "increase", amount },
  ],
  evidence: ["client.liquidity"],
});
const PROPOSE = (extra: Record<string, unknown> = {}) => ({
  outcome: "propose_changes",
  headline: "Move part of the equity fund into bonds",
  rationale: "The client plans a withdrawal within a year and accepts only moderate losses.",
  client_basis: [{ question: "liquidity", supports: "The withdrawal falls within a year, so less is held in equities." }],
  proposed_weights: W,
  alternative: { summary: "Raise cash only, with less selling." },
  groups: [shift(EQUITY, BONDS)],
  ...extra,
});
function fresh(m: M) {
  const ctx = new m.CopilotContext(snapshotOf(m) as never, NOW);
  ctx.task = "allocation_proposal";
  m.executeTool(ctx, "get_portfolio_overview", {});
  m.executeTool(ctx, "get_scope_overview", {});
  ctx.turn = 1;
  return ctx;
}
async function decide(edit?: (m: M) => void, extra: Record<string, unknown> = {}) {
  const m = await load();
  portfolio(m, "cash_and_caution");
  edit?.(m);
  const ctx = fresh(m);
  const r = m.executeTool(ctx, "propose_allocation", PROPOSE(extra));
  return { m, ctx, r };
}
type Rec = { id: string; approvedByAdvisor: boolean; allocationStrategy?: { exploratory?: { claude: string | null; stratovell: string[] } }; allocationLeg?: { groupId: string; exploratory?: true } };
const strategyOf = (drafts: Rec[]) => drafts.find((d) => d.allocationStrategy)!;
const legsOf = (drafts: Rec[]) => drafts.filter((d) => d.allocationLeg);
/** A second, executable equity fund, so an unevaluable group can sit beside an executable one. */
const EQUITY2 = "h_alloc_equity_fund_2";
const withSecondFund = (patch: Record<string, unknown>) => (m: M) =>
  m.useAtlasStore.setState({ holdings: [...store(m).holdings, holding(EQUITY2, "Fictional Second Equity Fund", "equity", 50_000, patch)] as never });

describe("PR 6b: a decision Claude marks incomplete is exploratory", () => {
  it("the strategy and every leg carry it; the tool result names it", async () => {
    const { ctx, r } = await decide(undefined, { incomplete: { reason: "The client's pension income isn't recorded yet." } });
    expect(r.isError, r.content).toBe(false);
    expect(ctx.allocation!.exploratory).toEqual({ claude: "The client's pension income isn't recorded yet.", stratovell: [] });
    expect(strategyOf(ctx.drafts).allocationStrategy!.exploratory).toEqual({ claude: "The client's pension income isn't recorded yet.", stratovell: [] });
    expect(legsOf(ctx.drafts).length).toBeGreaterThan(0);
    expect(legsOf(ctx.drafts).every((d) => d.allocationLeg!.exploratory === true)).toBe(true);
    expect(JSON.parse(r.content).exploratory).toMatchObject({ claude: "The client's pension income isn't recorded yet." });
  });

  it("a question can't be marked incomplete: it proposes nothing", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution");
    const ctx = fresh(m);
    const r = m.executeTool(ctx, "propose_allocation", { outcome: "ask_question", headline: "A question first", rationale: "Something is missing.", question: { text: "Is the withdrawal still planned?", decides: "Whether cash is raised." }, incomplete: { reason: "x" } });
    expect(r.isError).toBe(true);
    expect(r.content).toMatch(/incomplete/);
    expect(ctx.drafts).toHaveLength(0);
  });

  it("an executable decision carries no marker", async () => {
    const { ctx, r } = await decide();
    expect(r.isError, r.content).toBe(false);
    expect(ctx.allocation!.exploratory).toBeUndefined();
    expect(strategyOf(ctx.drafts).allocationStrategy!.exploratory).toBeUndefined();
    expect(legsOf(ctx.drafts).every((d) => d.allocationLeg!.exploratory === undefined)).toBe(true);
  });
});

describe("PR 6b: a decision Stratovell can't evaluate is exploratory", () => {
  // "Unvalued" in this engine is a missing exchange rate: it pauses every sizing decision before any group is
  // evaluated (refused whole, below), which is stricter than exploratory.
  it.each([
    ["an unverified holding (unreviewed)", withSecondFund({ advisorVerification: "unverified" }), /isn't confirmed|not confirmed|unverified/i],
  ])("%s", async (_label, edit, reason) => {
    const { ctx, r } = await decide(edit, { groups: [shift(EQUITY, BONDS), shift(EQUITY2, BONDS, 5_000)] });
    expect(r.isError, r.content).toBe(false);
    const x = ctx.allocation!.exploratory!;
    expect(x.claude).toBeNull();
    expect(x.stratovell).toHaveLength(1);
    expect(x.stratovell[0]).toMatch(reason);
    expect(ctx.allocation!.groups.map((g: { problem: string | null }) => !!g.problem)).toEqual([false, true]);
    expect(strategyOf(ctx.drafts).allocationStrategy!.exploratory).toEqual(x);
    expect(legsOf(ctx.drafts).every((d) => d.allocationLeg!.exploratory === true)).toBe(true);
  });

  it("an unidentified security (no such holding)", async () => {
    const { ctx, r } = await decide(undefined, { groups: [shift(EQUITY, BONDS), shift(EQUITY, "h_not_held")] });
    expect(r.isError, r.content).toBe(false);
    expect(ctx.allocation!.exploratory!.stratovell[0]).toMatch(/No holding h_not_held/);
  });

  it("a missing exchange rate still pauses every sizing decision: refused whole, nothing saved (stricter than exploratory)", async () => {
    const { ctx, r } = await decide(withSecondFund({ currency: "EUR" }), { groups: [shift(EQUITY, BONDS), shift(EQUITY2, BONDS, 5_000)] });
    expect(r.isError).toBe(true);
    expect(r.content).toMatch(/rate missing/);
    expect(ctx.drafts).toHaveLength(0);
  });

  it("an eligibility refusal is an evaluated result, not exploratory", async () => {
    const { ctx: c2, r: r2 } = await decide((m) => {
      withSecondFund({})(m);
      store(m).setDiscoveryAnswer("securitiesToRetain", { securities: ["Fictional Second Equity Fund"] });
      store(m).recordDiscoveryReview();
    }, { groups: [shift(EQUITY, BONDS), shift(EQUITY2, BONDS, 5_000)] });
    expect(r2.isError, r2.content).toBe(false);
    expect(c2.allocation!.groups[1].problem).toMatch(/retain/);
    expect(c2.allocation!.exploratory).toBeUndefined();
  });
});

describe("PR 6b: an exploratory record is never approved", () => {
  async function added() {
    const { m, ctx } = await decide(undefined, { incomplete: { reason: "Pension income not recorded." } });
    store(m).addDraftEdit(ctx.drafts as never);
    return { m, ids: (ctx.drafts as Rec[]).map((d) => d.id) };
  }

  it("Approve all leaves every exploratory record unapproved", async () => {
    const { m, ids } = await added();
    expect(store(m).approveAllRecommendations(ids)).toBe(0);
    expect(store(m).recommendations.filter((r) => ids.includes(r.id)).every((r) => !r.approvedByAdvisor && !r.includeInPdf)).toBe(true);
  });

  it("a single approval isn't recorded", async () => {
    const { m, ids } = await added();
    const leg = store(m).recommendations.find((r) => ids.includes(r.id) && r.allocationLeg)!;
    store(m).addDraftEdit({ ...leg, approvedByAdvisor: true, status: "approved", includeInPdf: true } as never);
    expect(store(m).recommendations.find((r) => r.id === leg.id)!.approvedByAdvisor).toBe(false);
  });

  it("Codex review of ccf33ad: Duplicate as a new alternative keeps the copies exploratory, so neither approval path approves them", async () => {
    const { m, ids } = await added();
    store(m).duplicateDraft("Copy");
    const copies = store(m).recommendations.filter((r) => !ids.includes(r.id) && r.allocationLeg);
    expect(copies.length).toBeGreaterThan(0);
    expect(copies.every((r) => r.allocationLeg!.exploratory === true)).toBe(true);
    const copyIds = store(m).workingDraft.memberIds;
    expect(store(m).approveAllRecommendations(copyIds)).toBe(0);
    store(m).addDraftEdit({ ...copies[0], approvedByAdvisor: true, status: "approved", includeInPdf: true } as never);
    expect(store(m).recommendations.find((r) => r.id === copies[0].id)!.approvedByAdvisor).toBe(false);
  });

  it("readiness (the browser and the final-PDF route) fails while one is approved, for example from a restored backup", async () => {
    const { m, ids } = await added();
    m.useAtlasStore.setState({ recommendations: store(m).recommendations.map((r) => (ids.includes(r.id) ? { ...r, approvedByAdvisor: true, status: "approved", includeInPdf: true } : r)) as never });
    const check = m.workspaceReadiness(store(m) as never, NOW).find((c) => c.code === "allocation_executable");
    expect(check?.passed).toBe(false);
    expect(check?.detail).toMatch(/exploratory/i);
    // The final-PDF route runs the same evaluator on the posted workspace and refuses it.
    const s = store(m);
    const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
    const body = { state: { client: s.client, advisor: s.advisor, accounts: s.accounts, holdings: s.holdings, recommendations: s.recommendations, sections: s.proposal.sections, disclosures: s.disclosures.filter((d: { id: string }) => s.proposal.disclosureIds.includes(d.id)), proposal: s.proposal, fxRates: s.fxRates, sourceDocuments: [], fxConfirmation: null, workingDraft: s.workingDraft, alternatives: s.alternatives }, timeZone: "UTC" };
    const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "p1" }) });
    expect(res.status).toBe(422);
    expect(((await res.json()) as { failing: string[] }).failing).toContain("Allocation proposals executable");
  });

  it("an executable decision's approved records pass the same check", async () => {
    const { m, ctx } = await decide();
    store(m).addDraftEdit(ctx.drafts as never);
    const ids = (ctx.drafts as Rec[]).map((d) => d.id);
    expect(store(m).approveAllRecommendations(ids)).toBe(ids.length);
    expect(m.workspaceReadiness(store(m) as never, NOW).find((c) => c.code === "allocation_executable")?.passed).toBe(true);
  });

  it("a v13 backup carries the marker and restores it", async () => {
    const { m, ids } = await added();
    const opts = { disclosureIds: m.DISCLOSURE_LIBRARY.map((d: { id: string }) => d.id) };
    const parsed = m.parseBackup(m.serializeBackup(m.createBackup(store(m), NOW)), opts);
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    const recs = parsed.backup.engagement.recommendations as Rec[];
    expect(recs.filter((r) => ids.includes(r.id)).every((r) => r.allocationStrategy?.exploratory || r.allocationLeg?.exploratory)).toBe(true);
  });
});

describe("PR 6b: the advisor sees an exploratory decision for what it is", () => {
  it("the allocation card labels it and says who marked it and why; an executable one has no label", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution", (st) => void st, {});
    const READ = { tools: [{ name: "get_portfolio_overview", input: {} }, { name: "get_scope_overview", input: {} }, { name: "get_client_evidence", input: {} }] };
    const run = async (extra: Record<string, unknown>) =>
      runScripted(m, scripted(m, [() => READ, () => ({ tools: [{ name: "propose_allocation", input: PROPOSE(extra) }] }), () => ({ text: "Decision returned." })]));
    const { AllocationProposal } = await import("@/components/copilot/AllocationProposal");
    const html = (r: Awaited<ReturnType<typeof run>>) =>
      textOf(m.renderToStaticMarkup(React.createElement(AllocationProposal, { result: r, stale: false, existing: new Set<string>(), addedHere: new Set<string>(), onAdd: () => {}, onDiscard: () => {}, note: null })));
    const marked = await run({ incomplete: { reason: "The client's pension income isn't recorded yet." } });
    expect(marked.allocation?.exploratory, JSON.stringify(marked.allocation ?? marked.answer)).toBeTruthy();
    const text = html(marked);
    expect(text).toContain("Exploratory");
    expect(text).toContain("Exploratory, not approvable.");
    expect(text).toContain("Claude marked it incomplete: The client's pension income isn't recorded yet.");
    const plain = html(await run({}));
    expect(plain).not.toContain("Exploratory");
  });
});
