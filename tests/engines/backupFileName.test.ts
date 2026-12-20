import { beforeEach, describe, expect, it, vi } from "vitest";

// Final usability task 8b: a backup downloads as stratovell-backup-<local date>.json, with no client or household
// name in it. Restore reads the file's text only, never its name, so a file saved under the old name
// (atlas-workspace-backup-<date>.json), or renamed by the advisor, restores exactly as before. Fictional data only.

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
    ...(await import("@/store/useStore")),
    ...(await import("@/domain/disclosureLibrary")),
  };
}
type M = Awaited<ReturnType<typeof load>>;
const ids = (m: M) => ({ disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) });
const file = (name: string, text: string) => ({ name, size: text.length, text: async () => text });

describe("the backup filename", () => {
  it("is stratovell-backup-<local date>.json", async () => {
    const m = await load();
    expect(m.backupFileName(new Date(2026, 9, 22, 9, 0))).toBe("stratovell-backup-2026-10-22.json");
    expect(m.backupFileName(new Date(2026, 11, 31, 23, 59))).toBe("stratovell-backup-2026-12-31.json");
  });

  it("names no client, household or account, whatever the workspace holds", async () => {
    const m = await load();
    m.useAtlasStore.setState({ client: { ...m.useAtlasStore.getState().client, fullName: "Ines & Tomas Varga (fictional)", householdName: "Varga household (fictional)", preferredName: "The Vargas" }, hasHydrated: true });
    const s = m.useAtlasStore.getState();
    const r = m.exportBackup(s, new Date(2026, 11, 20, 10, 0), ids(m));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fileName).toBe("stratovell-backup-2026-12-20.json");
    const words = [s.client.fullName, s.client.householdName ?? "", s.client.preferredName ?? "", ...s.accounts.map((a) => a.name)]
      .flatMap((n) => n.split(/[^A-Za-z]+/))
      .filter((w) => w.length > 3);
    for (const w of new Set(words)) expect(r.fileName.toLowerCase(), w).not.toContain(w.toLowerCase());
    expect(r.fileName).not.toMatch(/harrow|blackwell|varga/i);
  });
});

describe("restore never reads the filename", () => {
  it("a file under the old name, the new name or a name the advisor chose restores the same backup", async () => {
    const m = await load();
    const r = m.exportBackup(m.useAtlasStore.getState(), new Date(2026, 10, 17, 9, 0), ids(m));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const names = ["atlas-workspace-backup-2026-11-17.json", "stratovell-backup-2026-11-17.json", "Harrow household backup (copy).json", "backup.txt"];
    const parsed = await Promise.all(names.map((n) => m.readBackupFile(file(n, r.text), ids(m))));
    for (const [i, p] of parsed.entries()) expect(p.ok, names[i]).toBe(true);
    const backups = parsed.map((p) => (p.ok ? JSON.stringify(p.backup) : null));
    expect(new Set(backups).size).toBe(1);
    expect(backups[0]).toBe(JSON.stringify(r.backup));
  });

  it("an old-named backup restores into the workspace with its client", async () => {
    const m = await load();
    m.useAtlasStore.setState({ client: { ...m.useAtlasStore.getState().client, fullName: "Old Name Restore Household (fictional)" }, hasHydrated: true });
    const r = m.exportBackup(m.useAtlasStore.getState(), new Date(2026, 10, 17, 9, 0), ids(m));
    if (!r.ok) throw new Error(r.errors.join(" "));
    m.useAtlasStore.getState().startNewClient();
    expect(m.useAtlasStore.getState().client.fullName).not.toBe("Old Name Restore Household (fictional)");
    const parsed = await m.readBackupFile(file("atlas-workspace-backup-2026-11-17.json", r.text), ids(m));
    if (!parsed.ok) throw new Error(parsed.errors.join(" "));
    const restored = await m.useAtlasStore.getState().restoreWorkspace(m.restoredState(parsed.backup, { advisor: m.useAtlasStore.getState().advisor, disclosures: m.DISCLOSURE_LIBRARY }, { replaceFirm: false }));
    expect(restored).toMatchObject({ ok: true });
    expect(m.useAtlasStore.getState().client.fullName).toBe("Old Name Restore Household (fictional)");
  });
});
