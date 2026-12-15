import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  LEGACY_PARKED_KEY,
  SAMPLE_FLAG_KEY,
  SAMPLE_HOME,
  SAMPLE_WORKSPACE_KEY,
  WORKSPACE_KEY,
  inSample,
  leaveSample,
  openSample,
  restoreLegacyParked,
  safeNext,
  workspaceKeyFor,
  workspaceSummary,
  type StorageLike,
} from "@/engines/sampleSession";
import { STORAGE_KEY } from "@/store/useStore";

// #123: "Try a sample proposal" never touches a browser's own engagement. The sample lives under its own key; each
// tab's store picks its key when it loads. Codex's review of #124 (findings 1 and 2) reproduced two data losses with
// the earlier "park and restore" design; each is a case below. Fictional data only.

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
// Codex's case: the seeded household's client ID, with the advisor's own edits. It is the advisor's work.
const EDITED_SEED = workspace("cli_blackwell", "Fictional Edited Household (advisor's own)", "edited");

describe("the keys", () => {
  it("the advisor's key is the store's own; the sample has a separate one", () => {
    expect(WORKSPACE_KEY).toBe(STORAGE_KEY);
    expect(SAMPLE_WORKSPACE_KEY).not.toBe(WORKSPACE_KEY);
    expect(workspaceKeyFor(null)).toBe(WORKSPACE_KEY);
  });
});

describe("opening and leaving the sample never touch the advisor's workspace", () => {
  it("a clean first visit: only the flag is set, the store then saves to the sample's key; leaving only clears it", () => {
    const s = memory();
    expect(workspaceSummary(s)).toEqual({ saved: false, clientName: null, inSample: false, legacyParked: null });
    expect(openSample(s, new Date("2026-12-01T12:00:00Z"))).toEqual({ ok: true });
    expect([...s.data.keys()]).toEqual([SAMPLE_FLAG_KEY]);
    expect(workspaceKeyFor(s)).toBe(SAMPLE_WORKSPACE_KEY);
    expect(leaveSample(s)).toEqual({ ok: true });
    expect([...s.data.keys()]).toEqual([]);
    expect(workspaceKeyFor(s)).toBe(WORKSPACE_KEY);
  });

  for (const [name, own] of [
    ["an engagement of the advisor's own", OWN],
    ["an edited copy of the seeded household (same client ID)", EDITED_SEED],
    ["an unreadable saved workspace", "{not json"],
  ] as const)
    it(`${name}: stays byte for byte through open, the sample's own saves, and leave`, () => {
      const s = memory({ [WORKSPACE_KEY]: own });
      expect(workspaceSummary(s).saved).toBe(true);
      expect(openSample(s)).toEqual({ ok: true });
      s.setItem(workspaceKeyFor(s), workspace("cli_blackwell", "Jonathan & Helena Blackwell")); // the sample tab saves
      expect(s.getItem(WORKSPACE_KEY)).toBe(own);
      expect(leaveSample(s)).toEqual({ ok: true });
      expect(s.getItem(WORKSPACE_KEY)).toBe(own);
      expect(workspaceKeyFor(s)).toBe(WORKSPACE_KEY);
    });

  it("the summary names the advisor's saved client by its saved name, never by whether it looks like the sample", () => {
    expect(workspaceSummary(memory({ [WORKSPACE_KEY]: EDITED_SEED }))).toMatchObject({ saved: true, clientName: "Fictional Edited Household (advisor's own)", inSample: false });
  });

  it("opening again while in the sample continues it; a damaged flag still counts as the sample, so writes stay there", () => {
    const s = memory({ [SAMPLE_FLAG_KEY]: "{damaged" });
    expect(inSample(s)).toBe(true);
    expect(workspaceKeyFor(s)).toBe(SAMPLE_WORKSPACE_KEY);
    expect(openSample(s)).toEqual({ ok: true, continued: true });
  });

  it("a flag that can't be written or read back opens nothing; the workspace is untouched", () => {
    const full = memory({ [WORKSPACE_KEY]: OWN });
    full.fail.set = (k) => k === SAMPLE_FLAG_KEY;
    expect(openSample(full)).toMatchObject({ ok: false, code: "storage_failed" });
    expect(inSample(full)).toBe(false);
    const garbled = memory({ [WORKSPACE_KEY]: OWN });
    garbled.fail.garble = (k) => k === SAMPLE_FLAG_KEY;
    expect(openSample(garbled)).toMatchObject({ ok: false });
    expect(inSample(garbled)).toBe(false);
    expect(garbled.getItem(WORKSPACE_KEY)).toBe(OWN);
  });
});

describe("an engagement parked by an earlier preview build", () => {
  it("is offered, never restored without a choice, and never replaces a saved workspace unless the advisor chooses to", () => {
    const s = memory({ [LEGACY_PARKED_KEY]: OWN, [WORKSPACE_KEY]: EDITED_SEED });
    expect(workspaceSummary(s).legacyParked).toEqual({ clientName: "Fictional Own Client" });
    expect(restoreLegacyParked(s)).toMatchObject({ ok: false, code: "workspace_changed" });
    expect(s.getItem(WORKSPACE_KEY)).toBe(EDITED_SEED);
    expect(restoreLegacyParked(s, { replaceCurrent: true })).toEqual({ ok: true });
    expect(s.getItem(WORKSPACE_KEY)).toBe(OWN);
    expect(s.getItem(LEGACY_PARKED_KEY)).toBeNull();
  });

  it("restores into an empty browser; a failed write keeps it parked", () => {
    const ok = memory({ [LEGACY_PARKED_KEY]: OWN });
    expect(restoreLegacyParked(ok)).toEqual({ ok: true });
    expect(ok.getItem(WORKSPACE_KEY)).toBe(OWN);
    const failing = memory({ [LEGACY_PARKED_KEY]: OWN });
    failing.fail.garble = (k) => k === WORKSPACE_KEY;
    expect(restoreLegacyParked(failing)).toMatchObject({ ok: false, code: "storage_failed" });
    expect(failing.getItem(LEGACY_PARKED_KEY)).toBe(OWN);
    expect(failing.getItem(WORKSPACE_KEY)).toBeNull();
  });
});

describe("/sample/open goes only to a path in this app", () => {
  it("keeps app paths and refuses everything else; the default is the sample's proposal", () => {
    expect(SAMPLE_HOME).toBe("/engagement/proposal");
    expect(safeNext("/copilot")).toBe("/copilot");
    expect(safeNext("/copilot?q=Which+holdings")).toBe("/copilot?q=Which+holdings");
    // #123 part 2: back to the consent page, with Claude's return address unencoded in the query.
    const consent = "/oauth/authorize?client_id=mcp_x&redirect_uri=https://claude.ai/api/mcp/auth_callback&state=s~1.2&code_challenge=abc-_";
    expect(safeNext(consent)).toBe(consent);
    for (const bad of [null, "", "https://elsewhere.invalid", "//elsewhere.invalid", "/\\elsewhere.invalid", "javascript:alert(1)", "copilot"]) expect(safeNext(bad), String(bad)).toBe(SAMPLE_HOME);
  });
});

// The real store, its persistence and migration, on a localStorage-like store shared by "tabs" (separate module
// instances, as separate browser tabs each load the store once).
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

describe("with the real store: tabs, edits and reloads", () => {
  beforeEach(() => {
    vi.resetModules();
    ls.clear();
  });
  /** A tab loading now: a fresh module instance of the store, which picks its key as it loads. */
  const tab = async () => {
    vi.resetModules();
    return import("@/store/useStore");
  };
  const fictionalAccount = { id: "acc_ret", name: "Fictional Account", type: "brokerage", baseCurrency: "USD", country: "US", createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z" };

  async function ownEngagement(name: string) {
    const t = await tab();
    t.useAtlasStore.getState().startNewClient();
    t.useAtlasStore.getState().setClient({ fullName: name });
    t.useAtlasStore.getState().upsertAccount(fictionalAccount as never);
    return ls.getItem(STORAGE_KEY)!;
  }

  it("Codex finding 1: an edited copy of the seeded household is the advisor's; the sample opens fresh beside it and leaves it as it was", async () => {
    const t0 = await tab();
    t0.useAtlasStore.getState().setClient({ fullName: "Fictional Edited Household (advisor's own)" });
    expect(t0.useAtlasStore.getState().client.id).toBe("cli_blackwell");
    const saved = ls.getItem(STORAGE_KEY)!;
    expect(saved).toContain("Fictional Edited Household");

    expect(openSample(ls)).toEqual({ ok: true });
    const sample = await tab();
    expect(sample.SAMPLE_MODE).toBe(true);
    expect(sample.ACTIVE_STORAGE_KEY).toBe(SAMPLE_WORKSPACE_KEY);
    expect(sample.useAtlasStore.getState().client.fullName).not.toContain("Edited"); // the fictional sample, fresh
    sample.useAtlasStore.getState().setClient({ preferredName: "Fictional sample edit" });
    expect(ls.getItem(SAMPLE_WORKSPACE_KEY)).toContain("Fictional sample edit");
    expect(ls.getItem(STORAGE_KEY)).toBe(saved);

    expect(leaveSample(ls)).toEqual({ ok: true });
    const back = await tab();
    expect(back.SAMPLE_MODE).toBe(false);
    expect(back.useAtlasStore.getState().client.fullName).toBe("Fictional Edited Household (advisor's own)");
    expect(ls.getItem(STORAGE_KEY)).toBe(saved);
  });

  it("Codex finding 1: starting a new client or restoring a backup while the sample is open never reaches the advisor's workspace", async () => {
    const saved = await ownEngagement("Fictional Returning Client");
    openSample(ls);
    const sample = await tab();
    sample.useAtlasStore.getState().startNewClient(); // even if it ran in the sample (the app leads out of the sample first)
    expect(ls.getItem(STORAGE_KEY)).toBe(saved);
    const restored = await sample.useAtlasStore.getState().restoreWorkspace({ client: { ...sample.useAtlasStore.getState().client, fullName: "Fictional Backup" } } as never);
    expect(restored).toMatchObject({ ok: false, error: expect.stringMatching(/Leave the sample first/) });
    expect(ls.getItem(STORAGE_KEY)).toBe(saved);
    // Multiple clients: the UI no longer starts a new client in place at all; a new client starts from the client list
    // (which leaves the sample first).
    const fs = await import("node:fs");
    for (const page of ["src/app/settings/page.tsx", "src/app/client-profile/page.tsx"]) {
      const src = fs.readFileSync(page, "utf8");
      expect(src, page).not.toMatch(/startNewClient|resetSeed/);
      expect(src, page).toMatch(/href="\/clients"/);
    }
  });

  it("Codex finding 2: a sample tab still open after Return in another tab can't overwrite the engagement; a reload opens the engagement", async () => {
    const saved = await ownEngagement("Fictional Returning Client");
    openSample(ls);
    const tabA = await tab();
    const tabB = await tab(); // a second sample tab, left open
    expect(tabA.SAMPLE_MODE && tabB.SAMPLE_MODE).toBe(true);

    expect(leaveSample(ls)).toEqual({ ok: true }); // Return in tab A
    const tabA2 = await tab(); // tab A reloads into the engagement
    expect(tabA2.useAtlasStore.getState().client.fullName).toBe("Fictional Returning Client");

    tabB.useAtlasStore.getState().setClient({ preferredName: "Edited in the stale sample tab" }); // a normal edit in tab B
    expect(ls.getItem(STORAGE_KEY)).toBe(saved);
    expect(ls.getItem(SAMPLE_WORKSPACE_KEY)).toContain("Edited in the stale sample tab");

    tabA2.useAtlasStore.getState().setClient({ preferredName: "Fictional edit in the engagement" }); // a normal edit in tab A
    const afterA = ls.getItem(STORAGE_KEY)!;
    expect(afterA).toContain("Fictional edit in the engagement");
    tabB.useAtlasStore.getState().setClient({ preferredName: "Another stale-tab edit" });
    expect(ls.getItem(STORAGE_KEY)).toBe(afterA);

    const tabB2 = await tab(); // tab B reloads
    expect(tabB2.SAMPLE_MODE).toBe(false);
    expect(tabB2.useAtlasStore.getState().client.preferredName).toBe("Fictional edit in the engagement");
  });

  it("Codex re-review of #124: a first visit records that nothing was saved before the store's own first save; a returning advisor's work is recognised", async () => {
    const first = await tab();
    expect(first.WORKSPACE_SAVED_AT_LOAD).toBe(false);
    first.useAtlasStore.getState().setHasHydrated(true); // the store saves its seeded state as the page runs
    expect(ls.getItem(STORAGE_KEY)).not.toBeNull();
    expect(first.WORKSPACE_SAVED_AT_LOAD).toBe(false); // still false: decided before that save
    // Start your own engagement then starts a blank client, not the seeded household.
    first.useAtlasStore.getState().startNewClient();
    const blank = first.useAtlasStore.getState().client;
    expect(blank.id).not.toBe("cli_blackwell");
    expect(blank.fullName).toBe("");
    expect(first.useAtlasStore.getState().holdings).toEqual([]);
    // A returning advisor: their saved work exists when the tab loads.
    ls.clear();
    await ownEngagement("Fictional Returning Client");
    const returning = await tab();
    expect(returning.WORKSPACE_SAVED_AT_LOAD).toBe(true);
    // Start your own engagement keeps it (#127: the check moved into startOwnEngagement, which the page awaits).
    expect(await returning.startOwnEngagement()).toEqual({ ok: false, why: "saved" });
    expect(JSON.parse(ls.getItem(STORAGE_KEY)!).state.client.fullName).toBe("Fictional Returning Client");
    // In the sample, it describes the sample's own key, never the advisor's.
    ls.clear();
    await ownEngagement("Fictional Returning Client");
    openSample(ls);
    expect((await tab()).WORKSPACE_SAVED_AT_LOAD).toBe(false);
    const page = (await import("node:fs")).readFileSync("src/app/sample/start-own/page.tsx", "utf8");
    expect(page).toMatch(/startOwnEngagement\(\)\.then/);
    expect(page).not.toMatch(/startNewClient/);
    expect(page).not.toMatch(/getItem\(/);
  });

  it("an engagement tab left open while another tab opens the sample keeps saving the engagement; the sample saves separately", async () => {
    await ownEngagement("Fictional Returning Client");
    const engagementTab = await tab();
    openSample(ls);
    const sampleTab = await tab();
    engagementTab.useAtlasStore.getState().setClient({ preferredName: "Engagement edit" });
    sampleTab.useAtlasStore.getState().setClient({ preferredName: "Sample edit" });
    expect(ls.getItem(STORAGE_KEY)).toContain("Engagement edit");
    expect(ls.getItem(STORAGE_KEY)).not.toContain("Sample edit");
    expect(ls.getItem(SAMPLE_WORKSPACE_KEY)).toContain("Sample edit");
    expect(ls.getItem(SAMPLE_WORKSPACE_KEY)).not.toContain("Engagement edit");
  });
});
