import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { CandidateRecord, Recommendation } from "@/domain/types";
import { CandidateReviewView, EMPTY_REVIEW_FORM, reviewInputFromForm } from "@/components/recommendations/CandidateReview";
import { approvedInputFromForm, EMPTY_APPROVED_FORM } from "@/components/desk/ApprovedList";

// Launch configuration (docs/roadmap/LAUNCH_CONFIGURATION.md): a candidate identified by OpenFIGI alone, the advisor's
// own industry code and an industry restriction are worded without SEC, EDGAR or GICS. Fictional securities only.

const NOW = "2026-12-15T12:00:00.000Z";
const figiOnly: CandidateRecord = {
  origin: "research",
  identifier: { type: "ticker", value: "ZZQT" },
  resolution: { identifiers: { figi: "BBG0ZZQT0001", compositeFigi: "BBG0ZZQT0001", shareClassFigi: "BBG0ZZQTS001" }, sources: [{ source: "openfigi", retrievedAt: NOW }] },
  suggested: { assetClass: "equity" },
};
const rec = (candidate: CandidateRecord): Recommendation =>
  ({
    id: "rec_c1",
    title: "Buy a new candidate",
    type: "rebalance",
    currency: "USD",
    rationale: "Fictional.",
    priority: "medium",
    status: "needs_review",
    includeInPdf: false,
    approvedByAdvisor: false,
    createdAt: NOW,
    updatedAt: NOW,
    destination: { id: "dest_1", name: "ZZQT", assetClass: "equity", accountId: "acc_1", currency: "USD", candidate },
    allocationLeg: { groupId: "g1" },
  }) as Recommendation;
const JARGON = /SEC|EDGAR|GICS|N-PORT|identifiers only/;

describe("a candidate identified by its FIGI alone", () => {
  it("shows its identifier and source, asks for the advisor's classification, and names no SEC lookup", () => {
    const html = renderToStaticMarkup(React.createElement(CandidateReviewView, { rec: rec(figiOnly), gaps: [], restriction: null, onReview: () => ({ ok: true as const }), needs: { sic: true, category: false } }));
    expect(html).toContain("Composite FIGI BBG0ZZQT0001");
    expect(html).toContain("OpenFIGI, retrieved 2026-12-15");
    expect(html).toContain("Industry code (SIC)");
    expect(html).not.toMatch(JARGON);
  });

  it("an advisor's code that isn't four digits is refused in plain words", () => {
    const r = reviewInputFromForm({ ...EMPTY_REVIEW_FORM, confirmed: true, price: "41.25", currency: "USD", asOf: "2026-12-12", source: "Custodian quote", clsSource: "advisor", assetClass: "equity", securityType: "stock", sicCode: "35A1" }, figiOnly, { sic: true, category: false });
    expect(r).toEqual({ ok: false, error: "Enter the industry code (SIC) as four digits." });
    const a = approvedInputFromForm({ ...EMPTY_APPROVED_FORM, name: "Fictional", idType: "ticker", idValue: "ZZQT", price: "1", currency: "USD", asOf: "2026-12-12", source: "Quote", assetClass: "equity", securityType: "stock", sicCode: "35A1" });
    expect(a).toEqual({ ok: false, error: "Enter the industry code (SIC) as four digits." });
  });
});

// The launch walk (docs/evidence/launch-walk-2026-12-15): where the server has no in-app Claude (no COPILOT_MODE) and
// Use in Claude is on, the advisor meets no scripted-example control, no unavailable option and no provider setup text.
import { emptyRecommendationsCopy } from "@/components/recommendations/EmptyRecommendations";
import { analysisRun, inAppAskOffered, inAppClaudeApplies } from "@/components/copilot/CopilotWorkspace";
import { otherConnectionOffered } from "@/components/copilot/ProposalStart";

describe("launch: no in-app Claude, Use in Claude on", () => {
  const demo = analysisRun({ mode: "demo", live: null });

  it("the empty recommendations say how Claude's proposal arrives, with no scripted example or Stratovell AI", () => {
    const text = emptyRecommendationsCopy(demo, { connector: true });
    expect(text).toMatch(/Claude/);
    expect(text).toMatch(/write your own/);
    expect(text).not.toMatch(/scripted|Stratovell AI|demo|API key|provider/i);
    // Without the connector, the existing words stay.
    expect(emptyRecommendationsCopy(demo)).toMatch(/scripted example/);
  });

  it("the Proposal page offers no question box when only the scripted example could answer it", () => {
    expect(inAppAskOffered({ hostedPage: true, run: demo })).toBe(false);
    expect(inAppAskOffered({ hostedPage: true, run: analysisRun({ mode: "hosted", live: null, hosted: null }) })).toBe(false);
    expect(inAppAskOffered({ hostedPage: true, run: { ...demo!, runAs: "claude", claudeAvailable: true } })).toBe(true);
    // The Stratovell AI panel and the local app keep it.
    expect(inAppAskOffered({ hostedPage: false, run: demo })).toBe(true);
  });

  it("Other connection options appear only where the API-key path is offered", () => {
    expect(otherConnectionOffered({ connector: true, info: null })).toBe(false);
    expect(otherConnectionOffered({ connector: true, info: { available: false, user: null } })).toBe(false);
    expect(otherConnectionOffered({ connector: true, info: { available: true, user: null } })).toBe(true);
    expect(otherConnectionOffered({ connector: true, info: { available: true, user: { login: "x" } } })).toBe(false);
    expect(otherConnectionOffered({ connector: false, info: { available: true, user: null } })).toBe(false);
  });

  it("in-app Claude settings and what an in-app analysis sends apply only where one can run", () => {
    expect(inAppClaudeApplies("demo")).toBe(false);
    expect(inAppClaudeApplies("hosted")).toBe(true);
    expect(inAppClaudeApplies("live")).toBe(true);
    expect(inAppClaudeApplies("test")).toBe(true);
    // Unknown while the mode loads: nothing is hidden.
    expect(inAppClaudeApplies(undefined)).toBe(true);
  });
});

describe("launch: a candidate no public source classifies", () => {
  it("asks for the advisor's classification without a one-option choice, and records it as the advisor's", () => {
    const html = renderToStaticMarkup(React.createElement(CandidateReviewView, { rec: rec(figiOnly), gaps: [], restriction: null, onReview: () => ({ ok: true as const }) }));
    expect(html).not.toContain('type="radio"');
    expect(html).toMatch(/No public source classifies this candidate, so the classification is yours\./);
    const r = reviewInputFromForm({ ...EMPTY_REVIEW_FORM, confirmed: true, price: "41.25", currency: "USD", asOf: "2026-12-12", source: "Custodian quote", assetClass: "equity", securityType: "etf" }, figiOnly);
    expect(r).toMatchObject({ ok: true, input: { classification: { source: "advisor", assetClass: "equity", securityType: "etf" } } });
  });
});

describe("launch: the landing page offers only what the site provides", () => {
  it("shows the Console API key option only where hosted analysis is available, under a neutral heading", async () => {
    const { inSiteKeyOffered } = await import("@/components/landing/ClaudeOptions");
    expect(inSiteKeyOffered(null)).toBe(false);
    expect(inSiteKeyOffered({ mode: "demo", hosted: null })).toBe(false);
    expect(inSiteKeyOffered({ mode: "hosted", hosted: { available: false } })).toBe(false);
    expect(inSiteKeyOffered({ mode: "hosted", hosted: { available: true } })).toBe(true);
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { default: Landing } = await import("@/app/page");
    const html = renderToStaticMarkup(React.createElement(Landing));
    expect(html).not.toMatch(/Two ways to work with Claude/);
    expect(html).not.toMatch(/Available now\./);
    expect(html).not.toContain('data-testid="claude-in-site"'); // the mode is unknown until the browser asks
    expect(html).toContain('data-testid="claude-connector"');
  });
});
