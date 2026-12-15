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
