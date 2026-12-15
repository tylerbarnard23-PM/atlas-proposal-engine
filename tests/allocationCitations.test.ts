import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOW, store } from "./support/allocationFixture";
import { setup } from "./support/mcpShareFixture";

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

// PR 5c (docs/roadmap/MCP_EVIDENCE.md, R17 to R21): Claude cites the evidence register's refs in propose_allocation.
// Stratovell checks each against the shared revision, refuses what isn't reviewed, current or usable, stores the refs
// with their hashes, and later says which facts changed since Claude saw them. Fictional data only.

const storage = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k), clear: () => storage.clear(), key: () => null, length: 0 });

beforeEach(() => {
  vi.resetModules();
  storage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

type M = Awaited<ReturnType<typeof setup>>["m"];
type Scope = { positions: { holding_id: string; holding_ref: string; asset_class: string; current: number }[] };
type Evidence = { questions: { ref: string; cite: string; state: string }[]; capacity: { ref: string; cite: string; value: number | null }[]; gaps: { ref: string; cite: string }[] };

/** Claude's view through a salted share, with the two reads (and the evidence read) delivered on an earlier turn. */
async function shared(edit?: (m: M) => void) {
  const s = await setup();
  edit?.(s.m);
  const { copilotRequest } = await import("@/copilot/request");
  const snapshot = copilotRequest(store(s.m), "").snapshot;
  const { inputs } = s.C.connectorShare(snapshot, { salt: "s".repeat(32) });
  const T = await import("@/copilot/tools");
  const ctx = new T.CopilotContext(inputs, NOW);
  ctx.task = "allocation_proposal";
  const read = <R>(name: string) => {
    const r = T.executeTool(ctx, name, {});
    expect(r.isError, r.content).toBe(false);
    return JSON.parse(r.content) as R;
  };
  read("get_portfolio_overview");
  const scope = read<Scope>("get_scope_overview");
  const evidence = read<Evidence>("get_client_evidence");
  ctx.turn = 1;
  const equity = scope.positions.find((p) => p.asset_class === "equity")!;
  const bonds = scope.positions.find((p) => p.asset_class === "fixed_income")!;
  const decide = (extra: Record<string, unknown> = {}, group: Record<string, unknown> = {}) =>
    T.executeTool(ctx, "propose_allocation", {
      outcome: "propose_changes",
      headline: "Hold more cash from the existing bond fund",
      rationale: "Moving part of the bond fund to cash keeps growth as the aim while holding a little more ready money.",
      client_basis: [{ ref: "client.objectives", supports: "Growth stays the primary objective, so the equity share is left as it is." }],
      proposed_weights: [
        { asset_class: "equity", pct: 70 },
        { asset_class: "fixed_income", pct: 15 },
        { asset_class: "cash", pct: 15 },
      ],
      alternative: { summary: "Keep today's mix: it fits the growth objective but holds less ready money." },
      groups: [
        {
          title: "Trim the bond fund into cash",
          rationale: "Reduce the existing bond fund and keep the proceeds as cash in the same account.",
          legs: [{ holding_id: bonds.holding_id, change: "reduce", amount: 50_000 }],
          evidence: ["risk.willingness", bonds.holding_ref],
          objective: "client.objectives",
          assumptions: ["The bond fund's recorded value is current."],
          judgement: "Holding more cash is a judgement about flexibility, not a figure the brief sets.",
          trade_offs: "A little less income for more money ready to use.",
          ...group,
        },
      ],
      ...extra,
    });
  return { ...s, snapshot, inputs, ctx, T, scope, evidence, equity, bonds, decide };
}
const strategyOf = (ctx: InstanceType<typeof import("@/copilot/tools").CopilotContext>) => ctx.drafts.find((d) => d.allocationStrategy)!.allocationStrategy!;
const hashOf = (e: Evidence, ref: string) => e.questions.find((q) => q.ref === ref)?.cite.split("@")[1];

describe("PR 5c: citations by reference in propose_allocation", () => {
  it("a basis cited by ref is quoted for a client question and recorded with the register's hash", async () => {
    const { decide, ctx, evidence } = await shared();
    const r = decide();
    expect(r.isError, r.content).toBe(false);
    const s = strategyOf(ctx);
    // The client-question ref still quotes the recorded answer where the card and PDF read it.
    expect(s.clientBasis?.map((b) => b.question)).toEqual(["objectives"]);
    expect(s.citations?.schema).toBe("stratovell-evidence-v1");
    expect(s.citations?.basis).toEqual([{ ref: "client.objectives", hash: hashOf(evidence, "client.objectives"), supports: expect.stringMatching(/Growth stays/) }]);
  });

  it("each group's evidence, objective, assumptions, judgement, trade-offs and gaps are stored apart, keyed by the group", async () => {
    const { decide, ctx, evidence, bonds } = await shared();
    const gap = evidence.gaps[0];
    const r = decide({ uncertainties: ["Whether the client will add savings this year."] }, { unresolved: [gap.ref] });
    expect(r.isError, r.content).toBe(false);
    const s = strategyOf(ctx);
    expect(ctx.allocation?.groups.map((g) => g.problem)).toEqual([null]);
    expect(s.groupIds).toHaveLength(1);
    const g = s.citations!.groups[0];
    expect(g.groupId).toBe(s.groupIds[0]);
    expect(g.evidence.map((x) => x.ref)).toEqual(["risk.willingness", bonds.holding_ref.split("@")[0]]);
    expect(g.evidence.every((x) => /^[0-9a-f]{8}$/.test(x.hash))).toBe(true);
    expect(g.objective).toEqual({ ref: "client.objectives", hash: hashOf(evidence, "client.objectives") });
    expect(g.assumptions).toEqual(["The bond fund's recorded value is current."]);
    expect(g.judgement).toMatch(/judgement about flexibility/);
    expect(g.tradeOffs).toMatch(/less income/);
    expect(g.unresolved).toEqual([{ ref: gap.ref, hash: gap.cite.split("@")[1] }]);
    expect(s.citations!.uncertainties).toEqual(["Whether the client will add savings this year."]);
  });

  it("refuses a citation the share doesn't name, one that changed, and one in the wrong place, with the reason", async () => {
    const { decide, ctx, evidence } = await shared();
    const refused = (extra: Record<string, unknown>, group: Record<string, unknown> = {}) => {
      const r = decide(extra, group);
      expect(r.isError).toBe(true);
      expect(ctx.allocation).toBeNull();
      return r.content;
    };
    expect(refused({ client_basis: [{ ref: "client.nonsense", supports: "A fact the share never named." }] })).toMatch(/client\.nonsense.*doesn't name/);
    expect(refused({}, { evidence: ["holding.H99", "risk.willingness"] })).toMatch(/holding\.H99.*doesn't name/);
    expect(refused({ client_basis: [{ ref: "client.objectives@00000000", supports: "A stale hash for a real fact." }] })).toMatch(/client\.objectives.*changed since/);
    expect(refused({}, { evidence: [evidence.gaps[0].ref, "risk.willingness"] })).toMatch(/gap.*unresolved/);
    expect(refused({}, { unresolved: ["client.objectives"] })).toMatch(/unresolved.*gap\.\* or conflict\.\*/);
    expect(refused({}, { objective: "holding.H1" })).toMatch(/objective.*client\.\*/);
    expect(refused({ client_basis: [{ ref: "holding.H1", supports: "A holding is not something the client said." }] })).toMatch(/client_basis.*client\.\*, risk\.\* or capacity\.\*/);
    expect(refused({ client_basis: [{ supports: "Neither a question nor a ref was given here." }] })).toMatch(/question or a ref/);
  });

  it("refuses an answer withheld until reviewed, Declined, or a capacity fact that can't be calculated", async () => {
    const { decide, ctx, evidence } = await shared((m) => {
      store(m).setDiscoveryState("behaviour", "declined", "The client preferred not to say.");
      store(m).reviewDiscoveryAnswers(["behaviour"]);
    });
    const refused = (ref: string) => {
      const r = decide({ client_basis: [{ ref, supports: "Cited to check that Stratovell refuses it." }] });
      expect(r.isError).toBe(true);
      expect(ctx.allocation).toBeNull();
      return r.content;
    };
    // Recorded after the review: withheld whole (5a), so Claude never had its value.
    expect(evidence.questions.find((q) => q.ref === "client.cash_flow")?.state).toBe("withheld_until_reviewed");
    expect(refused("client.cash_flow")).toMatch(/Income and expenses.*isn't reviewed/);
    expect(refused("client.behaviour")).toMatch(/declined.*stays unknown/i);
    const missing = evidence.capacity.find((f) => f.value == null && f.ref !== "capacity.investable_assets")!;
    expect(refused(missing.ref)).toMatch(/can't be calculated/);
    const calculated = evidence.capacity.find((f) => f.value != null)!;
    const ok = decide({ client_basis: [{ ref: calculated.cite, supports: "A calculated capacity fact supports the shift." }] });
    expect(ok.isError, ok.content).toBe(false);
  });

  it("R18: under v2 every group cites a client or risk ref; the earlier rules accept a group without one", async () => {
    const { decide, ctx, bonds } = await shared();
    const bare = { evidence: [bonds.holding_ref], objective: undefined };
    expect(ctx.citationRules).toBe(2);
    const r = decide({}, bare);
    expect(r.isError).toBe(true);
    expect(r.content).toMatch(/group 1.*client\.\* or risk\.\*/i);
    ctx.citationRules = 1;
    const old = decide({}, { evidence: undefined, objective: undefined, assumptions: undefined, judgement: undefined, trade_offs: undefined });
    expect(old.isError, old.content).toBe(false);
  });

  it("the figures in Claude's judgement, trade-offs, assumptions and uncertainties are checked like the rationale", async () => {
    const { decide, ctx } = await shared();
    expect(decide({ uncertainties: ["Whether USD 777,777 arrives this year."] }, { judgement: "The equity fund is worth USD 999,999." }).isError).toBe(false);
    const { connectorResult } = await import("@/server/connector/session");
    const result = connectorResult(ctx, { claude: true, engagement: {} as never });
    expect(result.figures.unsupported.join(" ")).toMatch(/999,999/);
    expect(result.figures.unsupported.join(" ")).toMatch(/777,777/);
  });
});

describe("PR 5c: replay keeps earlier recorded calls on their own rules", () => {
  it("a recorded decision without v replays under the earlier rules; a new call and a v:2 call are strict", async () => {
    const { inputs, bonds } = await shared();
    const S = await import("@/server/connector/session");
    const reads = [
      { name: "get_portfolio_overview", arguments: {} },
      { name: "get_scope_overview", arguments: {} },
    ];
    const decision = {
      outcome: "propose_changes",
      headline: "Hold more cash from the existing bond fund",
      rationale: "Moving part of the bond fund to cash keeps growth as the aim.",
      client_basis: [{ question: "objectives", supports: "Growth stays the primary objective, so the equity share stays." }],
      proposed_weights: [
        { asset_class: "equity", pct: 70 },
        { asset_class: "fixed_income", pct: 15 },
        { asset_class: "cash", pct: 15 },
      ],
      alternative: { summary: "Keep today's mix." },
      groups: [{ title: "Trim the bond fund", rationale: "Reduce the bond fund and keep the proceeds as cash.", legs: [{ holding_id: bonds.holding_id, change: "reduce", amount: 50_000 }] }],
    };
    expect(S.replay(inputs as never, [...reads, { name: "propose_allocation", arguments: decision }], NOW).allocation).not.toBeNull();
    expect(S.replay(inputs as never, [...reads, { name: "propose_allocation", arguments: decision, v: 2 }], NOW).allocation).toBeNull();
    const now = S.callTool(inputs as never, reads, "propose_allocation", decision, NOW);
    expect(now.isError).toBe(true);
    expect(now.text).toMatch(/client\.\* or risk\.\*/);
  });
});

describe("PR 5c: changed since Claude saw it", () => {
  it("R19: holding and account hashes are the same on the salted share and on the browser's own copy", async () => {
    const s = await setup();
    const { copilotRequest } = await import("@/copilot/request");
    const snapshot = copilotRequest(store(s.m), "").snapshot;
    const { evidenceRegister } = await import("@/copilot/evidenceRegister");
    const salted = evidenceRegister(s.C.connectorShare(snapshot, { salt: "s".repeat(32) }).inputs).refs;
    const plain = evidenceRegister(s.C.connectorInputs(snapshot)).refs;
    const kinds = [...salted.keys()].filter((r) => /^(holding|account)\./.test(r));
    expect(kinds.length).toBeGreaterThan(3);
    for (const ref of kinds) expect(plain.get(ref), ref).toBe(salted.get(ref));
  });

  it("marks an answer changed after the decision, keeps unchanged facts current, and names a ref the workspace lost", async () => {
    const { decide, ctx, m } = await shared();
    expect(decide().isError).toBe(false);
    const citations = strategyOf(ctx).citations!;
    const { citableFacts, citationStatus } = await import("@/copilot/citations");
    const { copilotRequest } = await import("@/copilot/request");
    const browser = () => citableFacts(copilotRequest(store(m), "").snapshot, NOW);
    const before = citationStatus(citations, browser());
    expect([...before.values()].every((v) => v === "current"), JSON.stringify([...before])).toBe(true);
    store(m).setDiscoveryAnswer("objectives", { primary: "preserve_wealth", secondary: [] });
    store(m).reviewDiscoveryAnswers(["objectives"]);
    const after = citationStatus(citations, browser());
    expect(after.get("client.objectives")).toBe("changed");
    expect(after.get("risk.willingness")).toBe("current");
    m.useAtlasStore.setState({ holdings: store(m).holdings.filter((h) => h.assetClass !== "cash") as never });
    expect(citationStatus({ ...citations, basis: [...citations.basis, { ref: "holding.H3", hash: "00000000", supports: "x" }] }, browser()).get("holding.H3")).toBe("gone");
  });
});

describe("PR 5c: the strategy record and backups", () => {
  it("a citation for a group the strategy doesn't keep is a record problem", async () => {
    const { decide, ctx } = await shared();
    expect(decide().isError).toBe(false);
    const s = strategyOf(ctx);
    const { strategyRecordProblems } = await import("@/engines/allocationProposal");
    expect(strategyRecordProblems(s)).toEqual([]);
    expect(strategyRecordProblems({ ...s, citations: { ...s.citations!, groups: [{ ...s.citations!.groups[0], groupId: "grp_elsewhere" }] } }).join(" ")).toMatch(/citations.*group/i);
  });

  it("a v13 backup keeps the citations; a v12 backup carrying them is refused", async () => {
    const { m } = await shared();
    const T = await import("@/copilot/tools");
    const { copilotRequest } = await import("@/copilot/request");
    // The in-app path: the advisor's own IDs, so the strategy can be stored and backed up.
    const ctx = new T.CopilotContext(copilotRequest(store(m), "").snapshot, NOW);
    ctx.task = "allocation_proposal";
    const scope = JSON.parse(T.executeTool(ctx, "get_scope_overview", {}).content) as Scope;
    T.executeTool(ctx, "get_portfolio_overview", {});
    ctx.turn = 1;
    const fi = scope.positions.find((p) => p.asset_class === "fixed_income")!;
    const r = T.executeTool(ctx, "propose_allocation", {
      outcome: "propose_changes",
      headline: "Trim the bond fund",
      rationale: "A modest trim of the bond fund into cash keeps growth as the aim.",
      client_basis: [{ ref: "client.objectives", supports: "Growth stays the primary objective, so the equity share stays." }],
      proposed_weights: [
        { asset_class: "equity", pct: 70 },
        { asset_class: "fixed_income", pct: 15 },
        { asset_class: "cash", pct: 15 },
      ],
      alternative: { summary: "Keep today's mix." },
      groups: [{ title: "Trim the bond fund", rationale: "Reduce the bond fund and keep the proceeds as cash.", legs: [{ holding_id: fi.holding_id, change: "reduce", amount: 50_000 }], evidence: ["risk.willingness"], judgement: "A judgement, kept apart." }],
    });
    expect(r.isError, r.content).toBe(false);
    m.useAtlasStore.setState({ recommendations: ctx.drafts as never });
    const ids = { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) };
    const text = m.serializeBackup(m.createBackup(store(m), NOW));
    const parsed = m.parseBackup(text, ids);
    expect(parsed.ok, parsed.ok ? "" : parsed.errors.join("\n")).toBe(true);
    const restored = parsed.ok ? parsed.backup.engagement.recommendations.find((x) => x.allocationStrategy)! : null;
    expect(restored?.allocationStrategy?.citations?.groups[0].judgement).toBe("A judgement, kept apart.");
    const older = JSON.parse(text);
    older.workspaceVersion = 12;
    delete older.engagement.classifications;
    expect(m.parseBackup(JSON.stringify(older), ids).ok).toBe(false);
    for (const x of older.engagement.recommendations) if (x.allocationStrategy) delete x.allocationStrategy.citations;
    expect(m.parseBackup(JSON.stringify(older), ids).ok).toBe(true);
  });
  it("Codex review of b074d41: a duplicated alternative's strategy cites its own new groups, so its backup restores", async () => {
    const { m } = await shared();
    const T = await import("@/copilot/tools");
    const { copilotRequest } = await import("@/copilot/request");
    const ctx = new T.CopilotContext(copilotRequest(store(m), "").snapshot, NOW);
    ctx.task = "allocation_proposal";
    const scope = JSON.parse(T.executeTool(ctx, "get_scope_overview", {}).content) as Scope;
    T.executeTool(ctx, "get_portfolio_overview", {});
    ctx.turn = 1;
    const fi = scope.positions.find((p) => p.asset_class === "fixed_income")!;
    const r = T.executeTool(ctx, "propose_allocation", {
      outcome: "propose_changes",
      headline: "Trim the bond fund",
      rationale: "A modest trim of the bond fund into cash keeps growth as the aim.",
      client_basis: [{ ref: "client.objectives", supports: "Growth stays the primary objective, so the equity share stays." }],
      proposed_weights: [
        { asset_class: "equity", pct: 70 },
        { asset_class: "fixed_income", pct: 15 },
        { asset_class: "cash", pct: 15 },
      ],
      alternative: { summary: "Keep today's mix." },
      groups: [{ title: "Trim the bond fund", rationale: "Reduce the bond fund and keep the proceeds as cash.", legs: [{ holding_id: fi.holding_id, change: "reduce", amount: 50_000 }], evidence: ["risk.willingness"], judgement: "A judgement, kept apart." }],
    });
    expect(r.isError, r.content).toBe(false);
    const drafts = ctx.drafts as never as { id: string }[];
    m.useAtlasStore.setState((s: ReturnType<typeof store>) => ({ recommendations: ctx.drafts as never, workingDraft: { ...s.workingDraft, memberIds: drafts.map((d) => d.id) } }));
    store(m).duplicateDraft("Copy");
    const strategies = store(m).recommendations.filter((x) => x.allocationStrategy).map((x) => x.allocationStrategy!);
    expect(strategies).toHaveLength(2);
    const copy = strategies[1];
    expect(copy.groupIds).not.toEqual(strategies[0].groupIds);
    expect(copy.citations!.groups.map((g) => g.groupId)).toEqual(copy.groupIds);
    const { strategyRecordProblems } = await import("@/engines/allocationProposal");
    expect(strategyRecordProblems(copy)).toEqual([]);
    const ids = { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) };
    const parsed = m.parseBackup(m.serializeBackup(m.createBackup(store(m), NOW)), ids);
    expect(parsed.ok, parsed.ok ? "" : parsed.errors.join("\n")).toBe(true);
  });
});

describe("PR 5 (R13, R23): simulate_scope_change reports how the change moves the alternative's exposures", () => {
  type Sim = { exposure: { basis: string; coverage_after: Record<string, number | null>; changes: { dimension: string; label: string; before_pct: number | null; after_pct: number | null; delta_pts: number | null }[] } };
  const simulateBonds = (T: typeof import("@/copilot/tools"), ctx: InstanceType<typeof import("@/copilot/tools").CopilotContext>, id: string) => {
    const r = T.executeTool(ctx, "simulate_scope_change", { holding_id: id, change: "reduce", amount: 50_000 });
    expect(r.isError, r.content).toBe(false);
    return JSON.parse(r.content) as Sim;
  };

  it("through the share: the bond fund's trim lowers fixed income and raises cash, from the same engine get_exposures reads", async () => {
    const { T, ctx, bonds } = await shared();
    const sim = simulateBonds(T, ctx, bonds.holding_id);
    expect(sim.exposure.basis).toMatch(/proposed mix of the active alternative.*before and after this change/i);
    const asset = sim.exposure.changes.filter((c) => c.dimension === "asset_class");
    const fixed = asset.find((c) => /fixed income/i.test(c.label))!;
    const cash = asset.find((c) => /cash/i.test(c.label))!;
    expect(fixed.after_pct! - fixed.before_pct!).toBeCloseTo(fixed.delta_pts!, 1);
    expect(fixed.delta_pts!).toBeLessThan(0);
    expect(cash.delta_pts!).toBeGreaterThan(0);
    // Only buckets that move are listed; equity doesn't.
    expect(asset.some((c) => /equit/i.test(c.label))).toBe(false);
    // Unchanged after simulating: nothing is saved, so get_exposures still reads the alternative as it was.
    const x = JSON.parse(T.executeTool(ctx, "get_exposures", {}).content) as { dimensions: { dimension: string; buckets: { label: string; proposed_pct: number | null }[] }[] };
    expect(x.dimensions.find((d) => d.dimension === "asset_class")!.buckets.find((b) => /fixed income/i.test(b.label))!.proposed_pct).toBe(fixed.before_pct);
  });

  it("in the browser's own run (no share): the same block, by the workspace's own holding IDs", async () => {
    const s = await setup();
    const { copilotRequest } = await import("@/copilot/request");
    const T = await import("@/copilot/tools");
    const ctx = new T.CopilotContext(copilotRequest(store(s.m), "").snapshot, NOW);
    const scope = (JSON.parse(T.executeTool(ctx, "get_scope_overview", {}).content) as Scope).positions;
    const bond = { id: scope.find((p) => p.asset_class === "fixed_income")!.holding_id };
    expect(store(s.m).holdings.some((h) => h.id === bond.id)).toBe(true);
    const sim = simulateBonds(T, ctx, bond.id);
    expect(sim.exposure.changes.find((c) => c.dimension === "asset_class" && /fixed income/i.test(c.label))!.delta_pts!).toBeLessThan(0);
  });
});

