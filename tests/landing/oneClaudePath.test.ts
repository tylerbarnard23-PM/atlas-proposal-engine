import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { legacyTarget } from "@/lib/legacyRoutes";

// Final usability task 8b (owner finding R11): the landing page offered two Claude paths side by side, one about API
// keys, and the allocation desk had its own "Stratovell AI" button. One Claude path now leads (Use in Claude); the API
// key option sits under "Other ways to connect", shown where it was shown before; the desk has no Claude button of its
// own. Every old address and anchor keeps working. Named .test.ts: vitest includes tests/**/*.test.ts only.
// Fictional data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

const env = vi.hoisted(() => {
  const data = new Map<string, string>();
  const localStorage = {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
  const e = { location: { search: "" }, data };
  (globalThis as { window?: unknown }).window = {
    localStorage,
    location: e.location,
    matchMedia: (q: string) => ({ media: q, matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  return e;
});

beforeEach(() => {
  vi.resetModules();
  env.data.clear();
  env.location.search = "";
});

const count = (html: string, needle: string) => html.split(needle).length - 1;
// Review fix round 1: "lead", not "primary": the link is secondary-styled, and the hero's Upload client statements stays
// the page's primary action.
const LEAD = 'data-claude-cta="lead"';

async function view(keyOffered: boolean, connectorAvailable = true) {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { ClaudeOptionsView } = await import("@/components/landing/ClaudeOptions");
  return renderToStaticMarkup(
    React.createElement(ClaudeOptionsView, { card: "card", keyOffered, connectorAvailable, connectorCard: React.createElement("article", { "data-testid": "claude-connector" }, "Use in Claude") })
  );
}

describe("the landing page has one Claude path", () => {
  it("with Use in Claude available: exactly one Claude call to action, worded for where it lands (choosing a client)", async () => {
    const html = await view(false, true);
    expect(count(html, LEAD)).toBe(1);
    expect(html).not.toContain('data-claude-cta="primary"');
    const cta = html.match(/<a[^>]*data-claude-cta="lead"[^>]*>[\s\S]*?<\/a>/)?.[0] ?? "";
    expect(cta).toContain('href="/clients"');
    expect(cta).toContain("Choose a client to prepare with Claude");
  });

  it("while Use in Claude is not available (or not yet known): no Claude call to action beside the Not available yet badge", async () => {
    expect(count(await view(false, false), LEAD)).toBe(0);
    expect(count(await view(true, false), LEAD)).toBe(0);
    expect(await view(false, false)).not.toContain('data-testid="claude-primary"');
    // The public page as served: the connector's status is known only after load, so no call to action is promised.
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { default: Landing } = await import("@/app/page");
    const html = renderToStaticMarkup(React.createElement(Landing));
    expect(html).toMatch(/data-testid="connector-status"[^>]*>Not available yet/);
    expect(count(html, LEAD)).toBe(0);
    expect(html).toContain('data-testid="claude-connector"');
    // The connector card comes first and is no longer one of two equal cards.
    expect(html).not.toMatch(/md:grid-cols-2[^"]*"[^>]*>\s*<article[^>]*data-testid="claude-in-site"/);
  });

  it("with hosted analysis offered: the API key option is under Other ways to connect, after Use in Claude, with no call to action of its own", async () => {
    const html = await view(true);
    expect(count(html, LEAD)).toBe(1);
    const other = html.match(/<details[^>]*data-testid="claude-other-ways"[\s\S]*?<\/details>/)?.[0] ?? "";
    expect(other).toContain("<summary");
    expect(other).toContain("Other ways to connect");
    expect(other).toContain('data-testid="claude-in-site"');
    expect(other).toContain("Claude Console API key");
    expect(other).not.toContain(LEAD);
    expect(html.indexOf('data-testid="claude-connector"')).toBeLessThan(html.indexOf('data-testid="claude-other-ways"'));
    // Collapsed until the visitor opens it.
    expect(other).not.toMatch(/<details[^>]*\bopen\b/);
  });

  it("without hosted analysis: one path only, and no API key option (as before)", async () => {
    const html = await view(false);
    expect(count(html, LEAD)).toBe(1);
    expect(html).not.toContain('data-testid="claude-other-ways"');
    expect(html).not.toContain('data-testid="claude-in-site"');
  });
});

describe("old landing anchors keep working", () => {
  it("#claude and #how-it-works are still on the page, and the site nav still links #claude", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { default: Landing } = await import("@/app/page");
    const html = renderToStaticMarkup(React.createElement(Landing));
    expect(html).toContain('id="claude"');
    expect(html).toContain('id="how-it-works"');
    expect(html).toContain('href="#claude"');
    expect(html).toContain('href="#how-it-works"');
  });
});

describe("old Claude addresses keep reaching the one Claude entry point (the Proposal screen)", () => {
  const cases: Array<[string, string, string]> = [
    ["/copilot", "", "/engagement/proposal"],
    ["/copilot", "?share=grant_x&update=1", "/engagement/proposal?share=grant_x&update=1"],
    ["/copilot", "?view=checks", "/engagement/proposal?view=checks"],
    ["/copilot", "?q=liquidity", "/engagement/proposal?q=liquidity"],
    ["/use-in-claude", "", "/engagement/proposal"],
    ["/use-in-claude/share", "?share=g1", "/engagement/proposal?update=1&share=g1"],
    ["/engagement/proposal/claude", "?share=g1", "/engagement/proposal?share=g1"],
    ["/allocation-desk", "", "/engagement/proposal/allocation"],
    ["/allocation-desk", "?focus=rec_a,rec_b", "/engagement/proposal/allocation?focus=rec_a,rec_b"],
    ["/allocation-desk", "?draft=d1", "/engagement/proposal/allocation?draft=d1"],
  ];
  it.each(cases)("%s%s", (from, query, to) => {
    expect(legacyTarget(from, query)).toBe(to);
  });
  it("the redirects are still served by the app", async () => {
    const { default: nextConfig } = await import("../../next.config");
    const redirects = await nextConfig.redirects!();
    for (const source of ["/copilot", "/use-in-claude", "/use-in-claude/share", "/engagement/proposal/claude", "/allocation-desk"]) expect(redirects.some((r) => r.source === source), source).toBe(true);
  });
});

describe("the allocation desk has no Claude button of its own", () => {
  async function desk(search: string) {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { useAtlasStore } = await import("@/store/useStore");
    const { STORY_ACCOUNTS, STORY_HOLDINGS } = await import("@/data/allocationStory");
    const { default: DeskPage } = await import("@/app/allocation-desk/page");
    useAtlasStore.getState().startNewClient();
    useAtlasStore.setState({ client: { ...useAtlasStore.getState().client, fullName: "Desk Story Household (fictional)", proposalOutputCurrency: "USD" }, accounts: STORY_ACCOUNTS, holdings: STORY_HOLDINGS, recommendations: [], fxRates: [], hasHydrated: true });
    env.location.search = search;
    return { html: renderToStaticMarkup(React.createElement(DeskPage)), store: useAtlasStore };
  }

  it("shows no Stratovell AI button and no panel control", async () => {
    const { html } = await desk("");
    expect(html).toContain("Allocation desk");
    expect(html).not.toMatch(/>\s*Stratovell AI\s*</);
    expect(html).not.toContain("Close Stratovell AI");
    expect(html).not.toContain('aria-controls="copilot-panel"');
  });

  it("?focus= from the Proposal screen still highlights the named action", async () => {
    const { store } = await desk("");
    const rec = { ...(await import("@/engines/recommendationAmounts")).newRecommendation("USD"), id: "rec_focus_fictional", title: "Trim the equity fund (fictional)" };
    store.getState().upsertRecommendation(rec);
    store.getState().setDraftMember(rec.id, true);
    env.location.search = `?focus=${rec.id}`;
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { default: DeskPage } = await import("@/app/allocation-desk/page");
    const html = renderToStaticMarkup(React.createElement(DeskPage));
    expect(html).toMatch(new RegExp(`id="desk-action-${rec.id}"[^>]*data-testid="desk-just-added"|data-testid="desk-just-added"[^>]*id="desk-action-${rec.id}"`));
  });
});

describe("the call to action and the badge share one availability condition", () => {
  it("connectorOn: available only when the server says so", async () => {
    const { connectorOn } = await import("@/components/landing/ConnectorCta");
    expect(connectorOn(null)).toBe(false);
    expect(connectorOn({ available: false } as never)).toBe(false);
    expect(connectorOn({ available: true } as never)).toBe(true);
  });
  it("the badge and the Claude options both use it", () => {
    const read = (f: string) => readFileSync(join(__dirname, "..", "..", "src", "components", "landing", f), "utf8");
    expect(read("ConnectorCta.tsx")).toMatch(/connectorOn\(useConnectorStatus\(\)\)/);
    expect(read("ClaudeOptions.tsx")).toMatch(/connectorOn\(useConnectorStatus\(\)\)/);
  });
});
