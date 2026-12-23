import type { Recommendation } from "@/domain/types";
import { holding, runScripted, scripted, store, type M, type Prepared } from "./allocationFixture";
import { OKAFOR_ACC, VTI, okafor } from "./okaforFixture";

// The fictional Okafor brokerage and rollover IRA with desk targets 60 / 35 / 5, and Claude's two funded groups (six
// trades) returned through the real agent loop by a scripted stand-in (no provider call). The same household and
// decision as tests/engines/bulkApproval.version.test.ts, shared here for the repeat-proposal tests. Fictional data only.

export const IRA = "acc_okafor_ira";
export const VXUS = "h_okafor_vxus";
export const AGG = "h_okafor_agg";
export const IRA_VTI = "h_ira_vti";
export const IRA_VXUS = "h_ira_vxus";
export const IRA_AGG = "h_ira_agg";
const STATEMENT = { valuationDate: "2026-11-30", valuationSource: { kind: "statement", asOf: "2026-11-30", confidence: "high", note: "From the fictional Okafor IRA statement" } };

export function household(m: M) {
  okafor(m, (s) => {
    m.useAtlasStore.setState({
      accounts: [...s.accounts, { id: IRA, name: "Okafor Rollover IRA", type: "ira_traditional", baseCurrency: "USD", country: "US", asOf: "2026-11-30", createdAt: "2026-10-01T12:00:00Z", updatedAt: "2026-10-01T12:00:00Z" }] as never,
      holdings: [
        ...s.holdings,
        holding(IRA_VTI, "Vanguard Total Stock Market ETF", "equity", 272_460, { ...STATEMENT, identifier: { type: "ticker", value: "VTI" } }, IRA),
        holding(IRA_VXUS, "Vanguard Total Intl Stock ETF", "equity", 96_450, { ...STATEMENT, identifier: { type: "ticker", value: "VXUS" } }, IRA),
        holding(IRA_AGG, "iShares Core U.S. Aggregate Bond ETF", "fixed_income", 99_100, { ...STATEMENT, identifier: { type: "ticker", value: "AGG" } }, IRA),
        holding("h_ira_cash", "Cash & Money Market", "cash", 96_990, STATEMENT, IRA),
      ] as never,
    });
  });
  store(m).setDraftScope([OKAFOR_ACC, IRA]);
  for (const [c, pct] of Object.entries({ equity: 60, fixed_income: 35, cash: 5 })) store(m).setDraftTarget(c as never, pct);
}

export const GROUPS = [
  {
    title: "Account 1: move equities into the bond fund",
    rationale: "Funded by the group's own sales.",
    legs: [
      { holding_id: VTI, change: "reduce", amount: 567_625 },
      { holding_id: VXUS, change: "reduce", amount: 41_250 },
      { holding_id: AGG, change: "increase", amount: 608_875 },
    ],
    evidence: ["client.objectives"],
  },
  {
    title: "Account 2: move equities into the bond fund",
    rationale: "Funded by the group's own sales and existing cash.",
    legs: [
      { holding_id: IRA_VTI, change: "reduce", amount: 272_460 },
      { holding_id: IRA_VXUS, change: "reduce", amount: 96_450 },
      { holding_id: IRA_AGG, change: "increase", amount: 369_872 },
    ],
    evidence: ["client.objectives"],
  },
];
export const READ = { tools: [{ name: "get_portfolio_overview", input: {} }, { name: "get_scope_overview", input: {} }, { name: "get_client_evidence", input: {} }] };
export const PROPOSE = {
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
  groups: GROUPS,
};

/** Claude's decision from the workspace as it is now, through the real agent loop (scripted stand-in). */
export const decide = (m: M) => runScripted(m, scripted(m, [() => READ, () => ({ tools: [{ name: "propose_allocation", input: PROPOSE }] }), () => ({ text: "Decision returned." })]));

/** "Add to proposal" on a returned decision: the strategy record and every trade of its groups. */
export function addToProposal(m: M, r: Prepared): { legs: Recommendation[]; strategy: Recommendation; result: ReturnType<ReturnType<typeof store>["acceptAgentDrafts"]> } {
  const strategy = r.drafts.find((d) => d.id === r.allocation.strategyDraftId)!;
  const legs = r.drafts.filter((d) => r.allocation.groups.some((g) => g.legIds.includes(d.id)));
  return { legs, strategy, result: store(m).acceptAgentDrafts([strategy, ...legs], r.context) };
}
