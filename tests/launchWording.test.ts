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
    expect(html).toContain("My own classification");
    expect(html).not.toMatch(JARGON);
  });

  it("an advisor's code that isn't four digits is refused in plain words", () => {
    const r = reviewInputFromForm({ ...EMPTY_REVIEW_FORM, confirmed: true, price: "41.25", currency: "USD", asOf: "2026-12-12", source: "Custodian quote", clsSource: "advisor", assetClass: "equity", securityType: "stock", sicCode: "35A1" }, figiOnly, { sic: true, category: false });
    expect(r).toEqual({ ok: false, error: "Enter the industry code (SIC) as four digits." });
    const a = approvedInputFromForm({ ...EMPTY_APPROVED_FORM, name: "Fictional", idType: "ticker", idValue: "ZZQT", price: "1", currency: "USD", asOf: "2026-12-12", source: "Quote", assetClass: "equity", securityType: "stock", sicCode: "35A1" });
    expect(a).toEqual({ ok: false, error: "Enter the industry code (SIC) as four digits." });
  });
});
