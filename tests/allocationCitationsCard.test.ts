import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { ACC, BONDS, CASH, EQUITY, NOW, account, holding, load, portfolio, runScripted, scripted, store, textOf, type M, type Prepared } from "./support/allocationFixture";

// PR 5c (docs/roadmap/MCP_EVIDENCE.md, R20): the allocation card shows what each group rests on, by its recorded
// name, apart from Claude's own assumptions, judgement and trade-offs, with the open gaps and the decision's
// uncertainties; a cited fact that has changed since Claude read it says so in words. No refs or hashes are shown.
// Through the real agent loop with a scripted stand-in for Claude. Fictional data only; no provider call.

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
const DECISION = {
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
  groups: [
    {
      title: "Trim the bond fund into cash",
      rationale: "Reduce the existing bond fund and keep the proceeds as cash.",
      legs: [{ holding_id: BONDS, change: "reduce", amount: 25_000 }],
      evidence: ["client.liquidity", "holding.H2"],
      objective: "client.objectives",
      assumptions: ["The bond fund's recorded value is current."],
      judgement: "Holding the withdrawal in cash is a judgement about timing, not a figure the brief sets.",
      trade_offs: "A little less income for money ready when it is needed.",
    },
  ],
};
const card = async (m: M, r: Prepared) => {
  const { AllocationProposal } = await import("@/components/copilot/AllocationProposal");
  return m.renderToStaticMarkup(React.createElement(AllocationProposal, { result: r, stale: false, existing: new Set<string>(), addedHere: new Set<string>(), onAdd: () => {}, onDiscard: () => {}, note: null }));
};
async function decided() {
  const m = await load();
  portfolio(m, "cash_and_caution");
  const r = await runScripted(m, scripted(m, [() => READ, () => ({ tools: [{ name: "propose_allocation", input: DECISION }] }), () => ({ text: "Decision returned." })]));
  expect(r.allocation?.citations, JSON.stringify(r.allocation ?? r.answer)).toBeTruthy();
  return { m, r };
}

describe("PR 5c: the allocation card shows the cited evidence apart from Claude's reasoning", () => {
  it("names what the group rests on by its recorded name, keeps Claude's assumptions, judgement and trade-offs apart, and shows no refs", async () => {
    const { m, r } = await decided();
    const html = await card(m, r);
    const text = textOf(html);
    expect(text).toMatch(/Rests on .*Liquidity.*Fictional Core Bond Fund/);
    expect(text).toMatch(/Serves .*Objectives/i);
    expect(text).toMatch(/Reasoning Claude's judgment, not a recorded fact: Assumes: The bond fund's recorded value is current\. Judgement: Holding the withdrawal in cash /);
    // PR 7: the trade-off is on the group's working paper, labelled as Claude's.
    expect(text).toMatch(/Trade-off A little less income for money ready when it is needed\. \(Claude's judgment\)/);
    expect(text).toMatch(/What this decision is unsure of \(Claude's judgment\): Whether the withdrawal date will move\./);
    // Nothing cited has changed, so no warning, and the default view carries no refs or hashes.
    expect(html).not.toContain("cited-fact-changed");
    expect(text).not.toMatch(/client\.liquidity|holding\.H2|@[0-9a-f]{8}/);
  });

  it("a cited fact changed after Claude read it reads \"Changed since Claude saw it\"; the unchanged ones don't", async () => {
    const { m, r } = await decided();
    store(m).setDiscoveryAnswer("liquidity", { need: "planned", amount: 150_000, currency: "USD", timing: "within_1_year" });
    const html = await card(m, r);
    const text = textOf(html);
    expect(html.match(/data-testid="cited-fact-changed"/g)?.length).toBeGreaterThan(0);
    expect(text).toMatch(/Liquidity[^,]* Changed since Claude saw it/);
    expect(text).toMatch(/Since Claude read them: Liquidity[^.]*Changed since Claude saw it ?\. Review the decision/);
    expect(text).not.toMatch(/Fictional Core Bond Fund Changed since/);
    expect(text).not.toMatch(/Objectives[^,]* Changed since/i);
  });

  it("a removed holding is never named as the holding now in its place, and an unchanged holding that moved keeps its name", async () => {
    const { m, r } = await decided();
    // The bond fund (H2) is removed, so Cash moves into H2: the card must not call the cited fact "Cash".
    m.useAtlasStore.setState({ holdings: store(m).holdings.filter((h) => h.id !== BONDS) });
    const text = textOf(await card(m, r));
    // PR 7: a current fact carries its source and date; the removed one carries none.
    expect(text).toMatch(/Rests on Liquidity needs \(you reviewed it on [A-Z][a-z]{2} \d+, \d{4}\) , a holding Claude cited Changed or removed since Claude saw it/);
    expect(text).not.toMatch(/Rests on[^.]*Cash/);
  });

  it("a decision Claude made over a security-specific share reads current under that sharing mode (#162 P2)", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution");
    store(m).setShareSettings({ mode: "security_specific", named: [BONDS] });
    const share = store(m).shareSettings!;
    const client = scripted(m, [() => READ, () => ({ tools: [{ name: "propose_allocation", input: DECISION }] }), () => ({ text: "Decision returned." })]);
    // As the connector sees it: the share carries the recorded mode, so the named bond fund's hash includes its name.
    const { snapshotOf } = await import("./support/allocationFixture");
    const r = (await m.runAgent({ ...snapshotOf(m), share } as never, "Prepare allocation proposal", { client: client as never, mode: "live", provider: "anthropic", now: NOW, task: "allocation_proposal" })) as Prepared;
    expect(r.allocation?.citations).toBeTruthy();
    const html = await card(m, r);
    expect(html).not.toContain('data-testid="cited-fact-changed"');
    expect(textOf(html)).toMatch(/Rests on .*Fictional Core Bond Fund/);
  });

  it("a decision made privately stays current after the engagement names a holding for sharing (#162 P2)", async () => {
    const { m, r } = await decided();
    store(m).setShareSettings({ mode: "security_specific", named: [BONDS] });
    const html = await card(m, r);
    expect(html).not.toContain('data-testid="cited-fact-changed"');
    expect(textOf(html)).toMatch(/Rests on .*Fictional Core Bond Fund/);
  });

  it("an unchanged holding whose place moved is still current and named", async () => {
    const { citedFact, citationStatus, citableFacts } = await import("@/copilot/citations");
    const { m, r } = await decided();
    const { copilotSnapshot } = await import("@/copilot/request");
    const before = citableFacts(copilotSnapshot(store(m)), NOW);
    const cash = [...before].find(([, f]) => f.label === "Holding H3")!;
    const cite = { ref: cash[0], hash: cash[1].hash };
    // Remove the equity fund (H1): Cash moves from H3 to H2 unchanged; its cost basis travels with it.
    m.useAtlasStore.setState({ holdings: store(m).holdings.filter((h) => h.id !== EQUITY) });
    const after = citableFacts(copilotSnapshot(store(m)), NOW);
    expect(citedFact(cite, after)?.ref).toBe("holding.H2");
    const basis = { ref: "holding.H3.cost_basis", hash: before.get("holding.H3.cost_basis")!.hash };
    expect(citedFact(basis, after)?.ref).toBe("holding.H2.cost_basis");
    // The bond fund moved from H2 to H1: its cost basis is found there, never taken for Cash's (now at H2), though
    // both read "recorded".
    const bondBasis = { ref: "holding.H2.cost_basis", hash: before.get("holding.H2.cost_basis")!.hash };
    expect(citedFact(bondBasis, after)?.ref).toBe("holding.H1.cost_basis");
    expect(after.get("holding.H2.cost_basis")!.hash).not.toBe(bondBasis.hash);
    expect(citationStatus({ ...r.allocation.citations!, basis: [{ ...cite, supports: "x" }] }, after).get(cite.ref)).toBe("current");
  });
});

describe("#162 P2: no ordinal position inside a hash", () => {
  const facts = async (m: M) => {
    const { citableFacts } = await import("@/copilot/citations");
    const { copilotSnapshot } = await import("@/copilot/request");
    return citableFacts(copilotSnapshot(store(m)), NOW);
  };

  it("an account's funding names its cash line by what it is, not where it sits: removing an earlier holding keeps the account current", async () => {
    const { citedFact } = await import("@/copilot/citations");
    const { m } = await decided();
    store(m).setAccountFunding(ACC, { cashHoldingId: CASH, reserve: 1_000, reserveCurrency: "USD" });
    const before = await facts(m);
    const cite = { ref: "account.A1", hash: before.get("account.A1")!.hash };
    m.useAtlasStore.setState({ holdings: store(m).holdings.filter((h) => h.id !== EQUITY) });
    expect(citedFact(cite, await facts(m))?.ref).toBe("account.A1");
  });

  it("a holding names its account by what it is: removing an unrelated earlier account keeps the holding current", async () => {
    const { citedFact } = await import("@/copilot/citations");
    const { m } = await decided();
    // An earlier account (A1) with one holding listed last, both in scope: the bond fund's own account is A2.
    m.useAtlasStore.setState({
      accounts: [account("acc_alloc_other", "Fictional Other Account") as never, ...store(m).accounts],
      holdings: [...store(m).holdings, holding("h_alloc_other_cash", "Fictional Other Cash", "cash", 5_000, {}, "acc_alloc_other") as never],
    });
    store(m).setDraftScope(null);
    const before = await facts(m);
    expect(before.has("account.A2")).toBe(true);
    const bond = [...before].find(([ref, f]) => /^holding\.H\d+$/.test(ref) && f.subject?.id === BONDS)!;
    const cite = { ref: bond[0], hash: bond[1].hash };
    m.useAtlasStore.setState({ accounts: store(m).accounts.filter((a) => a.id !== "acc_alloc_other"), holdings: store(m).holdings.filter((h) => h.id !== "h_alloc_other_cash") });
    expect(citedFact(cite, await facts(m))?.ref).toBe(bond[0]);
  });

  it("a concentration answer about a holding stays current when an earlier holding is removed", async () => {
    const { citedFact } = await import("@/copilot/citations");
    const { m } = await decided();
    store(m).setDiscoveryAnswer("concentrations", { positions: [{ key: "Fictional Core Bond Fund", label: "Fictional Core Bond Fund", intent: "keep", reasons: ["low_cost_basis"] }] });
    store(m).reviewDiscoveryAnswers(["concentrations"]);
    const before = await facts(m);
    const item = [...before].find(([ref]) => ref.startsWith("client.concentrations."));
    expect(item?.[0]).toBe("client.concentrations.H2");
    const cite = { ref: item![0], hash: item![1].hash };
    m.useAtlasStore.setState({ holdings: store(m).holdings.filter((h) => h.id !== EQUITY) });
    expect(citedFact(cite, await facts(m))?.ref).toBe("client.concentrations.H1");
  });

  it("round 3: the same concentration answer about a different holding is not the cited one", async () => {
    const { citedFact } = await import("@/copilot/citations");
    const { m } = await decided();
    const keep = (name: string) => ({ positions: [{ key: name, label: name, intent: "keep" as const, reasons: ["low_cost_basis" as const] }] });
    store(m).setDiscoveryAnswer("concentrations", keep("Fictional Core Bond Fund"));
    store(m).reviewDiscoveryAnswers(["concentrations"]);
    const before = await facts(m);
    const item = [...before].find(([ref]) => ref.startsWith("client.concentrations."))!;
    const cite = { ref: item[0], hash: item[1].hash };
    // The client's instruction now concerns another security, with the same intent and reasons.
    store(m).setDiscoveryAnswer("concentrations", keep("Fictional Equity Fund"));
    store(m).reviewDiscoveryAnswers(["concentrations"]);
    expect(citedFact(cite, await facts(m))).toBeNull();
  });

  it("round 3: a holding's statement is named by what it is, so removing another statement's holding keeps it current", async () => {
    const { citedFact } = await import("@/copilot/citations");
    const { m } = await decided();
    const doc = (id: string) => ({ id, fileName: `${id}.pdf`, sourceType: "pdf_text", uploadedAt: "2026-10-31T00:00:00.000Z", extractionStatus: "advisor_approved" });
    const traced = (h: { id: string }) => (h.id === EQUITY ? "doc_fictional_a" : h.id === BONDS ? "doc_fictional_b" : null);
    m.useAtlasStore.setState({
      sourceDocuments: [doc("doc_fictional_a"), doc("doc_fictional_b")] as never,
      holdings: store(m).holdings.map((h) => (traced(h) ? { ...h, sourceTrace: { sourceDocumentId: traced(h)!, sourceType: "pdf_text" } } : h)) as never,
    });
    const before = await facts(m);
    const bond = [...before].find(([ref, f]) => /^holding\.H\d+$/.test(ref) && f.subject?.id === BONDS)!;
    expect(bond[0]).toBe("holding.H2");
    const cite = { ref: bond[0], hash: bond[1].hash };
    m.useAtlasStore.setState({ holdings: store(m).holdings.filter((h) => h.id !== EQUITY) });
    expect(citedFact(cite, await facts(m))?.ref).toBe("holding.H1");
  });
});
