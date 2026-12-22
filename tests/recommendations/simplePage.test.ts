import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as React from "react";
import type { Recommendation, RecommendationType } from "@/domain/types";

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
const form = (m: M, value: Recommendation) =>
  m.renderToStaticMarkup(React.createElement(m.RecForm, { value, wasApproved: false, onChange: () => {}, onSave: () => {}, onRemove: () => {} }));

/** Every recommendation type the domain allows, as stored (src/domain/types.ts). */
const ALL_TYPES: RecommendationType[] = [
  "buy", "sell", "hold", "reduce", "increase", "rebalance", "transfer",
  "consolidate_accounts", "tax_loss_harvest", "improve_asset_location",
  "currency_hedge", "replace_high_fee_fund", "increase_diversification",
  "reduce_concentration", "raise_cash", "add_income_strategy",
  "add_downside_protection", "add_insurance_coverage", "adjust_risk_level",
  "refinance_liability", "pay_down_debt", "review_private_valuation",
  "review_source_data", "refresh_market_data", "request_updated_statement",
  "custom",
];

const ADVISOR = "rec_t3_advisor";
const CLAUDE = "rec_t3_claude";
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

beforeEach(() => {
  vi.resetModules();
  storage.clear();
});
afterEach(() => vi.useRealTimers());

describe("one approval state, no status dropdown, no 'math toggle'", () => {
  it("the page renders no status select and no 'math toggle' text; the editor neither", async () => {
    const m = await load();
    const [rec] = workspace(m);
    const html = page(m);
    const editor = form(m, rec);
    for (const markup of [html, editor]) {
      expect(markup).not.toMatch(/<select[^>]*name="status"/);
      expect(markup.toLowerCase()).not.toContain("math toggle");
    }
    // The source files never say it either.
    expect(fs.readFileSync("src/app/recommendations/page.tsx", "utf8").toLowerCase()).not.toContain("math toggle");
    expect(fs.readFileSync("src/components/recommendations/RecForm.tsx", "utf8").toLowerCase()).not.toContain("math toggle");
    // The editor's one approval control.
    expect(editor).toContain('data-testid="rec-form-approved"');
    expect(editor).not.toContain(">Advisor approved<");
  });

  it("the progress values approval doesn't carry (draft, needs review, implemented) stay reachable under More options", async () => {
    const m = await load();
    const [rec] = workspace(m);
    const editor = form(m, { ...rec, status: "needs_review" });
    expect(editor).toMatch(/<details[^>]*data-testid="rec-form-more"/);
    const more = editor.slice(editor.indexOf('data-testid="rec-form-more"'));
    expect(more).toContain('value="draft"');
    expect(more).toContain('value="needs_review"');
    // Approved and rejected are the checkbox's and Reject's, never set from this list.
    expect(more).not.toMatch(/<option[^>]*value="excluded"/);
    const approved = form(m, { ...rec, approvedByAdvisor: true, status: "approved" });
    const more2 = approved.slice(approved.indexOf('data-testid="rec-form-more"'));
    expect(more2).toContain('value="implemented"');
  });
});

describe("the advisor's client-facing control is kept, in plain English", () => {
  it("each row and the editor say 'Show in client proposal'; the stored value is shown as it is", async () => {
    const m = await load();
    const recs = workspace(m);
    const html = page(m);
    for (const r of recs) {
      const row = html.slice(html.indexOf(`id="rec-${r.id}"`));
      const toggle = row.slice(row.indexOf('data-testid="rec-client-facing"'));
      expect(toggle).toContain("Show in client proposal");
      const input = toggle.slice(toggle.lastIndexOf("<input", toggle.indexOf("Show in client proposal")), toggle.indexOf(">", toggle.lastIndexOf("<input", toggle.indexOf("Show in client proposal"))) + 1);
      expect(/\schecked=""/.test(input), r.id).toBe(r.includeInPdf);
    }
    const editor = form(m, recs[0]);
    expect(editor).toContain("Show this explanation in the client proposal");
    // Rendering never changes a record.
    expect(store(m).recommendations).toEqual(recs.map((r) => expect.objectContaining({ id: r.id, includeInPdf: r.includeInPdf, approvedByAdvisor: false })));
  });

  it("a new recommendation still starts out of the client proposal; Keep current still starts in it", async () => {
    const m = await load();
    expect(m.newRecommendation("USD").includeInPdf).toBe(false);
    const { keepCurrentDraft } = await import("@/engines/keepCurrent");
    expect(keepCurrentDraft(m.newRecommendation("USD")).includeInPdf).toBe(true);
  });
});

describe("types grouped, none removed", () => {
  it("every existing type is selectable in the editor, under a small number of sentence-case groups, with its stored value", async () => {
    const m = await load();
    const [rec] = workspace(m);
    const editor = form(m, rec);
    const picker = editor.slice(editor.indexOf('data-testid="rec-type"'), editor.indexOf("</select>", editor.indexOf('data-testid="rec-type"')));
    const values = [...picker.matchAll(/<option[^>]*value="([^"]+)"/g)].map((x) => x[1]);
    expect(values.sort()).toEqual([...ALL_TYPES].sort());
    const groups = [...picker.matchAll(/<optgroup label="([^"]+)"/g)].map((x) => x[1]);
    expect(groups.length).toBeGreaterThanOrEqual(4);
    expect(groups.length).toBeLessThanOrEqual(7);
    for (const g of groups) expect(g, g).toMatch(/^[A-Z][^A-Z]*$/); // sentence case
    // Labels are sentence case and never the raw snake_case value.
    const labels = [...picker.matchAll(/<option[^>]*>([^<]+)<\/option>/g)].map((x) => x[1]);
    for (const l of labels) expect(l, l).toMatch(/^[A-Z][^_]*$/);
    // The domain list covers the union exactly, each type once.
    expect(m.RECOMMENDATION_TYPE_GROUPS.flatMap((g) => g.types).sort()).toEqual([...ALL_TYPES].sort());
  });

  it("a record of any type opens in the editor with its type selected and is never re-typed", async () => {
    const m = await load();
    const [rec] = workspace(m);
    for (const t of ALL_TYPES) {
      const editor = form(m, { ...rec, type: t });
      expect(editor, t).toMatch(new RegExp(`<option value="${t}" selected=""`));
    }
  });
});

describe("a short list with one Approve version action", () => {
  it("one row per recommendation, details collapsed, one 'Approve version' button and no 'Approve all eligible'", async () => {
    const m = await load();
    workspace(m);
    const html = page(m);
    expect([...html.matchAll(/\sid="rec-([^"]+)"/g)].map((x) => x[1]).sort()).toEqual([ADVISOR, CLAUDE].sort());
    const details = [...html.matchAll(/<details[^>]*data-testid="rec-details"[^>]*>/g)].map((x) => x[0]);
    expect(details).toHaveLength(2);
    for (const d of details) expect(d).not.toMatch(/\sopen/);
    expect(html.match(/data-testid="approve-version"/g)).toHaveLength(1);
    expect(html).toContain("Approve version 1");
    expect(html).not.toContain("Approve all eligible");
    expect(html).not.toMatch(/Recommendation Builder|Include-in-PDF/);
  });
});

describe("final polish P1: Include all eligible", () => {
  it("offers one action for the eligible records not yet shown, beside Approve version", async () => {
    const m = await load();
    workspace(m);
    const html = page(m);
    // The advisor record isn't shown yet; the Claude record already is.
    expect(html).toContain('data-testid="include-all-eligible"');
    expect(html).toMatch(/Include all eligible \(<!-- -->1<!-- -->\)|Include all eligible \(1\)/);
    expect(html.indexOf('data-testid="include-all-eligible"')).toBeLessThan(html.indexOf('data-testid="approve-version"'));
  });
  it("is not offered once every eligible record is shown", async () => {
    const m = await load();
    const recs = workspace(m);
    for (const r of recs) store(m).upsertRecommendation({ ...store(m).recommendations.find((x) => x.id === r.id)!, includeInPdf: true });
    expect(page(m)).not.toContain('data-testid="include-all-eligible"');
  });
});
