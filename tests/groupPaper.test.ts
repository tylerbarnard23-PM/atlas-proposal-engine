import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BONDS, EQUITY, NOW, load, portfolio, store, type M } from "./support/allocationFixture";

// PR 7 (docs/roadmap/RECOMMENDATION_EXPERIENCE.md): each group of Claude's decision reads as an advisor's working
// paper, from the shared engines only. The restriction check covers named securities and restricted categories; an
// AI-suggested or missing classification reads "can't check", never "no conflict". Fictional data only.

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

type Category = { kind: "asset_class" | "security_type" | "industry"; scheme?: "sec_sic" | "advisor_category"; value: string; label: string; appliesTo: "new_purchases" | "all_holdings" };
const SIC_3571: Category = { kind: "industry", scheme: "sec_sic", value: "3571", label: "Electronic Computers", appliesTo: "new_purchases" };
const HARDWARE: Category = { kind: "industry", scheme: "advisor_category", value: "Hardware", label: "Hardware", appliesTo: "new_purchases" };

async function restricted(securities: string[], categories: Category[]) {
  const m = await load();
  portfolio(m, "growth", (s) => {
    s.setDiscoveryAnswer("restrictedInvestments", { securities, categories: categories as never });
    s.reviewDiscoveryAnswers(["restrictedInvestments"]);
  });
  return m;
}

const record = (status: "verified" | "advisor_entered" | "ai_suggested" | "unknown", extra: Record<string, unknown> = {}) => ({
  key: `holding:${EQUITY}`,
  securityType: "stock",
  assetClass: "equity",
  provenance: { status, source: status === "verified" ? "synthetic_fixture" : status === "advisor_entered" ? "advisor" : "claude" },
  corrections: [],
  ...extra,
});

async function check(m: M, rec?: Record<string, unknown>, holdingExtra: Record<string, unknown> = {}) {
  const { legRestriction } = await import("@/engines/allocationProposal");
  const h = { ...store(m).holdings.find((x) => x.id === EQUITY)!, ...holdingExtra };
  return legRestriction(store(m).client, h as never, rec as never);
}

describe("legRestriction: buying more of a holding already owned", () => {
  it("a security the client named is blocked, as before", async () => {
    const m = await restricted(["Fictional Equity Fund"], []);
    expect(await check(m)).toEqual({ kind: "blocked", text: expect.stringMatching(/Fictional Equity Fund is a restricted investment/) });
  });

  it("a restricted asset class or security type is checked against the holding's recorded class and type", async () => {
    const byClass = await restricted([], [{ kind: "asset_class", value: "equity", label: "Equities", appliesTo: "new_purchases" }]);
    expect(await check(byClass)).toMatchObject({ kind: "blocked", text: expect.stringMatching(/restricted category.*Equities/) });
    const byType = await restricted([], [{ kind: "security_type", value: "etf", label: "ETFs", appliesTo: "all_holdings" }]);
    expect(await check(byType)).toMatchObject({ kind: "blocked", text: expect.stringMatching(/ETFs/) });
    // A different type is no conflict.
    expect(await check(byType, undefined, { assetType: "mutual_fund" })).toBeNull();
    // No type recorded anywhere: can't check, never "no conflict".
    expect(await check(byType, undefined, { assetType: undefined })).toMatchObject({ kind: "unchecked", text: expect.stringMatching(/Can't check/) });
  });

  it("a restricted SEC SIC industry is checked only against a verified or advisor-entered SIC code", async () => {
    const m = await restricted([], [SIC_3571]);
    const sic = (code: string) => ({ industry: { scheme: "sec_sic", code, label: "ELECTRONIC COMPUTERS" } });
    // A single-company stock, so an industry applies.
    const stock = { assetType: "stock" };
    expect(await check(m, record("verified", sic("3571")), stock)).toMatchObject({ kind: "blocked", text: expect.stringMatching(/restricted industry.*Electronic Computers/) });
    expect(await check(m, record("advisor_entered", sic("3571")), stock)).toMatchObject({ kind: "blocked" });
    expect(await check(m, record("verified", sic("2834")), stock)).toBeNull();
    // Only Claude's suggestion: not a classification.
    const suggested = record("verified", { suggestion: { fields: sic("3571"), provenance: { status: "ai_suggested", source: "claude" }, at: NOW.toISOString() } });
    expect(await check(m, suggested, stock)).toMatchObject({ kind: "unchecked", text: expect.stringMatching(/Can't check: not classified/) });
    expect(await check(m, record("ai_suggested", sic("3571")), stock)).toMatchObject({ kind: "unchecked" });
    // No record, or an industry only in the advisor's category scheme.
    expect(await check(m, undefined, stock)).toMatchObject({ kind: "unchecked" });
    expect(await check(m, record("advisor_entered", { industry: { scheme: "advisor_category", label: "Hardware" } }), stock)).toMatchObject({ kind: "unchecked" });
    // A fund doesn't hold an industry, so the restriction can't be checked on it.
    expect(await check(m, undefined, { assetType: "etf" })).toMatchObject({ kind: "unchecked" });
  });

  it("a restricted advisor category is checked against the advisor's category", async () => {
    const m = await restricted([], [HARDWARE]);
    const stock = { assetType: "stock" };
    expect(await check(m, record("advisor_entered", { industry: { scheme: "advisor_category", label: "Hardware" } }), stock)).toMatchObject({ kind: "blocked" });
    expect(await check(m, record("verified", { industry: { scheme: "sec_sic", code: "3571", label: "ELECTRONIC COMPUTERS" } }), stock)).toMatchObject({ kind: "unchecked" });
  });

  it("a conflict found is reported even when another restricted category can't be checked", async () => {
    const m = await restricted([], [SIC_3571, { kind: "asset_class", value: "equity", label: "Equities", appliesTo: "new_purchases" }]);
    expect(await check(m, undefined, { assetType: "stock" })).toMatchObject({ kind: "blocked", text: expect.stringMatching(/Equities/) });
  });

  it("restrictions not reviewed with the client are left to legProblem (nothing to check here)", async () => {
    const m = await load();
    portfolio(m, "growth", (s) => s.setDiscoveryAnswer("restrictedInvestments", { securities: [], categories: [SIC_3571] as never }));
    // portfolio() reviews the brief; an edit after it makes the answer stale.
    store(m).setDiscoveryAnswer("restrictedInvestments", { securities: [], categories: [HARDWARE] as never });
    expect(await check(m, undefined, { assetType: "stock" })).toBeNull();
    void BONDS;
  });
});

describe("groupPaper: one group as the advisor's working paper, from the shared engines", () => {
  // The brief's page 2: group 0 moves 25,000 from the equity fund to cash; group 1 from the equity fund to the bond fund.
  async function prepared(edit?: Parameters<typeof portfolio>[2], group = 0) {
    const m = await load();
    portfolio(m, "cash_and_caution", edit);
    const { prepare, inputs, legsOf } = await import("./support/allocationFixture");
    const r = await prepare(m);
    expect(r.allocation.groups.length).toBeGreaterThan(0);
    return { m, r, inp: inputs(m) as never, legs: legsOf(r, group) };
  }

  it("the group's own before and after by asset class is the evaluator's, with the group's legs alone", async () => {
    const { r, inp, legs } = await prepared();
    const { groupPaper } = await import("@/engines/groupPaper");
    const { evaluateSelection } = await import("@/engines/allocationProposal");
    const paper = groupPaper(inp, legs, { classifications: [] });
    const before = evaluateSelection(inp, [], null).rows;
    const after = evaluateSelection(inp, legs, null).rows;
    for (const row of paper.mix) {
      expect(row.beforePct).toBe(before.find((x) => x.assetClass === row.assetClass)?.resultPct ?? 0);
      expect(row.afterPct).toBe(after.find((x) => x.assetClass === row.assetClass)?.resultPct ?? 0);
    }
    // The fixture's group moves money between classes: at least one row moves, and none is invented.
    expect(paper.mix.some((x) => Math.abs(x.deltaPts) >= 0.05)).toBe(true);
    expect(new Set(paper.mix.map((x) => x.assetClass))).toEqual(new Set([...before, ...after].map((x) => x.assetClass)));
    expect(r.allocation.groups[0].legs.length).toBe(legs.length);
  });

  it("Codex review of c8f860a: once the advisor adds the group, its paper still shows the group's own effect, not 'no change'", async () => {
    const { m, r, inp, legs } = await prepared();
    const { groupPaper } = await import("@/engines/groupPaper");
    const { inputs } = await import("./support/allocationFixture");
    const fresh = groupPaper(inp, legs, { classifications: [] });
    expect(store(m).acceptAgentDrafts(legs, r.context)).toMatchObject({ ok: true });
    const added = inputs(m) as never as { recommendations: { id: string }[]; draft: { memberIds: string[] } };
    // The legs are now saved and members of the alternative.
    for (const l of legs) {
      expect(added.recommendations.some((x) => x.id === l.id)).toBe(true);
      expect(added.draft.memberIds).toContain(l.id);
    }
    const after = groupPaper(added as never, legs, { classifications: [] });
    expect(after.mix).toEqual(fresh.mix);
    expect(after.mix.some((x) => Math.abs(x.deltaPts) >= 0.05)).toBe(true);
    expect(after.exposure).toEqual(fresh.exposure);
    expect(after.largest).toEqual(fresh.largest);
    expect(after.cash).toEqual(fresh.cash);
  });

  it("exposure it moves comes from evaluateExposure without and with the group; a bucket no source states stays 'not available', never zero", async () => {
    const { inp, legs } = await prepared();
    const { groupPaper } = await import("@/engines/groupPaper");
    const { deskWith } = await import("@/engines/allocationProposal");
    const { evaluateExposure } = await import("@/engines/exposureEngine");
    const paper = groupPaper(inp, legs, { classifications: [] });
    const without = evaluateExposure({ desk: deskWith(inp), holdings: (inp as { holdings: never[] }).holdings, classifications: [] });
    const withGroup = evaluateExposure({ desk: deskWith(inp, legs), holdings: (inp as { holdings: never[] }).holdings, classifications: [] });
    expect(paper.exposure.map((d) => d.dimension)).toEqual(["industry", "geography", "currency"]);
    const industry = paper.exposure.find((d) => d.dimension === "industry")!;
    for (const b of industry.moved) {
      expect(b.beforePct).toBe(without.dimensions.industry.buckets.find((x) => x.id === b.id)?.proposedPct ?? null);
      expect(b.afterPct).toBe(withGroup.dimensions.industry.buckets.find((x) => x.id === b.id)?.proposedPct ?? null);
    }
    // Nothing in the fixture is classified: the equity fund's industry is not available, and its weight is shown as such.
    const na = industry.moved.find((b) => b.kind === "not_available");
    expect(na).toBeDefined();
    expect(na!.afterPct).not.toBeNull();
    expect(industry.coverage).toEqual({ before: without.dimensions.industry.coverage.proposed, after: withGroup.dimensions.industry.coverage.proposed });
    // One currency: nothing moves there.
    expect(paper.exposure.find((d) => d.dimension === "currency")!.moved).toEqual([]);
  });

  it("the largest single position before and after the group, directly held only", async () => {
    const { inp, legs } = await prepared();
    const { groupPaper } = await import("@/engines/groupPaper");
    const paper = groupPaper(inp, legs, { classifications: [] });
    expect(paper.largest.before).toMatchObject({ name: "Fictional Equity Fund", pct: 70 });
    expect(paper.largest.after).toMatchObject({ name: "Fictional Equity Fund", pct: 65 });
  });

  it("per leg: the cash it moves, its direction, and the missing tax facts actionTaxFacts reports; no gain is estimated", async () => {
    const { m, inp, legs } = await prepared();
    const { groupPaper } = await import("@/engines/groupPaper");
    const { actionTaxFacts } = await import("@/engines/actionTaxFacts");
    const { previewRecommendation } = await import("@/engines/recommendationPreview");
    const paper = groupPaper(inp, legs, { classifications: [] });
    expect(paper.legs.map((l) => l.id)).toEqual(legs.map((l) => l.id));
    const s = store(m);
    for (const l of paper.legs) {
      const rec = legs.find((x) => x.id === l.id)!;
      const preview = previewRecommendation({ rec, holdings: (inp as { holdings: never[] }).holdings, recommendations: s.recommendations, accounts: s.accounts, fx: { reportingCurrency: "USD", rates: [] }, sourceDocuments: [] });
      expect(l.tax).toEqual(actionTaxFacts(rec, { holdings: (inp as { holdings: never[] }).holdings, accounts: s.accounts, preview }));
      expect(l.restriction).toBeNull();
      expect(["reduce", "increase"]).toContain(l.change);
    }
    // The group's cash: the account's cash line before and after, from the evaluator.
    for (const c of paper.cash) expect(c.change).toBeCloseTo(c.after - c.before, 2);
    expect(paper.problems).toEqual([]);
    expect(JSON.stringify(paper)).not.toMatch(/gain|loss estimate/i);
  });

  it("a restricted category on a purchase blocks the group; the restriction is per leg, and a sale is never blocked by it", async () => {
    // A restricted asset class isn't a named security, so Claude's group is proposed; the card's check is what stops it.
    const { inp, legs } = await prepared((s) => {
      s.setDiscoveryAnswer("restrictedInvestments", { securities: [], categories: [{ kind: "asset_class", value: "fixed_income", label: "Bonds", appliesTo: "new_purchases" }] as never });
    }, 1);
    const { groupPaper } = await import("@/engines/groupPaper");
    const paper = groupPaper(inp, legs, { classifications: [] });
    const buy = paper.legs.find((l) => l.change === "increase")!;
    const sell = paper.legs.find((l) => l.change === "reduce")!;
    expect(buy.name).toBe("Fictional Core Bond Fund");
    expect(buy.restriction).toMatchObject({ kind: "blocked", text: expect.stringMatching(/Bonds/) });
    expect(sell.restriction).toBeNull();
    expect(paper.restriction).toBe("blocked");
  });
});
