import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import type { Recommendation } from "@/domain/types";
import { readinessPillState } from "@/engines/deliverState";
import type { ProposalFacts } from "@/engines/proposalStatus";

// Final usability task 3 (docs/roadmap/FINAL_USABILITY.md): the Recommendations screen as a short list, one row per
// recommendation with its details on demand; the Approved checkbox as the one approval state (no status dropdown); the
// advisor's client-facing control kept and relabelled in plain English; the types grouped without removing any; and one
// "Approve version" action. Through the real store and the real page. Synthetic data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useSearchParams: () => new URLSearchParams(""), usePathname: () => "/recommendations", useRouter: () => ({ replace() {}, push() {}, prefetch() {} }) }));
const storage = vi.hoisted(() => {
  const data = new Map<string, string>();
  const s = { getItem: (k: string) => (data.has(k) ? data.get(k)! : null), setItem: (k: string, v: string) => void data.set(k, String(v)), removeItem: (k: string) => void data.delete(k), clear: () => data.clear(), key: (i: number) => [...data.keys()][i] ?? null, get length() { return data.size; } };
  (globalThis as { window?: unknown }).window = { localStorage: s, location: { search: "", href: "http://localhost/", pathname: "/", hash: "" }, history: { pushState() {}, replaceState() {} } };
  return s;
});

async function load() {
  return {
    ...(await import("react-dom/server")),
    ...(await import("@/store/useStore")),
    ...(await import("@/engines/recommendationAmounts")),
    RecommendationsPage: (await import("@/app/recommendations/page")).default,
    ...(await import("@/components/recommendations/RecForm")),
    ...(await import("@/domain/recommendationTypes")),
  };
}
type M = Awaited<ReturnType<typeof load>>;
const store = (m: M) => m.useAtlasStore.getState();
const page = (m: M) => {
  m.useAtlasStore.setState({ hasHydrated: true });
  return m.renderToStaticMarkup(React.createElement(m.RecommendationsPage));
};

const ADVISOR = "rec_pr2_advisor";
const CLAUDE = "rec_pr2_claude";
function workspace(m: M) {
  const base = m.newRecommendation("USD");
  const recs: Recommendation[] = [
    { ...base, id: ADVISOR, title: "Trim the fictional equity fund", type: "reduce_concentration", rationale: "Fictional rationale A.", origin: { kind: "advisor" }, includeInPdf: false },
    { ...base, id: CLAUDE, title: "Raise cash for the fictional reserve", type: "raise_cash", rationale: "Fictional rationale B.", origin: { kind: "claude", models: ["fictional"] }, includeInPdf: true },
  ];
  m.useAtlasStore.setState({ recommendations: recs });
  for (const r of recs) store(m).setDraftMember(r.id, true);
  return recs;
}
const segment = (html: string, from: string, to: string) => {
  const a = html.indexOf(from);
  return a < 0 ? "" : html.slice(a, html.indexOf(to, a) < 0 ? undefined : html.indexOf(to, a));
};

beforeEach(() => {
  vi.resetModules();
  storage.clear();
});
afterEach(() => vi.useRealTimers());

// FINAL_UI_UX_POLISH_PLAN.md, PR 2 (8a, 8m): one primary action in the review header, the rest under More actions;
// Reject on the card itself; the top bar's pill follows the share-first rule. Fictional data only.

describe("8a: one primary action in the review header", () => {
  it("Approve version is the one primary button; Keep current holdings and New recommendation are under More actions", async () => {
    const m = await load();
    workspace(m);
    // The header's actions end with Approve version (the view toggle below them has its own primary style).
    const html = page(m);
    const header = html.slice(html.indexOf('data-testid="rec-header-actions"'), html.indexOf("</button>", html.indexOf('data-testid="approve-version"')));
    expect(header).not.toBe("");
    expect(header.match(/bg-navy-700/g)).toHaveLength(1);
    expect(header).toMatch(/<button[^>]*data-testid="approve-version"[^>]*class="[^"]*bg-navy-700|<button[^>]*class="[^"]*bg-navy-700[^"]*"[^>]*data-testid="approve-version"/);
    expect(header).toMatch(/<button[^>]*aria-expanded="false"[^>]*data-testid="more-actions"|<button[^>]*data-testid="more-actions"[^>]*aria-expanded="false"/);
    expect(header).not.toContain("Keep current holdings");
    expect(header).not.toContain("New recommendation");
  });
});

describe("8a: Reject is one click on the card", () => {
  it("each pending card has a Reject button outside its collapsed details", async () => {
    const m = await load();
    workspace(m);
    const html = page(m);
    for (const id of [ADVISOR, CLAUDE]) {
      const card = segment(html, `id="rec-${id}"`, 'data-testid="rec-details"');
      expect(card, id).toMatch(/data-testid="rec-reject"/);
    }
  });
});

describe("8m: the top bar's pill follows the share-first rule", () => {
  const facts = { shared: true, shareFailed: false, unsharedChanges: true, questionOpen: false, draftReturned: false, pending: 0, approved: 3, approvedHidden: 0, retrieved: true, approvedStale: true, latest: { id: "s1", version: 1, current: false, finalIssued: false }, shareFirst: true } as ProposalFacts;
  const view = { ready: true, count: 0 };
  it("says there is an update to share, not that version 2 is ready to approve", () => {
    expect(readinessPillState(view, facts.latest, facts)).toEqual({ tone: "warning", text: "Update to share with Claude" });
  });
  it("without the rule, the pill is unchanged", () => {
    expect(readinessPillState(view, facts.latest, { ...facts, shareFirst: false })).toEqual({ tone: "positive", text: "Ready to approve version 2" });
  });
  // Release-candidate journey (24 Dec): the client's time horizon changed after version 1. The approved strategy then
  // needs re-review (a Proposal-stage check), and the next step still says to share the update first. The pill read
  // "Final PDF: 1 to resolve" and opened the readiness list, so the two disagreed.
  const brief = { notDiscussed: 0, unreviewed: 0, conflicts: [] };
  const fail = (code: string) => ({ code, label: code, passed: false }) as never;
  it("with only a Proposal-stage check open, the pill and the next step both say to share the update", async () => {
    const { readinessTasks } = await import("@/engines/readinessTasks");
    const { nextAction } = await import("@/engines/nextAction");
    const open = readinessTasks([fail("allocation_current")], brief);
    expect(open.ready).toBe(false);
    expect(nextAction({ holdings: 12, view: open, latest: facts.latest, proposal: facts }).button).toBe("Share the update");
    expect(readinessPillState(open, facts.latest, facts)).toEqual({ tone: "warning", text: "Update to share with Claude" });
  });
  it("a Client or Portfolio check still comes first, in the pill and in the next step", async () => {
    const { readinessTasks } = await import("@/engines/readinessTasks");
    const { nextAction } = await import("@/engines/nextAction");
    const open = readinessTasks([fail("allocation_current"), fail("stale_valuations")], brief);
    expect(nextAction({ holdings: 12, view: open, latest: facts.latest, proposal: facts }).button).not.toBe("Share the update");
    expect(readinessPillState(open, facts.latest, facts)).toEqual({ tone: "warning", text: "Final PDF: 2 to resolve" });
  });
  it("the share-first pill opens the share step, not the readiness list", async () => {
    const src = (await import("node:fs")).readFileSync("src/components/layout/ReadinessPill.tsx", "utf8");
    expect(src).toMatch(/SHARE_FIRST_PILL/);
  });
});

describe("8m: one button per remedy in the readiness list", () => {
  const fail = (code: string, detail?: string) => ({ code, label: code, passed: false, ...(detail ? { detail } : {}) }) as never;
  const brief = { notDiscussed: 0, unreviewed: 0, conflicts: [] };
  it("folds checks that share a remedy (same action and target) into one row, keeping the count", async () => {
    const { readinessTasks, foldReadiness } = await import("@/engines/readinessTasks");
    const view = readinessTasks([fail("stale_valuations"), fail("market_data"), fail("advisor_profile")], brief);
    expect(view.count).toBe(3);
    const rows = foldReadiness(view.byStage.portfolio);
    expect(rows).toHaveLength(1);
    expect(rows[0].map((i) => i.code)).toEqual(["stale_valuations", "market_data"]);
  });
  it("each row's button says what it does, in the engine's words, not a generic Fix", async () => {
    const { readinessTasks } = await import("@/engines/readinessTasks");
    const { ReadinessGroups } = await import("@/components/proposal/ReadinessPanel");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const view = readinessTasks([fail("stale_valuations"), fail("market_data"), fail("advisor_profile")], brief);
    const html = renderToStaticMarkup(React.createElement(ReadinessGroups, { view }));
    const buttons = [...html.matchAll(/<a [^>]*data-testid="readiness-go"[^>]*>(.*?)<\/a>/g)].map((x) => x[1].replace(/<[^>]+>/g, "").trim());
    expect(buttons).toEqual(["Review values", "Add your details"]);
    // Both folded items are still listed.
    expect(html).toContain('data-code="stale_valuations"');
    expect(html).toContain('data-code="market_data"');
  });
  it("optional and information items name their action too (browser run: Discuss 8 recommended questions read Open)", async () => {
    const { readinessTasks } = await import("@/engines/readinessTasks");
    const view = readinessTasks([], { notDiscussed: 2, unreviewed: 1, conflicts: ["Wants growth but cannot accept losses"] });
    const extra = [...view.optional, ...view.info];
    expect(extra.map((i) => i.code).sort()).toEqual(["brief_conflicts", "brief_not_discussed", "brief_unreviewed"]);
    expect(Object.fromEntries(extra.map((i) => [i.code, i.action]))).toEqual({
      brief_not_discussed: "Discuss the questions",
      brief_unreviewed: "Review the answers",
      brief_conflicts: "See the conflicts",
    });
  });
  it("an approved version's actions outside every proposal: the button prepares the next proposal", async () => {
    const { readinessTasks } = await import("@/engines/readinessTasks");
    const { NEXT_PROPOSAL_HREF } = await import("@/engines/nextAction");
    const item = readinessTasks([fail("approved_in_proposal")], brief).required[0];
    expect(item).toMatchObject({ action: "Prepare the next proposal", href: NEXT_PROPOSAL_HREF });
  });
});

describe("8l: the approval dialog fits the window (browser run: with the figures, Approve fell below a 900px window)", () => {
  it("the dialog box is limited to the window's height and scrolls", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync("src/components/recommendations/ApproveVersion.tsx", "utf8");
    const box = src.match(/role="dialog"[^>]*className="([^"]+)"/)?.[1] ?? "";
    expect(box).toMatch(/max-h-\[calc\(100dvh-2rem\)\]/);
    expect(box).toMatch(/overflow-y-auto/);
  });
  it("the include box names the explanations only where no list shows them", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync("src/components/recommendations/ApproveVersion.tsx", "utf8");
    expect(src).toMatch(/includeBox\(\{ named: true \}\)/);
    expect(src).toMatch(/includeBox\(\{ named: false \}\)/);
  });
  it("the More actions menu opens from its button's left edge and never wider than the window", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync("src/components/recommendations/MoreActions.tsx", "utf8");
    const list = /<ul[^>]*data-testid="more-actions-list"/.exec(src)?.[0] ?? "";
    expect(list).toMatch(/\bleft-0\b/);
    expect(list).not.toMatch(/\bright-0\b/);
    expect(list).toMatch(/max-w-\[calc\(100vw-2rem\)\]/);
  });
});
