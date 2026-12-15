import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEngagement, deleteEngagement, deletedMarker, ensureAdopted, isDeletedMarker, keyForEngagement, LEGACY_ENGAGEMENT_ID, TAB_ENGAGEMENT_KEY } from "@/engines/engagements";
import { createTabSync as releasedTabSync } from "./fixtures/releasedTabSync";

// Multiple-client management, tab isolation (docs/roadmap/MULTI_CLIENT_MANAGEMENT.md 4.2 and 4.7). Each "tab" is a fresh
// module instance of the real store sharing one localStorage, as browser tabs on one origin do. Fictional data only.

const ls = vi.hoisted(() => {
  const data = new Map<string, string>();
  const writes: string[] = [];
  return {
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
});

function session() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => (data.has(k) ? data.get(k)! : null), setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}

/** Exclusive locks granted at once, in order (enough to coordinate the registry operations). */
function locks() {
  const tails = new Map<string, Promise<unknown>>();
  return {
    request<T>(name: string, cb: () => T | Promise<T>): Promise<T> {
      const run = (tails.get(name) ?? Promise.resolve()).then(cb);
      tails.set(name, run.catch(() => undefined));
      return run;
    },
  };
}

let win: EventTarget & { localStorage: typeof ls; sessionStorage: ReturnType<typeof session>; location: { search: string }; navigator?: unknown };
/** A tab loading `search` now, in its own browsing session (sessionStorage), unless `sameTab` reuses one. */
async function tab(search = "", sameTab?: ReturnType<typeof session>) {
  win = Object.assign(new EventTarget(), { localStorage: ls, sessionStorage: sameTab ?? session(), location: { search } });
  (globalThis as { window?: unknown }).window = win;
  vi.resetModules();
  return import("@/store/useStore");
}

const LEGACY = "atlas-proposal-engine";
const ws = (clientId: string, name: string) => JSON.stringify({ state: { client: { id: clientId, fullName: name, householdName: name }, accounts: [], holdings: [] }, version: 11 });
const registryDeps = () => ({ storage: ls, locks: locks(), now: () => new Date("2026-12-14T10:00:00Z") });

beforeEach(() => {
  ls.clear();
  ls.writes.length = 0;
});

/** The advisor's existing workspace (from the sample seed) plus two engagements created after the update. */
async function household() {
  const seeded = await tab();
  seeded.useAtlasStore.getState().setClient({ preferredName: "Okafor (fictional)" });
  const okaforId = seeded.useAtlasStore.getState().client.id;
  ensureAdopted(ls, new Date("2026-12-14T09:00:00Z"));
  const reyes = await createEngagement(registryDeps(), { workspaceText: ws("cli_reyes", "Reyes"), clientId: "cli_reyes" });
  const lin = await createEngagement(registryDeps(), { workspaceText: ws("cli_lin", "Lin"), clientId: "cli_lin" });
  if (!reyes.ok || !lin.ok) throw new Error("setup");
  return { okaforId, reyes: reyes.entry, lin: lin.entry };
}

describe("each tab works on the engagement it loaded", () => {
  it("binds the engagement in the address, and an edit there leaves every other client's key byte-identical", async () => {
    const { reyes, lin } = await household();
    const okafor = ls.getItem(LEGACY);
    const lin0 = ls.getItem(lin.key);
    const t = await tab(`?e=${reyes.id}`);
    expect(t.ACTIVE_STORAGE_KEY).toBe(reyes.key);
    expect(t.ACTIVE_ENGAGEMENT_ID).toBe(reyes.id);
    expect(t.useAtlasStore.getState().client.id).toBe("cli_reyes");
    t.useAtlasStore.getState().setClient({ preferredName: "Reyes (fictional edit)" });
    expect(JSON.parse(ls.getItem(reyes.key)!).state.client.preferredName).toBe("Reyes (fictional edit)");
    expect(ls.getItem(LEGACY)).toBe(okafor);
    expect(ls.getItem(lin.key)).toBe(lin0);
  });

  it("keeps two tabs on two clients apart", async () => {
    const { reyes, lin } = await household();
    const a = await tab(`?e=${reyes.id}`);
    const b = await tab(`?e=${lin.id}`);
    a.useAtlasStore.getState().setClient({ preferredName: "A" });
    b.useAtlasStore.getState().setClient({ preferredName: "B" });
    a.useAtlasStore.getState().setClient({ notes: "A again" } as never);
    expect(JSON.parse(ls.getItem(reyes.key)!).state.client).toMatchObject({ id: "cli_reyes", preferredName: "A" });
    expect(JSON.parse(ls.getItem(lin.key)!).state.client).toMatchObject({ id: "cli_lin", preferredName: "B" });
  });

  it("lands a save queued before switching client in the client it was made for", async () => {
    const { reyes, lin } = await household();
    const held: (() => void)[] = [];
    const sameTab = session();
    const a = await tab(`?e=${reyes.id}`, sameTab);
    // Hold the save: this tab's lock isn't granted until after the switch.
    (win as { navigator?: unknown }).navigator = { locks: { request: <T,>(_n: string, cb: () => T) => new Promise<T>((r) => held.push(() => r(cb()))) } };
    a.useAtlasStore.getState().setClient({ preferredName: "Made on Reyes" });
    // The advisor switches client in the same tab: a full page load bound to Lin (which saves its own hydrated copy).
    const b = await tab(`?e=${lin.id}`, sameTab);
    expect(b.useAtlasStore.getState().client.id).toBe("cli_lin");
    const lin0 = ls.getItem(lin.key);
    held.forEach((go) => go());
    await Promise.resolve();
    expect(JSON.parse(ls.getItem(reyes.key)!).state.client.preferredName).toBe("Made on Reyes");
    expect(ls.getItem(lin.key)).toBe(lin0);
    expect(sameTab.getItem(TAB_ENGAGEMENT_KEY)).toBe(lin.id);
  });
});

describe("approved versions stay with the client they were approved for", () => {
  it("another client's tab never sees, rewrites or restores over a client's approved versions", async () => {
    const seeded = await tab();
    seeded.useAtlasStore.getState().setClient({ preferredName: "Okafor (fictional)" });
    ensureAdopted(ls, new Date("2026-12-14T09:00:00Z"));
    const approved = JSON.stringify({ state: { client: { id: "cli_reyes", fullName: "Reyes", householdName: "Reyes" }, accounts: [], holdings: [], snapshots: [{ id: "ver_reyes_1", approvedAt: "2026-12-13T10:00:00Z" }] }, version: 11 });
    const reyes = await createEngagement(registryDeps(), { workspaceText: approved, clientId: "cli_reyes" });
    const lin = await createEngagement(registryDeps(), { workspaceText: ws("cli_lin", "Lin"), clientId: "cli_lin" });
    if (!reyes.ok || !lin.ok) throw new Error("setup");
    const reyesText = ls.getItem(reyes.entry.key);
    const b = await tab(`?e=${lin.entry.id}`);
    expect(b.useAtlasStore.getState().snapshots ?? []).toEqual([]);
    b.useAtlasStore.getState().setClient({ preferredName: "Lin edit" });
    const current = b.useAtlasStore.getState();
    const reyesBackup = { ...current, client: { ...current.client, id: "cli_reyes", fullName: "Reyes", householdName: "Reyes" }, snapshots: [] };
    expect(await b.useAtlasStore.getState().restoreWorkspace(reyesBackup as never)).toMatchObject({ ok: false });
    expect(ls.getItem(reyes.entry.key)).toBe(reyesText);
    const a = await tab(`?e=${reyes.entry.id}`);
    expect(a.useAtlasStore.getState().snapshots.map((v: { id: string }) => v.id)).toEqual(["ver_reyes_1"]);
  });
});

describe("a deleted or missing engagement is never written again", () => {
  it("a tab named for an engagement that isn't in this browser saves nothing, and never seeds its key", async () => {
    await household();
    const t = await tab("?e=eng_zzzzzzzzzzzzzzzz");
    t.useAtlasStore.getState().setClient({ preferredName: "should not be saved" });
    expect(ls.getItem(keyForEngagement("eng_zzzzzzzzzzzzzzzz"))).toBeNull();
    expect(t.ENGAGEMENT_BINDING).toMatchObject({ status: "missing" });
    expect(t.tabSync.notice()?.kind).toBe("deleted");
  });

  it("a tab open on a client deleted in another tab refuses its next save and shows why", async () => {
    const { reyes } = await household();
    const t = await tab(`?e=${reyes.id}`);
    const lockless = registryDeps();
    expect((await deleteEngagement(lockless, reyes.id, { blockers: [] })).ok).toBe(true);
    const mark = t.tabSync.mark();
    t.useAtlasStore.getState().setClient({ preferredName: "Reyes, written back?" });
    expect(await t.tabSync.settled(mark)).toMatchObject({ ok: false, why: "deleted" });
    expect(isDeletedMarker(ls.getItem(reyes.key))).toBe(true);
    expect(t.tabSync.notice()?.kind).toBe("deleted");
  });

  it("a reloaded tab of a deleted engagement shows it deleted and writes nothing", async () => {
    const { reyes } = await household();
    const sameTab = session();
    await tab(`?e=${reyes.id}`, sameTab);
    await deleteEngagement(registryDeps(), reyes.id, { blockers: [] });
    const marker = ls.getItem(reyes.key);
    const t = await tab("", sameTab);
    expect(t.ENGAGEMENT_BINDING).toMatchObject({ engagementId: reyes.id, status: "deleted" });
    t.useAtlasStore.getState().setClient({ preferredName: "no" });
    expect(ls.getItem(reyes.key)).toBe(marker);
  });

  it("an older build's tab still showing engagement #1 can't write the deleted client back", async () => {
    await household();
    // The released build's tab sync, on the only key it knows, having loaded the client before the deletion.
    const old = releasedTabSync<Record<string, unknown>>({ key: LEGACY, version: 11, area: () => ls });
    const loaded = old.storage.getItem(LEGACY) as { state: Record<string, unknown> };
    expect(loaded.state).toBeTruthy();
    expect((await deleteEngagement(registryDeps(), LEGACY_ENGAGEMENT_ID, { blockers: [] })).ok).toBe(true);
    const mark = old.mark();
    old.storage.setItem(LEGACY, { state: loaded.state, version: 11 });
    expect(await old.settled(mark)).toMatchObject({ ok: false, why: "newer" });
    expect(isDeletedMarker(ls.getItem(LEGACY))).toBe(true);
    // And on a fresh load the older build never seeds over the marker either.
    const fresh = releasedTabSync<Record<string, unknown>>({ key: LEGACY, version: 11, area: () => ls });
    fresh.storage.getItem(LEGACY);
    const m2 = fresh.mark();
    fresh.storage.setItem(LEGACY, { state: { client: { id: "cli_blank" } }, version: 11 });
    expect(await fresh.settled(m2)).toMatchObject({ ok: false, why: "newer" });
    expect(ls.getItem(LEGACY)).toBe(deletedMarker(LEGACY_ENGAGEMENT_ID, "2026-12-14T10:00:00.000Z"));
  });
});

describe("migration and today's behaviour", () => {
  it("adopts the existing workspace on first load without rewriting it, and keeps it as this tab's workspace", async () => {
    const seeded = await tab();
    seeded.useAtlasStore.getState().setClient({ preferredName: "Before the update" });
    const text = ls.getItem(LEGACY);
    ls.removeItem("stratovell-engagements");
    const t = await tab();
    expect(ls.getItem(LEGACY)).toBe(text);
    expect(t.ACTIVE_STORAGE_KEY).toBe(LEGACY);
    expect(t.ACTIVE_ENGAGEMENT_ID).toBe(LEGACY_ENGAGEMENT_ID);
    expect(JSON.parse(ls.getItem("stratovell-engagements")!).entries).toHaveLength(1);
  });

  it("keeps the first visit as today: no engagements, the advisor's workspace key", async () => {
    const t = await tab();
    expect(t.ENGAGEMENT_BINDING).toEqual({ kind: "legacy", key: LEGACY });
    expect(t.ACTIVE_ENGAGEMENT_ID).toBeNull();
  });
});

describe("restoring inside an engagement never brings in another client (section 4.5)", () => {
  it("refuses a backup of a different client in an engagement tab, changing nothing, and still restores the same client", async () => {
    const { reyes } = await household();
    const t = await tab(`?e=${reyes.id}`);
    const before = ls.getItem(reyes.key);
    const current = t.useAtlasStore.getState();
    const other = { ...current, client: { ...current.client, id: "cli_lin", fullName: "Lin" } };
    const refused = await t.useAtlasStore.getState().restoreWorkspace(other as never);
    expect(refused).toMatchObject({ ok: false });
    expect(!refused.ok && refused.error).toMatch(/another client/);
    expect(ls.getItem(reyes.key)).toBe(before);
    expect(t.useAtlasStore.getState().client.id).toBe("cli_reyes");
    const same = { ...current, client: { ...current.client, fullName: "Reyes (restored)" } };
    expect(await t.useAtlasStore.getState().restoreWorkspace(same as never)).toEqual({ ok: true });
    expect(JSON.parse(ls.getItem(reyes.key)!).state.client.fullName).toBe("Reyes (restored)");
  });

  it("keeps one client identity per engagement: starting over or loading a document resets this client, never another", async () => {
    const { reyes } = await household();
    const t = await tab(`?e=${reyes.id}`);
    t.useAtlasStore.getState().startNewClient();
    expect(t.useAtlasStore.getState().client.id).toBe("cli_reyes");
    t.useAtlasStore.getState().loadImportedEngagement({ clientName: "Someone else (fictional)", accounts: [], holdings: [] } as never);
    expect(t.useAtlasStore.getState().client.id).toBe("cli_reyes");
    await new Promise((r) => setTimeout(r, 0));
    expect(JSON.parse(ls.getItem(reyes.key)!).state.client.id).toBe("cli_reyes");
  });

  it("engagement #1 refuses another client's backup too, keeping its client and data, and still restores its own client", async () => {
    const seeded = await tab();
    seeded.useAtlasStore.getState().setClient({ preferredName: "Before the update" });
    ensureAdopted(ls, new Date("2026-12-14T09:00:00Z"));
    const t = await tab();
    expect(t.ACTIVE_ENGAGEMENT_ID).toBe(LEGACY_ENGAGEMENT_ID);
    const before = ls.getItem(LEGACY);
    const registryBefore = ls.getItem("stratovell-engagements");
    const current = t.useAtlasStore.getState();
    const ownId = current.client.id;
    const other = { ...current, client: { ...current.client, id: "cli_halvorsen", fullName: "Halvorsen (fictional)", householdName: "Halvorsen (fictional)" } };
    const refused = await t.useAtlasStore.getState().restoreWorkspace(other as never);
    expect(!refused.ok && refused.error).toMatch(/another client's \(Halvorsen \(fictional\)\)/);
    expect(!refused.ok && refused.error).toMatch(/clients list as a new client/);
    expect(ls.getItem(LEGACY)).toBe(before);
    expect(ls.getItem("stratovell-engagements")).toBe(registryBefore);
    expect(t.useAtlasStore.getState().client.id).toBe(ownId);
    const same = { ...current, client: { ...current.client, preferredName: "Restored (fictional)" } };
    expect(await t.useAtlasStore.getState().restoreWorkspace(same as never)).toEqual({ ok: true });
    const saved = JSON.parse(ls.getItem(LEGACY)!).state.client;
    expect(saved.id).toBe(ownId);
    expect(saved.preferredName).toBe("Restored (fictional)");
    const entry = JSON.parse(ls.getItem("stratovell-engagements")!).entries.find((e: { id: string }) => e.id === LEGACY_ENGAGEMENT_ID);
    expect(entry.clientId).toBe(ownId);
  });

  it("before the clients list exists, a first-visit tab still restores any backup, as released", async () => {
    const first = await tab();
    expect(first.ACTIVE_ENGAGEMENT_ID).toBeNull();
    first.useAtlasStore.getState().setClient({ preferredName: "First visit (fictional)" });
    const current = first.useAtlasStore.getState();
    const other = { ...current, client: { ...current.client, id: "cli_halvorsen", fullName: "Halvorsen (fictional)" } };
    expect(await first.useAtlasStore.getState().restoreWorkspace(other as never)).toEqual({ ok: true });
    expect(JSON.parse(ls.getItem(LEGACY)!).state.client.id).toBe("cli_halvorsen");
  });

  it("a first-visit tab still open after another tab adopts its workspace as engagement #1 can't put another client there", async () => {
    // Codex's review of 90c55bf: the binding is decided once, so the first-visit tab keeps a null engagement.
    const first = await tab();
    expect(first.ACTIVE_ENGAGEMENT_ID).toBeNull();
    first.useAtlasStore.getState().setClient({ preferredName: "Adeyemi (fictional)" });
    const ownId = first.useAtlasStore.getState().client.id;
    // Another tab opens the clients list: the workspace is adopted as engagement #1, and Reyes gets an engagement.
    ensureAdopted(ls, new Date("2026-12-14T09:00:00Z"));
    const reyes = await createEngagement(registryDeps(), { workspaceText: ws("cli_reyes", "Reyes"), clientId: "cli_reyes" });
    if (!reyes.ok) throw new Error("setup");
    const before = ls.getItem(LEGACY);
    const registryBefore = ls.getItem("stratovell-engagements");
    const current = first.useAtlasStore.getState();
    const halvorsen = { ...current, client: { ...current.client, id: "cli_halvorsen", fullName: "Halvorsen (fictional)" } };
    const refused = await first.useAtlasStore.getState().restoreWorkspace(halvorsen as never);
    expect(!refused.ok && refused.error).toMatch(/another client's/);
    const dup = { ...current, client: { ...current.client, id: "cli_reyes", fullName: "Reyes" } };
    const refusedDup = await first.useAtlasStore.getState().restoreWorkspace(dup as never);
    expect(!refusedDup.ok && refusedDup.error).toMatch(/already has its own engagement/);
    expect(ls.getItem(LEGACY)).toBe(before);
    expect(ls.getItem("stratovell-engagements")).toBe(registryBefore);
    expect(ls.getItem(reyes.entry.key)).toBe(ws("cli_reyes", "Reyes"));
    // Its own client still restores, and starting over keeps this engagement's client.
    const same = { ...current, client: { ...current.client, preferredName: "Adeyemi restored (fictional)" } };
    expect(await first.useAtlasStore.getState().restoreWorkspace(same as never)).toEqual({ ok: true });
    first.useAtlasStore.getState().startNewClient();
    expect(first.useAtlasStore.getState().client.id).toBe(ownId);
    expect(first.currentEngagementId()).toBe(LEGACY_ENGAGEMENT_ID);
  });

  it("engagement #1 refuses a backup whose client already has its own engagement, writing nothing anywhere", async () => {
    const { reyes } = await household();
    const t = await tab(`?e=${LEGACY_ENGAGEMENT_ID}`);
    const before = ls.getItem(LEGACY);
    const current = t.useAtlasStore.getState();
    const dup = { ...current, client: { ...current.client, id: "cli_reyes", fullName: "Reyes" } };
    const refused = await t.useAtlasStore.getState().restoreWorkspace(dup as never);
    expect(!refused.ok && refused.error).toMatch(/already has its own engagement/);
    expect(ls.getItem(LEGACY)).toBe(before);
    expect(ls.getItem(reyes.key)).toBe(ws("cli_reyes", "Reyes"));
  });
});
