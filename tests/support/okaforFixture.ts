import { account, holding, store, type M } from "./allocationFixture";
import { answerRequiredDiscovery } from "./requiredDiscovery";

// Advisor UX phase 1: the fictional Okafor engagement from the owner's live test on 4 December 2026, as Stratovell held
// it after its PDF import: one joint brokerage account and the eight holdings read from its 30 November 2026 statement
// (price type "manual", valuation source the statement), with no cost basis and no tax treatment recorded. Fictional
// data only: the names, custodian and figures are invented.

export const OKAFOR_ACC = "acc_okafor_joint";
export const STATEMENT_DAY = "2026-11-30";
/** The statement's holdings, in its order (the share labels them Holding 1…8 in this order). */
export const OKAFOR_HOLDINGS = [
  { id: "h_okafor_aapl", name: "Apple Inc.", cls: "equity", value: 879_320, ticker: "AAPL" },
  { id: "h_okafor_nvda", name: "NVIDIA Corporation", cls: "equity", value: 741_780, ticker: "NVDA" },
  { id: "h_okafor_msft", name: "Microsoft Corporation", cls: "equity", value: 655_480, ticker: "MSFT" },
  { id: "h_okafor_vti", name: "Vanguard Total Stock Market ETF", cls: "equity", value: 567_625, ticker: "VTI" },
  { id: "h_okafor_vxus", name: "Vanguard Total Intl Stock ETF", cls: "equity", value: 167_180, ticker: "VXUS" },
  { id: "h_okafor_agg", name: "iShares Core U.S. Aggregate Bond ETF", cls: "fixed_income", value: 148_650, ticker: "AGG" },
  { id: "h_okafor_nygo", name: "NY State General Obligation 3.5% 2032", cls: "fixed_income", value: 197_700, ticker: null },
  { id: "h_okafor_cash", name: "Cash & Money Market", cls: "cash", value: 96_400, ticker: null },
] as const;
export const [AAPL, NVDA, MSFT, VTI] = OKAFOR_HOLDINGS.map((h) => h.id);
export const CASH_ID = "h_okafor_cash";

/** The Okafor engagement in the store, its brief reviewed, its scope the one account. `edit` runs before the review. */
export function okafor(m: M, edit?: (s: ReturnType<typeof store>) => void) {
  store(m).startNewClient();
  m.useAtlasStore.setState({
    client: { ...store(m).client, fullName: "Daniel & Priya Okafor (fictional)", householdName: "Okafor Household", proposalOutputCurrency: "USD", baseCurrency: "USD" },
    accounts: [{ ...account(OKAFOR_ACC, "Okafor Joint Brokerage"), institution: "Harborview Sample Custody", accountNumberMasked: "•••• 4417" }] as never,
    holdings: OKAFOR_HOLDINGS.map((h) =>
      holding(
        h.id,
        h.name,
        h.cls,
        h.value,
        {
          valuationDate: STATEMENT_DAY,
          valuationSource: { kind: "statement", asOf: STATEMENT_DAY, confidence: "high", note: "From the fictional Okafor statement" },
          quoteType: "manual",
          ...(h.ticker ? { identifier: { type: "ticker", value: h.ticker } } : {}),
        },
        OKAFOR_ACC
      )
    ) as never,
    recommendations: [],
    fxRates: [],
  });
  store(m).setDraftScope([OKAFOR_ACC]);
  const s = store(m);
  s.setDiscoveryAnswer("objectives", { primary: "grow_wealth", secondary: [] });
  s.setDiscoveryAnswer("timeHorizon", { years: 15 });
  s.setDiscoveryAnswer("liquidity", { need: "none" });
  s.setDiscoveryAnswer("income", { need: "none" });
  s.setDiscoveryAnswer("lossWillingness", { level: "moderate" });
  s.setDiscoveryAnswer("lossAbility", { level: "high" });
  s.setDiscoveryAnswer("taxSensitivity", { level: "high" });
  s.setDiscoveryAnswer("securitiesToRetain", { securities: [] });
  s.setDiscoveryAnswer("restrictedInvestments", { securities: [] });
  s.setDiscoveryAnswer("otherConstraints", { text: "" });
  answerRequiredDiscovery(s);
  edit?.(store(m));
  store(m).recordDiscoveryReview();
}

/** Claude's question from the owner's live test, word for word. */
export const LIVE_QUESTION = "Is Account 1 taxable or tax-deferred, and roughly what is the cost basis (or unrealized gain) on Holdings 1–4?";
