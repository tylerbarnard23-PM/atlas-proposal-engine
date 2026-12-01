import { beforeEach, describe, expect, it, vi } from "vitest";
import { PARKED_KEY, SAMPLE_CLIENT_ID, SAMPLE_FLAG_KEY, WORKSPACE_KEY, keepCurrentWorkspace, leaveSample, openSample, safeNext, workspaceSummary, type StorageLike } from "@/engines/sampleSession";
import { STORAGE_KEY } from "@/store/useStore";

// #123: "Try a sample proposal" never loses a browser's own engagement. Fictional data only.

/** localStorage as the browser keeps it, with failures on demand. */
function memory(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed));
  const fail = { set: null as null | ((k: string) => boolean), garble: null as null | ((k: string) => boolean) };
  const s: StorageLike & { data: Map<string, string>; fail: typeof fail } = {
    data,
    fail,
    getItem: (k) => (data.has(k) ? data.get(k)! : null),
    setItem: (k, v) => {
      if (fail.set?.(k)) throw new Error("QuotaExceededError");
      data.set(k, fail.garble?.(k) ? v.slice(0, 10) : String(v));
    },
    removeItem: (k) => void data.delete(k),
  };
  return s;
}
const workspace = (id: string, fullName: string, extra = "") => JSON.stringify({ state: { client: { id, fullName }, holdings: [{ id: "h1", nativeMarketValue: 350_000 }], note: extra }, version: 11 });
const OWN = workspace("cli_own_fictional", "Fictional Own Client", "x".repeat(5000));
const SAMPLE = workspace(SAMPLE_CLIENT_ID, "Jonathan & Helena Blackwell");

describe("the keys", () => {
  it("park the store's own saved workspace key", () => {
    expect(WORKSPACE_KEY).toBe(STORAGE_KEY);
  });
});

describe("a clean first visit", () => {
  it("opens the sample with nothing to park, and leaving it ends the sample", () => {
    const s = memory();
    expect(workspaceSummary(s)).toMatchObject({ saved: false, holdsSample: true, inSample: false, parked: null });
    expect(openSample(s)).toEqual({ ok: true, parked: false });
    expect(s.getItem(WORKSPACE_KEY)).toBeNull(); // the store seeds the fictional sample on its next load
    expect(workspaceSummary(s)).toMatchObject({ inSample: true, parked: null });
    s.setItem(WORKSPACE_KEY, SAMPLE); // the store saved the sample
    expect(leaveSample(s)).toEqual({ ok: true, parked: false, restored: false });
    expect(workspaceSummary(s).inSample).toBe(false);
  });

  it("a browser that already holds the sample (edited or not) continues it: nothing is parked or cleared", () => {
    const edited = workspace(SAMPLE_CLIENT_ID, "Jonathan & Helena Blackwell", "advisor's edits to the sample");
    const s = memory({ [WORKSPACE_KEY]: edited });
    expect(openSample(s)).toEqual({ ok: true, parked: false, continued: true });
    expect(s.getItem(WORKSPACE_KEY)).toBe(edited);
    expect(s.getItem(PARKED_KEY)).toBeNull();
  });
});

describe("a returning browser", () => {
  it("parks its engagement byte for byte, and Return puts it back exactly", () => {
    const s = memory({ [WORKSPACE_KEY]: OWN });
    expect(workspaceSummary(s)).toMatchObject({ saved: true, clientName: "Fictional Own Client", holdsSample: false });
    expect(openSample(s, new Date("2026-12-01T12:00:00Z"))).toEqual({ ok: true, parked: true });
    expect(s.getItem(PARKED_KEY)).toBe(OWN);
    expect(s.getItem(WORKSPACE_KEY)).toBeNull();
    expect(workspaceSummary(s)).toMatchObject({ inSample: true, parked: { clientName: "Fictional Own Client", parkedAt: "2026-12-01T12:00:00.000Z" } });
    s.setItem(WORKSPACE_KEY, SAMPLE); // the store saved the sample, and the advisor explored it
    expect(leaveSample(s)).toEqual({ ok: true, parked: true, restored: true });
    expect(s.getItem(WORKSPACE_KEY)).toBe(OWN);
    expect(s.getItem(PARKED_KEY)).toBeNull();
    expect(s.getItem(SAMPLE_FLAG_KEY)).toBeNull();
  });

  it("opening the sample again while in it continues it and never re-parks the sample over the engagement", () => {
    const s = memory({ [WORKSPACE_KEY]: OWN });
    openSample(s);
    s.setItem(WORKSPACE_KEY, SAMPLE);
    expect(openSample(s)).toEqual({ ok: true, parked: true, continued: true });
    expect(s.getItem(PARKED_KEY)).toBe(OWN);
    expect(s.getItem(WORKSPACE_KEY)).toBe(SAMPLE);
  });

  it("an engagement already parked is never overwritten by another", () => {
    const s = memory({ [WORKSPACE_KEY]: OWN });
    openSample(s);
    s.setItem(WORKSPACE_KEY, workspace("cli_second", "Second Fictional Client"));
    keepCurrentWorkspace(s); // the advisor kept the second client; the first stays parked
    expect(openSample(s)).toMatchObject({ ok: false, code: "parked_exists" });
    expect(s.getItem(PARKED_KEY)).toBe(OWN);
    expect(workspaceSummary(s)).toMatchObject({ inSample: false, clientName: "Second Fictional Client", parked: { clientName: "Fictional Own Client" } });
  });

  it("leaving never replaces a workspace that no longer holds the sample unless the advisor chooses to", () => {
    const s = memory({ [WORKSPACE_KEY]: OWN });
    openSample(s);
    const second = workspace("cli_second", "Second Fictional Client");
    s.setItem(WORKSPACE_KEY, second); // e.g. a backup restored or a new client started during the sample
    expect(leaveSample(s)).toMatchObject({ ok: false, code: "workspace_changed", error: expect.stringMatching(/Second Fictional Client.*Fictional Own Client/) });
    expect(s.getItem(WORKSPACE_KEY)).toBe(second);
    expect(s.getItem(PARKED_KEY)).toBe(OWN);
    expect(leaveSample(s, { replaceCurrent: true })).toMatchObject({ ok: true, restored: true });
    expect(s.getItem(WORKSPACE_KEY)).toBe(OWN);
  });
});

describe("storage failures change nothing", () => {
  it("a full storage refuses to park: the engagement stays where it was and the sample doesn't open", () => {
    const s = memory({ [WORKSPACE_KEY]: OWN });
    s.fail.set = (k) => k === PARKED_KEY;
    expect(openSample(s)).toMatchObject({ ok: false, code: "storage_failed", error: expect.stringMatching(/Nothing changed/) });
    expect(s.getItem(WORKSPACE_KEY)).toBe(OWN);
    expect(s.getItem(PARKED_KEY)).toBeNull();
    expect(s.getItem(SAMPLE_FLAG_KEY)).toBeNull();
  });

  it("a parked copy that doesn't read back the same is removed and nothing is replaced", () => {
    const s = memory({ [WORKSPACE_KEY]: OWN });
    s.fail.garble = (k) => k === PARKED_KEY;
    expect(openSample(s)).toMatchObject({ ok: false, code: "storage_failed" });
    expect(s.getItem(WORKSPACE_KEY)).toBe(OWN);
    expect(s.getItem(PARKED_KEY)).toBeNull();
  });

  it("the sample marker failing after parking undoes the park; the engagement is untouched", () => {
    const s = memory({ [WORKSPACE_KEY]: OWN });
    s.fail.set = (k) => k === SAMPLE_FLAG_KEY;
    expect(openSample(s)).toMatchObject({ ok: false, code: "storage_failed" });
    expect(s.getItem(WORKSPACE_KEY)).toBe(OWN);
    expect(s.getItem(PARKED_KEY)).toBeNull();
  });

  it("a failed restore keeps the engagement parked and the sample in place", () => {
    const s = memory({ [WORKSPACE_KEY]: OWN });
    openSample(s);
    s.setItem(WORKSPACE_KEY, SAMPLE);
    s.fail.set = (k) => k === WORKSPACE_KEY;
    expect(leaveSample(s)).toMatchObject({ ok: false, code: "storage_failed", error: expect.stringMatching(/still parked/) });
    expect(s.getItem(PARKED_KEY)).toBe(OWN);
    expect(s.getItem(WORKSPACE_KEY)).toBe(SAMPLE);
    expect(workspaceSummary(s).inSample).toBe(true);
  });

  it("an unreadable saved workspace is parked as it is, never parsed or rewritten", () => {
    const junk = "{ not a workspace";
    const s = memory({ [WORKSPACE_KEY]: junk });
    expect(workspaceSummary(s)).toMatchObject({ saved: true, holdsSample: false, clientName: null });
    expect(openSample(s)).toMatchObject({ ok: true, parked: true });
    expect(s.getItem(PARKED_KEY)).toBe(junk);
  });
});

describe("/sample/open goes only to a path in this app", () => {
  it("keeps app paths and refuses everything else", () => {
    expect(safeNext("/copilot")).toBe("/copilot");
    expect(safeNext("/copilot?q=Which+holdings")).toBe("/copilot?q=Which+holdings");
    // #123 part 2: back to the consent page, with Claude's return address unencoded in the query.
    const consent = "/oauth/authorize?client_id=mcp_x&redirect_uri=https://claude.ai/api/mcp/auth_callback&state=s~1.2&code_challenge=abc-_";
    expect(safeNext(consent)).toBe(consent);
    for (const bad of [null, "", "https://elsewhere.invalid", "//elsewhere.invalid", "/\\elsewhere.invalid", "javascript:alert(1)", "copilot"]) expect(safeNext(bad), String(bad)).toBe("/dashboard");
  });
});

// The real store, its persistence and migration, on a localStorage-like store: what a returning browser holds survives.
const ls = vi.hoisted(() => {
  const data = new Map<string, string>();
  const s = {
    data,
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
  return s;
});

describe("with the real store: sample → return leaves a returning browser's engagement exactly as it was", () => {
  beforeEach(() => {
    vi.resetModules();
    ls.clear();
  });
  const load = async () => (await import("@/store/useStore")).useAtlasStore;

  it("the engagement's saved text is byte-identical, and the store reads it back with its holdings", async () => {
    // A returning browser: the advisor's own fictional engagement, saved by the store itself.
    let store = await load();
    store.getState().startNewClient();
    store.getState().setClient({ fullName: "Fictional Returning Client" });
    store.getState().upsertAccount({ id: "acc_ret", name: "Fictional Account", type: "brokerage", baseCurrency: "USD", country: "US", createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z" } as never);
    store.getState().upsertHolding({ id: "h_ret", accountId: "acc_ret", assetName: "Fictional Fund", assetClass: "equity", assetType: "etf", currency: "USD", country: "US", nativeMarketValue: 123_456, valuationDate: "2026-11-30", valuationSource: { kind: "statement", asOf: "2026-11-30", confidence: "high" }, quoteType: "manual", priceFreshness: "manual", dataQuality: [], createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z" } as never);
    const saved = ls.getItem(STORAGE_KEY)!;
    expect(saved).toContain("Fictional Returning Client");

    expect(openSample(ls)).toMatchObject({ ok: true, parked: true });
    vi.resetModules();
    store = await load(); // the next page load: the fictional sample
    expect(store.getState().client.id).toBe(SAMPLE_CLIENT_ID);
    store.getState().setHasHydrated(true); // the app saves the sample as it runs
    expect(ls.getItem(STORAGE_KEY)).toContain(SAMPLE_CLIENT_ID);

    expect(leaveSample(ls)).toMatchObject({ ok: true, restored: true });
    expect(ls.getItem(STORAGE_KEY)).toBe(saved);
    vi.resetModules();
    store = await load(); // the next page load: the engagement, as the store saved it
    expect(store.getState().client.fullName).toBe("Fictional Returning Client");
    expect(store.getState().holdings.map((h) => [h.id, h.nativeMarketValue])).toEqual([["h_ret", 123_456]]);
  });
});
