import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// UI polish PR 7 (backlog 3; docs/roadmap/UI_POLISH_PR7_RESPONSIVE_RESTORE.md, A): a tap on the landing page before it
// has loaded did nothing, because the first actions were buttons with only a click handler. As served, each is now a
// link to a page that handles it in any browser state; once loaded, the click handler keeps today's behaviour.
// Fictional data only.

vi.hoisted(() => {
  const data = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) },
    location: { search: "" },
    matchMedia: (q: string) => ({ media: q, matches: false, addEventListener() {}, removeEventListener() {} }),
  };
});

beforeEach(() => vi.resetModules());

const tagOf = (html: string, testid: string) => html.match(new RegExp(`<([a-z]+)[^>]*data-testid="${testid}"[^>]*>`));

async function served() {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: Landing } = await import("@/app/page");
  return renderToStaticMarkup(React.createElement(Landing));
}

describe("the landing page's first actions, as served (before its scripts load)", () => {
  it("are links to the pages that handle them, so a tap before load goes there", async () => {
    const html = await served();
    const { UPLOAD_START, MANUAL_START, SAMPLE_OPEN_START } = await import("@/components/landing/LandingActions");
    const expected: Record<string, string> = { "upload-statements": UPLOAD_START, "enter-manually": MANUAL_START, "try-sample": SAMPLE_OPEN_START };
    for (const [id, href] of Object.entries(expected)) {
      const tag = tagOf(html, id);
      expect(tag?.[1], id).toBe("a");
      expect(tag?.[0], id).toContain(`href="${href.replace(/&/g, "&amp;")}"`);
    }
    expect(UPLOAD_START).toBe("/sample/start-own?next=/onboarding");
    expect(MANUAL_START).toBe("/sample/start-own?next=/engagement/portfolio/accounts");
    expect(SAMPLE_OPEN_START).toBe("/sample/open?next=/engagement/proposal");
  });

  it("none is a button that would do nothing until the page has loaded", async () => {
    const html = await served();
    const actions = html.match(/<div[^>]*data-testid="landing-actions"[\s\S]*?data-testid="landing-sample-note"/)?.[0] ?? "";
    expect(actions).not.toBe("");
    expect(actions).not.toMatch(/<button/);
  });

  it("the sample's page opens the household the landing page opens once loaded", async () => {
    const { SAMPLE_OPEN_START } = await import("@/components/landing/LandingActions");
    const { SAMPLE_HOME, safeNext } = await import("@/engines/sampleSession");
    expect(safeNext(new URL(SAMPLE_OPEN_START, "http://localhost").searchParams.get("next"))).toBe(SAMPLE_HOME);
  });
});
