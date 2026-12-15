import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import type { ApprovedSnapshot } from "@/domain/types";
import { BONDS, NOW, legsOf, load, portfolio, runScripted, scripted, store, textOf, type M } from "./support/allocationFixture";

// PR 7c (docs/roadmap/RECOMMENDATION_EXPERIENCE.md): a version approved from PR 7 on freezes `recordLayout`. Its advisor
// record adds "Claude's Reasoning and Evidence" (the cited answers and facts by recorded name, and Claude's own words
// labelled as Claude's) and "Exposure" (current and proposed by asset class, SEC SIC industry, geography and currency,
// with each bucket's basis and the coverage); its client PDF's Your Proposal states the approved strategy in plain
// language and whether the approved actions reach its mix, never naming Claude. A version without the marker reprints
// as approved. Real agent loop with a scripted stand-in for Claude; fictional data.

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
const base = {
  outcome: "propose_changes",
  headline: "Hold the planned withdrawal in cash",
  rationale: "The client plans a withdrawal within a year, so part of the bond fund moves to cash in the same account.",
  client_basis: [{ ref: "client.liquidity", supports: "The withdrawal falls within a year, so it is held as cash." }],
  proposed_weights: [
    { asset_class: "equity", pct: 70 },
    { asset_class: "fixed_income", pct: 20 },
    { asset_class: "cash", pct: 10 },
  ],
  alternative: { summary: "Keep today's mix and sell when the withdrawal is due." },
  uncertainties: ["Whether the withdrawal date will move."],
};
const cashGroup = (amount: number) => ({
  title: "Trim the bond fund into cash",
  rationale: "Reduce one fund and keep the proceeds where the brief needs them.",
  legs: [{ holding_id: BONDS, change: "reduce", amount }],
  evidence: ["client.liquidity", "holding.H2"],
  objective: "client.objectives",
  assumptions: ["The bond fund's recorded value is current."],
  judgement: "Holding the withdrawal in cash is a judgement about timing, not a figure the brief sets.",
  trade_offs: "A little less income for money ready when it is needed.",
});

type R = typeof import("@/engines/snapshotRecord");
/** `named`: the decision is made as the connector sees a security-specific share naming these holdings (#164 Codex). */
async function approvedVersion(amount = 25_000, named: string[] = []): Promise<{ m: M & R; v: ApprovedSnapshot }> {
  const m = { ...(await load()), ...(await import("@/engines/snapshotRecord")) };
  portfolio(m, "cash_and_caution");
  const client = scripted(m, [() => READ, () => ({ tools: [{ name: "propose_allocation", input: { ...base, groups: [cashGroup(amount)] } }] }), () => ({ text: "Decision returned." })]);
  let r: Awaited<ReturnType<typeof runScripted>>;
  if (named.length) {
    store(m).setShareSettings({ mode: "security_specific", named });
    const share = store(m).shareSettings!;
    const { snapshotOf } = await import("./support/allocationFixture");
    r = (await m.runAgent({ ...snapshotOf(m), share } as never, "Prepare allocation proposal", { client: client as never, mode: "live", provider: "anthropic", now: NOW, task: "allocation_proposal" })) as typeof r;
  } else r = await runScripted(m, client);
  expect(r.allocation?.groups.length, JSON.stringify(r.allocation ?? r.answer)).toBe(1);
  const strategy = r.drafts.find((d) => d.id === r.allocation.strategyDraftId)!;
  expect(store(m).acceptAgentDrafts([strategy, ...legsOf(r, 0)], r.context)).toMatchObject({ ok: true });
  store(m).approveAllRecommendations(store(m).recommendations.map((x) => x.id));
  const v = store(m).approveVersion("Fictional approval: hold the withdrawal in cash.");
  if (!v.ok) throw new Error(v.failing.join("; "));
  return { m, v: v.snapshot };
}
const html = (m: M, s: ApprovedSnapshot, presentation: "issued" | "advisor_record") =>
  m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, m.snapshotTemplateProps(s, { variant: "final", presentation, issuedAt: NOW.toISOString(), timeZone: "UTC" }) as never));
/** One `data-section` block's text: from its opening tag to the next section's. */
const section = (markup: string, name: string) => {
  const at = markup.indexOf(`data-section="${name}"`);
  if (at < 0) return null;
  const next = markup.indexOf("data-section=", at + 10);
  return textOf(markup.slice(at, next < 0 ? undefined : next));
};
const json = (v: ApprovedSnapshot) => JSON.parse(JSON.stringify(v)) as ApprovedSnapshot;
/** The same version as one approved before PR 7: no marker, its fingerprint recomputed over what it holds. */
const beforePr7 = (m: M & R, v: ApprovedSnapshot): ApprovedSnapshot => {
  const inputs = { ...v.inputs };
  delete inputs.recordLayout;
  const b = { ...v, inputs };
  return { ...b, fingerprint: m.snapshotFingerprint(b) };
};

describe("PR 7c: the record layout marker is part of the version", () => {
  it("a version approved now freezes it; the fingerprint covers it; an unknown value isn't a version; a backup keeps it", async () => {
    const { m, v } = await approvedVersion();
    expect(v.inputs.recordLayout).toBe("evidence-v1");
    expect(m.snapshotIntegrity(v)).toBeNull();
    const stripped = json(v);
    delete stripped.inputs.recordLayout;
    expect(m.snapshotIntegrity(stripped)).not.toBeNull();
    const unknown = json(v) as unknown as { inputs: Record<string, unknown> };
    unknown.inputs.recordLayout = "evidence-v9";
    expect(m.checkSnapshot(unknown).ok).toBe(false);
    expect(m.snapshotStatus(v, store(m) as never, NOW)).toEqual({ kind: "matches" });
    const parsed = m.parseBackup(m.serializeBackup(m.createBackup(store(m), NOW)), { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) });
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    expect(JSON.stringify(parsed.backup.engagement.snapshots.find((x) => x.id === v.id))).toBe(JSON.stringify(v));
  });
});

describe("PR 7c: the advisor record prints Claude's reasoning and the exposure", () => {
  it("Claude's Reasoning and Evidence: the cited answers and facts by recorded name, and Claude's own words labelled as Claude's", async () => {
    const { m, v } = await approvedVersion();
    const markup = html(m, v, "advisor_record");
    const page = section(markup, "record-reasoning");
    expect(page).not.toBeNull();
    expect(textOf(markup)).toMatch(/Claude's Reasoning and Evidence/);
    expect(page).toMatch(/Hold the planned withdrawal in cash/);
    expect(page).toMatch(/not a recorded fact/);
    expect(page).toMatch(/Rests on Liquidity needs: The withdrawal falls within a year, so it is held as cash\./);
    expect(page).toMatch(/Reduce Fictional Core Bond Fund by USD 25,000 Cited evidence/);
    expect(page).toMatch(/Cited evidence Liquidity needs; Fictional Core Bond Fund/);
    expect(page).toMatch(/Serves Objectives/);
    expect(page).toMatch(/Claude assumed The bond fund's recorded value is current\./);
    expect(page).toMatch(/Claude's judgment Holding the withdrawal in cash is a judgement about timing/);
    expect(page).toMatch(/Claude's trade-off A little less income for money ready when it is needed\./);
    expect(page).toMatch(/Claude is unsure of Whether the withdrawal date will move\./);
    expect(page).toMatch(/Considered instead Keep today's mix and sell when the withdrawal is due\./);
    // No refs, hashes, internal IDs or tool names.
    expect(page).not.toMatch(/client\.liquidity|holding\.H\d|@[0-9a-f]{8}|\b[0-9a-f]{16,}\b|rec_ai_|propose_allocation|get_client_evidence/);
  });

  it("Codex review of c8f860a: a decision made over a security-specific share names its unchanged holding in the record, and a backup keeps the view", async () => {
    const { m, v } = await approvedVersion(25_000, [BONDS]);
    const st = v.inputs.recommendations.find((r) => r.allocationStrategy)!.allocationStrategy!;
    expect(st.citations?.sharedAs).toEqual({ mode: "security_specific", named: [BONDS] });
    const page = section(html(m, v, "advisor_record"), "record-reasoning")!;
    expect(page).toMatch(/Cited evidence Liquidity needs; Fictional Core Bond Fund/);
    expect(page).not.toMatch(/\((changed before this version was approved|changed after Claude cited it)\)/);
    // Read through the private view alone (as before the fix), the unchanged named holding would print as changed.
    const { recordReasoning } = await import("@/copilot/recordReasoning");
    const i = json(v).inputs;
    for (const r of i.recommendations) if (r.allocationStrategy?.citations) delete r.allocationStrategy.citations.sharedAs;
    const [privateOnly] = recordReasoning(
      { client: i.client, advisor: i.advisor, accounts: i.accounts, holdings: i.holdings, fxRates: i.fxRates, recommendations: i.recommendations, disclosures: i.disclosures, sourceDocuments: i.sourceDocuments, fxConfirmation: i.fxConfirmation, classifications: i.classifications ?? [], scopeAccountIds: v.alternative.scopeAccountIds, approvedAt: v.approvedAt },
      i.recommendations
    );
    expect(privateOnly.groups[0].evidence).toContain("a holding Claude cited (changed before this version was approved)");
    expect(m.snapshotIntegrity(v)).toBeNull();
    const parsed = m.parseBackup(m.serializeBackup(m.createBackup(store(m), NOW)), { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) });
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    expect(JSON.stringify(parsed.backup.engagement.snapshots.find((x) => x.id === v.id))).toBe(JSON.stringify(v));
  });

  it("a private decision records no view, and a holding that really changed still reads as changed under the recorded view", async () => {
    const { v: plain } = await approvedVersion();
    expect(plain.inputs.recommendations.find((r) => r.allocationStrategy)!.allocationStrategy!.citations?.sharedAs).toBeUndefined();
    const { v } = await approvedVersion(25_000, [BONDS]);
    const { recordReasoning } = await import("@/copilot/recordReasoning");
    const i = json(v).inputs;
    // The bond fund's recorded value changed after Claude saw it: no view may present it as current.
    i.holdings = i.holdings.map((h) => (h.id === BONDS ? { ...h, nativeMarketValue: h.nativeMarketValue + 1_000 } : h));
    const [x] = recordReasoning(
      { client: i.client, advisor: i.advisor, accounts: i.accounts, holdings: i.holdings, fxRates: i.fxRates, recommendations: i.recommendations, disclosures: i.disclosures, sourceDocuments: i.sourceDocuments, fxConfirmation: i.fxConfirmation, classifications: i.classifications ?? [], scopeAccountIds: v.alternative.scopeAccountIds, approvedAt: v.approvedAt },
      i.recommendations
    );
    expect(x.groups[0].evidence).toEqual(["Liquidity needs", "a holding Claude cited (changed before this version was approved)"]);
  });

  it("a cited fact that changed before approval is said to have changed, never renamed or presented as current", async () => {
    const { m, v } = await approvedVersion();
    const { recordReasoning } = await import("@/copilot/recordReasoning");
    const recs = json(v).inputs.recommendations;
    const st = recs.find((r) => r.allocationStrategy)!.allocationStrategy!;
    const bad = "0".repeat(16);
    st.citations!.basis[0].hash = bad;
    const g = st.citations!.groups[0];
    g.evidence = g.evidence.map((e) => ({ ...e, hash: bad }));
    g.unresolved = [{ ref: "gap.client.legacy", hash: bad }];
    const i = v.inputs;
    const [x] = recordReasoning(
      { client: i.client, advisor: i.advisor, accounts: i.accounts, holdings: i.holdings, fxRates: i.fxRates, recommendations: recs, disclosures: i.disclosures, sourceDocuments: i.sourceDocuments, fxConfirmation: i.fxConfirmation, classifications: i.classifications ?? [], scopeAccountIds: v.alternative.scopeAccountIds, approvedAt: v.approvedAt },
      recs
    );
    expect(x.basis[0].name).toBe("Liquidity needs (changed after Claude cited it)");
    expect(x.groups[0].evidence).toEqual(["Liquidity needs (changed after Claude cited it)", "a holding Claude cited (changed before this version was approved)"]);
    expect(x.groups[0].unresolved).toEqual(["an open item Claude named, no longer open when this version was approved"]);
  });

  it("Exposure: current and proposed by asset class and currency, with basis and coverage, never zero for missing data", async () => {
    const { m, v } = await approvedVersion();
    const page = section(html(m, v, "advisor_record"), "record-exposure");
    expect(page).not.toBeNull();
    for (const d of ["Asset class", "Currency"]) expect(page).toContain(d);
    expect(page).toMatch(/Fixed Income 25\.0% 20\.0% −5\.0 pts As recorded on the holding/);
    expect(page).toMatch(/Cash & Equivalents 5\.0% 10\.0% \+5\.0 pts As recorded on the holding/);
    // Launch (LAUNCH_CONFIGURATION.md): nothing in the fixture is classified, so industry and issuer country get one
    // sentence instead of tables of "not available"; no data provider is named because none was used.
    expect(page).toMatch(/Industry and issuer country aren't shown: nothing in this version records them\./);
    expect(page).not.toMatch(/\bSEC SIC\b|EDGAR|N-PORT|GICS/);
    expect(page).not.toMatch(/\b0\.0% 0\.0%/);
  });
});

describe("PR 7c: the client PDF states the strategy in plain language", () => {
  it("the approved headline and rationale, and that the approved actions reach the proposed mix, without naming Claude", async () => {
    const { m, v } = await approvedVersion();
    const markup = html(m, v, "issued");
    const story = section(markup, "your-proposal")!;
    expect(story).toMatch(/The strategy Hold the planned withdrawal in cash: The client plans a withdrawal within a year/);
    expect(story).toMatch(/The approved actions reach the proposed mix\./);
    // The strategy is stated once, under The strategy, not again as a reason.
    expect(story.match(/Hold the planned withdrawal in cash/g)).toHaveLength(1);
    expect(textOf(markup)).not.toMatch(/Claude/);
  });

  it("a partial implementation says in words which classes the approved actions leave above or below the proposed mix", async () => {
    const { m, v } = await approvedVersion(12_500);
    const story = section(html(m, v, "issued"), "your-proposal")!;
    expect(story).toMatch(/The approved actions don't fully reach the proposed mix: Fixed Income is 2\.5 points above it and Cash & Equivalents 2\.5 points below it\./);
  });
});

describe("PR 7c: a version approved before PR 7 reprints as approved", () => {
  it("no reasoning or exposure page in its advisor record, no strategy paragraph in its client PDF, and it still matches", async () => {
    const { m, v } = await approvedVersion();
    const old = beforePr7(m, v);
    expect(m.snapshotIntegrity(old)).toBeNull();
    const record = html(m, old, "advisor_record");
    expect(section(record, "record-reasoning")).toBeNull();
    expect(section(record, "record-exposure")).toBeNull();
    expect(textOf(record)).not.toMatch(/Claude's Reasoning and Evidence/);
    const client = html(m, old, "issued");
    const story = section(client, "your-proposal")!;
    expect(story).not.toMatch(/The strategy/);
    // As before: the strategy is one of the reasons under Why.
    expect(story).toMatch(/Why .*Hold the planned withdrawal in cash/);
    // Byte for byte, the new version's advisor record is the old one's plus the two new pages (page numbers aside).
    const PAGE = '<div class="pdf-page">';
    const numbered = (x: string) => x.replace(/Page \d+/g, "Page #");
    const strip = (x: string) => numbered(x.split(PAGE).filter((p) => !p.includes('data-record-layout="evidence-v1"')).join(PAGE));
    const fresh = html(m, v, "advisor_record");
    expect(fresh.split(PAGE).length).toBe(record.split(PAGE).length + 2);
    expect(strip(fresh).replaceAll(v.fingerprint, old.fingerprint)).toBe(numbered(record));
    m.useAtlasStore.setState({ snapshots: [old] });
    expect(m.snapshotStatus(old, store(m) as never, NOW)).toEqual({ kind: "matches" });
  });
});

describe("PR 8: each approved version's exposure in the app", () => {
  it("is the advisor record's R4 exposure, from the version alone, and an edit to the live workspace doesn't change it", async () => {
    const { m, v } = await approvedVersion();
    const { versionExposure, exposureCoverageText, bucketBasisText, exposurePct, exposureDimensionsShown, exposureOmittedText } = await import("@/engines/versionExposure");
    const { EXPOSURE_DIMENSIONS } = await import("@/engines/exposureEngine");
    const { VersionExposure } = await import("@/components/review/VersionExposure");
    const render = () => textOf(m.renderToStaticMarkup(React.createElement(VersionExposure, { snapshot: v })));
    const app = render();
    const record = section(html(m, v, "advisor_record"), "record-exposure")!;
    const x = versionExposure(v);
    if (x.kind !== "frozen") throw new Error(x.kind);
    const shown = exposureDimensionsShown(x.exposure);
    expect(record).toContain(exposureOmittedText(x.exposure));
    expect(app).toContain(exposureOmittedText(x.exposure));
    for (const d of EXPOSURE_DIMENSIONS.filter((k) => shown.includes(k))) {
      const coverage = exposureCoverageText(x.exposure, d);
      expect(record).toContain(coverage);
      expect(app).toContain(coverage);
      for (const b of x.exposure.dimensions[d].buckets) {
        const row = `${b.label} ${exposurePct(b.currentPct)} ${exposurePct(b.proposedPct)}`;
        expect(record).toContain(row);
        expect(app).toContain(row);
        expect(app).toContain(bucketBasisText(b));
      }
    }
    m.useAtlasStore.setState({ holdings: [], classifications: [] });
    expect(render()).toBe(app);
  });

  it("a version approved before classifications were kept with it says so, never showing their absence as Not available", async () => {
    const { m, v } = await approvedVersion();
    // As a version approved before PR 7 holds it: no evidence layout and no classifications.
    const older = json(v);
    delete (older.inputs as { recordLayout?: unknown }).recordLayout;
    delete (older.inputs as { classifications?: unknown }).classifications;
    const { versionExposure } = await import("@/engines/versionExposure");
    expect(versionExposure(older).kind).toBe("not_frozen");
    const { VersionExposure } = await import("@/components/review/VersionExposure");
    const text = textOf(m.renderToStaticMarkup(React.createElement(VersionExposure, { snapshot: older })));
    expect(text).toMatch(/approved before classifications were kept with each version/);
    expect(text).not.toMatch(/Not available/);
  });
});
