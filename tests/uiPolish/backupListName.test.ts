import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// UI polish PR 7 (backlog 4; docs/roadmap/UI_POLISH_PR7_RESPONSIVE_RESTORE.md, C): a client's name in the client list
// travels in its backup. Export writes it as listName only when the client has one, so an unnamed client's backup is
// byte-identical to today's; restore as a new client, over the same client, and from Settings apply it. The format
// identifier, schemaVersion and workspaceVersion are unchanged, and older versions don't accept the field. Fictional
// data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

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

beforeEach(() => {
  vi.resetModules();
  storage.clear();
});

async function load() {
  return {
    ...(await import("@/engines/workspaceBackup")),
    ...(await import("@/engines/engagements")),
    ...(await import("@/store/useStore")),
    ...(await import("@/domain/disclosureLibrary")),
  };
}
type M = Awaited<ReturnType<typeof load>>;
const ids = (m: M) => ({ disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) });
const NOW = new Date("2026-12-24T12:00:00Z");
const NAME = "Okafor review 2027";
const TODAY_KEYS = ["format", "schemaVersion", "workspaceVersion", "exportedAt", "notice", "omitted", "engagement", "firm"];

function okaforState(m: M) {
  m.useAtlasStore.setState({ client: { ...m.useAtlasStore.getState().client, fullName: "Daniel & Priya Okafor (fictional)", householdName: "Okafor Household (fictional)" }, hasHydrated: true });
  return m.useAtlasStore.getState();
}

function memory() {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => (data.has(k) ? data.get(k)! : null), setItem: (k: string, v: string) => void data.set(k, String(v)), removeItem: (k: string) => void data.delete(k) };
}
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
let n = 0;
const deps = (s: ReturnType<typeof memory>) => ({ storage: s, locks: locks(), now: () => NOW, newId: () => `eng_${String(++n).padStart(16, "b")}` });
const workspace = (clientId: string, name: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ state: { client: { id: clientId, fullName: name, householdName: name }, accounts: [], holdings: [], ...extra }, version: 13 });
const entryOf = (m: M, s: ReturnType<typeof memory>, id: string) => {
  const r = m.readRegistry(s);
  return r.ok ? r.registry?.entries.find((e) => e.id === id) : undefined;
};

describe("export", () => {
  it("writes the client's name in the list as listName, trimmed, with the format, schema and workspace version unchanged", async () => {
    const m = await load();
    const r = m.exportBackup(okaforState(m), NOW, { ...ids(m), listName: `  ${NAME}  ` });
    if (!r.ok) throw new Error(r.errors.join(" "));
    const file = JSON.parse(r.text);
    expect(file.listName).toBe(NAME);
    expect([file.format, file.schemaVersion, file.workspaceVersion]).toEqual(["atlas-workspace-backup", 1, 13]);
    const parsed = m.parseBackup(r.text, ids(m));
    expect(parsed.ok && m.backupListName(parsed.backup)).toBe(NAME);
  });

  it("writes nothing new for a client without a name of its own: the file is byte-identical to today's", async () => {
    const m = await load();
    const state = okaforState(m);
    const today = m.exportBackup(state, NOW, ids(m));
    if (!today.ok) throw new Error("export");
    expect(Object.keys(JSON.parse(today.text))).toEqual(TODAY_KEYS);
    for (const listName of [null, undefined, "", "   "]) {
      const r = m.exportBackup(state, NOW, { ...ids(m), listName });
      expect(r.ok && r.text, String(listName)).toBe(today.text);
    }
    const parsed = m.parseBackup(today.text, ids(m));
    expect(parsed.ok && m.backupListName(parsed.backup)).toBeNull();
  });
});

describe("restore checks the name strictly", () => {
  it("refuses a version 13 file whose listName is empty, longer than 120 characters or not text", async () => {
    const m = await load();
    const r = m.exportBackup(okaforState(m), NOW, { ...ids(m), listName: NAME });
    if (!r.ok) throw new Error("export");
    const file = JSON.parse(r.text);
    for (const bad of ["", "x".repeat(121), 42, null]) expect(m.parseBackup(JSON.stringify({ ...file, listName: bad }), ids(m)).ok, String(bad)).toBe(false);
    expect(m.parseBackup(JSON.stringify({ ...file, listName: "x".repeat(120) }), ids(m)).ok).toBe(true);
  });

  it("restores an older version's backup as today, and doesn't accept the field in one", async () => {
    const m = await load();
    const text = readFileSync(join(__dirname, "../fixtures/allocation-d004791/hold-70-25-5.backup.json"), "utf8");
    const parsed = m.parseBackup(text, ids(m));
    expect(parsed.ok).toBe(true);
    expect(parsed.ok && m.backupListName(parsed.backup)).toBeNull();
    expect(m.parseBackup(JSON.stringify({ ...JSON.parse(text), listName: NAME }), ids(m)).ok).toBe(false);
  });

  it("the preview names it, and the restored workspace doesn't hold it (the list does, so no share can carry it)", async () => {
    const m = await load();
    const state = okaforState(m);
    const r = m.exportBackup(state, NOW, { ...ids(m), listName: NAME });
    if (!r.ok) throw new Error("export");
    const parsed = m.parseBackup(r.text, ids(m));
    if (!parsed.ok) throw new Error("parse");
    expect(m.backupPreview(parsed.backup, state, NOW).incoming.listName).toBe(NAME);
    const restored = m.restoredState(parsed.backup, { advisor: state.advisor, disclosures: m.DISCLOSURE_LIBRARY }, { replaceFirm: false });
    expect(JSON.stringify(restored)).not.toContain(NAME);
  });
});

describe("restore applies the name", () => {
  it("over the same client, in the same locked write: the backup's name replaces the current one", async () => {
    const m = await load();
    const s = memory();
    const lin = workspace("cli_lin", "Margaret Lin (fictional)");
    const r = await m.createEngagement(deps(s), { workspaceText: lin, clientId: "cli_lin", label: "Lin (current name)" });
    if (!r.ok) throw new Error("setup");
    const restored = workspace("cli_lin", "Margaret Lin (fictional)", { accounts: [{ id: "acc_1" }] });
    expect(await m.replaceEngagementWorkspace(deps(s), r.entry.id, { text: restored, shown: lin, label: "Lin review 2027" })).toEqual({ ok: true });
    expect(s.getItem(r.entry.key)).toBe(restored);
    expect(entryOf(m, s, r.entry.id)?.label).toBe("Lin review 2027");
  });

  it("over the same client, a backup without a name keeps the current name", async () => {
    const m = await load();
    const s = memory();
    const lin = workspace("cli_lin", "Margaret Lin (fictional)");
    const r = await m.createEngagement(deps(s), { workspaceText: lin, clientId: "cli_lin", label: "Lin (current name)" });
    if (!r.ok) throw new Error("setup");
    const restored = workspace("cli_lin", "Margaret Lin (fictional)", { accounts: [{ id: "acc_1" }] });
    expect(await m.replaceEngagementWorkspace(deps(s), r.entry.id, { text: restored, shown: lin })).toEqual({ ok: true });
    expect(entryOf(m, s, r.entry.id)?.label).toBe("Lin (current name)");
  });

  it("over the same client, if the list can't be saved, the previous workspace is put back and nothing changes", async () => {
    const m = await load();
    const s = memory();
    const lin = workspace("cli_lin", "Margaret Lin (fictional)");
    const r = await m.createEngagement(deps(s), { workspaceText: lin, clientId: "cli_lin", label: "Lin (current name)" });
    if (!r.ok) throw new Error("setup");
    const registryBefore = s.getItem(m.REGISTRY_KEY);
    const failing = { ...s, setItem: (k: string, v: string) => (k === m.REGISTRY_KEY ? (() => { throw new Error("quota"); })() : s.setItem(k, v)) };
    const restored = workspace("cli_lin", "Margaret Lin (fictional)", { accounts: [{ id: "acc_1" }] });
    const out = await m.replaceEngagementWorkspace({ ...deps(s), storage: failing }, r.entry.id, { text: restored, shown: lin, label: "Lin review 2027" });
    expect(out).toMatchObject({ ok: false, code: "registry_write_failed" });
    expect(s.getItem(r.entry.key)).toBe(lin);
    expect(s.getItem(m.REGISTRY_KEY)).toBe(registryBefore);
  });

  it("from Settings: the engagement this tab shows takes the name, and a failure says to rename it from the list", async () => {
    const m = await load();
    const { applyRestoredListName } = await import("@/components/clients/clientsData");
    const s = memory();
    const r = await m.createEngagement(deps(s), { workspaceText: workspace("cli_lin", "Margaret Lin (fictional)"), clientId: "cli_lin" });
    if (!r.ok) throw new Error("setup");
    expect(await applyRestoredListName(deps(s), r.entry.id, "Lin review 2027")).toEqual({ ok: true, note: " Its name in your client list is Lin review 2027." });
    expect(entryOf(m, s, r.entry.id)?.label).toBe("Lin review 2027");
    // Nothing to apply: no name in the backup, or no client list in this browser yet.
    expect(await applyRestoredListName(deps(s), r.entry.id, null)).toEqual({ ok: true, note: "" });
    expect(await applyRestoredListName(deps(s), null, "Lin review 2027")).toEqual({ ok: true, note: "" });
    const failing = { ...s, setItem: (k: string, v: string) => (k === m.REGISTRY_KEY ? (() => { throw new Error("quota"); })() : s.setItem(k, v)) };
    const out = await applyRestoredListName({ ...deps(s), storage: failing }, r.entry.id, "Another name");
    expect(out.ok).toBe(false);
    expect(out.note).toContain("rename it from your client list");
    expect(entryOf(m, s, r.entry.id)?.label).toBe("Lin review 2027");
  });
});
