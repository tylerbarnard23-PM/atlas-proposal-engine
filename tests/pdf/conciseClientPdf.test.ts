import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Account, ApprovedSnapshot, ClientProfile, FxRate, Holding, Recommendation } from "@/domain/types";
import type { SecurityClassification } from "@/domain/classification";
import { load as loadFixture, store, textOf, type M } from "../support/allocationFixture";
import { AAPL, OKAFOR_ACC, okafor } from "../support/okaforFixture";

vi.mock("puppeteer-core", async () => (await import("../support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("../support/fakeChromium")).chromiumPathModule);
vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

// Final usability task 8, part A (docs/roadmap/FINAL_USABILITY.md): a concise client proposal. A version approved from
// this change on freezes the `clientSections` marker, and its client PDF leaves out cross-border, manual-value and
// tax-loss harvesting content only when recorded evidence shows it doesn't apply; an unknown keeps it. Every disclosure
// stays, the Advisor record doesn't change, and a version approved before the change reprints exactly as approved.
// Fictional Okafor-style households through the real store, evaluator, readiness, template, route and backup paths.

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

const NOW = new Date("2026-12-16T12:00:00Z");
const T = NOW.toISOString();

beforeEach(async () => {
  vi.resetModules();
  storage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  (await import("../support/fakeChromium")).chromium.reset();
  // Client, proposal and version IDs come from Math.random: seeded, so the golden hashes below are reproducible.
  let seed = 8;
  vi.spyOn(Math, "random").mockImplementation(() => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function load() {
  return { ...(await loadFixture()), ...(await import("@/engines/snapshotRecord")), ...(await import("@/engines/pdfDocuments")), fake: (await import("../support/fakeChromium")).chromium };
}
type L = Awaited<ReturnType<typeof load>>;

const rec = (id: string, patch: Partial<Recommendation>): Recommendation => ({
  id,
  title: id,
  type: "reduce",
  currency: "USD",
  rationale: "Fictional rationale.",
  priority: "medium",
  status: "approved",
  includeInPdf: true,
  approvedByAdvisor: true,
  createdAt: T,
  updatedAt: T,
  ...patch,
});

const NVDA = "h_okafor_nvda";
const MSFT = "h_okafor_msft";
const VXUS = "h_okafor_vxus";
const NYGO = "h_okafor_nygo";

/** The Okafor household (USD and US only), its brokerage recorded as taxable and every lot's cost basis below its value. */
function concise(m: M) {
  okafor(m, (s) => {
    m.useAtlasStore.setState({
      accounts: s.accounts.map((a) => ({ ...a, taxTreatment: { value: "taxable", reviewedAt: T } })) as never,
      holdings: s.holdings.map((h) => (h.assetClass === "cash" ? h : { ...h, costBasis: Math.round(h.nativeMarketValue * 0.6) })) as never,
    });
  });
  store(m).upsertRecommendation(
    rec("rec_trim_aapl", {
      title: "Trim Apple by 100,000",
      relatedHoldingId: AAPL,
      relatedAccountId: OKAFOR_ACC,
      actionAmount: 100_000,
      actionAmountUnit: "amount",
      clientBenefit: "Reduces the single largest position.",
      rationale: "Apple is the largest single holding.",
    })
  );
}
/**
 * Controller rulings round, item 1: the same household with recorded evidence for every holding's currency and country,
 * through the app's own paths: the advisor records each security (issuer country typed) and corrects its currency.
 */
async function evidenced(m: M) {
  concise(m);
  const { advisorRecord } = await import("@/components/exposure/classificationReview");
  const { classificationKey } = await import("@/engines/securityClassification");
  for (const h of store(m).holdings) {
    const key = classificationKey(h);
    const added = store(m).recordClassification(advisorRecord({ key, securityType: h.assetType ?? "etf", assetClass: h.assetClass, issuerCountry: "US", at: T }));
    if (!added.ok) throw new Error(added.error);
    const fixed = store(m).correctClassificationField(key, "currency", "USD", "Confirmed against the fictional statement.");
    if (!fixed.ok) throw new Error(fixed.error);
  }
}
const patch = (m: M, id: string, p: Partial<Holding>) => m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.id === id ? { ...h, ...p } : h)) });
const withoutBasis = (m: M, id: string, unknown: boolean) =>
  m.useAtlasStore.setState({
    holdings: store(m).holdings.map((h) => {
      if (h.id !== id) return h;
      const { costBasis: _drop, ...rest } = h;
      void _drop;
      return (unknown ? { ...rest, costBasisUnknown: { recordedAt: T } } : rest) as Holding;
    }),
  });

function approve(m: M): ApprovedSnapshot {
  const v = store(m).approveVersion("Fictional approval note.");
  if (!v.ok) throw new Error(v.failing.join("; "));
  return v.snapshot;
}
const markup = (m: M, v: ApprovedSnapshot, presentation: "issued" | "meeting" | "advisor_record") =>
  m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, m.snapshotTemplateProps(v, { variant: "final", presentation, issuedAt: T, timeZone: "UTC" }) as never));
/** Each page's header title, in order (the cover has none). */
const pages = (html: string) => [...html.matchAll(/class="pdf-headerline"><div class="left">(?:<span[^>]*>[^<]*<\/span>)?([^<]+)<\/div>/g)].map((x) => x[1].replace(/&amp;/g, "&"));
/** The disclosure headings printed on the Disclosures page. */
const disclosureHeadings = (html: string) => [...html.matchAll(/<div class="pdf-disclosure"><h4>([^<]+)<\/h4>/g)].map((x) => x[1].replace(/&#x27;/g, "'").replace(/&amp;/g, "&"));
const json = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
/** The same version as one approved before this change: no marker, its fingerprint recomputed over what it holds. */
const legacy = (m: L, v: ApprovedSnapshot): ApprovedSnapshot => {
  const inputs = { ...v.inputs } as ApprovedSnapshot["inputs"] & { clientSections?: string };
  delete inputs.clientSections;
  // Nor did it have the client PDF's wording marker (UI polish PR 3), which came later.
  delete inputs.clientWording;
  const b = { ...v, inputs };
  return { ...b, fingerprint: m.snapshotFingerprint(b) };
};
/** The same version as one approved with applicable-v1 but before the client PDF's wording marker (UI polish PR 3). */
const beforeWording = (m: L, v: ApprovedSnapshot): ApprovedSnapshot => {
  const inputs = { ...v.inputs };
  delete inputs.clientWording;
  const b = { ...v, inputs };
  return { ...b, fingerprint: m.snapshotFingerprint(b) };
};
const sha = (x: string) => createHash("sha256").update(x).digest("hex");

// The required disclosures, pinned by heading: every one must print in every client PDF, concise or not.
const REQUIRED_DISCLOSURES = [
  "General Investment Risk",
  "No Guarantee of Outcomes",
  "Not Tax, Legal, or Accounting Advice",
  "Data Sources",
  "Valuation",
  "Market Prices",
  "FX Rates",
  "Advisor Approval",
  "Fees and Expenses",
  "Conflicts of Interest",
  "Not an Offer or Agreement",
];
// Caveats printed outside the Disclosures page that always stay, word for word.
const TAX_CAVEAT =
  "No tax analysis is included in this proposal: it calculates no realized gains, tax costs or after-tax results. The advisor will coordinate implementation with the client's CPA and tax counsel. Items with potential tax impact include realization of capital gains in taxable accounts, asset location reviews between taxable and tax-advantaged accounts, and cross-border tax considerations for non-US holdings.";
const MANUAL_ASSUMPTION = "Manually valued or sponsor-reported values are advisor estimates and may not represent realizable values.";
const COUNTRY_NOTE = "Country exposure reflects each holding's primary country of issuance, not the underlying revenue or operational footprint. Cross-border tax, reporting, and succession considerations may apply.";
const CURRENCY_NOTE = "Currency exposure is computed from native-denominated holdings, all already in USD, so no currency conversion was needed. Hedging positions, if any, are presented separately in the appendix.";
// What the concise rule leaves out, by topic.
const CROSS_BORDER_LINES = ["Confirm cross-border tax and reporting implications for non-US holdings.", "Cross-border items reviewed with the household's tax counsel prior to execution."];
const MANUAL_LINES = ["Manually valued holdings are refreshed in coordination with sponsors and counsel.", "Manually valued holdings", "Manually Valued"];
const HARVEST_LINE = "Where applicable, sequence taxable events to align with the household's tax-loss harvesting calendar.";

// ---------------------------------------------------------------------------------------------------------------------
// The rule: pure predicates over the shared engines' outputs. `true` means the topic applies and is printed.
// ---------------------------------------------------------------------------------------------------------------------

const CREATED = "2026-10-01T12:00:00Z";
const client = (p: Partial<ClientProfile> = {}) => ({ reportingCountry: "US", taxResidency: "US", countryOfResidence: "US", proposalOutputCurrency: "USD", ...p }) as ClientProfile;
const acct = (p: Partial<Account> = {}): Account => ({ id: "a1", name: "Fictional Brokerage", type: "brokerage", baseCurrency: "USD", country: "US", taxTreatment: { value: "taxable", reviewedAt: T }, createdAt: CREATED, updatedAt: CREATED, ...p });
const hold = (p: Partial<Holding> = {}): Holding =>
  ({
    id: "h1",
    accountId: "a1",
    assetName: "Fictional Fund",
    assetClass: "equity",
    currency: "USD",
    country: "US",
    nativeMarketValue: 100_000,
    costBasis: 60_000,
    valuationDate: "2026-11-30",
    valuationSource: { kind: "statement", asOf: "2026-11-30", confidence: "high" },
    advisorVerification: "advisor_reviewed",
    dataQuality: [],
    createdAt: CREATED,
    updatedAt: CREATED,
    ...p,
  }) as Holding;

/** An evidence-grade record for a holding: the advisor typed the issuer country and corrected the currency. */
const evidence = (h: Holding, p: Partial<SecurityClassification> = {}): SecurityClassification => ({
  key: `holding:${h.id}`,
  securityType: "etf",
  assetClass: h.assetClass,
  issuerCountry: "US",
  currency: "USD",
  provenance: { status: "advisor_entered", source: "advisor", reviewedBy: "advisor", reviewedAt: T },
  corrections: [{ at: T, field: "currency", from: undefined, to: "USD", reason: "Confirmed against the fictional statement." }],
  ...p,
});
const both = (hs: Holding[]) => hs.map((h) => evidence(h));

describe("crossBorderApplies: left out only when every currency and country is shown to be stated and in the base", () => {
  it("proven absent: every holding (cash included) has a record stating USD and the US, as do the accounts and the client", async () => {
    const m = await load();
    const hs = [hold(), hold({ id: "c", assetClass: "cash", costBasis: undefined })];
    expect(m.crossBorderApplies({ client: client(), accounts: [acct()], holdings: hs, classifications: both(hs) })).toBe(false);
    // Matched by identifier as well as by holding.
    const t = hold({ id: "t", identifier: { type: "ticker", value: "fict" } as never });
    expect(m.crossBorderApplies({ client: client(), accounts: [acct()], holdings: [t], classifications: [evidence(t, { key: "ticker:FICT" })] })).toBe(false);
    // A verified source's country counts as stated, as does an advisor correction of it.
    const verified = evidence(hs[0], { provenance: { status: "verified", source: "sec_edgar", retrievedAt: T } });
    expect(m.crossBorderApplies({ client: client(), accounts: [acct()], holdings: [hs[0]], classifications: [verified] })).toBe(false);
  });

  it("a holding in USD and the US with no record keeps it: its values may be the defaults", async () => {
    const m = await load();
    const hs = [hold(), hold({ id: "c", assetClass: "cash", costBasis: undefined })];
    expect(m.crossBorderApplies({ client: client(), accounts: [acct()], holdings: hs })).toBe(true);
    expect(m.crossBorderApplies({ client: client(), accounts: [acct()], holdings: hs, classifications: [evidence(hs[0])] })).toBe(true);
  });

  it("an imported holding whose country came from the default keeps it, even with its currency on the statement line", async () => {
    const m = await load();
    const { parseCsvText } = await import("@/ingestion/parsers/parseCsv");
    const { extractionToWorkspace } = await import("@/ingestion/documents/toWorkspace");
    const csv = "Symbol,Description,Quantity,Price,Market Value,Currency\nFICT,FICTIONAL INDUSTRIES INC,10,200,2000,USD\n";
    const w = extractionToWorkspace({ ok: true, accounts: parseCsvText(csv, "f").accounts, warnings: [], extractionMethod: "papaparse", extractionMs: 1 } as never, { fileName: "fictional.csv", reportingCurrency: "USD", country: "US", sourceType: "csv" });
    const [h] = w.holdings;
    expect([h.currency, h.country]).toEqual(["USD", "US"]);
    expect(m.crossBorderApplies({ client: client(), accounts: w.accounts, holdings: w.holdings, classifications: [] })).toBe(true);
    // A public-source lookup states the issuer's country but copies the holding's own currency: still not shown to be stated.
    const lookedUp = evidence(h, { key: "ticker:FICT", provenance: { status: "verified", source: "sec_edgar", retrievedAt: T }, corrections: [] });
    expect(m.crossBorderApplies({ client: client(), accounts: w.accounts, holdings: w.holdings, classifications: [lookedUp] })).toBe(true);
    // The advisor confirms the currency too: now both are shown.
    expect(m.crossBorderApplies({ client: client(), accounts: w.accounts, holdings: w.holdings, classifications: [{ ...lookedUp, corrections: evidence(h).corrections }] })).toBe(false);
  });

  it("a record that doesn't state the value keeps it: unknown status, Claude's, no country, no advisor currency, a malformed entry", async () => {
    const m = await load();
    const h = hold();
    const keeps = (c: unknown[]) => expect(m.crossBorderApplies({ client: client(), accounts: [acct()], holdings: [h], classifications: c as SecurityClassification[] })).toBe(true);
    keeps([evidence(h, { provenance: { status: "unknown", source: "statement" }, corrections: [] })]);
    keeps([evidence(h, { provenance: { status: "ai_suggested", source: "claude" } as never, corrections: [] })]);
    keeps([evidence(h, { provenance: { status: "verified", source: "claude" } as never })]);
    keeps([evidence(h, { issuerCountry: undefined })]);
    keeps([evidence(h, { corrections: [] })]);
    keeps([{ key: `holding:${h.id}` }, null, 7]);
    keeps([{ ...evidence(h), corrections: [null, ...evidence(h).corrections] }]);
  });

  it("an unknown country, nothing to judge, or a missing reporting country keeps it", async () => {
    const m = await load();
    const h = hold({ country: undefined });
    expect(m.crossBorderApplies({ client: client(), accounts: [acct()], holdings: [h], classifications: both([h]) })).toBe(true);
    expect(m.crossBorderApplies({ client: client(), accounts: [acct()], holdings: [], classifications: [] })).toBe(true);
    const c = hold({ currency: "" as never });
    expect(m.crossBorderApplies({ client: client(), accounts: [acct()], holdings: [c], classifications: both([c]) })).toBe(true);
    expect(m.crossBorderApplies({ client: client({ reportingCountry: undefined as never }), accounts: [acct()], holdings: [hold()], classifications: both([hold()]) })).toBe(true);
  });

  it("a non-base currency, country, account, client residence or stated value keeps it", async () => {
    const m = await load();
    const keeps = (p: { client?: ClientProfile; accounts?: Account[]; holdings?: Holding[]; records?: SecurityClassification[] }) => {
      const holdings = p.holdings ?? [hold()];
      expect(m.crossBorderApplies({ client: p.client ?? client(), accounts: p.accounts ?? [acct()], holdings, classifications: p.records ?? both(holdings) })).toBe(true);
    };
    keeps({ holdings: [hold({ currency: "EUR" })] });
    keeps({ holdings: [hold({ country: "GB" })] });
    keeps({ accounts: [acct({ baseCurrency: "CAD" })] });
    keeps({ accounts: [acct({ country: "CA" })] });
    keeps({ client: client({ taxResidency: "GB" }) });
    keeps({ client: client({ countryOfResidence: "CH" }) });
    keeps({ records: [evidence(hold(), { issuerCountry: "IE" })] });
    keeps({ records: [evidence(hold(), { currency: "EUR" })] });
    // A liability counts: a mortgage in another currency is cross-border.
    keeps({ holdings: [hold(), hold({ id: "l", assetClass: "liability", isLiability: true, currency: "GBP", nativeMarketValue: -50_000 })] });
  });
});

describe("manualValuesApply: left out only when no value is manual and every value source is known", () => {
  it("proven absent: statement, advisor-entered, override and recorded market data values", async () => {
    const m = await load();
    const hs = [
      hold(),
      hold({ id: "h2", valuationSource: { kind: "advisor_entered", confidence: "high" } }),
      hold({ id: "h3", valuationSource: { kind: "advisor_override", confidence: "high" } }),
      hold({ id: "h4", valuationSource: { kind: "market_data", confidence: "high", providerName: "Fictional feed" } }),
    ];
    expect(m.manualValuesApply(hs)).toBe(false);
  });
  it("a manual valuation, or an approved value taken from one, keeps it", async () => {
    const m = await load();
    expect(m.manualValuesApply([hold(), hold({ id: "h2", valuationSource: { kind: "manual_valuation", confidence: "medium" } })])).toBe(true);
    const approvedFromManual = hold({ id: "h3", proposalApprovedValue: { amount: 100_000, currency: "USD", source: { kind: "manual_valuation", confidence: "medium" }, lockedAt: T, lockedBy: "Fictional" } as never });
    expect(m.manualValuesApply([approvedFromManual])).toBe(true);
  });
  it("an unknown source (a mock or placeholder value, or a kind the app doesn't know) keeps it", async () => {
    const m = await load();
    expect(m.manualValuesApply([hold({ valuationSource: { kind: "mock", confidence: "low" } })])).toBe(true);
    expect(m.manualValuesApply([hold({ valuationSource: { kind: "guess" as never, confidence: "low" } })])).toBe(true);
  });
});

describe("taxLossHarvestApplies: left out only when every taxable lot has a recorded basis and no lot is at a loss", () => {
  it("proven absent: a taxable account with every basis recorded and no loss; a tax-deferred account's lots don't matter", async () => {
    const m = await load();
    const ira = acct({ id: "a2", type: "ira_traditional" as never, taxTreatment: { value: "tax_deferred", reviewedAt: T } });
    const hs = [hold(), hold({ id: "c", assetClass: "cash", costBasis: undefined }), hold({ id: "i", accountId: "a2", costBasis: 500_000 })];
    expect(m.taxLossHarvestApplies({ accounts: [acct(), ira], holdings: hs, approved: [] })).toBe(false);
  });
  it("an unknown or missing cost basis in a taxable account keeps it", async () => {
    const m = await load();
    expect(m.taxLossHarvestApplies({ accounts: [acct()], holdings: [hold({ costBasis: undefined })], approved: [] })).toBe(true);
    expect(m.taxLossHarvestApplies({ accounts: [acct()], holdings: [hold({ costBasis: undefined, costBasisUnknown: { recordedAt: T } })], approved: [] })).toBe(true);
  });
  it("an account's tax treatment not recorded, or recorded as Unknown, keeps it", async () => {
    const m = await load();
    expect(m.taxLossHarvestApplies({ accounts: [acct({ taxTreatment: undefined })], holdings: [hold()], approved: [] })).toBe(true);
    expect(m.taxLossHarvestApplies({ accounts: [acct({ taxTreatment: { value: "unknown", reviewedAt: T } })], holdings: [hold()], approved: [] })).toBe(true);
    expect(m.taxLossHarvestApplies({ accounts: [], holdings: [hold()], approved: [] })).toBe(true);
  });
  it("an unrealised loss keeps it: value below basis, a recorded negative gain or loss, or a value in another currency", async () => {
    const m = await load();
    expect(m.taxLossHarvestApplies({ accounts: [acct()], holdings: [hold({ costBasis: 100_000.01 })], approved: [] })).toBe(true);
    expect(m.taxLossHarvestApplies({ accounts: [acct()], holdings: [hold({ unrealizedGainLoss: -10 })], approved: [] })).toBe(true);
    const otherCurrency = hold({ proposalApprovedValue: { amount: 100_000, currency: "EUR", source: { kind: "statement", confidence: "high" }, lockedAt: T, lockedBy: "Fictional" } as never });
    expect(m.taxLossHarvestApplies({ accounts: [acct()], holdings: [otherCurrency], approved: [] })).toBe(true);
    // Value equal to basis is not a loss.
    expect(m.taxLossHarvestApplies({ accounts: [acct()], holdings: [hold({ costBasis: 100_000 })], approved: [] })).toBe(false);
  });
  it("an approved tax-loss harvest keeps it", async () => {
    const m = await load();
    expect(m.taxLossHarvestApplies({ accounts: [acct()], holdings: [hold()], approved: [rec("r", { type: "tax_loss_harvest" })] })).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The documents.
// ---------------------------------------------------------------------------------------------------------------------

describe("the concise client PDF (Okafor-style: USD only and shown to be, no manual values, no taxable losses)", () => {
  it("freezes the marker, leaves out the three topics, and keeps every disclosure and caveat", async () => {
    const m = await load();
    await evidenced(m);
    const v = approve(m);
    expect((v.inputs as { clientSections?: string }).clientSections).toBe("applicable-v1");
    const html = markup(m, v, "issued");
    const t = textOf(html);
    const titles = pages(html);
    // The two exposure pages repeat a single 100% slice: left out; their notes move to Current Portfolio, word for word.
    expect(titles).not.toContain("Currency Exposure");
    expect(titles).not.toContain("Country Exposure");
    expect(titles).toEqual(expect.arrayContaining(["Your Proposal", "Executive Summary", "Current Portfolio", "Proposed Portfolio", "Tax Considerations & Implementation", "Data Sources & Quality", "Assumptions", "Disclosures"]));
    expect(t).toContain(COUNTRY_NOTE);
    expect(t).toContain(CURRENCY_NOTE);
    expect(t).toContain("Every holding is recorded in USD with country US, so currency and country exposure have no pages of their own.");
    // The pages after them keep consecutive numbers.
    const numbered = [...html.matchAll(/class="pdf-headerline"><div class="left"><span class="pdf-eyebrow"[^>]*>(\d\d)<\/span>/g)].map((x) => Number(x[1]));
    expect(numbered).toEqual(numbered.map((_, i) => i));
    for (const line of [...CROSS_BORDER_LINES, HARVEST_LINE, ...MANUAL_LINES]) expect(t, line).not.toContain(line);
    expect(t).not.toMatch(/harvest/i);
    // Every required disclosure, the tax caveat, the assumptions and the sample notices stay.
    expect(disclosureHeadings(html)).toEqual(expect.arrayContaining(REQUIRED_DISCLOSURES));
    expect(disclosureHeadings(html)).toEqual(v.inputs.disclosures.map((d) => d.title));
    expect(t).toContain(TAX_CAVEAT);
    expect(t).toContain(MANUAL_ASSUMPTION);
    expect(t).toContain("The names, firm, holdings and figures in this document are fictional");
    // One per section box (sections may share a box); in print the page's margin box carries it on every page.
    expect((html.match(/class="pdf-sample-notice"/g) ?? []).length).toBe(boxes(html).length);
  });

  it("a disclosure the advisor included is never dropped: Cross-Border Considerations stays while the pages go", async () => {
    const m = await load();
    await evidenced(m);
    m.useAtlasStore.setState({ proposal: { ...store(m).proposal, disclosureIds: [...store(m).proposal.disclosureIds, "cross_border"] } });
    const v = approve(m);
    const html = markup(m, v, "issued");
    expect(pages(html)).not.toContain("Country Exposure");
    expect(disclosureHeadings(html)).toEqual(v.inputs.disclosures.map((d) => d.title));
    expect(disclosureHeadings(html)).toContain("Cross-Border Considerations");
    expect(disclosureHeadings(html)).toEqual(expect.arrayContaining(REQUIRED_DISCLOSURES));
  });

  it("the meeting view and the final-PDF route show the same concise document; it reprints identically every time", async () => {
    const m = await load();
    await evidenced(m);
    const v = approve(m);
    const issued = markup(m, v, "issued");
    expect(markup(m, v, "issued")).toBe(issued);
    expect(markup(m, json(v), "issued")).toBe(issued);
    expect(pages(markup(m, v, "meeting"))).toEqual(pages(issued));
    const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
    const post = () => POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify({ snapshot: json(v), timeZone: "UTC" }) }), { params: Promise.resolve({ id: "p1" }) });
    expect((await post()).status).toBe(200);
    expect((await post()).status).toBe(200);
    expect(m.fake.html).toHaveLength(2);
    expect(m.fake.html[1]).toBe(m.fake.html[0]);
    expect(pages(m.fake.html[0])).toEqual(pages(issued));
    expect(pages(m.fake.html[0])).not.toContain("Currency Exposure");
  });

  it("the route's workspace draft and the in-browser preview use the same rule", async () => {
    const m = await load();
    await evidenced(m);
    const s = store(m);
    const state = { client: s.client, advisor: s.advisor, accounts: s.accounts, holdings: s.holdings, recommendations: s.recommendations, sections: s.proposalSections, disclosures: s.disclosures.filter((d) => d.required), proposal: s.proposal, fxRates: s.fxRates, classifications: s.classifications };
    const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
    const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=draft", { method: "POST", body: JSON.stringify({ state: json(state), timeZone: "UTC" }) }), { params: Promise.resolve({ id: "p1" }) });
    expect(res.status).toBe(200);
    expect(pages(m.fake.html[0])).not.toContain("Country Exposure");
    expect(textOf(m.fake.html[0])).not.toContain(HARVEST_LINE);
    // The preview page passes the same marker as the route and a new version.
    const preview = readFileSync("src/app/proposal-pdf/[id]/page.tsx", "utf8");
    expect(preview).toMatch(/clientSections=\{CLIENT_SECTIONS\}/);
  });
});

describe("a default is not evidence: the same household without records keeps cross-border", () => {
  it("in USD and the US by its holdings' own values, but nothing shows they were stated: both exposure pages and lines stay", async () => {
    const m = await load();
    concise(m);
    expect(store(m).classifications).toEqual([]);
    const html = markup(m, approve(m), "issued");
    const t = textOf(html);
    expect(pages(html)).toEqual(expect.arrayContaining(["Currency Exposure", "Country Exposure"]));
    for (const line of CROSS_BORDER_LINES) expect(t, line).toContain(line);
    expect(t).not.toContain("so currency and country exposure have no pages of their own");
    // The other two topics are still judged on their own evidence.
    expect(t).not.toContain(HARVEST_LINE);
    expect(t).not.toContain("Manually Valued");
  });

  it("one holding without a record (the cash line) is enough to keep it", async () => {
    const m = await load();
    await evidenced(m);
    store(m).removeClassification("holding:h_okafor_cash");
    const html = markup(m, approve(m), "issued");
    expect(pages(html)).toEqual(expect.arrayContaining(["Currency Exposure", "Country Exposure"]));
  });
});

/** Each section box (`.pdf-page`) and the heading titles it holds, in order. */
const boxes = (html: string) => html.split('<div class="pdf-page"').slice(1).map((b) => pages(b));

describe("concise through layout: short sections share a box with the one before (marker versions only)", () => {
  const APX_M = "Appendix — Valuation & Exchange-Rate Sources";
  it("joins the named sections without dropping, reordering or renumbering any heading", async () => {
    const m = await load();
    concise(m);
    const v = approve(m);
    const html = markup(m, v, "issued");
    const legacyHtml = markup(m, legacy(m, v), "issued");
    // Every heading the legacy reprint has, once each and in the same order (cross-border is kept here, so nothing folds).
    expect(pages(html)).toEqual(pages(legacyHtml));
    expect(new Set(pages(html)).size).toBe(pages(html).length);
    // Fewer boxes than headings: the joined ones share.
    const b = boxes(html);
    expect(b.length).toBeLessThan(pages(html).length);
    expect(b).toContainEqual(["Proposed Portfolio", "Advisor Recommendations"]);
    expect(b).toContainEqual(["Currency Exposure", "Country Exposure"]);
    expect(b).toContainEqual(["Risk, Liquidity, Fees & Income", "Tax Considerations & Implementation"]);
    expect(b.find((x) => x[0] === "Appendix — Accounts")).toEqual(expect.arrayContaining(["Appendix — Accounts", APX_M]));
    // Sections not named stay in a box of their own.
    for (const own of ["Your Proposal", "Executive Summary", "Client Profile", "Current Portfolio", "Data Sources & Quality", "Assumptions", "Disclosures"]) expect(b, own).toContainEqual([own]);
    // Numbers stay consecutive across joined headings.
    const numbered = [...html.matchAll(/class="pdf-headerline"><div class="left"><span class="pdf-eyebrow"[^>]*>(\d\d)<\/span>/g)].map((x) => Number(x[1]));
    expect(numbered).toEqual(numbered.map((_, i) => i));
    // A joined heading keeps the page from breaking right after it (a style only the concise document carries).
    expect(html).toMatch(/\.pdf-joined \.pdf-headerline\s*\{[^}]*break-after:\s*avoid/);
    expect(legacyHtml).not.toContain("pdf-joined");
    // Fix round 1: in print the box footer is hidden and the page's margin boxes carry the same footer on every physical
    // page (firm · prepared · version at the left, the physical page number at the right), never on the cover. The real
    // print is checked page by page in conciseClientFooters.test.ts.
    const footerText = `${store(m).advisor.firmName} · Prepared December 16, 2026 · Approved version ${v.version}`;
    expect(html).toMatch(/@media print\s*\{\s*\.pdf-page \.pdf-footer\s*\{\s*display:\s*none/);
    expect(html).toContain(`@bottom-left{content:${JSON.stringify(footerText)}`);
    expect(html).toContain('@bottom-right{content:"Page " counter(page)');
    expect(html).toMatch(/@page cover\s*\{\s*@bottom-left\s*\{\s*content:\s*none;?\s*\}\s*@bottom-right\s*\{\s*content:\s*none/);
    expect(legacyHtml).not.toContain("@bottom-left");
  });

  it("the legacy reprint and the advisor record keep one section per box", async () => {
    const m = await load();
    concise(m);
    const v = approve(m);
    for (const html of [markup(m, legacy(m, v), "issued"), markup(m, v, "advisor_record")]) expect(boxes(html).every((x) => x.length === 1)).toBe(true);
  });

  it("with the exposure pages folded, Current Portfolio stays alone and Risk still takes Tax", async () => {
    const m = await load();
    await evidenced(m);
    const b = boxes(markup(m, approve(m), "issued"));
    expect(b).toContainEqual(["Current Portfolio"]);
    expect(b).toContainEqual(["Risk, Liquidity, Fees & Income", "Tax Considerations & Implementation"]);
  });
});

/** What Deliver › Contents shows for the store as it is: the page's own computation. */
async function contents(m: L) {
  const s = store(m);
  const holdings = m.normalizeHoldings(s.holdings, s.fxRates, "USD");
  const approved = s.recommendations.filter((r) => r.approvedByAdvisor);
  const { applyRecommendationsToProposed } = await import("@/engines/proposalEngine");
  const proposedHoldings = applyRecommendationsToProposed(holdings, approved, s.accounts, { reportingCurrency: "USD", rates: s.fxRates, now: NOW }).holdings;
  return m.contentsInclusion(s.proposalSections, m.clientTopicFindings({ client: s.client, accounts: s.accounts, holdings, proposedHoldings, approved, classifications: s.classifications }));
}

describe("fix round 1: Contents names exactly what a concise version leaves out, and what still prints", () => {
  it("every line a Not included row names is absent from the concise PDF and present in the full one; every caveat it keeps prints", async () => {
    const m = await load();
    await evidenced(m);
    m.useAtlasStore.setState({ proposal: { ...store(m).proposal, disclosureIds: [...store(m).proposal.disclosureIds, "cross_border"] } });
    const inc = await contents(m);
    const v = approve(m);
    const html = markup(m, v, "issued");
    const full = textOf(markup(m, legacy(m, v), "issued"));
    const t = textOf(html);
    expect(inc.topics.every((x) => !x.included)).toBe(true);
    for (const topic of inc.topics) {
      expect(topic.omits.length, topic.key).toBeGreaterThan(0);
      for (const line of topic.omits) {
        expect(t, `${topic.key} omits: ${line}`).not.toContain(line);
        expect(full, `${topic.key} omits (full version prints it): ${line}`).toContain(line);
      }
      for (const line of topic.keeps) expect(t, `${topic.key} keeps: ${line}`).toContain(line);
      expect(topic.stillPrints, topic.key).toMatch(/still print/);
    }
    expect(disclosureHeadings(html)).toContain("Cross-Border Considerations");
    const { sectionLabel } = await import("@/engines/proposalEngine");
    const folded = inc.sections.filter((x) => !x.included && x.reason);
    expect(folded.map((x) => x.key)).toEqual(["currency_exposure", "country_exposure"]);
    for (const r of folded) expect(pages(html), r.key).not.toContain(sectionLabel(store(m).proposalSections.find((x) => x.key === r.key)!));
  });

  it("a kept topic's lines all print", async () => {
    const m = await load();
    concise(m);
    patch(m, NYGO, { valuationSource: { kind: "manual_valuation", asOf: "2026-11-30", confidence: "medium", note: "Fictional manual estimate" } });
    patch(m, NVDA, { costBasis: 900_000 });
    const inc = await contents(m);
    const t = textOf(markup(m, approve(m), "issued"));
    expect(inc.topics.every((x) => x.included)).toBe(true);
    for (const topic of inc.topics) for (const line of [...topic.omits, ...topic.keeps]) expect(t, `${topic.key}: ${line}`).toContain(line);
  });
});

describe("fix round 1: the folded exposure notes state the investment scope once", () => {
  it("one scope sentence on Current Portfolio for a scoped household", async () => {
    const m = await load();
    await evidenced(m);
    const html = markup(m, approve(m), "issued");
    const notes = html.match(/<div data-section="exposure-notes">([\s\S]*?)<\/div>/)?.[1] ?? "";
    expect(notes).toContain("Currency exposure is computed");
    expect(notes.split("Figures cover the investment scope only").length - 1).toBe(1);
  });
});

describe("applicable-v1 is frozen: its concise client PDF reprints exactly as approved", () => {
  // Recorded after fix round 1, for the same seeded steps. A change to the v1 rules (clientTopicFindings and its frozen
  // issuer-country basis), the joins or the concise print styles changes these: such a change needs `applicable-v2`.
  const V1_KEPT_SHA = "f279f511e963d84d3fcb9e840856c1b44880c3c835959e455ad34bd2c57f4d30";
  const V1_FOLDED_SHA = "caad3453d5769e40da51e2a9fbe90d384fa9e2383d4399971e1156baa810eb35";
  it("cross-border kept (no records) and folded (advisor records), byte for byte", async () => {
    const m = await load();
    concise(m);
    const kept = sha(markup(m, beforeWording(m, approve(m)), "issued"));
    vi.resetModules();
    const n = await load();
    await evidenced(n);
    const folded = sha(markup(n, beforeWording(n, approve(n)), "issued"));
    expect({ kept, folded }).toEqual({ kept: V1_KEPT_SHA, folded: V1_FOLDED_SHA });
  });
});

describe("a household that needs each topic keeps it", () => {
  it("a holding outside the base country keeps the exposure pages and both cross-border lines, and only those", async () => {
    const m = await load();
    await evidenced(m);
    patch(m, VXUS, { country: "GB" });
    const html = markup(m, approve(m), "issued");
    const t = textOf(html);
    expect(pages(html)).toEqual(expect.arrayContaining(["Currency Exposure", "Country Exposure"]));
    for (const line of CROSS_BORDER_LINES) expect(t, line).toContain(line);
    expect(t).not.toContain("so currency and country exposure have no pages of their own");
    expect(t).not.toContain(HARVEST_LINE);
    expect(t).not.toContain("Manually Valued");
  });

  it("a holding in another currency keeps the cross-border content", async () => {
    const m = await load();
    await evidenced(m);
    const EURUSD: FxRate = { base: "EUR", quote: "USD", rate: 1.1, asOf: "2026-12-15T00:00:00.000Z", source: "ECB" };
    m.useAtlasStore.setState({ fxRates: [EURUSD] });
    patch(m, VXUS, { currency: "EUR", nativeMarketValue: 150_000, costBasis: 90_000 });
    const html = markup(m, approve(m), "issued");
    expect(pages(html)).toEqual(expect.arrayContaining(["Currency Exposure", "Country Exposure"]));
    for (const line of CROSS_BORDER_LINES) expect(textOf(html), line).toContain(line);
  });

  it("a manually valued holding keeps the manual-value row, stat and plan step", async () => {
    const m = await load();
    await evidenced(m);
    patch(m, NYGO, { valuationSource: { kind: "manual_valuation", asOf: "2026-11-30", confidence: "medium", note: "Advisor's manual estimate (fictional)" } });
    const t = textOf(markup(m, approve(m), "issued"));
    for (const line of MANUAL_LINES) expect(t, line).toContain(line);
    expect(t).not.toContain(HARVEST_LINE);
  });

  it("a lot at a loss in the taxable account keeps the harvesting line", async () => {
    const m = await load();
    await evidenced(m);
    patch(m, NVDA, { costBasis: 900_000 });
    const t = textOf(markup(m, approve(m), "issued"));
    expect(t).toContain(HARVEST_LINE);
    for (const line of CROSS_BORDER_LINES) expect(t, line).not.toContain(line);
  });

  it("an unknown or missing cost basis keeps the harvesting line; so does an account whose tax treatment isn't recorded", async () => {
    for (const edit of [(m: M) => withoutBasis(m, MSFT, true), (m: M) => withoutBasis(m, MSFT, false), (m: M) => m.useAtlasStore.setState({ accounts: store(m).accounts.map((a) => ({ ...a, taxTreatment: undefined })) })]) {
      vi.resetModules();
      const m = await load();
      await evidenced(m);
      edit(m);
      expect(textOf(markup(m, approve(m), "issued"))).toContain(HARVEST_LINE);
    }
  });
});

describe("approved versions reprint exactly as approved", () => {
  // Recorded on the code before this change (bb8310b) for the same seeded steps: the client PDF of the version as that
  // code approved it (no marker), and its advisor record with the version fingerprint written as <fingerprint>.
  const LEGACY_CLIENT_SHA = "57a6b15d7181a23da8ed3c17751b92b4b3bd4c2a0d1712bede21d482b6e0eed0";
  const RECORD_SHA = "b1da8a508936fdcce9430303c0b9d098be329e741b1b1fdc57b605b68c2535ad";
  const unfingerprinted = (html: string, v: ApprovedSnapshot) => html.split(v.fingerprint).join("<fingerprint>");

  it("a version without the marker prints its full section set, byte-identical to the code before this change", async () => {
    const m = await load();
    concise(m);
    const old = legacy(m, approve(m));
    expect(m.snapshotIntegrity(old)).toBeNull();
    const html = markup(m, old, "issued");
    expect(pages(html)).toEqual(expect.arrayContaining(["Currency Exposure", "Country Exposure"]));
    const t = textOf(html);
    for (const line of [...CROSS_BORDER_LINES, HARVEST_LINE, ...MANUAL_LINES]) expect(t, line).toContain(line);
    expect(sha(html)).toBe(LEGACY_CLIENT_SHA);
    // Through the route too, and the same every time.
    const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
    for (let i = 0; i < 2; i++) {
      const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify({ snapshot: json(old), timeZone: "UTC" }) }), { params: Promise.resolve({ id: "p1" }) });
      expect(res.status).toBe(200);
    }
    expect(m.fake.html[1]).toBe(m.fake.html[0]);
    expect(pages(m.fake.html[0])).toEqual(pages(html));
  });

  it("the Advisor record is unchanged: byte-identical to the code before this change apart from the version fingerprint", async () => {
    const m = await load();
    concise(m);
    const v = approve(m);
    const record = markup(m, v, "advisor_record");
    expect(sha(unfingerprinted(record, v))).toBe(RECORD_SHA);
    // And the marker plays no part in it.
    const old = legacy(m, v);
    expect(unfingerprinted(markup(m, old, "advisor_record"), old)).toBe(unfingerprinted(record, v));
  });

  it("the marker is part of the version: the fingerprint covers it, an unknown value isn't a version, backups keep it", async () => {
    const m = await load();
    concise(m);
    const v = approve(m);
    expect(m.snapshotIntegrity(v)).toBeNull();
    const stripped = json(v) as unknown as { inputs: Record<string, unknown> };
    delete stripped.inputs.clientSections;
    expect(m.snapshotIntegrity(stripped as never)).not.toBeNull();
    const unknown = json(v) as unknown as { inputs: Record<string, unknown> };
    unknown.inputs.clientSections = "applicable-v9";
    expect(m.checkSnapshot(unknown).ok).toBe(false);
    // The route refuses a version whose marker was removed without approving it again, as before for any edit.
    const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
    const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify({ snapshot: stripped, timeZone: "UTC" }) }), { params: Promise.resolve({ id: "p1" }) });
    expect(res.status).toBe(422);
    expect(store(m).snapshots[0]).toEqual(v);
    // The workspace still matches the version it approved, and a version approved before the marker still matches too.
    expect(m.snapshotStatus(v, store(m) as never, NOW)).toEqual({ kind: "matches" });
    expect(m.snapshotStatus(legacy(m, v), store(m) as never, NOW)).toEqual({ kind: "matches" });
    // Export and restore keep it, byte-identical; a backup holding a version without it restores as before.
    const parsed = m.parseBackup(m.serializeBackup(m.createBackup(store(m), NOW)), { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) });
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    expect(JSON.stringify(parsed.backup.engagement.snapshots.find((x) => x.id === v.id))).toBe(JSON.stringify(v));
    m.useAtlasStore.setState({ snapshots: [legacy(m, v)] });
    const parsedOld = m.parseBackup(m.serializeBackup(m.createBackup(store(m), NOW)), { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) });
    if (!parsedOld.ok) throw new Error(parsedOld.errors.join("; "));
    expect(JSON.stringify(parsedOld.backup.engagement.snapshots[0])).toBe(JSON.stringify(legacy(m, v)));
  });
});
