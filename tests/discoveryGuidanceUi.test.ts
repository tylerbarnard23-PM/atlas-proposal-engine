import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerHash as shownHash } from "@/engines/clientDiscovery";
/** Mark reviewed / Review section as the advisor presses them: each answer's fingerprint as displayed now. */
const shownNow = (c: Parameters<typeof shownHash>[0], qs: Parameters<typeof shownHash>[1][]) => Object.fromEntries(qs.map((q) => [q, shownHash(c, q)]));
import * as React from "react";

// Discovery guidance (docs/roadmap/DISCOVERY_GUIDANCE.md): the questionnaire as the advisor sees it. The outstanding
// list, the plain statuses, the sections, the guided view and the page's one primary action, rendered from the store.
// Rendering never writes: answers and reviews change only through the advisor's own actions. Fictional data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));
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
    ...(await import("@/engines/clientDiscovery")),
    ...(await import("@/engines/complianceEngine")),
    ...(await import("@/components/profile/discoveryGuidance")),
    ...(await import("@/components/profile/DiscoveryQuestionnaire")),
    ...(await import("@/data/seedHoldings")),
    ...(await import("@/data/seedAccounts")),
    ...(await import("@/data/seedFxRates")),
    ClientObjectivesPage: (await import("@/app/client-objectives/page")).default,
  };
}
type M = Awaited<ReturnType<typeof load>>;
const store = (m: M) => m.useAtlasStore.getState();
const render = (m: M, el: React.ReactElement) => {
  m.useAtlasStore.setState({ hasHydrated: true });
  return m.renderToStaticMarkup(el);
};
const questionnaire = (m: M) => render(m, React.createElement(m.DiscoveryQuestionnaire));
const objectivesPage = (m: M) => render(m, React.createElement(m.ClientObjectivesPage));
const section = (page: string, q: string) => page.match(new RegExp(`<section[^>]*data-question="${q}"[\\s\\S]*?</section>`))?.[0] ?? "";
const attr = (page: string, q: string, name: string) => page.match(new RegExp(`<section[^>]*data-question="${q}"[^>]*>`))?.[0].match(new RegExp(`${name}="([^"]*)"`))?.[1];
function guide(m: M) {
  const s = store(m);
  const facts = m.discoveryFactsOf(s.holdings, s.fxRates, s.client.proposalOutputCurrency);
  const overview = m.discoveryOverview(s.client, facts);
  return { facts, overview, guide: m.outstandingDiscovery(s.client, overview, facts) };
}

/** A new client with no holdings (so the concentration question stays hidden). */
const fresh = (m: M) => store(m).startNewClient();
/** A new client holding the fictional seed portfolio, whose two private positions are concentrated. */
function withPortfolio(m: M) {
  store(m).startNewClient();
  m.useAtlasStore.setState({ holdings: m.SEED_HOLDINGS, accounts: m.SEED_ACCOUNTS, fxRates: m.SEED_FX_RATES });
}
/** Every required question answered as the advisor would, with the rationales a review needs; nothing reviewed. */
function answerRequired(m: M) {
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
}

beforeEach(() => {
  vi.resetModules();
  storage.clear();
  nav.search = "";
  nav.pathname = "/engagement/client/goals";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("the outstanding list at the top of the questionnaire", () => {
  it("lists exactly the evaluator's open required questions, before the sections, each with what is missing and a specific action", async () => {
    const m = await load();
    withPortfolio(m);
    store(m).setDiscoveryAnswer("behaviour", { declineResponse: "sell_some" });
    const page = questionnaire(m);
    const { guide: g } = guide(m);
    const rows = [...page.matchAll(/data-testid="outstanding-([a-zA-Z]+)"/g)].map((x) => x[1]).filter((q) => q !== "only"); // "outstanding-only" is the filter
    expect(rows).toEqual(g.items.map((i) => i.question));
    expect(rows).toContain("concentrations");
    expect(page.indexOf('id="discovery-outstanding"')).toBeLessThan(page.indexOf('id="discovery-A"'));
    for (const i of g.items) {
      const row = page.match(new RegExp(`data-testid="outstanding-${i.question}"[\\s\\S]*?</li>`))?.[0] ?? "";
      expect(row).toContain(i.label);
      expect(row).toContain(`data-kind="${i.kind}"`);
      expect(row).toMatch(new RegExp(`data-testid="outstanding-go-${i.question}"[^>]*>${i.action}`));
    }
    const behaviour = page.match(/data-testid="outstanding-missing-behaviour"[^>]*>[\s\S]*?<\/[a-z]+>/)?.[0] ?? "";
    expect(behaviour).toMatch(/steadiness against growth/);
    expect(page).not.toContain("Show me");
  });

  it("is empty, and says so, once every required question is answered and reviewed", async () => {
    const m = await load();
    fresh(m);
    answerRequired(m);
    store(m).recordDiscoveryReview();
    const page = questionnaire(m);
    expect(page).not.toMatch(/data-testid="outstanding-(?!only")[a-zA-Z]+"/);
    expect(page).toContain("Every required question is answered and reviewed.");
    expect(page).toMatch(/data-testid="discovery-progress"[\s\S]*?Required discovery complete/);
  });

  it("one completion count, from the evaluator", async () => {
    const m = await load();
    fresh(m);
    answerRequired(m);
    store(m).recordDiscoveryReview(shownNow(store(m).client, ["objectives", "timeHorizon"]));
    const { guide: g } = guide(m);
    const page = questionnaire(m);
    expect(page.match(/required questions complete/g)).toHaveLength(1);
    expect(page).toContain(`${g.complete} of ${g.required} required questions complete`);
    expect(page.match(/role="progressbar"/g)).toHaveLength(1);
  });
});

describe("plain statuses", () => {
  it("every visible question carries Required, Needs review, Complete or Optional from plainStatus", async () => {
    const m = await load();
    fresh(m);
    answerRequired(m);
    store(m).recordDiscoveryReview(shownNow(store(m).client, ["objectives"]));
    store(m).setDiscoveryAnswer("otherConstraints", { text: "None (synthetic)." });
    const page = questionnaire(m);
    const { overview, facts } = guide(m);
    for (const s of overview.sections)
      for (const q of s.questions) expect(attr(page, q.id, "data-plain-status"), q.id).toBe(m.plainStatus(store(m).client, q, facts));
    expect(attr(page, "objectives", "data-plain-status")).toBe("complete");
    expect(attr(page, "timeHorizon", "data-plain-status")).toBe("needs_review");
    expect(section(page, "otherConstraints")).toContain("Doesn’t block progress");
    for (const w of ["Complete", "Needs review", "Optional"]) expect(page).toContain(`>${w}</span>`);
  });

  it("a changed answer reads Needs review again and returns to the outstanding list as Review", async () => {
    const m = await load();
    fresh(m);
    answerRequired(m);
    store(m).recordDiscoveryReview();
    store(m).setDiscoveryAnswer("taxSensitivity", { level: "low" });
    const page = questionnaire(m);
    expect(attr(page, "taxSensitivity", "data-plain-status")).toBe("needs_review");
    expect(page).toMatch(/data-testid="outstanding-go-taxSensitivity"[^>]*>Review/);
  });
});

describe("reviewing stays the advisor's action", () => {
  it("offers Mark reviewed only on an answered, unreviewed question, and rendering writes nothing", async () => {
    const m = await load();
    fresh(m);
    answerRequired(m);
    const before = JSON.stringify(store(m).client);
    const page = questionnaire(m);
    nav.search = "discovery=guided";
    questionnaire(m);
    objectivesPage(m);
    expect(JSON.stringify(store(m).client)).toBe(before);
    expect(page).toContain('data-testid="mark-reviewed-timeHorizon"');
    expect(page).not.toContain('data-testid="mark-reviewed-retirement"');
    expect(store(m).client.discovery?.answers.timeHorizon?.review).toBeUndefined();
    // A rationale still missing holds the review back, with the reason.
    store(m).setDiscoveryClarification("lossAbility", "");
    nav.search = "";
    const held = section(questionnaire(m), "lossAbility");
    expect(held).toMatch(/<button disabled=""[^>]*data-testid="mark-reviewed-lossAbility"/);
  });
});

describe("sections", () => {
  it("expands sections with outstanding questions, collapses the rest with their completion visible, and keeps optional questions apart", async () => {
    const m = await load();
    fresh(m);
    answerRequired(m);
    store(m).recordDiscoveryReview();
    store(m).setDiscoveryAnswer("taxSensitivity", { level: "low" }); // section D only
    const page = questionnaire(m);
    const expanded = [...page.matchAll(/data-section="([A-E])" data-expanded="(true|false)"/g)].map((x) => [x[1], x[2]]);
    expect(expanded).toEqual([
      ["A", "false"],
      ["B", "false"],
      ["C", "false"],
      ["D", "true"],
      ["E", "false"],
    ]);
    expect(page).toMatch(/data-testid="section-state-A"[^>]*>[\s\S]*?Complete/);
    expect(page).toMatch(/data-testid="section-state-D"[^>]*>[\s\S]*?of \d+ required complete/);
    expect(page).toContain('data-testid="optional-group-E"');
    expect(page).toContain("Recommended and optional"); // UI polish PR 5 (8d): a short label, no sentence
    expect(page).toContain('data-testid="outstanding-only"');
  });
});

describe("guided view", () => {
  it("shows one outstanding question at a time with its position, what is needed and Confirm & next", async () => {
    const m = await load();
    withPortfolio(m);
    nav.search = "discovery=guided";
    const page = questionnaire(m);
    const { guide: g } = guide(m);
    expect(page).toContain('id="discovery-guided"');
    // UI polish PR 5 (8d): the step names its section; the header's count is the one figure of what is left.
    expect(page).toMatch(/data-testid="guided-position"[^>]*>[^<]+<\/p>/);
    expect(page).not.toMatch(/required questions? left/);
    expect(page).toMatch(new RegExp(`${g.complete} of ${g.required} required questions complete`));
    expect(g.required - g.complete).toBe(g.items.length);
    expect(page).toContain(`data-question="${g.items[0].question}"`);
    expect(page).toMatch(/data-testid="guided-missing"/);
    expect(page).toMatch(/data-testid="guided-confirm"[^>]*>[\s\S]*?Confirm &amp; next/);
    expect(page).not.toContain('id="discovery-outstanding"'); // the list belongs to the full view
    expect(page).toContain('aria-pressed="true" data-testid="mode-guided"');
  });

  it("opens the question named in the address, shows related answers already on file, and finishes on the last one", async () => {
    const m = await load();
    fresh(m);
    answerRequired(m);
    store(m).recordDiscoveryReview();
    store(m).setDiscoveryClarification("lossAbility", "");
    nav.search = "discovery=guided&q=lossAbility";
    const page = questionnaire(m);
    expect(page).toContain('data-testid="discovery-guided" data-question="lossAbility"');
    expect(page).toMatch(/data-testid="guided-related"[\s\S]*?Time horizon[\s\S]*?15/);
    // Changing the capacity reopens the overall assessment for review too (the existing re-review rule), so two remain.
    const left = guide(m).guide;
    expect(left.items).toHaveLength(2);
    expect(page).toMatch(new RegExp(`${left.complete} of ${left.required} required questions complete`));
    expect(page).toMatch(/data-testid="guided-confirm"[^>]*>Confirm &amp; next/);
    // With one question left, and confirming it would complete required discovery, the button finishes.
    store(m).setDiscoveryClarification("lossAbility", "15-year horizon, no withdrawals (synthetic).");
    store(m).recordDiscoveryReview();
    store(m).setDiscoveryAnswer("taxSensitivity", { level: "low" });
    nav.search = "discovery=guided";
    expect(questionnaire(m)).toMatch(/data-testid="guided-confirm"[^>]*>Confirm &amp; finish/);
  });

  it("says when required discovery is complete and offers the full questionnaire", async () => {
    const m = await load();
    fresh(m);
    answerRequired(m);
    store(m).recordDiscoveryReview();
    nav.search = "discovery=guided";
    const page = questionnaire(m);
    expect(page).toContain('data-done="true"');
    expect(page).toContain("Required discovery is complete");
    expect(page).toContain('data-testid="guided-view-full"');
  });
});

describe("the page's one primary action", () => {
  it("open required questions: Finish required questions, with drafting a secondary link that says it is a draft", async () => {
    const m = await load();
    fresh(m);
    const page = objectivesPage(m);
    // UI polish PR 5 (8c): the questionnaire's own switch is the page's Finish; no second copy at the page's end.
    expect(page).toMatch(/data-testid="mode-guided"[^>]*>Finish required questions/);
    expect(page).not.toContain('data-testid="finish-required"');
    const status = page.match(/data-testid="objectives-status"[\s\S]*?<\/div>\s*<\/div>/)?.[0] ?? "";
    expect(status).not.toContain('data-testid="finish-required"'); // once per screen: the next-step bar has it
    expect(page).not.toMatch(/\d+ of \d+ answered/); // the brief adds no second count
    expect(page).toMatch(/data-testid="continue-to-ai"[^>]*>Draft a preliminary proposal/);
    expect(page).toContain("Approval waits until required discovery is complete.");
    expect(page).not.toMatch(/>Continue to Proposal/);
  });

  it("complete: Continue to Proposal is the primary action and nothing asks to finish questions", async () => {
    const m = await load();
    fresh(m);
    answerRequired(m);
    store(m).recordDiscoveryReview();
    const page = objectivesPage(m);
    expect(page).toContain("Required discovery is complete.");
    expect(page).toMatch(/data-testid="continue-to-ai"[^>]*>Continue to Proposal/);
    expect(page).not.toContain('data-testid="finish-required"');
    expect(page).not.toContain("Draft a preliminary proposal");
  });

  it("an optional or recommended answer left unreviewed never blocks", async () => {
    const m = await load();
    fresh(m);
    answerRequired(m);
    store(m).recordDiscoveryReview();
    store(m).setDiscoveryAnswer("otherConstraints", { text: "None (synthetic)." });
    expect(guide(m).guide.ready).toBe(true);
    const page = objectivesPage(m);
    expect(page).toMatch(/data-testid="continue-to-ai"[^>]*>Continue to Proposal/);
    expect(page).not.toContain('data-testid="outstanding-otherConstraints"');
  });
});

// Codex review of a2b2028: navigation must know which buttons clear or replace an answer, and a risk rationale must
// never be typed where it cannot be saved (a level comes first).
describe("controls navigation must never choose for a missing answer", () => {
  it("marks every reset choice and every None shortcut, and nothing else", async () => {
    const m = await load();
    withPortfolio(m);
    store(m).setDiscoveryAnswer("behaviour", { declineResponse: "wait" });
    const page = questionnaire(m);
    const resets = [...page.matchAll(/<button[^>]*data-reset="true"[^>]*>([^<]*)</g)].map((x) => x[1]);
    expect(resets.length).toBeGreaterThan(10);
    expect(new Set(resets)).toEqual(new Set(["Not discussed yet", "Not assessed yet"]));
    const shortcuts = [...page.matchAll(/<button[^>]*data-shortcut="true"[^>]*>([^<]*)</g)].map((x) => x[1]);
    expect(shortcuts.length).toBeGreaterThan(0);
    expect(new Set(shortcuts)).toEqual(new Set(["None", "No others"])); // "No others": the household list's empty answer
    expect(page).not.toMatch(/<button[^>]*data-reset="true"[^>]*data-shortcut|data-shortcut="true"[^>]*data-reset="true"/);
  });

  it("an unassessed risk profile asks for the level first: the rationale is locked and says why", async () => {
    const m = await load();
    fresh(m);
    const before = section(questionnaire(m), "riskAssessment");
    expect(before).toMatch(/<textarea[^>]*id="dq-riskAssessment-rationale"[^>]*disabled=""/);
    expect(before).toContain("Choose a level first. The rationale is saved with it.");
    store(m).setDiscoveryAnswer("riskAssessment", { level: "moderate", rationale: "" });
    const after = section(questionnaire(m), "riskAssessment");
    expect(after).toMatch(/<textarea[^>]*id="dq-riskAssessment-rationale"/);
    expect(after).not.toMatch(/<textarea[^>]*id="dq-riskAssessment-rationale"[^>]*disabled=""/);
    expect(after).not.toContain("Choose a level first.");
  });
});
