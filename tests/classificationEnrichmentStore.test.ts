import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SecurityClassification } from "@/domain/classification";

// PR 8: the store records what a source stated only where the record is still open to a source when it writes, so
// an advisor's record made while the lookup ran is never overwritten. Fictional data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));
vi.hoisted(() => {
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
  (globalThis as { window?: unknown }).window = { localStorage: s, location: { search: "" } };
});
beforeEach(() => {
  vi.resetModules();
  (globalThis as { window: { localStorage: Storage } }).window.localStorage.clear();
});
afterEach(() => vi.useRealTimers());

const verified = (key: string): SecurityClassification => ({
  key,
  securityType: "stock",
  assetClass: "equity",
  industry: { scheme: "sec_sic", code: "3829", label: "MEASURING & CONTROLLING DEVICES, NEC" },
  provenance: { status: "verified", source: "synthetic_fixture", sourceDetail: "Synthetic recorded response", methodology: "As published by each source.", retrievedAt: "2026-12-15T12:00:00.000Z" },
  corrections: [],
});

describe("enrichClassifications", () => {
  it("records each open key, and leaves a record the advisor made meanwhile exactly as it was", async () => {
    const { useAtlasStore } = await import("@/store/useStore");
    const s = () => useAtlasStore.getState();
    useAtlasStore.setState({ classifications: [] });
    const mine: SecurityClassification = { key: "ticker:ZZFH", securityType: "stock", assetClass: "equity", issuerCountry: "GB", provenance: { status: "advisor_entered", source: "advisor" }, corrections: [] };
    expect(s().recordClassification(mine)).toMatchObject({ ok: true });
    const out = s().enrichClassifications([verified("ticker:ZZQT"), verified("ticker:ZZFH")]);
    expect(out).toEqual({ recorded: ["ticker:ZZQT"], kept: ["ticker:ZZFH"] });
    expect(s().classifications.find((c) => c.key === "ticker:ZZFH")).toEqual(mine);
    expect(s().classifications.find((c) => c.key === "ticker:ZZQT")?.provenance.status).toBe("verified");
  });

  it("fills a 'not yet classified' record, and refuses anything that isn't a source-verified record", async () => {
    const { useAtlasStore } = await import("@/store/useStore");
    const s = () => useAtlasStore.getState();
    useAtlasStore.setState({ classifications: [{ key: "ticker:ZZQT", securityType: "stock", assetClass: "equity", provenance: { status: "unknown", source: "statement" }, corrections: [] }] });
    const advisorShaped = { ...verified("ticker:ZZAB"), provenance: { status: "advisor_entered" as const, source: "advisor" as const } };
    const out = s().enrichClassifications([verified("ticker:ZZQT"), advisorShaped]);
    expect(out).toEqual({ recorded: ["ticker:ZZQT"], kept: ["ticker:ZZAB"] });
    expect(s().classifications).toHaveLength(1);
    expect(s().classifications[0].provenance.status).toBe("verified");
  });
});
