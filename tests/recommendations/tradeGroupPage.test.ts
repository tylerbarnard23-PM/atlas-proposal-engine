import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { load, store, type M } from "../support/allocationFixture";
import { addedToProposal } from "../support/okaforDecision";

// Final polish P1: after "Add to proposal", Recommendations shows each of Claude's groups as one decision (title, Claude's
// explanation, client evidence, before / after, funding, tax, one Approve) with the trades on demand. Fictional Okafor data.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useSearchParams: () => new URLSearchParams(""), usePathname: () => "/recommendations", useRouter: () => ({ replace() {}, push() {}, prefetch() {} }) }));
vi.hoisted(() => {
  const data = new Map<string, string>();
  const s = { getItem: (k: string) => (data.has(k) ? data.get(k)! : null), setItem: (k: string, v: string) => void data.set(k, String(v)), removeItem: (k: string) => void data.delete(k), clear: () => data.clear(), key: (i: number) => [...data.keys()][i] ?? null, get length() { return data.size; } };
  (globalThis as { window?: unknown }).window = { localStorage: s, location: { search: "", href: "http://localhost/", pathname: "/", hash: "" }, history: { pushState() {}, replaceState() {} } };
});

const T0 = new Date("2026-12-22T12:00:00Z");
let m: M & { RecommendationsPage: React.ComponentType };
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  m = { ...(await load()), RecommendationsPage: (await import("@/app/recommendations/page")).default };
});
afterEach(() => vi.useRealTimers());
const page = () => {
  m.useAtlasStore.setState({ hasHydrated: true });
  return m.renderToStaticMarkup(React.createElement(m.RecommendationsPage));
};
const count = (html: string, s: string) => html.split(s).length - 1;

describe("trade groups on Recommendations", () => {
  it("two group cards, each with explanation, evidence, before / after, cash and tax; trades are not listed one by one", async () => {
    await addedToProposal(m);
    const html = page();
    expect(count(html, 'data-testid="trade-group"')).toBe(2);
    expect(count(html, 'data-testid="trade-group-why"')).toBe(2);
    expect(html).toContain('data-testid="trade-group-evidence"');
    expect(count(html, 'data-testid="group-before-after"')).toBe(2);
    expect(html).toContain('data-testid="group-tax"');
    // The six trade records are behind "Edit trade details", not six approval rows.
    expect(count(html, 'data-testid="rec-approve"')).toBe(1); // the strategy record only
    expect(count(html, 'data-testid="trade-group-details"')).toBe(2);
  });

  it("one Approve drives every trade of the group together", async () => {
    const { legs } = await addedToProposal(m);
    const html = page();
    expect(html).toMatch(/aria-label="Approve trade group 1: Reduce /);
    const group = legs[0].allocationLeg!.groupId;
    // The same writes the card's handler makes: every leg of the group, approved together.
    for (const l of legs.filter((x) => x.allocationLeg?.groupId === group)) store(m).upsertRecommendation({ ...store(m).recommendations.find((r) => r.id === l.id)!, approvedByAdvisor: true, status: "approved" });
    const after = page();
    expect(after).toMatch(/data-testid="trade-group" data-approved="true"/);
  });

  it("All recommendations view: a group with a rejected trade can't be approved, and says why", async () => {
    const { legs } = await addedToProposal(m);
    const group = legs.filter((x) => x.allocationLeg?.groupId === legs[0].allocationLeg!.groupId);
    store(m).rejectRecommendation(group[1].id, "Keep this position");
    (globalThis as { window: { location: { search: string } } }).window.location.search = "?view=all";
    try {
      const html = page();
      const card = html.slice(html.indexOf('data-testid="trade-group"'), html.indexOf('data-testid="trade-group"', html.indexOf('data-testid="trade-group"') + 1));
      expect(card).toContain('data-testid="trade-group-blocked"');
      expect(card).toMatch(/was rejected: reopen it/);
      expect(card).toMatch(/<input type="checkbox"[^>]*disabled=""[^>]*data-testid="trade-group-approve"/);
    } finally {
      (globalThis as { window: { location: { search: string } } }).window.location.search = "";
    }
  });

  it("Current draft view: a group only partly in the working proposal can't be approved, and says why", async () => {
    // Acceptance run, 22 Dec: a rejected trade leaves the working proposal; reopening it doesn't bring it back. Its group
    // then sits in the draft with 1 of its 2 trades, and must not offer Approve there.
    const { legs } = await addedToProposal(m);
    const group = legs.filter((x) => x.allocationLeg?.groupId === legs[0].allocationLeg!.groupId);
    store(m).rejectRecommendation(group[0].id);
    store(m).reopenRecommendation(group[0].id);
    expect(store(m).workingDraft.memberIds).not.toContain(group[0].id);
    const html = page();
    const start = html.indexOf('data-testid="trade-group"');
    const card = html.slice(start, html.indexOf('data-testid="trade-group"', start + 1));
    expect(card).toContain('data-testid="trade-group-blocked"');
    expect(card).toMatch(/isn(?:'|&#x27;)t in the working proposal: add the whole group or none of it/);
    expect(card).toMatch(/<input type="checkbox"[^>]*disabled=""[^>]*data-testid="trade-group-approve"/);
  });
  it("All recommendations view: the same group, partly in the working proposal, can't be approved either (Codex review of 0338a02)", async () => {
    const { legs } = await addedToProposal(m);
    const group = legs.filter((x) => x.allocationLeg?.groupId === legs[0].allocationLeg!.groupId);
    store(m).rejectRecommendation(group[0].id);
    store(m).reopenRecommendation(group[0].id);
    (globalThis as { window: { location: { search: string } } }).window.location.search = "?view=all";
    try {
      const html = page();
      const start = html.indexOf('data-testid="trade-group"');
      const card = html.slice(start, html.indexOf('data-testid="trade-group"', start + 1));
      expect(card).toContain('data-testid="trade-group-blocked"');
      expect(card).toMatch(/isn(?:'|&#x27;)t in the working proposal: add the whole group or none of it/);
      expect(card).toMatch(/<input type="checkbox"[^>]*disabled=""[^>]*data-testid="trade-group-approve"/);
    } finally {
      (globalThis as { window: { location: { search: string } } }).window.location.search = "";
    }
  });
});
