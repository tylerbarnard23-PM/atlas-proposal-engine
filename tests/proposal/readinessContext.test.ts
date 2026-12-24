import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import * as fs from "node:fs";
import * as path from "node:path";
import type { ApprovedSnapshot, ComplianceCheck, Holding, Recommendation } from "@/domain/types";
import type { ProposalFacts } from "@/engines/proposalStatus";

// Final usability task 7: readiness messages that fit the step. Before any portfolio evidence (no accounts and no
// holdings) the pill says "Start by adding a statement", with no count; an advisor who entered accounts or holdings by
// hand gets the normal guidance. The one full list is on Deliver › Approve & present; the PDF tab (and Contents and the
// engagement overview) show one line linking to it. Presentation only: the evaluator, the blocker set and the final-PDF
// route return exactly what they returned at 1502d73. Fictional data only; no provider call.

vi.mock("puppeteer-core", async () => (await import("../support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("../support/fakeChromium")).chromiumPathModule);
vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));
const nav = vi.hoisted(() => ({ search: "", pathname: "/engagement/deliver/documents" }));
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

const NOW = new Date("2026-12-19T12:00:00Z");
const DAY = "2026-12-10";
const LIST = "/engagement/deliver/review#readiness";

async function load() {
  return {
    ...(await import("react-dom/server")),
    ...(await import("@/store/useStore")),
    ...(await import("@/store/blankWorkspace")),
    ...(await import("@/engines/complianceEngine")),
    ...(await import("@/engines/normalizationEngine")),
    ...(await import("@/engines/readinessTasks")),
    ...(await import("@/engines/nextAction")),
    ...(await import("@/engines/deliverState")),
    ...(await import("@/lib/returnLink")),
    ...(await import("@/data/seedAccounts")),
    ...(await import("@/data/seedHoldings")),
    panel: await import("@/components/proposal/ReadinessPanel"),
    pill: await import("@/components/layout/ReadinessPill"),
  };
}
type M = Awaited<ReturnType<typeof load>>;
type W = ReturnType<M["blankWorkspace"]>;

// The fixtures: a new engagement, one with a fictional client named, one entered by hand (accounts only, then an
// account and a holding, no statement), one with a Keep current approved without its reason, and the seeded sample.
const named = (m: M): W => {
  const s = m.blankWorkspace();
  s.client = { ...s.client, fullName: "Ada Fictional" };
  return s;
};
const accountsOnly = (m: M): W => {
  const s = named(m);
  s.accounts = [{ id: "acc_manual1", name: "Fictional brokerage", type: "brokerage", baseCurrency: "USD", country: "US", asOf: DAY, createdAt: `${DAY}T00:00:00.000Z`, updatedAt: `${DAY}T00:00:00.000Z` }];
  return s;
};
/** A holding entered by hand, as Statements › Manual entry saves it. */
const MANUAL_HOLDING: Holding = { id: "h_manual1", accountId: "acc_manual1", assetName: "Fictional Index Fund", identifier: { type: "ticker", value: "FICT" }, assetClass: "equity", country: "US", currency: "USD", quantity: 100, price: 50, nativeMarketValue: 5000, valuationDate: DAY, valuationSource: { kind: "advisor_entered", asOf: DAY, confidence: "high" }, quoteType: "advisor_entered", priceFreshness: "manual", advisorVerification: "advisor_reviewed", isLiability: false, dataQuality: [], createdAt: `${DAY}T00:00:00.000Z`, updatedAt: `${DAY}T00:00:00.000Z` };
const manual = (m: M): W => ({ ...accountsOnly(m), holdings: [MANUAL_HOLDING] });
const KEEP: Recommendation = { id: "rec_keep", title: "Keep current holdings", type: "hold", currency: "USD", rationale: "", priority: "medium", status: "approved", includeInPdf: true, approvedByAdvisor: true, createdAt: `${DAY}T00:00:00.000Z`, updatedAt: `${DAY}T00:00:00.000Z` } as Recommendation;
const manualKeep = (m: M): W => ({ ...manual(m), recommendations: [KEEP] });
const seeded = (m: M): W => ({ ...named(m), accounts: m.SEED_ACCOUNTS, holdings: m.SEED_HOLDINGS });

const checksOf = (m: M, s: W) =>
  m.evaluateWorkspaceReadiness({ drafts: [s.workingDraft, ...s.alternatives], client: s.client, advisor: s.advisor, accounts: s.accounts, holdings: m.normalizeHoldings(s.holdings, s.fxRates, s.client.proposalOutputCurrency), recommendations: s.recommendations, disclosures: s.disclosures, fxRates: s.fxRates, sourceDocuments: s.sourceDocuments, fxConfirmation: s.fxConfirmation, now: NOW, classifications: s.classifications });
const viewOf = (m: M, s: W) => m.readinessTasks(checksOf(m, s), m.briefFactsOf(s.client, m.normalizeHoldings(s.holdings, s.fxRates, s.client.proposalOutputCurrency)));
/** The same view with only these checks failing (real codes, so real items and links). */
const only = (m: M, s: W, codes: string[]) => m.readinessTasks(checksOf(m, s).map((c): ComplianceCheck => ({ ...c, passed: !codes.includes(c.code) })), { notDiscussed: 0, unreviewed: 0, conflicts: [] });
const facts = (p: Partial<ProposalFacts>): ProposalFacts => ({ shared: false, shareFailed: false, unsharedChanges: false, questionOpen: false, draftReturned: false, pending: 0, approved: 0, approvedHidden: 0, retrieved: false, approvedStale: false, latest: null, ...p });
const textOf = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

beforeEach(() => {
  vi.resetModules();
  nav.search = "";
  nav.pathname = "/engagement/deliver/documents";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("no portfolio evidence yet: start by adding a statement", () => {
  it("evidence is any account or holding, never a statement document", async () => {
    const m = await load();
    expect(m.hasPortfolioEvidence({ accounts: 0, holdings: 0 })).toBe(false);
    expect(m.hasPortfolioEvidence({ accounts: 1, holdings: 0 })).toBe(true);
    expect(m.hasPortfolioEvidence({ accounts: 0, holdings: 3 })).toBe(true);
  });

  it("with no accounts and no holdings the pill reads Start by adding a statement, with no count", async () => {
    const m = await load();
    const v = viewOf(m, m.blankWorkspace());
    expect(v.count).toBeGreaterThan(0);
    const pill = m.readinessPillState(v, null, undefined, false);
    expect(pill).toEqual({ tone: "start", text: "Start by adding a statement" });
    expect(pill.text).not.toMatch(/\d/);
  });

  it("the pill leads to the statement step, where manual entry stays reachable", async () => {
    const m = await load();
    m.useAtlasStore.setState({ ...m.blankWorkspace(), hasHydrated: true });
    const html = m.renderToStaticMarkup(React.createElement(m.pill.ReadinessPill));
    expect(textOf(html)).toBe("Start by adding a statement");
    expect(html).toContain('href="/onboarding"');
    expect(html).not.toContain("to resolve");
    expect(html).not.toContain('data-testid="readiness-menu"');
    // The statement step keeps its way to enter holdings by hand.
    expect(fs.readFileSync("src/app/onboarding/page.tsx", "utf8")).toMatch(/href="\/engagement\/portfolio\/accounts"[\s\S]{0,120}Enter holdings manually/);
  });

  it("the next step is unchanged: statement-first while there are no holdings, then the first item", async () => {
    const m = await load();
    // Review fix round 1: the next step keeps its 1502d73 contract (no accounts count) and its 1502d73 result.
    const BASE = { label: "Upload the client's statements", href: "/onboarding", stage: "portfolio", button: "Upload statements" };
    expect(m.nextAction({ holdings: 0, view: viewOf(m, m.blankWorkspace()), latest: null })).toEqual(BASE);
    // Accounts entered by hand, no holdings yet: the same step, to the page that keeps "Enter holdings manually".
    expect(m.nextAction({ holdings: 0, view: viewOf(m, accountsOnly(m)), latest: null })).toEqual(BASE);
    expect(fs.readFileSync("src/engines/nextAction.ts", "utf8")).not.toMatch(/interface NextActionInput \{[^}]*\baccounts\b/);
    for (const caller of ["src/hooks/useNextAction.ts", "src/engines/engagementSummary.ts"]) expect(fs.readFileSync(caller, "utf8"), caller).not.toMatch(/nextAction\(\{[^}]*accounts/);
    // A holding entered by hand: the first required item in stage order, as before.
    const v = viewOf(m, manual(m));
    const first = m.READINESS_STAGES.map((st) => v.byStage[st][0]).find(Boolean)!;
    expect(m.nextAction({ holdings: 1, view: v, latest: null })).toEqual({ label: first.todo, href: first.href, stage: first.stage, button: first.action });
  });

  it("the clients home row says the same for a new engagement", async () => {
    const { summarizeEngagement } = await import("@/engines/engagementSummary");
    const m = await load();
    const entry = { id: "eng_aaaaaaaaaaaaaaa1", key: "stratovell-engagement:eng_aaaaaaaaaaaaaaa1", clientId: "cli_x", label: null, createdAt: "2026-12-10T09:00:00.000Z", archivedAt: null, deletedAt: null };
    const row = summarizeEngagement(entry, JSON.stringify({ state: m.blankWorkspace(), version: m.STORE_VERSION }), { now: NOW });
    expect(row.pill).toEqual({ tone: "start", text: "Start by adding a statement" });
    expect(row.next).toEqual({ label: "Upload the client's statements", href: "/onboarding?e=eng_aaaaaaaaaaaaaaa1" });
    // Accounts entered by hand: the count in the pill, and the same statement-first Next as before.
    const typed = summarizeEngagement(entry, JSON.stringify({ state: accountsOnly(m), version: m.STORE_VERSION }), { now: NOW });
    expect(typed.pill?.text).toMatch(/^Final PDF: \d+ to resolve$/);
    expect(typed.next).toEqual({ label: "Upload the client's statements", href: "/onboarding?e=eng_aaaaaaaaaaaaaaa1" });
  });
});

describe("manual entry, without a statement, gets the normal guidance", () => {
  it.each([
    ["accounts only", accountsOnly],
    ["an account and a holding", manual],
  ])("%s: the pill shows the count, never Start by adding a statement", async (_what, make) => {
    const m = await load();
    const s = make(m);
    expect(s.sourceDocuments).toEqual([]);
    const v = viewOf(m, s);
    expect(m.readinessPillState(v, null, undefined, m.hasPortfolioEvidence({ accounts: s.accounts.length, holdings: s.holdings.length }))).toEqual({ tone: "warning", text: `Final PDF: ${v.count} to resolve` });
  });

  it("in the browser: the pill opens Deliver's list and lists nothing itself", async () => {
    const m = await load();
    m.useAtlasStore.setState({ ...manual(m), hasHydrated: true });
    const v = viewOf(m, manual(m));
    const html = m.renderToStaticMarkup(React.createElement(m.pill.ReadinessPill));
    expect(textOf(html)).toBe(`Final PDF: ${v.count} to resolve`);
    expect(html).toContain(`href="${LIST}"`);
    expect(html).not.toContain("aria-expanded");
    expect(html).not.toContain('data-testid="readiness-menu"');
    for (const i of v.required) expect(html).not.toContain(i.todo);
    expect(html).not.toContain("Start by adding a statement");
  });
});

describe("one full list, on Deliver", () => {
  it("the one line: what is left and a link to the list, the same count, never the items", async () => {
    const m = await load();
    expect(m.panel.readinessLine({ ready: false, count: 0, evidence: false })).toEqual({ tone: "start", text: "Start by adding a statement.", link: { href: "/onboarding", label: "Add a statement" } });
    expect(m.panel.readinessLine({ ready: false, count: 4, evidence: true })).toEqual({ tone: "warning", text: "4 to resolve before the final PDF.", link: { href: LIST, label: "See the list on Approve & present" } });
    expect(m.panel.readinessLine({ ready: true, count: 0, evidence: true })).toEqual({ tone: "positive", text: "Ready for the final PDF.", link: { href: "/engagement/deliver/review", label: "Approve & present" } });
  });

  it("the PDF tab shows one line that links to Deliver's list, and no list", async () => {
    const m = await load();
    m.useAtlasStore.setState({ ...manual(m), hasHydrated: true });
    const v = viewOf(m, manual(m));
    const { default: PdfPreviewPage } = await import("@/app/pdf-preview/page");
    const html = m.renderToStaticMarkup(React.createElement(PdfPreviewPage));
    expect(html.match(/data-testid="readiness-line"/g)?.length).toBe(1);
    expect(html).toContain(`href="${LIST}"`);
    expect(textOf(html)).toContain(`${v.count} to resolve before the final PDF.`);
    expect(html).not.toContain('data-testid="readiness-panel"');
    for (const i of v.required) expect(html).not.toContain(i.todo);
  });

  it("Deliver › Approve & present holds the full list, at the anchor the line and the pill open", async () => {
    const m = await load();
    nav.pathname = "/engagement/deliver/review";
    m.useAtlasStore.setState({ ...manual(m), hasHydrated: true });
    const v = viewOf(m, manual(m));
    const { default: ReviewPage } = await import("@/app/review/page");
    const html = m.renderToStaticMarkup(React.createElement(ReviewPage));
    expect(html).toContain('data-testid="readiness-panel"');
    expect(html).toMatch(/id="readiness"[^>]*data-testid="readiness-panel"|data-testid="readiness-panel"[^>]*id="readiness"/);
    for (const i of v.required) expect(html).toContain(`data-code="${i.code}"`);
  });

  it("no other screen renders the full list", () => {
    const pages = ["src/app/pdf-preview/page.tsx", "src/app/proposal-builder/page.tsx", "src/app/dashboard/page.tsx"];
    for (const p of pages) {
      const src = fs.readFileSync(p, "utf8");
      expect(src, p).not.toMatch(/<ReadinessPanel\b/);
      expect(src, p).toMatch(/<ReadinessLine\b/);
    }
    const users = fs
      .readdirSync("src", { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile() && /\.tsx$/.test(d.name))
      .map((d) => path.join(d.parentPath, d.name))
      .filter((f) => /<ReadinessPanel\b/.test(fs.readFileSync(f, "utf8")));
    expect(users).toEqual(["src/app/review/page.tsx"]);
  });
});

describe("what is preserved", () => {
  it("Claude's pending question keeps its place in the next step, with manual entry too", async () => {
    const m = await load();
    const s = manual(m);
    const proposalOnly = only(m, s, ["approved_recs"]);
    const q = facts({ shared: true, questionOpen: true });
    expect(m.nextAction({ holdings: 1, view: proposalOnly, latest: null, proposal: q })).toEqual({ label: "Answer Claude's question", href: "/engagement/proposal#question-answers", stage: "proposal", button: "Answer the question" });
    // Client and Portfolio items still come first, as before.
    expect(m.nextAction({ holdings: 1, view: only(m, s, ["client_profile", "approved_recs"]), latest: null, proposal: q }).label).toBe("Complete the client profile");
    // Once ready, the pill names the question, as before.
    expect(m.readinessPillState(only(m, s, []), null, q, true)).toEqual({ tone: "warning", text: "Claude's question to answer" });
  });

  it("Keep current: its reason is still asked for, in the list and the next step", async () => {
    const m = await load();
    const s = manualKeep(m);
    const v = viewOf(m, s);
    expect(v.byStage.proposal.map((i) => i.code)).toContain("keep_current");
    expect(m.readinessPillState(v, null, undefined, true).text).toBe(`Final PDF: ${v.count} to resolve`);
    expect(m.nextAction({ holdings: 1, view: only(m, s, ["keep_current"]), latest: null }).label).toBe("Give the reason for keeping current holdings");
  });

  it("an engagement with an issued version reads as before", async () => {
    const m = await load();
    const ready = only(m, manual(m), []);
    const issued = { id: "snap_v2", version: 2, current: true, finalIssued: true };
    expect(m.readinessPillState(ready, issued, facts({ approved: 3, latest: issued }), true)).toEqual({ tone: "positive", text: "Version 2 issued" });
    expect(m.nextAction({ holdings: 1, view: ready, latest: issued, proposal: facts({ approved: 3, latest: issued }) })).toEqual({ label: "Prepare the next proposal", href: "/engagement/proposal?step=review&next=1", stage: "proposal", button: "Prepare the next proposal" });
    const changed = { ...issued, current: false };
    expect(m.nextAction({ holdings: 1, view: ready, latest: changed }).label).toBe("Approve version 3");
    expect(m.readinessPillState(only(m, manual(m), ["approved_recs"]), changed, undefined, true)).toEqual({ tone: "warning", text: "Final PDF: 1 to resolve" });
  });

  it("an engagement with a version whose accounts and holdings were deleted keeps the count, never Start by adding a statement", async () => {
    const m = await load();
    const s = m.blankWorkspace();
    const v = viewOf(m, s);
    const approved = { id: "snap_v1", version: 1, current: false, finalIssued: false };
    const issued = { ...approved, finalIssued: true };
    for (const latest of [approved, issued]) expect(m.readinessPillState(v, latest, undefined, false)).toEqual({ tone: "warning", text: `Final PDF: ${v.count} to resolve` });
    // In the browser: the pill and the one line, from a stored version (an archived fictional one).
    const snapshot = JSON.parse(fs.readFileSync(path.join("tests", "fixtures", "allocation-aa1c1c2", "trade-only-eligible.version.json"), "utf8")) as ApprovedSnapshot;
    m.useAtlasStore.setState({ ...s, snapshots: [snapshot], hasHydrated: true });
    const pill = textOf(m.renderToStaticMarkup(React.createElement(m.pill.ReadinessPill)));
    expect(pill).toBe(`Final PDF: ${v.count} to resolve`);
    const line = m.renderToStaticMarkup(React.createElement(m.panel.ReadinessLine));
    expect(textOf(line)).toContain(`${v.count} to resolve before the final PDF.`);
    expect(line).toContain(`href="${LIST}"`);
    expect(m.renderToStaticMarkup(React.createElement(m.panel.ReadinessLine, { quietBeforeEvidence: true }))).toContain('data-testid="readiness-line"');
  });

  it("Task 6's way back from the Firm page: Deliver's list, Still to resolve and the next step still carry it", async () => {
    const m = await load();
    const item = viewOf(m, manual(m)).required.find((i) => i.code === "advisor_profile")!;
    expect(m.withReturn(item.href, "/engagement/deliver/review", "eng_aaaaaaaaaaaaaaa1")).toMatch(/^\/firm-branding\?return=%2Fengagement%2Fdeliver%2Freview&for=eng_aaaaaaaaaaaaaaa1$/);
    expect(fs.readFileSync("src/components/proposal/ReadinessPanel.tsx", "utf8")).toMatch(/firmReturn\(stageHref\(first\.href\)\)/);
    expect(fs.readFileSync("src/components/proposal/ProposalStage.tsx", "utf8")).toMatch(/firmReturn\(stageHref\(i\.href\)\)/);
    expect(fs.readFileSync("src/hooks/useNextAction.ts", "utf8")).toMatch(/href: firmReturn\(action\.href\)/);
  });
});

// The gates, pinned: what the shared evaluator and the final-PDF route returned for these fixtures at 1502d73.
const FAILING: Record<string, string[][]> = {
  blank: [
    ["client_profile", "Client profile complete"],
    ["advisor_profile", "Advisor profile complete"],
    ["accounts_present", "At least one account added"],
    ["holdings_present", "At least one holding added"],
    ["client_discovery", "Required discovery reviewed", "11 required discovery questions open: Objectives: not discussed. Time horizon: not discussed. Income needs: not discussed. Liquidity needs: not discussed. Willingness to accept losses: not discussed. Ability to absorb losses: not discussed. Response to a market decline: not discussed. Overall risk assessment: not discussed. Tax sensitivity: not discussed. Securities to retain: not discussed. Restricted investments: not discussed."],
    ["approved_recs", "At least one approved recommendation included in PDF", "No recommendations yet"],
  ],
  named: [
    ["advisor_profile", "Advisor profile complete"],
    ["accounts_present", "At least one account added"],
    ["holdings_present", "At least one holding added"],
    ["client_discovery", "Required discovery reviewed", "11 required discovery questions open: Objectives: not discussed. Time horizon: not discussed. Income needs: not discussed. Liquidity needs: not discussed. Willingness to accept losses: not discussed. Ability to absorb losses: not discussed. Response to a market decline: not discussed. Overall risk assessment: not discussed. Tax sensitivity: not discussed. Securities to retain: not discussed. Restricted investments: not discussed."],
    ["approved_recs", "At least one approved recommendation included in PDF", "No recommendations yet"],
  ],
  manual: [
    ["advisor_profile", "Advisor profile complete"],
    ["client_discovery", "Required discovery reviewed", "11 required discovery questions open: Objectives: not discussed. Time horizon: not discussed. Income needs: not discussed. Liquidity needs: not discussed. Willingness to accept losses: not discussed. Ability to absorb losses: not discussed. Response to a market decline: not discussed. Overall risk assessment: not discussed. Tax sensitivity: not discussed. Securities to retain: not discussed. Restricted investments: not discussed."],
    ["approved_recs", "At least one approved recommendation included in PDF", "No recommendations yet"],
  ],
  manualKeep: [
    ["advisor_profile", "Advisor profile complete"],
    ["client_discovery", "Required discovery reviewed", "11 required discovery questions open: Objectives: not discussed. Time horizon: not discussed. Income needs: not discussed. Liquidity needs: not discussed. Willingness to accept losses: not discussed. Ability to absorb losses: not discussed. Response to a market decline: not discussed. Overall risk assessment: not discussed. Tax sensitivity: not discussed. Securities to retain: not discussed. Restricted investments: not discussed."],
    ["keep_current", "Keep current holdings has a reason and no approved changes beside it", "“Keep current holdings” has no reason: add why the current holdings are kept on its card in Recommendations"],
  ],
  seeded: [
    ["advisor_profile", "Advisor profile complete"],
    ["client_discovery", "Required discovery reviewed", "12 required discovery questions open: Objectives: not discussed. Time horizon: not discussed. Income needs: not discussed. Liquidity needs: not discussed. Willingness to accept losses: not discussed. Ability to absorb losses: not discussed. Response to a market decline: not discussed. Overall risk assessment: not discussed. Tax sensitivity: not discussed. Concentrated positions: not discussed. Securities to retain: not discussed. Restricted investments: not discussed."],
    ["unverified_holdings", "All holding values confirmed", "4 holding value(s) not yet confirmed"],
    ["stale_valuations", "Out-of-date values reviewed", "1 out-of-date value(s) not yet reviewed"],
    ["approved_recs", "At least one approved recommendation included in PDF", "No recommendations yet"],
    ["fx_current", "Exchange rates current", "CAD/USD 233 days old (2026-04-30, ECB); CHF/USD 233 days old (2026-04-30, ECB); EUR/USD 233 days old (2026-04-30, ECB); GBP/USD 233 days old (2026-04-30, ECB); JPY/USD 233 days old (2026-04-30, ECB). Refresh in Exchange rates or confirm them (policy: 7 days)."],
  ],
};
const ROUTE: Record<string, { status: number; body: { error: string; failing?: string[] } }> = {
  blank: { status: 400, body: { error: "Invalid proposal state in request body." } },
  named: { status: 422, body: { error: "Final PDF blocked by readiness checks: Advisor profile complete; At least one account added; At least one holding added; Required discovery reviewed; At least one approved recommendation included in PDF.", failing: ["Advisor profile complete", "At least one account added", "At least one holding added", "Required discovery reviewed", "At least one approved recommendation included in PDF"] } },
  manual: { status: 422, body: { error: "Final PDF blocked by readiness checks: Advisor profile complete; Required discovery reviewed; At least one approved recommendation included in PDF.", failing: ["Advisor profile complete", "Required discovery reviewed", "At least one approved recommendation included in PDF"] } },
  manualKeep: { status: 422, body: { error: "Final PDF blocked by readiness checks: Advisor profile complete; Required discovery reviewed; Keep current holdings has a reason and no approved changes beside it.", failing: ["Advisor profile complete", "Required discovery reviewed", "Keep current holdings has a reason and no approved changes beside it"] } },
  seeded: { status: 422, body: { error: "Final PDF blocked by readiness checks: Advisor profile complete; Required discovery reviewed; All holding values confirmed; Out-of-date values reviewed; At least one approved recommendation included in PDF; Exchange rates current.", failing: ["Advisor profile complete", "Required discovery reviewed", "All holding values confirmed", "Out-of-date values reviewed", "At least one approved recommendation included in PDF", "Exchange rates current"] } },
};
const FIXTURES: Record<string, (m: M) => W> = { blank: (m) => m.blankWorkspace(), named, manual, manualKeep, seeded };

describe("the gates are unchanged", () => {
  it.each(Object.keys(FIXTURES))("%s: the same failing checks, and the same blocker set and count", async (k) => {
    const m = await load();
    const checks = checksOf(m, FIXTURES[k](m));
    expect(checks.length).toBe(k === "manualKeep" ? 22 : 21);
    expect(checks.filter((c) => !c.passed).map((c) => [c.code, c.label, ...(c.detail ? [c.detail] : [])])).toEqual(FAILING[k]);
    const v = viewOf(m, FIXTURES[k](m));
    expect(v.required.map((i) => i.code)).toEqual(FAILING[k].map((f) => f[0]));
    expect(v.count).toBe(FAILING[k].length);
    expect(m.readinessOk(checks)).toBe(false);
  });

  it.each(Object.keys(FIXTURES))("%s: the same final-PDF refusal", async (k) => {
    const m = await load();
    const s = FIXTURES[k](m);
    const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
    const state = { ...s, sections: s.proposal.sections, proposal: { ...s.proposal, id: "p1" } };
    const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify({ state }) }), { params: Promise.resolve({ id: "p1" }) });
    expect({ status: res.status, body: await res.json() }).toEqual(ROUTE[k]);
  });

  it("historical versions still refuse or issue exactly as approved", async () => {
    vi.setSystemTime(new Date("2026-11-27T12:00:00Z"));
    const { chromium } = await import("../support/fakeChromium");
    const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
    const version = (name: string) => JSON.parse(fs.readFileSync(path.join("tests", "fixtures", "allocation-aa1c1c2", name), "utf8")) as ApprovedSnapshot;
    const post = async (v: ApprovedSnapshot, variant: "draft" | "final") => {
      chromium.reset();
      const res = await POST(new Request(`http://localhost/api/proposals/p1/generate-pdf?variant=${variant}`, { method: "POST", body: JSON.stringify({ snapshot: v, timeZone: "UTC" }) }), { params: Promise.resolve({ id: "p1" }) });
      return { status: res.status, failing: res.status === 200 ? [] : (((await res.json()) as { failing?: string[] }).failing ?? []), html: chromium.html.join("") };
    };
    expect(await post(version("trade-only-retained.version.json"), "final")).toMatchObject({ status: 422, failing: ["Allocation actions still eligible"] });
    expect((await post(version("trade-only-retained.version.json"), "draft")).status).toBe(200);
    const eligible = await post(version("trade-only-eligible.version.json"), "final");
    expect(eligible.status).toBe(200);
    expect(textOf(eligible.html)).toContain("6fce96ee1af24694");
  });
});
