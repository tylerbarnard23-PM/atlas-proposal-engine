import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOW, store } from "./support/allocationFixture";
import { SECRET, setup } from "./support/mcpShareFixture";

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

// PR 5b (docs/roadmap/MCP_EVIDENCE.md): the evidence register and the two new read tools. Every fact Claude may rely
// on has a stable reference with the hash of what it names, read from the shared inputs only. Fictional data only.

const storage = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k), clear: () => storage.clear(), key: () => null, length: 0 });

beforeEach(() => {
  vi.resetModules();
  storage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

type Q = { ref: string; cite: string; question: string; section: string; requirement: string; state: string; value?: unknown; note?: string; reviewed_at?: string; items?: { ref: string; cite: string; value: unknown }[] };
type Evidence = {
  evidence_schema: string;
  input_revision: string;
  questions: Q[];
  risk: Record<"willingness" | "capacity" | "overall", { ref: string; cite: string; same_as: string; state: string; level?: string; rationale?: string }> & { external: { ref: string; cite: string; value: unknown }[] };
  gaps: { ref: string; cite: string; blocking: boolean; text: string }[];
  conflicts: { ref: string; cite: string; text: string }[];
  restrictions: { ref: string; cite: string; kind: string; value: string }[];
};
const CITE = /^[a-z_.0-9A-Z]+@[0-9a-f]{8}$/;

/** Claude's view through a share: the server's context over the shared inputs. */
async function shared(edit?: (m: Awaited<ReturnType<typeof setup>>["m"]) => void, share?: import("@/copilot/connectorInputs").ShareSettings) {
  const s = await setup();
  edit?.(s.m);
  const { copilotRequest } = await import("@/copilot/request");
  const snapshot = copilotRequest(store(s.m), "").snapshot;
  const { inputs } = s.C.connectorShare(snapshot, { salt: "s".repeat(32), ...(share ? { share } : {}) });
  const T = await import("@/copilot/tools");
  const ctx = new T.CopilotContext(inputs, NOW);
  const call = <T>(name: string, input: object = {}) => {
    const r = T.executeTool(ctx, name, input);
    expect(r.isError, r.content).toBe(false);
    return { text: r.content, json: JSON.parse(r.content) as T };
  };
  return { ...s, inputs, snapshot, ctx, call, T };
}
const q = (e: Evidence, id: string) => e.questions.find((x) => x.question === id)!;

describe("PR 5b: get_client_evidence", () => {
  it("names each question by a snake-case ref with the hash of what it names, its state and its structured value", async () => {
    const { call, ctx } = await shared();
    const { json: e } = call<Evidence>("get_client_evidence");
    expect(e.evidence_schema).toBe("stratovell-evidence-v1");
    expect(e.input_revision).toBe(ctx.context.inputRevision);
    for (const x of e.questions) {
      expect(x.cite).toMatch(CITE);
      expect(x.cite.startsWith(`${x.ref}@`)).toBe(true);
    }
    const household = q(e, "household");
    expect(household).toMatchObject({ ref: "client.household", section: "A", requirement: "recommended", state: "reviewed" });
    expect((household.value as { members: { relationship: string }[] }).members.map((m) => m.relationship)).toEqual(["client", "spouse_partner"]);
    expect(household.reviewed_at).toBeTruthy();
    expect(q(e, "lossWillingness").ref).toBe("client.loss_willingness");
    expect(q(e, "securitiesToRetain").ref).toBe("client.securities_to_retain");
    expect(q(e, "timeHorizon")).toMatchObject({ state: "reviewed", value: { years: 20 } });
  });

  it("an answer recorded after the review is withheld until reviewed, with no value", async () => {
    const { call } = await shared();
    const cashFlow = q(call<Evidence>("get_client_evidence").json, "cashFlow");
    expect(cashFlow).toMatchObject({ ref: "client.cash_flow", state: "withheld_until_reviewed" });
    expect(cashFlow.value).toBeUndefined();
  });

  it("Unknown and Declined are states with their note, never a value or a default", async () => {
    const { call } = await shared((m) => {
      store(m).setDiscoveryState("experience", "declined", "Prefers not to say.");
      store(m).setDiscoveryState("preferences", "unknown", "Will decide after the meeting.");
      store(m).reviewDiscoveryAnswers(["experience", "preferences"]);
    });
    const e = call<Evidence>("get_client_evidence").json;
    expect(q(e, "experience")).toMatchObject({ state: "declined", note: "Prefers not to say." });
    expect(q(e, "preferences")).toMatchObject({ state: "unknown", note: "Will decide after the meeting." });
    expect("value" in q(e, "experience")).toBe(false);
    expect("value" in q(e, "preferences")).toBe(false);
  });

  it("a question never discussed says so, and a hidden conditional question is left out", async () => {
    const { call } = await shared();
    const e = call<Evidence>("get_client_evidence").json;
    // An earner aged 52 makes retirement recommended; nothing was recorded.
    expect(q(e, "retirement")).toMatchObject({ ref: "client.retirement", requirement: "recommended", state: "not_discussed" });
    expect(e.gaps.find((g) => g.ref === "gap.retirement_not_discussed")).toMatchObject({ blocking: false });
    expect(e.gaps.find((g) => g.ref === "gap.cash_flow_not_reviewed")).toMatchObject({ blocking: false });
    for (const g of e.gaps) expect(g.cite).toMatch(CITE);
  });

  it("a detail the share leaves out by design is never reported as a gap (the reserve's account)", async () => {
    const { call } = await shared();
    const e = call<Evidence>("get_client_evidence").json;
    expect(q(e, "reserve")).toMatchObject({ state: "reviewed", value: { location: "stratovell_account" } });
    expect(e.gaps.map((g) => g.text).join(" ")).not.toMatch(/Emergency reserve/);
  });

  it("a conditional question this portfolio doesn't call for still carries its shared answer, as optional", async () => {
    // No position meets the concentration rule here, yet the advisor recorded and reviewed intents. Final usability task 1
    // (intended): a verified type wins over the name, so the fixture's verified stock record on the 70% "Fictional Equity
    // Fund" would make it a single-issuer position; this case removes that record to keep a portfolio with none.
    const { call } = await shared((m) => store(m).removeClassification(`ticker:${SECRET.ticker}`));
    expect(q(call<Evidence>("get_client_evidence").json, "concentrations")).toMatchObject({ requirement: "optional", state: "reviewed" });
  });

  it("a reference's hash changes when, and only when, what it names changes", async () => {
    const a = (await shared()).call<Evidence>("get_client_evidence").json;
    const b = (
      await shared((m) => {
        store(m).setDiscoveryAnswer("reserve", { amount: 55_000, currency: "USD", location: "stratovell_account", targetMonths: 6 });
        store(m).reviewDiscoveryAnswers(["reserve"]);
      })
    ).call<Evidence>("get_client_evidence").json;
    expect(q(a, "reserve").cite).not.toBe(q(b, "reserve").cite);
    expect(q(a, "household").cite).toBe(q(b, "household").cite);
    expect(q(a, "objectives").cite).toBe(q(b, "objectives").cite);
  });

  it("list answers carry item refs: outside assets by number, concentrations by holding or position, external profiles under risk", async () => {
    const { call } = await shared();
    const { json: e, text } = call<Evidence>("get_client_evidence");
    expect(q(e, "outsideAssets").items!.map((i) => i.ref)).toEqual(["client.outside_assets.1"]);
    expect(q(e, "concentrations").items!.map((i) => i.ref)).toEqual(["client.concentrations.H1", "client.concentrations.P2"]);
    expect(e.risk.external.map((x) => x.ref)).toEqual(["risk.external.1"]);
    expect(e.risk.external[0].value).toEqual({ provider: "Fictional Profiler", date: "2026-10-01", result: "Balanced", scale: "1-5" });
    for (const leak of [SECRET.outside, SECRET.doc, SECRET.position, "ZZBI", SECRET.ticker, SECRET.issuer]) expect(text).not.toContain(leak);
  });

  it("the risk records name the willingness, capacity and overall assessment as the advisor recorded them; nothing is scored", async () => {
    const { call } = await shared();
    const e = call<Evidence>("get_client_evidence").json;
    expect(e.risk.willingness).toMatchObject({ ref: "risk.willingness", same_as: "client.loss_willingness", state: "reviewed", level: "high" });
    expect(e.risk.capacity).toMatchObject({ ref: "risk.capacity", same_as: "client.loss_ability", state: "reviewed", level: "high" });
    expect(e.risk.overall).toMatchObject({ ref: "risk.overall", same_as: "client.risk_assessment", state: "reviewed" });
    expect(e.risk.overall.cite.split("@")[1]).toBe(q(e, "riskAssessment").cite.split("@")[1]);
    expect(e.risk.overall.rationale).toBe("Fixture: the advisor's documented assessment for this test.");
    // No score field anywhere: the levels are the advisor's own.
    expect(JSON.stringify(e)).not.toMatch(/"[a-z_]*score[a-z_]*":/i);
  });

  it("an overall assessment not yet reviewed is withheld, never presented as a level", async () => {
    const { call } = await shared((m) => store(m).setDiscoveryAnswer("riskAssessment", { level: "low", rationale: "Changed after the meeting." }));
    const e = call<Evidence>("get_client_evidence").json;
    expect(e.risk.overall.state).toBe("withheld_until_reviewed");
    expect(e.risk.overall.level).toBeUndefined();
    expect(e.gaps.find((g) => g.ref === "gap.risk_assessment_not_reviewed")).toMatchObject({ blocking: true });
  });

  it("conflicts and restrictions carry refs", async () => {
    const { call } = await shared((m) => {
      store(m).setDiscoveryAnswer("objectives", { primary: "grow_wealth", secondary: ["preserve_wealth"] });
      store(m).setDiscoveryAnswer("restrictedInvestments", { securities: ["Fictional Tobacco Co"] });
      store(m).reviewDiscoveryAnswers(["objectives", "restrictedInvestments"]);
    });
    const e = call<Evidence>("get_client_evidence").json;
    expect(e.conflicts.length).toBeGreaterThan(0);
    for (const c of e.conflicts) expect(c.cite).toMatch(/^conflict\.[0-9a-f]{6}@[0-9a-f]{8}$/);
    expect(e.restrictions).toEqual([expect.objectContaining({ ref: "restriction.1", kind: "security", value: "Fictional Tobacco Co" })]);
  });

  it("capacity facts carry refs, their formula and their inputs' refs; an input withheld or not discussed can't be calculated", async () => {
    const { call } = await shared();
    const e = call<Evidence & { capacity: { ref: string; cite: string; value: number | null; reason: string | null; formula: string; inputs: string[] }[] }>("get_client_evidence").json;
    const by = Object.fromEntries(e.capacity.map((f) => [f.ref, f]));
    expect(by["capacity.investable_assets"].value).toBe(500_000);
    // No withdrawal planned: a recorded zero, citing the liquidity answer and the investable assets.
    expect(by["capacity.money_needed_3y"]).toMatchObject({ value: 0, reason: null });
    expect(by["capacity.money_needed_3y"].inputs).toEqual([q(e, "liquidity").cite, by["capacity.investable_assets"].cite]);
    // Income and expenses was recorded after the review, so it isn't shared: the reserve can't be measured against it.
    expect(by["capacity.reserve_months"]).toMatchObject({ value: null, reason: "Can't calculate: Income and expenses not recorded." });
    for (const f of e.capacity) expect(f.cite).toMatch(/^capacity\.[a-z_0-9]+@[0-9a-f]{8}$/);
  });

  it("the in-app path reads the same minimised facts: nothing unshared reaches the model", async () => {
    const s = await setup();
    const T = await import("@/copilot/tools");
    const ctx = new T.CopilotContext(s.snapshot, NOW);
    const r = T.executeTool(ctx, "get_client_evidence", {});
    expect(r.isError, r.content).toBe(false);
    for (const leak of [SECRET.outside, SECRET.doc, SECRET.position]) expect(r.content).not.toContain(leak);
    expect(q(JSON.parse(r.content) as Evidence, "cashFlow").state).toBe("withheld_until_reviewed");
  });
});

type Exposure = {
  evidence_schema: string;
  classifications_shared: boolean;
  totals: { current: number; proposed: number };
  dimensions: { dimension: string; coverage: { current_pct: number | null; proposed_pct: number | null }; buckets: { ref: string; cite: string; label: string; kind: string; current: number; proposed: number; current_pct: number | null; basis: { basis: string; via: string; current: number }[] }[]; unclassified: { holding: string | null; reason: string }[] }[];
  concentration: { holding: string | null; name: string; direct: { current: number }; through_funds: { current: number; floor: boolean } }[];
};

describe("PR 5b: get_exposures", () => {
  it("reads the shared exposure engine for the scope, each bucket with a ref, basis and coverage, and no identifier or issuer", async () => {
    const { call, inputs, ctx } = await shared();
    const { json: x, text } = call<Exposure>("get_exposures");
    expect(x.evidence_schema).toBe("stratovell-evidence-v1");
    expect(x.classifications_shared).toBe(true);
    const { evaluateExposure } = await import("@/engines/exposureEngine");
    expect(x.totals.current).toBeCloseTo(evaluateExposure({ desk: ctx.desk(), holdings: inputs.holdings, classifications: inputs.classifications }).totals.current, 2);
    expect(x.dimensions.map((d) => d.dimension)).toEqual(["asset_class", "industry", "geography", "currency"]);
    const equity = x.dimensions[0].buckets.find((b) => b.label.toLowerCase().includes("equit"))!;
    expect(equity.cite).toMatch(/^exposure\.asset_class\.[a-z0-9_]+@[0-9a-f]{8}$/);
    // The equity holding's verified SIC record is counted.
    const industry = x.dimensions.find((d) => d.dimension === "industry")!;
    expect(industry.buckets.some((b) => b.basis.some((p) => p.basis === "verified"))).toBe(true);
    // Release review: Claude is told what the industry coverage base holds, as the advisor is.
    expect((industry.coverage as Record<string, unknown>).base).toMatch(/^single_company(_and_untyped)?$/);
    for (const leak of [SECRET.figi, SECRET.cik, SECRET.issuer, SECRET.fundTop, SECRET.ticker, "holding:", "ticker:", "cusip:"]) expect(text).not.toContain(leak);
    expect(x.concentration[0].holding).toMatch(/^holding\.H\d@[0-9a-f]{8}$/);
  });

  it("a share made before classifications travelled says so, and still reads asset class and currency", async () => {
    const { T, inputs } = await shared();
    const old = { ...inputs } as Record<string, unknown>;
    delete old.classifications;
    delete old.share;
    const ctx = new T.CopilotContext(old as never, NOW);
    const r = T.executeTool(ctx, "get_exposures", {});
    expect(r.isError, r.content).toBe(false);
    const x = JSON.parse(r.content) as Exposure;
    expect(x.classifications_shared).toBe(false);
    expect(x.dimensions.find((d) => d.dimension === "asset_class")!.buckets.length).toBeGreaterThan(0);
  });

  it("names the holding a security-specific share ticked, and never its identifiers", async () => {
    const s = await setup();
    const { EQUITY } = await import("./support/mcpShareFixture");
    const { copilotRequest } = await import("@/copilot/request");
    const snapshot = copilotRequest(store(s.m), "").snapshot;
    const { inputs } = s.C.connectorShare(snapshot, { salt: "s".repeat(32), share: { mode: "security_specific", named: [EQUITY] } });
    const T = await import("@/copilot/tools");
    const r = T.executeTool(new T.CopilotContext(inputs, NOW), "get_exposures", {});
    expect(r.isError, r.content).toBe(false);
    for (const leak of [SECRET.figi, SECRET.cik, "ticker:"]) expect(r.content).not.toContain(leak);
    expect(r.content).toContain("Fictional Equity Fund");
  });
});

describe("PR 5b: get_scope_overview carries refs", () => {
  it("each position has its holding ref, classification status and cost-basis ref; each account its tax ref", async () => {
    const { call } = await shared();
    const o = call<{ scope_accounts: { account_ref: string; tax_ref: string }[]; positions: { holding_ref: string | null; classification: string; cost_basis_ref: string | null }[] }>("get_scope_overview").json;
    expect(o.scope_accounts[0].account_ref).toMatch(/^account\.A1@[0-9a-f]{8}$/);
    expect(o.scope_accounts[0].tax_ref).toMatch(/^account\.A1\.tax@[0-9a-f]{8}$/);
    expect(o.positions.map((p) => p.holding_ref?.split("@")[0])).toEqual(["holding.H1", "holding.H2", "holding.H3"]);
    expect(o.positions.map((p) => p.classification)).toEqual(["verified", "verified", "none"]);
    expect(o.positions[0].cost_basis_ref).toMatch(/^holding\.H1\.cost_basis@[0-9a-f]{8}$/);
  });

  it("the tools version names the evidence references", async () => {
    const { TOOLS_VERSION } = await import("@/copilot/agent");
    expect(TOOLS_VERSION).toBe("claude-led-2026-12-16-targets"); // final usability task 2 (intended): propose_allocation says to follow the advisor's valid recorded targets, the scope overview says whether they are valid, and the decision result compares them with the engines' result; final usability task 1 (intended): question fields include concentrations, and shared holdings carry the derived fund flag; launch (intended): resolve_security is identifier-only, with no SEC claim; PR 6c-3 (intended): approved-list legs and approved_list in get_scope_overview; PR 6c-1 (intended): resolve_security and candidate legs in propose_allocation; PR 6b (intended): exploratory proposals; PR 6a (intended): the decision limits
  });
});
