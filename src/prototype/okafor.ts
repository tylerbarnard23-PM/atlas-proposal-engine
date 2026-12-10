import type { Account, AdvisorProfile, ClientProfile, Holding } from "@/domain/types";

// Redesign prototype (/prototype): the fictional Okafor household. Every name, custodian, account number and figure is
// invented. Nothing here is read from or written to an advisor's saved workspace.

export const STATEMENT_DAY = "2026-11-30";
const CREATED = "2026-12-01T15:00:00.000Z";

export const JOINT = "acc_p_okafor_joint";
export const IRA = "acc_p_okafor_ira";

export interface StatementFile {
  id: string;
  fileName: string;
  accountId: string;
  pages: number;
  /** The total the statement prints for the account. */
  printedTotal: number;
}

export const STATEMENTS: StatementFile[] = [
  { id: "doc_joint", fileName: "Harborview-Joint-Brokerage-Nov-2026.pdf", accountId: JOINT, pages: 6, printedTotal: 3_454_135 },
  { id: "doc_ira", fileName: "Harborview-Rollover-IRA-Nov-2026.pdf", accountId: IRA, pages: 4, printedTotal: 523_020 },
];

export const ADVISOR: AdvisorProfile = {
  id: "adv_p_reyes",
  name: "Elena Reyes",
  email: "elena.reyes@northfield.example",
  firmName: "Northfield Wealth Partners (fictional)",
};

export function okaforClient(): ClientProfile {
  return {
    id: "cli_p_okafor",
    fullName: "Daniel & Priya Okafor",
    householdName: "Okafor Household",
    countryOfResidence: "US",
    taxResidency: "US",
    reportingCountry: "US",
    baseCurrency: "USD",
    proposalOutputCurrency: "USD",
    locale: "en-US",
    riskTolerance: "moderate",
    investmentObjective: "",
    timeHorizonYears: 15,
    liquidityNeeds: "moderate",
    incomeNeeds: "none",
    taxSensitivity: "high",
  };
}

export function okaforAccounts(): Account[] {
  const base = { baseCurrency: "USD", country: "US", asOf: STATEMENT_DAY, institution: "Harborview Securities (fictional)", createdAt: CREATED, updatedAt: CREATED } as const;
  return [
    { ...base, id: JOINT, name: "Joint Brokerage", type: "brokerage", accountNumberMasked: "•••• 4417", registration: "Joint tenants" },
    { ...base, id: IRA, name: "Rollover IRA", type: "ira_traditional", accountNumberMasked: "•••• 8820", registration: "Priya Okafor" },
  ];
}

export interface Line {
  id: string;
  accountId: string;
  name: string;
  ticker: string | null;
  cls: Holding["assetClass"];
  value: number;
  quantity?: number;
  /** As printed; null when the statement prints none ("N/A"). */
  costBasis: number | null;
  page: number;
}

export const LINES: Line[] = [
  { id: "h_p_aapl", accountId: JOINT, name: "Apple Inc.", ticker: "AAPL", cls: "equity", value: 879_320, quantity: 3_740, costBasis: null, page: 2 },
  { id: "h_p_nvda", accountId: JOINT, name: "NVIDIA Corporation", ticker: "NVDA", cls: "equity", value: 741_780, quantity: 4_100, costBasis: null, page: 2 },
  { id: "h_p_msft", accountId: JOINT, name: "Microsoft Corporation", ticker: "MSFT", cls: "equity", value: 655_480, quantity: 1_420, costBasis: null, page: 2 },
  { id: "h_p_vti", accountId: JOINT, name: "Vanguard Total Stock Market ETF", ticker: "VTI", cls: "equity", value: 567_625, quantity: 1_850, costBasis: 401_200, page: 3 },
  { id: "h_p_vxus", accountId: JOINT, name: "Vanguard Total Intl Stock ETF", ticker: "VXUS", cls: "equity", value: 167_180, quantity: 2_560, costBasis: 149_900, page: 3 },
  { id: "h_p_agg", accountId: JOINT, name: "iShares Core U.S. Aggregate Bond ETF", ticker: "AGG", cls: "fixed_income", value: 148_650, quantity: 1_500, costBasis: 152_300, page: 3 },
  { id: "h_p_nygo", accountId: JOINT, name: "NY State GO 3.5% 2032", ticker: null, cls: "fixed_income", value: 197_700, costBasis: 200_000, page: 4 },
  { id: "h_p_cash", accountId: JOINT, name: "Cash & Money Market", ticker: null, cls: "cash", value: 96_400, costBasis: 96_400, page: 4 },
  { id: "h_p_vfiax", accountId: IRA, name: "Vanguard 500 Index Admiral", ticker: "VFIAX", cls: "equity", value: 284_300, costBasis: null, page: 2 },
  { id: "h_p_vtmgx", accountId: IRA, name: "Vanguard Developed Markets Index Admiral", ticker: "VTMGX", cls: "equity", value: 121_880, costBasis: null, page: 2 },
  { id: "h_p_vbtlx", accountId: IRA, name: "Vanguard Total Bond Market Index Admiral", ticker: "VBTLX", cls: "fixed_income", value: 96_200, costBasis: null, page: 2 },
  { id: "h_p_vmfxx", accountId: IRA, name: "Vanguard Federal Money Market", ticker: "VMFXX", cls: "cash", value: 18_120, costBasis: null, page: 3 },
];

/** The IRA statement prints 523,020 but its lines add to 520,500: a pending dividend sits outside the position list. */
export const DISCREPANCY = { accountId: IRA, docId: "doc_ira", amount: 2_520, page: 3, printed: "Pending dividend credit (settles 2 Dec 2026)" } as const;
export const PENDING_LINE_ID = "h_p_pending";

export function holdingOf(l: Line): Holding {
  return {
    id: l.id,
    accountId: l.accountId,
    assetName: l.name,
    assetClass: l.cls,
    assetType: l.cls === "cash" ? "cash" : l.ticker && l.ticker.length > 4 ? "mutual_fund" : l.cls === "fixed_income" && !l.ticker ? "bond" : l.name.includes("ETF") ? "etf" : "equity",
    currency: "USD",
    country: "US",
    ...(l.ticker ? { identifier: { type: "ticker", value: l.ticker } } : {}),
    ...(l.quantity ? { quantity: l.quantity, price: Math.round((l.value / l.quantity) * 100) / 100 } : {}),
    nativeMarketValue: l.value,
    ...(l.costBasis != null ? { costBasis: l.costBasis } : {}),
    valuationDate: STATEMENT_DAY,
    valuationSource: { kind: "statement", asOf: STATEMENT_DAY, confidence: "high", note: `Read from the fictional statement, page ${l.page}` },
    quoteType: "manual",
    priceFreshness: "manual",
    liquidity: l.cls === "cash" ? "cash" : "daily",
    advisorVerification: "unverified",
    dataQuality: [],
    createdAt: CREATED,
    updatedAt: CREATED,
  } as Holding;
}

export function pendingDividendHolding(): Holding {
  return {
    ...holdingOf({ id: PENDING_LINE_ID, accountId: IRA, name: "Pending dividend credit", ticker: null, cls: "cash", value: DISCREPANCY.amount, costBasis: DISCREPANCY.amount, page: DISCREPANCY.page }),
    advisorVerification: "advisor_reviewed",
  };
}

/** Other fictional households on the advisor's desk, for the returning-advisor home. Display only. */
export const OTHER_ENGAGEMENTS = [
  { id: "chen", household: "Chen Household", stage: "Portfolio", status: "Statements uploaded", updated: "2026-12-08", value: 1_284_500 },
  { id: "albright", household: "Albright Family Trust", stage: "Deliver", status: "Delivered", updated: "2026-11-21", value: 6_912_000 },
] as const;
