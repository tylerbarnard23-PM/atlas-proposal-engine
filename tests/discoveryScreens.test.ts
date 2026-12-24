import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerHash as shownHash } from "@/engines/clientDiscovery";
/** Mark reviewed / Review section as the advisor presses them: each answer's fingerprint as displayed now. */
const shownNow = (c: Parameters<typeof shownHash>[0], qs: Parameters<typeof shownHash>[1][]) => Object.fromEntries(qs.map((q) => [q, shownHash(c, q)]));
import * as React from "react";

// PR 2b (docs/roadmap/DISCOVERY_SCREENS.md): the five-section questionnaire and the readiness links, rendered from the
// store as the advisor sees them. Fictional data only.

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
    ...(await import("@/components/profile/DiscoveryQuestionnaire")),
    ...(await import("@/data/seedHoldings")),
    ...(await import("@/data/seedAccounts")),
    ...(await import("@/data/seedFxRates")),
    ReadinessPanel: (await import("@/components/proposal/ReadinessPanel")).ReadinessPanel,
  };
}
type M = Awaited<ReturnType<typeof load>>;
const store = (m: M) => m.useAtlasStore.getState();
const html = (m: M, el: React.ReactElement) => {
  m.useAtlasStore.setState({ hasHydrated: true });
  return m.renderToStaticMarkup(el);
};
/** A new client (nothing discussed) holding the fictional seed portfolio, whose two private positions are concentrated. */
function newClientWithPortfolio(m: M) {
  store(m).startNewClient();
  m.useAtlasStore.setState({ holdings: m.SEED_HOLDINGS, accounts: m.SEED_ACCOUNTS, fxRates: m.SEED_FX_RATES });
}
const questionnaire = (m: M) => html(m, React.createElement(m.DiscoveryQuestionnaire));
/** The rendered <section> of one question. */
const question = (page: string, q: string) => page.match(new RegExp(`<section[^>]*data-question="${q}"[\\s\\S]*?</section>`))?.[0] ?? "";
const attr = (page: string, q: string, name: string) => page.match(new RegExp(`<section[^>]*data-question="${q}"[^>]*>`))?.[0].match(new RegExp(`${name}="([^"]*)"`))?.[1];

beforeEach(() => {
  vi.resetModules();
  storage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("PR 2b: the five sections", () => {
  it("shows the five approved sections in order, each with its required progress and its own review", async () => {
    const m = await load();
    store(m).startNewClient();
    const page = questionnaire(m);
    // Discovery guidance: each title is the toggle that expands or collapses its section.
    const titles = [...page.matchAll(/<h2 id="discovery-([A-E])-title"[^>]*>[\s\S]*?<span class="min-w-0 flex-1">([^<]+)<\/span>/g)].map((x) => [x[1], x[2]]);
    expect(titles).toEqual([
      ["A", "Household and finances"],
      ["B", "Goals"],
      ["C", "Risk"],
      ["D", "Tax and holdings"],
      ["E", "Preferences and other constraints"],
    ]);
    for (const id of ["A", "B", "C", "D", "E"]) expect(page).toContain(`data-testid="review-section-${id}"`);
    expect(page).toContain('data-testid="record-review"');
    expect(page).toContain('id="client-discovery"');
  });

  it("labels every question Required, Recommended or Optional from the engine, in sentence case", async () => {
    const m = await load();
    store(m).startNewClient();
    const page = questionnaire(m);
    const facts = m.discoveryFactsOf(store(m).holdings, store(m).fxRates, store(m).client.proposalOutputCurrency);
    for (const q of m.ALL_QUESTIONS) {
      const r = m.requirement(store(m).client, q.id, facts);
      if (r === "hidden") expect(question(page, q.id)).toBe("");
      else expect(attr(page, q.id, "data-requirement")).toBe(r);
    }
    // Discovery guidance: plain statuses. A required question still open reads Required; a recommended or optional one
    // not yet discussed reads Optional and sits in its section's separate group that says it never blocks progress.
    expect(page).toContain(">Required<");
    expect(page).toContain(">Optional<");
    expect(page).not.toMatch(/>REQUIRED</);
    expect(page).toContain("Recommended and optional"); // UI polish PR 5 (8d): the label alone
  });

  it("never preselects an overall risk level and shows nothing as assessed", async () => {
    const m = await load();
    store(m).startNewClient();
    const risk = question(questionnaire(m), "riskAssessment");
    expect(risk).toContain("Stratovell doesn’t calculate, suggest or default a level.");
    for (const level of ["Low", "Moderate", "High"]) expect(risk).toMatch(new RegExp(`aria-pressed="false"[^>]*>${level}</button>`));
    expect(risk).toMatch(/aria-pressed="true"[^>]*>Not assessed yet<\/button>/);
  });

  it("shows what the assessment rests on, and asks for the reconciliation only when willingness and capacity differ", async () => {
    const m = await load();
    store(m).startNewClient();
    store(m).setDiscoveryAnswer("lossWillingness", { level: "high" });
    store(m).setDiscoveryClarification("lossWillingness", "Comfortable with swings (synthetic).");
    store(m).setDiscoveryAnswer("lossAbility", { level: "moderate" });
    let risk = question(questionnaire(m), "riskAssessment");
    expect(risk).toContain("High: Comfortable with swings (synthetic).");
    expect(risk).toContain("Willingness (High) and capacity (Moderate) differ");
    store(m).setDiscoveryAnswer("lossAbility", { level: "high" });
    risk = question(questionnaire(m), "riskAssessment");
    expect(risk).not.toContain("differ: how you reconciled them");
  });
});

describe("PR 2b: conditional questions", () => {
  it("shows Retirement only when it applies, with the reason", async () => {
    const m = await load();
    store(m).startNewClient();
    expect(question(questionnaire(m), "retirement")).toBe("");
    store(m).setDiscoveryAnswer("household", { members: [{ relationship: "client", age: 61, employment: "retired" }] });
    const r = question(questionnaire(m), "retirement");
    expect(r).toContain("Shown because a household member is retired.");
    expect(attr(questionnaire(m), "retirement", "data-requirement")).toBe("recommended");
  });

  it("requires Concentrated positions when a holding is concentrated, and lists each position without an intent", async () => {
    const m = await load();
    newClientWithPortfolio(m);
    const facts = m.discoveryFactsOf(store(m).holdings, store(m).fxRates, store(m).client.proposalOutputCurrency);
    expect(facts.concentratedPositions.length).toBe(2);
    const page = questionnaire(m);
    const c = question(page, "concentrations");
    expect(attr(page, "concentrations", "data-requirement")).toBe("required");
    expect(c).toContain("8% or more of the portfolio");
    for (const p of facts.concentratedPositions) expect(c).toContain(p.label);
    expect(c.match(/Intent not recorded/g)?.length).toBe(facts.concentratedPositions.length);
  });

  it("hides Concentrated positions with no concentrated holding and no business interest or property", async () => {
    const m = await load();
    store(m).startNewClient();
    m.useAtlasStore.setState({ holdings: [] });
    expect(question(questionnaire(m), "concentrations")).toBe("");
    store(m).setDiscoveryAnswer("outsideAssets", { items: [{ type: "business_interest", source: "client_estimate" }] });
    const page = questionnaire(m);
    expect(attr(page, "concentrations", "data-requirement")).toBe("recommended");
    expect(question(page, "concentrations")).toContain("business interest or property outside the portfolio");
  });
});

describe("PR 2b: Unknown and Declined", () => {
  it("records no value: the editor gives way to the state and its note, and an answer can replace it", async () => {
    const m = await load();
    store(m).startNewClient();
    expect(question(questionnaire(m), "cashFlow")).toContain("Client can’t or won’t answer");
    store(m).setDiscoveryState("cashFlow", "declined", "Prefers not to share income (synthetic).");
    const q = question(questionnaire(m), "cashFlow");
    expect(q).toContain("Declined to share.");
    expect(q).toContain("No value is recorded or assumed for this question.");
    expect(q).toContain("Prefers not to share income (synthetic).");
    expect(q).toContain("Record an answer instead");
    expect(q).not.toContain("Add an income");
    expect(m.answerValue(store(m).client, "cashFlow")).toBeNull();
  });

  it("offers only the states a question allows", async () => {
    const m = await load();
    store(m).startNewClient();
    const page = questionnaire(m);
    expect(question(page, "reserve")).toContain("Client doesn’t know yet");
    expect(question(page, "objectives")).not.toContain("cant-answer-");
    expect(question(page, "riskAssessment")).not.toContain("cant-answer-");
  });
});

describe("PR 2b: reviewing a section", () => {
  it("holds back a willingness assessment without its rationale, and reviews the rest of the section", async () => {
    const m = await load();
    store(m).startNewClient();
    store(m).setDiscoveryAnswer("lossWillingness", { level: "moderate" });
    store(m).setDiscoveryAnswer("lossAbility", { level: "moderate" });
    store(m).setDiscoveryClarification("lossAbility", "Ample reserve (synthetic).");
    const page = questionnaire(m);
    const blockers = page.match(/<div[^>]*data-testid="blockers-C"[\s\S]*?<\/div>/)?.[0] ?? "";
    expect(blockers).toContain('href="#dq-lossWillingness"');
    expect(blockers).toContain("Add the rationale for this assessment before reviewing it.");
    expect(page).toMatch(/data-testid="review-section-C"[^>]*>Review section \(1\)/);
  });

  it("reviews only the section's ready answers", async () => {
    const m = await load();
    store(m).startNewClient();
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    store(m).setDiscoveryAnswer("lossAbility", { level: "low" });
    store(m).setDiscoveryClarification("lossAbility", "Short runway (synthetic).");
    store(m).recordDiscoveryReview(shownNow(store(m).client, ["timeHorizon"]));
    expect(m.questionStatus(store(m).client, "timeHorizon")).toBe("reviewed");
    expect(m.questionStatus(store(m).client, "lossAbility")).toBe("recorded");
  });
});

describe("PR 2b: recorded facts are shown, not asked again", () => {
  it("shows imported liabilities and the tax residency on file, with where to edit them", async () => {
    const m = await load();
    newClientWithPortfolio(m);
    const s = store(m);
    const account = s.accounts[0];
    m.useAtlasStore.setState({
      holdings: [
        ...s.holdings,
        { ...s.holdings[0], id: "h_mortgage_syn", accountId: account.id, assetName: "Synthetic mortgage", identifier: undefined, assetClass: "liability", currency: "USD", nativeMarketValue: -250_000 },
      ],
    });
    const page = questionnaire(m);
    const liab = question(page, "otherLiabilities");
    expect(liab).toContain("Already imported, not asked for again");
    expect(liab).toContain("Synthetic mortgage");
    expect(liab).toContain(">No others<");
    expect(question(page, "taxCircumstances")).toContain("Tax residency:");
  });
});

describe("PR 2b: unified readiness links to each open question", () => {
  it("lists each required discovery item with a direct link to its question", async () => {
    const m = await load();
    store(m).startNewClient();
    const panel = html(m, React.createElement(m.ReadinessPanel));
    const links = panel.match(/<ul[^>]*data-testid="readiness-links-client_discovery"[\s\S]*?<\/ul>/)?.[0] ?? "";
    expect(links).toContain('href="/engagement/client/goals#dq-objectives"');
    expect(links).toContain('href="/engagement/client/goals#dq-riskAssessment"');
    expect(links).toContain("not discussed.");
    // Recommended questions never count, but stay visible under Optional with their own links.
    expect(panel).toContain('data-testid="readiness-links-discovery_recommended"');
  });
});

describe("PR 2: every document path presents the overall risk assessment", () => {
  it("the in-browser preview passes the same presented assessment as the generated PDF", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const src = fs.readFileSync(path.join(__dirname, "..", "src", "app", "proposal-pdf", "[id]", "page.tsx"), "utf8");
    expect(src).toMatch(/riskAssessment=\{presentedRiskAssessment\(client\)\}/);
  });
});
