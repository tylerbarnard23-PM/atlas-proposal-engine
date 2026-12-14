import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SecurityClassification } from "@/domain/classification";

// PR 3 (security intelligence): the per-engagement classification list through the real store, persistence and
// backup paths. Fictional securities only.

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

const NOW = new Date("2026-12-14T12:00:00Z");
const KEY = "atlas-proposal-engine";

async function load() {
  return {
    ...(await import("@/store/useStore")),
    ...(await import("@/engines/securityClassification")),
    ...(await import("@/engines/workspaceBackup")),
    ...(await import("@/domain/disclosureLibrary")),
  };
}
type M = Awaited<ReturnType<typeof load>>;
const store = (m: M) => m.useAtlasStore.getState();
const json = (v: unknown) => JSON.parse(JSON.stringify(v));
const ids = (m: M) => ({ disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) });

const quartz = (m: M, over: Partial<SecurityClassification> = {}): SecurityClassification => ({
  key: "ticker:ZZQT",
  securityType: "stock",
  assetClass: "equity",
  issuerName: "Quartzline Instruments Inc. (fictional)",
  identifiers: { cik: "0009990001", figi: "BBG0ZZQT0001" },
  issuerCountry: "US",
  currency: "USD",
  industry: m.sicIndustry("3571", "ELECTRONIC COMPUTERS")!,
  provenance: { status: "verified", source: "synthetic_fixture", sourceDetail: "SEC EDGAR shape, fictional issuer", effectiveDate: "2026-12-01" },
  corrections: [],
  ...over,
});
const broad = (): SecurityClassification => ({
  key: "ticker:ZZBM",
  securityType: "etf",
  assetClass: "equity",
  currency: "USD",
  fund: { asOf: "2026-09-30", source: "N-PORT (fictional fixture)", method: "holdings", coveragePct: 92, weights: [{ dimension: "country", bucket: "US", pct: 92 }], caveat: "Synthetic data for testing." },
  provenance: { status: "verified", source: "synthetic_fixture", effectiveDate: "2026-09-30" },
  corrections: [],
});

beforeEach(() => {
  vi.resetModules();
  storage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("PR 3 classifications: store actions", () => {
  it("a new client starts with none; a sourced record is stored, and a refresh keeps corrections and reports conflicts", async () => {
    const m = await load();
    store(m).startNewClient();
    expect(store(m).classifications).toEqual([]);
    expect(store(m).recordClassification(quartz(m))).toEqual({ ok: true, conflicts: [] });
    expect(store(m).correctClassificationField("ticker:ZZQT", "issuerCountry", "CA", "Redomiciled (synthetic)")).toEqual({ ok: true });
    const r = store(m).recordClassification(quartz(m, { issuerCountry: "GB", provenance: { ...quartz(m).provenance, effectiveDate: "2027-01-05" } }));
    expect(r).toEqual({ ok: true, conflicts: [{ field: "issuerCountry", corrected: "CA", replaced: "US", source: "GB" }] });
    const saved = store(m).classifications.find((c) => c.key === "ticker:ZZQT")!;
    expect(saved.issuerCountry).toBe("CA");
    expect(saved.corrections).toHaveLength(1);
    expect(store(m).classifications).toHaveLength(1);
  });

  it("refuses an invalid record or correction and changes nothing", async () => {
    const m = await load();
    store(m).startNewClient();
    store(m).recordClassification(broad());
    const before = json(store(m).classifications);
    expect(store(m).recordClassification({ ...broad(), key: "ticker:ZZBX", industry: { scheme: "advisor_category", label: "Tech" } })).toMatchObject({ ok: false, error: expect.stringMatching(/industry/i) });
    expect(store(m).correctClassificationField("ticker:ZZBM", "industry", { scheme: "advisor_category", label: "Tech" }, "Because")).toMatchObject({ ok: false });
    expect(store(m).correctClassificationField("ticker:ZZBM", "currency", "CAD", "")).toMatchObject({ ok: false, error: expect.stringMatching(/reason/i) });
    expect(store(m).correctClassificationField("ticker:NOPE", "currency", "CAD", "x")).toMatchObject({ ok: false });
    expect(json(store(m).classifications)).toEqual(before);
  });

  it("keeps a Claude suggestion apart until the advisor accepts it with a reason", async () => {
    const m = await load();
    store(m).startNewClient();
    store(m).recordClassification(quartz(m, { industry: undefined }));
    expect(store(m).suggestClassification("ticker:ZZQT", { industry: { scheme: "advisor_category", label: "Instruments" } })).toEqual({ ok: true });
    let c = store(m).classifications[0];
    expect(c.industry).toBeUndefined();
    expect(c.suggestion?.provenance).toEqual({ status: "ai_suggested", source: "claude" });
    expect(store(m).acceptClassificationSuggestion("ticker:ZZQT", "")).toMatchObject({ ok: false });
    expect(store(m).acceptClassificationSuggestion("ticker:ZZQT", "Fits the statement (synthetic)")).toEqual({ ok: true });
    c = store(m).classifications[0];
    expect(c.industry).toEqual({ scheme: "advisor_category", label: "Instruments" });
    expect(c.suggestion).toBeUndefined();
    store(m).removeClassification("ticker:ZZQT");
    expect(store(m).classifications).toEqual([]);
  });

  it("finds, corrects, refreshes and removes a record under the one key rule, whatever its key's casing (#161)", async () => {
    const m = await load();
    store(m).recordClassification(quartz(m, { key: "TICKER:zzqt" }));
    expect(store(m).correctClassificationField("ticker:ZZQT", "currency", "CAD", "Listed in Toronto (synthetic)").ok).toBe(true);
    expect(store(m).classifications.map((c) => [c.key, c.currency])).toEqual([["TICKER:zzqt", "CAD"]]);
    // A refresh under the holding's key updates the same record, never a second one.
    store(m).recordClassification(quartz(m, { provenance: { ...quartz(m).provenance, effectiveDate: "2027-01-05" } }));
    expect(store(m).classifications).toHaveLength(1);
    store(m).removeClassification("ticker:ZZQT");
    expect(store(m).classifications).toEqual([]);
  });

  it("current holdings never change", async () => {
    const m = await load();
    const holdings = json(store(m).holdings);
    store(m).recordClassification(quartz(m));
    store(m).correctClassificationField("ticker:ZZQT", "currency", "CAD", "Listed in Toronto (synthetic)");
    expect(json(store(m).holdings)).toEqual(holdings);
  });
});

describe("PR 3 classifications: persistence and backups", () => {
  it("a v12 saved workspace migrates to v13 with an empty list and nothing else changed", async () => {
    let m = await load();
    store(m).startNewClient();
    const saved = JSON.parse(storage.getItem(KEY)!);
    const { classifications: _drop, ...v12state } = saved.state;
    void _drop;
    storage.setItem(KEY, JSON.stringify({ state: v12state, version: 12 }));
    vi.resetModules();
    m = await load();
    await m.useAtlasStore.persist.rehydrate();
    expect(store(m).classifications).toEqual([]);
    const { classifications: _c, ...rest } = json(store(m));
    void _c;
    for (const k of Object.keys(v12state)) expect(rest[k], k).toEqual(v12state[k]);
    expect(JSON.parse(storage.getItem(KEY)!).version).toBe(13);
  });

  it("survives a reload and round-trips a v13 backup exactly; a v12 file restores with none", async () => {
    let m = await load();
    store(m).startNewClient();
    store(m).recordClassification(quartz(m));
    store(m).recordClassification(broad());
    store(m).correctClassificationField("ticker:ZZQT", "issuerCountry", "CA", "Redomiciled (synthetic)");
    const before = json(store(m).classifications);
    vi.resetModules();
    m = await load();
    await m.useAtlasStore.persist.rehydrate();
    expect(json(store(m).classifications)).toEqual(before);

    const exported = m.exportBackup(store(m), NOW, ids(m));
    if (!exported.ok) throw new Error(exported.errors.join("; "));
    const file = JSON.parse(exported.text);
    expect(file.workspaceVersion).toBe(13);
    expect(file.engagement.classifications).toEqual(before);
    store(m).startNewClient();
    const parsed = m.parseBackup(exported.text, ids(m));
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    expect(await store(m).restoreWorkspace(m.restoredState(parsed.backup, store(m), { replaceFirm: false }))).toEqual({ ok: true });
    expect(json(store(m).classifications)).toEqual(before);

    const { classifications: _x, ...e12 } = file.engagement;
    void _x;
    const v12 = m.parseBackup(JSON.stringify({ ...file, workspaceVersion: 12, engagement: e12 }), ids(m));
    if (!v12.ok) throw new Error(v12.errors.join("; "));
    expect(v12.backup.workspaceVersion).toBe(13);
    expect(v12.backup.engagement.classifications).toEqual([]);
    // A v12 file can't carry classifications.
    expect(m.parseBackup(JSON.stringify({ ...file, workspaceVersion: 12 }), ids(m))).toMatchObject({ ok: false });
  });

  it("restore refuses a record that breaks a rule, a duplicate key or an unknown field; GICS-style fields don't pass", async () => {
    const m = await load();
    store(m).startNewClient();
    store(m).recordClassification(broad());
    const exported = m.exportBackup(store(m), NOW, ids(m));
    if (!exported.ok) throw new Error(exported.errors.join("; "));
    const file = JSON.parse(exported.text);
    const withIndustry = structuredClone(file);
    withIndustry.engagement.classifications[0].industry = { scheme: "advisor_category", label: "Tech" };
    expect(m.parseBackup(JSON.stringify(withIndustry), ids(m))).toMatchObject({ ok: false });
    const dup = structuredClone(file);
    dup.engagement.classifications.push(dup.engagement.classifications[0]);
    expect(m.parseBackup(JSON.stringify(dup), ids(m))).toMatchObject({ ok: false });
    const gics = structuredClone(file);
    gics.engagement.classifications[0].gicsSector = "45";
    expect(m.parseBackup(JSON.stringify(gics), ids(m))).toMatchObject({ ok: false });
    const scheme = structuredClone(file);
    scheme.engagement.classifications[0] = { ...quartz(m), industry: { scheme: "gics", label: "Information Technology" } };
    expect(m.parseBackup(JSON.stringify(scheme), ids(m))).toMatchObject({ ok: false });
  });

  // PR 5a (docs/roadmap/MCP_EVIDENCE.md) replaces "never reaches Claude": a share carries only the classifications of
  // holdings in scope, masked (tests/mcpShare.test.ts). Records for securities no holding in scope carries never travel.
  it("reaches Claude only for holdings in scope, and never with an identifier or issuer name", async () => {
    const m = await load();
    const { connectorInputs } = await import("@/copilot/connectorInputs");
    expect(store(m).recordClassification(quartz(m))).toMatchObject({ ok: true });
    expect(store(m).recordClassification(broad())).toMatchObject({ ok: true });
    const inputs = connectorInputs(store(m) as never);
    expect(inputs.classifications).toEqual([]);
    const text = JSON.stringify(inputs);
    for (const leak of ["BBG0ZZQT0001", "0009990001", "Quartzline", "ELECTRONIC COMPUTERS", "N-PORT"]) expect(text).not.toContain(leak);
  });
});
