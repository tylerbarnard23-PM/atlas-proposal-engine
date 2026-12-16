import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import * as fs from "node:fs";
import { loadSampleRecommendations } from "../support/sampleRecommendations";

// Final usability task 4: with no recommendations the Proposal stage opens on two equal first choices, "Prepare with
// Claude" and "Build it myself". Neither removes an existing route; once recommendations exist the stage is as before.
// Fictional data only; no provider call.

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

async function load() {
  return {
    ...(await import("react-dom/server")),
    ...(await import("@/store/useStore")),
    ...(await import("@/engines/recommendationAmounts")),
    ...(await import("@/lib/legacyRoutes")),
    stage: await import("@/components/proposal/ProposalStage"),
  };
}
type M = Awaited<ReturnType<typeof load>>;
const page = (m: M) => {
  m.useAtlasStore.setState({ hasHydrated: true });
  return m.renderToStaticMarkup(React.createElement(m.stage.default));
};
const buttons = (html: string) => [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((x) => ({ attrs: x[1], text: x[2].replace(/<[^>]+>/g, "") }));

beforeEach(() => {
  vi.resetModules();
  nav.search = "";
});
afterEach(() => vi.restoreAllMocks());

describe("the Proposal stage's first choices", () => {
  it("with no recommendations, shows Prepare with Claude and Build it myself as two equal buttons with a plain line each", async () => {
    const m = await load();
    const html = page(m);
    const group = html.match(/data-testid="start-choices"[\s\S]*?<\/section>/)?.[0] ?? "";
    expect(group).not.toBe("");
    const [a, b] = buttons(group);
    expect(a.text).toContain("Prepare with Claude");
    expect(b.text).toContain("Build it myself");
    expect(group).toContain("data-testid=\"start-choice-claude\"");
    expect(group).toContain("data-testid=\"start-choice-manual\"");
    // equal weight: the same classes on both, and a phone-sized touch target
    const cls = (x: { attrs: string }) => x.attrs.match(/class="([^"]*)"/)?.[1] ?? "";
    expect(cls(a)).toBe(cls(b));
    expect(cls(a)).toMatch(/min-h-11/);
    // a one-line description each, sentence case
    expect(a.text).toMatch(/Prepare with Claude\S*.+\./s);
    expect(b.text).toMatch(/Build it myself\S*.+\./s);
  });

  it("Build it myself targets the Recommendations review step; Prepare with Claude targets the existing Claude start", async () => {
    const src = fs.readFileSync("src/components/proposal/ProposalStage.tsx", "utf8");
    expect(src).toMatch(/focusAnchor\("review"\)/);
    expect(src).toMatch(/id="claude-start"/);
    expect(src).toMatch(/focusAnchor\("claude-start"\)/);
    // the Recommendations step is the section the existing ?step=review address opens
    const m = await load();
    expect(m.legacyTarget("/recommendations", "")).toBe("/engagement/proposal?step=review");
    const html = page(m);
    expect(html).toContain('id="review"');
    expect(html).toContain('id="claude-start"');
  });

  it("Build it myself opens the existing new-recommendation editor in one click, without a URL or stored signal", async () => {
    const stage = fs.readFileSync("src/components/proposal/ProposalStage.tsx", "utf8");
    const recs = fs.readFileSync("src/app/recommendations/page.tsx", "utf8");
    const empty = fs.readFileSync("src/components/recommendations/EmptyRecommendations.tsx", "utf8");
    expect(empty).toMatch(/export const NEW_RECOMMENDATION_EVENT = /);
    // the stage asks for it; the Recommendations section answers with the same handler as its New recommendation button
    expect(stage).toMatch(/onManual=\{[^}]*NEW_RECOMMENDATION_EVENT/s);
    expect(recs).toMatch(/addEventListener\(NEW_RECOMMENDATION_EVENT, open\)/);
    expect(recs).toMatch(/const open = \(\) => newRecRef\.current\(\)/);
    expect(recs).toMatch(/removeEventListener\(NEW_RECOMMENDATION_EVENT/);
    expect(recs).toMatch(/onClick=\{newRec\}[\s\S]{0,120}New recommendation/);
    // nothing persisted or in the address
    expect(stage + recs).not.toMatch(/add=1|searchParams\.set\("add"/);
  });

  it("with recommendations present the stage shows no first choices and keeps the manual-path link", async () => {
    const m = await load();
    loadSampleRecommendations(m.useAtlasStore);
    m.useAtlasStore.getState().upsertRecommendation({ ...m.newRecommendation("USD"), id: "rec_t4", title: "Advisor record (synthetic)" });
    const html = page(m);
    expect(html).not.toContain('data-testid="start-choices"');
    expect(html).toContain('data-testid="manual-path"');
    expect(html).toContain('id="prepare"');
    expect(html).toContain('id="review"');
  });

  it("existing deep links still resolve: step, view and share addresses and the allocation desk link", async () => {
    const m = await load();
    expect(m.legacyTarget("/recommendations", "")).toBe("/engagement/proposal?step=review");
    expect(m.legacyTarget("/insights", "")).toBe("/engagement/proposal?view=checks");
    expect(m.legacyTarget("/use-in-claude/share", "?share=abc")).toContain("/engagement/proposal?");
    const src = fs.readFileSync("src/components/proposal/ProposalStage.tsx", "utf8");
    expect(src).toMatch(/step === "review" \|\| step === "approve" \|\| step === "prepare"/);
    expect(src).toContain('data-testid="open-allocation-desk"');
    expect(src).toContain('params?.get("update") === "1"');
    expect(src).toContain('params?.get("share")');
    nav.search = "step=prepare&share=s1";
    expect(page(m)).toContain('id="prepare"');
  });
});

describe("when the first choices are visible", () => {
  const known = { connector: { available: true } as never, list: { shares: [] as never[], failed: false } };
  it("waits until the share state is known: no choices while the connector check or the share list is still loading", async () => {
    const { startChoicesVisible } = await import("@/components/proposal/ProposalStage");
    expect(startChoicesVisible({ recommendations: 0, status: "Not started", share: { connector: null, list: { shares: null, failed: false } } })).toBe(false);
    expect(startChoicesVisible({ recommendations: 0, status: "Not started", share: { connector: { available: true } as never, list: { shares: null, failed: false } } })).toBe(false);
  });
  it("zero recommendations with a pending share, a returned draft or an open question shows no choices", async () => {
    const { startChoicesVisible } = await import("@/components/proposal/ProposalStage");
    for (const status of ["Awaiting Claude", "Additional information required", "Draft ready for review", "Draft out of date"] as const)
      expect(startChoicesVisible({ recommendations: 0, status, share: known }), status).toBe(false);
  });
  it("zero recommendations, share list loaded, nothing pending shows the choices; a failed list or no connector also does", async () => {
    const { startChoicesVisible } = await import("@/components/proposal/ProposalStage");
    expect(startChoicesVisible({ recommendations: 0, status: "Not started", share: known })).toBe(true);
    expect(startChoicesVisible({ recommendations: 0, status: "Not started", share: { connector: { available: true } as never, list: { shares: null, failed: true } } })).toBe(true);
    expect(startChoicesVisible({ recommendations: 0, status: "Not started", share: { connector: { available: false } as never, list: { shares: null, failed: false } } })).toBe(true);
    expect(startChoicesVisible({ recommendations: 0, status: "Not started", share: null })).toBe(true);
    expect(startChoicesVisible({ recommendations: 1, status: "Not started", share: known })).toBe(false);
  });
});

