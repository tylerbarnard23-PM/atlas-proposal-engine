import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Recommendation } from "@/domain/types";
import { ACC, BONDS, CASH, EQUITY, NOW, inputs, load, portfolio, prepare, snapshotOf, store, type M } from "./support/allocationFixture";
import { fakeNet } from "./support/securityDataNet";

// Codex review of 7a98738 on #166 (docs/roadmap/RELEASE_READINESS.md). P1: a category restriction recorded after a
// purchase was added is enforced again at approval, readiness and issuance; an approved version keeps issuing. P2: a
// reviewed candidate's classification reaches exposure (working paper, Portfolio › Exposure and the advisor record).
// Fictional data only; no provider call.

vi.mock("puppeteer-core", async () => (await import("./support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("./support/fakeChromium")).chromiumPathModule);
vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));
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

const BONDS_RESTRICTED = { kind: "asset_class", value: "fixed_income", label: "Bonds", appliesTo: "new_purchases" };

async function postFinal(body: object) {
  const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
  const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "p1" }) });
  return { status: res.status, ...(res.status === 200 ? {} : ((await res.json()) as { error: string; failing?: string[] })) };
}
const workspaceBody = (m: M) => {
  const s = store(m);
  return {
    state: {
      client: s.client,
      advisor: s.advisor,
      accounts: s.accounts,
      holdings: s.holdings,
      recommendations: s.recommendations,
      sections: s.proposal.sections,
      disclosures: s.disclosures.filter((d) => s.proposal.disclosureIds.includes(d.id)),
      proposal: s.proposal,
      fxRates: s.fxRates,
      sourceDocuments: [],
      fxConfirmation: null,
      workingDraft: s.workingDraft,
      alternatives: s.alternatives,
      classifications: s.classifications,
    },
    timeZone: "UTC",
  };
};

describe("P1: a restricted category recorded after a purchase of a holding already owned was added", () => {
  /** Claude's decision on the cash-and-caution brief, added and approved as version 1; its second group buys the bond fund. */
  async function approvedThenRestricted() {
    const m = await load();
    portfolio(m, "cash_and_caution");
    const r = await prepare(m);
    expect(store(m).acceptAgentDrafts(r.drafts, r.context)).toMatchObject({ ok: true });
    store(m).approveAllRecommendations(store(m).recommendations.map((x) => x.id));
    const v1 = store(m).approveVersion("Fictional first version.");
    if (!v1.ok) throw new Error(v1.failing.join("; "));
    const buy = store(m).recommendations.find((x) => x.relatedHoldingId === BONDS && x.approvedByAdvisor)!;
    expect(buy).toBeDefined();
    // The advisor records and reviews a restricted category afterwards, then re-reviews the strategy (which clears
    // the changed-brief warning, never an ineligible purchase).
    store(m).setDiscoveryAnswer("restrictedInvestments", { securities: [], categories: [BONDS_RESTRICTED] as never });
    store(m).reviewDiscoveryAnswers(["restrictedInvestments"]);
    store(m).recordDiscoveryReview();
    store(m).reviewAllocationStrategy(r.allocation.strategyDraftId!, "Fictional re-review after the client restricted bonds.");
    return { m, v1: v1.snapshot, buy };
  }

  it("readiness reports the approved purchase as no longer eligible, and a new version is refused", async () => {
    const { m } = await approvedThenRestricted();
    const eligible = m.workspaceReadiness(store(m) as never, NOW).find((c) => c.code === "allocation_eligible");
    expect(eligible).toMatchObject({ passed: false, detail: expect.stringMatching(/Fictional Core Bond Fund is in a restricted category for this client \(Bonds\)/) });
    const v2 = store(m).approveVersion("Should be refused.");
    expect(v2.ok).toBe(false);
  });

  it("the final-PDF route refuses a new final proposal from the workspace", async () => {
    const { m } = await approvedThenRestricted();
    const res = await postFinal(workspaceBody(m));
    expect(res.status).toBe(422);
    expect(res.failing).toContain("Allocation actions still eligible");
  });

  it("the restricted purchase, its strategy and its group's other legs can't be approved again, singly or with Approve all", async () => {
    const { m, buy } = await approvedThenRestricted();
    const group = buy.allocationLeg?.groupId;
    const decision = store(m).recommendations.filter((x) => x.allocationStrategy || (group && x.allocationLeg?.groupId === group));
    const ids = decision.map((x) => x.id);
    expect(ids).toContain(buy.id);
    // Unapprove the decision's records, then try to approve them again.
    for (const x of decision) store(m).upsertRecommendation({ ...x, approvedByAdvisor: false, status: "draft", includeInPdf: false });
    for (const x of decision) store(m).upsertRecommendation({ ...x, approvedByAdvisor: true, status: "approved", includeInPdf: true });
    const now = () => store(m).recommendations.filter((x) => ids.includes(x.id));
    expect(now().some((x) => x.approvedByAdvisor)).toBe(false);
    expect(store(m).approveAllRecommendations(ids)).toBe(0);
    expect(now().some((x) => x.approvedByAdvisor)).toBe(false);
    const { approvalRestriction } = await import("@/engines/allocationProposal");
    const s = store(m);
    expect(approvalRestriction(buy, { recommendations: s.recommendations, client: s.client, holdings: s.holdings, classifications: s.classifications })).toMatch(/restricted category/);
  });

  it("a sale is never blocked by it; a group with no purchase of a restricted holding still approves", async () => {
    const { m } = await approvedThenRestricted();
    const { approvalRestriction } = await import("@/engines/allocationProposal");
    const s = store(m);
    const ws = { recommendations: s.recommendations, client: s.client, holdings: s.holdings, classifications: s.classifications };
    const groupOf = (x: Recommendation) => x.allocationLeg?.groupId;
    const bondGroup = groupOf(s.recommendations.find((x) => x.relatedHoldingId === BONDS && x.allocationLeg)!);
    const other = s.recommendations.filter((x) => x.allocationLeg && groupOf(x) !== bondGroup);
    for (const x of other) expect(approvalRestriction(x, ws)).toBeNull();
  });

  it("version 1, approved before the restriction, still passes its own readiness and issues from the route", async () => {
    const { m, v1 } = await approvedThenRestricted();
    expect(m.snapshotReadiness(v1, NOW).filter((c) => !c.passed).map((c) => c.label)).toEqual([]);
    expect((await postFinal({ snapshot: v1, timeZone: "UTC" })).status).toBe(200);
  });

  it("a restricted security type checks the recorded classification when one is verified or entered by the advisor", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution");
    const r = await prepare(m);
    store(m).acceptAgentDrafts(r.drafts, r.context);
    store(m).approveAllRecommendations(store(m).recommendations.map((x) => x.id));
    // The bond fund's recorded type is "etf"; the advisor's classification records it as a mutual fund, and the client
    // restricts mutual funds afterwards.
    m.useAtlasStore.setState({
      classifications: [{ key: `holding:${BONDS}`, securityType: "mutual_fund", assetClass: "fixed_income", provenance: { status: "advisor_entered", source: "advisor" }, corrections: [] }] as never,
    });
    store(m).setDiscoveryAnswer("restrictedInvestments", { securities: [], categories: [{ kind: "security_type", value: "mutual_fund", label: "Mutual funds", appliesTo: "new_purchases" }] as never });
    store(m).reviewDiscoveryAnswers(["restrictedInvestments"]);
    store(m).recordDiscoveryReview();
    store(m).reviewAllocationStrategy(r.allocation.strategyDraftId!, "Fictional re-review.");
    const eligible = m.workspaceReadiness(store(m) as never, NOW).find((c) => c.code === "allocation_eligible");
    expect(eligible).toMatchObject({ passed: false, detail: expect.stringMatching(/Mutual funds/) });
  });
});

// ---------------------------------------------------------------------------
// P2
// ---------------------------------------------------------------------------

const UA = "Fictional Test Harness test-contact@invalid.example";
const BUY = (amount = 10_000) => ({
  title: "Replace part of the equity fund with a single new holding",
  rationale: "Funded within the same account by the group's own sale.",
  legs: [
    { holding_id: EQUITY, change: "reduce", amount },
    { candidate: { ref: "candidate.C1", asset_class: "equity" }, account_id: ACC, change: "increase", amount },
  ],
  evidence: ["client.liquidity"],
});
const PROPOSE = {
  outcome: "propose_changes",
  headline: "Rebalance with one new candidate",
  rationale: "The client accepts moderate losses and wants one named company the advisor follows.",
  client_basis: [{ question: "liquidity", supports: "The withdrawal falls within a year, so less is held in equities." }],
  proposed_weights: [
    { asset_class: "equity", pct: 68 },
    { asset_class: "fixed_income", pct: 27 },
    { asset_class: "cash", pct: 5 },
  ],
  alternative: { summary: "Keep the equity fund only." },
  groups: [BUY()],
};
const REVIEW = {
  valuation: { price: 41.25, currency: "USD", asOf: "2026-11-26", source: "Advisor: custodian quote" },
  classification: { source: "advisor", assetClass: "equity", securityType: "stock", industry: { scheme: "advisor_category", label: "Instruments" } },
};

async function reviewedCandidate(review: object | null = REVIEW) {
  const m = await load();
  portfolio(m, "cash_and_caution");
  store(m).setAccountFunding(ACC, { cashHoldingId: CASH, reserve: 1_000, reserveCurrency: "USD" });
  const tools = await import("@/copilot/tools");
  const ctx = new m.CopilotContext({ ...(snapshotOf(m) as Record<string, unknown>), share: { mode: "security_specific", named: [] } } as never, NOW);
  ctx.task = "allocation_proposal";
  m.executeTool(ctx, "get_portfolio_overview", {});
  m.executeTool(ctx, "get_scope_overview", {});
  m.executeTool(ctx, "get_client_evidence", {});
  ctx.turn = 1;
  const { createCandidateResolver } = await import("@/securityData/candidates");
  const { createSecEdgar } = await import("@/securityData/secEdgar");
  const { createOpenFigi } = await import("@/securityData/openFigi");
  const net = fakeNet();
  const resolver = createCandidateResolver({ sec: createSecEdgar({ ...net, userAgent: UA }), figi: createOpenFigi(net), now: net.now });
  await tools.prepareToolCall(ctx, "resolve_security", { identifier: { type: "ticker", value: "ZZQT" } }, resolver);
  m.executeTool(ctx, "resolve_security", { identifier: { type: "ticker", value: "ZZQT" } });
  const res = m.executeTool(ctx, "propose_allocation", PROPOSE);
  expect(res.isError, res.content).toBe(false);
  const drafts = ctx.drafts as Recommendation[];
  store(m).addDraftEdit(drafts as never);
  const leg = drafts.find((d) => d.destination?.candidate)!;
  if (review) expect(store(m).reviewCandidate(leg.id, review as never)).toMatchObject({ ok: true });
  const legs = store(m).recommendations.filter((x) => x.allocationLeg && x.allocationLeg.groupId === leg.allocationLeg!.groupId);
  return { m, legId: leg.id, destinationId: leg.destination!.id, ids: drafts.map((d) => d.id), legs };
}

describe("P2: a reviewed candidate's classification is in the exposure", () => {
  it("evaluateExposure reads the reviewed security type and industry of a proposed-only position, as the advisor's entry", async () => {
    const { m, destinationId } = await reviewedCandidate();
    const { deskWith } = await import("@/engines/allocationProposal");
    const { evaluateExposure } = await import("@/engines/exposureEngine");
    const inp = inputs(m) as never as Parameters<typeof deskWith>[0];
    const desk = deskWith(inp, store(m).recommendations);
    const x = evaluateExposure({ desk, holdings: store(m).holdings, classifications: [], recommendations: store(m).recommendations });
    const industry = x.dimensions.industry;
    const bucket = industry.buckets.find((b) => b.id === "category:Instruments")!;
    expect(bucket).toMatchObject({ kind: "known", current: 0 });
    expect(bucket.proposed).toBeGreaterThan(0);
    expect(bucket.parts.map((p) => p.basis)).toEqual(["advisor_entered"]);
    expect(industry.gaps.map((g) => g.positionId)).not.toContain(destinationId);
  });

  it("an unreviewed candidate stays unclassified (Claude's suggested class never counts)", async () => {
    const { m, destinationId } = await reviewedCandidate(null);
    const { deskWith } = await import("@/engines/allocationProposal");
    const { evaluateExposure } = await import("@/engines/exposureEngine");
    const inp = inputs(m) as never as Parameters<typeof deskWith>[0];
    const x = evaluateExposure({ desk: deskWith(inp, store(m).recommendations), holdings: store(m).holdings, classifications: [], recommendations: store(m).recommendations });
    expect(x.dimensions.industry.buckets.some((b) => b.id === "category:Instruments")).toBe(false);
    expect(x.dimensions.industry.gaps.find((g) => g.positionId === destinationId)?.reason).toBe("Security type not recorded");
  });

  it("the working paper shows the candidate's industry after the group", async () => {
    const { m, legs } = await reviewedCandidate();
    const { groupPaper } = await import("@/engines/groupPaper");
    const paper = groupPaper(inputs(m) as never, legs, { classifications: [] });
    const moved = paper.exposure.find((d) => d.dimension === "industry")!.moved;
    expect(moved.find((b) => b.id === "category:Instruments")).toMatchObject({ beforePct: null, kind: "known" });
    expect(moved.find((b) => b.id === "category:Instruments")!.afterPct).toBeGreaterThan(0);
  });

  it("the approved version's advisor record carries it", async () => {
    const { m, ids } = await reviewedCandidate();
    expect(store(m).approveAllRecommendations(ids)).toBe(ids.length);
    const v = store(m).approveVersion("Fictional version with a reviewed candidate.");
    if (!v.ok) throw new Error(v.failing.join("; "));
    const { versionExposure } = await import("@/engines/versionExposure");
    const x = versionExposure(v.snapshot);
    if (x.kind !== "frozen") throw new Error("not frozen");
    expect(x.exposure.dimensions.industry.buckets.find((b) => b.id === "category:Instruments")).toMatchObject({ kind: "known" });
  });
});
