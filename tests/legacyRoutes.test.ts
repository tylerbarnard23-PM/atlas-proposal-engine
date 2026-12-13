import { describe, expect, it } from "vitest";
import { FIRM_PAGES, LEGACY_ROUTES, STAGE_SECTIONS, STAGES, legacyRedirects, legacyTarget, sectionHref, stageHref, stageOfPath } from "@/lib/legacyRoutes";
import nextConfig from "../next.config";

// Task 3: four-stage navigation. Every page the stages replace keeps its address through a redirect that keeps the
// query untouched; the browser keeps the #anchor.

describe("legacy routes", () => {
  it("maps every replaced page to a stage and one of its sections", () => {
    const expected: Record<string, string> = {
      "/client-objectives": "/engagement/client/goals",
      "/client-profile": "/engagement/client/profile",
      "/accounts-assets": "/engagement/portfolio/accounts",
      "/import-center": "/engagement/portfolio/statements",
      "/statement-workbench": "/engagement/portfolio/workbench",
      "/copilot": "/engagement/proposal",
      "/recommendations": "/engagement/proposal?step=review",
      "/allocation-desk": "/engagement/proposal/allocation",
      "/review": "/engagement/deliver/review",
      "/pdf-preview": "/engagement/deliver/documents",
      "/proposal-builder": "/engagement/deliver/contents",
    };
    for (const [from, to] of Object.entries(expected)) expect(legacyTarget(from, "")).toBe(to);
    for (const [from, r] of Object.entries(LEGACY_ROUTES)) {
      expect(STAGE_SECTIONS[r.stage].some((s) => s.id === r.section), from).toBe(true);
    }
  });

  it("passes the query through untouched, Claude review links included", () => {
    expect(legacyTarget("/copilot", "?share=grant_x&update=1")).toBe("/engagement/proposal?share=grant_x&update=1");
    expect(legacyTarget("/copilot", "?view=checks")).toBe("/engagement/proposal?view=checks");
    expect(legacyTarget("/copilot", "?q=liquidity")).toBe("/engagement/proposal?q=liquidity");
    expect(legacyTarget("/recommendations", "?view=draft&focus=a,b")).toBe("/engagement/proposal?step=review&view=draft&focus=a,b");
    expect(legacyTarget("/accounts-assets", "?review=1")).toBe("/engagement/portfolio/accounts?review=1");
  });

  it("sends the Use in Claude addresses straight to the Proposal screen", () => {
    expect(legacyTarget("/use-in-claude", "")).toBe("/engagement/proposal");
    expect(legacyTarget("/use-in-claude/share", "")).toBe("/engagement/proposal?update=1");
    expect(legacyTarget("/use-in-claude/share", "?share=g1")).toBe("/engagement/proposal?update=1&share=g1");
  });

  it("Task 7: Proposal is one screen; Task 3's Proposal tabs and the desk keep working addresses", () => {
    expect(sectionHref("proposal")).toBe("/engagement/proposal");
    expect(legacyTarget("/engagement/proposal/claude", "?share=g1")).toBe("/engagement/proposal?share=g1");
    expect(legacyTarget("/engagement/proposal/recommendations", "")).toBe("/engagement/proposal?step=review");
    expect(legacyTarget("/allocation-desk", "?draft=d1")).toBe("/engagement/proposal/allocation?draft=d1");
    expect(stageOfPath("/engagement/proposal")).toEqual({ stage: "proposal", section: "" });
    expect(stageOfPath("/engagement/proposal/allocation")).toEqual({ stage: "proposal", section: "allocation" });
    expect(stageOfPath("/engagement/proposal/claude")).toBeNull();
    expect(stageHref("/recommendations")).toBe("/engagement/proposal?step=review");
  });

  it("leaves Home, Firm, onboarding, the sample, the consent page and the PDF routes alone", () => {
    for (const p of ["/", "/dashboard", "/firm-branding", "/assumptions-disclosures", "/market-data", "/settings", "/onboarding", "/onboarding/goals", "/sample/leave", "/oauth/consent", "/proposal-pdf", "/meeting/v1", "/insights", "/engagement/client/goals"]) {
      expect(legacyTarget(p, "?x=1"), p).toBe(`${p}?x=1`);
    }
    expect(FIRM_PAGES.map((p) => p.href)).toEqual(["/firm-branding", "/assumptions-disclosures", "/market-data", "/settings"]);
  });

  it("builds next.config's redirects from the same map", async () => {
    const list = legacyRedirects();
    expect(list.map((r) => r.source).sort()).toEqual(Object.keys(LEGACY_ROUTES).sort());
    for (const r of list) {
      expect(r.permanent).toBe(false);
      const [path, query = ""] = r.destination.split("?");
      expect(legacyTarget(r.source, "")).toBe(query ? `${path}?${query}` : path);
    }
    const configured = await nextConfig.redirects!();
    expect(configured).toEqual(list);
  });

  it("rewrites readiness links to the stage, keeping query and anchor", () => {
    expect(stageHref("/client-objectives#client-discovery")).toBe("/engagement/client/goals#client-discovery");
    expect(stageHref("/accounts-assets?review=1")).toBe("/engagement/portfolio/accounts?review=1");
    expect(stageHref("/market-data")).toBe("/market-data");
    expect(stageHref("/review")).toBe("/engagement/deliver/review");
  });

  it("knows which stage and section an address belongs to", () => {
    expect(stageOfPath("/engagement/client/profile")).toEqual({ stage: "client", section: "profile" });
    expect(stageOfPath("/engagement/deliver")).toEqual({ stage: "deliver", section: "review" });
    expect(stageOfPath("/onboarding")).toEqual({ stage: "portfolio", section: "statements" });
    expect(stageOfPath("/onboarding/goals")).toEqual({ stage: "client", section: "goals" });
    expect(stageOfPath("/engagement/nowhere/x")).toBeNull();
    expect(stageOfPath("/engagement/client/nowhere")).toBeNull();
    expect(stageOfPath("/firm-branding")).toBeNull();
  });

  it("has four stages in order, each opening on its first section", () => {
    expect(STAGES.map((s) => s.label)).toEqual(["Client", "Portfolio", "Proposal", "Deliver"]);
    expect(sectionHref("client")).toBe("/engagement/client/goals");
    expect(sectionHref("portfolio", "statements")).toBe("/engagement/portfolio/statements");
    for (const st of STAGES) for (const sec of STAGE_SECTIONS[st.id]) expect(sec.label.split(/\s+/).length).toBeLessThanOrEqual(3);
    expect(STAGE_SECTIONS.proposal.filter((s) => s.tab !== false).map((s) => s.label)).toEqual(["Proposal"]);
  });
});
