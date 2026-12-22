import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { load, store, type M } from "../support/allocationFixture";
import { addedToProposal } from "../support/okaforDecision";

// Owner's acceptance (22 Dec): Deliver gives a clear route to the recommendations still waiting for approval, and sends
// the advisor to the one approval flow (Approve version on Recommendations), with none of its own. Fictional Okafor data.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useSearchParams: () => new URLSearchParams(""), usePathname: () => "/engagement/deliver/review", useRouter: () => ({ replace() {}, push() {}, prefetch() {} }) }));
vi.hoisted(() => {
  const data = new Map<string, string>();
  const s = { getItem: (k: string) => (data.has(k) ? data.get(k)! : null), setItem: (k: string, v: string) => void data.set(k, String(v)), removeItem: (k: string) => void data.delete(k), clear: () => data.clear(), key: (i: number) => [...data.keys()][i] ?? null, get length() { return data.size; } };
  (globalThis as { window?: unknown }).window = { localStorage: s, location: { search: "", href: "http://localhost/", pathname: "/", hash: "" }, history: { pushState() {}, replaceState() {} } };
});

const T0 = new Date("2026-12-22T12:00:00Z");
let m: M & { ReviewPage: React.ComponentType } & typeof import("@/engines/bulkApproval");
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  m = { ...(await load()), ...(await import("@/engines/bulkApproval")), ReviewPage: (await import("@/app/review/page")).default };
});
afterEach(() => vi.useRealTimers());
const deliver = () => {
  m.useAtlasStore.setState({ hasHydrated: true });
  return m.renderToStaticMarkup(React.createElement(m.ReviewPage));
};
const note = (html: string) => (html.match(/<p[^>]*data-testid="deliver-pending-approvals"[^>]*>[\s\S]*?<\/p>/) ?? [""])[0];

describe("Deliver: recommendations waiting for approval", () => {
  it("one group approved, the other waiting: Deliver names them and links to Approve version on Recommendations", async () => {
    const { legs } = await addedToProposal(m);
    store(m).includeAllEligible(m.includeAllPlan(store(m)).ids);
    expect(store(m).setTradeGroupApproval(legs[0].allocationLeg!.groupId, true).ok).toBe(true);
    const p = note(deliver());
    expect(p).toMatch(/recommendations? (wait|waits) for your approval/);
    expect(p).toContain('href="/engagement/proposal?step=approve"');
  });

  it("nothing waiting once the version is approved with its recommendations", async () => {
    await addedToProposal(m);
    store(m).includeAllEligible(m.includeAllPlan(store(m)).ids);
    const plan = m.approveVersionPlan(store(m), T0);
    expect(store(m).approveRecommendationsAndVersion(undefined, plan.ok ? plan.ids : []).ok).toBe(true);
    expect(note(deliver())).toBe("");
  });
});
