import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import type { ApprovedSnapshot, Recommendation } from "@/domain/types";
import { ACC, BONDS, EQUITY, NOW, account, holding, load as loadFixture, portfolio, store, textOf } from "./support/allocationFixture";

vi.mock("puppeteer-core", async () => (await import("./support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("./support/fakeChromium")).chromiumPathModule);
vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

// Proposal delivery (#128's third slice, docs/roadmap/PROPOSAL_DELIVERY.md). One approved version, two documents: the
// client PDF opens with the client's goal, what changes or stays the same, and why; the advisor record traces the
// decision to its evidence and the exact version, with the internal notes the client PDF leaves out. Fictional
// one-account portfolio: USD 500,000, of which USD 25,000 is cash.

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

beforeEach(async () => {
  vi.resetModules();
  storage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  (await import("./support/fakeChromium")).chromium.reset();
});
afterEach(() => vi.useRealTimers());

async function load() {
  return { ...(await loadFixture()), fake: (await import("./support/fakeChromium")).chromium, ...(await import("@/engines/proposalStory")), ...(await import("@/engines/snapshotRecord")) };
}
type M = Awaited<ReturnType<typeof load>>;

const T = "2026-11-27T12:00:00Z";
const rec = (id: string, patch: Partial<Recommendation>): Recommendation => ({
  id,
  title: id,
  type: "increase",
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

// Canaries: internal text that must reach the advisor record and never the client PDF.
const APPROVAL_NOTE = "APPROVAL-NOTE-CANARY: reviewed with the compliance desk.";
const COMPLIANCE = "COMPLIANCE-CANARY: suitability file 7.";
const STEP = "STEP-CANARY: place after the dividend date.";
const BENEFIT = "Moves the mix toward the 70/30 growth model the client agreed, using cash already held.";

function fundedChange(m: M) {
  portfolio(m, "growth");
  store(m).upsertRecommendation(
    rec("rec_buy", {
      title: "Add 20,000 to the core bond fund",
      relatedHoldingId: BONDS,
      relatedAccountId: ACC,
      actionAmount: 20_000,
      actionAmountUnit: "amount",
      rationale: "Bonds are 25% against a 30% model weight; cash above the reserve can close part of the gap.",
      clientBenefit: BENEFIT,
      complianceNote: COMPLIANCE,
      implementationStep: STEP,
    })
  );
}
const KEEP_REASON = "The current 70/25/5 mix already fits the client's twenty-year growth objective and high loss ability; trading now would only add cost.";
function keepCurrent(m: M) {
  portfolio(m, "growth");
  store(m).upsertRecommendation(rec("rec_keep", { type: "hold", title: "Keep current holdings", rationale: KEEP_REASON }));
}
function approve(m: M, note = APPROVAL_NOTE): ApprovedSnapshot {
  const v = store(m).approveVersion(note);
  if (!v.ok) throw new Error(v.failing.join("; "));
  return v.snapshot;
}
const render = (m: M, v: ApprovedSnapshot, presentation: "issued" | "meeting" | "advisor_record") =>
  textOf(m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, m.snapshotTemplateProps(v, { variant: "final", presentation, issuedAt: NOW.toISOString(), timeZone: "UTC" }) as never)));

async function post(body: object, query = "variant=final") {
  const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
  const res = await POST(new Request(`http://localhost/api/proposals/p1/generate-pdf?${query}`, { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "p1" }) });
  return { status: res.status, filename: res.headers.get("X-Filename"), error: res.status === 200 ? "" : ((await res.json()) as { error: string }).error };
}
const json = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

describe("the client PDF leads with the goal, what changes and why", () => {
  it("a funded change: the goal, each holding from and to, what stays, and the client benefit; nothing internal", async () => {
    const m = await load();
    fundedChange(m);
    const v = approve(m);
    expect(v.inputs.deliveryLayout).toBe("client-story-v1");
    const t = render(m, v, "issued");

    // It leads: Your Proposal comes straight after the cover, before the executive summary.
    expect(t.indexOf("Your Proposal")).toBeGreaterThan(0);
    expect(t.indexOf("Your Proposal")).toBeLessThan(t.indexOf("Executive Summary"));
    expect(t).toContain("Your goal Objectives: Primary: Grow wealth. Time horizon: 20 years.");
    expect(t).toContain("What changes Fictional Core Bond Fund in Fictional Taxable Account: from $125,000.00 to $145,000.00. Cash in Fictional Taxable Account: from $25,000.00 to $5,000.00.");
    expect(t).toContain("Your other holding stays as it is.");
    // (The text helper puts a space between tags: "fund : …" here is "fund: …" in the document.)
    expect(t).toContain(`Why Add 20,000 to the core bond fund : ${BENEFIT}`);
    expect(t).toContain("This proposal covers Fictional Taxable Account.");
    expect(t).toContain("These are the figures of approved version 1, in USD.");
    // The exact version is on the client's copy.
    expect(t).toContain(`Fingerprint ${v.fingerprint}`);
    expect(t).not.toContain("→");

    // Internal notes and the working record stay out of the client PDF.
    for (const internal of [APPROVAL_NOTE, COMPLIANCE, STEP, "Reviewed Package", "Approved actions, in order", "Compliance Checklist", "Advisor-authored", "Prepared by", "Readiness checks, rerun", "Advisor record"]) {
      expect(t, internal).not.toContain(internal);
    }
  });

  it("agrees with the frozen version: the story's figures are the version's own results", async () => {
    const m = await load();
    fundedChange(m);
    const v = approve(m);
    // The version's results, recomputed from its own inputs by the shared evaluator.
    const results = m.snapshotResults(v);
    const byClass = Object.fromEntries(results.proposed.byClass.map((c) => [c.assetClass, c.value]));
    expect(byClass).toEqual({ cash: 5_000, equity: 350_000, fixed_income: 145_000 });
    const t = render(m, v, "issued");
    expect(t).toContain(`to ${"$145,000.00"}`);
    expect(t).toContain(`to ${"$5,000.00"}`);
    // Later workspace edits never change the version's documents.
    const before = render(m, v, "issued");
    store(m).patchHolding(BONDS, { nativeMarketValue: 1 });
    store(m).upsertRecommendation({ ...store(m).recommendations[0], clientBenefit: "Edited after approval." });
    expect(render(m, store(m).snapshots[0], "issued")).toBe(before);
  });

  it("a reasoned Keep current: nothing changes, with the current total, and the advisor's reason", async () => {
    const m = await load();
    keepCurrent(m);
    const holdingsBefore = JSON.stringify(store(m).holdings);
    const v = approve(m, "Fictional: keep current.");
    const t = render(m, v, "issued");
    expect(t).toContain("What stays the same Nothing changes: we recommend keeping your current holdings, $500,000.00 in the investment scope.");
    expect(t).toContain(`Why ${KEEP_REASON}`);
    expect(t).not.toContain("What changes");
    expect(t).not.toContain("Fictional: keep current.");
    // The recommendations page still states it, as before.
    expect(t).toContain(`No changes are recommended The advisor recommends keeping the current holdings: ${KEEP_REASON}`);
    expect(JSON.stringify(store(m).holdings)).toBe(holdingsBefore);
  });

  it("an action left out of the client PDF: its effect stays in the figures; its advisor-written title and prose appear nowhere in the client PDF", async () => {
    const m = await load();
    fundedChange(m);
    const INTERNAL_TITLE = "INTERNAL-TITLE-CANARY: desk 7 bond top-up, pending custodian sweep";
    const INTERNAL_RATIONALE = "INTERNAL-RATIONALE-CANARY: matches the desk's Q4 duration ladder.";
    store(m).upsertRecommendation({ ...store(m).recommendations[0], title: INTERNAL_TITLE, rationale: INTERNAL_RATIONALE, includeInPdf: false });
    store(m).upsertRecommendation(rec("rec_trim", { type: "reduce", title: "Trim 5,000 from the equity fund", relatedHoldingId: EQUITY, relatedAccountId: ACC, actionAmount: 5_000, actionAmountUnit: "amount", clientBenefit: "Keeps equity at the model weight." }));
    const v = approve(m);
    const t = render(m, v, "issued");
    // Its financial effect is in the figures: the bond purchase and its cash.
    expect(t).toContain("Fictional Core Bond Fund in Fictional Taxable Account: from $125,000.00 to $145,000.00.");
    expect(t).toContain("Fictional Equity Fund in Fictional Taxable Account: from $350,000.00 to $345,000.00.");
    expect(t).toContain("Cash in Fictional Taxable Account: from $25,000.00 to $10,000.00.");
    expect(t).toContain("Why Trim 5,000 from the equity fund : Keeps equity at the model weight. One other approved action is part of this proposal; its effect is included in the figures throughout this document.");
    // Its advisor-written text appears nowhere in the client PDF, through the route too.
    for (const internal of [INTERNAL_TITLE, "INTERNAL-TITLE-CANARY", INTERNAL_RATIONALE, BENEFIT, COMPLIANCE, STEP]) expect(t, internal).not.toContain(internal);
    const res = await post({ snapshot: json(v), timeZone: "UTC" });
    expect(res.status).toBe(200);
    const issued = textOf(m.fake.html.at(-1)!);
    expect(issued).toContain("from $125,000.00 to $145,000.00");
    expect(issued).not.toContain("INTERNAL-TITLE-CANARY");
    expect(issued).not.toContain("INTERNAL-RATIONALE-CANARY");
    // The advisor record carries it, marked as left out.
    const r = render(m, v, "advisor_record");
    expect(r).toContain(INTERNAL_TITLE);
    expect(r).toContain(`Rationale: ${INTERNAL_RATIONALE}`);
    expect(r).toContain("Prose in the client PDF: no (its effect is still shown to the client).");
  });

  it("a sale from a positive approved value on a zero-value statement row shows the holding's reduction and the cash proceeds", async () => {
    const m = await load();
    portfolio(m, "growth");
    // The statement row reads 0; the advisor locked an approved value of USD 350,000 (the value every figure uses).
    store(m).patchHolding(EQUITY, { nativeMarketValue: 0, proposalApprovedValue: { amount: 350_000, currency: "USD", source: { kind: "statement", asOf: "2026-10-31", confidence: "high" }, lockedAt: T, lockedBy: "Fictional Approver" } as never });
    store(m).upsertRecommendation(rec("rec_sell", { type: "reduce", title: "Sell 30,000 of the equity fund", relatedHoldingId: EQUITY, relatedAccountId: ACC, actionAmount: 30_000, actionAmountUnit: "amount", clientBenefit: "Brings equity back to the model weight." }));
    const v = approve(m);
    const t = render(m, v, "issued");
    expect(t).toContain("What changes Fictional Equity Fund in Fictional Taxable Account: from $350,000.00 to $320,000.00. Cash in Fictional Taxable Account: from $25,000.00 to $55,000.00.");
    expect(t).toContain("Your other holding stays as it is.");
    expect(t).not.toContain("Your other 2 holdings");
  });
});

describe("the advisor record traces the decision to its evidence and the exact version", () => {
  it("a funded change: version, approval note, goal evidence, each action's evidence and internal notes, readiness and what the client doesn't see", async () => {
    const m = await load();
    fundedChange(m);
    const v = approve(m);
    const r = render(m, v, "advisor_record");
    const client = render(m, v, "issued");

    expect(r).toContain("Advisor Decision Record");
    expect(r).toContain("Advisor record: internal, not for the client.");
    expect(r).toContain(`Advisor record of approved version 1 (approved`);
    // The exact version: the same number and fingerprint as the client's copy.
    expect(r).toContain(`Fingerprint ${v.fingerprint}: checked against the version's contents and results`);
    expect(client).toContain(v.fingerprint);
    expect(r).toContain(`Approval note ${APPROVAL_NOTE}`);
    // The goal and its evidence: the frozen brief, with its review status.
    expect(r).toMatch(/Objectives Primary: Grow wealth Reviewed /);
    expect(r).toContain("Shown to the client as: Primary: Grow wealth; time horizon 20 years.");
    // The decision, each action and its evidence.
    expect(r).toContain("Change: 1 approved action, changing 2 holding lines (cash lines included).");
    expect(r).toContain("Effect on its own: Fictional Core Bond Fund from $125,000.00 to $145,000.00.");
    expect(r).toContain("Funded from Fictional Taxable Account: Cash from $25,000.00 to $5,000.00.");
    expect(r).toContain("Rationale: Bonds are 25% against a 30% model weight; cash above the reserve can close part of the gap. Client benefit");
    expect(r).not.toContain("..");
    expect(r).toContain("Prepared by: Advisor-authored.");
    expect(r).toContain(`Client benefit: ${BENEFIT}`);
    expect(r).toContain(`Compliance note (internal): ${COMPLIANCE}`);
    expect(r).toContain(`Implementation step (internal): ${STEP}`);
    expect(r).toContain("Evidence for Fictional Core Bond Fund in Fictional Taxable Account: value used Statement value (Fictional allocation-proposal fixture), dated Oct 31, 2026; review status Reviewed. Cost basis: not recorded. Account tax treatment: not recorded.");
    // Unresolved items and the boundary with the client PDF.
    expect(r).toMatch(/Readiness, rerun on the frozen inputs (\d+) of \1 checks pass\./);
    expect(r).toContain("It doesn't include the approval note, compliance notes, implementation steps, where each action came from");
    // It opens with the trace (R1, R2); the working record follows, and none of the client's story pages.
    expect(r.indexOf("Decision Trace")).toBeGreaterThan(0);
    expect(r.indexOf("Decision Trace")).toBeLessThan(r.indexOf("R2 Unresolved Items"));
    expect(r.indexOf("R2 Unresolved Items")).toBeLessThan(r.indexOf("Reviewed Package"));
    expect(r).toContain("Approved actions, in order");
    expect(r).toContain("Compliance Checklist");
    expect(r).not.toContain("Your Proposal Your goal");
    expect(r).not.toContain("Executive Summary");
    expect(r).not.toContain("→");
  });

  it("a reasoned Keep current: the reason and the check that nothing else changes a holding", async () => {
    const m = await load();
    keepCurrent(m);
    const r = render(m, approve(m, "Fictional: keep current."), "advisor_record");
    expect(r).toContain("Keep current: 1 approved Keep current recommendation, and no other approved action changes a holding (checked on the version's frozen holdings).");
    expect(r).toContain(`Reason: ${KEEP_REASON}`);
    expect(r).not.toContain("..");
    expect(r).toContain("Approval note Fictional: keep current.");
    expect(r).toContain("opens with Your Proposal (the goal, what stays the same and why)");
  });
});

describe("the final-PDF route issues both documents from one version", () => {
  it("the client PDF and the advisor record, each under its own name; the record is refused without a version or for a changed one", async () => {
    const m = await load();
    fundedChange(m);
    const v = json(approve(m));
    const client = await post({ snapshot: v, timeZone: "UTC" });
    expect(client).toMatchObject({ status: 200, filename: "SAMPLE_Fictional_Allocation_Client_Wealth_Proposal_v1_2026-11-27.pdf" });
    const record = await post({ snapshot: v, timeZone: "UTC" }, "variant=final&document=advisor_record");
    expect(record).toMatchObject({ status: 200, filename: "SAMPLE_Fictional_Allocation_Client_Advisor_Record_v1_2026-11-27.pdf" });
    const [clientHtml, recordHtml] = m.fake.html.map(textOf);
    expect(clientHtml).toContain("Your Proposal");
    expect(clientHtml).not.toContain(APPROVAL_NOTE);
    expect(recordHtml).toContain("Advisor record: internal, not for the client.");
    expect(recordHtml).toContain(APPROVAL_NOTE);
    for (const html of [clientHtml, recordHtml]) expect(html).toContain(v.fingerprint);

    expect(await post({ state: store(m) }, "variant=final&document=advisor_record")).toMatchObject({ status: 400, error: expect.stringMatching(/made from an approved version/) });
    expect(await post({ snapshot: v }, "variant=final&document=memo")).toMatchObject({ status: 400, error: expect.stringMatching(/Unknown document/) });
    const changed = json(v);
    changed.inputs.recommendations[0].complianceNote = "Changed outside Stratovell.";
    expect(await post({ snapshot: changed }, "variant=final&document=advisor_record")).toMatchObject({ status: 422, error: expect.stringMatching(/don't match its fingerprint/) });
    // The marker is part of the version: an unknown layout isn't a valid version, and removing it changes the fingerprint.
    const unknown = json(v) as unknown as { inputs: Record<string, unknown> };
    unknown.inputs.deliveryLayout = "client-story-v9";
    expect(await post({ snapshot: unknown })).toMatchObject({ status: 422, error: expect.stringMatching(/Not a valid approved version/) });
    const stripped = json(v);
    delete stripped.inputs.deliveryLayout;
    expect(await post({ snapshot: stripped })).toMatchObject({ status: 422, error: expect.stringMatching(/don't match its fingerprint/) });
  });
});

describe("a version approved before the delivery layout reprints as approved", () => {
  it("its client PDF keeps the Reviewed Package and has no Your Proposal page; its advisor record is still available", async () => {
    const m = await load();
    fundedChange(m);
    const v = approve(m);
    const inputs = { ...v.inputs };
    delete inputs.deliveryLayout;
    const base = { ...v, inputs };
    const old: ApprovedSnapshot = { ...base, fingerprint: m.snapshotFingerprint(base) };
    expect(m.snapshotIntegrity(old)).toBeNull();
    const t = render(m, old, "issued");
    expect(t).toContain("Reviewed Package");
    expect(t).toContain(APPROVAL_NOTE);
    expect(t).not.toContain("Your Proposal");
    const r = render(m, old, "advisor_record");
    expect(r).toContain("Advisor record: internal, not for the client.");
    // It describes that version's own client PDF: the earlier layout, approval note and Reviewed Package included.
    expect(r).toContain("The client PDF issued from version 1 uses the layout in force when it was approved: it has no Your Proposal page, and it includes the approval note and the Reviewed Package (with its readiness summary and approved actions), alongside the portfolio");
    // What it says matches that client PDF: the approval note and Reviewed Package are in it; this fixture's checklist section is off, so neither mentions it.
    expect(t).toContain(APPROVAL_NOTE);
    expect(t).toContain("Approved actions, in order");
    expect(t).not.toContain("Compliance Checklist");
    expect(r).not.toContain("the Compliance Checklist,");
    expect(r).not.toContain("opens with Your Proposal");
    expect(r).not.toContain("It doesn't include the approval note");
    // Its match status ignores the marker it doesn't have.
    m.useAtlasStore.setState({ snapshots: [old] });
    expect(m.snapshotStatus(old, store(m), NOW)).toEqual({ kind: "matches" });
  });
});

describe("the goal is the brief's, never a guess", () => {
  it("brief answers, an earlier profile objective, or 'not recorded'", async () => {
    const m = await load();
    const client = { investmentObjective: "Long-term growth (earlier profile)." } as never;
    const brief = (answers: { question: string; answer: string; clarification?: string }[]) => ({ answers }) as never;
    expect(m.storyGoal(client, brief([{ question: "objectives", answer: "Primary: Preserve wealth", clarification: "Roof repairs next spring." }]))).toEqual({
      source: "brief",
      objectives: "Primary: Preserve wealth",
      clarification: "Roof repairs next spring.",
      timeHorizon: null,
    });
    expect(m.storyGoal(client, brief([]))).toMatchObject({ source: "none", objectives: null });
    expect(m.storyGoal(client, undefined)).toMatchObject({ source: "earlier_profile", objectives: "Long-term growth (earlier profile)." });
    expect(m.storyGoal({} as never, undefined)).toMatchObject({ source: "none" });
  });

  it("a client with no recorded goal: the client PDF says so", async () => {
    const m = await load();
    portfolio(m, "growth");
    store(m).upsertRecommendation(rec("rec_trim", { type: "reduce", title: "Trim 10,000 from the equity fund", relatedHoldingId: EQUITY, relatedAccountId: ACC, actionAmount: 10_000, actionAmountUnit: "amount" }));
    const props = m.snapshotTemplateProps(approve(m), { variant: "final", presentation: "issued", issuedAt: NOW.toISOString(), timeZone: "UTC" });
    const t = textOf(m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, { ...props, clientBrief: { ...props.clientBrief!, answers: [] } } as never)));
    expect(t).toContain("Your goal Your goals weren't recorded for this proposal.");
    expect(t).toContain("Fictional Equity Fund in Fictional Taxable Account: from $350,000.00 to $340,000.00.");
  });
});

describe("debt paydown and approved actions with unchanged modeled values (review on f622542)", () => {
  // A USD 50,000 home loan in its own loan account, outside the investment scope; household cash pays it down.
  const LOAN_ACC = "acc_story_loan";
  const LOAN = "h_story_home_loan";
  const PAYDOWN_TITLE = "INTERNAL-PAYDOWN-CANARY: desk 4 loan sweep";
  const PAYDOWN_RATIONALE = "INTERNAL-PAYDOWN-RATIONALE-CANARY: rate review pending.";
  const HARVEST_BENEFIT = "Realizes a fictional loss to offset this year's gains; your equity exposure stays the same.";
  function withLoan(m: M) {
    portfolio(m, "growth");
    m.useAtlasStore.setState({
      accounts: [...store(m).accounts, { ...account(LOAN_ACC, "Fictional Loan Account"), isLiabilityAccount: true }] as never,
      holdings: [...store(m).holdings, holding(LOAN, "Fictional Home Loan", "cash", -50_000, { assetClass: "liability", assetType: "mortgage_liability", isLiability: true, liquidity: "illiquid" }, LOAN_ACC)] as never,
    });
  }
  const harvest = (patch: Partial<Recommendation> = {}) =>
    rec("rec_harvest", { type: "tax_loss_harvest", title: "Harvest the equity fund's tax losses", relatedHoldingId: EQUITY, relatedAccountId: ACC, clientBenefit: HARVEST_BENEFIT, ...patch });
  const paydown = () =>
    rec("rec_paydown", { type: "pay_down_debt", title: PAYDOWN_TITLE, rationale: PAYDOWN_RATIONALE, relatedHoldingId: LOAN, relatedAccountId: LOAN_ACC, actionAmount: 10_000, actionAmountUnit: "amount", includeInPdf: false });

  it("a $10,000 paydown with its prose left out: cash falls from $25,000 to $15,000 and the amount owed from $50,000 to $40,000; the household context names the current and proposed balance", async () => {
    const m = await load();
    withLoan(m);
    store(m).upsertRecommendation(paydown());
    store(m).upsertRecommendation(harvest());
    const v = approve(m);
    // The version's own figures: the evaluator moved USD 10,000 from cash to the loan.
    const loanAfter = m.snapshotResults(v);
    expect(loanAfter.proposed.byClass.find((c) => c.assetClass === "cash")?.value).toBe(15_000);
    const t = render(m, v, "issued");
    expect(t).toContain("What changes Cash in Fictional Taxable Account: from $25,000.00 to $15,000.00. Amount owed on Fictional Home Loan in Fictional Loan Account: from $50,000.00 to $40,000.00.");
    // The loan isn't an investment: it isn't counted among the holdings that stay as they are.
    expect(t).toContain("Your other 2 holdings stay as they are.");
    expect(t).toContain("Household context, shown for reference and not included in its figures: Fictional Home Loan (Fictional Loan Account), amount owed: $50,000.00 currently, $40,000.00 proposed.");
    expect(t).not.toMatch(/Fictional Home Loan −?\$50K/);
    // The flat harvest is named with its reason and says it leaves the modeled allocation as it is; the paydown is counted, never named.
    expect(t).toContain(`Why Harvest the equity fund's tax losses : ${HARVEST_BENEFIT} This action doesn't change the modeled allocation.`);
    expect(t).toContain("One other approved action is part of this proposal; its effect is included in the figures throughout this document.");
    for (const internal of ["INTERNAL-PAYDOWN-CANARY", "INTERNAL-PAYDOWN-RATIONALE-CANARY", APPROVAL_NOTE]) expect(t, internal).not.toContain(internal);

    // The route issues the same client wording; the advisor record carries the same fingerprint and the left-out action.
    expect((await post({ snapshot: json(v), timeZone: "UTC" })).status).toBe(200);
    const issued = textOf(m.fake.html.at(-1)!);
    expect(issued).toContain("Amount owed on Fictional Home Loan in Fictional Loan Account: from $50,000.00 to $40,000.00.");
    expect(issued).not.toContain("INTERNAL-PAYDOWN-CANARY");
    const r = render(m, v, "advisor_record");
    expect(r).toContain("Change: 2 approved actions, changing 1 holding line (cash lines included) and 1 amount owed; 1 of them leaves the modeled values unchanged.");
    expect(r).toContain(PAYDOWN_TITLE);
    for (const doc of [t, r, issued]) expect(doc).toContain(v.fingerprint);
  });

  it("an included tax-loss harvest alone: the modeled allocation stays the same, with the approved action and its reason; distinct from a reasoned Keep current", async () => {
    const m = await load();
    portfolio(m, "growth");
    const INTERNAL_TITLE = "INTERNAL-FEE-CANARY: desk 2 share-class switch";
    store(m).upsertRecommendation(harvest());
    store(m).upsertRecommendation(rec("rec_fee", { type: "replace_high_fee_fund", title: INTERNAL_TITLE, rationale: "INTERNAL-FEE-RATIONALE-CANARY.", relatedHoldingId: BONDS, relatedAccountId: ACC, includeInPdf: false }));
    const holdingsBefore = JSON.stringify(store(m).holdings);
    const v = approve(m);
    const t = render(m, v, "issued");
    expect(t).toContain("What changes The approved actions don't change the modeled allocation: your holdings stay at $500,000.00 in the investment scope, in the same mix.");
    expect(t).toContain(`Why Harvest the equity fund's tax losses : ${HARVEST_BENEFIT}`);
    expect(t).toContain("One other approved action is part of this proposal; its effect is included in the figures throughout this document.");
    expect(t).not.toContain("No approved recommendation changes your holdings");
    // Not a Keep current: no recommendation to keep the current holdings.
    expect(t).not.toContain("we recommend keeping your current holdings");
    for (const internal of ["INTERNAL-FEE-CANARY", "INTERNAL-FEE-RATIONALE-CANARY", APPROVAL_NOTE]) expect(t, internal).not.toContain(internal);
    const r = render(m, v, "advisor_record");
    expect(r).toContain("No modeled change: 2 approved actions, and none changes a holding's modeled value (checked on the version's frozen holdings).");
    expect(r).toContain(INTERNAL_TITLE);
    for (const doc of [t, r]) expect(doc).toContain(v.fingerprint);
    expect(JSON.stringify(store(m).holdings)).toBe(holdingsBefore);
  });
});

describe("the advisor record's exchange-rate evidence is the frozen version's own (review on 4f86c1e)", () => {
  // Three holdings, reported in USD. The equity fund's statement is in USD but its value was approved in EUR; the bond
  // fund's statement is in CAD and its value was approved in EUR (a CAD/USD rate is stored too); a CAD fund's value was
  // approved in USD. Fictional rates dated the day before approval.
  const CAD_FUND = "h_fx_cad_fund";
  const RATE_DAY = "2026-11-26T16:00:00Z";
  const RATES = [
    { base: "EUR", quote: "USD", rate: 1.08, asOf: RATE_DAY, source: "ECB" },
    { base: "CAD", quote: "USD", rate: 0.73, asOf: RATE_DAY, source: "ECB" },
  ];
  const approvedIn = (amount: number, currency: string) => ({ amount, currency, source: { kind: "statement", asOf: "2026-10-31", confidence: "high" }, lockedAt: T, lockedBy: "Fictional Approver" });
  function threeCurrencies(m: M) {
    portfolio(m, "growth");
    m.useAtlasStore.setState({
      holdings: [
        holding(EQUITY, "Fictional Equity Fund", "equity", 350_000, { proposalApprovedValue: approvedIn(300_000, "EUR") }),
        holding(BONDS, "Fictional Core Bond Fund", "fixed_income", 170_000, { currency: "CAD", proposalApprovedValue: approvedIn(100_000, "EUR") }),
        holding(CAD_FUND, "Fictional Canadian Fund", "equity", 50_000, { currency: "CAD", proposalApprovedValue: approvedIn(36_000, "USD") }),
        holding("h_alloc_cash", "Cash", "cash", 25_000),
      ] as never,
      fxRates: RATES as never,
    });
    store(m).upsertRecommendation(rec("rec_trim", { type: "reduce", title: "Trim 10,000 from the equity fund", relatedHoldingId: EQUITY, relatedAccountId: ACC, actionAmount: 10_000, actionAmountUnit: "amount", clientBenefit: "Keeps equity at the model weight." }));
    store(m).upsertRecommendation(rec("rec_bond_harvest", { type: "tax_loss_harvest", title: "Harvest the bond fund's tax losses", relatedHoldingId: BONDS, relatedAccountId: ACC }));
    store(m).upsertRecommendation(rec("rec_cad_location", { type: "improve_asset_location", title: "Review the Canadian fund's location", relatedHoldingId: CAD_FUND, relatedAccountId: ACC }));
  }
  // One holding's evidence line, through its value-used sentence.
  const evidence = (r: string, name: string) => (r.match(new RegExp(`Evidence for ${name} in Fictional Taxable Account: .*?(?:reporting value|so no conversion)\\.`)) ?? [""])[0];

  it("a USD holding approved in EUR cites EUR/USD; a CAD holding approved in EUR cites EUR/USD though CAD/USD exists; a CAD holding approved in USD shows no conversion", async () => {
    const m = await load();
    threeCurrencies(m);
    const v = approve(m);
    const r = render(m, v, "advisor_record");
    const equity = evidence(r, "Fictional Equity Fund");
    expect(equity).toContain("Value used in EUR (statement currency USD): EUR 300,000.00 at EUR/USD 1.0800 (ECB, Nov 26, 2026) = $324,000.00 reporting value.");
    const bonds = evidence(r, "Fictional Core Bond Fund");
    expect(bonds).toContain("Value used in EUR (statement currency CAD): EUR 100,000.00 at EUR/USD 1.0800 (ECB, Nov 26, 2026) = $108,000.00 reporting value.");
    expect(bonds).not.toContain("CAD/USD");
    const cad = evidence(r, "Fictional Canadian Fund");
    expect(cad).toContain("Value used in USD (statement currency CAD): $36,000.00, the reporting currency, so no conversion.");
    expect(cad).not.toMatch(/CAD\/USD|EUR\/USD|Exchange rate/);
    // No other rate line: the old statement-currency lookup is gone.
    expect(r).not.toContain("Exchange rate CAD/USD");
    expect(r).not.toContain("Exchange rate USD/USD");

    // The client PDF's figures are the same reporting values, under the same fingerprint.
    const c = render(m, v, "issued");
    for (const value of ["$324.0K", "$108.0K", "$36.0K"]) expect(c, value).toContain(value);
    for (const doc of [c, r]) expect(doc).toContain(v.fingerprint);
  });

  it("a workspace rate changed after approval: the reissued record still cites the frozen rate and value", async () => {
    const m = await load();
    threeCurrencies(m);
    const v = json(approve(m));
    const before = render(m, store(m).snapshots[0], "advisor_record");
    store(m).setFxRates([{ ...RATES[0], rate: 1.2, asOf: "2026-11-27T10:00:00Z" }, RATES[1]] as never);
    const after = render(m, store(m).snapshots[0], "advisor_record");
    expect(after).toBe(before);
    expect(after).toContain("EUR 300,000.00 at EUR/USD 1.0800 (ECB, Nov 26, 2026) = $324,000.00 reporting value.");
    expect(after).not.toContain("1.2000");
    // The route reissues it from the frozen version, with the same fingerprint.
    expect((await post({ snapshot: v, timeZone: "UTC" }, "variant=final&document=advisor_record")).status).toBe(200);
    const issued = textOf(m.fake.html.at(-1)!);
    expect(issued).toContain("EUR 100,000.00 at EUR/USD 1.0800 (ECB, Nov 26, 2026) = $108,000.00 reporting value.");
    expect(issued).not.toContain("1.2000");
    expect(issued).toContain(v.fingerprint);
  });
});
