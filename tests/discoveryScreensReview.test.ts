import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// #159 Codex review of eea08ad: (1) a sign chosen before the amount was lost, saving a loss as a gain; (2) a
// fractional or out-of-range age was recorded although backups and approved versions refuse it. Fictional data only.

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

async function load() {
  return {
    ...(await import("@/store/useStore")),
    ...(await import("@/engines/clientDiscovery")),
    ...(await import("@/engines/workspaceBackup")),
    ...(await import("@/domain/disclosureLibrary")),
  };
}
type M = Awaited<ReturnType<typeof load>>;
const store = (m: M) => m.useAtlasStore.getState();
const ids = (m: M) => ({ disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) });

beforeEach(() => {
  vi.resetModules();
  storage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("finding 1: the gain or loss sign is kept apart from the amount", () => {
  it("Loss chosen before the amount records a loss; a currency chosen first is kept too", async () => {
    const { signedAmountStep } = await import("@/components/profile/signedAmount");
    let s = signedAmountStep({ value: undefined }, { kind: "sign", sign: "loss" });
    expect(s.value).toBeUndefined();
    s = signedAmountStep(s, { kind: "currency", currency: "CAD" });
    s = signedAmountStep(s, { kind: "amount", amount: 12_000 });
    expect(s.value).toEqual({ amount: -12_000, currency: "CAD" });
  });

  it("clearing a loss and typing again keeps it a loss; switching to Gain flips the stored amount", async () => {
    const { signedAmountStep, signedAmountView } = await import("@/components/profile/signedAmount");
    let s = signedAmountStep({ value: { amount: -5_000, currency: "USD" } }, { kind: "amount", amount: undefined });
    expect(s.value).toBeUndefined();
    expect(signedAmountView(s).sign).toBe("loss");
    s = signedAmountStep(s, { kind: "amount", amount: 4_000 });
    expect(s.value).toEqual({ amount: -4_000, currency: "USD" });
    s = signedAmountStep(s, { kind: "sign", sign: "gain" });
    expect(s.value).toEqual({ amount: 4_000, currency: "USD" });
    // With nothing chosen, an amount is a gain, and no sign is shown as selected before then.
    expect(signedAmountView({ value: undefined }).sign).toBeUndefined();
    expect(signedAmountStep({ value: undefined }, { kind: "amount", amount: 300 }).value).toEqual({ amount: 300 });
  });

  it("the form uses the helper for both tax amounts", () => {
    const src = fs.readFileSync("src/components/profile/DiscoveryExtendedFields.tsx", "utf8");
    expect(src).toMatch(/signedAmountStep/);
    expect(src).not.toMatch(/onSelect=\{\(s\) =>\s*value &&/);
  });
});

describe("finding 2: numbers are checked against the persisted schema before they are recorded", () => {
  it("a number field can require a whole number in a range", async () => {
    const { numberFieldEdit } = await import("@/components/profile/discoveryPrimitives");
    const age = { min: 0, max: 130, integer: true };
    expect(numberFieldEdit("0.5", age)).toMatchObject({ kind: "invalid", error: "Enter a whole number from 0 to 130." });
    expect(numberFieldEdit("131", age)).toMatchObject({ kind: "invalid" });
    expect(numberFieldEdit("45", age)).toEqual({ kind: "valid", value: 45 });
    expect(numberFieldEdit("2031.5", { integer: true })).toMatchObject({ kind: "invalid", error: "Enter a whole number." });
    expect(numberFieldEdit("101", { min: 0, max: 100 })).toMatchObject({ kind: "invalid", error: "Enter a number from 0 to 100." });
    // The older call shape still works.
    expect(numberFieldEdit("12.5")).toEqual({ kind: "valid", value: 12.5 });
    expect(numberFieldEdit("-1", 0)).toMatchObject({ kind: "invalid" });
  });

  it("the age, year and rate fields carry the schema's limits", () => {
    const src = fs.readFileSync("src/components/profile/DiscoveryExtendedFields.tsx", "utf8");
    const field = (idPart: string) => src.match(new RegExp(`<NumberField[^>]*id=\\{\`\\$\\{P\\}-${idPart}\`\\}[^>]*>`, "s"))?.[0] ?? "";
    expect(field("household-\\$\\{i\\}-age")).toMatch(/integer/);
    expect(field("household-\\$\\{i\\}-age")).toMatch(/max=\{130\}/);
    expect(field("ret-\\$\\{i\\}-year")).toMatch(/integer/);
    expect(field("ben-\\$\\{i\\}-start")).toMatch(/integer/);
    expect(field("tax-rate")).toMatch(/max=\{100\}/);
  });

  it("the store refuses a discovery value that backups and approved versions would refuse, and export keeps working", async () => {
    const m = await load();
    store(m).startNewClient();
    store(m).setDiscoveryAnswer("household", { members: [{ relationship: "client", age: 41 }] });
    const before = JSON.stringify(store(m).client);
    store(m).setDiscoveryAnswer("household", { members: [{ relationship: "client", age: 41 }, { relationship: "child", age: 0.5 }] });
    store(m).setDiscoveryAnswer("household", { members: [{ relationship: "client", age: 131 }] });
    store(m).setDiscoveryAnswer("retirement", { earners: [{ relationship: "client", targetYear: 2031.5 }] });
    store(m).setDiscoveryAnswer("taxCircumstances", { marginalRate: 140 });
    expect(JSON.stringify(store(m).client)).toBe(before);
    expect(m.exportBackup(store(m), NOW, ids(m)).ok).toBe(true);
    // Valid values are still recorded.
    store(m).setDiscoveryAnswer("household", { members: [{ relationship: "client", age: 41 }, { relationship: "child", age: 0 }] });
    expect(m.answerValue(store(m).client, "household")?.members).toHaveLength(2);
    expect(m.exportBackup(store(m), NOW, ids(m)).ok).toBe(true);
  });
});
