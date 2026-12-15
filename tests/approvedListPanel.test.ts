import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ApprovedSecurity, CandidateRecord, Recommendation } from "@/domain/types";
import { approvedSecurity } from "@/engines/allocationProposal";
import { ApprovedListView, EMPTY_APPROVED_FORM, approvedInputFromForm } from "@/components/desk/ApprovedList";
import { ShareModeChooserView } from "@/components/connector/ShareModeChooser";
import { PreviewApproved } from "@/components/connector/SharePreview";
import { CandidateReviewView } from "@/components/recommendations/CandidateReview";

// PR 6c-3 (docs/roadmap/COMPLETE_PROPOSALS.md): the advisor's approved list on screen. The editor on the Allocation
// desk, the security-specific ticks and the consent line for the list, and the review panel for a purchase Claude
// took from the list. Fictional securities only; SEC SIC is never called GICS; the price never leaves the browser.

const NOW = "2026-12-14T12:00:00.000Z";
const filled = {
  ...EMPTY_APPROVED_FORM,
  name: "Fictional Short Treasury Fund",
  idType: "ticker" as const,
  idValue: "zzst",
  price: "50.10",
  currency: "USD",
  asOf: "2026-12-12",
  source: "Custodian quote",
  assetClass: "fixed_income",
  securityType: "etf",
};
const entry = (id: string, over: Partial<ApprovedSecurity> = {}): ApprovedSecurity => ({
  id,
  name: "Fictional Short Treasury Fund",
  identifier: { type: "ticker", value: "ZZST" },
  valuation: { price: 50.1, currency: "USD", asOf: "2026-12-12", source: "Custodian quote" },
  classification: { source: "advisor", assetClass: "fixed_income", securityType: "etf" },
  updatedAt: NOW,
  ...over,
});
const noop = () => [] as string[];

describe("the approved-list form", () => {
  it("starts empty: no class, currency, price or source is assumed", () => {
    expect(EMPTY_APPROVED_FORM).toMatchObject({ name: "", idType: "", idValue: "", price: "", currency: "", asOf: "", source: "", assetClass: "", securityType: "", sicCode: "", category: "" });
  });

  it("needs a name, an identifier and a positive price; the classification is always the advisor's own", () => {
    expect(approvedInputFromForm({ ...filled, name: " " })).toEqual({ ok: false, error: expect.stringMatching(/name/i) });
    expect(approvedInputFromForm({ ...filled, idValue: "" })).toEqual({ ok: false, error: expect.stringMatching(/identifier/i) });
    expect(approvedInputFromForm({ ...filled, price: "0" })).toEqual({ ok: false, error: expect.stringMatching(/price/i) });
    expect(approvedInputFromForm({ ...filled, sicCode: "12" })).toEqual({ ok: false, error: expect.stringMatching(/four digits/i) });
    const r = approvedInputFromForm({ ...filled, sicCode: "6726", category: "Short duration" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.input.classification).toEqual({ source: "advisor", assetClass: "fixed_income", securityType: "etf", industry: { scheme: "sec_sic", code: "6726", label: "" }, advisorCategory: "Short duration" });
    // What the form gives, the shared validator accepts (the store saves it through the same rules).
    expect(approvedSecurity(r.input, "appr_1", NOW).ok).toBe(true);
  });
});

describe("the approved-list editor", () => {
  it("an empty list says what the list is for and offers to add a security", () => {
    const html = renderToStaticMarkup(React.createElement(ApprovedListView, { list: [], onSave: noop, onRemove: () => {} }));
    expect(html).toContain('data-testid="approved-list"');
    expect(html).toContain('data-testid="approved-list-empty"');
    expect(html).toContain("Add a security");
    expect(html).not.toContain('data-testid="approved-row-');
  });

  it("each entry shows its identifier, classification and valuation input, and says what Claude sees of it", () => {
    const list = [entry("appr_1"), entry("appr_2", { name: "Fictional Quartz Equity", identifier: { type: "isin", value: "XS0000ZZQT01" }, classification: { source: "advisor", assetClass: "equity", securityType: "stock", industry: { scheme: "sec_sic", code: "3571", label: "" } } })];
    const html = renderToStaticMarkup(React.createElement(ApprovedListView, { list, onSave: noop, onRemove: () => {} }));
    expect(html).toContain('data-testid="approved-row-appr_1"');
    expect(html).toContain('data-testid="approved-row-appr_2"');
    expect(html).toContain("Ticker ZZST");
    expect(html).toContain("ISIN XS0000ZZQT01");
    expect(html).toContain("50.1 USD as of 2026-12-12");
    // Launch: the advisor's own industry code no longer says "SEC" (LAUNCH_CONFIGURATION.md).
    expect(html).toContain("SIC 3571 (your entry)");
    expect(html).not.toContain("SEC SIC");
    expect(html).toMatch(/never the price or where it comes from/);
    // SEC SIC is never presented as GICS.
    expect(html.replace(/not GICS/g, "")).not.toMatch(/GICS/);
  });

  it("at 100 entries it says the list is full instead of offering to add", () => {
    const list = Array.from({ length: 100 }, (_, i) => entry(`appr_${i}`));
    const html = renderToStaticMarkup(React.createElement(ApprovedListView, { list, onSave: noop, onRemove: () => {} }));
    expect(html).toContain('data-testid="approved-list-full"');
    expect(html).not.toContain("Add a security");
  });
});

describe("sharing the approved list", () => {
  const holdings = [{ id: "h1", assetName: "Fictional Holding Co", ticker: "ZZH", label: "Holding 1" }];
  const approved = [
    { id: "appr_1", name: "Fictional Short Treasury Fund", identifier: "ZZST", label: "Approved security 1" },
    { id: "appr_2", name: "Fictional Quartz Equity", identifier: "XS0000ZZQT01", label: "Approved security 2" },
  ];

  it("security-specific: each approved entry has its own tick, unnamed until ticked", () => {
    const html = renderToStaticMarkup(React.createElement(ShareModeChooserView, { settings: { mode: "security_specific", named: ["appr_2"] }, holdings, approved, onChange: () => {} }));
    expect(html).toContain('data-testid="share-mode-approved"');
    expect(html).toContain('data-testid="share-name-approved-security-1"');
    expect(html).toContain("otherwise shared as Approved security 1");
    expect(html).toMatch(/1 of 2 approved securities named/);
  });

  it("private: no approved entry can be ticked", () => {
    const html = renderToStaticMarkup(React.createElement(ShareModeChooserView, { settings: { mode: "private", named: [] }, holdings, approved, onChange: () => {} }));
    expect(html).not.toContain('data-testid="share-mode-approved"');
  });

  it("the consent preview counts the list, names only the ticked entries and says the price stays here", () => {
    const one = renderToStaticMarkup(React.createElement(PreviewApproved, { approved: { count: 2, named: [{ label: "Approved security 2", name: "Fictional Quartz Equity" }] } }));
    expect(one).toContain('data-testid="connector-preview-approved"');
    expect(one).toMatch(/2 securities from your approved list/);
    expect(one).toContain("Approved security 2 as Fictional Quartz Equity");
    expect(one).toMatch(/never the price or where it comes from/);
    expect(renderToStaticMarkup(React.createElement(PreviewApproved, { approved: { count: 0, named: [] } }))).toBe("");
  });
});

describe("a purchase Claude took from the approved list, on Review and compare", () => {
  const candidate = (over: Partial<CandidateRecord> = {}): CandidateRecord => ({
    origin: "approved",
    identifier: { type: "ticker", value: "ZZST" },
    approved: { id: "appr_1", name: "Fictional Short Treasury Fund", updatedAt: NOW },
    suggested: { assetClass: "fixed_income" },
    ...over,
  });
  const rec = (c: CandidateRecord): Recommendation =>
    ({
      id: "rec_a1",
      title: "Buy USD 20,000 of Fictional Short Treasury Fund (from your approved list)",
      type: "rebalance",
      currency: "USD",
      rationale: "Fictional.",
      priority: "medium",
      status: "needs_review",
      includeInPdf: false,
      approvedByAdvisor: false,
      createdAt: NOW,
      updatedAt: NOW,
      destination: { id: "dest_1", name: "Fictional Short Treasury Fund", assetClass: "fixed_income", accountId: "acc_1", currency: "USD", candidate: c },
      allocationLeg: { groupId: "g1" },
    }) as Recommendation;
  const view = (c: CandidateRecord) => renderToStaticMarkup(React.createElement(CandidateReviewView, { rec: rec(c), gaps: [], restriction: null, onReview: () => ({ ok: true as const }) }));

  it("with the entry unchanged, the list entry is the review, dated, and Claude's class isn't called a suggestion", () => {
    const html = view(candidate({ review: { identifiedAt: NOW, reviewedAt: NOW, valuation: { price: 50.1, currency: "USD", asOf: "2026-12-12", source: "Custodian quote" }, classification: { source: "advisor", assetClass: "fixed_income", securityType: "etf" } } }));
    expect(html).toContain("From your approved list");
    expect(html).toContain("Fictional Short Treasury Fund");
    expect(html).toContain("Your entry of 2026-12-14");
    expect(html).not.toMatch(/Claude suggested/);
    expect(html).toContain('data-testid="candidate-reviewed"');
  });

  it("with the entry changed or removed since Claude proposed it, it asks for a review here", () => {
    const html = view(candidate());
    expect(html).toContain('data-testid="candidate-approved-changed"');
    expect(html).toMatch(/changed or was removed after Claude proposed it/);
    expect(html).toMatch(/isn&#x27;t the review/);
    expect(html).not.toMatch(/Your list entry is the review/);
    expect(html).toMatch(/approved list isn&#x27;t looked up/);
    expect(html).not.toMatch(/SEC EDGAR didn/);
    expect(html).toContain('data-testid="candidate-review-record"');
  });
});
