// Launch blocker (owner, 15 Dec): a saved workspace that can't be read or migrated left every page on "Loading
// workspace…" for ever, and a save whose state was empty loaded the fictional sample and wrote it over the original.
// docs/roadmap/RELEASE_READINESS.md, "Workspace loading failure". Everything here is fictional.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

const KEY = "atlas-proposal-engine";
const V11 = readFileSync(join(__dirname, "fixtures", "workspace-507048f-v11.json"), "utf8");
const snapshot = () => Object.fromEntries(Array.from({ length: storage.length }, (_, i) => storage.key(i)!).map((k) => [k, storage.getItem(k)]));

beforeEach(() => {
  vi.resetModules();
  storage.clear();
});

describe("tabSync: an unreadable save is a loading failure, and nothing is written over it", () => {
  async function sync(raw: string) {
    const { createTabSync } = await import("@/store/tabSync");
    const { checkSavedWorkspace } = await import("@/store/workspaceLoad");
    storage.setItem(KEY, raw);
    // The store's configuration: a Stratovell save must hold its client.
    return createTabSync<{ n: number }>({ key: KEY, version: 13, area: () => storage, check: checkSavedWorkspace });
  }
  const unreadable: Array<[string, string]> = [
    ["text that isn't JSON", '{"state":{"client":'],
    ["a null state", '{"state":null,"version":11}'],
    ["an empty state", '{"state":{},"version":11}'],
    ["a state that isn't an object", '{"state":"oops","version":2}'],
    ["a list instead of a save", "[1,2,3]"],
    ["no version", '{"state":{"client":{"id":"c1"}}}'],
  ];
  it.each(unreadable)("%s fails to load and blocks every write", async (_label, raw) => {
    const t = await sync(raw);
    expect(() => t.storage.getItem(KEY)).toThrow(/couldn't be read/);
    expect(t.loadFailed()).toBe(true);
    const mark = t.mark();
    t.storage.setItem(KEY, { state: { n: 1 }, version: 13 });
    expect(await t.settled(mark)).toMatchObject({ ok: false, why: "failed" });
    t.storage.removeItem(KEY);
    expect(await t.replace('{"state":{"client":{}},"version":13}', () => {}, () => {})).toMatchObject({ ok: false, why: "failed" });
    expect(t.freshen()).toBe(false);
    expect(storage.getItem(KEY)).toBe(raw);
  });
  it("a failure reported by the store (a migration that throws) blocks writes too", async () => {
    const t = await sync(V11);
    expect(t.storage.getItem(KEY)).toMatchObject({ version: 11 });
    t.fail();
    t.storage.setItem(KEY, { state: { n: 1 }, version: 13 });
    expect(storage.getItem(KEY)).toBe(V11);
  });
  it("a readable save still loads and saves", async () => {
    const t = await sync(V11);
    expect(t.storage.getItem(KEY)).toMatchObject({ version: 11 });
    expect(t.loadFailed()).toBe(false);
    t.storage.setItem(KEY, { state: { n: 1 }, version: 13 });
    expect(storage.getItem(KEY)).toBe('{"state":{"n":1},"version":13}');
  });
});

describe("the store: a failed load is reported, never hangs, and never substitutes or overwrites", () => {
  const failing: Array<[string, string]> = [
    ["unparsable text", '{"state":{"client":'],
    ["a migration that throws (v4 recommendation list holding null)", JSON.stringify({ state: { client: { id: "c1" }, recommendations: [null] }, version: 4 })],
    ["a null state (used to load the sample and save it over the original)", '{"state":null,"version":11}'],
    ["an empty state", '{"state":{},"version":11}'],
  ];
  it.each(failing)("%s", async (_label, raw) => {
    storage.setItem(KEY, raw);
    const before = snapshot();
    const { useAtlasStore } = await import("@/store/useStore");
    const load = await import("@/store/workspaceLoad");
    expect(load.workspaceLoadFailure()).toMatchObject({ key: KEY });
    expect(useAtlasStore.getState().hasHydrated).toBe(false);
    // Any action the page runs afterwards writes nothing.
    useAtlasStore.getState().setHasHydrated(true);
    useAtlasStore.getState().setProposalNotes("must not be saved");
    expect(storage.getItem(KEY)).toBe(raw);
    expect(snapshot()[KEY]).toBe(before[KEY]);
  });

  it("a genuine 507048f save (v11) upgrades and loads", async () => {
    storage.setItem(KEY, V11);
    const { useAtlasStore } = await import("@/store/useStore");
    const load = await import("@/store/workspaceLoad");
    expect(load.workspaceLoadFailure()).toBeNull();
    const s = useAtlasStore.getState();
    expect(s.hasHydrated).toBe(true);
    expect(s.client.householdName).toBe("Upgrade Fixture Household (fictional)");
    expect(s.proposal.notes ?? s.proposal).toBeTruthy();
    const saved = JSON.parse(storage.getItem(KEY)!);
    expect(saved.version).toBe(13);
    expect(saved.state.client.householdName).toBe("Upgrade Fixture Household (fictional)");
    expect(saved.state.approvedList).toEqual([]);
    expect(saved.state.classifications).toEqual([]);
  });
});

describe("Download saved data: the browser's original text, byte for byte", () => {
  it("exports every Stratovell key verbatim and nothing else", async () => {
    storage.setItem(KEY, '{"state":{"client":');
    storage.setItem("stratovell-engagements", '{"format":"stratovell-engagements","version":1,"entries":[]}');
    storage.setItem("unrelated-site-key", "x");
    const { savedDataExport } = await import("@/store/workspaceLoad");
    const out = savedDataExport(storage, new Date("2026-12-15T12:00:00Z"));
    expect(out.filename).toBe("stratovell-saved-data-2026-12-15.json");
    const file = JSON.parse(out.text);
    expect(file.format).toBe("stratovell-saved-browser-data");
    expect(file.items).toEqual({ [KEY]: '{"state":{"client":', "stratovell-engagements": '{"format":"stratovell-engagements","version":1,"entries":[]}' });
  });
});

describe("ClientOnly shows the recovery screen instead of waiting for ever", () => {
  it("a failed load is never 'loading', whether or not the store says it hydrated", async () => {
    const { workspaceGate } = await import("@/components/layout/ClientOnly");
    const failure = { key: KEY, detail: "x", at: "2026-12-15T12:00:00.000Z" };
    expect([workspaceGate(false, failure), workspaceGate(true, failure)]).toEqual(["failed", "failed"]);
    expect([workspaceGate(false, null), workspaceGate(true, null)]).toEqual(["loading", "ready"]);
  });
  it("the store's failure reaches the gate, and the screen offers Download saved data and Try again", async () => {
    storage.setItem(KEY, '{"state":null,"version":11}');
    const { useAtlasStore } = await import("@/store/useStore");
    const { workspaceLoadFailure } = await import("@/store/workspaceLoad");
    const { workspaceGate } = await import("@/components/layout/ClientOnly");
    expect(workspaceGate(useAtlasStore.getState().hasHydrated, workspaceLoadFailure())).toBe("failed");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { WorkspaceLoadFailed } = await import("@/components/layout/WorkspaceLoadFailed");
    const html = renderToStaticMarkup(React.createElement(WorkspaceLoadFailed, { failure: workspaceLoadFailure()! }));
    expect(html).toContain("Your saved workspace couldn&#x27;t be opened");
    expect(html).toContain("Download saved data");
    expect(html).toContain("Try again");
    expect(html).toContain("Nothing was changed or deleted");
    expect(html).toContain("sample data was not loaded");
  });
});

describe("the static fallback (when the app can't start at all)", () => {
  async function runFallback(opts: { decided?: string | null; placeholder: boolean }) {
    const vm = await import("node:vm");
    const { LOAD_FALLBACK_SCRIPT, LOAD_FALLBACK_DELAY_MS } = await import("@/app/loadFallbackScript");
    type Node = { tag: string; children: Node[]; textContent: string; onclick?: () => void; id?: string; attrs: Record<string, string>; type?: string; href?: string; download?: string };
    const make = (tag: string): Node & Record<string, unknown> => {
      const n = { tag, children: [] as Node[], textContent: "", attrs: {} as Record<string, string> } as Node & Record<string, unknown>;
      n.setAttribute = (k: string, v: string) => void (n.attrs[k] = v);
      n.appendChild = (c: Node) => void n.children.push(c);
      n.click = () => void (clicked = n);
      n.remove = () => {};
      return n;
    };
    let clicked: Node | null = null;
    const body = make("body");
    const blobs: string[] = [];
    const delays: number[] = [];
    const fixedNow = "2026-12-15T12:00:00.000Z";
    const RealDate = Date;
    class FixedDate extends RealDate {
      constructor(...a: unknown[]) {
        super(...((a.length ? a : [fixedNow]) as [string]));
      }
    }
    const context = {
      document: {
        documentElement: { getAttribute: (k: string) => (k === "data-workspace" ? (opts.decided ?? null) : null) },
        querySelector: (q: string) => (q === "[data-workspace-loading]" && opts.placeholder ? {} : null),
        getElementById: () => null,
        createElement: make,
        body,
      },
      window: { localStorage: storage, location: { reload: () => {} } },
      URL: { createObjectURL: () => "blob:x", revokeObjectURL: () => {} },
      Blob: class {
        constructor(parts: string[]) {
          blobs.push(parts.join(""));
        }
      },
      Date: FixedDate,
      JSON,
      setTimeout: (fn: () => void, ms: number) => {
        delays.push(ms);
        if (ms === LOAD_FALLBACK_DELAY_MS) fn();
      },
    };
    vm.runInNewContext(LOAD_FALLBACK_SCRIPT, context);
    return { body, blobs, delays, clicked: () => clicked, fixedNow };
  }

  it("offers Download saved data and Reload after 15 seconds on a stuck workspace page, with the same file", async () => {
    storage.setItem(KEY, '{"state":{"client":');
    storage.setItem("stratovell-engagements", '{"entries":[]}');
    storage.setItem("other-site", "x");
    const before = snapshot();
    const r = await runFallback({ placeholder: true });
    expect(r.delays[0]).toBe(15_000);
    const box = r.body.children[0];
    expect(box.id).toBe("stratovell-load-fallback");
    const text = JSON.stringify(box.children.map((c) => c.textContent));
    expect(text).toContain("Nothing has been changed or deleted");
    const download = box.children.find((c) => c.textContent === "Download saved data")!;
    expect(box.children.some((c) => c.textContent === "Reload")).toBe(true);
    download.onclick!();
    const { savedDataExport } = await import("@/store/workspaceLoad");
    const expected = savedDataExport(storage, new Date(r.fixedNow));
    expect(r.blobs[0]).toBe(expected.text);
    expect(r.clicked()?.download).toBe(expected.filename);
    expect(snapshot()).toEqual(before);
  });

  it("stays quiet when the app decided (ready or failed) or the page isn't a workspace page", async () => {
    for (const o of [{ decided: "ready", placeholder: true }, { decided: "failed", placeholder: true }, { placeholder: false }]) {
      const r = await runFallback(o);
      expect(r.body.children).toEqual([]);
    }
  });
});

describe("nothing on screen suggests the sample was loaded", () => {
  it("the top bar names no client or advisor until the saved workspace has loaded", async () => {
    storage.setItem(KEY, '{"state":{"client":');
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { Topbar } = await import("@/components/layout/Topbar");
    const html = renderToStaticMarkup(React.createElement(Topbar));
    expect(html).not.toContain("Harrow");
    expect(html).not.toContain("Blackwell");
    expect(html).not.toContain("Whitfield");
    expect(html).not.toMatch(/\d+<\/span> accounts?/);
  });
  it("the clients list says when this browser holds a saved workspace that can't be opened", async () => {
    const { hasUnreadableWorkspace } = await import("@/store/workspaceLoad");
    storage.setItem(KEY, '{"state":{"client":');
    expect(hasUnreadableWorkspace(storage)).toBe(true);
    storage.setItem(KEY, '{"state":null,"version":11}');
    expect(hasUnreadableWorkspace(storage)).toBe(true);
    storage.setItem(KEY, V11);
    expect(hasUnreadableWorkspace(storage)).toBe(false);
    storage.removeItem(KEY);
    expect(hasUnreadableWorkspace(storage)).toBe(false);
    const { deletedMarker } = await import("@/engines/engagements");
    storage.setItem(KEY, deletedMarker("eng_1", "2026-12-15T12:00:00.000Z"));
    expect(hasUnreadableWorkspace(storage)).toBe(false);
  });
});
