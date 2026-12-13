import { describe, expect, it } from "vitest";
import {
  bindTab,
  createEngagement,
  deleteEngagement,
  deletedMarker,
  engagementForClient,
  ensureAdopted,
  isDeletedMarker,
  keyForEngagement,
  LAST_ENGAGEMENT_KEY,
  LEGACY_ENGAGEMENT_ID,
  readOpened,
  readRegistry,
  recordOpened,
  REGISTRY_KEY,
  replaceEngagementWorkspace,
  renameEngagement,
  restoreDestination,
  setArchived,
  TAB_ENGAGEMENT_KEY,
  type RegistryDeps,
} from "@/engines/engagements";
import { savedVersionOf } from "@/store/tabSync";

// Multiple-client management (docs/roadmap/MULTI_CLIENT_MANAGEMENT.md): the engagement registry, the adoption of the
// existing workspace, tab binding, and the lifecycle actions. Fictional households only.

const LEGACY = "atlas-proposal-engine";
const SAMPLE_FLAG = "stratovell-sample-session";

function memory(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
  };
}
type Mem = ReturnType<typeof memory>;

/** Web Locks stand-in: one exclusive lock per name, granted in order; records the names taken. */
function locks() {
  const tails = new Map<string, Promise<unknown>>();
  const taken: string[] = [];
  return {
    taken,
    request<T>(name: string, cb: () => T | Promise<T>): Promise<T> {
      const prev = tails.get(name) ?? Promise.resolve();
      const run = prev.then(() => {
        taken.push(name);
        return cb();
      });
      tails.set(name, run.catch(() => undefined));
      return run;
    },
  };
}

const workspace = (clientId: string, name: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ state: { client: { id: clientId, fullName: name, householdName: name }, accounts: [], holdings: [], ...extra }, version: 11 });

let n = 0;
const deps = (storage: Mem, withLocks = true): RegistryDeps => ({
  storage,
  locks: withLocks ? locks() : null,
  now: () => new Date("2026-12-14T10:00:00Z"),
  newId: () => `eng_${String(++n).padStart(16, "a")}`,
});

describe("adopting the existing workspace (adopt, don't move)", () => {
  it("adopts a v11 workspace as engagement #1 without touching its text", () => {
    const text = workspace("cli_okafor", "Okafor Household");
    const s = memory({ [LEGACY]: text });
    const r = ensureAdopted(s, new Date("2026-12-14T09:00:00Z"));
    expect(r.ok).toBe(true);
    expect(s.getItem(LEGACY)).toBe(text);
    const reg = readRegistry(s);
    expect(reg.ok && reg.registry?.entries).toEqual([
      { id: LEGACY_ENGAGEMENT_ID, key: LEGACY, clientId: "cli_okafor", label: null, createdAt: "2026-12-14T09:00:00.000Z", archivedAt: null, deletedAt: null },
    ]);
  });

  it("is idempotent: a second tab's adoption changes nothing", () => {
    const s = memory({ [LEGACY]: workspace("cli_okafor", "Okafor Household") });
    ensureAdopted(s, new Date("2026-12-14T09:00:00Z"));
    const once = s.getItem(REGISTRY_KEY);
    ensureAdopted(s, new Date("2026-12-14T09:05:00Z"));
    expect(s.getItem(REGISTRY_KEY)).toBe(once);
  });

  it("writes an empty registry for an empty browser, and adopts a workspace saved there later", () => {
    const s = memory();
    ensureAdopted(s, new Date("2026-12-14T09:00:00Z"));
    const reg = readRegistry(s);
    expect(reg.ok && reg.registry?.entries).toEqual([]);
    s.setItem(LEGACY, workspace("cli_new", "First client"));
    ensureAdopted(s, new Date("2026-12-14T09:10:00Z"));
    const after = readRegistry(s);
    expect(after.ok && after.registry?.entries.map((e) => [e.id, e.clientId])).toEqual([[LEGACY_ENGAGEMENT_ID, "cli_new"]]);
  });

  it("never adopts a deleted marker as a client", () => {
    const s = memory({ [LEGACY]: deletedMarker(LEGACY_ENGAGEMENT_ID, "2026-12-14T08:00:00Z") });
    ensureAdopted(s, new Date("2026-12-14T09:00:00Z"));
    const reg = readRegistry(s);
    expect(reg.ok && reg.registry?.entries).toEqual([]);
  });

  it("reports an unreadable registry instead of overwriting it", () => {
    const s = memory({ [REGISTRY_KEY]: "{not json", [LEGACY]: workspace("cli_okafor", "Okafor Household") });
    expect(ensureAdopted(s, new Date()).ok).toBe(false);
    expect(s.getItem(REGISTRY_KEY)).toBe("{not json");
  });
});

describe("the deleted marker", () => {
  it("holds no client data and carries a version every released build refuses to write over", () => {
    const m = deletedMarker("eng_aaaaaaaaaaaaaaab", "2026-12-14T08:00:00Z");
    expect(isDeletedMarker(m)).toBe(true);
    expect(JSON.parse(m).state).toBeNull();
    expect(savedVersionOf(m)!).toBeGreaterThan(11);
    expect(isDeletedMarker(workspace("cli_x", "X"))).toBe(false);
    expect(isDeletedMarker(null)).toBe(false);
  });
});

describe("tab binding: each tab decides its engagement once, at load", () => {
  async function threeClients() {
    const s = memory({ [LEGACY]: workspace("cli_okafor", "Okafor Household") });
    ensureAdopted(s, new Date("2026-12-14T09:00:00Z"));
    const d = deps(s);
    const b = await createEngagement(d, { workspaceText: workspace("cli_reyes", "Reyes"), clientId: "cli_reyes" });
    const c = await createEngagement(d, { workspaceText: workspace("cli_lin", "Lin"), clientId: "cli_lin" });
    if (!b.ok || !c.ok) throw new Error("setup");
    return { s, d, b: b.entry, c: c.entry };
  }

  it("binds the engagement named in the address and remembers it for this tab", async () => {
    const { s, b } = await threeClients();
    const session = memory();
    const bound = bindTab({ storage: s, session, search: `?e=${b.id}` });
    expect(bound).toEqual({ kind: "engagement", engagementId: b.id, key: keyForEngagement(b.id), status: "live" });
    expect(session.getItem(TAB_ENGAGEMENT_KEY)).toBe(b.id);
    expect(s.getItem(LAST_ENGAGEMENT_KEY)).toBe(b.id);
  });

  it("keeps a reloaded tab on its own engagement, whatever another tab opened last", async () => {
    const { s, b, c } = await threeClients();
    const tab1 = memory();
    bindTab({ storage: s, session: tab1, search: `?e=${b.id}` });
    bindTab({ storage: s, session: memory(), search: `?e=${c.id}` });
    expect(bindTab({ storage: s, session: tab1, search: "" })).toMatchObject({ engagementId: b.id });
  });

  it("opens the most recently opened engagement in a new tab", async () => {
    const { s, c } = await threeClients();
    bindTab({ storage: s, session: memory(), search: `?e=${c.id}` });
    expect(bindTab({ storage: s, session: memory(), search: "" })).toMatchObject({ engagementId: c.id, status: "live" });
  });

  it("never falls back to another client when the named engagement is deleted or unknown", async () => {
    const { s, d, b } = await threeClients();
    expect((await deleteEngagement(d, b.id, { blockers: [] })).ok).toBe(true);
    expect(bindTab({ storage: s, session: memory(), search: `?e=${b.id}` })).toEqual({ kind: "engagement", engagementId: b.id, key: keyForEngagement(b.id), status: "deleted" });
    expect(bindTab({ storage: s, session: memory(), search: "?e=eng_zzzzzzzzzzzzzzzz" })).toEqual({
      kind: "engagement",
      engagementId: "eng_zzzzzzzzzzzzzzzz",
      key: keyForEngagement("eng_zzzzzzzzzzzzzzzz"),
      status: "missing",
    });
  });

  it("ignores a malformed engagement ID in the address", async () => {
    const { s } = await threeClients();
    expect(bindTab({ storage: s, session: memory(), search: "?e=../../atlas" })).toMatchObject({ kind: "engagement", status: "live" });
  });

  it("keeps the sample sealed: the sample flag wins over any engagement", async () => {
    const { s, b } = await threeClients();
    s.setItem(SAMPLE_FLAG, "{}");
    expect(bindTab({ storage: s, session: memory(), search: `?e=${b.id}` })).toEqual({ kind: "sample", key: "stratovell-sample-workspace" });
  });

  it("uses the advisor's workspace as today in a browser with no engagements", () => {
    const s = memory();
    ensureAdopted(s, new Date());
    expect(bindTab({ storage: s, session: memory(), search: "" })).toEqual({ kind: "legacy", key: LEGACY });
  });
});

describe("lifecycle actions", () => {
  it("creates an engagement in its own key, read back, and refuses a second engagement for the same client", async () => {
    const s = memory();
    ensureAdopted(s, new Date());
    const d = deps(s);
    const text = workspace("cli_reyes", "Reyes");
    const r = await createEngagement(d, { workspaceText: text, clientId: "cli_reyes" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(s.getItem(keyForEngagement(r.entry.id))).toBe(text);
    const again = await createEngagement(d, { workspaceText: workspace("cli_reyes", "Reyes copy"), clientId: "cli_reyes" });
    expect(again).toMatchObject({ ok: false, code: "client_exists" });
  });

  it("renames and archives without touching the workspace", async () => {
    const s = memory();
    ensureAdopted(s, new Date());
    const d = deps(s);
    const text = workspace("cli_lin", "Lin");
    const r = await createEngagement(d, { workspaceText: text, clientId: "cli_lin" });
    if (!r.ok) throw new Error("setup");
    await renameEngagement(d, r.entry.id, "Lin — trust account review");
    await setArchived(d, r.entry.id, true);
    const reg = readRegistry(s);
    expect(reg.ok && reg.registry?.entries.find((e) => e.id === r.entry.id)).toMatchObject({ label: "Lin — trust account review", archivedAt: "2026-12-14T10:00:00.000Z" });
    await setArchived(d, r.entry.id, false);
    const back = readRegistry(s);
    expect(back.ok && back.registry?.entries.find((e) => e.id === r.entry.id)?.archivedAt).toBeNull();
    expect(s.getItem(keyForEngagement(r.entry.id))).toBe(text);
  });

  it("deletes by leaving the marker and a tombstone; every other client's key is byte-identical", async () => {
    const okafor = workspace("cli_okafor", "Okafor Household");
    const s = memory({ [LEGACY]: okafor });
    ensureAdopted(s, new Date());
    const d = deps(s);
    const b = await createEngagement(d, { workspaceText: workspace("cli_reyes", "Reyes"), clientId: "cli_reyes" });
    const c = await createEngagement(d, { workspaceText: workspace("cli_lin", "Lin"), clientId: "cli_lin" });
    if (!b.ok || !c.ok) throw new Error("setup");
    const linBefore = s.getItem(c.entry.key);
    const r = await deleteEngagement(d, b.entry.id, { blockers: [] });
    expect(r.ok).toBe(true);
    expect(isDeletedMarker(s.getItem(b.entry.key))).toBe(true);
    expect(s.getItem(LEGACY)).toBe(okafor);
    expect(s.getItem(c.entry.key)).toBe(linBefore);
    const reg = readRegistry(s);
    expect(reg.ok && reg.registry?.entries.find((e) => e.id === b.entry.id)?.deletedAt).toBe("2026-12-14T10:00:00.000Z");
    expect(reg.ok && engagementForClient(reg.registry!, "cli_reyes")).toBeNull();
    // Deleting engagement #1 never empties the legacy key either: older builds would write the client back into it.
    expect((await deleteEngagement(d, LEGACY_ENGAGEMENT_ID, { blockers: [] })).ok).toBe(true);
    expect(isDeletedMarker(s.getItem(LEGACY))).toBe(true);
  });

  it("takes the engagement's workspace lock before the registry's", async () => {
    const s = memory();
    ensureAdopted(s, new Date());
    const l = locks();
    const d = { ...deps(s), locks: l };
    const r = await createEngagement(d, { workspaceText: workspace("cli_reyes", "Reyes"), clientId: "cli_reyes" });
    if (!r.ok) throw new Error("setup");
    l.taken.length = 0;
    await deleteEngagement(d, r.entry.id, { blockers: [] });
    expect(l.taken).toEqual([`stratovell-workspace:${r.entry.key}`, "stratovell-engagements"]);
  });

  it("refuses to delete when safety can't be established, changing nothing", async () => {
    const s = memory();
    ensureAdopted(s, new Date());
    const r = await createEngagement(deps(s), { workspaceText: workspace("cli_reyes", "Reyes"), clientId: "cli_reyes" });
    if (!r.ok) throw new Error("setup");
    const before = new Map(s.data);
    expect(await deleteEngagement(deps(s, false), r.entry.id, { blockers: [] })).toMatchObject({ ok: false, code: "no_locks" });
    expect(await deleteEngagement(deps(s), r.entry.id, { blockers: ["A Claude share's Stop sharing wasn't confirmed."] })).toMatchObject({ ok: false, code: "blocked" });
    expect(new Map(s.data)).toEqual(before);
  });

  it("puts the marker back over nothing: a failed marker write restores the workspace", async () => {
    const s = memory();
    ensureAdopted(s, new Date());
    const text = workspace("cli_reyes", "Reyes");
    const r = await createEngagement(deps(s), { workspaceText: text, clientId: "cli_reyes" });
    if (!r.ok) throw new Error("setup");
    const failing = { ...s, setItem: (k: string, v: string) => (k === r.entry.key ? (() => { throw new Error("quota"); })() : s.setItem(k, v)) };
    const out = await deleteEngagement({ ...deps(s), storage: failing }, r.entry.id, { blockers: [] });
    expect(out).toMatchObject({ ok: false, code: "marker_failed" });
    expect(s.getItem(r.entry.key)).toBe(text);
    const reg = readRegistry(s);
    expect(reg.ok && reg.registry?.entries.find((e) => e.id === r.entry.id)?.deletedAt).toBeNull();
  });
});

describe("restore routing: a backup never lands in another client", () => {
  it("restores as new when the client is absent, and offers to replace only the same client", async () => {
    const s = memory({ [LEGACY]: workspace("cli_okafor", "Okafor Household") });
    ensureAdopted(s, new Date());
    const reg = readRegistry(s);
    if (!reg.ok || !reg.registry) throw new Error("setup");
    expect(restoreDestination(reg.registry, "cli_reyes")).toEqual({ kind: "new" });
    expect(restoreDestination(reg.registry, "cli_okafor")).toMatchObject({ kind: "replace", entry: { id: LEGACY_ENGAGEMENT_ID } });
  });
});

describe("the adopted workspace follows its client", () => {
  it("updates engagement #1's client when an older build replaced the client in that workspace", () => {
    const s = memory({ [LEGACY]: workspace("cli_okafor", "Okafor Household") });
    ensureAdopted(s, new Date());
    s.setItem(LEGACY, workspace("cli_lin", "Margaret Lin"));
    expect(ensureAdopted(s, new Date()).ok).toBe(true);
    const reg = readRegistry(s);
    expect(reg.ok && reg.registry?.entries).toEqual([expect.objectContaining({ id: LEGACY_ENGAGEMENT_ID, clientId: "cli_lin" })]);
  });

  it("leaves engagement #1's client alone when another live engagement already holds that client (D4)", async () => {
    const s = memory({ [LEGACY]: workspace("cli_okafor", "Okafor Household") });
    ensureAdopted(s, new Date());
    await createEngagement(deps(s), { workspaceText: workspace("cli_lin", "Margaret Lin"), clientId: "cli_lin" });
    s.setItem(LEGACY, workspace("cli_lin", "Margaret Lin"));
    ensureAdopted(s, new Date());
    const reg = readRegistry(s);
    expect(reg.ok && reg.registry?.entries.find((e) => e.id === LEGACY_ENGAGEMENT_ID)?.clientId).toBe("cli_okafor");
  });
});

describe("when each engagement was last opened", () => {
  it("records the time an engagement is opened, per engagement, and survives an unreadable record", () => {
    const s = memory();
    recordOpened(s, "eng_aaaaaaaaaaaaaaa1", new Date("2026-12-14T09:00:00Z"));
    recordOpened(s, "eng_aaaaaaaaaaaaaaa2", new Date("2026-12-14T10:00:00Z"));
    expect(readOpened(s)).toEqual({ eng_aaaaaaaaaaaaaaa1: "2026-12-14T09:00:00.000Z", eng_aaaaaaaaaaaaaaa2: "2026-12-14T10:00:00.000Z" });
    s.setItem("stratovell-engagement-opened", "{not json");
    expect(readOpened(s)).toEqual({});
    recordOpened(s, "eng_aaaaaaaaaaaaaaa1", new Date("2026-12-14T11:00:00Z"));
    expect(readOpened(s)).toEqual({ eng_aaaaaaaaaaaaaaa1: "2026-12-14T11:00:00.000Z" });
  });
});

describe("replacing an engagement with a backup of the same client", () => {
  async function setup() {
    const s = memory({ [LEGACY]: workspace("cli_okafor", "Okafor Household") });
    ensureAdopted(s, new Date());
    const lin = workspace("cli_lin", "Margaret Lin");
    const r = await createEngagement(deps(s), { workspaceText: lin, clientId: "cli_lin" });
    if (!r.ok) throw new Error("setup");
    return { s, lin, entry: r.entry };
  }

  it("replaces the workspace previewed, under its lock then the registry's, and reads it back", async () => {
    const { s, lin, entry } = await setup();
    const d = deps(s);
    const restored = workspace("cli_lin", "Margaret Lin", { accounts: [{ id: "acc_1" }] });
    const out = await replaceEngagementWorkspace(d, entry.id, { text: restored, shown: lin });
    expect(out).toEqual({ ok: true });
    expect(s.getItem(entry.key)).toBe(restored);
    expect((d.locks as ReturnType<typeof locks>).taken).toEqual([`stratovell-workspace:${entry.key}`, "stratovell-engagements"]);
    expect(s.getItem(LEGACY)).toBe(workspace("cli_okafor", "Okafor Household"));
  });

  it("refuses, changing nothing, when the workspace changed since the preview, the backup is another client's, or there are no Web Locks", async () => {
    const { s, lin, entry } = await setup();
    const before = new Map(s.data);
    expect(await replaceEngagementWorkspace(deps(s), entry.id, { text: workspace("cli_lin", "Margaret Lin"), shown: "something else" })).toMatchObject({ ok: false, code: "changed" });
    expect(await replaceEngagementWorkspace(deps(s), entry.id, { text: workspace("cli_reyes", "Reyes"), shown: lin })).toMatchObject({ ok: false, code: "client_mismatch" });
    expect(await replaceEngagementWorkspace(deps(s, false), entry.id, { text: workspace("cli_lin", "Margaret Lin"), shown: lin })).toMatchObject({ ok: false, code: "no_locks" });
    expect(await replaceEngagementWorkspace(deps(s), entry.id, { text: workspace("cli_lin", "Margaret Lin"), shown: lin, blockers: ["Margaret Lin is shared with Claude."] })).toMatchObject({ ok: false, code: "blocked" });
    expect(new Map(s.data)).toEqual(before);
  });

  it("puts the previous workspace back when the restored one doesn't read back the same", async () => {
    const { s, lin, entry } = await setup();
    const failing = { ...s, setItem: (k: string, v: string) => (k === entry.key && v !== lin ? (() => { throw new Error("quota"); })() : s.setItem(k, v)) };
    const out = await replaceEngagementWorkspace({ ...deps(s), storage: failing }, entry.id, { text: workspace("cli_lin", "Margaret Lin", { accounts: [{ id: "acc_1" }] }), shown: lin });
    expect(out).toMatchObject({ ok: false, code: "write_failed" });
    expect(s.getItem(entry.key)).toBe(lin);
  });

  it("never replaces a deleted engagement", async () => {
    const { s, lin, entry } = await setup();
    await deleteEngagement(deps(s), entry.id, { blockers: [] });
    expect(await replaceEngagementWorkspace(deps(s), entry.id, { text: lin, shown: s.getItem(entry.key)! })).toMatchObject({ ok: false, code: "not_found" });
    expect(isDeletedMarker(s.getItem(entry.key))).toBe(true);
  });
});
