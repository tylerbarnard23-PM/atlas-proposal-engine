import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerHash as shownHash } from "@/engines/clientDiscovery";
/** Mark reviewed / Review section as the advisor presses them: each answer's fingerprint as displayed now. */
const shownNow = (c: Parameters<typeof shownHash>[0], qs: Parameters<typeof shownHash>[1][]) => Object.fromEntries(qs.map((q) => [q, shownHash(c, q)]));

// Discovery guidance (docs/roadmap/DISCOVERY_GUIDANCE.md): the outstanding list explains the items the discovery
// evaluator already holds open. It never decides on its own whether a question is open, and it never writes.
// Fictional data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));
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
    ...(await import("@/store/useStore")),
    ...(await import("@/engines/clientDiscovery")),
    ...(await import("@/engines/complianceEngine")),
    ...(await import("@/engines/readinessTasks")),
    ...(await import("@/components/profile/discoveryGuidance")),
    ...(await import("@/data/seedHoldings")),
    ...(await import("@/data/seedAccounts")),
    ...(await import("@/data/seedFxRates")),
  };
}
type M = Awaited<ReturnType<typeof load>>;
const store = (m: M) => m.useAtlasStore.getState();

/** A new client holding the fictional seed portfolio, whose two private positions are concentrated (so the conditional question is required). */
function withPortfolio(m: M) {
  store(m).startNewClient();
  m.useAtlasStore.setState({ holdings: m.SEED_HOLDINGS, accounts: m.SEED_ACCOUNTS, fxRates: m.SEED_FX_RATES });
}
function view(m: M) {
  const s = store(m);
  const facts = m.discoveryFactsOf(s.holdings, s.fxRates, s.client.proposalOutputCurrency);
  const overview = m.discoveryOverview(s.client, facts);
  return { facts, overview, guide: m.outstandingDiscovery(s.client, overview, facts) };
}
const item = (m: M, q: string) => view(m).guide.items.find((i) => i.question === q);

/** The core answers with willingness and capacity rationales, so a review can date them. */
function answerCore(m: M) {
  const s = store(m);
  s.setDiscoveryAnswer("objectives", { primary: "grow_wealth", secondary: [] });
  s.setDiscoveryAnswer("timeHorizon", { years: 15 });
  s.setDiscoveryAnswer("liquidity", { need: "none" });
  s.setDiscoveryAnswer("income", { need: "none" });
  s.setDiscoveryAnswer("lossWillingness", { level: "moderate" });
  s.setDiscoveryClarification("lossWillingness", "Would accept a fall of 10 to 20% (synthetic).");
  s.setDiscoveryAnswer("lossAbility", { level: "moderate" });
  s.setDiscoveryClarification("lossAbility", "15-year horizon, no withdrawals (synthetic).");
  s.setDiscoveryAnswer("taxSensitivity", { level: "high" });
  s.setDiscoveryAnswer("securitiesToRetain", { securities: [] });
  s.setDiscoveryAnswer("restrictedInvestments", { securities: [] });
}

beforeEach(() => {
  vi.resetModules();
  storage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("outstanding required questions come from the evaluator, not a second calculation", () => {
  it("lists every open required question, in questionnaire order, and nothing else", async () => {
    const m = await load();
    withPortfolio(m);
    const { overview, guide, facts } = view(m);
    const open = overview.sections.flatMap((s) => s.questions.filter((q) => q.requirement === "required" && q.issue != null).map((q) => q.id));
    expect(guide.items.map((i) => i.question)).toEqual(open);
    expect(open).toContain("concentrations"); // conditional, required for this portfolio
    // The same set unified readiness links to, and the same count the readiness check states.
    expect(guide.items.map((i) => i.question)).toEqual(m.discoveryTaskFacts(store(m).client, facts).blocked.map((b) => b.question));
    const required = overview.sections.reduce((n, s) => n + s.required, 0);
    const done = overview.sections.reduce((n, s) => n + s.requiredDone, 0);
    expect(guide.required).toBe(required);
    expect(guide.complete).toBe(done);
    expect(guide.items.length).toBe(required - done);
    expect(guide.ready).toBe(overview.ready);
    for (const i of guide.items) {
      expect(i).toMatchObject({ kind: "answer", status: "required", action: "Answer", missing: ["Not discussed yet."] });
      expect(i.sectionLabel).toBe(m.SECTION_LABEL[i.section]);
    }
  });

  it("follows answers and reviews: answered items need review, reviewed items leave, counts move with them", async () => {
    const m = await load();
    withPortfolio(m);
    const before = view(m).guide;
    answerCore(m);
    const answered = view(m).guide;
    expect(answered.complete).toBe(before.complete);
    expect(answered.items.length).toBe(before.items.length);
    const tax = answered.items.find((i) => i.question === "taxSensitivity")!;
    expect(tax).toMatchObject({ kind: "review", status: "needs_review", action: "Review", field: "taxSensitivity-review" });
    expect(tax.missing[0]).toMatch(/not reviewed/i);
    store(m).recordDiscoveryReview(shownNow(store(m).client, ["taxSensitivity"]));
    const reviewed = view(m).guide;
    expect(reviewed.items.find((i) => i.question === "taxSensitivity")).toBeUndefined();
    expect(reviewed.complete).toBe(answered.complete + 1);
    // A change after review brings it back, saying so.
    store(m).setDiscoveryAnswer("taxSensitivity", { level: "low" });
    const changed = item(m, "taxSensitivity")!;
    expect(changed).toMatchObject({ kind: "review", status: "needs_review" });
    expect(changed.missing[0]).toMatch(/changed since/i);
    expect(view(m).guide.complete).toBe(answered.complete);
  });

  it("asks for the rationale before a willingness or capacity assessment can be reviewed", async () => {
    const m = await load();
    withPortfolio(m);
    store(m).setDiscoveryAnswer("lossWillingness", { level: "moderate" });
    expect(item(m, "lossWillingness")).toMatchObject({ kind: "rationale", status: "required", action: "Add rationale", field: "lossWillingness-note" });
    store(m).setDiscoveryClarification("lossWillingness", "Would accept a fall of 10 to 20% (synthetic).");
    expect(item(m, "lossWillingness")).toMatchObject({ kind: "review", field: "lossWillingness-review" });
  });

  it("points an unanswered time horizon at its years field and an unanswered list at its list field", async () => {
    const m = await load();
    withPortfolio(m);
    expect(item(m, "timeHorizon")!.field).toBe("timeHorizon-years");
    expect(item(m, "securitiesToRetain")!.field).toBe("securitiesToRetain-list");
    expect(item(m, "restrictedInvestments")!.field).toBe("restrictedInvestments-list");
  });

  it("keeps Unknown behaviour: a satisfied Unknown needs its note, then the review", async () => {
    const m = await load();
    withPortfolio(m);
    store(m).setDiscoveryState("income", "unknown", "");
    const noNote = item(m, "income")!;
    expect(noNote).toMatchObject({ kind: "information", status: "required", action: "Add the reason", field: "income-state-note" });
    expect(noNote.missing[0]).toMatch(/note saying why/);
    store(m).setDiscoveryState("income", "unknown", "Client is changing jobs (synthetic).");
    expect(item(m, "income")).toMatchObject({ kind: "review", field: "income-review" });
    store(m).recordDiscoveryReview(shownNow(store(m).client, ["income"]));
    expect(item(m, "income")).toBeUndefined();
  });

  it("names the behaviour answers still missing before review, without reviewing anything", async () => {
    const m = await load();
    withPortfolio(m);
    store(m).setDiscoveryAnswer("behaviour", { declineResponse: "sell_some" });
    const b = item(m, "behaviour")!;
    expect(b).toMatchObject({ kind: "information", status: "required", action: "Add details" });
    expect(b.missing.length).toBe(3);
    expect(b.missing.join(" ")).toMatch(/steadiness against growth/);
    expect(b.missing.join(" ")).not.toMatch(/^Response to a market decline:/);
    expect(store(m).client.discovery?.answers.behaviour?.review).toBeUndefined();
  });

  it("asks for the overall assessment's rationale at its rationale field", async () => {
    const m = await load();
    withPortfolio(m);
    store(m).setDiscoveryAnswer("riskAssessment", { level: "moderate", rationale: "" });
    expect(item(m, "riskAssessment")).toMatchObject({ kind: "rationale", action: "Add rationale", field: "riskAssessment-rationale" });
  });

  it("tracks the conditional concentrations question: intents per position, then review; hidden without concentrated holdings", async () => {
    const m = await load();
    withPortfolio(m);
    const { facts } = view(m);
    const [first, second] = facts.concentratedPositions;
    store(m).setDiscoveryAnswer("concentrations", { positions: [{ key: first.key, label: first.label, intent: "reduce_gradually", reasons: [] }] });
    // Recorded with one intent and not yet reviewed: the list names the uncovered position before asking for the review,
    // from what the evaluator would still hold open after a review (the evaluator reports one issue at a time).
    const before = JSON.stringify(store(m).client);
    const unreviewed = item(m, "concentrations")!;
    expect(unreviewed).toMatchObject({ kind: "information", status: "required", action: "Add details" });
    expect(unreviewed.missing[0]).toContain(second.label);
    expect(unreviewed.missing.join(" ")).toMatch(/then review/i);
    expect(JSON.stringify(store(m).client)).toBe(before); // asked, never written
    store(m).recordDiscoveryReview(shownNow(store(m).client, ["concentrations"]));
    const partial = item(m, "concentrations")!;
    expect(partial).toMatchObject({ kind: "information", status: "required", action: "Add details" });
    expect(partial.missing[0]).toContain(second.label);
    store(m).setDiscoveryAnswer("concentrations", {
      positions: [
        { key: first.key, label: first.label, intent: "reduce_gradually", reasons: [] },
        { key: second.key, label: second.label, intent: "keep", reasons: [] },
      ],
    });
    expect(item(m, "concentrations")).toMatchObject({ kind: "review" });
    // No concentrated holdings: the question isn't required and never appears.
    store(m).startNewClient();
    m.useAtlasStore.setState({ holdings: [], accounts: [] });
    expect(view(m).guide.items.map((i) => i.question)).not.toContain("concentrations");
  });

  it("never lists recommended or optional questions, whatever their state", async () => {
    const m = await load();
    withPortfolio(m);
    answerCore(m);
    store(m).recordDiscoveryReview();
    store(m).setDiscoveryAnswer("otherConstraints", { text: "Trading window (synthetic)." }); // optional, recorded, not reviewed
    store(m).setDiscoveryState("household", "declined", ""); // recommended, declined with no note
    const { guide, overview } = view(m);
    const shownNotRequired = overview.sections.flatMap((s) => s.questions).filter((q) => q.requirement !== "required").map((q) => q.id);
    for (const q of shownNotRequired) expect(guide.items.map((i) => i.question)).not.toContain(q);
  });

  it("only reads: the client is unchanged", async () => {
    const m = await load();
    withPortfolio(m);
    answerCore(m);
    const before = JSON.stringify(store(m).client);
    view(m);
    expect(JSON.stringify(store(m).client)).toBe(before);
  });
});

describe("plain statuses", () => {
  it("Required, Needs review, Complete and Optional, from the evaluator's own state", async () => {
    const m = await load();
    withPortfolio(m);
    answerCore(m);
    store(m).recordDiscoveryReview(shownNow(store(m).client, ["objectives"]));
    store(m).setDiscoveryAnswer("otherConstraints", { text: "Trading window (synthetic)." });
    const { overview } = view(m);
    const q = (id: string) => overview.sections.flatMap((s) => s.questions).find((x) => x.id === id)!;
    const st = (id: string) => m.plainStatus(store(m).client, q(id));
    expect(st("objectives")).toBe("complete");
    expect(st("timeHorizon")).toBe("needs_review");
    expect(st("behaviour")).toBe("required");
    expect(st("household")).toBe("optional"); // recommended, not discussed: never blocks
    expect(st("otherConstraints")).toBe("needs_review"); // optional, recorded: still doesn't block
    expect(m.PLAIN_STATUS_WORD).toEqual({ required: "Required", needs_review: "Needs review", complete: "Complete", optional: "Optional" });
  });
});

describe("the next step names its action", () => {
  it("discovery opens the guided questions with a specific button, and every readiness item has its own action", async () => {
    const m = await load();
    expect(m.READINESS_TABLE.client_discovery.href).toBe("/engagement/client/goals?discovery=guided#discovery-guided");
    expect(m.READINESS_TABLE.client_discovery.action).toBe("Finish required questions");
    for (const [code, e] of Object.entries(m.READINESS_TABLE)) {
      expect(e.action, code).toBeTruthy();
      expect(e.action, code).not.toBe("Show me");
    }
  });
});
