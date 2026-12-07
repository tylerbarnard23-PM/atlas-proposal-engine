import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import type { Recommendation } from "@/domain/types";
import { ACC, BONDS, CASH, EQUITY, NOW, load, portfolio, store, textOf, type M } from "./support/allocationFixture";

// Recommendation builder (#128's second slice). The editor shows current value, proposed value, net change and
// the account supplying the cash beside the action, from the one engine simulation; the saved card and the PDF
// print the same text. A reasoned Keep current can be approved and issued; one without a reason, or beside
// approved changes, can't. Fictional one-account portfolio: USD 500,000, of which USD 25,000 is cash.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

const storage = vi.hoisted(() => {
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
  (globalThis as { window?: unknown }).window = { localStorage: s, location: { search: "" } };
  return s;
});

beforeEach(() => {
  vi.resetModules();
  storage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const T = "2026-11-27T12:00:00Z";
const rec = (id: string, patch: Partial<Recommendation>): Recommendation => ({
  id,
  title: id,
  type: "increase",
  currency: "USD",
  rationale: "Fictional rationale.",
  priority: "medium",
  status: "draft",
  includeInPdf: true,
  approvedByAdvisor: false,
  createdAt: T,
  updatedAt: T,
  ...patch,
});
const buyBonds = (id: string, amount: number, approved = false) =>
  rec(id, { title: `Add ${amount.toLocaleString("en-US")} to the core bond fund`, relatedHoldingId: BONDS, relatedAccountId: ACC, actionAmount: amount, actionAmountUnit: "amount", approvedByAdvisor: approved, status: approved ? "approved" : "draft" });

async function engines() {
  return {
    ...(await import("@/engines/recommendationPreview")),
    ...(await import("@/engines/complianceEngine")),
    ...(await import("@/engines/keepCurrent")),
    ...(await import("@/engines/bulkApproval")),
    ...(await import("@/components/recommendations/recEffect")),
    RecPreview: (await import("@/components/recommendations/RecPreview")).RecPreview,
  };
}

/** The editor's preview of `r`, as the Recommendations page computes it. */
function previewOf(m: M, e: Awaited<ReturnType<typeof engines>>, r: Recommendation) {
  const s = store(m);
  return e.previewRecommendation({ rec: r, holdings: m.normalizeHoldings(s.holdings, s.fxRates, "USD"), recommendations: s.recommendations, accounts: s.accounts, fx: { reportingCurrency: "USD", rates: s.fxRates, now: NOW }, sourceDocuments: s.sourceDocuments });
}
const panel = (m: M, e: Awaited<ReturnType<typeof engines>>, r: Recommendation) => textOf(m.renderToStaticMarkup(React.createElement(e.RecPreview, { preview: previewOf(m, e, r) })));
function readiness(m: M, e: Awaited<ReturnType<typeof engines>>) {
  const s = store(m);
  return e.evaluateWorkspaceReadiness({ ...s, drafts: [s.workingDraft, ...s.alternatives], sourceDocuments: s.sourceDocuments.map(m.forReadiness), now: NOW } as never);
}
const check = (checks: { code: string; passed: boolean; detail?: string }[], code: string) => checks.find((c) => c.code === code);
function issued(m: M, note: string) {
  const v = store(m).approveVersion(note);
  if (!v.ok) throw new Error(v.failing.join("; "));
  return textOf(m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, m.snapshotTemplateProps(v.snapshot, { variant: "final", presentation: "issued", timeZone: "UTC" }) as never)));
}

describe("effect and funding while editing", () => {
  it("a funded purchase: current, proposed, net change and the account whose cash pays for it", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    const draft = buyBonds("rec_funded", 20_000);
    const p = previewOf(m, e, draft);
    expect(p.funding).toMatchObject({ status: "funded", accounts: [{ id: ACC, name: "Fictional Taxable Account" }], withOthers: false, shortfalls: [] });
    expect(p.funding!.lines.map((l) => [l.holdingId, l.before, l.after])).toEqual([[CASH, 25_000, 5_000]]);
    expect(panel(m, e, draft)).toContain(
      "Current value $125,000.00 Proposed value $145,000.00 Net change +$20,000.00 +16.00% Funding account Fictional Taxable Account Cash $25,000.00 → $5,000.00"
    );
    expect(e.describeFunding(p.funding!, "USD")).toBe("Funded from Fictional Taxable Account: Cash $25,000.00 → $5,000.00");
    expect(p.warnings.filter((w) => w.kind === "shortfall")).toEqual([]);
  });

  it("an underfunded purchase names the account and its shortfall, and says it blocks the final PDF, before approval", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    const draft = buyBonds("rec_short", 40_000);
    const p = previewOf(m, e, draft);
    expect(p.funding).toMatchObject({ status: "underfunded", accounts: [{ id: ACC, name: "Fictional Taxable Account" }], withOthers: false });
    expect(p.funding!.shortfalls.map((s) => s.shortfall)).toEqual([15_000]);
    expect(panel(m, e, draft)).toContain(
      "Current value $125,000.00 Proposed value $165,000.00 Net change +$40,000.00 +32.00% Funding account (underfunded) Fictional Taxable Account short $15,000.00. Blocks the final PDF until it's funded."
    );
    expect(e.describeFunding(p.funding!, "USD")).toBe("Underfunded: Fictional Taxable Account short $15,000.00. Blocks the final PDF until it's funded.");
    // Not yet approved: the final PDF isn't blocked yet, and nothing was saved.
    expect(store(m).recommendations).toEqual([]);
    expect(check(readiness(m, e), "trades_funded")?.passed).toBe(true);
    // Approved as shown: readiness and version approval refuse it.
    store(m).upsertRecommendation({ ...draft, approvedByAdvisor: true, status: "approved" });
    expect(check(readiness(m, e), "trades_funded")).toMatchObject({ passed: false, detail: "Fictional Taxable Account short 15,000" });
    expect(store(m).approveVersion("Fictional: underfunded.").ok).toBe(false);
  });

  it("funded alone but short with the other approved recommendations, said separately", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    store(m).upsertRecommendation(buyBonds("rec_first", 20_000, true));
    const p = previewOf(m, e, rec("rec_second", { title: "Add to the equity fund", relatedHoldingId: EQUITY, relatedAccountId: ACC, actionAmount: 10_000, actionAmountUnit: "amount" }));
    expect(p.funding).toMatchObject({ status: "underfunded", withOthers: true });
    expect(p.funding!.shortfalls.map((s) => s.shortfall)).toEqual([5_000]);
    expect(e.describeFunding(p.funding!, "USD")).toBe("Underfunded: Fictional Taxable Account short $5,000.00 with the other approved recommendations. Blocks the final PDF until it's funded.");
  });

  it("a sale: the proceeds go to the account's cash", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    const draft = rec("rec_trim", { type: "reduce", title: "Trim the equity fund", relatedHoldingId: EQUITY, relatedAccountId: ACC, actionAmount: 30_000, actionAmountUnit: "amount" });
    const p = previewOf(m, e, draft);
    expect(p.funding).toMatchObject({ status: "proceeds", accounts: [{ id: ACC, name: "Fictional Taxable Account" }] });
    expect(panel(m, e, draft)).toContain("Net change −$30,000.00 −8.57% Cash goes to Fictional Taxable Account Cash $25,000.00 → $55,000.00");
    expect(e.describeFunding(p.funding!, "USD")).toBe("Proceeds to Fictional Taxable Account: Cash $25,000.00 → $55,000.00");
  });

  it("no cash moves and nothing simulated: no funding is claimed", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    expect(previewOf(m, e, rec("rec_none", { relatedHoldingId: BONDS, relatedAccountId: ACC })).funding).toMatchObject({ status: "none", accounts: [] });
    expect(previewOf(m, e, rec("rec_adv", { type: "custom", title: "Advisory only" })).funding).toBeNull();
  });

  it("the issued PDF prints the editor's figures and funding for an approved purchase", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    store(m).upsertRecommendation(buyBonds("rec_funded", 20_000, true));
    const p = previewOf(m, e, store(m).recommendations[0]);
    const text = issued(m, "Fictional: funded purchase.");
    expect(text).toContain("Fictional Core Bond Fund Current value Proposed value Net change Fictional Taxable Account $125,000.00 $145,000.00 +$20,000.00 (+16.00%)");
    // The same function and the same simulation as the card and the editor.
    expect(text).toContain(e.describeFunding(p.funding!, "USD"));
    expect(text).toContain("Funded from Fictional Taxable Account: Cash $25,000.00 → $5,000.00");
  });
});

describe("a reasoned Keep current proposal", () => {
  const keep = (rationale: string, approved = true): Recommendation =>
    rec("rec_keep", { type: "hold", title: "Keep current holdings", rationale, approvedByAdvisor: approved, status: approved ? "approved" : "draft" });

  it("is recognized by its shape: a portfolio-wide hold, as Stratovell AI's maintain outcome already is", async () => {
    const e = await engines();
    expect(e.isKeepCurrent(keep("x"))).toBe(true);
    expect(e.isKeepCurrent(rec("h", { type: "hold", relatedHoldingId: BONDS }))).toBe(false);
    expect(e.isKeepCurrent(rec("h", { type: "hold", relatedAccountId: ACC }))).toBe(false);
    expect(e.isKeepCurrent(rec("h", { type: "custom" }))).toBe(false);
    const draft = e.keepCurrentDraft(rec("new", { type: "custom", title: "", rationale: "", includeInPdf: false }));
    expect(draft).toMatchObject({ type: "hold", title: "Keep current holdings", rationale: "", approvedByAdvisor: false, includeInPdf: true });
    expect(e.isKeepCurrent(draft)).toBe(true);
  });

  it("with a reason, it is approved and issued; the PDF says no changes are recommended and why", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    const reason = "The current 70/25/5 mix already fits the client's twenty-year growth objective and high loss ability; trading now would only add cost.";
    store(m).upsertRecommendation(keep(reason));
    const checks = readiness(m, e);
    expect(check(checks, "keep_current")).toMatchObject({ passed: true });
    expect(check(checks, "approved_recs")?.passed).toBe(true);
    const holdingsBefore = JSON.stringify(store(m).holdings);
    const text = issued(m, "Fictional: keep current.");
    expect(text).toContain(`No changes are recommended The advisor recommends keeping the current holdings: ${reason}`);
    expect(text).not.toContain("Final PDF can't be issued");
    expect(JSON.stringify(store(m).holdings)).toBe(holdingsBefore);
  });

  it("without a reason, it can't be issued, and bulk approval leaves it out", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    store(m).upsertRecommendation(keep("   "));
    expect(check(readiness(m, e), "keep_current")).toMatchObject({
      passed: false,
      detail: "“Keep current holdings” has no reason: add why the current holdings are kept on its card in Recommendations",
    });
    expect(store(m).approveVersion("Fictional: no reason.").ok).toBe(false);
    expect(e.bulkApproval([keep("", false)]).eligible).toEqual([]);
    expect(e.bulkApproval([{ ...keep("A reason.", false), origin: { kind: "advisor" } }]).eligible.map((r) => r.id)).toEqual(["rec_keep"]);
  });

  it("beside an approved change, it can't be issued: the check names the change", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    store(m).upsertRecommendation(keep("Fits the brief."));
    store(m).upsertRecommendation(buyBonds("rec_funded", 20_000, true));
    expect(check(readiness(m, e), "keep_current")).toMatchObject({
      passed: false,
      detail: "“Keep current holdings” keeps the current holdings, but 1 other approved recommendation changes them: “Add 20,000 to the core bond fund”. Unapprove the Keep current or the changes",
    });
    expect(store(m).approveVersion("Fictional: contradiction.").ok).toBe(false);
    // An advisory note beside it doesn't change holdings, so it doesn't contradict it.
    store(m).upsertRecommendation({ ...buyBonds("rec_funded", 20_000), approvedByAdvisor: false, status: "draft" });
    store(m).upsertRecommendation(rec("rec_note", { type: "custom", title: "Review beneficiaries", approvedByAdvisor: true, status: "approved" }));
    expect(check(readiness(m, e), "keep_current")?.passed).toBe(true);
  });

  it("isn't listed when no Keep current is approved", async () => {
    const m = await load();
    const e = await engines();
    portfolio(m, "growth");
    store(m).upsertRecommendation(keep("", false));
    expect(check(readiness(m, e), "keep_current")).toBeUndefined();
  });
});

describe("the PDF's no-change statement", () => {
  it("isn't printed when the Keep current is left out of the document", async () => {
    const m = await load();
    portfolio(m, "growth");
    store(m).upsertRecommendation(rec("rec_keep", { type: "hold", title: "Keep current holdings", rationale: "Fits the brief.", approvedByAdvisor: true, status: "approved", includeInPdf: false }));
    store(m).upsertRecommendation(rec("rec_note", { type: "custom", title: "Review beneficiaries", approvedByAdvisor: true, status: "approved" }));
    const text = issued(m, "Fictional: keep current left out.");
    expect(text).not.toContain("No changes are recommended");
    expect(text).toContain("Review beneficiaries");
  });
});
