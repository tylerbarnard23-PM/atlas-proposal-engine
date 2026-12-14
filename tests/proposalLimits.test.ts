import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACC, CASH, NOW, holding, load, portfolio, snapshotOf, store, type M } from "./support/allocationFixture";

// PR 6a (docs/roadmap/COMPLETE_PROPOSALS.md, EVIDENCE_BASED_PROPOSALS.md 8.2): 12 groups, 6 legs per group and 40 legs
// per decision, validated atomically (over any limit: refused whole, the limit named, nothing saved); one-off drafts
// counted on their own; one decision per request, an identical retry returning the first. Payload and timing at 40
// legs. Fictional data only; no provider call.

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

// One taxable account: 24 equity funds of USD 20,000, 24 bond funds of USD 10,000 and USD 25,000 cash (USD 745,000).
const E = (i: number) => `h_lim_eq_${i}`;
const B = (i: number) => `h_lim_bd_${i}`;
const N = 24;
async function wide(): Promise<M> {
  const m = await load();
  portfolio(m, "cash_and_caution", () => {
    const holdings = [
      ...Array.from({ length: N }, (_, i) => holding(E(i), `Fictional Equity Fund ${String.fromCharCode(65 + i)}`, "equity", 20_000)),
      ...Array.from({ length: N }, (_, i) => holding(B(i), `Fictional Bond Fund ${String.fromCharCode(65 + i)}`, "fixed_income", 10_000)),
      holding(CASH, "Cash", "cash", 25_000),
    ];
    m.useAtlasStore.setState({ holdings: holdings as never });
  });
  return m;
}

const reduce = (holding_id: string, amount = 1_000) => ({ holding_id, change: "reduce", amount });
const increase = (holding_id: string, amount = 1_000) => ({ holding_id, change: "increase", amount });
const group = (n: number, legs: object[]) => ({ title: `Shift ${n} into bonds`, rationale: "Funded within the same account by the group's own sale.", legs, evidence: ["client.liquidity"] });
/** Groups of `sizes` legs (each even: half sales, half purchases), using each fund once. */
function groups(sizes: number[]) {
  let e = 0;
  let b = 0;
  return sizes.map((size, n) => {
    const half = size / 2;
    return group(n + 1, [...Array.from({ length: half }, () => reduce(E(e++))), ...Array.from({ length: half }, () => increase(B(b++)))]);
  });
}
const legs = (gs: { legs: object[] }[]) => gs.reduce((n, g) => n + g.legs.length, 0);
const W = [
  { asset_class: "equity", pct: 61.7 },
  { asset_class: "fixed_income", pct: 35 },
  { asset_class: "cash", pct: 3.3 },
];
const PROPOSE = (gs: object[]) => ({
  outcome: "propose_changes",
  headline: "Move part of the equity funds into bonds",
  rationale: "The client plans a withdrawal within a year and accepts only moderate losses.",
  client_basis: [{ question: "liquidity", supports: "The withdrawal falls within a year, so less is held in equities that could fall first." }],
  proposed_weights: W,
  alternative: { summary: "Raise cash only, with less selling." },
  groups: gs,
});
function fresh(m: M) {
  const ctx = new m.CopilotContext(snapshotOf(m) as never, NOW);
  ctx.task = "allocation_proposal";
  m.executeTool(ctx, "get_portfolio_overview", {});
  m.executeTool(ctx, "get_scope_overview", {});
  ctx.turn = 1;
  return ctx;
}

describe("PR 6a: the decision limits come from one set of constants", () => {
  it("12 groups, 6 legs per group, 40 legs per decision, 5 one-off drafts", async () => {
    const L = await import("@/engines/allocationProposal");
    expect([L.MAX_GROUPS, L.MAX_LEGS_PER_GROUP, L.MAX_DECISION_LEGS, L.MAX_ONE_OFF_DRAFTS]).toEqual([12, 6, 40, 5]);
  });

  it("the tool descriptions and the allocation task read them", async () => {
    const L = await import("@/engines/allocationProposal");
    const { copilotToolsFor } = await import("@/copilot/tools");
    const { ALLOCATION_TASK_TEXT } = await import("@/copilot/agent");
    const desc = (name: string) => [...copilotToolsFor("allocation_proposal"), ...copilotToolsFor(null)].find((t) => t.name === name)!.description!;
    expect(desc("propose_allocation")).toContain(`at most ${L.MAX_GROUPS} groups, ${L.MAX_LEGS_PER_GROUP} trade legs per group and ${L.MAX_DECISION_LEGS} trade legs in total`);
    expect(desc("propose_allocation")).toMatch(/refused whole, never trimmed/);
    expect(desc("draft_recommendation")).toContain(`At most ${L.MAX_ONE_OFF_DRAFTS} one-off drafts per request`);
    expect(ALLOCATION_TASK_TEXT).toContain(`at most ${L.MAX_GROUPS} groups and ${L.MAX_DECISION_LEGS} trade legs in total`);
    expect(ALLOCATION_TASK_TEXT).not.toMatch(/at most 4 trade legs/);
  });
});

describe("PR 6a: boundaries, validated atomically", () => {
  // 4 groups of 6 legs and 8 of 2: 12 groups, 40 legs.
  const FULL = [6, 6, 6, 6, 2, 2, 2, 2, 2, 2, 2, 2];

  it("a decision at every limit (12 groups, 6 legs in a group, 40 legs) is accepted whole", async () => {
    const m = await wide();
    const gs = groups(FULL);
    expect([gs.length, legs(gs)]).toEqual([12, 40]);
    const ctx = fresh(m);
    const r = m.executeTool(ctx, "propose_allocation", PROPOSE(gs));
    expect(r.isError, r.content).toBe(false);
    expect(ctx.allocation!.groups.filter((g: { problem: string | null }) => !g.problem)).toHaveLength(12);
    expect(ctx.drafts).toHaveLength(41);
  });

  it.each([
    ["13 groups", [6, 6, 6, 4, 2, 2, 2, 2, 2, 2, 2, 2, 2], /at most 12 groups/],
    ["a group of 8 legs", [8, 6, 6, 6, 2, 2, 2, 2], /at most 6 trade legs per group/],
    ["42 legs in 12 groups", [6, 6, 6, 6, 4, 2, 2, 2, 2, 2, 2, 2], /at most 40 trade legs in total.*This decision has 42/],
  ])("%s: refused whole with the limit named, nothing saved", async (_label, sizes, message) => {
    const m = await wide();
    const ctx = fresh(m);
    const r = m.executeTool(ctx, "propose_allocation", PROPOSE(groups(sizes)));
    expect(r.isError).toBe(true);
    expect(r.content).toMatch(message);
    expect(ctx.allocation).toBeNull();
    expect(ctx.drafts).toEqual([]);
  });

  it("one-off drafts are counted on their own: a full decision fits after an earlier draft in the request", async () => {
    const m = await wide();
    const ctx = fresh(m);
    ctx.drafts.push({ ...store(m).recommendations[0], id: "rec_one_off_earlier" } as never);
    const r = m.executeTool(ctx, "propose_allocation", PROPOSE(groups(FULL)));
    expect(r.isError, r.content).toBe(false);
    expect(ctx.drafts).toHaveLength(42);
  });

  it("a decision's records don't use up the five one-off drafts", async () => {
    const m = await wide();
    const L = await import("@/engines/allocationProposal");
    const ctx = new m.CopilotContext(snapshotOf(m) as never, NOW);
    for (let i = 0; i < 41; i++) ctx.drafts.push({ id: `rec_decision_${i}` } as never);
    const draft = (i: number) => ({ type: "custom", title: `Advisory note ${i}`, priority: "low", rationale: "An advisory note with no position change." });
    for (let i = 0; i < L.MAX_ONE_OFF_DRAFTS; i++) expect(m.executeTool(ctx, "draft_recommendation", draft(i)).isError).toBe(false);
    const over = m.executeTool(ctx, "draft_recommendation", draft(9));
    expect(over.isError).toBe(true);
    expect(over.content).toMatch(/at most 5 one-off drafts per request/i);
    expect(ctx.drafts).toHaveLength(46);
  });
});

describe("PR 6a: one decision per request; an identical retry returns the first", () => {
  it("the same decision again returns the first result and saves nothing new", async () => {
    const m = await wide();
    const ctx = fresh(m);
    const input = PROPOSE(groups([2, 2]));
    const first = m.executeTool(ctx, "propose_allocation", input);
    expect(first.isError).toBe(false);
    const ids = ctx.drafts.map((d: { id: string }) => d.id);
    const evidence = structuredClone(ctx.evidence);
    const again = m.executeTool(ctx, "propose_allocation", structuredClone(input));
    expect(again.isError).toBe(false);
    expect(again.content).toBe(first.content);
    expect(ctx.drafts.map((d: { id: string }) => d.id)).toEqual(ids);
    // Codex review of 886443e: the retry records no new evidence and names the first decision's evidence.
    expect(again.evidenceId).toBe(first.evidenceId);
    expect(ctx.evidence).toEqual(evidence);
  });

  it("a different second decision is refused, and the first is kept", async () => {
    const m = await wide();
    const ctx = fresh(m);
    m.executeTool(ctx, "propose_allocation", PROPOSE(groups([2, 2])));
    const ids = ctx.drafts.map((d: { id: string }) => d.id);
    const other = m.executeTool(ctx, "propose_allocation", PROPOSE(groups([2])));
    expect(other.isError).toBe(true);
    expect(other.content).toMatch(/already returned in this request/);
    expect(ctx.drafts.map((d: { id: string }) => d.id)).toEqual(ids);
  });
});

describe("PR 6a: payload and timing at 40 legs", () => {
  /** The largest input the tool's own schema allows: every text at its maximum in three-byte characters. */
  function largest(schema: Record<string, unknown>): unknown {
    if (Array.isArray(schema.enum)) return [...(schema.enum as string[])].sort((a, b) => b.length - a.length)[0];
    switch (schema.type) {
      case "string":
        return "€".repeat(Number(schema.maxLength ?? 200));
      case "number":
      case "integer":
        return 123456789.12;
      case "boolean":
        return true;
      case "array":
        return Array.from({ length: Number(schema.maxItems ?? 1) }, () => largest(schema.items as Record<string, unknown>));
      case "object":
        return Object.fromEntries(Object.entries((schema.properties ?? {}) as Record<string, Record<string, unknown>>).map(([k, v]) => [k, largest(v)]));
    }
    if (Array.isArray(schema.anyOf)) return largest((schema.anyOf as Record<string, unknown>[])[0]);
    return null;
  }

  it("the largest decision the schema allows fits the connector's body limit", async () => {
    const { copilotToolsFor } = await import("@/copilot/tools");
    const { MCP_MAX_BODY_BYTES } = await import("@/server/connector/connector");
    const tool = copilotToolsFor("allocation_proposal").find((t) => t.name === "propose_allocation")!;
    const args = largest(tool.input_schema as Record<string, unknown>) as Record<string, unknown>;
    expect((args.groups as unknown[]).length).toBe(12);
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "propose_allocation", arguments: { ...args, share_revision: 1 } } });
    const bytes = Buffer.byteLength(body, "utf8");
    expect(bytes).toBeGreaterThan(200_000); // the earlier limit couldn't carry it
    expect(bytes).toBeLessThanOrEqual(MCP_MAX_BODY_BYTES);
  });

  it("the schema Claude reads states the same caps the parser enforces: its largest input parses", async () => {
    const m = await wide();
    const { copilotToolsFor } = await import("@/copilot/tools");
    const tool = copilotToolsFor("allocation_proposal").find((t) => t.name === "propose_allocation")!;
    const r = m.executeTool(fresh(m), "propose_allocation", largest(tool.input_schema as Record<string, unknown>));
    expect(r.isError).toBe(true); // refused later (its refs and holdings are invented), never by the parser
    expect(r.content).not.toMatch(/^Invalid input/);
  });

  it("a 40-leg decision is checked and saved within two seconds", async () => {
    const m = await wide();
    const ctx = fresh(m);
    const started = performance.now();
    const r = m.executeTool(ctx, "propose_allocation", PROPOSE(groups([6, 6, 6, 6, 2, 2, 2, 2, 2, 2, 2, 2])));
    const ms = performance.now() - started;
    expect(r.isError).toBe(false);
    expect(ms).toBeLessThan(2_000);
  });
});
