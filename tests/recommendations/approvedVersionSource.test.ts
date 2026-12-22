import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { load, type M } from "../support/allocationFixture";
import { addedToProposal } from "../support/okaforDecision";
import type { LatestVersion } from "@/engines/deliverState";

// Codex review of #181 (P2): the Recommendations description takes the approved-version status from the one shared
// definition (useLatestVersion), never from a copy of its own. Here the shared facts are set directly, so the page can
// only follow them by reading them. Fictional Okafor data.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useSearchParams: () => new URLSearchParams(""), usePathname: () => "/recommendations", useRouter: () => ({ replace() {}, push() {}, prefetch() {} }) }));
const shared = vi.hoisted(() => ({ value: null as LatestVersion | null }));
vi.mock("@/hooks/useLatestVersion", () => ({ useLatestVersion: () => shared.value }));
vi.hoisted(() => {
  const data = new Map<string, string>();
  const s = { getItem: (k: string) => (data.has(k) ? data.get(k)! : null), setItem: (k: string, v: string) => void data.set(k, String(v)), removeItem: (k: string) => void data.delete(k), clear: () => data.clear(), key: (i: number) => [...data.keys()][i] ?? null, get length() { return data.size; } };
  (globalThis as { window?: unknown }).window = { localStorage: s, location: { search: "", href: "http://localhost/", pathname: "/", hash: "" }, history: { pushState() {}, replaceState() {} } };
});

let m: M & { RecommendationsPage: React.ComponentType };
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-22T12:00:00Z"));
  m = { ...(await load()), RecommendationsPage: (await import("@/app/recommendations/page")).default };
});
afterEach(() => vi.useRealTimers());
const page = () => {
  m.useAtlasStore.setState({ hasHydrated: true });
  return m.renderToStaticMarkup(React.createElement(m.RecommendationsPage));
};

describe("Recommendations description", () => {
  it("says the version matches exactly when the shared latest-version facts say so", async () => {
    await addedToProposal(m); // no version approved in the store itself
    shared.value = { id: "ver_shared", version: 3, current: true, finalIssued: false };
    expect(page()).toMatch(/Version 3 is approved and matches these recommendations/);
    shared.value = { id: "ver_shared", version: 3, current: false, finalIssued: false };
    expect(page()).not.toMatch(/is approved and matches/);
    shared.value = null;
    expect(page()).toMatch(/then approve the version/);
  });
});
