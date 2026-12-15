import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACC, CASH, EQUITY, NOW, load, portfolio, snapshotOf, store, type M } from "./support/allocationFixture";
import { approvedListEntries } from "@/engines/allocationProposal";

// PR 6c-3 (docs/roadmap/COMPLETE_PROPOSALS.md, EVIDENCE_BASED_PROPOSALS.md 8.3): the advisor's approved list. Securities
// the advisor has already identified, valued and classified, which Claude may buy from without a lookup. A purchase from
// the list takes the list entry as its review when the draft is accepted, if the entry is unchanged since Claude saw it.
// The price never leaves the browser. Fictional data only; no provider call, no network.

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

const DIVIDEND = {
  name: "Fictional Harbor Dividend Fund",
  identifier: { type: "ticker", value: "ZZHD" },
  valuation: { price: 52.17, currency: "USD", asOf: "2026-11-20", source: "Custodian quote (fictional)" },
  classification: { source: "advisor", assetClass: "equity", securityType: "etf" },
};
const TREASURY = {
  name: "Fictional Short Treasury Fund",
  identifier: { type: "ticker", value: "ZZST" },
  valuation: { price: 100.03, currency: "USD", asOf: "2026-11-21", source: "Prospectus NAV (fictional)" },
  classification: { source: "advisor", assetClass: "fixed_income", securityType: "etf", industry: { scheme: "sec_sic", code: "6189" } },
};

async function withList(edit?: (m: M) => void) {
  const m = await load();
  portfolio(m, "cash_and_caution");
  store(m).setAccountFunding(ACC, { cashHoldingId: CASH, reserve: 1_000, reserveCurrency: "USD" });
  expect(store(m).saveApprovedSecurity(DIVIDEND as never)).toEqual([]);
  expect(store(m).saveApprovedSecurity(TREASURY as never)).toEqual([]);
  edit?.(m);
  return m;
}
const list = (m: M) => store(m).approvedList;

type Mode = "private" | "security_specific";
function run(m: M, mode: Mode = "private") {
  const snap = { ...snapshotOf(m), approvedEntries: approvedListEntries(store(m).approvedList) } as Record<string, unknown>;
  const ctx = new m.CopilotContext((mode === "private" ? snap : { ...snap, share: { mode, named: [] } }) as never, NOW);
  ctx.task = "allocation_proposal";
  m.executeTool(ctx, "get_portfolio_overview", {});
  const scope = m.executeTool(ctx, "get_scope_overview", {});
  m.executeTool(ctx, "get_client_evidence", {});
  ctx.turn = 1;
  return { ctx, scope };
}
const W = [
  { asset_class: "equity", pct: 68 },
  { asset_class: "fixed_income", pct: 27 },
  { asset_class: "cash", pct: 5 },
];
const PROPOSE = (ref: string, amount = 10_000) => ({
  outcome: "propose_changes",
  headline: "Move part of the equity fund to an approved dividend fund",
  rationale: "The client accepts moderate losses; the advisor's approved list has a lower-volatility equity fund.",
  client_basis: [{ question: "liquidity", supports: "The withdrawal falls within a year, so less is held in equities." }],
  proposed_weights: W,
  alternative: { summary: "Keep the equity fund only." },
  groups: [
    {
      title: "Replace part of the equity fund with the approved dividend fund",
      rationale: "Funded within the same account by the group's own sale.",
      legs: [
        { holding_id: EQUITY, change: "reduce", amount },
        { approved: { ref }, account_id: ACC, change: "increase", amount },
      ],
      evidence: ["client.liquidity"],
    },
  ],
});
type Rec = { id: string; destination?: { name: string; assetClass: string; candidate?: Record<string, unknown> } };
const listLeg = (drafts: Rec[]) => drafts.find((d) => d.destination?.candidate)!;

describe("PR 6c-3: the approved list in the store", () => {
  it("an entry is validated: no name, a bad identifier, no price, a future date, Claude's or a vendor's classification are refused", async () => {
    const m = await load();
    const bad: [Record<string, unknown>, RegExp][] = [
      [{ ...DIVIDEND, name: "  " }, /name/i],
      [{ ...DIVIDEND, identifier: { type: "ticker", value: "ZZ HD!" } }, /identifier/i],
      [{ ...DIVIDEND, valuation: { ...DIVIDEND.valuation, price: 0 } }, /price/i],
      [{ ...DIVIDEND, valuation: { ...DIVIDEND.valuation, asOf: "2026-12-30" } }, /future/i],
      [{ ...DIVIDEND, valuation: { ...DIVIDEND.valuation, source: "" } }, /where the price comes from/i],
      [{ ...DIVIDEND, classification: { ...DIVIDEND.classification, source: "claude" } }, /your own/i],
      [{ ...DIVIDEND, classification: { ...DIVIDEND.classification, industry: { scheme: "licensed_vendor", label: "Anything" } } }, /vendor/i],
    ];
    for (const [input, msg] of bad) {
      const problems = store(m).saveApprovedSecurity(input as never);
      expect(problems.join(" ")).toMatch(msg);
    }
    expect(list(m)).toEqual([]);
  });

  it("a valid entry is saved with an ID and date; an advisor SIC code is labelled as the advisor's entry; editing keeps its ID", async () => {
    const m = await withList();
    expect(list(m).map((e) => e.name)).toEqual([DIVIDEND.name, TREASURY.name]);
    const t = list(m)[1];
    expect(t.classification.industry).toEqual({ scheme: "sec_sic", code: "6189", label: "Entered by the advisor" });
    expect(t.identifier).toEqual({ type: "ticker", value: "ZZST" });
    expect(t.updatedAt).toBe(NOW.toISOString());
    vi.setSystemTime(new Date("2026-11-28T09:00:00Z"));
    expect(store(m).saveApprovedSecurity({ ...TREASURY, valuation: { ...TREASURY.valuation, price: 100.05 } } as never, t.id)).toEqual([]);
    expect(list(m)).toHaveLength(2);
    expect(list(m)[1]).toMatchObject({ id: t.id, valuation: { price: 100.05 }, updatedAt: "2026-11-28T09:00:00.000Z" });
    store(m).removeApprovedSecurity(t.id);
    expect(list(m).map((e) => e.name)).toEqual([DIVIDEND.name]);
  });

  it("the list is the advisor's reference data: a new client keeps it", async () => {
    const m = await withList();
    store(m).startNewClient();
    expect(list(m).map((e) => e.name)).toEqual([DIVIDEND.name, TREASURY.name]);
  });

  it("a v13 backup carries the list and restores it; a backup without it restores an empty list", async () => {
    const m = await withList();
    const opts = { disclosureIds: m.DISCLOSURE_LIBRARY.map((d: { id: string }) => d.id) };
    const text = m.serializeBackup(m.createBackup(store(m), NOW));
    const parsed = m.parseBackup(text, opts);
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    expect((parsed.backup.engagement as unknown as { approvedList: unknown[] }).approvedList).toHaveLength(2);
    const restored = m.restoredState(parsed.backup, store(m), { replaceFirm: false }) as unknown as { approvedList: { name: string }[] };
    expect(restored.approvedList.map((e) => e.name)).toEqual([DIVIDEND.name, TREASURY.name]);
    const without = JSON.parse(text);
    delete without.engagement.approvedList;
    const parsed2 = m.parseBackup(JSON.stringify(without), opts);
    if (!parsed2.ok) throw new Error(parsed2.errors.join("; "));
    expect((m.restoredState(parsed2.backup, store(m), { replaceFirm: false }) as unknown as { approvedList: unknown[] }).approvedList).toEqual([]);
  });
});

describe("PR 6c-3: what is shared of the approved list", () => {
  it("the price and its source never leave the browser, in the app or in a share", async () => {
    const m = await withList();
    const { copilotSnapshot } = await import("@/copilot/request");
    const { connectorShare } = await import("@/copilot/connectorInputs");
    const snap = copilotSnapshot(store(m));
    expect(snap.approvedEntries).toHaveLength(2);
    expect(snap.approvedEntries![0]).toMatchObject({ ref: "approved.A1", name: DIVIDEND.name, assetClass: "equity", securityType: "etf", valuation: { currency: "USD", asOf: "2026-11-20" } });
    const { inputs } = connectorShare(snap, { salt: "s".repeat(32), share: { mode: "security_specific", named: [list(m)[0].id] } });
    for (const text of [JSON.stringify(snap), JSON.stringify(inputs)]) {
      expect(text).not.toMatch(/52\.17|100\.03|Custodian quote|Prospectus NAV/);
    }
  });

  // Codex's review of 46f3750 (finding 1): an accepted list purchase takes the entry, price and source included, as its
  // review. The next in-app request carries the records, so it must not carry that price either. The revision the
  // browser sends, the one the server recomputes and the one an accept checks against the live workspace still agree.
  it("after a list purchase is accepted, the next in-app request still carries no price or price source", async () => {
    const m = await withList();
    const { ctx } = run(m);
    expect(m.executeTool(ctx, "propose_allocation", PROPOSE("approved.A1")).isError).toBe(false);
    expect(store(m).acceptAgentDrafts(ctx.drafts as never, m.agentContextOf(snapshotOf(m) as never))).toMatchObject({ ok: true });
    const leg = listLeg(ctx.drafts as Rec[]);
    expect(store(m).recommendations.find((r) => r.id === leg.id)!.destination!.candidate!.review!.valuation).toEqual(DIVIDEND.valuation);

    const { copilotRequest } = await import("@/copilot/request");
    const { contextMismatch } = await import("@/copilot/context");
    const { forReadiness } = await import("@/engines/importCompleteness");
    const req = copilotRequest(store(m), "What next?");
    expect(JSON.stringify(req)).not.toMatch(/52\.17|Custodian quote/);
    const sent = req.snapshot.recommendations.find((r) => r.id === leg.id)!;
    expect(sent.destination!.candidate!.review!.valuation).toEqual({ currency: "USD", asOf: "2026-11-20" });
    // The server reads the request as it came: still reviewed, still executable.
    const { candidateGaps } = await import("@/engines/allocationProposal");
    expect(candidateGaps(sent, req.snapshot.client)).toEqual([]);
    // The revision agrees: on the server (what it received) and on accept (the live workspace).
    expect(contextMismatch(req.context, req.snapshot)).toBeNull();
    const s = store(m);
    expect(contextMismatch(req.context, { ...s, sourceDocuments: s.sourceDocuments.map(forReadiness) })).toBeNull();
    // A new price recorded on the review still changes the revision (its review date changes with it).
    const before = req.context.inputRevision;
    vi.setSystemTime(new Date("2026-11-27T13:00:00Z"));
    expect(s.reviewCandidate(leg.id, { valuation: { ...DIVIDEND.valuation, price: 53 }, classification: { source: "advisor", assetClass: "equity", securityType: "etf" } } as never)).toMatchObject({ ok: true });
    expect(copilotRequest(store(m), "").context.inputRevision).not.toBe(before);
  });

  // Codex's review of 46f3750 (finding 2): the editor keeps "Your industry category" as classification.advisorCategory,
  // beside or instead of an SEC SIC code. It travels with the entry, is listed word for word on the consent page, and
  // get_scope_overview gives it labelled as the advisor's own category.
  it("the advisor's own industry category travels with the entry, on the consent page and in get_scope_overview", async () => {
    const m = await withList((mm) => {
      store(mm).saveApprovedSecurity({ ...DIVIDEND, classification: { ...DIVIDEND.classification, advisorCategory: "Dividend income" } } as never, list(mm)[0].id);
      store(mm).saveApprovedSecurity({ ...TREASURY, classification: { ...TREASURY.classification, advisorCategory: "Cash alternatives" } } as never, list(mm)[1].id);
    });
    const { copilotSnapshot } = await import("@/copilot/request");
    const { connectorShare, connectorPreview } = await import("@/copilot/connectorInputs");
    const snap = copilotSnapshot(store(m));
    expect(snap.approvedEntries!.map((e) => e.advisorCategory)).toEqual(["Dividend income", "Cash alternatives"]);
    const inputs = connectorShare(snap, { salt: "s".repeat(32) }).inputs;
    expect(inputs.approvedEntries!.map((e) => e.advisorCategory)).toEqual(["Dividend income", "Cash alternatives"]);
    expect(inputs.approvedEntries![1].industry).toMatchObject({ scheme: "sec_sic", code: "6189" });
    expect(connectorShare(inputs as never).inputs.approvedEntries).toEqual(inputs.approvedEntries);
    expect(connectorPreview(inputs).freeText).toEqual(
      expect.arrayContaining([
        { what: "Industry category (your own) for Approved security 1", text: "Dividend income" },
        { what: "Industry category (your own) for Approved security 2", text: "Cash alternatives" },
      ])
    );
    const { scope } = run(m);
    const out = JSON.parse(scope.content) as { approved_list: { ref: string; industry?: string; advisor_category?: string }[] };
    expect(out.approved_list[0]).toMatchObject({ ref: "approved.A1", advisor_category: "Dividend income (the advisor's own category)" });
    expect(out.approved_list[0].industry).toBeUndefined();
    expect(out.approved_list[1]).toMatchObject({ industry: "SEC SIC 6189 (SEC's industry code, not GICS)", advisor_category: "Cash alternatives (the advisor's own category)" });
  });

  it("private: each entry is 'Approved security N' with no identifier; security-specific: only the ticked entries are named", async () => {
    const m = await withList();
    const { copilotSnapshot } = await import("@/copilot/request");
    const { connectorShare, connectorPreview } = await import("@/copilot/connectorInputs");
    const snap = copilotSnapshot(store(m));
    const priv = connectorShare(snap, { salt: "s".repeat(32) }).inputs;
    expect(priv.approvedEntries!.map((e) => e.name)).toEqual(["Approved security 1", "Approved security 2"]);
    expect(JSON.stringify(priv)).not.toMatch(/ZZHD|ZZST|Harbor|Treasury Fund/);
    expect(priv.approvedEntries![0].id).toMatch(/^appr_[0-9a-f]{16}$/);
    expect(priv.approvedEntries![1].industry).toMatchObject({ scheme: "sec_sic", code: "6189" });

    const named = connectorShare(snap, { salt: "s".repeat(32), share: { mode: "security_specific", named: [list(m)[1].id] } }).inputs;
    expect(named.approvedEntries!.map((e) => e.name)).toEqual(["Approved security 1", TREASURY.name]);
    expect(named.approvedEntries![1].identifier).toEqual({ type: "ticker", value: "ZZST" });
    expect(named.approvedEntries![0].identifier).toBeUndefined();
    expect(named.share).toMatchObject({ mode: "security_specific" });
    // The server re-applies the projection to what it received: nothing changes.
    expect(connectorShare(named as never).inputs.approvedEntries).toEqual(named.approvedEntries);

    // The consent page says what is shared of the list, and which entries are named.
    const preview = connectorPreview(named);
    expect(preview.approved).toEqual({ count: 2, named: [{ label: "Approved security 2", name: TREASURY.name }] });
  });

  it("a restricted security that is on the list is relabelled as the entry is shared", async () => {
    const m = await withList((mm) => {
      store(mm).setDiscoveryAnswer("restrictedInvestments", { securities: ["ZZHD"] });
      store(mm).reviewDiscoveryAnswers(["restrictedInvestments"]);
    });
    const { copilotSnapshot } = await import("@/copilot/request");
    const { connectorShare } = await import("@/copilot/connectorInputs");
    const inputs = connectorShare(copilotSnapshot(store(m)), { salt: "s".repeat(32) }).inputs;
    expect(inputs.client.restrictedSecurities).toEqual(["Approved security 1"]);
  });

  it("the advisor can tick an approved-list entry to name it", async () => {
    const m = await withList();
    store(m).setShareSettings({ mode: "security_specific", named: [list(m)[0].id, "not-an-id"] });
    expect(store(m).shareSettings).toEqual({ mode: "security_specific", named: [list(m)[0].id] });
  });
});

describe("PR 6c-3: Claude buys from the approved list", () => {
  it("get_scope_overview lists the approved list by ref, without a price", async () => {
    const m = await withList();
    const { scope } = run(m);
    expect(scope.isError).toBe(false);
    const out = JSON.parse(scope.content) as { approved_list: { ref: string; name: string; asset_class: string }[] };
    expect(out.approved_list.map((e) => [e.ref, e.name, e.asset_class])).toEqual([
      ["approved.A1", DIVIDEND.name, "equity"],
      ["approved.A2", TREASURY.name, "fixed_income"],
    ]);
    expect(scope.content).not.toMatch(/52\.17/);
  });

  it("an unknown approved ref refuses the whole decision", async () => {
    const m = await withList();
    const { ctx } = run(m);
    const r = m.executeTool(ctx, "propose_allocation", PROPOSE("approved.A9"));
    expect(r.isError).toBe(true);
    expect(r.content).toMatch(/approved\.A9/);
    expect(ctx.drafts).toHaveLength(0);
  });

  it("a leg from the list is a purchase of that entry, recorded with the entry's ID and date, and accepted with the entry as its review", async () => {
    const m = await withList();
    const { ctx } = run(m);
    const r = m.executeTool(ctx, "propose_allocation", PROPOSE("approved.A1"));
    expect(r.isError, r.content).toBe(false);
    const leg = listLeg(ctx.drafts as Rec[]);
    expect(leg.destination!.candidate).toMatchObject({ origin: "approved", approved: { id: list(m)[0].id, updatedAt: list(m)[0].updatedAt } });
    expect(leg.destination!.candidate!.review).toBeUndefined();

    const snapshot = snapshotOf(m);
    expect(store(m).acceptAgentDrafts(ctx.drafts as never, m.agentContextOf(snapshot as never))).toMatchObject({ ok: true });
    const all = store(m).recommendations;
    const saved = all.find((x) => x.id === leg.id)!;
    expect(saved.destination!.candidate!.review).toMatchObject({
      valuation: DIVIDEND.valuation,
      classification: { source: "advisor", assetClass: "equity", securityType: "etf" },
    });
    expect(saved.destination!.name).toBe("Fictional Harbor Dividend Fund (ZZHD)");
    const { isExploratory, candidateGaps } = await import("@/engines/allocationProposal");
    expect(candidateGaps(saved, store(m).client)).toEqual([]);
    expect(all.filter((x) => (ctx.drafts as Rec[]).some((d) => d.id === x.id)).some((x) => isExploratory(x, all, store(m).client))).toBe(false);
  });

  it("an entry changed or removed after Claude saw it leaves the purchase for the advisor to review", async () => {
    for (const change of [
      (m: M) => store(m).saveApprovedSecurity({ ...DIVIDEND, valuation: { ...DIVIDEND.valuation, price: 53 } } as never, list(m)[0].id),
      (m: M) => store(m).removeApprovedSecurity(list(m)[0].id),
    ]) {
      const m = await withList();
      const { ctx } = run(m);
      m.executeTool(ctx, "propose_allocation", PROPOSE("approved.A1"));
      vi.setSystemTime(new Date("2026-11-27T13:00:00Z"));
      change(m);
      const snapshot = snapshotOf(m);
      expect(store(m).acceptAgentDrafts(ctx.drafts as never, m.agentContextOf(snapshot as never))).toMatchObject({ ok: true });
      const all = store(m).recommendations;
      const saved = all.find((x) => x.id === listLeg(ctx.drafts as Rec[]).id)!;
      expect(saved.destination!.candidate!.review).toBeUndefined();
      const { isExploratory, candidateGaps } = await import("@/engines/allocationProposal");
      expect(candidateGaps(saved, store(m).client).length).toBeGreaterThan(0);
      expect(isExploratory(saved, all, store(m).client)).toBe(true);
      vi.setSystemTime(NOW);
    }
  });

  it("an entry the client restricted can't be bought", async () => {
    const m = await withList((mm) => {
      store(mm).setDiscoveryAnswer("restrictedInvestments", { securities: ["ZZHD"] });
      store(mm).reviewDiscoveryAnswers(["restrictedInvestments"]);
    });
    const { ctx } = run(m);
    const r = m.executeTool(ctx, "propose_allocation", PROPOSE("approved.A1"));
    expect(r.isError, r.content).toBe(false);
    expect(ctx.allocation!.groups[0].problem).toMatch(/restricted/i);
  });
});
