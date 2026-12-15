// PR 7 evidence: the allocation card with 12 groups, rendered by the real AllocationProposal component from a real
// agent-loop result (a scripted stand-in for Claude; no provider call), written as a static page with the built app's
// CSS; and the client PDF and advisor record of a version approved from three of those groups, written as the printable
// HTML the final-PDF route prints. Checked and captured on desktop and phone by accept.cjs. Fictional data only: the cash-and-caution
// household from tests/support/allocationFixture.ts, with a reviewed restricted industry (SEC SIC 3571) that the
// equity fund can't be checked against. Run from the repository root:
//   cp docs/evidence/recommendation-experience-2026-12-15/render-card-12.evidence.mts tests/zzRenderCard12.test.ts
//   EVIDENCE_OUT=<dir> EVIDENCE_CSS=<built css path> TZ=UTC npx vitest run tests/zzRenderCard12.test.ts
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as React from "react";
import * as fs from "node:fs";
import * as path from "node:path";
import { BONDS, EQUITY, NOW, legsOf, load, portfolio, runScripted, scripted, store, textOf } from "./support/allocationFixture";

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));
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
  (globalThis as { window?: unknown }).window = { localStorage: s, location: { search: "" } };
});

beforeEach(() => {
  vi.resetModules();
  (globalThis as { window: { localStorage: Storage } }).window.localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const READ = { tools: [{ name: "get_portfolio_overview", input: {} }, { name: "get_scope_overview", input: {} }, { name: "get_client_evidence", input: {} }] };
const PATTERNS = [
  { title: "Trim the bond fund into cash", legs: (n: number) => [{ holding_id: BONDS, change: "reduce", amount: n }], trade: "A little less income for money ready when it is needed." },
  { title: "Move part of the equity fund into the bond fund", legs: (n: number) => [{ holding_id: EQUITY, change: "reduce", amount: n }, { holding_id: BONDS, change: "increase", amount: n }], trade: "Lower expected growth for a smaller drawdown." },
  { title: "Trim the equity fund into cash", legs: (n: number) => [{ holding_id: EQUITY, change: "reduce", amount: n }], trade: "Cash earns less than the equity fund is expected to." },
  { title: "Move part of the bond fund into the equity fund", legs: (n: number) => [{ holding_id: BONDS, change: "reduce", amount: n }, { holding_id: EQUITY, change: "increase", amount: n }], trade: "More growth for more short-term movement." },
];
const groups = Array.from({ length: 12 }, (_, i) => {
  const p = PATTERNS[i % PATTERNS.length];
  return {
    title: `${p.title} (step ${i + 1} of 12)`,
    rationale: "One small step toward the proposed mix, so the advisor can choose how far to go.",
    legs: p.legs(2_000 + 500 * i),
    evidence: ["client.liquidity", i % 2 ? "holding.H1" : "holding.H2"],
    objective: "client.objectives",
    assumptions: ["The recorded values are current."],
    judgement: "How far to go is a judgement about the client's comfort, not a figure the brief sets.",
    trade_offs: p.trade,
  };
});
const DECISION = {
  outcome: "propose_changes",
  headline: "Move toward the client's planned withdrawal in twelve small steps",
  rationale: "The client plans a withdrawal within a year; each step moves a little toward the proposed mix, and the advisor chooses how many to take.",
  client_basis: [{ ref: "client.liquidity", supports: "The withdrawal falls within a year." }],
  proposed_weights: [
    { asset_class: "equity", pct: 65 },
    { asset_class: "fixed_income", pct: 25 },
    { asset_class: "cash", pct: 10 },
  ],
  alternative: { summary: "One larger move now, which leaves the advisor less room to stop early." },
  uncertainties: ["Whether the withdrawal date will move."],
  groups,
};

it("renders the 12-group card as a static page", async () => {
  const m = await load();
  portfolio(m, "cash_and_caution", (s) => s.setDiscoveryAnswer("restrictedInvestments", { securities: [], categories: [{ kind: "industry", scheme: "sec_sic", value: "3571", label: "Electronic Computers", appliesTo: "new_purchases" }] as never }));
  const r = await runScripted(m, scripted(m, [() => READ, () => ({ tools: [{ name: "propose_allocation", input: DECISION }] }), () => ({ text: "Decision returned." })]));
  expect(r.allocation?.groups.length, JSON.stringify(r.allocation ?? r.answer).slice(0, 600)).toBe(12);
  const { AllocationProposal } = await import("@/components/copilot/AllocationProposal");
  const html = m.renderToStaticMarkup(React.createElement(AllocationProposal, { result: r, stale: false, existing: new Set<string>(), addedHere: new Set<string>(), onAdd: () => {}, onDiscard: () => {}, note: null }));
  expect(textOf(html)).not.toMatch(/client\.liquidity|holding\.H\d|@[0-9a-f]{8}|rec_ai_/);
  const out = process.env.EVIDENCE_OUT!;
  const css = fs.readFileSync(process.env.EVIDENCE_CSS!, "utf8");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(
    path.join(out, "card-12.html"),
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Allocation card, 12 groups</title><style>${css}</style></head><body class="min-h-screen antialiased bg-ink-50"><main class="mx-auto max-w-4xl p-4 sm:p-6">${html}</main></body></html>`
  );
});

it("renders the client PDF and the advisor record of a version approved from three of the groups", async () => {
  const m = await load();
  portfolio(m, "cash_and_caution");
  const r = await runScripted(m, scripted(m, [() => READ, () => ({ tools: [{ name: "propose_allocation", input: DECISION }] }), () => ({ text: "Decision returned." })]));
  const strategy = r.drafts.find((d) => d.id === r.allocation.strategyDraftId)!;
  expect(store(m).acceptAgentDrafts([strategy, ...legsOf(r, 0), ...legsOf(r, 1), ...legsOf(r, 2)], r.context)).toMatchObject({ ok: true });
  store(m).approveAllRecommendations(store(m).recommendations.map((x) => x.id));
  const v = store(m).approveVersion("Fictional approval: the first three steps.");
  if (!v.ok) throw new Error(v.failing.join("; "));
  expect(v.snapshot.inputs.recordLayout).toBe("evidence-v1");
  const out = process.env.EVIDENCE_OUT!;
  for (const presentation of ["issued", "advisor_record"] as const) {
    const props = m.snapshotTemplateProps(v.snapshot, { variant: "final", presentation, issuedAt: NOW.toISOString(), timeZone: "UTC" });
    const body = m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, props as never));
    fs.writeFileSync(path.join(out, presentation === "issued" ? "client-pdf.html" : "advisor-record.html"), m.buildPrintableHtml(props as never, body));
  }
});
