import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import type { ApprovedSnapshot, Recommendation } from "@/domain/types";
import { load as loadFixture, scripted, store, textOf, approveAndShow } from "../support/allocationFixture";
import { AAPL, VTI, okafor } from "../support/okaforFixture";

// UI polish PR 4 (docs/roadmap/UI_POLISH_PR4_DRAFT_CLAIMS.md; plan 8e, 8q, the claims part of 8g, O2). The decision's
// own trades support a figure; an unmatched figure is marked where it appears and says what to do; a sentence holding
// one is left out of the client PDF until the advisor edits it, and listed in the advisor record; an empty agent trace
// isn't shown; the draft card's phase line uses PR 1's words. The fictional Okafor household through the real agent
// loop (a scripted stand-in for Claude), store, snapshot, template, backup and share paths.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));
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

const NOW = new Date("2026-12-16T12:00:00Z");
const AGG = "h_okafor_agg";

beforeEach(() => {
  vi.resetModules();
  (globalThis as { window: { localStorage: Storage } }).window.localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

async function load() {
  return { ...(await loadFixture()), ...(await import("@/engines/snapshotRecord")) };
}
type L = Awaited<ReturnType<typeof load>>;
type Prepared = import("../support/allocationFixture").Prepared;

const READ = { tools: [{ name: "get_portfolio_overview", input: {} }, { name: "get_scope_overview", input: {} }, { name: "get_client_evidence", input: {} }] };
// An invented figure in the strategy's paragraph and one in a group's reason; the trades' own amounts elsewhere.
const HELD_STRATEGY = "The household also saves USD 12,345 a year in fees.";
const HELD_GROUP = "This keeps USD 9,999 more in bonds than the model needs.";
const DECISION = {
  outcome: "propose_changes",
  headline: "Move part of the equity into bonds already held",
  rationale: `Moving part of the equity into the bond fund already held suits the reviewed brief. ${HELD_STRATEGY}`,
  client_basis: [{ ref: "client.objectives", supports: "Growing wealth over 15 years supports keeping most of the portfolio in equity." }],
  proposed_weights: [
    { asset_class: "equity", pct: 71 },
    { asset_class: "fixed_income", pct: 26 },
    { asset_class: "cash", pct: 3 },
  ],
  alternative: { summary: "Keep today's mix." },
  uncertainties: ["Tax treatment is not recorded for the account."],
  groups: [
    { title: "Apple into the bond fund", rationale: `Sell USD 300,000 of Apple Inc. and buy USD 300,000 of the bond fund in the same account. ${HELD_GROUP}`, legs: [{ holding_id: AAPL, change: "reduce", amount: 300_000 }, { holding_id: AGG, change: "increase", amount: 300_000 }], evidence: ["holding.H1"], objective: "client.objectives", assumptions: [] },
    { title: "Rebuild cash", rationale: "Trim the total market fund by USD 25,000 to rebuild cash.", legs: [{ holding_id: VTI, change: "reduce", amount: 25_000 }], evidence: ["holding.H4"], objective: "client.objectives", assumptions: [] },
  ],
};

/** Claude's decision through the real agent loop and tools. */
async function run(m: L, decision: Record<string, unknown> = DECISION): Promise<Prepared> {
  const client = scripted(m, [() => READ, () => ({ tools: [{ name: "propose_allocation", input: decision }] }), () => ({ text: "Decision returned." })]);
  const { snapshotOf } = await import("../support/allocationFixture");
  const r = (await m.runAgent(snapshotOf(m) as never, "Prepare allocation proposal", { client: client as never, mode: "live", provider: "anthropic", now: NOW, task: "allocation_proposal" })) as Prepared;
  expect(r.allocation?.groups.length, JSON.stringify(r.allocation ?? r.answer)).toBe(2);
  return r;
}
const draftsOf = (r: Prepared) => {
  const strategy = r.drafts.find((d) => d.id === r.allocation.strategyDraftId)!;
  const [apple, cash] = r.allocation.groups.map((g) => r.drafts.filter((d) => g.legIds.includes(d.id)));
  return { strategy, apple, cash };
};
/** Accepted, then (after `edit`) approved and shown in the client proposal as version 1. */
async function issued(m: L, r: Prepared, edit?: (recs: Recommendation[]) => void): Promise<ApprovedSnapshot> {
  const { strategy, apple, cash } = draftsOf(r);
  expect(store(m).acceptAgentDrafts([strategy, ...apple, ...cash], r.context)).toMatchObject({ ok: true });
  edit?.(store(m).recommendations);
  approveAndShow(m, [strategy.id, ...apple.map((l) => l.id), ...cash.map((l) => l.id)]);
  const a = store(m).approveVersion("Fictional approval: version 1.");
  if (!a.ok) throw new Error(a.failing.join("; "));
  return a.snapshot;
}
const html = (m: L, s: ApprovedSnapshot, presentation: "issued" | "advisor_record") =>
  m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, m.snapshotTemplateProps(s, { variant: "final", presentation, issuedAt: NOW.toISOString(), timeZone: "UTC" }) as never));
const json = (v: ApprovedSnapshot) => JSON.parse(JSON.stringify(v)) as ApprovedSnapshot;

describe("O2: the decision's own trades support a figure", () => {
  it("a trade's amount, a group's totals and the cash a group keeps are supported; anything else is not", async () => {
    const { checkFigures, tradeEvidence } = await import("@/copilot/evidence");
    const leg = (id: string, type: "sell" | "buy", amount: number, group: string | null, currency = "USD") =>
      ({ id, type, actionAmount: amount, actionAmountUnit: "amount", currency, ...(group ? { linked: { groupId: group, legs: 2 } } : {}) }) as unknown as Recommendation;
    // The 23 Dec production decision: Apple 325,000 into the bond fund; NVIDIA 274,904 into a bond of 267,337.
    const drafts = [leg("a1", "sell", 325_000, "g1"), leg("a2", "buy", 325_000, "g1"), leg("n1", "sell", 274_904, "g2"), leg("n2", "buy", 267_337, "g2"), leg("v1", "sell", 25_000, null)];
    const text = "Sell USD 325,000 of Apple. Sell USD 274,904 of NVIDIA and buy USD 267,337 of the bond, keeping USD 7,567 as cash. It saves USD 9,999. Sell EUR 325,000. Trim USD 25,000.";
    const f = checkFigures([text], [tradeEvidence(drafts)]);
    expect(f.trades).toEqual(["USD 325,000", "USD 274,904", "USD 267,337", "USD 7,567", "USD 25,000"]);
    // An invented figure, and a trade amount in another currency, stay unsupported.
    expect(f.unsupported).toEqual(["USD 9,999", "EUR 325,000"]);
    expect(f.matched).toBe(0);
    // A trade amount supports no written sign by itself (it is a size, not a change).
    expect(checkFigures(["+USD 325,000"], [tradeEvidence(drafts)]).unsupported).toEqual(["+USD 325,000"]);
    // Engine results still decide first: a figure both support counts as matched.
    expect(checkFigures(["USD 25,000"], [[{ value: 25_000, unit: "money", currency: "USD" }], tradeEvidence(drafts)])).toMatchObject({ matched: 1, trades: [] });
  });

  it("a purchase paid from cash in another currency also supports its reporting-currency amount (Codex review of #188)", async () => {
    const { checkFigures, tradeEvidence } = await import("@/copilot/evidence");
    const { candidateRecommendation } = await import("@/engines/allocationProposal");
    // Claude asks for USD 50,000 of a candidate; the account's eligible cash is in EUR, so the draft is saved as the
    // EUR amount at the recorded rate (1 EUR = 1.08 USD).
    const fx = { reportingCurrency: "USD", rates: [{ base: "EUR", quote: "USD", rate: 1.08, asOf: "2026-12-15", source: "Manual" }] } as never;
    const inp = { fx, accounts: [{ id: "acc_eu", funding: { cashHoldingId: "h_eur_cash" } }], holdings: [{ id: "h_eur_cash", currency: "EUR" }] } as never;
    const leg = { accountId: "acc_eu", amount: 50_000, name: "World bond fund", candidate: { origin: "approved", suggested: { assetClass: "Fixed Income" } } } as never;
    const buy = { ...candidateRecommendation(inp, leg, "c1", "2026-12-16T12:00:00Z"), linked: { groupId: "g1", legs: 2 } };
    const sell = { id: "s1", type: "sell", actionAmount: 60_000, actionAmountUnit: "amount", currency: "USD", linked: { groupId: "g1", legs: 2 } } as unknown as Recommendation;
    expect(buy).toMatchObject({ currency: "EUR", actionAmount: 46_296.3 });
    const text = "Sell USD 60,000 of Apple and buy USD 50,000 of the world bond fund (EUR 46,296.30), keeping USD 10,000 as cash.";
    expect(checkFigures([text], [tradeEvidence([sell, buy], fx)])).toMatchObject({ unsupported: [], trades: ["USD 60,000", "USD 50,000", "EUR 46,296.30", "USD 10,000"] });
    // Without the rate, the purchase is only its EUR amount: the USD figures it explains stay unsupported.
    expect(checkFigures([text], [tradeEvidence([sell, buy])]).unsupported).toEqual(["USD 50,000", "USD 10,000"]);
    // Without a recorded rate there is no reporting-currency equivalent to support.
    const noRate = { reportingCurrency: "USD", rates: [] } as never;
    expect(checkFigures(["Buy USD 50,000 of the world bond fund."], [tradeEvidence([buy], noRate)]).unsupported).toEqual(["USD 50,000"]);
  });

  it("an infeasible group builds no trades, so its amounts stay unsupported", async () => {
    const m = await load();
    okafor(m);
    // A sale far larger than the holding: Stratovell refuses the group and builds no drafts for it.
    const r = await run(m, { ...DECISION, groups: [DECISION.groups[1], { ...DECISION.groups[0], rationale: "Sell USD 90,000,000 of Apple Inc.", legs: [{ holding_id: AAPL, change: "reduce", amount: 90_000_000 }, { holding_id: AGG, change: "increase", amount: 90_000_000 }] }] }).catch(() => null);
    if (!r) return; // a refused decision isn't returned at all; nothing to check
    expect(r.figures.trades ?? []).not.toContain("USD 90,000,000");
  });
});

describe("8q and 8g: an unmatched figure is marked where it appears and held from the client PDF", () => {
  it("the run reports trades apart from engine results and stamps each draft with its held sentences", async () => {
    const m = await load();
    okafor(m);
    const r = await run(m);
    expect(r.figures.trades).toEqual(expect.arrayContaining(["USD 300,000", "USD 25,000"]));
    expect(r.figures.unsupported).toEqual(["USD 12,345", "USD 9,999"]);
    const { strategy, apple, cash } = draftsOf(r);
    expect(strategy.heldSentences).toEqual([HELD_STRATEGY]);
    for (const l of apple) expect(l.heldSentences).toEqual([HELD_GROUP]);
    for (const l of cash) expect(l.heldSentences).toBeUndefined();
  });

  it("the draft card highlights the figure in its sentence and says what to do; trades aren't a warning", async () => {
    const m = await load();
    okafor(m);
    const r = await run(m);
    const { AllocationProposal } = await import("@/components/copilot/AllocationProposal");
    const markup = m.renderToStaticMarkup(React.createElement(AllocationProposal, { result: r, stale: false, existing: new Set<string>(), addedHere: new Set<string>(), onAdd: () => {}, onDiscard: () => {}, note: null }));
    expect(markup).toMatch(/<mark[^>]*data-figure="unmatched"[^>]*>USD 9,999<\/mark>/);
    expect(markup).toMatch(/<mark[^>]*data-figure="unmatched"[^>]*>USD 12,345<\/mark>/);
    expect(markup).not.toMatch(/<mark[^>]*>USD 300,000<\/mark>/);
    const flags = textOf(markup.slice(markup.indexOf('data-testid="allocation-figure-flags"')));
    expect(flags).toMatch(/Stratovell can't match USD 12,345 and USD 9,999 to its results or to this draft's trades\. Correct the figure, or confirm its source on Recommendations once you have checked it\. Until then, the sentence prints in the advisor record only\./);
    expect(flags).toMatch(/restate this draft's own trades/);
    expect(flags).not.toMatch(/not supported[^.]*USD 300,000/);
  });

  it("the client PDF leaves the held sentences out; the advisor record prints them and lists them", async () => {
    const m = await load();
    okafor(m);
    const v1 = await issued(m, await run(m));
    expect(m.checkSnapshot(json(v1)).ok).toBe(true);
    const client = textOf(html(m, v1, "issued"));
    expect(client).not.toContain("USD 12,345");
    expect(client).not.toContain("USD 9,999");
    expect(client).toContain("Sell USD 300,000 of Apple Inc. and buy USD 300,000 of the bond fund in the same account.");
    expect(client).toContain("Moving part of the equity into the bond fund already held suits the reviewed brief.");
    const record = textOf(html(m, v1, "advisor_record"));
    expect(record).toContain(HELD_STRATEGY);
    expect(record).toContain(HELD_GROUP);
    expect(record).toMatch(new RegExp(`Not in the client proposal \\(a figure Stratovell couldn't match\\): ${HELD_GROUP.replace(/[.$]/g, "\\$&")}`));
  });

  // Release candidate (Phase 2 item 2; tests/uiPolish/heldClaimEdits.test.ts): rewording around the same unmatched
  // figure no longer releases it; correcting the figure does, and the record keeps Claude's original.
  it("a sentence the advisor corrected is the advisor's wording and prints as corrected", async () => {
    const m = await load();
    okafor(m);
    const r = await run(m);
    const edited = "This keeps USD 5,000 more in bonds than the model needs, as the fund statement of 30 Nov shows.";
    const v1 = await issued(m, r, (recs) => {
      for (const l of draftsOf(r).apple) {
        const rec = recs.find((x) => x.id === l.id)!;
        store(m).upsertRecommendation({ ...rec, rationale: rec.rationale.replace(HELD_GROUP, edited) });
      }
    });
    const client = textOf(html(m, v1, "issued"));
    expect(client).toContain(edited);
    expect(client).not.toContain("USD 12,345");
    const record = textOf(html(m, v1, "advisor_record"));
    expect(record).not.toMatch(/Not in the client proposal[^:]*: This keeps/);
    expect(record).toContain(`Corrected by the advisor (Claude's original, with a figure Stratovell couldn't match): ${HELD_GROUP}`);
  });

  it("a held strategy title prints Stratovell's own heading in the client PDF", async () => {
    const m = await load();
    okafor(m);
    const r = await run(m, { ...DECISION, headline: "Save USD 4,444 a year by moving into bonds" });
    expect(draftsOf(r).strategy.heldSentences).toEqual(expect.arrayContaining(["Save USD 4,444 a year by moving into bonds"]));
    const v1 = await issued(m, r);
    const client = textOf(html(m, v1, "issued"));
    expect(client).not.toContain("USD 4,444");
    expect(client).toContain("Proposed strategy");
    expect(textOf(html(m, v1, "advisor_record"))).toContain("Save USD 4,444 a year by moving into bonds");
  });

  it("a one-off draft's title is Claude's: a figure in it is checked, held and replaced by the type in the client PDF (Codex review of #188)", async () => {
    for (const rationale of ["This saves USD 9,999 each year.", "Review the fee arrangement with the client at the next meeting."]) {
      const m = await load();
      okafor(m);
      const title = "Save USD 9,999 each year";
      const draft = { type: "replace_high_fee_fund", priority: "medium", title, rationale };
      const client = scripted(m, [() => READ, () => ({ tools: [{ name: "draft_recommendation", input: draft }] }), () => ({ text: "Draft saved." })]);
      const { snapshotOf } = await import("../support/allocationFixture");
      const r = (await m.runAgent(snapshotOf(m) as never, "Draft a fee review", { client: client as never, mode: "live", provider: "anthropic", now: NOW })) as Prepared;
      expect(r.drafts, JSON.stringify(r.answer)).toHaveLength(1);
      expect(r.figures.unsupported).toEqual(["USD 9,999"]);
      const [d] = r.drafts;
      expect(d.heldSentences).toEqual(expect.arrayContaining([title]));
      expect(store(m).acceptAgentDrafts([d], r.context)).toMatchObject({ ok: true });
      approveAndShow(m, [d.id]);
      const a = store(m).approveVersion("Fictional approval: version 1.");
      if (!a.ok) throw new Error(a.failing.join("; "));
      const issued = textOf(html(m, a.snapshot, "issued"));
      expect(issued).not.toContain("USD 9,999");
      expect(issued).toContain("Replace a high-fee fund");
      expect(textOf(html(m, a.snapshot, "advisor_record"))).toContain(title);
    }
  });

  it("a one-off draft's benefit, tradeoff and tax note are checked and held like its reason (Codex review of #188)", async () => {
    const m = await load();
    okafor(m);
    const benefit = "Save USD 9,999 each year.";
    const tradeoff = "Switching costs USD 7,777 in the first year.";
    const tax = "Selling realises USD 5,555 of gains.";
    const draft = { type: "replace_high_fee_fund", priority: "medium", title: "Review the fee arrangement", rationale: "Fees fall by USD 9,999.", client_benefit: benefit, risk_tradeoff: tradeoff, tax_note: tax };
    const client = scripted(m, [() => READ, () => ({ tools: [{ name: "draft_recommendation", input: draft }] }), () => ({ text: "Draft saved." })]);
    const { snapshotOf } = await import("../support/allocationFixture");
    const r = (await m.runAgent(snapshotOf(m) as never, "Draft a fee review", { client: client as never, mode: "live", provider: "anthropic", now: NOW })) as Prepared;
    expect(r.drafts, JSON.stringify(r.answer)).toHaveLength(1);
    expect(r.figures.unsupported).toEqual(expect.arrayContaining(["USD 9,999", "USD 7,777", "USD 5,555"]));
    const [d] = r.drafts;
    expect(d.heldSentences).toEqual(expect.arrayContaining(["Fees fall by USD 9,999.", benefit, tradeoff, tax]));
    expect(store(m).acceptAgentDrafts([d], r.context)).toMatchObject({ ok: true });
    approveAndShow(m, [d.id]);
    const a = store(m).approveVersion("Fictional approval: version 1.");
    if (!a.ok) throw new Error(a.failing.join("; "));
    const issued = textOf(html(m, a.snapshot, "issued"));
    for (const f of ["USD 9,999", "USD 7,777", "USD 5,555"]) expect(issued).not.toContain(f);
    const record = textOf(html(m, a.snapshot, "advisor_record"));
    for (const t of [benefit, tradeoff, tax]) expect(record).toMatch(new RegExp(`Not in the client proposal[^]*${t.replace(/[.$]/g, "\\$&")}`));
  });

  it("held sentences survive a backup and are never shared with Claude", async () => {
    const m = await load();
    okafor(m);
    await issued(m, await run(m));
    const s = store(m);
    const { DISCLOSURE_LIBRARY } = await import("@/domain/disclosureLibrary");
    const ids = { disclosureIds: DISCLOSURE_LIBRARY.map((d) => d.id) };
    const exported = m.exportBackup(s as never, NOW, ids);
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    const text = (exported as { text: string }).text;
    expect(text).toContain("heldSentences");
    // It restores on this code (the strict v13 schema takes the field), held sentences intact.
    const parsed = m.parseBackup(text, ids);
    expect(parsed.ok, JSON.stringify(parsed)).toBe(true);
    expect(JSON.stringify((parsed as { backup: unknown }).backup)).toContain(`"heldSentences":${JSON.stringify([HELD_STRATEGY])}`);
    const { copilotRequest } = await import("@/copilot/request");
    const { connectorShare } = await import("@/copilot/connectorInputs");
    const { inputs } = connectorShare(copilotRequest(s, "").snapshot as never, { salt: "s".repeat(32) });
    expect(JSON.stringify(inputs)).not.toContain("heldSentences");
  });
});

describe("8g on Recommendations and the workspace", () => {
  it("a record still holding a sentence says so, with Edit and Confirm source; a corrected one says nothing", async () => {
    const { HeldNote } = await import("@/components/recommendations/HeldNote");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const rec = { title: "Reduce Apple Inc.", rationale: `Sell some Apple. ${HELD_GROUP}`, heldSentences: [HELD_GROUP] } as unknown as Recommendation;
    const html = renderToStaticMarkup(React.createElement(HeldNote, { rec, onEdit: () => {}, onConfirm: () => {} }));
    expect(textOf(html)).toContain(`Not in the client proposal until corrected or confirmed: Stratovell can't match USD 9,999 in "${HELD_GROUP}" Correct the figure, or confirm its source if you have checked it. Claude's sentence stays in the advisor record.`);
    expect(html).toMatch(/<button[^>]*>Edit<\/button>/);
    const edited = renderToStaticMarkup(React.createElement(HeldNote, { rec: { ...rec, rationale: "Sell some Apple. My own words." }, onEdit: () => {}, onConfirm: () => {} }));
    expect(edited).toBe("");
  });

  it("editing one leg's reason gives the group's other legs the same edit, so the group keeps one reason", async () => {
    const { groupReasonEdits } = await import("@/engines/clientWording");
    const leg = (id: string, rationale: string, groupId = "g1") => ({ id, rationale, linked: { groupId, legs: 2 } }) as unknown as Recommendation;
    const old = `Sell some Apple. ${HELD_GROUP}`;
    const recs = [leg("a", old), leg("b", old), leg("c", old, "g2"), leg("d", "Its own words.")];
    const edited = { ...recs[0], rationale: "Sell some Apple. My own words." };
    expect(groupReasonEdits(edited, recs).map((r) => [r.id, r.rationale])).toEqual([["b", "Sell some Apple. My own words."]]);
    // A leg the advisor had already worded differently keeps its words; an unchanged reason changes nothing.
    expect(groupReasonEdits(edited, [recs[0], leg("b", "Different.")])).toEqual([]);
    expect(groupReasonEdits(recs[0], recs)).toEqual([]);
    // Allocation legs carry the group on allocationLeg.
    const al = (id: string) => ({ id, rationale: old, allocationLeg: { groupId: "g9" } }) as unknown as Recommendation;
    expect(groupReasonEdits({ ...al("x"), rationale: "New." }, [al("x"), al("y")]).map((r) => r.id)).toEqual(["y"]);
  });

  it("the workspace's figure status counts trades as supported and names the unmatched figures", async () => {
    const { FigureStatus } = await import("@/components/copilot/CopilotWorkspace");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const only = renderToStaticMarkup(React.createElement(FigureStatus, { figures: { claims: 3, matched: 1, unsupported: [], unchecked: [], trades: ["USD 300,000", "USD 25,000"] } as never }));
    expect(textOf(only)).toMatch(/3 figures checked[^.]*; all matched or restate this run's own trades\./);
    const mixed = textOf(renderToStaticMarkup(React.createElement(FigureStatus, { figures: { claims: 3, matched: 1, unsupported: ["USD 9,999"], unchecked: [], trades: ["USD 300,000"] } as never })));
    expect(mixed).toMatch(/Restate this run's own trades \(amounts Stratovell built and checked\): USD 300,000\./);
    expect(mixed).toMatch(/Not supported by any engine result or this run's trades[^:]*: USD 9,999\./);
  });
});

describe("8e: draft presentation", () => {
  it("an empty agent trace shows no steps list or count", async () => {
    const { RunDetails } = await import("@/components/copilot/CopilotWorkspace");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const base = { mode: "live", provider: null, usage: null, context: { alternativeName: "Working draft", inputRevision: "r1" } } as never as import("@/copilot/agent").CopilotResult;
    const empty = renderToStaticMarkup(React.createElement(RunDetails, { result: { ...base, trace: [] } }));
    expect(textOf(empty)).not.toMatch(/what the agent did|0 steps/);
    expect(empty).not.toContain("<ol");
    const two = renderToStaticMarkup(React.createElement(RunDetails, { result: { ...base, trace: [{ name: "get_scope_overview", ok: true, summary: "Scope read." }, { name: "propose_allocation", ok: true, summary: "Decision checked." }] } as never }));
    expect(textOf(two)).toMatch(/what the agent did \(2 steps\)/);
  });

  it("the draft card's phase line uses PR 1's word for Claude's work", async () => {
    const { previewLine, PREVIEW_ONLY } = await import("@/copilot/request");
    expect(previewLine(null)).toBe(PREVIEW_ONLY);
    expect(previewLine("Draft returned")).toBe("Draft returned — nothing added yet.");
    expect(previewLine("Revised")).toBe("Revised — nothing added yet.");
    // Out of date and Update shared describe the share, not this draft: the card keeps its own line.
    expect(previewLine("Out of date")).toBe(PREVIEW_ONLY);
    expect(previewLine("Update shared")).toBe(PREVIEW_ONLY);
  });
});
