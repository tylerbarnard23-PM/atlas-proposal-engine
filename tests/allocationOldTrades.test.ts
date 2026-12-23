import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import type { ApprovedSnapshot, Recommendation } from "@/domain/types";
import { EQUITY, NOW, load, portfolio, store, type M, approveAndShow } from "./support/allocationFixture";
import { chromium } from "./support/fakeChromium";
import { completeRequiredDiscovery } from "./support/requiredDiscovery";

vi.mock("puppeteer-core", async () => (await import("./support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("./support/fakeChromium")).chromiumPathModule);

// #119, after the re-review of dc85fe6: an allocation trade saved before the marker, with no strategy record beside it.
// The fixtures in tests/fixtures/allocation-aa1c1c2/ were approved, and their final PDFs issued, by aa1c1c2's own code
// (fictional data; a scripted stand-in reported as a live run, or the labelled test provider; no provider call).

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
  chromium.reset();
  (globalThis as { window: { localStorage: Storage } }).window.localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const ELIGIBLE = "Allocation actions still eligible";
const EQUITY_NAME = "Fictional Equity Fund";

const fixture = (name: string) => fs.readFileSync(path.join(__dirname, "fixtures", "allocation-aa1c1c2", name), "utf8");
const version = (name: string) => JSON.parse(fixture(name)) as ApprovedSnapshot;
const ids = (m: M) => m.DISCLOSURE_LIBRARY.map((d) => d.id);
const failing = (m: M) => m.workspaceReadiness(store(m) as never, NOW).filter((c) => !c.passed).map((c) => c.label);
const approved = (m: M) => store(m).recommendations.filter((r) => r.approvedByAdvisor);
async function post(body: object) {
  const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
  const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "p1" }) });
  return { status: res.status, ...(res.status === 200 ? {} : ((await res.json()) as { error: string; failing?: string[] })) };
}
const postWorkspace = (m: M) => {
  const s = store(m);
  return post({ state: { client: s.client, advisor: s.advisor, accounts: s.accounts, holdings: s.holdings, recommendations: s.recommendations, sections: s.proposal.sections, disclosures: s.disclosures.filter((d) => s.proposal.disclosureIds.includes(d.id)), proposal: s.proposal, fxRates: s.fxRates, sourceDocuments: [], fxConfirmation: null, workingDraft: s.workingDraft, alternatives: s.alternatives }, timeZone: "UTC" });
};
const postVersion = (v: ApprovedSnapshot) => post({ snapshot: v, timeZone: "UTC" });
/** The trade-only backup aa1c1c2 wrote (its strategy deleted, the holding retained), through the real parser and store. */
async function restore(m: M, opts: { completeDiscovery?: boolean } = {}) {
  const parsed = m.parseBackup(fixture("trade-only-retained.backup.json"), { disclosureIds: ids(m) });
  if (!parsed.ok) throw new Error(parsed.errors.join("; "));
  expect(await store(m).restoreWorkspace(m.restoredState(parsed.backup, { advisor: store(m).advisor, disclosures: store(m).disclosures }, { replaceFirm: true }))).toEqual({ ok: true });
  // PR 2: the backup predates the required discovery items; the advisor answers them before any approval (decision E5)
  if (opts.completeDiscovery !== false) completeRequiredDiscovery(() => store(m));
}
const onlyTrade = (m: M) => {
  const recs = store(m).recommendations;
  expect(recs).toHaveLength(1);
  expect(recs[0]).toMatchObject({ type: "reduce", actionAmount: 50_000, relatedHoldingId: EQUITY });
  expect(recs[0].allocationLeg).toBeUndefined();
  expect(recs[0].origin?.promptVersion).toContain("+allocation-task-");
  return recs[0];
};
const advisorSale = (m: M, extra: Partial<Recommendation> = {}) => ({
  ...m.positionEditRecommendation({ holding: store(m).holdings.find((h) => h.id === EQUITY)!, kind: "reduce" as const, amount: 50_000, reportingCurrency: "USD", id: "rec_own_sale", now: NOW.toISOString() }),
  ...extra,
});
const retain = (m: M) => {
  store(m).setDiscoveryAnswer("securitiesToRetain", { securities: [EQUITY_NAME] });
  store(m).recordDiscoveryReview();
};

// ---------------------------------------------------------------------------
describe("a frozen trade-only version from aa1c1c2", () => {
  it.each([
    { name: "trade-only-retained.version.json", what: "the trade alone" },
    { name: "copied-trade-only-retained.version.json", what: "a copy in a duplicated alternative" },
  ])("refuses the retained holding's sale: $what", async ({ name }) => {
    await load();
    const v = version(name);
    expect(v.inputs.recommendations).toHaveLength(1);
    expect(v.inputs.recommendations[0].allocationStrategy).toBeUndefined();
    expect(v.inputs.recommendations[0].allocationLeg).toBeUndefined();
    expect(await postVersion(v)).toMatchObject({ status: 422, failing: [ELIGIBLE] });
    expect(chromium.launches).toBe(0);
  });

  it("still issues the eligible counterpart, with its original fingerprint", async () => {
    await load();
    const v = version("trade-only-eligible.version.json");
    expect(v.fingerprint).toBe("6fce96ee1af24694");
    expect(await postVersion(v)).toMatchObject({ status: 200 });
    expect(chromium.html.join("")).toContain("6fce96ee1af24694");
  });
});

describe("a trade-only backup from aa1c1c2, restored", () => {
  it("can't be approved as a version or issued from the workspace", async () => {
    const m = await load();
    await restore(m, { completeDiscovery: false });
    // restored as it was: the required discovery it predates is open, and listed with the trade's own blocker
    expect(failing(m)).toEqual(["Required discovery reviewed", ELIGIBLE]);
    completeRequiredDiscovery(() => store(m));
    onlyTrade(m);
    expect(approved(m)).toHaveLength(1);
    expect(failing(m)).toEqual([ELIGIBLE]);
    expect(store(m).approveVersion("Fictional approval.")).toEqual({ ok: false, failing: [ELIGIBLE] });
    expect(await postWorkspace(m)).toMatchObject({ status: 422, failing: [ELIGIBLE] });
  });

  it("can be approved and issued once the holding is no longer retained", async () => {
    const m = await load();
    await restore(m);
    store(m).setDiscoveryAnswer("securitiesToRetain", { securities: [] });
    store(m).recordDiscoveryReview();
    expect(failing(m)).toEqual([]);
    const v = store(m).approveVersion("Fictional approval: no longer retained.");
    expect(v.ok).toBe(true);
    // #183: once readiness passes, a final client document is issued only from an approved version (400), never the workspace.
    expect(await postWorkspace(m)).toMatchObject({ status: 400, error: expect.stringMatching(/approved version/) });
    if (v.ok) expect(await postVersion(v.snapshot)).toMatchObject({ status: 200 });
  });

  it("is still recognised after the advisor edits its amount", async () => {
    const m = await load();
    await restore(m);
    const trade = onlyTrade(m);
    store(m).upsertRecommendation({ ...trade, actionAmount: 40_000 });
    approveAndShow(m, [trade.id]);
    expect(failing(m)).toEqual([ELIGIBLE]);
  });

  it("is still recognised as a copy in a duplicated alternative", async () => {
    const m = await load();
    await restore(m);
    const trade = onlyTrade(m);
    store(m).upsertRecommendation({ ...trade, approvedByAdvisor: false });
    store(m).duplicateDraft("Copy");
    const copy = store(m).recommendations.find((r) => r.id !== trade.id)!;
    approveAndShow(m, [copy.id]);
    expect(failing(m)).toEqual([ELIGIBLE]);
  });
});

describe("what isn't recognised, and so behaves as before", () => {
  it("an advisor's own sale of a retained holding still issues, live and frozen by aa1c1c2", async () => {
    const m = await load();
    expect(await postVersion(version("advisor-retained.version.json"))).toMatchObject({ status: 200 });
    expect(chromium.html.join("")).toContain("45402445b959b763");
    portfolio(m, "cash_and_caution", undefined);
    retain(m);
    store(m).addDraftEdit(advisorSale(m));
    approveAndShow(m, ["rec_own_sale"]);
    expect(failing(m)).toEqual([]);
    expect(store(m).approveVersion("Fictional approval: the advisor's own sale.").ok).toBe(true);
  });

  it("a Claude draft from outside the allocation task isn't judged as an allocation trade", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution");
    retain(m);
    store(m).addDraftEdit(advisorSale(m, { origin: { kind: "claude", models: ["claude-opus-5-5"], promptVersion: "claude-led-2026-11-21" } }));
    approveAndShow(m, ["rec_own_sale"]);
    expect(failing(m)).toEqual([]);
  });

  // Genuinely ambiguous: the test provider records no prompt version, so without its strategy or the marker this sale
  // reads like any other test draft.
  it("a test-provider trade with no strategy carries no task provenance and still issues", async () => {
    await load();
    const v = version("testprovider-trade-only-retained.version.json");
    expect(v.inputs.recommendations.every((r) => r.origin?.source === "test_provider" && !r.origin.promptVersion && !r.allocationLeg && !r.allocationStrategy)).toBe(true);
    expect(await postVersion(v)).toMatchObject({ status: 200 });
    expect(chromium.html.join("")).toContain("8a1c51dec0e972a0");
  });
});

describe("the saved task provenance the rule reads", () => {
  it("is what an allocation run records today, and not what another run records", async () => {
    const m = await load();
    const { draftedInAllocationTask } = await import("@/engines/recommendationOrigin");
    const { ALLOCATION_TASK_VERSION, PROMPT_VERSION } = await import("@/copilot/agent");
    const run = (promptVersion: string) => draftedInAllocationTask({ origin: { kind: "claude", promptVersion } });
    expect(run(`${PROMPT_VERSION}+${ALLOCATION_TASK_VERSION}`)).toBe(true);
    expect(run(PROMPT_VERSION)).toBe(false);
    expect(draftedInAllocationTask({ origin: { kind: "advisor" } })).toBe(false);
    expect(draftedInAllocationTask({})).toBe(false);
    expect(m).toBeTruthy();
  });
});
