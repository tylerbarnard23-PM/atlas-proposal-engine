import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import type { SecurityClassification } from "@/domain/classification";
import { account, holding, load, store, type M } from "../support/allocationFixture";
import { AAPL, MSFT, NVDA, OKAFOR_ACC, VTI, okafor } from "../support/okaforFixture";
import { call, connect, harness, type Harness } from "../support/connectorHarness";

// Final usability task 1 (docs/roadmap/FINAL_USABILITY.md): the concentration rule gives the same answer in Stratovell
// and in the copy Claude's tools read. In the real-Claude run the fictional Okafor statement recorded no security type
// and the share replaced every name with "Holding N", so the server's copy treated the VTI fund as a single issuer and
// Claude reported a blocking gap the advisor could neither see nor answer. Fictional data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

const T0 = new Date("2026-12-16T12:00:00Z");
const SALT = "0123456789abcdef0123456789abcdef";
let m: M;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  m = await load();
});
afterEach(() => vi.useRealTimers());

/** As in the run: the statement recorded no security type (cash aside). */
const untyped = () => m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.assetClass === "cash" ? h : { ...h, assetType: undefined })) as never });
const add = (h: Record<string, unknown>[]) => m.useAtlasStore.setState({ holdings: [...store(m).holdings, ...h] as never });
const untypedHolding = (id: string, name: string, value: number, ticker: string | null, accountId = OKAFOR_ACC) =>
  holding(id, name, "equity", value, { assetType: undefined, ...(ticker ? { identifier: { type: "ticker", value: ticker } } : {}) }, accountId);

/** The browser's flagged holdings: the one rule on the workspace, with its classification records. */
async function browserFlags() {
  const { concentratedPositions } = await import("@/engines/insightEngine");
  const s = store(m);
  return concentratedPositions(m.normalizeHoldings(s.holdings, s.fxRates, "USD"), s.classifications).map((p) => p.holdingId);
}

/** The copy the server keeps: built in the browser, sent as JSON, and re-applied by the server (validatedShare). */
async function serverCopy(strip?: (inputs: { holdings: Record<string, unknown>[] }) => void) {
  const { connectorShare, connectorInputs } = await import("@/copilot/connectorInputs");
  const { copilotRequest } = await import("@/copilot/request");
  const s = store(m);
  const { inputs, map } = connectorShare(copilotRequest(s, "").snapshot, { salt: SALT, share: s.shareSettings });
  const sent = JSON.parse(JSON.stringify(inputs));
  strip?.(sent);
  return { inputs: connectorInputs(sent), sent, map: map! };
}

/** The server's flagged holdings, read back to the workspace's IDs through the share's own map. */
async function sharedFlags(strip?: (inputs: { holdings: Record<string, unknown>[] }) => void) {
  const { concentratedPositions } = await import("@/engines/insightEngine");
  const { inputs, map } = await serverCopy(strip);
  return concentratedPositions(m.normalizeHoldings(inputs.holdings, inputs.fxRates, "USD"), inputs.classifications).map((p) => map.ids[p.holdingId]);
}

const withoutFund = (inputs: { holdings: Record<string, unknown>[] }) => inputs.holdings.forEach((h) => delete h.fund);

describe("the fund test is one exported function, and a shared flag is read when present", () => {
  it("isFundLike: the holding's type, a REIT sub-class or a fund's name; an unknown type with no fund signal is not a fund", async () => {
    const { isFundLike } = await import("@/engines/insightEngine");
    expect(isFundLike({ assetName: "Holding 4", assetType: "etf" } as never)).toBe(true);
    expect(isFundLike({ assetName: "Vanguard 500 Index Admiral" } as never)).toBe(true);
    expect(isFundLike({ assetName: "Harbor Realty", subAssetClass: "reit" } as never)).toBe(true);
    expect(isFundLike({ assetName: "Holding 4" } as never)).toBe(false);
    expect(isFundLike({ assetName: "Zylo Capital Partners (fictional)" } as never)).toBe(false);
    // A type the advisor entered or a source verified wins over the holding's own fields; a REIT counts as the sub-class does.
    const rec = (securityType: string, status = "verified") => ({ key: "holding:x", securityType, assetClass: "equity", provenance: { status, source: "advisor" }, corrections: [] }) as never;
    expect(isFundLike({ assetName: "Brightline Index Holdings Inc. (fictional)", assetType: "etf" } as never, rec("stock"))).toBe(false);
    expect(isFundLike({ assetName: "Holding 4" } as never, rec("mutual_fund", "advisor_entered"))).toBe(true);
    expect(isFundLike({ assetName: "Holding 4" } as never, rec("reit"))).toBe(true);
    // A record not yet classified is not trusted: the holding's own fields decide.
    expect(isFundLike({ assetName: "Holding 4", assetType: "etf" } as never, rec("stock", "unknown"))).toBe(true);
  });

  it("concentrationKind: fund true is never a concentration question; fund false keeps the name from deciding", async () => {
    const { concentrationKind } = await import("@/engines/insightEngine");
    expect(concentrationKind({ assetName: "Holding 4", assetClass: "equity", fund: true } as never)).toBeUndefined();
    expect(concentrationKind({ assetName: "Brightline Index Holdings Inc. (fictional)", assetClass: "equity", fund: false } as never)).toBe("issuer");
    // Without the flag, as before.
    expect(concentrationKind({ assetName: "Vanguard Total Stock Market ETF", assetClass: "equity" } as never)).toBeUndefined();
    expect(concentrationKind({ assetName: "Holding 4", assetClass: "equity" } as never)).toBe("issuer");
  });
});

describe("the Okafor share flags the same concentrated positions as the browser", () => {
  it("private: Apple, NVIDIA and Microsoft only; the VTI fund is not flagged on either side", async () => {
    okafor(m, untyped);
    const browser = await browserFlags();
    expect(browser).toEqual([AAPL, NVDA, MSFT]);
    expect(await sharedFlags()).toEqual(browser);
    // The share carries a derived flag and no name.
    const { sent } = await serverCopy();
    const vti = sent.holdings[3] as Record<string, unknown>;
    expect(vti).toMatchObject({ assetName: "Holding 4", fund: true });
    expect(JSON.stringify(sent)).not.toMatch(/Vanguard|VTI/);
    expect(sent.holdings.map((h: Record<string, unknown>) => h.fund)).toEqual([false, false, false, true, true, true, false, false]);
  });

  it.each([[["AAPL"]], [["AAPL", "VTI"]]])("security-specific, naming %j: the same positions", async (tickers) => {
    okafor(m, untyped);
    const ids = store(m).holdings.filter((h) => tickers.includes(h.identifier?.value ?? "")).map((h) => h.id);
    store(m).setShareSettings({ mode: "security_specific", named: ids });
    expect(store(m).shareSettings?.mode).toBe("security_specific");
    const browser = await browserFlags();
    expect(browser).toEqual([AAPL, NVDA, MSFT]);
    expect(await sharedFlags()).toEqual(browser);
  });

  it("a share made before the flag reads without error and is evaluated as before (the name it was given)", async () => {
    okafor(m, untyped);
    const { inputs } = await serverCopy(withoutFund);
    expect(inputs.holdings.every((h) => typeof (h as { fund?: unknown }).fund === "boolean")).toBe(true);
    // An old copy stored as it was (no flag at all): the tools still read it, and flag "Holding 4" as they did.
    const { sent } = await serverCopy(withoutFund);
    const { concentratedPositions } = await import("@/engines/insightEngine");
    const { evidenceRegister } = await import("@/copilot/evidenceRegister");
    const old = sent as unknown as import("@/copilot/connectorInputs").ConnectorInputs;
    expect(concentratedPositions(m.normalizeHoldings(old.holdings, old.fxRates, "USD"), old.classifications).map((p) => p.label)).toEqual(["Holding 1", "Holding 2", "Holding 3", "Holding 4"]);
    expect(() => evidenceRegister(old)).not.toThrow();
    expect(await sharedFlags(withoutFund)).toEqual([AAPL, NVDA, MSFT, VTI]);
  });

  it("a holding's evidence hash leaves the derived flag out, so citations made from an earlier share stay current", async () => {
    okafor(m, untyped);
    const { evidenceRegister } = await import("@/copilot/evidenceRegister");
    const { sent } = await serverCopy();
    const old = (await serverCopy(withoutFund)).sent;
    const cites = (inputs: unknown) => [...evidenceRegister(inputs as never).holdings.values()].map((h) => [h.cite, h.classCite, h.costBasisCite]);
    expect(cites(sent)).toEqual(cites(old));
  });
});

describe("a classification the advisor entered or a source verified wins over the name, on both sides", () => {
  const record = (key: string, securityType: SecurityClassification["securityType"], status: "verified" | "advisor_entered" | "unknown"): SecurityClassification => ({
    key,
    securityType,
    assetClass: "equity",
    currency: "USD",
    provenance: { status, source: status === "verified" ? "synthetic_fixture" : "advisor", effectiveDate: "2026-12-01" },
    corrections: [],
  });

  it("a verified stock named like an index is flagged; an advisor-entered fund with no fund word is not; a suggestion alone changes nothing", async () => {
    okafor(m, () => {
      untyped();
      add([
        untypedHolding("h_zzbi", "Brightline Index Holdings Inc. (fictional)", 600_000, "ZZBI"),
        untypedHolding("h_zzad", "Zylo Admiral Shares (fictional)", 600_000, "ZZAD"),
        untypedHolding("h_zzqg", "Quill Growth Index (fictional)", 600_000, "ZZQG"),
      ]);
    });
    expect(store(m).recordClassification(record("ticker:ZZBI", "stock", "verified"))).toMatchObject({ ok: true });
    expect(store(m).recordClassification(record("ticker:ZZAD", "mutual_fund", "advisor_entered"))).toMatchObject({ ok: true });
    // Not yet classified, with Claude's suggestion that it is a stock: neither is trusted, so the name still decides.
    expect(store(m).recordClassification(record("ticker:ZZQG", "stock", "unknown"))).toMatchObject({ ok: true });
    store(m).suggestClassification("ticker:ZZQG", { securityType: "stock" });
    const browser = await browserFlags();
    expect(browser).toContain("h_zzbi");
    expect(browser).not.toContain("h_zzad");
    expect(browser).not.toContain("h_zzqg");
    expect(await sharedFlags()).toEqual(browser);
  });

  it("the Client › Goals facts and the readiness check read the same records", async () => {
    okafor(m, () => {
      untyped();
      add([untypedHolding("h_zzad", "Zylo Admiral Shares (fictional)", 600_000, "ZZAD")]);
    });
    const { discoveryFactsOf } = await import("@/engines/complianceEngine");
    const s = () => store(m);
    const labels = () => discoveryFactsOf(s().holdings, s().fxRates, "USD", s().classifications).concentratedPositions.map((p) => p.label);
    expect(labels()).toContain("Zylo Admiral Shares (fictional)");
    expect(s().recordClassification(record("ticker:ZZAD", "mutual_fund", "advisor_entered"))).toMatchObject({ ok: true });
    expect(labels()).not.toContain("Zylo Admiral Shares (fictional)");
  });
});

describe("ambiguous and missing identifiers", () => {
  it("a fund named as one but with no identifier or type is a fund on both sides; an unknown with no fund signal stays an issuer", async () => {
    okafor(m, () => {
      untyped();
      add([untypedHolding("h_v500", "Vanguard 500 Index Admiral", 600_000, null), untypedHolding("h_zcp", "Zylo Capital Partners (fictional)", 600_000, null)]);
    });
    const browser = await browserFlags();
    expect(browser).not.toContain("h_v500");
    expect(browser).toContain("h_zcp");
    expect(await sharedFlags()).toEqual(browser);
  });

  it("the same ticker on two different securities, and the same name on two: each holding is evaluated as itself", async () => {
    okafor(m, () => {
      untyped();
      add([
        holding("h_zzq_fund", "Zylo Quant Fund (fictional)", "equity", 600_000, { assetType: "mutual_fund", identifier: { type: "ticker", value: "ZZQ" } }, OKAFOR_ACC),
        untypedHolding("h_zzq_corp", "Zylo Quantum (fictional)", 600_000, "ZZQ"),
        holding("h_harbor_etf", "Harbor Fictional Holdings", "equity", 600_000, { assetType: "etf", identifier: { type: "ticker", value: "ZZHF" } }, OKAFOR_ACC),
        untypedHolding("h_harbor_co", "Harbor Fictional Holdings", 600_000, null),
      ]);
    });
    const browser = await browserFlags();
    expect(browser).toEqual(expect.arrayContaining(["h_zzq_corp", "h_harbor_co"]));
    expect(browser).not.toContain("h_zzq_fund");
    expect(browser).not.toContain("h_harbor_etf");
    expect(await sharedFlags()).toEqual(browser);
    store(m).setShareSettings({ mode: "security_specific", named: ["h_zzq_corp", "h_harbor_etf"] });
    expect(await sharedFlags()).toEqual(browser);
  });
});

describe("the same security in two accounts", () => {
  const IRA = "acc_okafor_ira";
  beforeEach(() => {
    okafor(m, () => {
      untyped();
      m.useAtlasStore.setState({ accounts: [...store(m).accounts, account(IRA, "Okafor IRA (fictional)")] as never });
      add([untypedHolding("h_ira_aapl", "Apple Inc.", 450_000, "AAPL", IRA), untypedHolding("h_ira_vti", "Vanguard Total Stock Market ETF", 450_000, "VTI", IRA)]);
    });
    store(m).setDraftScope([OKAFOR_ACC, IRA]);
  });

  it("each holding is evaluated per holding, the same way in the browser and in the share", async () => {
    const browser = await browserFlags();
    expect(browser).toContain("h_ira_aapl");
    expect(browser).not.toContain("h_ira_vti");
    expect(browser).not.toContain(VTI);
    expect(await sharedFlags()).toEqual(browser);
  });

  it("references are stable: the same salt gives the same share-scoped IDs, distinct for the two Apple holdings", async () => {
    const a = (await serverCopy()).inputs.holdings.map((h) => h.id);
    const b = (await serverCopy()).inputs.holdings.map((h) => h.id);
    expect(a).toEqual(b);
    const { map } = await serverCopy();
    const ids = Object.entries(map.ids).filter(([, real]) => real === AAPL || real === "h_ira_aapl");
    expect(ids).toHaveLength(2);
    expect(new Set(ids.map(([masked]) => masked)).size).toBe(2);
  });
});

describe("Claude's evidence through the real connector", () => {
  let h: Harness;
  beforeEach(async () => {
    h = await harness(T0);
  });
  afterEach(async () => {
    await h.close();
  });

  it("lists no blocking concentration gap once Apple, NVIDIA and Microsoft have an intent", async () => {
    okafor(m, (s) => {
      untyped();
      // Keyed as the screen keys them (the identifier, else the name).
      s.setDiscoveryAnswer("concentrations", {
        positions: [
          { key: "AAPL", label: "Apple Inc.", intent: "keep", reasons: [] },
          { key: "NVDA", label: "NVIDIA Corporation", intent: "reduce_gradually", reasons: [] },
          { key: "MSFT", label: "Microsoft Corporation", intent: "reduce_gradually", reasons: [] },
        ],
      });
    });
    const { token } = await connect(h, m, randomBytes(32).toString("base64url"));
    const evidence = await call(h, token, "get_client_evidence");
    expect(evidence.isError, evidence.text).toBe(false);
    const gaps = (JSON.parse(evidence.first) as { gaps: { blocking: boolean; text: string }[] }).gaps;
    expect(gaps.filter((g) => g.blocking)).toEqual([]);
    expect(evidence.text).not.toMatch(/Holding 4/);
    const insights = await call(h, token, "list_insights", { category: "concentration" });
    expect((JSON.parse(insights.first) as { count: number }).count).toBe(3);
  });
});

// Controller ruling on task 1: the browser evaluates concentration household-wide, and the share carries the result, so
// a position outside the proposal's scope and the client's own home read the same on both sides.
describe("the share carries the browser's household-wide concentration facts", () => {
  const IRA = "acc_okafor_ira_out";
  const HOME = "h_okafor_home";
  type Fact = { key: string; label: string; pct?: number; band?: string; kind: string; holdingId?: string };
  /** Addendum 3: the grade a browser percentage shares, from the engine's own review levels. */
  async function bandOf(pct: number | undefined) {
    const { CONCENTRATION_PCT, CONCENTRATION_CRITICAL_PCT } = await import("@/engines/insightEngine");
    expect(typeof CONCENTRATION_PCT).toBe("number");
    expect(pct! >= CONCENTRATION_PCT).toBe(true);
    return pct! >= CONCENTRATION_CRITICAL_PCT ? "critical" : "review";
  }
  const bandsOf = (ps: { pct?: number }[]) => Promise.all(ps.map((p) => bandOf(p.pct)));
  /** Okafor as in the run, plus an account outside the scope holding a 10%-plus position, and the client's home in scope. */
  function household(edit?: (s: ReturnType<typeof store>) => void) {
    okafor(m, (s) => {
      untyped();
      m.useAtlasStore.setState({ accounts: [...store(m).accounts, account(IRA, "Okafor rollover IRA (fictional)")] as never });
      add([
        untypedHolding("h_ira_zzin", "Zylo Industrial (fictional)", 600_000, "ZZIN", IRA),
        holding(HOME, "Primary Residence - Lagos Road (fictional)", "real_estate", 900_000, { assetType: "real_estate" }, OKAFOR_ACC),
      ]);
      edit?.(s);
    });
    store(m).setDraftScope([OKAFOR_ACC]);
  }
  /** The browser's own discovery facts: every holding, with its classification records. */
  async function browserFacts() {
    const { discoveryFactsOf } = await import("@/engines/complianceEngine");
    const s = store(m);
    return discoveryFactsOf(s.holdings, s.fxRates, "USD", s.classifications).concentratedPositions;
  }
  /** What Claude's tools read from the copy the server keeps. */
  async function claudeView(inputs: import("@/copilot/connectorInputs").ConnectorInputs) {
    const { evidenceRegister } = await import("@/copilot/evidenceRegister");
    const T = await import("@/copilot/tools");
    const ctx = new T.CopilotContext(inputs, T0);
    const run = (name: string) => {
      const r = T.executeTool(ctx, name, {});
      expect(r.isError, r.content).toBe(false);
      return JSON.parse(r.content);
    };
    const evidence = run("get_client_evidence") as { questions: { question: string; requirement: string }[]; gaps: { blocking: boolean; text: string }[] };
    return { facts: evidenceRegister(inputs).facts.concentratedPositions, evidence, readiness: run("check_proposal_readiness") as { checks: { check: string; passed: boolean; detail: string | null }[] } };
  }

  it.each([
    ["private", [] as string[], ["Holding 1", "Holding 2", "Holding 3", "position:1"]],
    ["security-specific, naming Apple and the home", ["AAPL", "HOME"], ["AAPL", "Holding 2", "Holding 3", "position:1"]],
  ])("%s: a position outside the scope and the home in scope read as in the browser", async (_mode, named, keys) => {
    household();
    if (named.length) store(m).setShareSettings({ mode: "security_specific", named: store(m).holdings.filter((h) => named.includes(h.identifier?.value ?? "") || (named.includes("HOME") && h.id === HOME)).map((h) => h.id) });
    const browser = await browserFacts();
    // The home is not a concentration; the out-of-scope Zylo position is.
    expect(browser.map((p) => p.label)).toEqual(["Apple Inc.", "NVIDIA Corporation", "Microsoft Corporation", "Zylo Industrial (fictional)"]);
    const { inputs, sent, map } = await serverCopy();
    const shared = (sent as { concentrationFacts?: Fact[] }).concentrationFacts;
    expect(shared?.map((f) => f.key)).toEqual(keys);
    // Addendum 3: no fact carries a percentage, in scope or out; each carries the browser's grade.
    expect(shared?.filter((f) => "pct" in f)).toEqual([]);
    expect(shared?.map((f) => f.band)).toEqual(await bandsOf(browser));
    expect(shared?.[3]).toEqual({ key: "position:1", label: "Position 1", kind: "issuer", band: await bandOf(browser[3].pct) });
    // In-scope positions carry the shared holding reference; it maps back to the holding.
    expect(shared?.slice(0, 3).map((f) => map.ids[f.holdingId!])).toEqual([AAPL, NVDA, MSFT]);
    expect(JSON.stringify(shared)).not.toMatch(/Zylo|ZZIN|Lagos|Residence/);
    // Claude's evidence lists the same positions, at the same percentages.
    const claude = await claudeView(inputs);
    expect(claude.facts.filter((p) => "pct" in p)).toEqual([]);
    expect(claude.facts.map((p) => p.label)).not.toContain(expect.stringMatching(/Holding (9|10)/));
    expect(claude.evidence.questions.find((q) => q.question === "concentrations")?.requirement).toBe("required");
  });

  it("intents recorded in the browser for every flagged position leave no blocking concentration gap for Claude", async () => {
    household((s) =>
      s.setDiscoveryAnswer("concentrations", {
        positions: [
          { key: "AAPL", label: "Apple Inc.", intent: "keep", reasons: [] },
          { key: "NVDA", label: "NVIDIA Corporation", intent: "reduce_gradually", reasons: [] },
          { key: "MSFT", label: "Microsoft Corporation", intent: "reduce_gradually", reasons: [] },
          { key: "ZZIN", label: "Zylo Industrial (fictional)", intent: "undecided", reasons: [] },
        ],
      })
    );
    const { requiredDiscovery } = await import("@/engines/clientDiscovery");
    expect(requiredDiscovery(store(m).client, { concentratedPositions: await browserFacts() }).items.find((i) => i.question === "concentrations")?.issue).toBeNull();
    const { inputs } = await serverCopy();
    const claude = await claudeView(inputs);
    expect(claude.evidence.gaps.filter((g) => g.blocking)).toEqual([]);
    const discovery = claude.readiness.checks.find((c) => /discovery/i.test(c.check));
    expect(discovery?.passed, discovery?.detail ?? "").toBe(true);
  });

  it("the server keeps only position labels or in-scope shared keys, labelling them itself", async () => {
    household();
    const { connectorInputs } = await import("@/copilot/connectorInputs");
    const { sent } = await serverCopy();
    const tampered = { ...sent, concentrationFacts: [...(sent as { concentrationFacts: Fact[] }).concentrationFacts, { key: "Zylo Industrial", label: "Zylo Industrial", band: "critical", kind: "issuer" }, { key: "Holding 1", label: "Apple Inc.", pct: 30, band: "critical", kind: "issuer" }, { key: "Holding 2", label: "Holding 2", band: "huge", kind: "issuer" }, { key: "Holding 3", label: "Holding 3", kind: "issuer" }] };
    const kept = (connectorInputs(tampered as never) as { concentrationFacts?: Fact[] }).concentrationFacts!;
    // Fix round 1: an in-scope key without a valid holding ID is the same security held outside the scope: no percentage.
    expect(kept.map((f) => f.label)).toEqual(["Holding 1", "Holding 2", "Holding 3", "Position 1", "Holding 1 (held outside the scope)"]);
    expect(kept[4]).not.toHaveProperty("pct");
    // Addendum 3: a band other than "review" or "critical", or none, is dropped; a percentage is never kept.
    expect(kept.filter((f) => "pct" in f)).toEqual([]);
    expect(kept.every((f) => f.band === "review" || f.band === "critical")).toBe(true);
    expect(JSON.stringify(kept)).not.toMatch(/Zylo|Apple/);
  });

  it("a share stored before the facts falls back to recomputing from its own holdings, as before", async () => {
    household();
    const { inputs, sent } = await serverCopy();
    expect(Array.isArray((sent as { concentrationFacts?: unknown }).concentrationFacts)).toBe(true);
    const old = JSON.parse(JSON.stringify(inputs));
    delete old.concentrationFacts;
    old.holdings.forEach((h: Record<string, unknown>) => delete h.fund);
    const claude = await claudeView(old);
    // The scope's own holdings, by their shared names: the home is "Holding 9" and the out-of-scope position is unknown.
    expect(claude.facts.map((p) => p.label)).toEqual(["Holding 1", "Holding 2", "Holding 3", "Holding 4", "Holding 9"]);
  });

  // Fix round 1 (task review): list_insights, ambiguous identifiers, the same security in and out of scope, the consent
  // preview, and the real connector end to end.
  /** Claude's list_insights on the copy the server keeps: the concentration entries. */
  async function claudeInsights(inputs: import("@/copilot/connectorInputs").ConnectorInputs) {
    const T = await import("@/copilot/tools");
    const r = T.executeTool(new T.CopilotContext(inputs, T0), "list_insights", { category: "concentration" });
    expect(r.isError, r.content).toBe(false);
    return JSON.parse(r.content) as { count: number; insights: { title: string; severity: string; related_holding_ids: string[] }[] };
  }
  const pctIn = (title: string) => title.match(/(\d+\.\d)% of investible assets/)?.[1];
  const INTENTS = [
    { key: "AAPL", label: "Apple Inc.", intent: "keep" as const, reasons: [] },
    { key: "NVDA", label: "NVIDIA Corporation", intent: "reduce_gradually" as const, reasons: [] },
    { key: "MSFT", label: "Microsoft Corporation", intent: "reduce_gradually" as const, reasons: [] },
  ];

  it.each(["private", "security_specific"] as const)("list_insights (%s): the home in scope isn't flagged, and every position is graded as in the browser", async (mode) => {
    household();
    if (mode === "security_specific") store(m).setShareSettings({ mode, named: [AAPL, HOME] });
    const { generateInsights } = await import("@/engines/insightEngine");
    const s = store(m);
    const browser = generateInsights({ holdings: m.normalizeHoldings(s.holdings, s.fxRates, "USD"), reportingCurrency: "USD", classifications: s.classifications }).filter((i) => i.category === "concentration");
    expect(browser.map((i) => i.relatedHoldingIds)).toEqual([[AAPL], [NVDA], [MSFT], ["h_ira_zzin"]]);
    const { inputs, sent, map } = await serverCopy();
    const homeLabel = sent.holdings.find((h: Record<string, unknown>) => map.ids[h.id as string] === HOME)!.assetName as string;
    const claude = await claudeInsights(inputs);
    // The reviewer's probe: before the fix the home (its shared label) was a concentration on the server only.
    expect(claude.insights.map((i) => i.title).join(" | ")).not.toContain(`${homeLabel} represents`);
    expect(claude.count).toBe(4);
    expect(claude.insights.flatMap((i) => i.related_holding_ids).map((id) => map.ids[id])).toEqual([AAPL, NVDA, MSFT]);
    // Addendum 3: graded from the band, as the browser grades its percentage, the one outside the scope included.
    expect(claude.insights.map((i) => i.severity)).toEqual(browser.map((i) => i.severity));
    expect(browser[3].severity).toBe("critical");
    // Outside the scope: "Position 1". No figure derived from the household anywhere.
    expect(claude.insights[3].title).toMatch(/Position 1/);
    expect(claude.insights.map((i) => pctIn(i.title))).toEqual([undefined, undefined, undefined, undefined]);
    expect(JSON.stringify(claude)).not.toMatch(/\d+\.\d+%/);
    expect(JSON.stringify(claude)).not.toMatch(/Zylo|ZZIN|Lagos|Residence/);
  });

  it.each(["private", "security_specific"] as const)("ambiguous identifiers (%s): a fact's label, band and holding are its own; its key is the answer's, so the intent closes it", async (mode) => {
    okafor(m, (s) => {
      untyped();
      add([
        holding("h_zzq_fund", "Zylo Quant Fund (fictional)", "equity", 600_000, { assetType: "mutual_fund", identifier: { type: "ticker", value: "ZZQ" } }, OKAFOR_ACC),
        untypedHolding("h_zzq_corp", "Zylo Quantum (fictional)", 600_000, "ZZQ"),
        holding("h_harbor_etf", "Harbor Fictional Holdings", "equity", 600_000, { assetType: "etf", identifier: { type: "ticker", value: "ZZHF" } }, OKAFOR_ACC),
        untypedHolding("h_harbor_co", "Harbor Fictional Holdings", 600_000, null),
      ]);
      s.setDiscoveryAnswer("concentrations", {
        positions: [
          ...INTENTS,
          { key: "ZZQ", label: "Zylo Quantum (fictional)", intent: "keep" as const, reasons: [] },
          { key: "Harbor Fictional Holdings", label: "Harbor Fictional Holdings", intent: "keep" as const, reasons: [] },
        ],
      });
    });
    if (mode === "security_specific") store(m).setShareSettings({ mode, named: ["h_zzq_corp", "h_harbor_etf"] });
    const { concentratedPositions } = await import("@/engines/insightEngine");
    const s = store(m);
    const browser = concentratedPositions(m.normalizeHoldings(s.holdings, s.fxRates, "USD"), s.classifications);
    expect(browser.map((p) => p.holdingId)).toEqual([AAPL, NVDA, MSFT, "h_zzq_corp", "h_harbor_co"]);
    const { inputs, sent, map } = await serverCopy();
    const facts = (sent as { concentrationFacts: Fact[] }).concentrationFacts;
    const own = (real: string) => facts.find((f) => f.holdingId && map.ids[f.holdingId] === real)!;
    const sharedLabel = (real: string) => sent.holdings.find((h: Record<string, unknown>) => map.ids[h.id as string] === real)!.assetName;
    const answerKeys = (sent as unknown as { client: { discovery: { concentrations: { positions: { key: string }[] } } } }).client.discovery.concentrations.positions.map((p) => p.key);
    for (const [i, real] of [[3, "h_zzq_corp"], [4, "h_harbor_co"]] as const) {
      expect(own(real).label).toBe(sharedLabel(real));
      expect(own(real)).not.toHaveProperty("pct");
      expect(own(real).band).toBe(await bandOf(browser.find((p) => p.holdingId === real)!.pct));
      expect(own(real).key).toBe(answerKeys[i]);
    }
    // The server keeps them as they are, and the two intents leave no blocking concentration gap.
    expect((inputs as { concentrationFacts?: Fact[] }).concentrationFacts).toEqual(facts);
    const claude = await claudeView(inputs);
    expect(claude.evidence.gaps.filter((g) => g.blocking)).toEqual([]);
  });

  it.each(["private", "security_specific"] as const)("bands (%s): a 9 percent position is \"review\" and a 21.6 percent one \"critical\", with no percentage", async (mode) => {
    okafor(m, () =>
      m.useAtlasStore.setState({
        holdings: [
          holding("h_alder", "Alder Tools (fictional)", "equity", 90_000, { assetType: "stock", identifier: { type: "ticker", value: "ZZAL" } }, OKAFOR_ACC),
          holding("h_birch", "Birch Motors (fictional)", "equity", 216_000, { assetType: "stock", identifier: { type: "ticker", value: "ZZBM" } }, OKAFOR_ACC),
          holding("h_fund", "Fictional Broad Market ETF", "equity", 694_000, { assetType: "etf", identifier: { type: "ticker", value: "ZZBR" } }, OKAFOR_ACC),
        ] as never,
      })
    );
    if (mode === "security_specific") store(m).setShareSettings({ mode, named: ["h_birch"] });
    const browser = await browserFacts();
    expect(browser.map((p) => Math.round(p.pct! * 10) / 10)).toEqual([9, 21.6]);
    const { sent, inputs, map } = await serverCopy();
    const facts = (sent as { concentrationFacts: Fact[] }).concentrationFacts;
    expect(facts.map((f) => [map.ids[f.holdingId!], f.band])).toEqual([
      ["h_alder", "review"],
      ["h_birch", "critical"],
    ]);
    expect(facts.filter((f) => "pct" in f)).toEqual([]);
    const claude = await claudeInsights(inputs);
    expect(claude.insights.map((i) => i.severity)).toEqual(["warning", "critical"]);
    expect(claude.insights.map((i) => i.title)).toEqual([
      expect.stringMatching(/at or above 8% of the household's investible assets$/),
      expect.stringMatching(/at or above 12% of the household's investible assets$/),
    ]);
  });

  it("the same security inside and outside the scope takes the in-scope key, so one intent closes both", async () => {
    okafor(m, (s) => {
      untyped();
      m.useAtlasStore.setState({ accounts: [...store(m).accounts, account(IRA, "Okafor rollover IRA (fictional)")] as never });
      add([untypedHolding("h_ira_aapl", "Apple Inc.", 600_000, "AAPL", IRA)]);
      s.setDiscoveryAnswer("concentrations", { positions: INTENTS });
    });
    store(m).setDraftScope([OKAFOR_ACC]);
    const { requiredDiscovery } = await import("@/engines/clientDiscovery");
    const browser = await browserFacts();
    expect(browser.filter((p) => p.key === "AAPL")).toHaveLength(2);
    expect(requiredDiscovery(store(m).client, { concentratedPositions: browser }).items.find((i) => i.question === "concentrations")?.issue).toBeNull();
    for (const named of [[] as string[], [AAPL]]) {
      if (named.length) store(m).setShareSettings({ mode: "security_specific", named });
      const { inputs, sent } = await serverCopy();
      const facts = (sent as { concentrationFacts: Fact[] }).concentrationFacts;
      expect(facts.some((f) => f.key.startsWith("position:"))).toBe(false);
      const apple = facts.filter((f) => f.key === facts[0].key);
      expect(apple).toHaveLength(2);
      expect(apple[1]).not.toHaveProperty("pct");
      expect(apple[1]).not.toHaveProperty("holdingId");
      expect(apple[1].label).toMatch(/outside the scope/);
      const claude = await claudeView(inputs);
      expect(claude.evidence.gaps.filter((g) => g.blocking)).toEqual([]);
    }
  });

  it("the consent preview lists the facts, and the never-shared copy says what Claude is told about a position outside the scope", async () => {
    household();
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { buildShare } = await import("@/components/connector/shareBuild");
    const { CONNECTOR_NEVER_SHARED } = await import("@/copilot/connectorInputs");
    const { PreviewConcentrations } = await import("@/components/connector/SharePreview");
    const b = buildShare(store(m), SALT, false);
    const listed = (b.preview as { concentrations?: { label: string; band?: string; outsideScope: boolean }[] }).concentrations;
    expect(listed?.map((c) => [c.label, c.band, c.outsideScope])).toEqual([
      ["Holding 1", "critical", false],
      ["Holding 2", "critical", false],
      ["Holding 3", "critical", false],
      ["Position 1", "critical", true],
    ]);
    expect(listed?.filter((c) => "pct" in c)).toEqual([]);
    const html = renderToStaticMarkup(React.createElement(PreviewConcentrations, { concentrations: listed as never }));
    expect(html).toMatch(/Holding 1 \(12% or more\)/);
    expect(html).not.toMatch(/\d+\.\d%|worked out/);
    expect(html).toMatch(/1 position outside the scope/);
    expect(html).toMatch(/without its name, identifier, account, amount or percentage/);
    expect(CONNECTOR_NEVER_SHARED.join("; ")).toMatch(/outside the proposal's scope/);
    expect(CONNECTOR_NEVER_SHARED.join("; ")).toMatch(/concentrated position there.*without its name.*amount or percentage/);
  });

  describe("through the real connector (consent upload, then Claude's tools)", () => {
    let h: Harness;
    beforeEach(async () => {
      h = await harness(T0);
    });
    afterEach(async () => {
      await h.close();
    });

    it("the uploaded facts survive end to end: Claude sees the out-of-scope position recomputation can't, and not the home", async () => {
      household((s) => s.setDiscoveryAnswer("concentrations", { positions: INTENTS }));
      const { token } = await connect(h, m, randomBytes(32).toString("base64url"));
      const evidence = await call(h, token, "get_client_evidence");
      expect(evidence.isError, evidence.text).toBe(false);
      const blocking = (JSON.parse(evidence.first) as { gaps: { blocking: boolean; text: string }[] }).gaps.filter((g) => g.blocking).map((g) => g.text);
      // Recomputing over the scope would ask about the home ("Holding 9") and never see the IRA position, which is
      // numbered after the three positions the reviewed answer records.
      expect(blocking).toEqual(["Concentrated positions: no intent recorded for Position 4."]);
      const insights = await call(h, token, "list_insights", { category: "concentration" });
      expect(insights.isError, insights.text).toBe(false);
      const list = JSON.parse(insights.first) as { count: number; insights: { title: string }[] };
      expect(list.count).toBe(4);
      expect(list.insights[3].title).toMatch(/Position 4/);
      expect(insights.text).not.toMatch(/Holding 9 represents/);
    });
  });
});
