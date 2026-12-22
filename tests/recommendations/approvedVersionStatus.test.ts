import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { load, store, type M } from "../support/allocationFixture";
import { addedToProposal } from "../support/okaforDecision";
import type { LatestVersion } from "@/engines/deliverState";

// Codex review of #181 (P2): the Recommendations description said an approved version "matches" from its own memo,
// which recomputed only when the snapshots or recommendations changed. It now reads the one shared definition of the
// latest version's status (useLatestVersion, the same facts the next action and the status pill use), so a change to
// any input the version froze, such as cost basis, ends "matches". Historical versions and their reprints never change.
// Fictional Okafor data.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useSearchParams: () => new URLSearchParams(""), usePathname: () => "/recommendations", useRouter: () => ({ replace() {}, push() {}, prefetch() {} }) }));
vi.hoisted(() => {
  const data = new Map<string, string>();
  const s = { getItem: (k: string) => (data.has(k) ? data.get(k)! : null), setItem: (k: string, v: string) => void data.set(k, String(v)), removeItem: (k: string) => void data.delete(k), clear: () => data.clear(), key: (i: number) => [...data.keys()][i] ?? null, get length() { return data.size; } };
  (globalThis as { window?: unknown }).window = { localStorage: s, location: { search: "", href: "http://localhost/", pathname: "/", hash: "" }, history: { pushState() {}, replaceState() {} } };
});

const T0 = new Date("2026-12-22T12:00:00Z");
type Extra = { snapshotIntegrity: typeof import("@/engines/snapshotRecord").snapshotIntegrity; RecommendationsPage: React.ComponentType; useLatestVersion: () => LatestVersion | null; costBasisMissingIds: typeof import("@/engines/taxFacts").costBasisMissingIds } & typeof import("@/engines/bulkApproval");
let m: M & Extra;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  m = {
    ...(await load()),
    RecommendationsPage: (await import("@/app/recommendations/page")).default,
    useLatestVersion: (await import("@/hooks/useLatestVersion")).useLatestVersion,
    costBasisMissingIds: (await import("@/engines/taxFacts")).costBasisMissingIds,
    ...(await import("@/engines/bulkApproval")),
    snapshotIntegrity: (await import("@/engines/snapshotRecord")).snapshotIntegrity,
  };
});
afterEach(() => vi.useRealTimers());

const page = () => {
  m.useAtlasStore.setState({ hasHydrated: true });
  return m.renderToStaticMarkup(React.createElement(m.RecommendationsPage));
};
/** The shared facts, read through the hook as a mounted screen reads them. */
const latest = (): LatestVersion | null => {
  let out: LatestVersion | null = null;
  const Probe = () => {
    out = m.useLatestVersion();
    return null;
  };
  m.renderToStaticMarkup(React.createElement(Probe));
  return out;
};
const MATCHES = /Version 1 is approved and matches these recommendations/;

/** Okafor's decision approved as version 1. The fictional brokerage holdings have no cost basis recorded yet. */
async function approvedWithMissingBasis() {
  await addedToProposal(m);
  expect(m.costBasisMissingIds(store(m)).length).toBeGreaterThan(0);
  store(m).includeAllEligible(m.includeAllPlan(store(m)).ids);
  const plan = m.approveVersionPlan(store(m), T0);
  expect(plan.ok ? [] : plan.reasons).toEqual([]);
  const done = store(m).approveRecommendationsAndVersion(undefined, plan.ok ? plan.ids : []);
  expect(done.ok).toBe(true);
  return { v1: store(m).snapshots[0] };
}

describe("Recommendations reads the shared approved-version status", () => {
  it("recording cost basis ends “matches”; version 1 and its reprint stay as approved", async () => {
    const { v1 } = await approvedWithMissingBasis();
    const frozen = JSON.stringify(v1);
    expect(latest()).toMatchObject({ version: 1, current: true });
    expect(page()).toMatch(MATCHES);

    const missing = m.costBasisMissingIds(store(m));
    expect(store(m).recordMissingCostBasisUnknown(missing)).toMatchObject({ ok: true, recorded: missing });

    expect(latest()).toMatchObject({ version: 1, current: false });
    expect(page()).not.toMatch(/is approved and matches/);
    expect(m.snapshotStatus(store(m).snapshots[0], store(m), T0).kind).not.toBe("matches");
    // The historical version is untouched, and still passes the check a reprint runs.
    expect(JSON.stringify(store(m).snapshots[0])).toBe(frozen);
    expect(m.snapshotIntegrity(store(m).snapshots[0])).toBeNull();
  });

  it("a client-profile edit also ends “matches”, and the version is unchanged", async () => {
    const { v1 } = await approvedWithMissingBasis();
    const frozen = JSON.stringify(v1);
    store(m).setClient({ householdName: "Okafor Household (renamed, fictional)" });
    expect(m.snapshotStatus(store(m).snapshots[0], store(m), T0).kind).not.toBe("matches");
    expect(latest()).toMatchObject({ current: false });
    expect(page()).not.toMatch(/is approved and matches/);
    expect(JSON.stringify(store(m).snapshots[0])).toBe(frozen);
  });

  it("with nothing changed, the description still says the version matches", async () => {
    await approvedWithMissingBasis();
    expect(page()).toMatch(MATCHES);
    expect(page()).not.toMatch(/then approve the version/);
  });
});
