import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { load as loadAll, store, type M } from "../support/allocationFixture";
import { household } from "../support/okaforDecision";

// Final polish P2: one questionnaire count. Where the discovery progress shows outside the questionnaire, it is the
// evaluator's required-question count, never the legacy "N of 10 objectives answered / reviewed". Fictional Okafor household.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));
const nav = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => "/engagement/proposal",
  useRouter: () => ({ replace() {}, push() {}, prefetch() {} }),
}));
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
  (globalThis as { window?: unknown }).window = { localStorage: s, location: { search: "", href: "http://localhost/", pathname: "/", hash: "" }, history: { pushState() {}, replaceState() {} } };
});

let m: M & typeof import("@/engines/taxFacts") & { stage: typeof import("@/components/proposal/ProposalStage") };
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-22T12:00:00Z"));
  m = { ...(await loadAll()), ...(await import("@/engines/taxFacts")), stage: await import("@/components/proposal/ProposalStage") };
});
afterEach(() => vi.useRealTimers());
const page = () => {
  m.useAtlasStore.setState({ hasHydrated: true });
  return m.renderToStaticMarkup(React.createElement(m.stage.default));
};

describe("one questionnaire count", () => {
  it("the count text comes from the required questions", async () => {
    const g = await import("@/components/profile/discoveryGuidance");
    expect(g.discoveryCountText({ ready: true, required: 12, complete: 12 })).toBe("All 12 required discovery questions complete");
    expect(g.discoveryCountText({ ready: false, required: 12, complete: 9 })).toBe("9 of 12 required discovery questions complete");
  });

  it("Proposal preparation's client brief shows the required count, not the legacy objectives count", () => {
    household(m);
    const html = page();
    const brief = html.slice(html.indexOf('data-testid="client-brief"'), html.indexOf('data-testid="client-brief"') + 1500);
    expect(brief).toMatch(/required discovery questions complete/);
    expect(brief).not.toMatch(/\d+ of \d+ answered/);
    expect(brief).not.toMatch(/objectives reviewed/);
  });
});
