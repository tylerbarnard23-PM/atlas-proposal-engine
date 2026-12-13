import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { ComplianceCheck } from "@/domain/types";
import { READINESS_STAGES, READINESS_TABLE, readinessTasks, type ReadinessStage } from "@/engines/readinessTasks";

const codesInEngine = () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "src", "engines", "complianceEngine.ts"), "utf8");
  return [...new Set([...src.matchAll(/code: "([a-z_]+)"/g)].map((m) => m[1]))];
};
const words = (s: string) => s.trim().split(/\s+/).length;
const check = (code: string, passed: boolean, detail?: string): ComplianceCheck => ({ code, label: `Label of ${code}`, passed, ...(detail ? { detail } : {}) });
const brief = (o: Partial<{ notDiscussed: number; unreviewed: number; conflicts: string[] }> = {}) => ({ notDiscussed: o.notDiscussed ?? 0, unreviewed: o.unreviewed ?? 0, conflicts: o.conflicts ?? [] });

describe("readinessTasks: one count from the shared evaluator, grouped by stage", () => {
  it("every code evaluateWorkspaceReadiness can emit has a stage, a task, a reason and a link", () => {
    const codes = codesInEngine();
    expect(codes.length).toBeGreaterThanOrEqual(24);
    for (const c of codes) {
      const e = READINESS_TABLE[c];
      expect(e, c).toBeDefined();
      expect(READINESS_STAGES).toContain(e.stage);
      expect(e.href, c).toMatch(/^\//);
    }
  });

  it("the thing to do and why it matters are each 25 words or fewer", () => {
    for (const [code, e] of Object.entries(READINESS_TABLE)) {
      expect(words(e.todo), code).toBeLessThanOrEqual(25);
      expect(words(e.why), code).toBeLessThanOrEqual(25);
    }
  });

  it("the count equals the failing checks; codes with no fix page before (allocation, links, reserves) are not dropped", () => {
    const failing = ["recommendation_links", "funding_reserves", "approved_alternative", "actions_executable", "allocation_eligible", "allocation_current", "strategy_terms", "client_profile"];
    const checks = [...failing.map((c) => check(c, false)), check("accounts_present", true), check("advisor_profile", true)];
    const v = readinessTasks(checks, brief());
    expect(v.count).toBe(8);
    expect(v.required.map((i) => i.code).sort()).toEqual([...failing].sort());
    expect(READINESS_STAGES.reduce((n, s) => n + v.byStage[s].length, 0)).toBe(8);
    expect(v.ready).toBe(false);
  });

  it("an unknown code is still counted, under Proposal, with its own detail", () => {
    const v = readinessTasks([check("something_new", false, "3 things")], brief());
    expect(v.count).toBe(1);
    expect(v.byStage.proposal[0]).toMatchObject({ code: "something_new", todo: "Label of something_new", detail: "3 things" });
  });

  it("each stage holds its own codes, in the stage order Client, Portfolio, Proposal, Deliver", () => {
    expect(READINESS_STAGES).toEqual(["client", "portfolio", "proposal", "deliver"]);
    const of = (s: ReadinessStage) => Object.entries(READINESS_TABLE).filter(([, e]) => e.stage === s).map(([c]) => c);
    expect(of("client")).toEqual(expect.arrayContaining(["client_profile", "output_currency"]));
    expect(of("portfolio")).toEqual(expect.arrayContaining(["accounts_present", "holdings_present", "unverified_holdings", "imports_complete", "fx_current"]));
    expect(of("proposal")).toEqual(expect.arrayContaining(["approved_recs", "trades_funded", "allocation_current"]));
    expect(of("deliver")).toEqual(expect.arrayContaining(["advisor_profile", "disclosures_included"]));
  });

  it("the thing to do carries the check's count where it has one", () => {
    const v = readinessTasks([check("unverified_holdings", false, "3 holdings need review")], brief());
    expect(v.required[0].todo).toBe("Confirm values for 3 holdings");
  });

  it("optional and informational items never add to the count; ready means 0 required", () => {
    const v = readinessTasks([check("client_profile", true)], brief({ notDiscussed: 2, unreviewed: 1, conflicts: ["Grow wealth while needing cash within a year"] }));
    expect(v.count).toBe(0);
    expect(v.ready).toBe(true);
    expect(v.optional.map((i) => i.todo)).toEqual(["Discuss 2 open discovery questions", "Review 1 answer"]);
    expect(v.optional.every((i) => i.kind === "optional" && i.stage === "client")).toBe(true);
    expect(v.info).toHaveLength(1);
    expect(v.info[0]).toMatchObject({ kind: "info", stage: "client", todo: "1 possible conflict in the client's answers" });
  });

  it("required items are labelled required and link to a page that resolves them", () => {
    const v = readinessTasks([check("unverified_holdings", false), check("disclosures_included", false)], brief());
    expect(v.required.every((i) => i.kind === "required")).toBe(true);
    expect(v.required.find((i) => i.code === "unverified_holdings")!.href).toBe("/engagement/portfolio/accounts?review=1#holdings-review");
    expect(v.required.find((i) => i.code === "disclosures_included")!.href).toBe("/assumptions-disclosures");
  });
});

describe("one count on every surface (render)", () => {
  it("the panel, its groups and the top bar pill show the failing checks of the shared evaluator", async () => {
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { useAtlasStore } = await import("@/store/useStore");
    const { evaluateWorkspaceReadiness } = await import("@/engines/complianceEngine");
    const { normalizeHoldings } = await import("@/engines/normalizationEngine");
    const { fxClock } = await import("@/engines/fxClock");
    const { ReadinessPanel } = await import("@/components/proposal/ReadinessPanel");
    const { ReadinessPill } = await import("@/components/layout/ReadinessPill");
    // A server render reads the store's initial workspace (the sample), at the shared FX clock.
    const t = useAtlasStore.getInitialState();
    const failing = evaluateWorkspaceReadiness({ client: t.client, advisor: t.advisor, accounts: t.accounts, holdings: normalizeHoldings(t.holdings, t.fxRates, t.client.proposalOutputCurrency), recommendations: t.recommendations, disclosures: t.disclosures, fxRates: t.fxRates, sourceDocuments: t.sourceDocuments, fxConfirmation: t.fxConfirmation, drafts: [t.workingDraft, ...t.alternatives], now: new Date(fxClock.getSnapshot()) }).filter((c) => !c.passed);
    expect(failing.length).toBeGreaterThan(0);
    const panel = renderToStaticMarkup(React.createElement(ReadinessPanel));
    expect(panel).toContain(`data-count="${failing.length}"`);
    expect(panel).toContain(`${failing.length} to resolve before the final PDF`);
    const required = [...panel.matchAll(/data-kind="required" data-code="([a-z_]+)"/g)].map((m) => m[1]);
    expect(required.sort()).toEqual(failing.map((c) => c.code).sort());
    expect(panel).toContain('data-stage="portfolio"');
    // Task 3: the link opens the item's stage section directly (the old address redirects there too).
    expect(panel).toContain('href="/engagement/portfolio/accounts?review=1#holdings-review"');
    const pill = renderToStaticMarkup(React.createElement(ReadinessPill));
    expect(pill.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "")).toContain(`Final PDF: ${failing.length} to resolve`);
  });
});
