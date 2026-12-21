import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerHash as shownHash } from "@/engines/clientDiscovery";
/** Mark reviewed / Review section as the advisor presses them: each answer's fingerprint as displayed now. */
const shownNow = (c: Parameters<typeof shownHash>[0], qs: Parameters<typeof shownHash>[1][]) => Object.fromEntries(qs.map((q) => [q, shownHash(c, q)]));

// PR 1 (evidence-based proposals): the new discovery answers and states through the real store, persistence and
// backup paths. Fictional data only.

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
  (globalThis as { window?: unknown }).window = { localStorage: s };
  return s;
});

const NOW = new Date("2026-11-20T12:00:00Z");
const KEY = "atlas-proposal-engine";
const NAME = "Managed Story Household";

async function load() {
  return {
    ...(await import("@/store/useStore")),
    ...(await import("@/engines/clientDiscovery")),
    ...(await import("@/engines/workspaceBackup")),
    ...(await import("@/data/seedClient")),
    ...(await import("@/domain/disclosureLibrary")),
  };
}
type M = Awaited<ReturnType<typeof load>>;
const store = (m: M) => m.useAtlasStore.getState();
const json = (v: unknown) => JSON.parse(JSON.stringify(v));
const ids = (m: M) => ({ disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) });

beforeEach(() => {
  vi.resetModules();
  storage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

/** Every new question answered, plus Unknown and Declined states, through the store's actions. */
function answerNew(m: M) {
  const s = store(m);
  s.setDiscoveryAnswer("household", { members: [{ relationship: "client", age: 58, employment: "employed" }, { relationship: "spouse_partner", age: 61, employment: "retired" }, { relationship: "child", age: 17, dependant: true }] });
  s.setDiscoveryAnswer("cashFlow", { incomes: [{ source: "employment", amount: 180_000, currency: "USD", frequency: "annually", stability: "stable" }], essentialSpending: { amount: 7_500, currency: "USD", frequency: "monthly" } });
  s.setDiscoveryAnswer("reserve", { amount: 45_000, currency: "USD", location: "elsewhere", targetMonths: 6 });
  s.setDiscoveryAnswer("otherLiabilities", { items: [{ type: "mortgage", balance: 320_000, currency: "USD", rate: 4.1, rateType: "variable", resetDate: "2027-06-01" }] });
  s.setDiscoveryAnswer("outsideAssets", { items: [{ type: "property", value: 650_000, currency: "USD", asOf: "2026-10-01", source: "client_estimate" }] });
  s.setDiscoveryAnswer("retirement", { earners: [{ relationship: "client", targetYear: 2031 }, { relationship: "spouse_partner", retired: true }], spendingGoal: { amount: 8_000, currency: "USD", frequency: "monthly" } });
  s.setDiscoveryAnswer("behaviour", { declineResponse: "wait", feeling: "balance", tolerableFall: "10_20", pastDecline: "held", pastDeclineWhen: "2022" });
  s.setDiscoveryState("experience", "declined", "Would rather not go through past accounts.");
  s.setDiscoveryAnswer("externalProfiles", { profiles: [{ provider: "Fictional Risk Tools Ltd", date: "2026-11-02", result: "Balanced", scale: "Five named levels" }] });
  s.setDiscoveryAnswer("lossWillingness", { level: "moderate" });
  s.setDiscoveryAnswer("lossAbility", { level: "moderate" });
  s.setDiscoveryAnswer("riskAssessment", { level: "moderate", rationale: "Both assessments moderate; held through 2022." });
  s.setDiscoveryAnswer("taxCircumstances", { filingStatus: "joint", marginalRate: 32, charitableIntent: true, giftAppreciated: true });
  s.setDiscoveryAnswer("concentrations", { positions: [{ key: "NVDA", label: "NVIDIA Corp", intent: "keep", reasons: ["low_cost_basis"] }] });
  s.setDiscoveryAnswer("restrictedInvestments", { securities: [], categories: [{ kind: "industry", scheme: "advisor_category", value: "tobacco", label: "Tobacco producers", appliesTo: "all_holdings" }] });
  s.setDiscoveryAnswer("preferences", { vehicles: { prefer: ["etfs"], avoid: ["mutual_funds"] }, management: "passive", values: "Prefers low-carbon funds where cost is similar." });
  s.setDiscoveryState("income", "unknown", "Pension amount confirmed in March.");
}

describe("PR 1 discovery: store, persistence and backups", () => {
  it("records every new answer and state, survives a reload, and round-trips a v12 backup exactly", async () => {
    let m = await load();
    store(m).startNewClient();
    answerNew(m);
    store(m).recordDiscoveryReview();
    const before = json(store(m).client);
    expect(JSON.parse(storage.getItem(KEY)!).version).toBe(13);
    expect(m.answerState(store(m).client, "experience")).toBe("declined");
    // Keeping a concentrated position puts it on the one Securities to retain list.
    expect(m.answerValue(store(m).client, "securitiesToRetain")).toEqual({ securities: ["NVDA"] });

    vi.resetModules();
    m = await load();
    await m.useAtlasStore.persist.rehydrate();
    expect(json(store(m).client)).toEqual(before);

    const exported = m.exportBackup(store(m), NOW, ids(m));
    if (!exported.ok) throw new Error(exported.errors.join("; "));
    const file = JSON.parse(exported.text);
    expect(file.workspaceVersion).toBe(13);
    expect(file.engagement.client.discovery).toEqual(before.discovery);
    store(m).startNewClient();
    const parsed = m.parseBackup(exported.text, ids(m));
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    expect(await store(m).restoreWorkspace(m.restoredState(parsed.backup, store(m), { replaceFirm: false }))).toEqual({ ok: true });
    vi.resetModules();
    m = await load();
    await m.useAtlasStore.persist.rehydrate();
    expect(json(store(m).client)).toEqual(before);
    for (const q of m.ALL_QUESTIONS) if (m.answerState(store(m).client, q.id) !== "not_discussed") expect(m.questionStatus(store(m).client, q.id), q.id).toBe("reviewed");

    // Unknown fields are refused on restore and dropped on export.
    const extra = JSON.parse(exported.text);
    extra.engagement.client.discovery.behaviour.score = 7;
    expect(m.parseBackup(JSON.stringify(extra), ids(m))).toMatchObject({ ok: false });
  });

  it("restores a v11 file with every answer and review intact, and a v11 file can't carry the new fields or states", async () => {
    const m = await load();
    store(m).startNewClient();
    const s = store(m);
    s.setDiscoveryAnswer("objectives", { primary: "preserve_wealth", secondary: [] });
    s.setDiscoveryAnswer("liquidity", { need: "planned", amount: 30_000, currency: "USD", timing: "within_1_year" });
    s.setDiscoveryClarification("liquidity", "Tuition.");
    store(m).recordDiscoveryReview();
    const exported = m.exportBackup(store(m), NOW, ids(m));
    if (!exported.ok) throw new Error(exported.errors.join("; "));
    const v11 = { ...JSON.parse(exported.text), workspaceVersion: 11 };
    delete v11.engagement.classifications; // PR 3: a v11 file has none
    const p = m.parseBackup(JSON.stringify(v11), ids(m));
    if (!p.ok) throw new Error(p.errors.join("; "));
    expect(p.backup.workspaceVersion).toBe(13);
    const client = p.backup.engagement.client as never;
    expect(m.questionStatus(client, "objectives")).toBe("reviewed");
    expect(m.questionStatus(client, "liquidity")).toBe("reviewed");
    expect(m.answerState(client, "behaviour")).toBe("not_discussed");

    const withNew = JSON.parse(JSON.stringify(v11));
    withNew.engagement.client.discovery.behaviour = { declineResponse: "wait" };
    expect(m.parseBackup(JSON.stringify(withNew), ids(m))).toMatchObject({ ok: false });
    const withState = JSON.parse(JSON.stringify(v11));
    withState.engagement.client.discovery.answers.income = { status: "unknown", updatedAt: NOW.toISOString() };
    expect(m.parseBackup(JSON.stringify(withState), ids(m))).toMatchObject({ ok: false });
  });

  it("upgrades a saved v11 workspace without rewriting any answer, note or review", async () => {
    let m = await load();
    store(m).startNewClient();
    store(m).setDiscoveryAnswer("timeHorizon", { years: 11 });
    store(m).setDiscoveryAnswer("lossWillingness", { level: "low" });
    store(m).setDiscoveryClarification("lossWillingness", "Sold in 2020.");
    store(m).recordDiscoveryReview();
    const saved = JSON.parse(storage.getItem(KEY)!);
    const discovery = saved.state.client.discovery;
    storage.setItem(KEY, JSON.stringify({ ...saved, version: 11 }));
    vi.resetModules();
    m = await load();
    await m.useAtlasStore.persist.rehydrate();
    expect(json(store(m).client.discovery)).toEqual(discovery);
    expect(m.questionStatus(store(m).client, "lossWillingness")).toBe("reviewed");
  });

  it("refuses a state the question doesn't allow, changing nothing", async () => {
    const m = await load();
    store(m).startNewClient();
    const before = json(store(m).client);
    store(m).setDiscoveryState("riskAssessment", "unknown", "x");
    expect(json(store(m).client)).toEqual(before);
  });
});

describe("PR 2: a section is reviewed on its own", () => {
  it("recordDiscoveryReview(questions) reviews only those answers; with no list it reviews every answer, as before", async () => {
    const m = await load();
    store(m).startNewClient();
    store(m).setDiscoveryAnswer("objectives", { primary: "grow_wealth", secondary: [] });
    store(m).setDiscoveryAnswer("lossAbility", { level: "moderate" });
    store(m).recordDiscoveryReview(shownNow(store(m).client, ["objectives"]));
    expect(m.questionStatus(store(m).client, "objectives")).toBe("reviewed");
    expect(m.questionStatus(store(m).client, "lossAbility")).toBe("recorded");
    store(m).recordDiscoveryReview();
    expect(m.questionStatus(store(m).client, "lossAbility")).toBe("reviewed");
    // a click event passed as the argument (a button wired to the action directly) reviews every answer, never none
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    (store(m).recordDiscoveryReview as (x: unknown) => void)({ type: "click", target: {} });
    expect(m.questionStatus(store(m).client, "timeHorizon")).toBe("reviewed");
  });
});
