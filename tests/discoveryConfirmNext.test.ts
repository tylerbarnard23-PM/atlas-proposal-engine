import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerHash as shownHash } from "@/engines/clientDiscovery";
/** Mark reviewed / Review section as the advisor presses them: each answer's fingerprint as displayed now. */
const shownNow = (c: Parameters<typeof shownHash>[0], qs: Parameters<typeof shownHash>[1][]) => Object.fromEntries(qs.map((q) => [q, shownHash(c, q)]));
import * as React from "react";

// Discovery Confirm & next (docs/superpowers/specs/2026-12-20-discovery-confirm-next-design.md): one review rule for
// every review control, a guided primary action that reviews the exact answer only when that completes the question,
// re-review reasons, the dependency order and the client summary. Findings D1-D7 were reproduced on main d47b971.
// Fictional data only.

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
    ...(await import("@/components/profile/discoveryPrimitives")),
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
  vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

const reviewOf = (m: M, q: string) => (store(m).client.discovery?.answers as Record<string, { review?: { answerHash: string } }> | undefined)?.[q]?.review;
const facts = (m: M) => guide(m).facts;
/** The guided step alone (the view switch above it is labelled Finish required questions). */
const step = (page: string) => page.slice(page.indexOf('id="discovery-guided"'));
const button = (page: string) => page.match(/data-testid="guided-confirm"[^>]*>([\s\S]*?)<\/button>/)?.[1].replace(/<[^>]+>/g, "").trim() ?? null;

describe("one review rule: a review is accepted only when it completes the question (D3, D6)", () => {
  it("refuses a behaviour answer with one of its four parts, saying what is missing", async () => {
    const m = await load();
    fresh(m);
    store(m).setDiscoveryAnswer("behaviour", { declineResponse: "wait" });
    const r = m.reviewCompletes(store(m).client, "behaviour", facts(m));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/steadiness against growth isn't recorded/);
  });

  it("accepts a complete answer, and refuses one not discussed, already reviewed, or held back by a missing rationale", async () => {
    const m = await load();
    fresh(m);
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    expect(m.reviewCompletes(store(m).client, "timeHorizon", facts(m))).toEqual({ ok: true });
    expect(m.reviewCompletes(store(m).client, "objectives", facts(m)).ok).toBe(false);
    store(m).setDiscoveryAnswer("lossWillingness", { level: "moderate" });
    const w = m.reviewCompletes(store(m).client, "lossWillingness", facts(m));
    expect(!w.ok && w.reason).toMatch(/rationale/);
    store(m).recordDiscoveryReview(shownNow(store(m).client, ["timeHorizon"]));
    expect(m.reviewCompletes(store(m).client, "timeHorizon", facts(m)).ok).toBe(false);
  });

  it("refuses concentrated positions while one position has no intent", async () => {
    const m = await load();
    withPortfolio(m);
    const [first] = facts(m).concentratedPositions;
    store(m).setDiscoveryAnswer("concentrations", { positions: [{ key: first.key, label: first.label, intent: "reduce_gradually", reasons: [] }] });
    const r = m.reviewCompletes(store(m).client, "concentrations", facts(m));
    expect(!r.ok && r.reason).toMatch(/no intent recorded/);
  });

  it("individual, section and bulk reviews (an explicit list) record nothing for an incomplete answer", async () => {
    const m = await load();
    fresh(m);
    store(m).setDiscoveryAnswer("behaviour", { declineResponse: "wait" });
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    store(m).recordDiscoveryReview(shownNow(store(m).client, ["behaviour", "timeHorizon"]));
    expect(reviewOf(m, "behaviour")).toBeUndefined();
    expect(reviewOf(m, "timeHorizon")?.answerHash).toBe(m.answerHash(store(m).client, "timeHorizon"));
  });

  it("the full questionnaire's review controls offer only answers a review completes", async () => {
    const m = await load();
    fresh(m);
    store(m).setDiscoveryAnswer("behaviour", { declineResponse: "wait" });
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    const page = questionnaire(m);
    expect(page).toMatch(/data-testid="mark-reviewed-behaviour"[^>]*disabled|disabled[^>]*data-testid="mark-reviewed-behaviour"/);
    expect(page).toMatch(/data-testid="record-review"[^>]*>[^<]*\(1\)/);
  });

  it("Share the update's fix (no list) is unchanged", async () => {
    const m = await load();
    fresh(m);
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    store(m).recordDiscoveryReview();
    expect(reviewOf(m, "timeHorizon")).toBeDefined();
  });
});

describe("confirmDiscoveryAnswer: the advisor's review of the exact answer on screen", () => {
  it("records the review with the existing fingerprint when it completes the question", async () => {
    const m = await load();
    fresh(m);
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    const hash = m.answerHash(store(m).client, "timeHorizon");
    expect(store(m).confirmDiscoveryAnswer("timeHorizon", hash)).toEqual({ ok: true });
    expect(reviewOf(m, "timeHorizon")?.answerHash).toBe(hash);
    expect(m.questionStatus(store(m).client, "timeHorizon")).toBe("reviewed");
  });

  it("refuses, and records nothing, when the answer is incomplete or differs from the one shown", async () => {
    const m = await load();
    fresh(m);
    store(m).setDiscoveryAnswer("behaviour", { declineResponse: "wait" });
    const r = store(m).confirmDiscoveryAnswer("behaviour", m.answerHash(store(m).client, "behaviour"));
    expect(r.ok).toBe(false);
    expect(reviewOf(m, "behaviour")).toBeUndefined();
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    const shown = m.answerHash(store(m).client, "timeHorizon");
    store(m).setDiscoveryAnswer("timeHorizon", { years: 20 }); // e.g. saved in another tab
    const changed = store(m).confirmDiscoveryAnswer("timeHorizon", shown);
    expect(!changed.ok && changed.reason).toMatch(/changed/i);
    expect(reviewOf(m, "timeHorizon")).toBeUndefined();
  });

  it("an answer already complete is confirmed without writing", async () => {
    const m = await load();
    fresh(m);
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    store(m).recordDiscoveryReview(shownNow(store(m).client, ["timeHorizon"]));
    const before = JSON.stringify(store(m).client);
    expect(store(m).confirmDiscoveryAnswer("timeHorizon", m.answerHash(store(m).client, "timeHorizon"))).toEqual({ ok: true });
    expect(JSON.stringify(store(m).client)).toBe(before);
  });
});

describe("question order respects dependencies, and a reopened question says why (D4, D5)", () => {
  it("every dependency comes before the question that rests on it", async () => {
    const m = await load();
    const order = m.ALL_QUESTIONS.map((q) => q.id);
    expect(m.DISCOVERY_DEPENDENCIES.riskAssessment).toEqual(["lossWillingness", "lossAbility", "behaviour"]);
    expect(m.DISCOVERY_DEPENDENCIES.securitiesToRetain).toEqual(["concentrations"]);
    for (const [q, deps] of Object.entries(m.DISCOVERY_DEPENDENCIES)) for (const d of deps!) expect(order.indexOf(d)).toBeLessThan(order.indexOf(q as never));
  });

  it("the risk assessment names the supporting answer that changed after its review", async () => {
    const m = await load();
    fresh(m);
    answerRequired(m);
    store(m).recordDiscoveryReview();
    vi.setSystemTime(new Date("2026-12-20T13:00:00Z"));
    store(m).setDiscoveryClarification("lossWillingness", "Would accept a fall of 10% (synthetic).");
    const c = store(m).client;
    expect(m.questionStatus(c, "riskAssessment")).toBe("review_stale");
    expect(m.staleReason(c, "riskAssessment", facts(m))).toMatch(new RegExp(`${m.questionLabel("lossWillingness")} changed after your review`));
  });

  it("Securities to retain names the position added when the advisor chose Keep", async () => {
    const m = await load();
    withPortfolio(m);
    answerRequired(m);
    const positions = facts(m).concentratedPositions;
    store(m).setDiscoveryAnswer("concentrations", { positions: positions.map((p) => ({ key: p.key, label: p.label, intent: "reduce_gradually" as const, reasons: [] })) });
    store(m).recordDiscoveryReview();
    vi.setSystemTime(new Date("2026-12-20T13:00:00Z"));
    store(m).setDiscoveryAnswer("concentrations", { positions: positions.map((p, i) => ({ key: p.key, label: p.label, intent: i === 0 ? ("keep" as const) : ("reduce_gradually" as const), reasons: [] })) });
    const c = store(m).client;
    expect(m.questionStatus(c, "securitiesToRetain")).toBe("review_stale");
    expect(m.staleReason(c, "securitiesToRetain", facts(m))).toMatch(new RegExp(`Keep for ${positions[0].label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  });

  it("any other changed answer gives its review date", async () => {
    const m = await load();
    fresh(m);
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    store(m).recordDiscoveryReview(shownNow(store(m).client, ["timeHorizon"]));
    store(m).setDiscoveryAnswer("timeHorizon", { years: 14 });
    expect(m.staleReason(store(m).client, "timeHorizon", facts(m))).toMatch(/Changed since your review on Dec 20, 2026/);
    expect(m.staleReason(store(m).client, "objectives", facts(m))).toBeNull();
  });
});

describe("guided view: Confirm & next (D1, D2)", () => {
  it("one primary action, Confirm & next, and no Mark reviewed on the step", async () => {
    const m = await load();
    fresh(m);
    store(m).setDiscoveryAnswer("objectives", { primary: "grow_wealth", secondary: [] });
    nav.search = "discovery=guided&q=objectives";
    const page = questionnaire(m);
    expect(button(page)).toBe("Confirm & next".replace("&", "&amp;"));
    expect(page).not.toContain('data-testid="guided-save-next"');
    expect(page).not.toContain('data-testid="mark-reviewed-objectives"');
    expect(page).not.toContain("Mark reviewed");
    expect(page).toMatch(/data-testid="guided-missing"[\s\S]*?select Confirm &amp; next/);
    expect(page).toMatch(/data-testid="guided-next-name"[^>]*>Next: Time horizon/);
  });

  it("never offers finish while another required question is open, even on the last question in order (D1c, D2)", async () => {
    const m = await load();
    fresh(m);
    answerRequired(m);
    store(m).setDiscoveryNotDiscussed("objectives");
    nav.search = "discovery=guided&q=restrictedInvestments";
    const page = questionnaire(m);
    expect(button(page)).toBe("Confirm &amp; next");
    expect(step(page)).not.toMatch(/finish/i);
  });

  it("finishes only when confirming this answer completes required discovery", async () => {
    const m = await load();
    fresh(m);
    answerRequired(m);
    store(m).recordDiscoveryReview();
    store(m).setDiscoveryAnswer("restrictedInvestments", { securities: ["Tobacco Co (synthetic)"] });
    nav.search = "discovery=guided&q=restrictedInvestments";
    expect(button(questionnaire(m))).toBe("Confirm &amp; finish");
    // The last open question still incomplete: no finish.
    store(m).setDiscoveryAnswer("restrictedInvestments", { securities: [] });
    store(m).recordDiscoveryReview();
    // (Changing behaviour would also reopen the risk assessment that rests on it, so Confirm & next would be right.)
    store(m).setDiscoveryNotDiscussed("objectives");
    nav.search = "discovery=guided&q=objectives";
    const page = questionnaire(m);
    expect(button(page)).toBe("Confirm answer");
    expect(step(page)).not.toMatch(/finish/i);
  });

  it("the next step is the next open question after this one, then an earlier one", async () => {
    const m = await load();
    const g = { items: [{ question: "objectives" }, { question: "behaviour" }, { question: "taxSensitivity" }] } as never;
    const order = ["objectives", "timeHorizon", "behaviour", "taxSensitivity", "restrictedInvestments"] as never;
    expect(m.guidedNext(g, order, "behaviour")).toBe("taxSensitivity");
    expect(m.guidedNext(g, order, "restrictedInvestments")).toBe("objectives");
    expect(m.guidedNext({ items: [{ question: "behaviour" }] } as never, order, "behaviour")).toBeNull();
  });

  it("a reopened risk assessment says why on the step", async () => {
    const m = await load();
    fresh(m);
    answerRequired(m);
    store(m).recordDiscoveryReview();
    vi.setSystemTime(new Date("2026-12-20T13:00:00Z"));
    store(m).setDiscoveryClarification("lossWillingness", "Would accept a fall of 10% (synthetic).");
    nav.search = "discovery=guided&q=riskAssessment";
    expect(questionnaire(m)).toMatch(/data-testid="guided-why"[^>]*>[^<]*changed after your review/);
  });

  it("ends with a concise client summary, Edit links and Continue to Proposal", async () => {
    const m = await load();
    fresh(m);
    answerRequired(m);
    store(m).recordDiscoveryReview();
    nav.search = "discovery=guided";
    const page = render(m, React.createElement(m.DiscoveryQuestionnaire, { continueTo: { href: "/engagement/proposal", label: "Continue to Proposal" } }));
    expect(page).toContain('data-done="true"');
    const summary = page.match(/data-testid="guided-summary"[\s\S]*?<\/dl>/)?.[0] ?? "";
    expect(summary).toContain("Time horizon");
    expect(summary).toContain("15 years");
    expect(summary).toContain('data-testid="guided-edit-timeHorizon"');
    expect(page).toMatch(/data-testid="guided-continue"[^>]*href="\/engagement\/proposal"|href="\/engagement\/proposal"[^>]*data-testid="guided-continue"/);
  });

  it("the summary names each concentrated position and its intent", async () => {
    const m = await load();
    withPortfolio(m);
    answerRequired(m);
    const positions = facts(m).concentratedPositions;
    store(m).setDiscoveryAnswer("concentrations", { positions: positions.map((p) => ({ key: p.key, label: p.label, intent: "reduce_gradually" as const, reasons: [] })) });
    store(m).recordDiscoveryReview();
    nav.search = "discovery=guided";
    const summary = questionnaire(m).match(/data-testid="guided-summary"[\s\S]*?<\/dl>/)?.[0] ?? "";
    expect(summary).toContain(`${positions[0].label}: Reduce gradually`);
    expect(summary).not.toMatch(/>Recorded</);
  });
});
