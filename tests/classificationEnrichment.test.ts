import { describe, expect, it } from "vitest";
import type { SecurityClassification } from "@/domain/classification";
import type { Holding } from "@/domain/types";
import { ENRICHMENT_BATCH, enrichmentBatches, enrichmentPlan, enrichmentRecords } from "@/engines/classificationEnrichment";
import { lookupBody } from "@/components/exposure/classificationReview";
import type { SourcedSecurityFacts } from "@/securityData/lookup";

// PR 8 (docs/roadmap/OKAFOR_ACCEPTANCE.md): supported holdings are enriched from what a public source states, by
// identifier only. The advisor's own records are never touched; a holding no source covers stays Not available.
// Fictional holdings only.

const h = (id: string, extra: Partial<Holding> = {}): Holding =>
  ({ id, accountId: "acc_fict", assetName: `Fictional ${id}`, assetClass: "equity", assetType: "stock", currency: "USD", nativeMarketValue: 1000, ...extra }) as Holding;
const ticker = (value: string) => ({ type: "ticker", value }) as Holding["identifier"];
const rec = (key: string, status: SecurityClassification["provenance"]["status"], extra: Partial<SecurityClassification> = {}): SecurityClassification => ({
  key,
  securityType: "stock",
  assetClass: "equity",
  provenance: { status, source: status === "advisor_entered" ? "advisor" : status === "ai_suggested" ? "claude" : "statement" },
  corrections: [],
  ...extra,
});
const facts = (key: string, extra: Partial<SourcedSecurityFacts> = {}): SourcedSecurityFacts => ({ key, sources: [], notes: [], ...extra });

describe("enrichmentPlan: which holdings are looked up", () => {
  it("each holding with a ticker, ISIN or CUSIP and no record, once per security", () => {
    const plan = enrichmentPlan(
      [
        h("a", { identifier: ticker("zzqt") }),
        h("b", { identifier: ticker("ZZQT"), accountId: "acc_other" }),
        h("c", { identifier: { type: "isin", value: "US0000000001" } as Holding["identifier"] }),
        h("d", { identifier: { type: "cusip", value: "64990FAB1" } as Holding["identifier"], assetType: "corporate_bond", assetClass: "fixed_income" }),
      ],
      []
    );
    expect(plan.targets.map((t) => [t.key, t.identifier, t.holdingIds])).toEqual([
      ["ticker:ZZQT", { type: "ticker", value: "ZZQT" }, ["a", "b"]],
      ["isin:US0000000001", { type: "isin", value: "US0000000001" }, ["c"]],
      ["cusip:64990FAB1", { type: "cusip", value: "64990FAB1" }, ["d"]],
    ]);
    expect(plan.skipped).toEqual([]);
  });

  it("never the advisor's own record, a correction or a Claude suggestion; a 'not yet classified' record is a target", () => {
    const holdings = ["A", "B", "C", "D", "E"].map((t) => h(t, { identifier: ticker(`ZZ${t}`) }));
    const plan = enrichmentPlan(holdings, [
      rec("ticker:ZZA", "advisor_entered"),
      rec("ticker:ZZB", "verified", { corrections: [{ field: "issuerCountry", from: "US", to: "GB", reason: "Fictional reason.", at: "2026-12-01T00:00:00Z" }] as never }),
      rec("ticker:ZZC", "unknown", { suggestion: { fields: { securityType: "etf" }, provenance: { status: "ai_suggested", source: "claude" }, at: "2026-12-01T00:00:00Z" } as never }),
      rec("ticker:ZZD", "verified"),
      rec("TICKER:zze", "unknown"),
    ]);
    expect(plan.targets.map((t) => t.key)).toEqual(["ticker:ZZE"]);
  });

  it("cash, liabilities and a holding with no identifier are named, never guessed", () => {
    const plan = enrichmentPlan(
      [
        h("cash", { identifier: ticker("CASH"), assetClass: "cash", assetType: "cash" }),
        h("loan", { identifier: ticker("ZZLN"), isLiability: true } as Partial<Holding>),
        h("none"),
      ],
      []
    );
    expect(plan.targets).toEqual([]);
    expect(plan.skipped.map((s) => [s.holdingId, s.reason])).toEqual([
      ["cash", "cash"],
      ["loan", "liability"],
      ["none", "no_identifier"],
    ]);
  });

  it("a statement holding with no security type is still looked up: statements rarely print one", () => {
    const plan = enrichmentPlan([h("typeless", { identifier: ticker("ZZQT"), assetType: undefined })], []);
    expect(plan.targets.map((t) => t.key)).toEqual(["ticker:ZZQT"]);
    expect(plan.skipped).toEqual([]);
  });

  it("a key already tried in this tab is left for Look up again", () => {
    const plan = enrichmentPlan([h("a", { identifier: ticker("ZZQT") }), h("b", { identifier: ticker("ZZFH") })], [], new Set(["ticker:ZZQT"]));
    expect(plan.targets.map((t) => t.key)).toEqual(["ticker:ZZFH"]);
  });
});

describe("enrichmentBatches: identifiers only, at most 25 per request", () => {
  it("splits the targets and sends nothing but type and value", () => {
    const holdings = Array.from({ length: 60 }, (_, i) => h(`h${i}`, { identifier: ticker(`ZZ${i}`) }));
    const batches = enrichmentBatches(enrichmentPlan(holdings, []).targets);
    expect(ENRICHMENT_BATCH).toBe(25);
    expect(batches.map((b) => b.length)).toEqual([25, 25, 10]);
    const body = JSON.parse(lookupBody(batches[0]));
    expect(Object.keys(body)).toEqual(["securities"]);
    for (const s of body.securities) expect(Object.keys(s).sort()).toEqual(["type", "value"]);
    expect(lookupBody(batches[0])).not.toMatch(/Fictional|acc_fict|1000/);
  });
});

describe("enrichmentRecords: what a source states, and nothing it didn't", () => {
  const holdings = [h("a", { identifier: ticker("ZZQT") }), h("f", { identifier: ticker("ZZBF"), assetType: "etf" }), h("x", { identifier: ticker("AAPL") })];
  const plan = enrichmentPlan(holdings, []);
  const industry = { scheme: "sec_sic" as const, code: "3829", label: "MEASURING & CONTROLLING DEVICES, NEC" };
  const results: SourcedSecurityFacts[] = [
    facts("ticker:ZZQT", { issuerName: "QUARTZLINE INSTRUMENTS INC", industry, issuerCountry: "US", identifiers: { cik: "9990001", figi: "BBG0ZZQT0001" }, sources: [{ source: "synthetic_fixture", detail: "Synthetic recorded response (SEC EDGAR company filings shape, not real data)", retrievedAt: "2026-12-15T12:00:00.000Z" }] }),
    facts("ticker:ZZBF", { industry, sources: [{ source: "sec_edgar", detail: "SEC EDGAR fund list", retrievedAt: "2026-12-15T12:00:00.000Z" }] }),
    facts("ticker:AAPL", { notes: ["SEC EDGAR doesn't list this ticker."] }),
  ];

  it("a verified record with its source, method and date; industry only for single-company equity", () => {
    const out = enrichmentRecords(plan.targets, holdings, results);
    expect(out.records.map((r) => r.key)).toEqual(["ticker:ZZQT", "ticker:ZZBF"]);
    const [q, f] = out.records;
    expect(q).toMatchObject({ securityType: "stock", assetClass: "equity", industry, issuerCountry: "US", provenance: { status: "verified", source: "synthetic_fixture", retrievedAt: "2026-12-15T12:00:00.000Z" } });
    expect(q.provenance.methodology).toBeTruthy();
    expect(f.securityType).toBe("etf");
    expect(f.industry).toBeUndefined();
    // No security description from OpenFIGI is kept: identifiers only.
    expect(JSON.stringify(out.records)).not.toMatch(/Common Stock|marketSector|exchCode/);
  });

  describe("a holding whose statement gives no security type", () => {
    const company = { source: "sec_edgar" as const, detail: "SEC EDGAR company filings", retrievedAt: "2026-12-15T12:00:00.000Z" };
    const typeless = (id: string, value: string, extra: Partial<Holding> = {}) => h(id, { identifier: ticker(value), assetType: undefined, ...extra });

    it("is recorded as a stock only when SEC EDGAR lists the ticker for an operating company and the statement shows equity, and the record says so", () => {
      const hs = [typeless("q", "ZZQT")];
      const out = enrichmentRecords(enrichmentPlan(hs, []).targets, hs, [facts("ticker:ZZQT", { secListing: "company", industry, issuerCountry: "US", sources: [company] })]);
      expect(out.records).toHaveLength(1);
      expect(out.records[0]).toMatchObject({ securityType: "stock", industry, provenance: { status: "verified", source: "sec_edgar" } });
      expect(out.records[0].provenance.methodology).toMatch(/Security type: stock, because SEC EDGAR lists this ticker for an operating company and the statement shows it as equity\./);
      expect(out.needsType).toEqual([]);
    });

    it("a fund, a non-equity holding, or one only OpenFIGI found is not recorded: the advisor records its type", () => {
      const hs = [typeless("f", "ZZBF"), typeless("b", "ZZBD", { assetClass: "fixed_income" }), typeless("o", "ZZOF")];
      const out = enrichmentRecords(enrichmentPlan(hs, []).targets, hs, [
        facts("ticker:ZZBF", { secListing: "fund", sources: [{ source: "sec_edgar", detail: "SEC EDGAR fund list", retrievedAt: "2026-12-15T12:00:00.000Z" }] }),
        facts("ticker:ZZBD", { secListing: "company", sources: [company] }),
        facts("ticker:ZZOF", { identifiers: { figi: "BBG0ZZOF0001" }, sources: [{ source: "openfigi", detail: "OpenFIGI identifiers", retrievedAt: "2026-12-15T12:00:00.000Z" }] }),
      ]);
      expect(out.records).toEqual([]);
      expect(out.needsType.map((n) => n.name)).toEqual(["Fictional f", "Fictional b", "Fictional o"]);
    });
  });

  it("no source means no record: the holding stays Not available, with the source's own reason", () => {
    const out = enrichmentRecords(plan.targets, holdings, results);
    expect(out.notAvailable).toEqual([{ key: "ticker:AAPL", name: "Fictional x", notes: ["SEC EDGAR doesn't list this ticker."] }]);
  });

  it("a result for a key it didn't ask for is ignored", () => {
    const out = enrichmentRecords(plan.targets, holdings, [facts("ticker:ZZNOPE", { sources: [{ source: "sec_edgar", detail: "x", retrievedAt: "2026-12-15T12:00:00.000Z" }] })]);
    expect(out.records).toEqual([]);
  });
});

describe("runEnrichment: the lookup Exposure starts, and what the advisor is told", () => {
  const ok = (results: SourcedSecurityFacts[]) => ({ status: 200, json: async () => ({ results }) });
  const zzqt = facts("ticker:ZZQT", { industry: { scheme: "sec_sic", code: "3829", label: "MEASURING & CONTROLLING DEVICES, NEC" }, sources: [{ source: "synthetic_fixture", detail: "Synthetic recorded response", retrievedAt: "2026-12-15T12:00:00.000Z" }] });

  it("sends each batch, records what was stated, and says what stayed Not available and why", async () => {
    const { runEnrichment } = await import("@/components/exposure/enrichment");
    const sent: string[] = [];
    const recorded: string[] = [];
    const tried = new Set<string>();
    const out = await runEnrichment({
      holdings: [h("q", { identifier: ticker("ZZQT") }), h("x", { identifier: ticker("AAPL") }), h("c", { assetClass: "cash", assetType: "cash" })],
      classifications: [],
      tried,
      post: async (body) => {
        sent.push(body);
        return ok([zzqt, facts("ticker:AAPL", { notes: ["SEC EDGAR doesn't list this ticker."] })]);
      },
      record: (records) => {
        recorded.push(...records.map((r) => r.key));
        return { recorded: records.map((r) => r.key), kept: [] };
      },
    });
    expect(sent).toEqual([JSON.stringify({ securities: [{ type: "ticker", value: "ZZQT" }, { type: "ticker", value: "AAPL" }] })]);
    expect(recorded).toEqual(["ticker:ZZQT"]);
    expect([...tried]).toEqual(["ticker:ZZQT", "ticker:AAPL"]);
    expect(out).toMatchObject({ kind: "done", recorded: [{ name: "Fictional q" }], notAvailable: [{ name: "Fictional x", notes: ["SEC EDGAR doesn't list this ticker."] }] });
    expect(out.kind === "done" && out.text).toBe(
      "Recorded 1 classification from synthetic recorded responses (not real data), retrieved Dec 15, 2026: Fictional q. Not available from any public source: Fictional x (SEC EDGAR doesn't list this ticker.). Cash isn't looked up."
    );
  });

  it("a holding a source found but whose type isn't on the statement is named, with what to do", async () => {
    const { runEnrichment } = await import("@/components/exposure/enrichment");
    const out = await runEnrichment({
      holdings: [h("f", { identifier: ticker("ZZBF"), assetType: undefined })],
      classifications: [],
      tried: new Set(),
      post: async () => ok([facts("ticker:ZZBF", { secListing: "fund", sources: [{ source: "sec_edgar", detail: "SEC EDGAR fund list", retrievedAt: "2026-12-15T12:00:00.000Z" }] })]),
      record: () => ({ recorded: [], kept: [] }),
    });
    expect(out).toMatchObject({ kind: "done", recorded: [], needsType: [{ name: "Fictional f" }] });
    expect(out.kind === "done" && out.text).toBe("Found, but the statement doesn't say what kind of security it is, so nothing was recorded: Fictional f. Use Review in the list below to record it.");
  });

  it("nothing to look up says so and sends nothing", async () => {
    const { runEnrichment } = await import("@/components/exposure/enrichment");
    const out = await runEnrichment({ holdings: [h("n")], classifications: [], tried: new Set(), post: async () => { throw new Error("no request expected"); }, record: () => ({ recorded: [], kept: [] }) });
    expect(out).toEqual({ kind: "idle" });
  });

  it("the route off or failing is said plainly; a failed key isn't marked tried, so Look up again asks it", async () => {
    const { runEnrichment } = await import("@/components/exposure/enrichment");
    const base = { holdings: [h("q", { identifier: ticker("ZZQT") })], classifications: [], record: () => ({ recorded: [], kept: [] }) };
    const tried = new Set<string>();
    const off = await runEnrichment({ ...base, tried, post: async () => ({ status: 503, json: async () => ({ code: "security_data_off" }) }) });
    expect(off).toMatchObject({ kind: "off", text: expect.stringMatching(/Public data lookup is off in this environment/) });
    const failed = await runEnrichment({ ...base, tried, post: async () => { throw new Error("network"); } });
    expect(failed).toMatchObject({ kind: "error", text: expect.stringMatching(/couldn't reach the server/) });
    expect(tried.size).toBe(0);
  });
});

// Found in the Okafor run (OKAFOR_ACCEPTANCE.md): Exposure's first lookup can start before the client's workspace is
// bound. Its answer must not be written or shown for another client, and the lookup for the client now shown must
// still happen, not be dropped because one was running.
describe("enrichmentRunner: one lookup at a time, always for the client shown", () => {
  const ok = (results: SourcedSecurityFacts[]) => ({ status: 200, json: async () => ({ results }) });
  const zzqt = facts("ticker:ZZQT", { industry: { scheme: "sec_sic", code: "3829", label: "MEASURING & CONTROLLING DEVICES, NEC" }, sources: [{ source: "synthetic_fixture", detail: "Synthetic recorded response", retrievedAt: "2026-12-15T12:00:00.000Z" }] });

  it("a lookup answered after the client changed is neither written nor shown, and the new client's lookup runs", async () => {
    const { enrichmentRunner } = await import("@/components/exposure/enrichment");
    let client = "cli_seed";
    const holdingsOf: Record<string, Holding[]> = { cli_seed: [h("s", { identifier: ticker("AAPL") })], cli_okafor: [h("q", { identifier: ticker("ZZQT") })] };
    const written: [string, string[]][] = [];
    const shown: [string, string][] = [];
    const tried = new Map<string, Set<string>>();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const posts: string[] = [];
    const runner = enrichmentRunner({
      current: () => ({ clientId: client, holdings: holdingsOf[client], classifications: [] }),
      tried: (id) => tried.get(id) ?? tried.set(id, new Set()).get(id)!,
      post: async (body) => {
        posts.push(body);
        if (posts.length === 1) await gate;
        return ok(body.includes("ZZQT") ? [zzqt] : [facts("ticker:AAPL", { notes: ["SEC EDGAR doesn't list this ticker."] })]);
      },
      record: (id, records) => {
        written.push([id, records.map((r) => r.key)]);
        return { recorded: records.map((r) => r.key), kept: [] };
      },
      show: (id, outcome) => shown.push([id, outcome.kind === "done" ? outcome.text : outcome.kind]),
    });
    const first = runner.run();
    client = "cli_okafor";
    const second = runner.run();
    release();
    await Promise.all([first, second]);
    await runner.idle();
    expect(posts).toHaveLength(2);
    expect(written).toEqual([["cli_okafor", ["ticker:ZZQT"]]]);
    expect(shown).toHaveLength(1);
    expect(shown[0][0]).toBe("cli_okafor");
    expect(shown[0][1]).toMatch(/^Recorded 1 classification .*: Fictional q\.$/);
    expect(tried.get("cli_seed")?.size ?? 0).toBe(0);
    expect([...tried.get("cli_okafor")!]).toEqual(["ticker:ZZQT"]);
  });

  it("a run asked for while one is running isn't lost: it runs once the first ends", async () => {
    const { enrichmentRunner } = await import("@/components/exposure/enrichment");
    let holdings: Holding[] = [h("q", { identifier: ticker("ZZQT") })];
    const posts: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const runner = enrichmentRunner({
      current: () => ({ clientId: "cli_okafor", holdings, classifications: [] }),
      tried: (() => { const t = new Set<string>(); return () => t; })(),
      post: async (body) => {
        posts.push(body);
        if (posts.length === 1) await gate;
        return ok([]);
      },
      record: () => ({ recorded: [], kept: [] }),
      show: () => {},
    });
    const first = runner.run();
    holdings = [...holdings, h("x", { identifier: ticker("AAPL") })];
    void runner.run();
    release();
    await first;
    await runner.idle();
    expect(posts).toEqual([JSON.stringify({ securities: [{ type: "ticker", value: "ZZQT" }] }), JSON.stringify({ securities: [{ type: "ticker", value: "AAPL" }] })]);
  });
});

describe("tabEnrichment: one coordinator per browser tab, whatever Exposure mounts (#165 Codex P2)", () => {
  const ok = (results: SourcedSecurityFacts[]) => ({ status: 200, json: async () => ({ results }) });
  const zzqt = facts("ticker:ZZQT", { industry: { scheme: "sec_sic", code: "3829", label: "MEASURING & CONTROLLING DEVICES, NEC" }, sources: [{ source: "synthetic_fixture", detail: "Synthetic recorded response", retrievedAt: "2026-12-15T12:00:00.000Z" }] });

  it("leaving Exposure during a lookup and coming back sends nothing twice; only the mount still open hears the answer", async () => {
    const { tabEnrichment } = await import("@/components/exposure/enrichment");
    const posts: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const tried = new Set<string>();
    const make = () => ({
      current: () => ({ clientId: "cli_okafor", holdings: [h("q", { identifier: ticker("ZZQT") })], classifications: [] as SecurityClassification[] }),
      tried: () => tried,
      post: async (body: string) => {
        posts.push(body);
        await gate;
        return ok([zzqt]);
      },
      record: (_id: string, records: SecurityClassification[]) => ({ recorded: records.map((r) => r.key), kept: [] }),
    });
    // First mount: subscribes and runs.
    const hubA = tabEnrichment(make);
    const heardA: string[] = [];
    const offA = hubA.subscribe(() => heardA.push(hubA.outcome("cli_okafor").kind));
    void hubA.run();
    expect(hubA.running()).toBe(true);
    // The advisor leaves Exposure and comes back before the answer: a second mount.
    offA();
    const heardBeforeLeaving = heardA.length;
    const hubB = tabEnrichment(make);
    expect(hubB).toBe(hubA);
    const heardB: string[] = [];
    hubB.subscribe(() => heardB.push(hubB.outcome("cli_okafor").kind));
    void hubB.run();
    expect(posts).toHaveLength(1);
    release();
    await hubB.idle();
    // The queued run found nothing left to ask: ZZQT was tried by the first.
    expect(posts).toHaveLength(1);
    expect(hubB.outcome("cli_okafor").kind).toBe("done");
    expect(heardB).toContain("done");
    expect(heardA).toHaveLength(heardBeforeLeaving);
    expect(heardA).not.toContain("done");
    expect(hubB.running()).toBe(false);
  });
});
