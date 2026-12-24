import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";

// UI polish PR 5, 8c and 8d (docs/roadmap/UI_POLISH_PR5_PREPARATION.md): one Prepare action per screen, and in the
// questionnaire one progress indicator with one line of guidance per section. Rendered from the store, as the advisor
// sees the screens. Fictional data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));
const nav = vi.hoisted(() => ({ search: "", pathname: "/engagement/client/goals" }));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => nav.pathname,
  useRouter: () => ({ replace() {}, push() {}, prefetch() {} }),
}));
const storage = vi.hoisted(() => {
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
  (globalThis as { window?: unknown }).window = {
    localStorage: s,
    location: { search: "", href: "http://localhost/", pathname: "/", hash: "" },
    history: { pushState() {}, replaceState() {} },
  };
  return s;
});

async function load() {
  return {
    ...(await import("react-dom/server")),
    ...(await import("@/store/useStore")),
    ...(await import("@/components/profile/DiscoveryQuestionnaire")),
    ...(await import("@/data/seedHoldings")),
    ...(await import("@/data/seedAccounts")),
    ...(await import("@/data/seedFxRates")),
    GoalsPage: (await import("@/app/onboarding/goals/page")).default,
    ClientObjectivesPage: (await import("@/app/client-objectives/page")).default,
    ProposalStage: (await import("@/components/proposal/ProposalStage")).default,
  };
}
type M = Awaited<ReturnType<typeof load>>;
const store = (m: M) => m.useAtlasStore.getState();
const render = (m: M, el: React.ComponentType, at: string, search = "") => {
  nav.pathname = at;
  nav.search = search;
  m.useAtlasStore.setState({ hasHydrated: true });
  return m.renderToStaticMarkup(React.createElement(el));
};
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
/** The visible links and buttons on a screen, by their text. */
const actions = (html: string) => [...html.matchAll(/<(a|button)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((x) => text(x[2]));
const prepareActions = (html: string) => actions(html).filter((t) => /prepare.*with claude|draft.*with claude/i.test(t));
const count = (html: string, re: RegExp) => (text(html).match(re) ?? []).length;

function withPortfolio(m: M) {
  store(m).startNewClient();
  m.useAtlasStore.setState({ holdings: m.SEED_HOLDINGS, accounts: m.SEED_ACCOUNTS, fxRates: m.SEED_FX_RATES });
}
/** Every required question answered and reviewed, on a client with no holdings (no concentration question). */
function complete(m: M) {
  store(m).startNewClient();
  const s = store(m);
  s.setDiscoveryAnswer("objectives", { primary: "grow_wealth", secondary: [] });
  s.setDiscoveryAnswer("timeHorizon", { years: 15 });
  s.setDiscoveryAnswer("liquidity", { need: "none" });
  s.setDiscoveryAnswer("income", { need: "none" });
  s.setDiscoveryAnswer("lossWillingness", { level: "moderate" });
  s.setDiscoveryClarification("lossWillingness", "Would accept a fall of 10 to 20% (synthetic).");
  s.setDiscoveryAnswer("lossAbility", { level: "moderate" });
  s.setDiscoveryClarification("lossAbility", "15-year horizon, no withdrawals (synthetic).");
  s.setDiscoveryAnswer("behaviour", { declineResponse: "wait", feeling: "balance", tolerableFall: "10_20", pastDecline: "held" });
  s.setDiscoveryAnswer("riskAssessment", { level: "moderate", rationale: "Both assessments moderate; long horizon (synthetic)." });
  s.setDiscoveryAnswer("taxSensitivity", { level: "high" });
  s.setDiscoveryAnswer("securitiesToRetain", { securities: [] });
  s.setDiscoveryAnswer("restrictedInvestments", { securities: [] });
  store(m).recordDiscoveryReview();
}

beforeEach(() => {
  vi.resetModules();
  storage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("8c: one Prepare action per screen", () => {
  it("Client goals, discovery open: the status bar's draft link is the only one", async () => {
    const m = await load();
    withPortfolio(m);
    const html = render(m, m.GoalsPage, "/onboarding/goals");
    expect(prepareActions(html)).toEqual(["Prepare a preliminary draft with Claude"]);
  });

  it("Client goals, discovery complete in the full view: one Prepare proposal with Claude", async () => {
    const m = await load();
    complete(m);
    expect(prepareActions(render(m, m.GoalsPage, "/onboarding/goals"))).toEqual(["Prepare proposal with Claude"]);
  });

  it("Client goals, discovery complete in the guided summary: the summary's button is the one", async () => {
    const m = await load();
    complete(m);
    const html = render(m, m.GoalsPage, "/onboarding/goals", "discovery=guided");
    expect(html).toContain('data-done="true"');
    expect(prepareActions(html)).toEqual(["Prepare proposal with Claude"]);
    expect(html).toMatch(/data-testid="guided-continue"/);
    // While the advisor edits one answer from the summary, the status bar offers the way on again.
    expect(prepareActions(render(m, m.GoalsPage, "/onboarding/goals", "discovery=guided&q=timeHorizon"))).toEqual(["Prepare proposal with Claude"]);
  });

  it("Client objectives: one Continue to Proposal in each view, and one draft link while discovery is open", async () => {
    const m = await load();
    complete(m);
    for (const search of ["", "discovery=guided"]) {
      const html = render(m, m.ClientObjectivesPage, "/engagement/client/goals", search);
      expect(actions(html).filter((t) => t === "Continue to Proposal")).toHaveLength(1);
    }
    withPortfolio(m);
    const open = render(m, m.ClientObjectivesPage, "/engagement/client/goals");
    expect(actions(open).filter((t) => t === "Draft a preliminary proposal")).toHaveLength(1);
  });

  it("Proposal: the first choice is the one Prepare with Claude; Still to resolve names the step without linking to it", async () => {
    const m = await load();
    complete(m);
    const html = render(m, m.ProposalStage, "/engagement/proposal");
    const prepare = prepareActions(html);
    expect(prepare).toHaveLength(1);
    expect(prepare[0]).toMatch(/^Prepare with Claude/);
    const unresolved = html.match(/data-testid="proposal-unresolved"[\s\S]*?<\/ul>/)?.[0] ?? "";
    expect(text(unresolved)).toContain("Prepare the recommendations with Claude, or write your own");
    expect(unresolved).not.toMatch(/href="[^"]*#prepare"/);
    // With draft recommendations to review, the items that lead elsewhere keep their links.
    withPortfolio(m);
    m.useAtlasStore.setState({ recommendations: structuredClone((await import("@/data/seedRecommendations")).SEED_RECOMMENDATIONS) });
    const open = render(m, m.ProposalStage, "/engagement/proposal").match(/data-testid="proposal-unresolved"[\s\S]*?<\/ul>/)?.[0] ?? "";
    const items = [...open.matchAll(/<li\b[\s\S]*?<\/li>/g)].map((x) => x[0]);
    expect(items.length).toBeGreaterThan(0);
    expect(open).not.toContain('data-testid="unresolved-prepare"');
    for (const li of items) expect(li).toMatch(/<a\b[^>]*href="[^"]+"/);
  });
});

describe("8d: one progress indicator, one line of guidance per section", () => {
  it("the full view counts the whole questionnaire once", async () => {
    const m = await load();
    withPortfolio(m);
    const html = render(m, m.DiscoveryQuestionnaire, "/engagement/client/goals");
    expect(count(html, /\d+ of \d+ required questions complete/g)).toBe(1);
    expect(text(html)).not.toMatch(/required questions? outstanding/);
    expect(html).toMatch(/id="discovery-outstanding"[\s\S]*?Still needed/);
  });

  it("the guided step names its section without a second count", async () => {
    const m = await load();
    withPortfolio(m);
    const html = render(m, m.DiscoveryQuestionnaire, "/engagement/client/goals", "discovery=guided");
    const position = text(html.match(/data-testid="guided-position"[^>]*>[\s\S]*?<\/p>/)?.[0] ?? "");
    expect(position).not.toMatch(/left|required/);
    expect(position.length).toBeGreaterThan(0);
    expect(count(html, /\d+ of \d+ required questions complete/g)).toBe(1);
  });

  it("each section starts with one line of guidance from its state, beside Review section", async () => {
    const m = await load();
    withPortfolio(m);
    store(m).setDiscoveryAnswer("taxSensitivity", { level: "low" });
    const html = render(m, m.DiscoveryQuestionnaire, "/engagement/client/goals");
    const lines = [...html.matchAll(/data-testid="section-guidance-([A-E])"[^>]*>([\s\S]*?)<\/p>/g)].map((x) => [x[1], text(x[2])]);
    const sections = [...html.matchAll(/data-section="([A-E])" data-expanded="(?:true|false)"/g)].map((x) => x[1]);
    expect(lines.map(([s]) => s)).toEqual(sections);
    for (const [, line] of lines) expect(line).toMatch(/^(Nothing here is required|Record the client's answer|Check each answer|Complete\.)/);
    expect(lines.find(([s]) => s === "B")?.[1]).toBe("Record the client's answer to each required question, then review it.");
  });

  it("the optional group keeps a short label, and the bulk review's sentence is for screen readers only", async () => {
    const m = await load();
    withPortfolio(m);
    const html = render(m, m.DiscoveryQuestionnaire, "/engagement/client/goals");
    expect(html).toContain("Recommended and optional");
    expect(html).not.toContain("these never block progress");
    expect(html).toMatch(/<span id="discovery-review-help" class="sr-only">/);
  });
});
