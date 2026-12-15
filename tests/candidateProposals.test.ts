import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACC, CASH, EQUITY, NOW, load, portfolio, snapshotOf, store, type M } from "./support/allocationFixture";
import { fakeNet } from "./support/securityDataNet";

// PR 6c-1 (docs/roadmap/COMPLETE_PROPOSALS.md, EVIDENCE_BASED_PROPOSALS.md 8.3 and 5.4): Claude may propose a security
// the client doesn't hold, never one it invented. A named candidate must resolve from public identifiers (recorded
// synthetic responses here; no request leaves the test). It stays exploratory until the advisor confirms its
// identification, valuation input, classification and the restriction check. Fictional data only; no provider call.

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

const UA = "Fictional Test Harness test-contact@invalid.example";
async function resolverOn(net = fakeNet()) {
  const { createCandidateResolver } = await import("@/securityData/candidates");
  const { createSecEdgar } = await import("@/securityData/secEdgar");
  const { createOpenFigi } = await import("@/securityData/openFigi");
  return { net, resolver: createCandidateResolver({ sec: createSecEdgar({ ...net, userAgent: UA }), figi: createOpenFigi(net), now: net.now }) };
}

type Mode = "private" | "security_specific";
function fresh(m: M, mode: Mode = "security_specific") {
  const snap = snapshotOf(m) as Record<string, unknown>;
  const ctx = new m.CopilotContext((mode === "private" ? snap : { ...snap, share: { mode, named: [] } }) as never, NOW);
  ctx.task = "allocation_proposal";
  m.executeTool(ctx, "get_portfolio_overview", {});
  m.executeTool(ctx, "get_scope_overview", {});
  m.executeTool(ctx, "get_client_evidence", {});
  ctx.turn = 1;
  return ctx;
}
async function setup(mode: Mode = "security_specific", edit?: (m: M) => void, funded = true) {
  const m = await load();
  portfolio(m, "cash_and_caution");
  // A new destination is bought through the account's chosen eligible cash (the D2 funding rule).
  if (funded) store(m).setAccountFunding(ACC, { cashHoldingId: CASH, reserve: 1_000, reserveCurrency: "USD" });
  edit?.(m);
  return { m, ctx: fresh(m, mode), tools: await import("@/copilot/tools") };
}
type Ctx = ReturnType<typeof fresh>;
async function resolve(tools: typeof import("@/copilot/tools"), m: M, ctx: Ctx, identifier: { type: string; value: string }) {
  const { resolver } = await resolverOn();
  await tools.prepareToolCall(ctx, "resolve_security", { identifier }, resolver);
  return m.executeTool(ctx, "resolve_security", { identifier });
}

const W = [
  { asset_class: "equity", pct: 68 },
  { asset_class: "fixed_income", pct: 27 },
  { asset_class: "cash", pct: 5 },
];
const BUY = (candidate: unknown, amount = 10_000) => ({
  title: "Replace part of the equity fund with a single new holding",
  rationale: "Funded within the same account by the group's own sale.",
  legs: [
    { holding_id: EQUITY, change: "reduce", amount },
    { candidate, account_id: ACC, change: "increase", amount },
  ],
  evidence: ["client.liquidity"],
});
const PROPOSE = (groups: unknown[]) => ({
  outcome: "propose_changes",
  headline: "Rebalance with one new candidate",
  rationale: "The client accepts moderate losses and wants one named company the advisor follows.",
  client_basis: [{ question: "liquidity", supports: "The withdrawal falls within a year, so less is held in equities." }],
  proposed_weights: W,
  alternative: { summary: "Keep the equity fund only." },
  groups,
});
type Rec = {
  id: string;
  approvedByAdvisor: boolean;
  includeInPdf: boolean;
  status: string;
  allocationStrategy?: unknown;
  allocationLeg?: { groupId: string; exploratory?: true };
  destination?: { accountId: string; currency: string; assetClass: string; candidate?: Record<string, unknown> };
};
const candidateLeg = (drafts: Rec[]) => drafts.find((d) => d.destination?.candidate)!;
const REVIEW = { valuation: { price: 41.25, currency: "USD", asOf: "2026-11-26", source: "Advisor: custodian quote" }, classification: { source: "sec_edgar", assetClass: "equity", securityType: "stock" } };

describe("PR 6c-1: resolving a candidate's identifier", () => {
  it("a listed company resolves to its FIGI and SEC CIK, with SEC's issuer name and SIC; nothing else from OpenFIGI is kept", async () => {
    const { resolver } = await resolverOn();
    const r = await resolver.resolve({ type: "ticker", value: "zzqt" });
    expect(r).toMatchObject({ status: "resolved", identifier: { type: "ticker", value: "ZZQT" }, identifiers: { figi: "BBG0ZZQT0001", compositeFigi: "BBG0ZZQT0001", cik: "0009990001" }, issuerName: "QUARTZLINE INSTRUMENTS INC", industry: { code: "3571" } });
    // L3: OpenFIGI's descriptive fields never leave its parse boundary.
    expect(JSON.stringify(r)).not.toMatch(/Common Stock|securityDescription|marketSector/);
  });

  it("only the identifier leaves Stratovell", async () => {
    const { net, resolver } = await resolverOn();
    await resolver.resolve({ type: "ticker", value: "ZZQT" });
    const figiBodies = net.calls.filter((c) => /openfigi/.test(c.url)).map((c) => JSON.parse(c.body!));
    expect(figiBodies).toEqual([[{ idType: "TICKER", idValue: "ZZQT", exchCode: "US" }]]);
    for (const c of net.calls.filter((x) => /sec\.gov/.test(x.url))) expect(c.body).toBeUndefined();
  });

  it("a FIGI is looked up as OpenFIGI's global identifier", async () => {
    const { net, resolver } = await resolverOn();
    await resolver.resolve({ type: "figi", value: "BBG0ZZQT0001" });
    expect(JSON.parse(net.calls.find((c) => /openfigi/.test(c.url))!.body!)).toEqual([{ idType: "ID_BB_GLOBAL", idValue: "BBG0ZZQT0001" }]);
  });

  it("an identifier neither source knows is not found; a source that's off is 'couldn't be checked', never 'doesn't exist'", async () => {
    const { resolver } = await resolverOn();
    expect(await resolver.resolve({ type: "ticker", value: "ZZXX" })).toMatchObject({ status: "not_found" });
    const { candidateResolverFor } = await import("@/securityData/candidates");
    expect(await candidateResolverFor({ STRATOVELL_SECURITY_DATA: "off" }).resolve({ type: "ticker", value: "ZZQT" })).toMatchObject({ status: "unavailable", detail: expect.stringMatching(/off/) });
  });

  it("one source saying not found while the other couldn't be asked is 'couldn't be checked', not 'doesn't exist'", async () => {
    const net = fakeNet();
    const { createCandidateResolver } = await import("@/securityData/candidates");
    const { createSecEdgar } = await import("@/securityData/secEdgar");
    const { createOpenFigi } = await import("@/securityData/openFigi");
    // L4: no SEC contact configured, so SEC EDGAR isn't asked at all.
    const resolver = createCandidateResolver({ sec: createSecEdgar({ ...net, userAgent: null }), figi: createOpenFigi(net), now: net.now });
    expect(await resolver.resolve({ type: "ticker", value: "ZZXX" })).toMatchObject({ status: "unavailable" });
    expect(net.calls.filter((c) => /sec\.gov/.test(c.url))).toEqual([]);
  });

  it("recorded mode answers from the committed synthetic responses, with no network", async () => {
    const { candidateResolverFor } = await import("@/securityData/candidates");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const r = await candidateResolverFor({ STRATOVELL_SECURITY_DATA: "recorded" }).resolve({ type: "ticker", value: "ZZQT" });
    expect(r).toMatchObject({ status: "resolved", identifiers: { compositeFigi: "BBG0ZZQT0001" } });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe("launch: identifier-only resolution through resolve_security (docs/roadmap/LAUNCH_CONFIGURATION.md)", () => {
  async function resolveIdOnly(identifier: { type: string; value: string }) {
    const { m, ctx, tools } = await setup();
    const { candidateResolverFor } = await import("@/securityData/candidates");
    const net = fakeNet();
    await tools.prepareToolCall(ctx, "resolve_security", { identifier }, candidateResolverFor({}, net));
    return { r: m.executeTool(ctx, "resolve_security", { identifier }), net };
  }

  it("names a candidate from its FIGI alone: no issuer name or industry, OpenFIGI as the source, and no SEC claim", async () => {
    const { r, net } = await resolveIdOnly({ type: "ticker", value: "ZZQT" });
    expect(r.isError, r.content).toBe(false);
    const out = JSON.parse(r.content);
    expect(out).toMatchObject({ candidate_ref: "candidate.C1", issuer_name: null, industry: null, identifiers: { composite_figi: "BBG0ZZQT0001", cik: null } });
    expect(out.sources.map((s: { source: string }) => s.source)).toEqual(["OpenFIGI (identifiers only)"]);
    expect(out.note).not.toMatch(/SEC|GICS/);
    expect(net.calls.filter((c) => /sec\.gov/.test(c.url))).toEqual([]);
  });

  it("an unknown or ambiguous identifier is refused without naming a source that wasn't asked; ambiguous asks for the ticker", async () => {
    const unknown = (await resolveIdOnly({ type: "ticker", value: "ZZNO" })).r;
    expect(unknown.isError).toBe(true);
    expect(unknown.content).not.toMatch(/SEC|EDGAR/);
    const ambiguous = (await resolveIdOnly({ type: "ticker", value: "ZZAM" })).r;
    expect(ambiguous.isError).toBe(true);
    expect(ambiguous.content).toMatch(/more than one listing/);
    expect(ambiguous.content).toMatch(/ticker/);
  });

  it("the tool's description promises no SEC lookup", async () => {
    const { copilotToolsFor } = await import("@/copilot/tools");
    const def = copilotToolsFor("allocation_proposal").find((t) => t.name === "resolve_security")!;
    expect(def.description).not.toMatch(/SEC|EDGAR|GICS/);
  });
});

describe("PR 6c-1: resolve_security", () => {
  it("names a resolved candidate by ref, the same ref for the same identifier", async () => {
    const { m, ctx, tools } = await setup();
    const r = await resolve(tools, m, ctx, { type: "ticker", value: "ZZQT" });
    expect(r.isError, r.content).toBe(false);
    const out = JSON.parse(r.content);
    expect(out).toMatchObject({ candidate_ref: "candidate.C1", issuer_name: "QUARTZLINE INSTRUMENTS INC", industry: { scheme: "SEC SIC", code: "3571" } });
    expect(out.note).toMatch(/no price/i);
    expect(JSON.parse((await resolve(tools, m, ctx, { type: "ticker", value: "zzqt" })).content).candidate_ref).toBe("candidate.C1");
  });

  it("an identifier that doesn't resolve is refused, so Claude can't invent a security", async () => {
    const { m, ctx, tools } = await setup();
    const r = await resolve(tools, m, ctx, { type: "ticker", value: "ZZXX" });
    expect(r.isError).toBe(true);
    expect(r.content).toMatch(/couldn't identify/i);
  });

  it("without a resolution Stratovell made, the tool says it couldn't check (the model can't supply one)", async () => {
    const { m, ctx } = await setup();
    const r = m.executeTool(ctx, "resolve_security", { identifier: { type: "ticker", value: "ZZQT" }, resolution: { status: "resolved" } });
    expect(r.isError).toBe(true);
    expect(r.content).toMatch(/couldn't be checked|isn't allowed|Unrecognized/i);
    expect(ctx.candidates.size).toBe(0);
  });

  it("a private share names no candidate: Claude describes one instead, and nothing is looked up", async () => {
    const { m, ctx, tools } = await setup("private");
    const { net, resolver } = await resolverOn();
    await tools.prepareToolCall(ctx, "resolve_security", { identifier: { type: "ticker", value: "ZZQT" } }, resolver);
    expect(net.calls).toEqual([]);
    const r = m.executeTool(ctx, "resolve_security", { identifier: { type: "ticker", value: "ZZQT" } });
    expect(r.isError).toBe(true);
    expect(r.content).toMatch(/private/i);
  });
});

describe("PR 6c-1: a decision with a candidate", () => {
  it("a resolved candidate is bought as a new destination in the account, funded by the group's sale, and is exploratory until reviewed", async () => {
    const { m, ctx, tools } = await setup();
    await resolve(tools, m, ctx, { type: "ticker", value: "ZZQT" });
    const r = m.executeTool(ctx, "propose_allocation", PROPOSE([BUY({ ref: "candidate.C1", asset_class: "equity" })]));
    expect(r.isError, r.content).toBe(false);
    const drafts = ctx.drafts as Rec[];
    const leg = candidateLeg(drafts);
    expect(leg.destination).toMatchObject({ accountId: ACC, assetClass: "equity", currency: "USD", candidate: { origin: "research", identifier: { type: "ticker", value: "ZZQT" }, suggested: { assetClass: "equity" } } });
    expect((leg.destination!.candidate as { resolution: { identifiers: { compositeFigi: string } } }).resolution.identifiers.compositeFigi).toBe("BBG0ZZQT0001");
    expect(ctx.allocation!.groups[0].problem).toBeNull();
    // Computed, not stored: no 6b marker, yet the decision is exploratory while the candidate is unreviewed.
    expect(leg.allocationLeg!.exploratory).toBeUndefined();
    const { isExploratory, candidateGaps } = await import("@/engines/allocationProposal");
    expect(drafts.every((d) => isExploratory(d as never, drafts as never))).toBe(true);
    expect(candidateGaps(leg as never, store(m).client).join(" ")).toMatch(/identification.*valuation.*classification/is);
    expect(JSON.parse(r.content).exploratory?.candidates ?? JSON.parse(r.content).candidates).toBeTruthy();
  });

  it("a candidate is funded like any new destination: without the account's eligible cash chosen, its group isn't feasible", async () => {
    const { m, ctx, tools } = await setup("security_specific", undefined, false);
    await resolve(tools, m, ctx, { type: "ticker", value: "ZZQT" });
    const r = m.executeTool(ctx, "propose_allocation", PROPOSE([BUY({ ref: "candidate.C1", asset_class: "equity" })]));
    expect(r.isError, r.content).toBe(false);
    expect(ctx.allocation!.groups[0].problem).toMatch(/eligible cash/);
    expect((ctx.drafts as Rec[]).some((d) => d.destination?.candidate)).toBe(false);
  });

  it("a candidate ref that wasn't resolved in this conversation refuses the whole decision", async () => {
    const { m, ctx } = await setup();
    const r = m.executeTool(ctx, "propose_allocation", PROPOSE([BUY({ ref: "candidate.C9", asset_class: "equity" })]));
    expect(r.isError).toBe(true);
    expect(r.content).toMatch(/candidate\.C9.*resolve_security/);
    expect(ctx.drafts).toHaveLength(0);
  });

  it("a candidate can only be bought", async () => {
    const { m, ctx, tools } = await setup();
    await resolve(tools, m, ctx, { type: "ticker", value: "ZZQT" });
    const g = BUY({ ref: "candidate.C1", asset_class: "equity" });
    (g.legs[1] as { change: string }).change = "reduce";
    const r = m.executeTool(ctx, "propose_allocation", PROPOSE([g]));
    expect(r.isError).toBe(true);
    expect(ctx.drafts).toHaveLength(0);
  });

  it("in a private share Claude describes a candidate; the advisor identifies it", async () => {
    const { m, ctx } = await setup("private");
    const r = m.executeTool(ctx, "propose_allocation", PROPOSE([BUY({ description: "A US single company in electronic instruments the advisor follows", asset_class: "equity" })]));
    expect(r.isError, r.content).toBe(false);
    const leg = candidateLeg(ctx.drafts as Rec[]);
    expect(leg.destination!.candidate).toMatchObject({ origin: "described", description: expect.stringMatching(/electronic instruments/) });
    expect(leg.destination!.candidate!.identifier).toBeUndefined();
    const { candidateGaps } = await import("@/engines/allocationProposal");
    expect(candidateGaps(leg as never, store(m).client).join(" ")).toMatch(/identifier/i);
  });

  it("a candidate the client restricted by name or by SEC SIC industry can't be bought", async () => {
    for (const restrict of [
      (m: M) => store(m).setDiscoveryAnswer("restrictedInvestments", { securities: ["ZZQT"] }),
      (m: M) => store(m).setDiscoveryAnswer("restrictedInvestments", { securities: [], categories: [{ kind: "industry", scheme: "sec_sic", value: "3571", label: "Electronic Computers", appliesTo: "new_purchases" }] }),
    ]) {
      const { m, ctx, tools } = await setup("security_specific", (mm) => {
        restrict(mm);
        store(mm).reviewDiscoveryAnswers(["restrictedInvestments"]);
      });
      await resolve(tools, m, ctx, { type: "ticker", value: "ZZQT" });
      const r = m.executeTool(ctx, "propose_allocation", PROPOSE([BUY({ ref: "candidate.C1", asset_class: "equity" })]));
      expect(r.isError, r.content).toBe(false);
      expect(ctx.allocation!.groups[0].problem).toMatch(/restricted/i);
    }
  });
});

describe("PR 6c-1: the advisor's review makes it executable", () => {
  async function added() {
    const { m, ctx, tools } = await setup();
    await resolve(tools, m, ctx, { type: "ticker", value: "ZZQT" });
    m.executeTool(ctx, "propose_allocation", PROPOSE([BUY({ ref: "candidate.C1", asset_class: "equity" })]));
    store(m).addDraftEdit(ctx.drafts as never);
    const ids = (ctx.drafts as Rec[]).map((d) => d.id);
    return { m, ids, legId: candidateLeg(ctx.drafts as Rec[]).id };
  }
  const recs = (m: M) => store(m).recommendations as unknown as Rec[];

  it("unreviewed: Approve all and a single approval leave every record unapproved; readiness fails if one is approved anyway", async () => {
    const { m, ids, legId } = await added();
    expect(store(m).approveAllRecommendations(ids)).toBe(0);
    const leg = recs(m).find((r) => r.id === legId)!;
    store(m).addDraftEdit({ ...leg, approvedByAdvisor: true, status: "approved", includeInPdf: true } as never);
    expect(recs(m).find((r) => r.id === legId)!.approvedByAdvisor).toBe(false);
    m.useAtlasStore.setState({ recommendations: recs(m).map((r) => (ids.includes(r.id) ? { ...r, approvedByAdvisor: true, status: "approved", includeInPdf: true } : r)) as never });
    expect(m.workspaceReadiness(store(m) as never, NOW).find((c) => c.code === "allocation_executable")?.passed).toBe(false);
  });

  it("the review is validated: an AI classification, a non-positive price or a bad date is refused, and it never approves", async () => {
    const { m, legId } = await added();
    const bad = [
      { ...REVIEW, classification: { ...REVIEW.classification, source: "ai_suggested" } },
      { ...REVIEW, valuation: { ...REVIEW.valuation, price: 0 } },
      { ...REVIEW, valuation: { ...REVIEW.valuation, asOf: "26/11/2026" } },
      { ...REVIEW, valuation: { ...REVIEW.valuation, source: "" } },
    ];
    for (const b of bad) expect(store(m).reviewCandidate(legId, b as never).ok).toBe(false);
    expect(store(m).reviewCandidate("rec_missing", REVIEW as never).ok).toBe(false);
    const ok = store(m).reviewCandidate(legId, REVIEW as never);
    expect(ok.ok).toBe(true);
    const leg = recs(m).find((r) => r.id === legId)!;
    expect(leg.approvedByAdvisor).toBe(false);
    expect(leg.destination!.candidate!.review).toMatchObject({ valuation: REVIEW.valuation, classification: REVIEW.classification, identifiedAt: expect.any(String) });
  });

  it("reviewed: the gaps clear, the decision is executable, Approve all approves it and readiness passes", async () => {
    const { m, ids, legId } = await added();
    expect(store(m).reviewCandidate(legId, REVIEW as never).ok).toBe(true);
    const { candidateGaps, isExploratory } = await import("@/engines/allocationProposal");
    const all = recs(m);
    expect(candidateGaps(all.find((r) => r.id === legId) as never, store(m).client)).toEqual([]);
    expect(all.filter((r) => ids.includes(r.id)).some((r) => isExploratory(r as never, all as never))).toBe(false);
    expect(store(m).approveAllRecommendations(ids)).toBe(ids.length);
    expect(m.workspaceReadiness(store(m) as never, NOW).find((c) => c.code === "allocation_executable")?.passed).toBe(true);
  });

  it("a v13 backup carries the candidate and its review", async () => {
    const { m, legId } = await added();
    store(m).reviewCandidate(legId, REVIEW as never);
    const opts = { disclosureIds: m.DISCLOSURE_LIBRARY.map((d: { id: string }) => d.id) };
    const parsed = m.parseBackup(m.serializeBackup(m.createBackup(store(m), NOW)), opts);
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    const leg = (parsed.backup.engagement.recommendations as unknown as Rec[]).find((r) => r.id === legId)!;
    expect(leg.destination!.candidate).toMatchObject({ origin: "research", review: { classification: { source: "sec_edgar" } } });
  });
});

describe("Codex review of ac050d7", () => {
  const SIC_3571 = { kind: "industry", scheme: "sec_sic", value: "3571", label: "Electronic Computers", appliesTo: "new_purchases" };
  const CATEGORY = { kind: "industry", scheme: "advisor_category", value: "Hardware", label: "Hardware", appliesTo: "new_purchases" };
  async function described(categories: unknown[]) {
    const { m, ctx } = await setup("private", (mm) => {
      store(mm).setDiscoveryAnswer("restrictedInvestments", { securities: [], categories: categories as never });
      store(mm).reviewDiscoveryAnswers(["restrictedInvestments"]);
    });
    const r = m.executeTool(ctx, "propose_allocation", PROPOSE([BUY({ description: "A US single company in electronic instruments the advisor follows", asset_class: "equity" })]));
    expect(r.isError, r.content).toBe(false);
    store(m).addDraftEdit(ctx.drafts as never);
    return { m, legId: candidateLeg(ctx.drafts as Rec[]).id };
  }
  const own = (extra: Record<string, unknown> = {}) => ({ identifier: { type: "ticker", value: "ZZQX" }, valuation: REVIEW.valuation, classification: { source: "advisor", assetClass: "equity", securityType: "stock", ...extra } });
  const gaps = async (m: M, id: string) => {
    const { candidateGaps } = await import("@/engines/allocationProposal");
    return candidateGaps(store(m).recommendations.find((r: { id: string }) => r.id === id) as never, store(m).client);
  };

  it("an SEC SIC restriction stays unchecked while the only industry recorded is in another scheme", async () => {
    const { m, legId } = await described([SIC_3571]);
    expect(store(m).reviewCandidate(legId, own({ industry: { scheme: "advisor_category", label: "Instruments" } }) as never).ok).toBe(true);
    expect((await gaps(m, legId)).join(" ")).toMatch(/can't be checked/);
    // Launch configuration: what to record is named without SEC (docs/roadmap/LAUNCH_CONFIGURATION.md).
    expect((await gaps(m, legId)).join(" ")).toMatch(/industry code \(SIC\)/);
    expect((await gaps(m, legId)).join(" ")).not.toMatch(/SEC|GICS/);
  });

  it("the advisor can record the SEC SIC code themselves, kept as their own entry, and the restriction is then checked", async () => {
    const { m, legId } = await described([SIC_3571]);
    expect(store(m).reviewCandidate(legId, own({ industry: { scheme: "sec_sic", code: "35A1", label: "x" } }) as never).ok).toBe(false);
    expect(store(m).reviewCandidate(legId, own({ industry: { scheme: "licensed_vendor", label: "x" } }) as never).ok).toBe(false);
    expect(store(m).reviewCandidate(legId, own({ industry: { scheme: "sec_sic", code: "2834", label: "Anything typed" } }) as never).ok).toBe(true);
    const rec = store(m).recommendations.find((r: { id: string }) => r.id === legId) as Rec;
    expect(rec.destination!.candidate!.review).toMatchObject({ classification: { source: "advisor", industry: { scheme: "sec_sic", code: "2834", label: "Entered by the advisor" } } });
    expect(await gaps(m, legId)).toEqual([]);
    expect(store(m).reviewCandidate(legId, own({ industry: { scheme: "sec_sic", code: "3571", label: "" } }) as never).ok).toBe(true);
    expect((await gaps(m, legId)).join(" ")).toMatch(/restricted industry/);
  });

  it("an advisor-category restriction is checked against the advisor's category, whatever the classification source", async () => {
    const { m, legId } = await described([CATEGORY]);
    expect(store(m).reviewCandidate(legId, own() as never).ok).toBe(true);
    expect((await gaps(m, legId)).join(" ")).toMatch(/can't be checked/);
    expect(store(m).reviewCandidate(legId, own({ advisorCategory: "Software" }) as never).ok).toBe(true);
    expect(await gaps(m, legId)).toEqual([]);
    expect(store(m).reviewCandidate(legId, own({ advisorCategory: " hardware " }) as never).ok).toBe(true);
    expect((await gaps(m, legId)).join(" ")).toMatch(/restricted industry/);
  });

  it("a duplicated alternative is its own decision: reviewing its candidate makes it executable without the original's review", async () => {
    const { m, ctx, tools } = await setup();
    await resolve(tools, m, ctx, { type: "ticker", value: "ZZQT" });
    m.executeTool(ctx, "propose_allocation", PROPOSE([BUY({ ref: "candidate.C1", asset_class: "equity" })]));
    store(m).addDraftEdit(ctx.drafts as never);
    const originalIds = (ctx.drafts as Rec[]).map((d) => d.id);
    store(m).duplicateDraft("Copy");
    const copyIds = store(m).workingDraft.memberIds as string[];
    const all = () => store(m).recommendations as unknown as (Rec & { linked?: { groupId: string } })[];
    const copies = all().filter((r) => copyIds.includes(r.id));
    const originals = all().filter((r) => originalIds.includes(r.id));
    // The copies' groups are new, consistently: each leg's group is one of the copied strategy's groups.
    const origGroups = new Set(originals.flatMap((r) => [r.allocationLeg?.groupId, ...((r.allocationStrategy as { groupIds?: string[] })?.groupIds ?? [])]).filter(Boolean));
    const copyStrategy = copies.find((r) => r.allocationStrategy) as unknown as { allocationStrategy: { groupIds: string[] } } | undefined;
    for (const r of copies.filter((x) => x.allocationLeg)) {
      expect(origGroups.has(r.allocationLeg!.groupId)).toBe(false);
      if (copyStrategy) expect(copyStrategy.allocationStrategy.groupIds).toContain(r.allocationLeg!.groupId);
      if (r.linked) expect(r.linked.groupId).toBe(r.allocationLeg!.groupId);
    }
    expect(store(m).reviewCandidate(candidateLeg(copies).id, REVIEW as never).ok).toBe(true);
    const { isExploratory } = await import("@/engines/allocationProposal");
    expect(all().filter((r) => copyIds.includes(r.id)).some((r) => isExploratory(r as never, all() as never, store(m).client))).toBe(false);
    expect(all().filter((r) => originalIds.includes(r.id)).every((r) => isExploratory(r as never, all() as never, store(m).client))).toBe(true);
    expect(store(m).approveAllRecommendations(copyIds)).toBe(copyIds.length);
  });
});
