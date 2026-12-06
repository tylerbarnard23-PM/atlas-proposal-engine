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
    const r = a.useAtlasStore.getState().restoreWorkspace(backup.restoredState(parsed.backup, { advisor: a.useAtlasStore.getState().advisor, disclosures: DISCLOSURE_LIBRARY }, { replaceFirm: false }));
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
