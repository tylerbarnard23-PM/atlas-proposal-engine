import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { BONDS, EQUITY, NOW, load, portfolio, runScripted, scripted, store, textOf, type M, type Prepared } from "./support/allocationFixture";

// PR 7 (docs/roadmap/RECOMMENDATION_EXPERIENCE.md): each group of Claude's decision reads as a working paper: what,
// why, the group's own before and after, the exposure and largest position it moves, the cash it uses and the tax
// facts it turns on, the trade-off and what's still open, and the restriction check, with the cited evidence, its
// source and date, behind "Show evidence". A blocked group can't be selected; a group that can't be checked can, with
// the warning. No refs, hashes or tool names. Real agent loop with a scripted stand-in for Claude; fictional data.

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

const READ = { tools: [{ name: "get_portfolio_overview", input: {} }, { name: "get_scope_overview", input: {} }, { name: "get_client_evidence", input: {} }] };
const base = {
  outcome: "propose_changes",
  headline: "Hold the planned withdrawal in cash",
  rationale: "The client plans a withdrawal within a year, so part of the bond fund moves to cash in the same account.",
  client_basis: [{ ref: "client.liquidity", supports: "The withdrawal falls within a year, so it is held as cash." }],
  proposed_weights: [
    { asset_class: "equity", pct: 70 },
    { asset_class: "fixed_income", pct: 20 },
    { asset_class: "cash", pct: 10 },
  ],
  alternative: { summary: "Keep today's mix and sell when the withdrawal is due." },
  uncertainties: ["Whether the withdrawal date will move."],
};
const group = (title: string, legs: object[]) => ({
  title,
  rationale: "Reduce one fund and keep the proceeds where the brief needs them.",
  legs,
  evidence: ["client.liquidity", "holding.H2"],
  objective: "client.objectives",
  assumptions: ["The bond fund's recorded value is current."],
  judgement: "Holding the withdrawal in cash is a judgement about timing, not a figure the brief sets.",
  trade_offs: "A little less income for money ready when it is needed.",
});
const CASH_GROUP = group("Trim the bond fund into cash", [{ holding_id: BONDS, change: "reduce", amount: 25_000 }]);
const card = async (m: M, r: Prepared) => {
  const { AllocationProposal } = await import("@/components/copilot/AllocationProposal");
  return m.renderToStaticMarkup(React.createElement(AllocationProposal, { result: r, stale: false, existing: new Set<string>(), addedHere: new Set<string>(), onAdd: () => {}, onDiscard: () => {}, note: null }));
};
async function decided(groups: object[], edit?: Parameters<typeof portfolio>[2]) {
  const m = await load();
  portfolio(m, "cash_and_caution", edit);
  const client = scripted(m, [() => READ, () => ({ tools: [{ name: "propose_allocation", input: { ...base, groups } }] }), (prev) => ({ text: `Decision returned. ${JSON.stringify(prev).slice(-600)}` })]);
  const r = await runScripted(m, client);
  expect(r.allocation?.groups.length, JSON.stringify(r.allocation ?? r.answer)).toBe(groups.length);
  return { m, r };
}
const papers = (html: string) => html.split('data-testid="allocation-group"').slice(1);
const restrict = (categories: object[]) => (s: ReturnType<typeof store>) => s.setDiscoveryAnswer("restrictedInvestments", { securities: [], categories: categories as never });

describe("PR 7: each group reads as the advisor's working paper", () => {
  it("what, why, the group's own before and after, the largest holding, the cash it moves, the tax facts and the trade-off, in words", async () => {
    const { m, r } = await decided([CASH_GROUP]);
    const html = await card(m, r);
    const [paper] = papers(html);
    const text = textOf(paper);
    expect(text).toMatch(/Reduce Fictional Core Bond Fund by \$25,000/);
    expect(text).toMatch(/This group alone .*Fixed Income 25\.0% → 20\.0% −5\.0 pp/);
    expect(text).toMatch(/Cash & Equivalents 5\.0% → 10\.0% \+5\.0 pp/);
    expect(text).toMatch(/Largest holding Fictional Equity Fund 70\.0% → 70\.0%/);
    expect(text).toMatch(/Cash Cash \(Fictional Taxable Account\) \$25,000(\.00)? → \$50,000(\.00)? \(\+\$25,000(\.00)?\)/);
    expect(text).toMatch(/Tax .*Fictional Core Bond Fund's cost basis isn't recorded\. No realised gain is estimated\./);
    expect(text).toMatch(/Trade-off .*A little less income for money ready when it is needed\./);
    // Nothing in the fixture is classified: the industry moved reads Not available, never 0.
    expect(text).toMatch(/Industry Funds: industry not available 95\.0% → 90\.0%/);
    // Nothing Claude left open on this group, so no "Still open" row.
    expect(text).not.toMatch(/Still open/);
  });

  it("\"Show evidence\" is closed by default and lists each cited answer and fact with its source and date", async () => {
    const { m, r } = await decided([CASH_GROUP]);
    const html = await card(m, r);
    const [paper] = papers(html);
    const ev = paper.slice(paper.indexOf('data-testid="group-evidence"'));
    expect(paper).toMatch(/<details[^>]*data-testid="group-evidence"(?![^>]*\sopen)/);
    expect(textOf(ev)).toMatch(/^[^<]*Show evidence/);
    expect(textOf(ev)).toMatch(/Liquidity needs \(you reviewed it on Nov 27, 2026\)/);
    expect(textOf(ev)).toMatch(/Fictional Core Bond Fund \(value from a statement, as of Oct 31, 2026\)/);
    expect(textOf(ev)).toMatch(/Assumes: The bond fund's recorded value is current\./);
  });

  it("the default view and the evidence carry no refs, hashes, IDs or tool names", async () => {
    const { m, r } = await decided([CASH_GROUP]);
    const text = textOf(await card(m, r));
    expect(text).not.toMatch(/client\.liquidity|holding\.H\d|@[0-9a-f]{8}|rec_ai_|propose_allocation|get_client_evidence/);
  });

  it("a purchase in a restricted category blocks the group: its box is disabled and unselected, and the reason is named", async () => {
    const bonds = group("Move equity into the bond fund", [
      { holding_id: EQUITY, change: "reduce", amount: 25_000 },
      { holding_id: BONDS, change: "increase", amount: 25_000 },
    ]);
    const { m, r } = await decided([CASH_GROUP, bonds], restrict([{ kind: "asset_class", value: "fixed_income", label: "Bonds", appliesTo: "new_purchases" }]));
    const html = await card(m, r);
    const [, blocked] = papers(html);
    expect(textOf(blocked)).toMatch(/Restricted Fictional Core Bond Fund is in a restricted category for this client \(Bonds\)/);
    const box = html.match(/<input[^>]*aria-label="Select &quot;Move equity into the bond fund&quot;"[^>]*>/)![0];
    expect(box).toMatch(/disabled/);
    expect(box).not.toMatch(/checked/);
    // Only the cash group is counted for adding.
    expect(textOf(html)).toMatch(/Adds the strategy and 1 selected group/);
  });

  it("a restricted industry that can't be checked leaves the group selectable, with the warning in words", async () => {
    const equity = group("Move the bond fund into equity", [
      { holding_id: BONDS, change: "reduce", amount: 25_000 },
      { holding_id: EQUITY, change: "increase", amount: 25_000 },
    ]);
    const { m, r } = await decided([equity], restrict([{ kind: "industry", scheme: "sec_sic", value: "3571", label: "Electronic Computers", appliesTo: "new_purchases" }]));
    const html = await card(m, r);
    const [paper] = papers(html);
    expect(textOf(paper)).toMatch(/Can't check: not classified\. The restricted industry "Electronic Computers" can't be checked/);
    const box = html.match(/<input[^>]*aria-label="Select &quot;Move the bond fund into equity&quot;"[^>]*>/)![0];
    expect(box).not.toMatch(/disabled/);
    expect(box).toMatch(/checked/);
  });
});
