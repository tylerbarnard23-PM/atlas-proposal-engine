import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Recommendation } from "@/domain/types";
import { holding, inputs, load, runScripted, scripted, store, type M } from "../support/allocationFixture";
import { OKAFOR_ACC, VTI, okafor } from "../support/okaforFixture";

// Final usability task 2 (docs/roadmap/FINAL_USABILITY.md): Claude follows the advisor's valid recorded targets, and
// the review compares each target with the engines' calculated result for the decision, within a documented tolerance,
// explaining any remaining deviation. The fictional Okafor household from the synthetic statements: the joint brokerage
// (tests/support/okaforFixture.ts) and the rollover IRA (tests/fixtures/syntheticStatementPdf.ts, OKAFOR_IRA_LINES).
// Desk targets Equity 60 / Fixed Income 35 / Cash 5, as in the real-Claude run. Fictional data only; no provider call.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

const T0 = new Date("2026-12-16T12:00:00Z");
let m: M;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  m = await load();
});
afterEach(() => vi.useRealTimers());

const IRA = "acc_okafor_ira";
const VXUS = "h_okafor_vxus";
const AGG = "h_okafor_agg";
const IRA_VTI = "h_ira_vti";
const IRA_VXUS = "h_ira_vxus";
const IRA_AGG = "h_ira_agg";
const STATEMENT = { valuationDate: "2026-11-30", valuationSource: { kind: "statement", asOf: "2026-11-30", confidence: "high", note: "From the fictional Okafor IRA statement" } };

/** The Okafor brokerage and IRA, both in scope, with the given desk targets. `edit` runs before the brief's review. */
function household(targets: Record<string, number> | null, edit?: (s: ReturnType<typeof store>) => void) {
  okafor(m, (s) => {
    m.useAtlasStore.setState({
      accounts: [...s.accounts, { id: IRA, name: "Okafor Rollover IRA", type: "ira", baseCurrency: "USD", country: "US", asOf: "2026-11-30", createdAt: "2026-10-01T12:00:00Z", updatedAt: "2026-10-01T12:00:00Z" }] as never,
      holdings: [
        ...s.holdings,
        holding(IRA_VTI, "Vanguard Total Stock Market ETF", "equity", 272_460, { ...STATEMENT, identifier: { type: "ticker", value: "VTI" } }, IRA),
        holding(IRA_VXUS, "Vanguard Total Intl Stock ETF", "equity", 96_450, { ...STATEMENT, identifier: { type: "ticker", value: "VXUS" } }, IRA),
        holding(IRA_AGG, "iShares Core U.S. Aggregate Bond ETF", "fixed_income", 99_100, { ...STATEMENT, identifier: { type: "ticker", value: "AGG" } }, IRA),
        holding("h_ira_cash", "Cash & Money Market", "cash", 96_990, STATEMENT, IRA),
      ] as never,
    });
    edit?.(store(m));
  });
  store(m).setDraftScope([OKAFOR_ACC, IRA]);
  for (const [c, pct] of Object.entries(targets ?? {})) store(m).setDraftTarget(c as never, pct);
}

type Leg = { holdingId: string; change: "reduce" | "increase"; amount: number };
/** The run's two funded groups and six trades. */
const RUN_GROUPS: { title: string; rationale: string; legs: Leg[] }[] = [
  {
    title: "Account 1: move equities into the bond fund",
    rationale: "Funded by the group's own sales.",
    legs: [
      { holdingId: VTI, change: "reduce", amount: 567_625 },
      { holdingId: VXUS, change: "reduce", amount: 41_250 },
      { holdingId: AGG, change: "increase", amount: 608_875 },
    ],
  },
  {
    title: "Account 2: move equities into the bond fund",
    rationale: "Funded by the group's own sales and existing cash.",
    legs: [
      { holdingId: IRA_VTI, change: "reduce", amount: 272_460 },
      { holdingId: IRA_VXUS, change: "reduce", amount: 96_450 },
      { holdingId: IRA_AGG, change: "increase", amount: 369_872 },
    ],
  },
];
const W = (equity: number, fixed_income: number, cash: number) => [
  { assetClass: "equity" as const, pct: equity },
  { assetClass: "fixed_income" as const, pct: fixed_income },
  { assetClass: "cash" as const, pct: cash },
];
const BASIS = [{ question: "lossWillingness", label: "Willingness to accept losses", said: "Moderate", supports: "Moderate willingness to accept losses supports less equity than the targets." }];

/** The groups as the engines build them, with each group's own check (as propose_allocation does). */
function built(groups = RUN_GROUPS) {
  const inp = inputs(m);
  const desk = m.deskWith(inp);
  return groups.map((g, gi) => {
    const legs = m.groupLegs(inp, g, { group: `grp_test_${gi}`, leg: (i: number) => `rec_test_${gi}_${i}` }, T0.toISOString());
    const { problem } = m.checkGroup(inp, desk, g, legs);
    return { title: g.title, problem, recs: problem ? [] : legs, legs: g.legs.map((l) => ({ holdingId: l.holdingId })) };
  });
}
function follows(weights: ReturnType<typeof W> | null, opts: { basis?: typeof BASIS; groups?: typeof RUN_GROUPS; exploratory?: { claude: string | null; stratovell: string[] } } = {}) {
  const groups = built(opts.groups);
  const legs: Recommendation[] = groups.flatMap((g) => g.recs);
  return m.followsTargets(
    inputs(m),
    { proposedWeights: weights, clientBasis: opts.basis ?? BASIS, groups: groups.map(({ title, problem, legs }) => ({ title, problem, legs })), ...(opts.exploratory ? { exploratory: opts.exploratory } : {}) },
    legs
  );
}

describe("the documented tolerance", () => {
  it("is 1.0 percentage point per asset class", () => {
    expect(m.TARGET_ALIGNMENT_TOLERANCE_PTS).toBe(1);
  });
});

describe("Okafor, targets 60 / 35 / 5, the run's six trades", () => {
  it("the engines' result is within the tolerance of every target: aligned, nothing to explain", () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const f = follows(W(60, 35, 5));
    if (!f || f.status !== "checked") throw new Error(JSON.stringify(f));
    expect(built().map((g) => g.problem)).toEqual([null, null]);
    expect(f.targets).toEqual({ equity: 60, fixed_income: 35, cash: 5 });
    // The evaluator's own result for the alternative with the six trades: 2,402,510 / 1,424,197 / 192,428 of 4,019,135.
    expect(f.proposed.equity).toBeCloseTo((2_402_510 / 4_019_135) * 100, 6);
    expect(f.proposed.fixed_income).toBeCloseTo((1_424_197 / 4_019_135) * 100, 6);
    expect(f.proposed.cash).toBeCloseTo((192_428 / 4_019_135) * 100, 6);
    expect(f.perClass.map((c) => [c.assetClass, c.targetPct, Number(c.proposedPct.toFixed(1)), c.withinTolerance])).toEqual([
      ["equity", 60, 59.8, true],
      ["fixed_income", 35, 35.4, true],
      ["cash", 5, 4.8, true],
    ]);
    // Controller ruling (review of 2c84f5d): the live run's IRA values aren't in the repo, so the plan's 0.2 can't be
    // reproduced; with the synthetic statements' IRA the run's six trades give 59.8 / 35.4 / 4.8, a largest gap of 0.44.
    expect(f.maxDiffPts).toBeLessThanOrEqual(0.5);
    expect(f.allClassesWithinTolerance).toBe(true);
    expect(f.exploratory).toBeNull();
    expect(f.refusedGroups).toEqual([]);
    expect(f.combinedProblems).toEqual([]);
    expect(f.pendingCandidates).toEqual([]);
    expect(f.aligned).toBe(true);
    expect(f.tolerancePts).toBe(1);
    expect(f.claudeWeightsDifferFromTargets).toBe(false);
    expect(f.unexplainedDeparture).toBe(false);
    expect(f.deviations).toEqual([]);
  });

  it("the calculated result is the desk evaluator's own (draft view with the legs added)", () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const f = follows(W(60, 35, 5));
    if (!f || f.status !== "checked") throw new Error(JSON.stringify(f));
    const rows = m.deskWith(inputs(m), built().flatMap((g) => g.recs)).rows;
    for (const c of f.perClass) {
      const r = rows.find((x) => x.assetClass === c.assetClass)!;
      expect(c.proposedPct).toBe(r.proposedPct);
      expect(c.diffPts).toBe(r.driftPts);
    }
  });

  it("a question proposes no weights, so there is nothing to compare", () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    expect(follows(null)).toBeNull();
  });
});

describe("only valid recorded targets are followed", () => {
  it("no targets: no comparison, with a reason", () => {
    household(null);
    const f = follows(W(60, 35, 5));
    expect(f).toEqual({ status: "no_valid_targets", reason: expect.stringContaining("No target mix is recorded") });
  });

  it("targets that don't total 100 are not a valid target mix", () => {
    household({ equity: 60, fixed_income: 25, cash: 5 });
    const f = follows(W(60, 35, 5));
    expect(f?.status).toBe("no_valid_targets");
    expect(f?.status === "no_valid_targets" && f.reason).toContain("total 90%");
  });

  it("the desk's own rounding of a complete model is allowed (99.95 to 100.05)", () => {
    household({ equity: 60.03, fixed_income: 35, cash: 5 });
    expect(follows(W(60, 35, 5))?.status).toBe("checked");
  });

  it("a class held in scope without a target is not a valid target mix (0 is a target)", () => {
    household({ equity: 65, fixed_income: 35 });
    const f = follows(W(60, 35, 5));
    expect(f?.status).toBe("no_valid_targets");
    expect(f?.status === "no_valid_targets" && f.reason).toContain("Cash");
    store(m).setDraftTarget("equity", 65);
    store(m).setDraftTarget("cash", 0);
    expect(follows(W(65, 35, 0))?.status).toBe("checked");
  });

  it("a scope that isn't fully valued can't be measured against the targets", () => {
    household({ equity: 60, fixed_income: 35, cash: 5 }, () =>
      m.useAtlasStore.setState({ holdings: [...store(m).holdings, holding("h_ira_eur", "Fictional Euro Bond Fund", "fixed_income", 10_000, { currency: "EUR" }, IRA)] as never })
    );
    const f = follows(W(60, 35, 5));
    expect(f?.status).toBe("no_valid_targets");
    expect(f?.status === "no_valid_targets" && f.reason).toContain("isn't fully valued");
  });
});

describe("a remaining deviation is explained from what the engines know", () => {
  it("a retained security that can't be sold keeps equities above the target", () => {
    household({ equity: 60, fixed_income: 35, cash: 5 }, (s) => s.setDiscoveryAnswer("securitiesToRetain", { securities: ["VTI"] }));
    // Claude can't sell VTI in either account, so it sells only part of the international fund.
    const groups = [{ title: "Account 1: trim the international fund", rationale: "Funded by the sale.", legs: [{ holdingId: VXUS, change: "reduce" as const, amount: 100_000 }, { holdingId: AGG, change: "increase" as const, amount: 100_000 }] }];
    const f = follows(W(60, 35, 5), { groups });
    if (!f || f.status !== "checked") throw new Error(JSON.stringify(f));
    expect(f.aligned).toBe(false);
    const equity = f.deviations.find((d) => d.assetClass === "equity")!;
    expect(equity.diffPts).toBeGreaterThan(1);
    // Other equities can still be sold, so the retained fund limits the change but doesn't block it.
    expect(equity.reasons).toContain(
      "Vanguard Total Stock Market ETF is a security the client wants to retain, so it can't fund a sale. Other Equity holdings in scope can still be sold, so this limits the change but doesn't block it."
    );
    expect(equity.reasons.some((r) => r.startsWith("No Equity holding in scope can be sold"))).toBe(false);
  });

  it("when no holding of the class can move, the class is blocked and each holding's reason is listed as it is", () => {
    household({ equity: 60, fixed_income: 35, cash: 5 }, (s) => s.setDiscoveryAnswer("securitiesToRetain", { securities: ["AAPL", "NVDA", "MSFT", "VTI", "VXUS"] }));
    const f = follows(W(60, 35, 5), { groups: [] });
    if (!f || f.status !== "checked") throw new Error(JSON.stringify(f));
    const equity = f.deviations.find((d) => d.assetClass === "equity")!;
    expect(equity.reasons[0]).toBe("No Equity holding in scope can be sold.");
    expect(equity.reasons).toContain("Apple Inc. is a security the client wants to retain, so it can't fund a sale.");
    expect(equity.reasons.some((r) => r.includes("limits the change"))).toBe(false);
  });

  it("a refused group's reason goes only to the classes its legs touch", () => {
    // Cash 10 is a valid target the trades don't reach; the refused groups move equities and bonds, never cash.
    household({ equity: 60, fixed_income: 30, cash: 10 }, (s) => s.setDiscoveryAnswer("restrictedInvestments", { securities: ["AGG"] }));
    const f = follows(W(60, 30, 10));
    if (!f || f.status !== "checked") throw new Error(JSON.stringify(f));
    const cash = f.deviations.find((d) => d.assetClass === "cash")!;
    expect(cash).toBeDefined();
    expect(cash.reasons.some((r) => r.includes("couldn't be used"))).toBe(false);
    const equity = f.deviations.find((d) => d.assetClass === "equity")!;
    expect(equity.reasons.filter((r) => r.includes("couldn't be used"))).toHaveLength(2);
    expect(f.refusedGroups.map((g) => g.index)).toEqual([1, 2]);
  });

  it("a group the engines refused is named with its reason", () => {
    household({ equity: 60, fixed_income: 35, cash: 5 }, (s) => s.setDiscoveryAnswer("restrictedInvestments", { securities: ["AGG"] }));
    const f = follows(W(60, 35, 5));
    if (!f || f.status !== "checked") throw new Error(JSON.stringify(f));
    expect(f.aligned).toBe(false);
    const fixed = f.deviations.find((d) => d.assetClass === "fixed_income")!;
    expect(fixed.diffPts).toBeLessThan(-1);
    expect(fixed.reasons.some((r) => r.startsWith('"Account 1: move equities into the bond fund" couldn\'t be used:') && r.includes("restricted investment"))).toBe(true);
    // The municipal bond can still be bought, so the restricted fund is a contributing factor, not a block.
    expect(fixed.reasons).toContain(
      "iShares Core U.S. Aggregate Bond ETF is a restricted investment for this client, so it can't be bought. Other Fixed Income holdings in scope can still be bought, so this limits the change but doesn't block it."
    );
    expect(f.aligned).toBe(false);
  });

  it("Claude's departure from the targets carries its client_basis", () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const groups = [{ title: "Account 1: move more into bonds", rationale: "Funded by the sales.", legs: [{ holdingId: VTI, change: "reduce" as const, amount: 567_625 }, { holdingId: VXUS, change: "reduce" as const, amount: 167_180 }, { holdingId: AGG, change: "increase" as const, amount: 734_805 }] }, RUN_GROUPS[1]];
    const f = follows(W(55, 40, 5), { groups });
    if (!f || f.status !== "checked") throw new Error(JSON.stringify(f));
    expect(f.claudeWeightsDifferFromTargets).toBe(true);
    expect(f.unexplainedDeparture).toBe(false);
    expect(f.aligned).toBe(false);
    const equity = f.deviations.find((d) => d.assetClass === "equity")!;
    expect(equity.reasons[0]).toBe("Claude proposed 55.0% instead of your 60.0% target. Its client basis: Willingness to accept losses: Moderate willingness to accept losses supports less equity than the targets.");
  });

  it("a departure with no client_basis is shown as unexplained, not refused", () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const f = follows(W(55, 40, 5), { basis: [] });
    if (!f || f.status !== "checked") throw new Error(JSON.stringify(f));
    expect(f.claudeWeightsDifferFromTargets).toBe(true);
    expect(f.unexplainedDeparture).toBe(true);
  });

  it("weights equal to the targets at one decimal are not a departure", () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const f = follows(W(60.04, 34.96, 5));
    expect(f?.status === "checked" && f.claudeWeightsDifferFromTargets).toBe(false);
  });
});

describe("aligned only for a complete, executable decision", () => {
  it("a decision Claude marked incomplete is exploratory: never aligned, even within the tolerance", () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const f = follows(W(60, 35, 5), { exploratory: { claude: "The IRA's beneficiary isn't recorded.", stratovell: [] } });
    if (!f || f.status !== "checked") throw new Error(JSON.stringify(f));
    expect(f.allClassesWithinTolerance).toBe(true);
    expect(f.aligned).toBe(false);
    expect(f.exploratory).toBe("Exploratory: it can't be described as aligned until the facts are complete (Claude marked it incomplete: The IRA's beneficiary isn't recorded.).");
  });

  it("a group Stratovell couldn't evaluate makes it exploratory", () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const f = follows(W(60, 35, 5), { exploratory: { claude: null, stratovell: ['"Account 2": Holding 11\'s value isn\'t confirmed by the advisor yet.'] } });
    if (!f || f.status !== "checked") throw new Error(JSON.stringify(f));
    expect(f.aligned).toBe(false);
    expect(f.exploratory).toContain("Stratovell couldn't evaluate \"Account 2\"");
  });

  it("a refused group is listed and the decision isn't aligned, though the rest lands within the tolerance", () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const across = { title: "Across accounts", rationale: "Sale in one account, purchase in the other.", legs: [{ holdingId: "h_okafor_aapl", change: "reduce" as const, amount: 1_000 }, { holdingId: IRA_AGG, change: "increase" as const, amount: 1_000 }] };
    const f = follows(W(60, 35, 5), { groups: [...RUN_GROUPS, across] });
    if (!f || f.status !== "checked") throw new Error(JSON.stringify(f));
    expect(f.allClassesWithinTolerance).toBe(true);
    expect(f.deviations).toEqual([]);
    expect(f.refusedGroups).toEqual([{ index: 3, title: "Across accounts", problem: expect.stringContaining("one account") }]);
    expect(f.aligned).toBe(false);
  });

  it("a candidate purchase still waiting for the advisor's review keeps it from being aligned", () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const inp = inputs(m);
    const candidate = m.candidateRecommendation(inp, { candidate: { origin: "described", description: "A short-term Treasury fund", suggested: { assetClass: "fixed_income" } }, accountId: OKAFOR_ACC, name: "A short-term Treasury fund", change: "increase", amount: 1_000 }, "rec_test_candidate", T0.toISOString());
    const legs = [...built().flatMap((g) => g.recs), candidate];
    const f = m.followsTargets(inp, { proposedWeights: W(60, 35, 5), clientBasis: BASIS, groups: built().map(({ title, problem, legs }) => ({ title, problem, legs })) }, legs);
    if (!f || f.status !== "checked") throw new Error(JSON.stringify(f));
    expect(f.pendingCandidates).toEqual(["A short-term Treasury fund"]);
    expect(f.aligned).toBe(false);
  });
});

describe("through the real agent loop (a scripted stand-in for Claude, no provider call)", () => {
  const READ = { tools: [{ name: "get_portfolio_overview", input: {} }, { name: "get_scope_overview", input: {} }, { name: "get_client_evidence", input: {} }] };
  const PROPOSE = {
    outcome: "propose_changes",
    headline: "Follow the advisor's 60 / 35 / 5 targets",
    rationale: "The reviewed brief doesn't contradict the advisor's target mix.",
    client_basis: [{ question: "objectives", supports: "Long-term growth with a moderate loss tolerance fits the target mix." }],
    proposed_weights: [
      { asset_class: "equity", pct: 60 },
      { asset_class: "fixed_income", pct: 35 },
      { asset_class: "cash", pct: 5 },
    ],
    alternative: { summary: "Keep more equity; not chosen because the targets reflect the reviewed brief." },
    groups: RUN_GROUPS.map((g) => ({ title: g.title, rationale: g.rationale, legs: g.legs.map((l) => ({ holding_id: l.holdingId, change: l.change, amount: l.amount })), evidence: ["client.objectives"] })),
  };
  /** The tool results the stand-in received, by tool name. */
  async function run(extra: Record<string, unknown> = {}) {
    const seen = new Map<string, unknown>();
    const names = new Map<string, string>();
    const read = (messages: unknown) => {
      for (const msg of messages as { role: string; content: unknown }[]) {
        if (!Array.isArray(msg.content)) continue;
        for (const b of msg.content as { type: string; id?: string; name?: string; tool_use_id?: string; content?: unknown }[]) {
          if (b.type === "tool_use") names.set(b.id!, b.name!);
          if (b.type === "tool_result") {
            const text = typeof b.content === "string" ? b.content : (b.content as { text?: string }[]).map((x) => x.text ?? "").join("");
            try {
              seen.set(names.get(b.tool_use_id!)!, JSON.parse(text));
            } catch {
              seen.set(names.get(b.tool_use_id!)!, text);
            }
          }
        }
      }
    };
    const r = await runScripted(
      m,
      scripted(m, [
        () => READ,
        (prev) => (read(prev), { tools: [{ name: "propose_allocation", input: { ...PROPOSE, ...extra } }] }),
        (prev) => (read(prev), { text: "Decision returned." }),
      ])
    );
    return { r, seen };
  }

  it("the scope overview says the recorded targets are a valid target mix; the decision result compares them with the engines' result", async () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const { r, seen } = await run();
    const scope = seen.get("get_scope_overview") as { targets_note: string };
    expect(scope.targets_note).toContain("valid recorded target mix");
    const result = seen.get("propose_allocation") as { follows_targets: Record<string, unknown> };
    expect(result.follows_targets).toEqual({
      status: "aligned",
      tolerance_pts: 1,
      all_classes_within_tolerance: true,
      refused_groups: [],
      not_aligned_because: [],
      classes: [
        { asset_class: "equity", target_pct: 60, result_pct: 59.8, diff_pts: -0.2, within_tolerance: true },
        { asset_class: "fixed_income", target_pct: 35, result_pct: 35.4, diff_pts: 0.4, within_tolerance: true },
        { asset_class: "cash", target_pct: 5, result_pct: 4.8, diff_pts: -0.2, within_tolerance: true },
      ],
      your_weights_differ_from_targets: false,
      note: expect.stringContaining("within 1 percentage point"),
    });
    // Derived when read, never stored: the decision the advisor reviews keeps its earlier shape, and the comparison is
    // read from it (an AllocationRunView is a TargetDecision) with the engines on the workspace.
    expect(r.allocation && "followsTargets" in r.allocation).toBe(false);
    expect(r.provider?.promptVersion).toContain("allocation-task-2026-12-16");
    const legs = r.drafts.filter((d) => r.allocation.groups.some((g) => g.legIds.includes(d.id)));
    expect(legs).toHaveLength(6);
    const read = m.followsTargets(inputs(m), r.allocation, legs);
    if (!read || read.status !== "checked") throw new Error(JSON.stringify(read));
    expect(read.aligned).toBe(true);
    expect(read.perClass.map((c) => Number(c.proposedPct.toFixed(1)))).toEqual([59.8, 35.4, 4.8]);
  });

  it("without valid targets the scope overview and the decision result say the weights are Claude's judgment", async () => {
    household({ equity: 60, fixed_income: 25, cash: 5 });
    const { seen } = await run();
    const scope = seen.get("get_scope_overview") as { targets_note: string };
    expect(scope.targets_note).toContain("aren't a valid recorded target mix");
    expect(scope.targets_note).toContain("the weights are your judgment");
    const result = seen.get("propose_allocation") as { follows_targets: Record<string, unknown> };
    expect(result.follows_targets).toEqual({ status: "no_valid_targets", reason: expect.stringContaining("total 90%") });
  });

  it("a decision Claude marks incomplete is reported as exploratory, never aligned, and the stored decision reads the same", async () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const { r, seen } = await run({ incomplete: { reason: "The IRA's beneficiary isn't recorded." } });
    const ft = (seen.get("propose_allocation") as { follows_targets: Record<string, unknown> }).follows_targets;
    expect(ft).toMatchObject({ status: "exploratory", all_classes_within_tolerance: true, not_aligned_because: ["exploratory"] });
    // Claude's own words are never echoed back.
    expect(JSON.stringify(ft)).not.toContain("beneficiary");
    const legs = r.drafts.filter((d) => r.allocation.groups.some((g) => g.legIds.includes(d.id)));
    const read = m.followsTargets(inputs(m), r.allocation, legs);
    expect(read?.status === "checked" && read.aligned).toBe(false);
    expect(read?.status === "checked" && read.exploratory).toContain("The IRA's beneficiary isn't recorded.");
  });

  it("one group Stratovell can't evaluate (a value the advisor hasn't confirmed) is reported as exploratory", async () => {
    household({ equity: 60, fixed_income: 35, cash: 5 }, () =>
      m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.id === IRA_AGG ? { ...h, advisorVerification: "unverified" } : h)) as never })
    );
    const { r, seen } = await run();
    expect(r.allocation.exploratory?.stratovell).toHaveLength(1);
    const ft = (seen.get("propose_allocation") as { follows_targets: { status: string; not_aligned_because: string[] } }).follows_targets;
    expect(ft.status).toBe("exploratory");
    expect(ft.not_aligned_because).toContain("exploratory");
  });

  it("a refused group is named by number, and the decision isn't aligned though the rest is within the tolerance", async () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const across = { title: "Across accounts", rationale: "Sale in one account, purchase in the other.", legs: [{ holding_id: "h_okafor_aapl", change: "reduce", amount: 1_000 }, { holding_id: IRA_AGG, change: "increase", amount: 1_000 }], evidence: ["client.objectives"] };
    const { seen } = await run({ groups: [...PROPOSE.groups, across] });
    const ft = (seen.get("propose_allocation") as { follows_targets: Record<string, unknown> }).follows_targets;
    expect(ft).toMatchObject({ status: "not_aligned", all_classes_within_tolerance: true, refused_groups: [3], not_aligned_because: ["refused_groups"] });
    expect(JSON.stringify(ft)).not.toContain("Across accounts");
  });

  // Final usability task 3, Codex round 1: the alignment check reads the client's restrictions now, with the approval
  // guard's own check (approvalRestriction), so a decision whose purchase is refused today is never "aligned".
  it("a restriction recorded after the decision (the card still mounted, another tab): not aligned, and says which purchase is refused", async () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const { r } = await run();
    const legs = r.drafts.filter((d) => r.allocation.groups.some((g) => g.legIds.includes(d.id)));
    const before = m.followsTargets(inputs(m), r.allocation, legs, { classifications: store(m).classifications });
    expect(before?.status === "checked" && before.aligned).toBe(true);
    store(m).setDiscoveryAnswer("restrictedInvestments", { securities: ["iShares Core U.S. Aggregate Bond ETF"] });
    store(m).reviewDiscoveryAnswers(["restrictedInvestments"]);
    const read = m.followsTargets(inputs(m), r.allocation, legs, { classifications: store(m).classifications });
    if (!read || read.status !== "checked") throw new Error(JSON.stringify(read));
    expect(read.allClassesWithinTolerance).toBe(true);
    expect(read.aligned).toBe(false);
    const refused = "iShares Core U.S. Aggregate Bond ETF is a restricted investment for this client, so it can't be bought.";
    expect(read.restrictedPurchases).toEqual([refused]);
    // The same words the approval guard refuses each leg with.
    const ws = { ...store(m), holdings: inputs(m).holdings };
    expect([...new Set(legs.map((l) => m.approvalRestriction(l, { ...ws, recommendations: [...ws.recommendations, ...legs] })))]).toEqual([refused]);
  });

  it("a restricted category the decision's purchases fall in: the tool result isn't aligned either (code only)", async () => {
    household({ equity: 60, fixed_income: 35, cash: 5 }, (s) => {
      s.setDiscoveryAnswer("restrictedInvestments", { securities: [], categories: [{ kind: "asset_class", value: "fixed_income", label: "Bonds", appliesTo: "new_purchases" }] as never });
      s.reviewDiscoveryAnswers(["restrictedInvestments"]);
    });
    const { r, seen } = await run();
    const ft = (seen.get("propose_allocation") as { follows_targets: { status: string; not_aligned_because: string[] } }).follows_targets;
    expect(ft.status).toBe("not_aligned");
    expect(ft.not_aligned_because).toContain("restricted_purchases");
    expect(JSON.stringify(ft)).not.toContain("Bonds");
    const legs = r.drafts.filter((d) => r.allocation.groups.some((g) => g.legIds.includes(d.id)));
    const read = m.followsTargets(inputs(m), r.allocation, legs, { classifications: store(m).classifications });
    expect(read?.status === "checked" && read.aligned).toBe(false);
  });
});
