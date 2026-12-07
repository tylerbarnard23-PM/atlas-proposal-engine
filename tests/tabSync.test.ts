import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTabSync, savedVersionOf } from "@/store/tabSync";

// #127: two Stratovell tabs, one saved workspace (docs/roadmap/CROSS_TAB_WORKSPACE.md). Each "tab" below is a fresh
// module instance of the real store, sharing one localStorage, as two browser tabs on one origin do. Fictional data only.

const ls = vi.hoisted(() => {
  const data = new Map<string, string>();
  const writes: string[] = [];
  const s = {
    data,
    writes,
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => {
      writes.push(k);
      data.set(k, String(v));
    },
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
  return s;
});

/** A window per test, so the listeners of earlier tests' tabs never hear this test's events. */
function freshWindow() {
  const win = Object.assign(new EventTarget(), { localStorage: ls, location: { search: "" } });
  (globalThis as { window?: unknown }).window = win;
  return win;
}

const STORAGE_KEY = "atlas-proposal-engine";
const SAMPLE_KEY = "stratovell-sample-workspace";

/** A tab loading now: a fresh module instance of the store, which reads the saved workspace as it loads. */
async function tab() {
  vi.resetModules();
  return import("@/store/useStore");
}
type Tab = Awaited<ReturnType<typeof tab>>;

const saved = (key = STORAGE_KEY) => JSON.parse(ls.getItem(key)!) as { state: ReturnType<Tab["useAtlasStore"]["getState"]>; version: number };
const holding = (t: Tab, id: string) => t.useAtlasStore.getState().holdings.find((h) => h.id === id)!;
const writesTo = (key = STORAGE_KEY) => ls.writes.filter((k) => k === key).length;
/** What a browser does in every other tab after a save: a `storage` event on the window. */
function storageEvent(win: EventTarget, key: string | null = STORAGE_KEY) {
  win.dispatchEvent(Object.assign(new Event("storage"), { key, storageArea: ls }));
}

let win: ReturnType<typeof freshWindow>;
beforeEach(() => {
  ls.clear();
  ls.writes.length = 0;
  win = freshWindow();
});

describe("the issue's example: an answer in tab B, then an edit in tab A", () => {
  it("keeps both: tab A adopts B's save before its own edit", async () => {
    const a = await tab();
    const b = await tab();
    const before = holding(a, "h_aapl").costBasis;
    // Tab B: the advisor records a cost basis.
    b.useAtlasStore.getState().upsertHolding({ ...holding(b, "h_aapl"), costBasis: 398_765.43 });
    expect(saved().state.holdings.find((h) => h.id === "h_aapl")!.costBasis).toBe(398_765.43);
    // Tab A still shows the copy it loaded with (no event has arrived), then the advisor edits something else there.
    expect(holding(a, "h_aapl").costBasis).toBe(before);
    a.useAtlasStore.getState().setClient({ preferredName: "Fictional edit in tab A" });
    // Both changes are saved, and tab A now shows B's answer.
    expect(saved().state.holdings.find((h) => h.id === "h_aapl")!.costBasis).toBe(398_765.43);
    expect(saved().state.client.preferredName).toBe("Fictional edit in tab A");
    expect(holding(a, "h_aapl").costBasis).toBe(398_765.43);
    expect(a.tabSync.notice()?.kind).toBe("updated");
    // And tab B, on its next edit, keeps A's.
    b.useAtlasStore.getState().upsertHolding({ ...holding(b, "h_aapl"), advisorNotes: "Fictional note in tab B" });
    expect(saved().state.client.preferredName).toBe("Fictional edit in tab A");
    expect(saved().state.holdings.find((h) => h.id === "h_aapl")).toMatchObject({ costBasis: 398_765.43, advisorNotes: "Fictional note in tab B" });
    expect(saved().version).toBe(b.STORE_VERSION);
  });

  it("alternating edits in two tabs lose nothing, and a removed holding stays removed", async () => {
    const a = await tab();
    const b = await tab();
    a.useAtlasStore.getState().setClient({ fullName: "Fictional Okafor Household" });
    b.useAtlasStore.getState().removeHolding("h_msft");
    a.useAtlasStore.getState().upsertHolding({ ...holding(a, "h_vti"), costBasis: 12_345 });
    b.useAtlasStore.getState().setAdvisor({ firmName: "Fictional Firm" });
    // The removed holding isn't brought back by tab A's later edit.
    a.useAtlasStore.getState().setClient({ preferredName: "Okafors" });
    const s = saved().state;
    expect(s.client).toMatchObject({ fullName: "Fictional Okafor Household", preferredName: "Okafors" });
    expect(s.holdings.some((h) => h.id === "h_msft")).toBe(false);
    expect(s.holdings.find((h) => h.id === "h_vti")!.costBasis).toBe(12_345);
    expect(s.advisor.firmName).toBe("Fictional Firm");
    // Each tab shows the same workspace.
    b.syncWithOtherTabs();
    expect(JSON.stringify(a.useAtlasStore.getState().holdings)).toBe(JSON.stringify(b.useAtlasStore.getState().holdings));
  });
});

describe("following another tab's save", () => {
  it("a storage event updates the tab at once, and says so", async () => {
    const a = await tab();
    const b = await tab();
    b.useAtlasStore.getState().setClient({ preferredName: "Saved in tab B" });
    expect(a.useAtlasStore.getState().client.preferredName).not.toBe("Saved in tab B");
    storageEvent(win);
    expect(a.useAtlasStore.getState().client.preferredName).toBe("Saved in tab B");
    expect(a.tabSync.notice()?.kind).toBe("updated");
    expect(a.tabSync.adoptions()).toBe(1);
    expect(a.useAtlasStore.getState().hasHydrated).toBe(true);
  });

  it("adopting writes nothing back, so two tabs never echo each other", async () => {
    const a = await tab();
    const b = await tab();
    b.useAtlasStore.getState().setClient({ preferredName: "Saved in tab B" });
    const text = ls.getItem(STORAGE_KEY);
    const writes = writesTo();
    storageEvent(win);
    storageEvent(win);
    expect(writesTo()).toBe(writes);
    expect(ls.getItem(STORAGE_KEY)).toBe(text);
    expect(a.tabSync.adoptions()).toBe(1); // the second event found nothing new
  });

  it("events for other keys are ignored; the sample's tab and the advisor's tab never adopt each other's save", async () => {
    const advisor = await tab();
    const { openSample } = await import("@/engines/sampleSession");
    expect(openSample(ls)).toEqual({ ok: true });
    const sample = await tab();
    expect(sample.ACTIVE_STORAGE_KEY).toBe(SAMPLE_KEY);
    const advisorText = ls.getItem(STORAGE_KEY);
    sample.useAtlasStore.getState().setClient({ preferredName: "Fictional sample edit" });
    storageEvent(win, SAMPLE_KEY);
    expect(advisor.tabSync.adoptions()).toBe(0);
    advisor.useAtlasStore.getState().setClient({ preferredName: "Advisor's own edit" });
    expect(advisor.tabSync.notice()).toBeNull();
    expect(saved(SAMPLE_KEY).state.client.preferredName).toBe("Fictional sample edit");
    expect(saved().state.client.preferredName).toBe("Advisor's own edit");
    expect(advisorText).not.toBeNull();
  });

  it("a save from an older version is migrated when adopted, then kept", async () => {
    const a = await tab();
    const b = await tab();
    // A tab on an older deployment (v9) saves: no approved versions field yet.
    const { snapshots: _drop, ...older } = b.useAtlasStore.getState();
    void _drop;
    ls.setItem(STORAGE_KEY, JSON.stringify({ state: { ...older, client: { ...older.client, preferredName: "Saved by an older tab" } }, version: 9 }));
    a.useAtlasStore.getState().setAdvisor({ firmName: "Fictional Firm" });
    expect(saved().version).toBe(a.STORE_VERSION);
    expect(saved().state.client.preferredName).toBe("Saved by an older tab");
    expect(saved().state.snapshots).toEqual([]);
    expect(saved().state.advisor.firmName).toBe("Fictional Firm");
  });
});

describe("never write over a save this tab hasn't seen", () => {
  it("a write that would replace another tab's save is refused; the tab adopts it and tells the advisor", async () => {
    const a = await tab();
    const b = await tab();
    b.useAtlasStore.getState().upsertHolding({ ...holding(b, "h_aapl"), costBasis: 398_765.43 });
    const bText = ls.getItem(STORAGE_KEY);
    // A write that doesn't go through an action (so nothing freshens first): the race the guard exists for.
    a.useAtlasStore.setState({ client: { ...a.useAtlasStore.getState().client, preferredName: "Stale write from tab A" } });
    expect(ls.getItem(STORAGE_KEY)).toBe(bText);
    expect(a.tabSync.notice()?.kind).toBe("refused");
    expect(a.useAtlasStore.getState().client.preferredName).not.toBe("Stale write from tab A");
    expect(holding(a, "h_aapl").costBasis).toBe(398_765.43);
    // A later routine update doesn't hide the refusal.
    b.useAtlasStore.getState().setAdvisor({ firmName: "Fictional Firm" });
    storageEvent(win);
    expect(a.tabSync.notice()?.kind).toBe("refused");
    // The next edit in tab A is saved on top of the latest save.
    a.useAtlasStore.getState().setClient({ preferredName: "Made again in tab A" });
    expect(saved().state).toMatchObject({ client: { preferredName: "Made again in tab A" }, advisor: { firmName: "Fictional Firm" } });
    expect(saved().state.holdings.find((h) => h.id === "h_aapl")!.costBasis).toBe(398_765.43);
    a.tabSync.dismiss();
    expect(a.tabSync.notice()).toBeNull();
  });

  it("a save from a newer version is never written over, whether the tab was open or loads after it", async () => {
    const a = await tab();
    const newerText = JSON.stringify({ state: { ...a.useAtlasStore.getState(), client: { ...a.useAtlasStore.getState().client, preferredName: "Saved by a newer version" } }, version: a.STORE_VERSION + 1 });
    ls.setItem(STORAGE_KEY, newerText);
    a.useAtlasStore.getState().setClient({ preferredName: "Edit in the older tab" });
    expect(ls.getItem(STORAGE_KEY)).toBe(newerText);
    expect(a.tabSync.notice()).toMatchObject({ kind: "newer", version: a.STORE_VERSION + 1 });
    storageEvent(win);
    expect(ls.getItem(STORAGE_KEY)).toBe(newerText);
    expect(a.syncWithOtherTabs()).toBe(false);
    // A tab loading now on this (older) version doesn't label the newer workspace v11 and save it.
    const c = await tab();
    c.useAtlasStore.getState().setClient({ preferredName: "Edit in a newly loaded older tab" });
    expect(ls.getItem(STORAGE_KEY)).toBe(newerText);
    expect(c.tabSync.notice()?.kind).toBe("newer");
  });
});

describe("unchanged behavior", () => {
  it("a first visit still saves the seeded workspace as it loads; one tab alone never sees a notice", async () => {
    const a = await tab();
    expect(ls.getItem(STORAGE_KEY)).not.toBeNull();
    expect(saved().version).toBe(a.STORE_VERSION);
    a.useAtlasStore.getState().setClient({ preferredName: "One tab" });
    a.useAtlasStore.getState().upsertHolding({ ...holding(a, "h_aapl"), costBasis: 1_000 });
    storageEvent(win); // a browser never sends a tab its own save, but if it did, nothing changes
    expect(a.tabSync.notice()).toBeNull();
    expect(a.tabSync.adoptions()).toBe(0);
  });

  it("a tab that reloads reads everything saved by the other tab", async () => {
    const a = await tab();
    a.useAtlasStore.getState().setClient({ preferredName: "Saved before the reload" });
    const again = await tab();
    expect(again.useAtlasStore.getState().client.preferredName).toBe("Saved before the reload");
  });

  it("restoring a backup in tab A is its own save; tab B's next edit keeps the restored workspace", async () => {
    const backup = await import("@/engines/workspaceBackup");
    const { DISCLOSURE_LIBRARY } = await import("@/domain/disclosureLibrary");
    const ids = { disclosureIds: DISCLOSURE_LIBRARY.map((d) => d.id) };
    const a = await tab();
    const b = await tab();
    a.useAtlasStore.getState().setClient({ fullName: "Fictional Backup Household" });
    const exported = backup.exportBackup(a.useAtlasStore.getState(), new Date("2026-12-06T12:00:00Z"), ids);
    if (!exported.ok) throw new Error(exported.errors.join("; "));
    const parsed = backup.parseBackup(exported.text, ids);
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    a.useAtlasStore.getState().startNewClient();
    expect(saved().state.client.fullName).not.toBe("Fictional Backup Household");
    const r = await a.useAtlasStore.getState().restoreWorkspace(backup.restoredState(parsed.backup, { advisor: a.useAtlasStore.getState().advisor, disclosures: DISCLOSURE_LIBRARY }, { replaceFirm: false }));
    expect(r).toEqual({ ok: true });
    expect(a.tabSync.notice()).toBeNull(); // restore's own write isn't mistaken for another tab's
    expect(saved().state.client.fullName).toBe("Fictional Backup Household");
    b.useAtlasStore.getState().setAdvisor({ firmName: "Fictional Firm" });
    expect(saved().state.client.fullName).toBe("Fictional Backup Household");
    expect(saved().state.advisor.firmName).toBe("Fictional Firm");
  });
});

describe("the guard itself", () => {
  it("reads the saved version from the end of the text, and falls back to parsing", () => {
    expect(savedVersionOf(JSON.stringify({ state: { a: { version: 99 } }, version: 11 }))).toBe(11);
    expect(savedVersionOf('{"version": 12, "state": {}}')).toBe(12);
    expect(savedVersionOf("not json")).toBeNull();
    expect(savedVersionOf(JSON.stringify({ state: {} }))).toBeNull();
  });

  it("a write the browser refuses (storage full) leaves this tab's record of the save unchanged", () => {
    const data = new Map<string, string>([["k", JSON.stringify({ state: { n: 1 }, version: 1 })]]);
    let full = false;
    const area = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (full) throw new Error("QuotaExceededError");
        data.set(k, v);
      },
      removeItem: (k: string) => void data.delete(k),
    };
    const sync = createTabSync<{ n: number }>({ key: "k", version: 1, area: () => area });
    sync.storage.getItem("k");
    full = true;
    expect(() => sync.storage.setItem("k", { state: { n: 2 }, version: 1 })).toThrow("QuotaExceededError");
    full = false;
    sync.storage.setItem("k", { state: { n: 3 }, version: 1 });
    expect(JSON.parse(data.get("k")!).state.n).toBe(3);
    expect(sync.notice()).toBeNull();
  });
});

describe("re-derived portfolio checks don't echo between tabs (found by the two-tab browser sweep)", () => {
  /** What Portfolio checks does on every render with new holdings: derive the checks again (new ids, new time). */
  async function derive(t: Tab) {
    const { generateInsights } = await import("@/engines/insightEngine");
    const { normalizeHoldings } = await import("@/engines/normalizationEngine");
    const s = t.useAtlasStore.getState();
    return generateInsights({ holdings: normalizeHoldings(s.holdings, s.fxRates, s.client.proposalOutputCurrency), reportingCurrency: s.client.proposalOutputCurrency });
  }

  it("the same checks derived again aren't saved again; a changed check is", async () => {
    const a = await tab();
    a.useAtlasStore.getState().setInsights(await derive(a));
    const text = ls.getItem(STORAGE_KEY);
    const writes = writesTo();
    await new Promise((r) => setTimeout(r, 5)); // a later derivation time
    const again = await derive(a);
    expect(again[0].id).not.toBe(a.useAtlasStore.getState().insights[0].id);
    a.useAtlasStore.getState().setInsights(again);
    expect(writesTo()).toBe(writes);
    expect(ls.getItem(STORAGE_KEY)).toBe(text);
    // A real change to a holding changes a check, and that is saved.
    a.useAtlasStore.getState().upsertHolding({ ...holding(a, "h_aapl"), nativeMarketValue: 9_999_999 });
    const changed = await derive(a);
    a.useAtlasStore.getState().setInsights(changed);
    expect(saved().state.insights.map((i) => i.title)).toEqual(changed.map((i) => i.title));
  });

  it("two tabs showing the checks settle after one save each way, with no alert", async () => {
    const a = await tab();
    const b = await tab();
    a.useAtlasStore.getState().setInsights(await derive(a));
    storageEvent(win);
    b.useAtlasStore.getState().setInsights(await derive(b));
    const settled = writesTo();
    // Each tab hears the other and derives again, as the page does after every adoption: nothing more is saved.
    for (let i = 0; i < 3; i++) {
      storageEvent(win);
      a.useAtlasStore.getState().setInsights(await derive(a));
      b.useAtlasStore.getState().setInsights(await derive(b));
    }
    expect(writesTo()).toBe(settled);
    expect(a.tabSync.notice()?.kind ?? null).not.toBe("refused");
    expect(b.tabSync.notice()?.kind ?? null).not.toBe("refused");
  });

  it("a refused background save of derived data is reported as a routine update, not a lost change", () => {
    const data = new Map<string, string>([["k", JSON.stringify({ state: { n: 1 }, version: 1 })]]);
    const area = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
    const sync = createTabSync<{ n: number }>({ key: "k", version: 1, area: () => area });
    let rehydrated = 0;
    sync.connect(() => {
      rehydrated += 1;
      sync.storage.getItem("k");
    });
    sync.storage.getItem("k");
    data.set("k", JSON.stringify({ state: { n: 2 }, version: 1 })); // another tab
    sync.inBackground(() => sync.storage.setItem("k", { state: { n: 9 }, version: 1 }));
    expect(JSON.parse(data.get("k")!).state.n).toBe(2);
    expect(rehydrated).toBe(1);
    expect(sync.notice()?.kind).toBe("updated");
    // The same refusal of an advisor's own change is an alert.
    data.set("k", JSON.stringify({ state: { n: 3 }, version: 1 }));
    sync.storage.setItem("k", { state: { n: 9 }, version: 1 });
    expect(JSON.parse(data.get("k")!).state.n).toBe(3);
    expect(sync.notice()?.kind).toBe("refused");
  });
});

// The review of 0a074fe: the check and the write are one coordinated operation per workspace, and backup restore and its
// rollback go through it. A stand-in for the browser's Web Locks makes the order of every grant explicit, so overlapping
// saves from two tabs are reproduced exactly rather than by timing.
describe("one coordinated write per workspace (the review of 0a074fe)", () => {
  /** navigator.locks for one origin: one exclusive lock per name, each request waiting until the test grants it. */
  function manualLocks() {
    const queue: { name: string; run: () => unknown; resolve: (v: unknown) => void; reject: (e: unknown) => void }[] = [];
    const names: string[] = [];
    return {
      names,
      waiting: () => queue.length,
      request<T>(name: string, run: () => T | Promise<T>): Promise<T> {
        names.push(name);
        return new Promise<T>((resolve, reject) => queue.push({ name, run, resolve: resolve as (v: unknown) => void, reject }));
      },
      /** Grants the oldest waiting request and runs it to the end before anything else can be granted. */
      grant() {
        const q = queue.shift();
        if (!q) throw new Error("nothing is waiting for the lock");
        try {
          q.resolve(q.run());
        } catch (e) {
          q.reject(e);
        }
      },
      grantAll() {
        while (queue.length) this.grant();
      },
    };
  }
  const withLocks = () => {
    const locks = manualLocks();
    (win as unknown as { navigator: unknown }).navigator = { locks };
    return locks;
  };
  /** Every read and write of the advisor's saved copy, in order. */
  function logStorage() {
    const log: string[] = [];
    const { getItem, setItem } = ls;
    ls.getItem = (k: string) => {
      if (k === STORAGE_KEY) log.push("check");
      return getItem(k);
    };
    ls.setItem = (k: string, v: string) => {
      if (k === STORAGE_KEY) log.push("write");
      setItem(k, v);
    };
    return { log, stop: () => Object.assign(ls, { getItem, setItem }) };
  }
  async function backupOf(t: Tab, fullName: string) {
    const backup = await import("@/engines/workspaceBackup");
    const { DISCLOSURE_LIBRARY } = await import("@/domain/disclosureLibrary");
    const ids = { disclosureIds: DISCLOSURE_LIBRARY.map((d) => d.id) };
    const exported = backup.exportBackup({ ...t.useAtlasStore.getState(), client: { ...t.useAtlasStore.getState().client, fullName } }, new Date("2026-12-06T12:00:00Z"), ids);
    if (!exported.ok) throw new Error(exported.errors.join("; "));
    const parsed = backup.parseBackup(exported.text, ids);
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    return backup.restoredState(parsed.backup, { advisor: t.useAtlasStore.getState().advisor, disclosures: DISCLOSURE_LIBRARY }, { replaceFirm: false });
  }

  it("overlapping saves: both tabs change the workspace before either save lands; the first lands, the second is refused, tells its advisor and keeps the winner", async () => {
    const a = await tab();
    const b = await tab();
    const locks = withLocks();
    const loaded = ls.getItem(STORAGE_KEY);
    // Both tabs make a change on the same saved copy; neither save has landed yet.
    a.useAtlasStore.getState().setClient({ preferredName: "Fictional edit in tab A" });
    b.useAtlasStore.getState().upsertHolding({ ...holding(b, "h_aapl"), costBasis: 398_765.43 });
    expect(locks.waiting()).toBe(2);
    expect(locks.names).toEqual(["stratovell-workspace:atlas-proposal-engine", "stratovell-workspace:atlas-proposal-engine"]);
    expect(ls.getItem(STORAGE_KEY)).toBe(loaded);
    // Tab A's save is granted first: its check and its write happen inside the one grant.
    const io = logStorage();
    locks.grant();
    const winner = ls.getItem(STORAGE_KEY);
    expect(io.log).toEqual(["check", "write", "check"]);
    expect(saved().state.client.preferredName).toBe("Fictional edit in tab A");
    // Tab B's save, made on the copy A replaced, is refused inside its own grant: it never writes.
    io.log.length = 0;
    locks.grant();
    io.stop();
    expect(io.log[0]).toBe("check");
    expect(io.log).not.toContain("write");
    expect(ls.getItem(STORAGE_KEY)).toBe(winner);
    expect(b.tabSync.notice()?.kind).toBe("refused");
    expect(b.useAtlasStore.getState().client.preferredName).toBe("Fictional edit in tab A");
    expect(holding(b, "h_aapl").costBasis).not.toBe(398_765.43);
    // Made again in tab B, the change is saved on top of the winner.
    b.useAtlasStore.getState().upsertHolding({ ...holding(b, "h_aapl"), costBasis: 398_765.43 });
    locks.grantAll();
    expect(saved().state.client.preferredName).toBe("Fictional edit in tab A");
    expect(saved().state.holdings.find((h) => h.id === "h_aapl")!.costBasis).toBe(398_765.43);
  });

  it("a tab that follows another tab's save while its own save is still waiting says its change wasn't saved, and never lands it", async () => {
    const a = await tab();
    const b = await tab();
    const locks = withLocks();
    b.useAtlasStore.getState().setAdvisor({ firmName: "Fictional Firm from tab B" });
    a.useAtlasStore.getState().setClient({ preferredName: "Fictional edit in tab A" });
    locks.grant(); // tab B's save lands
    const winner = ls.getItem(STORAGE_KEY);
    storageEvent(win); // tab A hears it before its own save is granted
    expect(a.tabSync.notice()?.kind).toBe("refused");
    expect(a.useAtlasStore.getState().advisor.firmName).toBe("Fictional Firm from tab B");
    locks.grantAll(); // tab A's discarded save
    expect(ls.getItem(STORAGE_KEY)).toBe(winner);
    expect(saved().state.client.preferredName).not.toBe("Fictional edit in tab A");
  });

  it("each workspace has its own lock: the sample's and the advisor's", async () => {
    const advisor = await tab();
    const { openSample } = await import("@/engines/sampleSession");
    expect(openSample(ls)).toEqual({ ok: true });
    const sample = await tab();
    expect([advisor.tabSync.lockName, sample.tabSync.lockName]).toEqual(["stratovell-workspace:atlas-proposal-engine", "stratovell-workspace:stratovell-sample-workspace"]);
  });

  it("restore over a newer-format save is refused: nothing is written, the advisor is told, and the newer save is kept", async () => {
    const a = await tab();
    const locks = withLocks();
    const next = await backupOf(a, "Fictional Backup Household");
    const newerText = JSON.stringify({ state: { ...a.useAtlasStore.getState(), client: { ...a.useAtlasStore.getState().client, fullName: "Saved by a newer version" } }, version: a.STORE_VERSION + 1 });
    ls.setItem(STORAGE_KEY, newerText);
    const writes = writesTo();
    const pending = a.useAtlasStore.getState().restoreWorkspace(next);
    locks.grantAll();
    const r = await pending;
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("A newer version of Stratovell saved this workspace") });
    expect(ls.getItem(STORAGE_KEY)).toBe(newerText);
    expect(writesTo()).toBe(writes);
    expect(a.tabSync.notice()?.kind).toBe("newer");
    expect(a.useAtlasStore.getState().client.fullName).not.toBe("Fictional Backup Household");
  });

  it("restore after another tab has saved is refused: that save is kept and shown, and the advisor can restore again", async () => {
    const a = await tab();
    const b = await tab();
    const locks = withLocks();
    const next = await backupOf(a, "Fictional Backup Household");
    b.useAtlasStore.getState().setAdvisor({ firmName: "Fictional Firm from tab B" });
    locks.grantAll();
    const winner = ls.getItem(STORAGE_KEY);
    const pending = a.useAtlasStore.getState().restoreWorkspace(next);
    locks.grantAll();
    const r = await pending;
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("Another Stratovell tab saved changes after this tab last loaded them, so the backup wasn't restored") });
    expect(ls.getItem(STORAGE_KEY)).toBe(winner);
    expect(a.useAtlasStore.getState().advisor.firmName).toBe("Fictional Firm from tab B");
    // Now that this tab shows the latest save, restoring again replaces it, as the advisor chose.
    const again = a.useAtlasStore.getState().restoreWorkspace(next);
    locks.grantAll();
    expect(await again).toEqual({ ok: true });
    expect(saved().state.client.fullName).toBe("Fictional Backup Household");
    expect(a.tabSync.notice()?.kind).toBe("updated");
  });

  it("a restore waiting for the lock while another tab's save lands, and this tab adopts it, is refused rather than written over it", async () => {
    const a = await tab();
    const b = await tab();
    const locks = withLocks();
    const next = await backupOf(a, "Fictional Backup Household");
    b.useAtlasStore.getState().setAdvisor({ firmName: "Fictional Firm from tab B" }); // tab B's save holds its place first
    const pending = a.useAtlasStore.getState().restoreWorkspace(next); // the advisor restores in tab A meanwhile
    locks.grant(); // tab B's save lands
    const winner = ls.getItem(STORAGE_KEY);
    storageEvent(win); // tab A hears it and shows it before its restore is granted
    expect(a.useAtlasStore.getState().advisor.firmName).toBe("Fictional Firm from tab B");
    locks.grantAll();
    const r = await pending;
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("so the backup wasn't restored and that save was kept") });
    expect(ls.getItem(STORAGE_KEY)).toBe(winner);
    expect(a.useAtlasStore.getState().client.fullName).not.toBe("Fictional Backup Household");
  });

  it("rollback after another tab has saved keeps that save: the failed restore never writes the old copy over it", async () => {
    const a = await tab();
    const locks = withLocks();
    const next = await backupOf(a, "Fictional Backup Household");
    const savedBefore = ls.getItem(STORAGE_KEY);
    // Applying the restore fails, and meanwhile a writer outside the lock (a tab on an older build) saves.
    const otherText = JSON.stringify({ state: { ...a.useAtlasStore.getState(), client: { ...a.useAtlasStore.getState().client, fullName: "Saved meanwhile by another tab" } }, version: a.STORE_VERSION });
    let fail = true;
    const unsubscribe = a.useAtlasStore.subscribe(() => {
      if (!fail) return;
      fail = false;
      ls.setItem(STORAGE_KEY, otherText);
      throw new Error("Fictional failure applying the restore");
    });
    const pending = a.useAtlasStore.getState().restoreWorkspace(next);
    locks.grantAll();
    const r = await pending;
    unsubscribe();
    locks.grantAll();
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("another Stratovell tab saved changes meanwhile, so that save was kept") });
    expect(ls.getItem(STORAGE_KEY)).toBe(otherText);
    expect(ls.getItem(STORAGE_KEY)).not.toBe(savedBefore);
    expect(a.useAtlasStore.getState().client.fullName).toBe("Saved meanwhile by another tab");
    expect(a.tabSync.notice()?.kind).toBe("refused");
  });

  it("a failed restore with no other save rolls back to the previous copy, inside the same coordinated operation", async () => {
    const a = await tab();
    const locks = withLocks();
    const next = await backupOf(a, "Fictional Backup Household");
    const savedBefore = ls.getItem(STORAGE_KEY);
    const nameBefore = a.useAtlasStore.getState().client.fullName;
    let fail = true;
    const unsubscribe = a.useAtlasStore.subscribe(() => {
      if (!fail) return;
      fail = false;
      throw new Error("Fictional failure applying the restore");
    });
    const pending = a.useAtlasStore.getState().restoreWorkspace(next);
    expect(locks.waiting()).toBe(1);
    locks.grant();
    const r = await pending;
    unsubscribe();
    expect(locks.waiting()).toBe(0); // nothing the restore or its undo set is saved separately
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("Nothing was changed") });
    expect(ls.getItem(STORAGE_KEY)).toBe(savedBefore);
    expect(a.useAtlasStore.getState().client.fullName).toBe(nameBefore);
    expect(a.tabSync.notice()).toBeNull();
  });

  // The review of 38920cc. `reloaded` is a fresh load of the saved copy: what the advisor would see after a reload.
  const agreesAfterReload = async (t: Tab) => {
    const reloaded = await tab();
    expect(reloaded.shownWorkspace()).toBe(t.shownWorkspace());
    return reloaded;
  };

  it("a confirmation is tied to the previewed workspace: an edit in this tab after the preview refuses the restore, writing nothing; confirming again restores", async () => {
    const a = await tab();
    const locks = withLocks();
    const next = await backupOf(a, "Fictional Backup Household");
    const shown = a.shownWorkspace(); // the preview is made
    a.useAtlasStore.getState().setClient({ preferredName: "Fictional edit after the preview" });
    locks.grantAll();
    const edited = ls.getItem(STORAGE_KEY);
    const writes = writesTo();
    const pending = a.useAtlasStore.getState().restoreWorkspace(next, { shown });
    locks.grantAll();
    expect(await pending).toMatchObject({ ok: false, changed: true, error: expect.stringContaining("changed after the restore preview was made, so the backup wasn't restored") });
    expect(writesTo()).toBe(writes);
    expect(ls.getItem(STORAGE_KEY)).toBe(edited);
    expect(a.useAtlasStore.getState().client.preferredName).toBe("Fictional edit after the preview");
    await agreesAfterReload(a);
    // A fresh confirmation, for the workspace now shown, restores.
    const again = a.useAtlasStore.getState().restoreWorkspace(next, { shown: a.shownWorkspace() });
    locks.grantAll();
    expect(await again).toEqual({ ok: true });
    expect(saved().state.client.fullName).toBe("Fictional Backup Household");
    const reloaded = await agreesAfterReload(a);
    expect(reloaded.useAtlasStore.getState().client.fullName).toBe("Fictional Backup Household");
  });

  it("a confirmation is tied to the previewed workspace: another tab's save adopted after the preview refuses the restore and keeps that save", async () => {
    const a = await tab();
    const b = await tab();
    const locks = withLocks();
    const next = await backupOf(a, "Fictional Backup Household");
    const shown = a.shownWorkspace();
    b.useAtlasStore.getState().setAdvisor({ firmName: "Fictional Firm from tab B" });
    locks.grantAll();
    const winner = ls.getItem(STORAGE_KEY);
    storageEvent(win); // tab A follows it: the workspace on screen is no longer the one previewed
    expect(a.useAtlasStore.getState().advisor.firmName).toBe("Fictional Firm from tab B");
    const pending = a.useAtlasStore.getState().restoreWorkspace(next, { shown });
    locks.grantAll();
    expect(await pending).toMatchObject({ ok: false, changed: true });
    expect(ls.getItem(STORAGE_KEY)).toBe(winner);
    await agreesAfterReload(a);
  });

  it("an edit while the restore waits for the lock refuses the restore; the edit's save then lands, and reload shows what the tab shows", async () => {
    const a = await tab();
    const locks = withLocks();
    const next = await backupOf(a, "Fictional Backup Household");
    const shown = a.shownWorkspace();
    const pending = a.useAtlasStore.getState().restoreWorkspace(next, { shown });
    a.useAtlasStore.getState().setClient({ preferredName: "Fictional edit while the restore waits" }); // queued behind it
    expect(locks.waiting()).toBe(2);
    locks.grantAll();
    expect(await pending).toMatchObject({ ok: false, changed: true });
    expect(saved().state.client.preferredName).toBe("Fictional edit while the restore waits");
    expect(saved().state.client.fullName).not.toBe("Fictional Backup Household");
    await agreesAfterReload(a);
  });

  it("Codex's case: a save queued behind a successful restore, made on the pre-restore workspace, is dropped and never overwrites it", async () => {
    const a = await tab();
    const locks = withLocks();
    const next = await backupOf(a, "Fictional Backup Household");
    const pending = a.useAtlasStore.getState().restoreWorkspace(next); // no preview token: nothing refuses it
    a.useAtlasStore.getState().setClient({ preferredName: "Fictional edit on the old workspace" });
    expect(locks.waiting()).toBe(2);
    locks.grant(); // the restore
    expect(await pending).toEqual({ ok: true });
    const restored = ls.getItem(STORAGE_KEY);
    locks.grant(); // the queued save of the pre-restore workspace
    expect(ls.getItem(STORAGE_KEY)).toBe(restored);
    expect(saved().state.client.fullName).toBe("Fictional Backup Household");
    expect(a.useAtlasStore.getState().client.fullName).toBe("Fictional Backup Household");
    expect(a.tabSync.notice()).toBeNull();
    const reloaded = await agreesAfterReload(a);
    expect(reloaded.useAtlasStore.getState().client.fullName).toBe("Fictional Backup Household");
    // The next change is saved on top of the restored workspace.
    a.useAtlasStore.getState().setClient({ preferredName: "Fictional edit after the restore" });
    locks.grantAll();
    expect(saved().state.client).toMatchObject({ fullName: "Fictional Backup Household", preferredName: "Fictional edit after the restore" });
  });

  it("a failed restore rolls back to the workspace as it was when the restore ran, so an edit made while it waited is kept in memory and saved", async () => {
    const a = await tab();
    const locks = withLocks();
    const next = await backupOf(a, "Fictional Backup Household");
    const pending = a.useAtlasStore.getState().restoreWorkspace(next);
    a.useAtlasStore.getState().setClient({ preferredName: "Fictional edit while the restore waits" });
    let fail = true;
    const unsubscribe = a.useAtlasStore.subscribe(() => {
      if (!fail) return;
      fail = false;
      throw new Error("Fictional failure applying the restore");
    });
    locks.grant(); // the restore fails and rolls back
    const r = await pending;
    unsubscribe();
    locks.grantAll(); // the edit's own save
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("Nothing was changed") });
    expect(a.useAtlasStore.getState().client.preferredName).toBe("Fictional edit while the restore waits");
    expect(saved().state.client.preferredName).toBe("Fictional edit while the restore waits");
    await agreesAfterReload(a);
  });

  // The review of d18b736: Start your own engagement leaves the page only after the blank client is saved.
  const flushed = () => new Promise((r) => setTimeout(r, 0));

  it("settled waits for a queued save and reports it written", async () => {
    const a = await tab();
    const locks = withLocks();
    const mark = a.tabSync.mark();
    a.useAtlasStore.getState().setClient({ preferredName: "Fictional edit" });
    let result: unknown = "waiting";
    void a.tabSync.settled(mark).then((r) => (result = r));
    await flushed();
    expect(result).toBe("waiting");
    locks.grantAll();
    await flushed();
    expect(result).toEqual({ ok: true });
  });

  it("Start your own engagement resolves only after the blank client is saved, and a reload shows the blank client", async () => {
    const a = await tab(); // a first visit: nothing was saved when the page loaded
    expect(a.WORKSPACE_SAVED_AT_LOAD).toBe(false);
    const locks = withLocks(); // another tab holds the workspace's lock
    let result: unknown = "waiting";
    void a.startOwnEngagement().then((r) => (result = r));
    await flushed();
    expect(result).toBe("waiting"); // the page doesn't navigate yet
    expect(saved().state.client.fullName).toBe("Jonathan & Helena Blackwell");
    locks.grantAll();
    await flushed();
    expect(result).toEqual({ ok: true });
    expect(saved().state.client.fullName).toBe("");
    const reloaded = await tab();
    expect(reloaded.useAtlasStore.getState().client.fullName).toBe("");
    expect(reloaded.shownWorkspace()).toBe(a.shownWorkspace());
  });

  it("Start your own engagement: a competing save that wins is kept, the blank client isn't saved, and the page is told why", async () => {
    const a = await tab(); // the advisor's Start your own engagement tab
    const b = await tab(); // another Stratovell tab
    const locks = withLocks();
    b.useAtlasStore.getState().setClient({ fullName: "Fictional Okafor Household" }); // its save is queued first
    const pending = a.startOwnEngagement();
    locks.grantAll();
    expect(await pending).toEqual({ ok: false, why: "refused" });
    expect(saved().state.client.fullName).toBe("Fictional Okafor Household");
    expect(a.useAtlasStore.getState().client.fullName).toBe("Fictional Okafor Household");
    expect((await tab()).shownWorkspace()).toBe(a.shownWorkspace());
  });

  it("Start your own engagement: a save adopted while the blank client waits drops it, and that save is kept", async () => {
    const a = await tab();
    const locks = withLocks();
    const pending = a.startOwnEngagement();
    // A tab on an older build writes without the lock; this tab hears it before its save is granted.
    const other = JSON.stringify({ state: { ...a.useAtlasStore.getState(), client: { ...a.useAtlasStore.getState().client, fullName: "Fictional Okafor Household" } }, version: a.STORE_VERSION });
    ls.setItem(STORAGE_KEY, other);
    storageEvent(win);
    locks.grantAll();
    expect(await pending).toEqual({ ok: false, why: "dropped" });
    expect(ls.getItem(STORAGE_KEY)).toBe(other);
    expect(a.useAtlasStore.getState().client.fullName).toBe("Fictional Okafor Household");
  });

  it("Start your own engagement: a write the browser refuses leaves the saved engagement as it was and reports the failure", async () => {
    const a = await tab();
    const locks = withLocks();
    const before = ls.getItem(STORAGE_KEY);
    const { setItem } = ls;
    ls.setItem = (k: string, v: string) => {
      if (k === STORAGE_KEY) throw new Error("Fictional quota exceeded");
      setItem(k, v);
    };
    const pending = a.startOwnEngagement();
    locks.grantAll();
    const r = await pending;
    ls.setItem = setItem;
    expect(r).toEqual({ ok: false, why: "failed", error: "Fictional quota exceeded" });
    expect(ls.getItem(STORAGE_KEY)).toBe(before);
    // With Web Locks too, a later save can't write the blank client over the saved engagement.
    expect(a.useAtlasStore.getState().client.fullName).toBe("Jonathan & Helena Blackwell");
    a.useAtlasStore.getState().setClient({ preferredName: "A later edit" });
    locks.grantAll();
    await new Promise((res) => setTimeout(res, 0));
    expect(saved().state.client.fullName).toBe("Jonathan & Helena Blackwell");
  });

  // Codex's review of 5f31828: without Web Locks the save runs inside startNewClient, and a refused write throws there.
  it("Start your own engagement without Web Locks: a write the browser refuses is reported, never left waiting, and the saved engagement is kept", async () => {
    const a = await tab(); // no navigator.locks: each write runs at once
    expect((win as unknown as { navigator?: { locks?: unknown } }).navigator?.locks).toBeUndefined();
    const before = ls.getItem(STORAGE_KEY);
    expect(saved().state.client.fullName).toBe("Jonathan & Helena Blackwell");
    const marks: { saves: unknown[] }[] = [];
    const mark = a.tabSync.mark.bind(a.tabSync);
    const spy = vi.spyOn(a.tabSync, "mark").mockImplementation(() => {
      const m = mark();
      marks.push(m);
      return m;
    });
    const { setItem } = ls;
    ls.setItem = (k: string, v: string) => {
      if (k === STORAGE_KEY) throw new Error("Fictional quota exceeded");
      setItem(k, v);
    };
    let r: unknown;
    try {
      r = await a.startOwnEngagement(); // resolves: before the fix it rejected and the page stayed on "Saving…"
    } finally {
      ls.setItem = setItem;
      spy.mockRestore();
    }
    expect(r).toEqual({ ok: false, why: "failed", error: "Fictional quota exceeded" });
    expect(ls.getItem(STORAGE_KEY)).toBe(before);
    // The tab shows the saved engagement again, not the blank client it couldn't save.
    expect(a.useAtlasStore.getState().client.fullName).toBe("Jonathan & Helena Blackwell");
    expect(a.tabSync.adoptions()).toBe(0);
    // The tracker is released: a later save isn't collected for the finished action.
    expect(marks).toHaveLength(1);
    const collected = marks[0].saves.length;
    a.useAtlasStore.getState().setClient({ preferredName: "A later edit" });
    expect(marks[0].saves.length).toBe(collected);
    // A reload shows the saved engagement, not the blank client.
    expect((await tab()).useAtlasStore.getState().client.fullName).toBe("Jonathan & Helena Blackwell");
  });

  it("Start your own engagement releases its tracker on success and after a refused save too", async () => {
    for (const run of ["ok", "refused"] as const) {
      ls.clear();
      const a = await tab();
      const b = await tab();
      const locks = withLocks();
      const marks: { saves: unknown[] }[] = [];
      const mark = a.tabSync.mark.bind(a.tabSync);
      const spy = vi.spyOn(a.tabSync, "mark").mockImplementation(() => {
        const m = mark();
        marks.push(m);
        return m;
      });
      if (run === "refused") b.useAtlasStore.getState().setClient({ fullName: "Fictional Okafor Household" });
      const pending = a.startOwnEngagement();
      locks.grantAll();
      expect(await pending).toEqual(run === "ok" ? { ok: true } : { ok: false, why: "refused" });
      spy.mockRestore();
      const collected = marks[0].saves.length;
      a.useAtlasStore.getState().setClient({ preferredName: "A later edit" });
      locks.grantAll();
      expect(marks[0].saves.length).toBe(collected);
      (win as unknown as { navigator: unknown }).navigator = {};
    }
  });

  it("Start your own engagement keeps an engagement saved at load, or saved by another tab after this page loaded", async () => {
    // Saved at load: a returning advisor.
    const first = await tab();
    first.useAtlasStore.getState().setClient({ fullName: "Fictional Okafor Household" });
    const returning = await tab();
    expect(await returning.startOwnEngagement()).toEqual({ ok: false, why: "saved" });
    expect(saved().state.client.fullName).toBe("Fictional Okafor Household");
    // Saved by another tab after this page loaded, before it starts (no storage event delivered yet).
    ls.clear();
    const fresh = await tab();
    expect(fresh.WORKSPACE_SAVED_AT_LOAD).toBe(false);
    const other = await tab();
    other.useAtlasStore.getState().setClient({ fullName: "Fictional Adeyemi Household" });
    expect(await fresh.startOwnEngagement()).toEqual({ ok: false, why: "saved" });
    expect(saved().state.client.fullName).toBe("Fictional Adeyemi Household");
    expect(fresh.useAtlasStore.getState().client.fullName).toBe("Fictional Adeyemi Household");
  });

  it("settled with no save made compares the saved copy with the workspace shown", async () => {
    const a = await tab();
    const shown = () => JSON.stringify({ state: a.useAtlasStore.getState(), version: a.STORE_VERSION });
    expect(await a.tabSync.settled(a.tabSync.mark(), shown)).toEqual({ ok: true });
    ls.setItem(STORAGE_KEY, JSON.stringify({ state: { ...a.useAtlasStore.getState(), client: { ...a.useAtlasStore.getState().client, fullName: "Saved elsewhere" } }, version: a.STORE_VERSION }));
    expect(await a.tabSync.settled(a.tabSync.mark(), shown)).toMatchObject({ ok: false, why: "failed" });
  });

  it("without Web Locks, each write runs at once, as before", async () => {
    const a = await tab();
    a.useAtlasStore.getState().setClient({ preferredName: "Saved at once" });
    expect(saved().state.client.preferredName).toBe("Saved at once");
    const r = await a.useAtlasStore.getState().restoreWorkspace(await backupOf(a, "Fictional Backup Household"));
    expect(r).toEqual({ ok: true });
    expect(saved().state.client.fullName).toBe("Fictional Backup Household");
  });
});
