import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { CandidateRecord, Recommendation } from "@/domain/types";
import { reviewedCandidate } from "@/engines/allocationProposal";
import { CandidateReviewView, reviewInputFromForm, EMPTY_REVIEW_FORM } from "@/components/recommendations/CandidateReview";

// PR 6c-2 (docs/roadmap/COMPLETE_PROPOSALS.md): the advisor reviews a new candidate on Proposal › Review and compare.
// The review records what Stratovell can't supply: confirmed identification, a valuation input and a classification
// from SEC EDGAR or the advisor. Claude's suggested class is shown as a suggestion and never prefilled; SEC SIC is never
// called GICS; nothing is approved by the review. Fictional securities only.

const NOW = "2026-12-14T12:00:00.000Z";
const SEC_INDUSTRY = { scheme: "sec_sic" as const, code: "3571", label: "ELECTRONIC COMPUTERS" };
const research: CandidateRecord = {
  origin: "research",
  identifier: { type: "ticker", value: "ZZQT" },
  resolution: {
    identifiers: { figi: "BBG0ZZQT0001", compositeFigi: "BBG0ZZQT0001", cik: "0009990001" },
    issuerName: "QUARTZLINE INSTRUMENTS INC",
    industry: SEC_INDUSTRY,
    sources: [
      { source: "openfigi", retrievedAt: "2026-12-14T11:00:00.000Z" },
      { source: "sec_edgar", retrievedAt: "2026-12-14T11:00:01.000Z" },
    ],
  },
  suggested: { assetClass: "equity" },
};
const described: CandidateRecord = { origin: "described", description: "A short-duration US Treasury fund with daily liquidity", suggested: { assetClass: "fixed_income" } };
const figiOnly: CandidateRecord = {
  origin: "research",
  identifier: { type: "isin", value: "XS0000ZZQT01" },
  resolution: { identifiers: { figi: "BBG0ZZQT0002" }, sources: [{ source: "openfigi", retrievedAt: "2026-12-14T11:00:00.000Z" }] },
  suggested: { assetClass: "fixed_income" },
};
const rec = (candidate: CandidateRecord, extra: Partial<Recommendation> = {}): Recommendation =>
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
    destination: { id: "dest_1", name: "ZZQT", assetClass: candidate.suggested.assetClass, accountId: "acc_1", currency: "USD", candidate },
    allocationLeg: { groupId: "g1" },
    ...extra,
  }) as Recommendation;
const VALUATION = { price: 41.25, currency: "USD" as const, asOf: "2026-12-12", source: "Custodian quote" };

describe("the review's classification can't be forged", () => {
  it("SEC EDGAR as the source takes the industry SEC EDGAR returned, whatever the input says", () => {
    const r = reviewedCandidate(rec(research), { valuation: VALUATION, classification: { source: "sec_edgar", assetClass: "equity", securityType: "stock", industry: { scheme: "sec_sic", code: "9999", label: "MADE UP" } } }, NOW);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.rec.destination!.candidate!.review!.classification.industry).toEqual(SEC_INDUSTRY);
  });

  it("the advisor's own industry is their category or a SIC code they entered (never without its code, never a vendor's)", () => {
    for (const scheme of ["sec_sic", "licensed_vendor"] as const) {
      const r = reviewedCandidate(rec(research), { valuation: VALUATION, classification: { source: "advisor", assetClass: "equity", securityType: "stock", industry: { scheme, label: "Hardware" } } }, NOW);
      expect(r.ok).toBe(false);
    }
    const ok = reviewedCandidate(rec(research), { valuation: VALUATION, classification: { source: "advisor", assetClass: "equity", securityType: "stock", industry: { scheme: "advisor_category", label: "Hardware" } } }, NOW);
    expect(ok.ok).toBe(true);
  });
});

describe("the review form", () => {
  const filled = { ...EMPTY_REVIEW_FORM, confirmed: true, price: "41.25", currency: "USD", asOf: "2026-12-12", source: "Custodian quote", clsSource: "sec_edgar" as const, assetClass: "equity", securityType: "stock" };

  it("starts empty: no asset class, currency, price or source is filled in for the advisor", () => {
    expect(EMPTY_REVIEW_FORM).toMatchObject({ confirmed: false, price: "", currency: "", asOf: "", source: "", clsSource: "", assetClass: "", securityType: "", idType: "", idValue: "" });
  });

  it("needs the identification confirmed, and a described candidate's identifier", () => {
    expect(reviewInputFromForm({ ...filled, confirmed: false }, research)).toEqual({ ok: false, error: expect.stringMatching(/confirm/i) });
    expect(reviewInputFromForm({ ...filled, clsSource: "advisor" }, described)).toEqual({ ok: false, error: expect.stringMatching(/identifier/i) });
    const ok = reviewInputFromForm({ ...filled, clsSource: "advisor", idType: "ticker", idValue: " zzst " }, described);
    expect(ok).toMatchObject({ ok: true, input: { identifier: { type: "ticker", value: "zzst" } } });
  });

  it("needs a classification source chosen, and offers SEC EDGAR only when SEC EDGAR identified it", () => {
    expect(reviewInputFromForm({ ...filled, clsSource: "" }, research)).toEqual({ ok: false, error: expect.stringMatching(/classification/i) });
    expect(reviewInputFromForm(filled, figiOnly)).toEqual({ ok: false, error: expect.stringMatching(/SEC EDGAR didn.t identify/i) });
  });

  it("reads the price as a number, never as zero when blank, and turns a valid form into the engine's input", () => {
    expect(reviewInputFromForm({ ...filled, price: "" }, research)).toEqual({ ok: false, error: expect.stringMatching(/price/i) });
    expect(reviewInputFromForm({ ...filled, price: "1,041.25" }, research)).toMatchObject({ ok: true, input: { valuation: { price: 1041.25 } } });
    const r = reviewInputFromForm(filled, research);
    expect(r).toEqual({ ok: true, input: { valuation: VALUATION, classification: { source: "sec_edgar", assetClass: "equity", securityType: "stock" } } });
    if (r.ok) expect(reviewedCandidate(rec(research), r.input, NOW).ok).toBe(true);
  });
});

describe("industry fields only when a restriction needs them", () => {
  const filled = { ...EMPTY_REVIEW_FORM, confirmed: true, idType: "ticker" as const, idValue: "ZZQX", price: "10", currency: "USD", asOf: "2026-12-12", source: "Quote", clsSource: "advisor" as const, assetClass: "equity", securityType: "stock" };

  it("maps an entered SIC code and category, and refuses a SIC code that isn't four digits", () => {
    expect(reviewInputFromForm({ ...filled, sicCode: "35A1" }, described)).toEqual({ ok: false, error: expect.stringMatching(/four digits/) });
    expect(reviewInputFromForm({ ...filled, sicCode: " 3571 ", category: " Hardware " }, described)).toMatchObject({ ok: true, input: { classification: { industry: { scheme: "sec_sic", code: "3571" }, advisorCategory: "Hardware" } } });
    // With SEC EDGAR as the source, SEC EDGAR's industry is used: a typed code isn't sent.
    const r = reviewInputFromForm({ ...EMPTY_REVIEW_FORM, confirmed: true, price: "10", currency: "USD", asOf: "2026-12-12", source: "Quote", clsSource: "sec_edgar", assetClass: "equity", securityType: "stock", sicCode: "1234" }, research);
    expect(r.ok && r.input.classification.industry).toBeFalsy();
  });

  it("shows the SIC code and category fields only when the client's reviewed restrictions need them", () => {
    const view = (needs?: { sic: boolean; category: boolean }) => renderToStaticMarkup(React.createElement(CandidateReviewView, { rec: rec(described), gaps: [], restriction: null, onReview: () => ({ ok: true as const }), ...(needs ? { needs } : {}) }));
    expect(view()).not.toContain('data-testid="candidate-sic-code"');
    expect(view()).not.toContain('data-testid="candidate-category"');
    const both = view({ sic: true, category: true });
    expect(both).toContain('data-testid="candidate-sic-code"');
    expect(both).toContain('data-testid="candidate-category"');
    expect(both).toMatch(/this client(&#x27;|')s restriction/);
  });

  it("Codex review of b074d41: SEC EDGAR identified a fund but gave no industry, so a restriction's SIC code is the advisor's own, never silently dropped", () => {
    const secFund: CandidateRecord = {
      origin: "research",
      identifier: { type: "ticker", value: "ZZST" },
      resolution: { identifiers: { cik: "0009990002" }, issuerName: "ZZ SHORT TREASURY TRUST", sources: [{ source: "sec_edgar", retrievedAt: "2026-12-14T11:00:01.000Z" }] },
      suggested: { assetClass: "fixed_income" },
    };
    const sec = { ...filled, idType: "" as const, idValue: "", clsSource: "sec_edgar" as const, assetClass: "fixed_income", securityType: "etf", sicCode: "6189" };
    // With a SIC restriction, recording SEC EDGAR as the source is refused with what to do instead.
    expect(reviewInputFromForm(sec, secFund, { sic: true, category: false })).toEqual({ ok: false, error: expect.stringMatching(/no industry.*your own classification.*SIC/i) });
    // As the advisor's own classification, the code is kept as their entry.
    expect(reviewInputFromForm({ ...sec, clsSource: "advisor" }, secFund, { sic: true, category: false })).toMatchObject({ ok: true, input: { classification: { source: "advisor", industry: { scheme: "sec_sic", code: "6189" } } } });
    // Without a SIC restriction, SEC EDGAR as the source is still fine.
    expect(reviewInputFromForm(sec, secFund)).toMatchObject({ ok: true, input: { classification: { source: "sec_edgar" } } });
    // The panel says so before the advisor chooses.
    const h = renderToStaticMarkup(React.createElement(CandidateReviewView, { rec: rec(secFund), gaps: [], restriction: null, needs: { sic: true, category: false }, onReview: () => ({ ok: true as const }) }));
    expect(h).toMatch(/SEC EDGAR identified it, without an industry/);
    expect(h).toMatch(/choose your own classification/i);
  });
});

describe("the review panel", () => {
  const html = (r: Recommendation, extra: Record<string, unknown> = {}) => renderToStaticMarkup(React.createElement(CandidateReviewView, { rec: r, gaps: ["Confirm the candidate's identification."], restriction: null, onReview: () => ({ ok: true as const }), ...extra }));

  it("shows what Claude proposed apart from what the public sources returned, with SEC SIC never called GICS", () => {
    const h = html(rec(research));
    expect(h).toContain("ZZQT");
    expect(h).toContain("QUARTZLINE INSTRUMENTS INC");
    expect(h).toContain("SEC SIC 3571");
    expect(h).toMatch(/not GICS/);
    expect(h).toMatch(/Claude suggested[^<]*Equity/);
    expect(h).toMatch(/a suggestion/);
    expect(h).toContain("BBG0ZZQT0001");
    expect(h).toContain("0009990001");
    expect(h).toMatch(/OpenFIGI/);
    expect(h).toMatch(/Stratovell supplies no price/);
    // The form isn't prefilled: only the empty "Choose" options are selected, and no value is set for the price or source.
    expect(h).not.toMatch(/<option value="[^"]+"[^>]*selected/);
    expect(h).not.toMatch(/name="price"[^>]*value="[^"]/);
    expect(h).toContain('data-testid="candidate-review-record"');
    expect(h).toMatch(/doesn(&#x27;|')t approve/);
  });

  it("asks for a described candidate's identifier and offers only the advisor's own classification", () => {
    const h = html(rec(described));
    expect(h).toContain("A short-duration US Treasury fund with daily liquidity");
    expect(h).toContain('data-testid="candidate-identifier-value"');
    expect(h).not.toContain('value="sec_edgar"');
    expect(h).toMatch(/No public source classifies this candidate/);
  });

  it("a reviewed candidate shows the recorded review and a way to change it, and warns that changing an approved one returns it to review", () => {
    const reviewed = reviewedCandidate(rec(research), { valuation: VALUATION, classification: { source: "sec_edgar", assetClass: "equity", securityType: "stock" } }, NOW);
    if (!reviewed.ok) throw new Error(reviewed.error);
    const h = html({ ...reviewed.rec, approvedByAdvisor: true, status: "approved", includeInPdf: true }, { gaps: [] });
    expect(h).toContain('data-testid="candidate-reviewed"');
    expect(h).toMatch(/41\.25/);
    expect(h).toContain("2026-12-12");
    expect(h).toContain("Custodian quote");
    expect(h).toMatch(/Change the review/);
    expect(h).toMatch(/returns it to review/);
    expect(h).not.toContain('data-testid="candidate-review-record"');
  });

  it("shows a restriction that blocks the candidate", () => {
    const h = html(rec(research), { restriction: { kind: "blocked", text: "QUARTZLINE INSTRUMENTS INC (ZZQT) is a restricted investment for this client, so it can't be bought." } });
    expect(h).toContain('data-testid="candidate-restriction"');
    expect(h).toMatch(/restricted investment/);
  });
});
