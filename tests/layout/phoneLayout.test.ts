import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Final usability task 8b (owner finding R10, and Task 7's deferred minor): on a phone the top bar cut the household
// name to about 118px at 390px and about 50px at 320px, beside a pill capped at 9rem. The pill now has its own row
// under the wordmark and the name, so both wrap instead of being cut; the next-step text wraps; phone touch targets are
// at least 44px; every control has a visible focus state. Vitest runs without a browser, so these pin the classes that
// carry the layout; the measured result at 1440, 390 and 320px is in the browser check. Fictional data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));
const nav = vi.hoisted(() => ({ search: "", pathname: "/engagement/proposal" }));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => nav.pathname,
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

beforeEach(() => vi.resetModules());

const LONG = "Harrow household (fictional sample) with a long trust name";
const classOf = (html: string, testid: string) => html.match(new RegExp(`<[^>]*data-testid="${testid}"[^>]*>`))?.[0].match(/class="([^"]*)"/)?.[1].split(/\s+/) ?? [];

async function topbar() {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { useAtlasStore } = await import("@/store/useStore");
  const { Topbar } = await import("@/components/layout/Topbar");
  useAtlasStore.setState({ hasHydrated: true, client: { ...useAtlasStore.getState().client, householdName: LONG } } as never);
  return renderToStaticMarkup(React.createElement(Topbar));
}

describe("the phone top bar keeps the household name and the pill whole", () => {
  it("the household name wraps on a phone instead of being cut, and keeps its full text", async () => {
    const html = await topbar();
    const name = classOf(html, "topbar-client");
    expect(html).toContain(`>${LONG}</div>`);
    expect(name).toContain("break-words");
    expect(name).not.toContain("truncate"); // an ellipsis on every width
    expect(name.filter((c) => /^max-sm:max-w-/.test(c))).toEqual([]);
    // The name's group takes the first row's free width on a phone, not a fixed share of the screen.
    expect(html).not.toContain("max-sm:max-w-[55vw]");
  });

  it("the pill has a row of its own on a phone, is not capped at 9rem, and keeps a 44px touch target", async () => {
    const html = await topbar();
    const row = classOf(html, "topbar-pill-row");
    expect(row).toEqual(expect.arrayContaining(["max-sm:order-last", "max-sm:basis-full"]));
    const pill = classOf(html, "readiness-pill");
    expect(pill).not.toContain("max-sm:max-w-[9rem]");
    expect(pill).not.toContain("truncate");
    expect(pill).toContain("max-sm:min-h-11");
    // The header grows to two rows on a phone instead of a fixed 56px.
    const header = html.match(/<header[^>]*class="([^"]*)"/)?.[1].split(/\s+/) ?? [];
    expect(header).not.toContain("h-14");
    expect(header).toEqual(expect.arrayContaining(["min-h-14", "max-sm:flex-wrap"]));
  });

  it("Home and Firm are at least 44px on a phone", async () => {
    const html = await topbar();
    expect(classOf(html, "home-link")).toEqual(expect.arrayContaining(["max-sm:min-h-11", "max-sm:min-w-11"]));
    expect(classOf(html, "firm-link")).toEqual(expect.arrayContaining(["max-sm:h-11", "max-sm:w-11"]));
  });
});

describe("the next-step bar", () => {
  it("wraps its words and its button is a 44px target on a phone", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { useAtlasStore } = await import("@/store/useStore");
    const { NextStep } = await import("@/components/engagement/StageNav");
    useAtlasStore.setState({ hasHydrated: true } as never);
    const html = renderToStaticMarkup(React.createElement(NextStep));
    const label = classOf(html, "next-label");
    expect(label).toContain("break-words");
    expect(label).not.toContain("truncate");
    expect(classOf(html, "next-go")).toContain("max-sm:h-11");
  });
});

describe("visible focus", () => {
  it("every link, button and form control gets a visible outline when focused from the keyboard", () => {
    const css = readFileSync(join(__dirname, "..", "..", "src", "app", "globals.css"), "utf8");
    const rule = css.match(/:where\(([^)]*)\):focus-visible\s*\{([^}]*)\}/);
    expect(rule, "a base :focus-visible rule").not.toBeNull();
    for (const el of ["a", "button", "input", "select", "textarea", "summary", "[tabindex]"]) expect(rule![1]).toContain(el);
    expect(rule![2]).toMatch(/outline:\s*2px solid/);
    expect(rule![2]).toMatch(/outline-offset:\s*2px/);
  });

  it("the landing header's links and the landing's Claude call to action show focus on the navy background", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { default: Landing } = await import("@/app/page");
    const html = renderToStaticMarkup(React.createElement(Landing));
    const nav = html.match(/<nav aria-label="Site"[\s\S]*?<\/nav>/)?.[0] ?? "";
    const links = nav.match(/<a [^>]*>/g) ?? [];
    expect(links.length).toBe(2);
    for (const a of links) {
      expect(a).toMatch(/focus-visible:outline-gold-300/);
      expect(a).toMatch(/max-sm:min-h-11/);
    }
  });
});

describe("the tab-sync alert stays in view under the top bar on every width (review fix round 1)", () => {
  it("a refused change, a newer version and a deleted engagement stick under the top bar's measured height, on a phone too", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { TabSyncBannerView } = await import("@/components/layout/TabSyncBanner");
    for (const kind of ["refused", "newer", "deleted"] as const) {
      const html = renderToStaticMarkup(React.createElement(TabSyncBannerView, { notice: { kind, at: "2026-12-20T00:00:00.000Z", version: 99 } as never }));
      const cls = classOf(html, "tab-sync-notice");
      expect(html, kind).toContain('role="alert"');
      expect(cls, kind).toContain("sticky");
      expect(cls, kind).toContain("top-[var(--topbar-h,3.5rem)]");
      // Not limited to 640px and up, and not a fixed 56px that the two-row phone bar would cover.
      expect(cls.filter((c) => /^sm:(sticky|top-)/.test(c) || c === "top-14"), kind).toEqual([]);
    }
    const routine = classOf(renderToStaticMarkup(React.createElement(TabSyncBannerView, { notice: { kind: "updated", at: "2026-12-20T00:00:00.000Z" } as never })), "tab-sync-notice");
    expect(routine).not.toContain("sticky"); // a routine update is a status that scrolls with the page, as before
  });

  it("the top bar publishes its own height (one row, or two on a phone) as --topbar-h", () => {
    const src = readFileSync(join(__dirname, "..", "..", "src", "components", "layout", "Topbar.tsx"), "utf8");
    expect(src).toMatch(/new ResizeObserver\(/);
    expect(src).toMatch(/setProperty\(\s*["']--topbar-h["']/);
    expect(src).toMatch(/removeProperty\(\s*["']--topbar-h["']/);
  });
});
