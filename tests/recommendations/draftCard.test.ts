import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { holding, load, runScripted, scripted, store, textOf, type M, type Prepared } from "../support/allocationFixture";
import { OKAFOR_ACC, VTI, okafor } from "../support/okaforFixture";

// Final usability task 3 (docs/roadmap/FINAL_USABILITY.md): Claude's draft card leads with a plain summary (the
// decision, the advisor's targets beside the engines' calculated mix, one line per group with its amounts), keeps the
// evidence, working paper and citations behind "Show working", and has one primary action, "Add to proposal". The
// fictional Okafor brokerage and IRA with desk targets 60 / 35 / 5 and the run's six trades (scripted stand-in, no call).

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
const STATEMENT = { valuationDate: "2026-11-30", valuationSource: { kind: "statement", asOf: "2026-11-30", confidence: "high", note: "From the fictional Okafor IRA statement" } };
function household(targets: Record<string, number>) {
  okafor(m, (s) => {
    m.useAtlasStore.setState({
      accounts: [...s.accounts, { id: IRA, name: "Okafor Rollover IRA", type: "ira", baseCurrency: "USD", country: "US", asOf: "2026-11-30", createdAt: "2026-10-01T12:00:00Z", updatedAt: "2026-10-01T12:00:00Z" }] as never,
      holdings: [
        ...s.holdings,
        holding("h_ira_vti", "Vanguard Total Stock Market ETF", "equity", 272_460, { ...STATEMENT, identifier: { type: "ticker", value: "VTI" } }, IRA),
        holding("h_ira_vxus", "Vanguard Total Intl Stock ETF", "equity", 96_450, { ...STATEMENT, identifier: { type: "ticker", value: "VXUS" } }, IRA),
        holding("h_ira_agg", "iShares Core U.S. Aggregate Bond ETF", "fixed_income", 99_100, { ...STATEMENT, identifier: { type: "ticker", value: "AGG" } }, IRA),
        holding("h_ira_cash", "Cash & Money Market", "cash", 96_990, STATEMENT, IRA),
      ] as never,
    });
  });
  store(m).setDraftScope([OKAFOR_ACC, IRA]);
  for (const [c, pct] of Object.entries(targets)) store(m).setDraftTarget(c as never, pct);
}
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
  groups: [
    {
      title: "Account 1: move equities into the bond fund",
      rationale: "Funded by the group's own sales.",
      legs: [
        { holding_id: VTI, change: "reduce", amount: 567_625 },
        { holding_id: "h_okafor_vxus", change: "reduce", amount: 41_250 },
        { holding_id: "h_okafor_agg", change: "increase", amount: 608_875 },
      ],
      evidence: ["client.objectives"],
    },
    {
      title: "Account 2: move equities into the bond fund",
      rationale: "Funded by the group's own sales and existing cash.",
      legs: [
        { holding_id: "h_ira_vti", change: "reduce", amount: 272_460 },
        { holding_id: "h_ira_vxus", change: "reduce", amount: 96_450 },
        { holding_id: "h_ira_agg", change: "increase", amount: 369_872 },
      ],
      evidence: ["client.objectives"],
    },
  ],
};
const READ = { tools: [{ name: "get_portfolio_overview", input: {} }, { name: "get_scope_overview", input: {} }, { name: "get_client_evidence", input: {} }] };
async function decide(extra: Record<string, unknown> = {}): Promise<Prepared> {
  return runScripted(m, scripted(m, [() => READ, () => ({ tools: [{ name: "propose_allocation", input: { ...PROPOSE, ...extra } }] }), () => ({ text: "Decision returned." })]));
}
async function card(r: Prepared) {
  const { AllocationProposal } = await import("@/components/copilot/AllocationProposal");
  return m.renderToStaticMarkup(React.createElement(AllocationProposal, { result: r, stale: false, existing: new Set<string>(), addedHere: new Set<string>(), onAdd: () => {}, onDiscard: () => {}, note: null }));
}
/** The markup before "Show working" (the summary the advisor reads first). */
const summary = (html: string) => html.slice(0, html.indexOf('data-testid="show-working"'));

describe("the plain summary on top", () => {
  it("aligned: 'Follows your targets' with target and calculated mix, and one plain line per group with its amounts", async () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const r = await decide();
    const html = await card(r);
    const top = textOf(summary(html));
    expect(top).toMatch(/Follows your targets/);
    expect(top).toMatch(/60 \/ 35 \/ 5 → 59\.8 \/ 35\.4 \/ 4\.8/);
    expect(top).toMatch(/Okafor Joint Brokerage: sell \$567,625(\.00)? of Vanguard Total Stock Market ETF and \$41,250(\.00)? of Vanguard Total Intl Stock ETF; buy \$608,875(\.00)? of iShares Core U\.S\. Aggregate Bond ETF/);
    expect(top).toMatch(/Okafor Rollover IRA: sell/);
    // Evidence, the working paper and the citations stay reachable, behind Show working.
    expect(html).toMatch(/<details[^>]*data-testid="show-working"/);
    const working = html.slice(html.indexOf('data-testid="show-working"'));
    expect(working).toContain('data-testid="group-paper"');
    expect(working).toContain('data-testid="allocation-mix"');
    expect(working).toContain('data-testid="allocation-selection"');
    // One primary action.
    const add = [...html.matchAll(/data-testid="allocation-add"[^>]*>([\s\S]*?)<\/button>/g)];
    expect(add).toHaveLength(1);
    expect(textOf(add[0][1])).toMatch(/^\s*Add to proposal\s*$/);
  });

  it("targets not totalling 100: no 'aligned' wording; says the targets aren't valid and why", async () => {
    household({ equity: 60, fixed_income: 25, cash: 5 });
    const r = await decide();
    const top = textOf(summary(await card(r)));
    expect(top).not.toMatch(/Follows your targets|aligned/i);
    expect(top).toMatch(/Your targets aren't a valid target mix: The targets total 90%, not 100%\./);
  });

  it("off target: target against calculated per class and the reasons, never 'Follows your targets'", async () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const r = await decide({ groups: [PROPOSE.groups[0]] });
    const top = textOf(summary(await card(r)));
    expect(top).not.toMatch(/Follows your targets/);
    expect(top).toMatch(/Doesn't reach your targets/);
    expect(top).toMatch(/Equity: target 60\.0%, calculated \d+\.\d%/);
  });

  it("exploratory: said plainly, never 'Follows your targets'", async () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const r = await decide({ incomplete: { reason: "The IRA's beneficiary isn't recorded." } });
    const top = textOf(summary(await card(r)));
    expect(top).not.toMatch(/Follows your targets/);
    expect(top).toMatch(/Exploratory/);
  });
});

describe("fix round 1: the summary measures what Add to proposal adds", () => {
  it("a group left out of the selection (here: blocked by a restriction added after the decision) removes 'Follows your targets'", async () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const r = await decide();
    expect(textOf(summary(await card(r)))).toMatch(/Follows your targets/);
    // The client now restricts the bond fund both groups buy: neither group can be selected, so only the strategy is added.
    store(m).setDiscoveryAnswer("restrictedInvestments", { securities: ["iShares Core U.S. Aggregate Bond ETF"] });
    store(m).recordDiscoveryReview();
    const html = await card(r);
    expect(textOf(html)).toMatch(/Adds the strategy only \(no trades\)/);
    const top = textOf(summary(html));
    expect(top).not.toMatch(/Follows your targets/);
    expect(top).toMatch(/Doesn't reach your targets/);
  });

  it("the not-ready heading uses the engine's tolerance, and the add line names where approval happens", async () => {
    const src = (await import("node:fs")).readFileSync("src/components/copilot/AllocationProposal.tsx", "utf8");
    expect(src).not.toMatch(/Within 1 point/);
    expect(src).not.toMatch(/on the list below/);
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const html = await card(await decide());
    expect(textOf(html)).toMatch(/unapproved\. Approve it on the Recommendations page\./);
  });

  it("amounts on the card in whole units, as in the recommendation list and the Approve version dialog", async () => {
    household({ equity: 60, fixed_income: 35, cash: 5 });
    const text = textOf(await card(await decide()));
    expect(text).toMatch(/sell \$567,625 of Vanguard Total Stock Market ETF/);
    expect(text).not.toMatch(/\$[\d,]+\.\d\d/);
  });
});
