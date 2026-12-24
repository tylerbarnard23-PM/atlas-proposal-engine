// Atlas Proposal Engine — universal financial domain model.
// This is intentionally exhaustive. Every value in the system traces to a source.

export type CurrencyCode =
  | "USD"
  | "CAD"
  | "GBP"
  | "EUR"
  | "CHF"
  | "JPY"
  | "AUD"
  | "SGD"
  | "HKD"
  | "MXN"
  | string;

export type CountryCode =
  | "US"
  | "CA"
  | "GB"
  | "DE"
  | "FR"
  | "CH"
  | "JP"
  | "AU"
  | "SG"
  | "HK"
  | "MX"
  | string;

export type AssetClass =
  | "equity"
  | "fixed_income"
  | "cash"
  | "commodity"
  | "real_estate"
  | "alternatives"
  | "crypto"
  | "private_equity"
  | "private_credit"
  | "hedge_fund"
  | "venture"
  | "business"
  | "collectible"
  | "insurance"
  | "structured_product"
  | "liability"
  | "custom";

export type SubAssetClass =
  | "us_large_cap"
  | "us_mid_cap"
  | "us_small_cap"
  | "intl_developed"
  | "emerging_markets"
  | "global_equity"
  | "us_treasury"
  | "us_corporate_bond"
  | "us_municipal"
  | "intl_sovereign"
  | "high_yield"
  | "money_market"
  | "cash_equivalents"
  | "gold"
  | "broad_commodity"
  | "direct_real_estate"
  | "reit"
  | "private_equity_fund"
  | "private_credit_fund"
  | "hedge_fund"
  | "venture_capital"
  | "operating_business"
  | "collectible"
  | "btc"
  | "eth"
  | "stablecoin"
  | "crypto_other"
  | "annuity"
  | "life_insurance"
  | "structured_note"
  | "mortgage"
  | "consumer_debt"
  | "business_debt"
  | "custom"
  | "unclassified";

export type AssetType =
  | "stock"
  | "etf"
  | "mutual_fund"
  | "bond"
  | "treasury"
  | "municipal_bond"
  | "corporate_bond"
  | "sovereign_bond"
  | "cd"
  | "cash"
  | "currency"
  | "option"
  | "future"
  | "structured_note"
  | "annuity"
  | "insurance_policy"
  | "crypto"
  | "stablecoin"
  | "commodity"
  | "precious_metal"
  | "real_estate"
  | "reit"
  | "private_equity"
  | "private_credit"
  | "hedge_fund"
  | "venture_investment"
  | "business_equity"
  | "collectible"
  | "loan_receivable"
  | "mortgage_liability"
  | "credit_liability"
  | "custom";

export type IdentifierType =
  | "ticker"
  | "cusip"
  | "isin"
  | "sedol"
  | "figi"
  | "lei"
  | "internal"
  | "wallet_address"
  | "custom"
  | "none";

export interface AssetIdentifier {
  type: IdentifierType;
  value: string;
  exchange?: string;
}

export type AccountType =
  | "brokerage"
  | "ira_traditional"
  | "ira_roth"
  | "401k"
  | "pension"
  | "trust"
  | "joint"
  | "individual"
  | "bank_checking"
  | "bank_savings"
  | "custodial"
  | "corporate"
  | "foundation"
  | "endowment"
  | "insurance_policy_account"
  | "annuity_account"
  | "crypto_wallet"
  | "real_estate_portfolio"
  | "private_equity_account"
  | "private_credit_account"
  | "hedge_fund_account"
  | "business_ownership"
  | "liability_account"
  | "custom";

export type Liquidity = "cash" | "daily" | "weekly" | "monthly" | "quarterly" | "lockup" | "illiquid";

export type AdvisorVerificationStatus =
  | "unverified"
  | "advisor_reviewed"
  | "advisor_approved"
  | "locked_for_proposal"
  | "rejected";

export type QuoteType =
  | "real_time"
  | "delayed"
  | "eod"
  | "reference"
  | "manual"
  | "ocr_extracted"
  | "advisor_entered"
  | "mock";

export type ConfidenceLevel = "high" | "medium" | "low" | "unknown";

export type SourceType =
  | "manual"
  | "csv"
  | "excel"
  | "pdf_text"
  | "pdf_scanned"
  | "image_screenshot"
  | "pasted_text"
  | "ofx_qfx"
  | "api_feed"
  | "custom";

export interface SourceTrace {
  sourceDocumentId?: string;
  sourceType: SourceType;
  page?: number;
  rawText?: string;
  extractionMethod?: string;
  extractionConfidence?: ConfidenceLevel;
  extractedAt?: string;
  extractedFieldName?: string;
}

export interface ValuationSource {
  kind: "statement" | "advisor_entered" | "advisor_override" | "market_data" | "manual_valuation" | "mock";
  providerId?: string;
  providerName?: string;
  asOf?: string;
  confidence?: ConfidenceLevel;
  note?: string;
}

export interface ProposalApprovedValue {
  amount: number;
  currency: CurrencyCode;
  source: ValuationSource;
  lockedAt?: string;
  lockedBy?: string;
}

export interface FxRate {
  base: CurrencyCode;
  quote: CurrencyCode;
  rate: number;
  /** The provider's or entry's own date for the rate (not when it was fetched). */
  asOf: string;
  /** Mock is fallback data, never provider-verified; Manual is advisor-entered. */
  source: "ECB" | "Frankfurter" | "Mock" | "Manual";
  /** When a successful provider refresh returned this rate. */
  refreshedAt?: string;
  /** A refresh ran after this rate was stored and didn't return this pair. */
  notInLastRefresh?: boolean;
}

// The outcome of the last FX refresh attempt (engines/fxPolicy). Pairs are
// canonical keys such as "EUR/USD", whatever orientation the rate is stored in.
export interface FxRefreshRecord {
  at: string;
  ok: boolean;
  provider: string;
  error?: string;
  /** Currencies asked for, besides the base. */
  requested: CurrencyCode[];
  /** Pairs the provider returned and that replaced the stored rate. */
  updated: string[];
  /** Stored pairs the provider didn't return, kept with their own date and source. */
  retained: string[];
  /** Advisor-entered rates, never replaced by a refresh. */
  manualKept: string[];
}

// The advisor's explicit acceptance of stale or unverified rates in use. It
// covers exactly the rates and uses its fingerprint was computed from, and
// lapses at expiresAt (engines/fxPolicy).
export interface FxConfirmation {
  confirmedAt: string;
  expiresAt: string;
  pairs: string[];
  /** UTC calendar date (YYYY-MM-DD) of the oldest covered rate. */
  oldestRateDate: string;
  fingerprint: string;
  reportingCurrency: CurrencyCode;
}

export interface MarketDataResult {
  ok: boolean;
  providerId: string;
  providerName: string;
  identifier: AssetIdentifier;
  price?: number;
  currency?: CurrencyCode;
  asOf?: string;
  quoteType?: QuoteType;
  change?: number;
  changePercent?: number;
  high?: number;
  low?: number;
  open?: number;
  previousClose?: number;
  volume?: number;
  warning?: string;
  isMock?: boolean;
  fetchedAt: string;
  raw?: unknown;
}

export interface MarketDataRequest {
  identifier: AssetIdentifier;
  assetType?: AssetType;
  preferredCurrency?: CurrencyCode;
}

export interface HistoricalDataPoint {
  date: string;
  close: number;
  open?: number;
  high?: number;
  low?: number;
  volume?: number;
}

export interface HistoricalDataResult {
  ok: boolean;
  providerId: string;
  identifier: AssetIdentifier;
  points: HistoricalDataPoint[];
  warning?: string;
}

export interface HistoricalDataRequest {
  identifier: AssetIdentifier;
  range: "1M" | "3M" | "6M" | "1Y" | "3Y" | "5Y" | "MAX";
}

export interface FundamentalsResult {
  ok: boolean;
  providerId: string;
  identifier: AssetIdentifier;
  name?: string;
  sector?: string;
  industry?: string;
  country?: CountryCode;
  marketCap?: number;
  peRatio?: number;
  dividendYield?: number;
  expenseRatio?: number;
  beta?: number;
  asOf?: string;
  warning?: string;
  raw?: unknown;
}

export interface FundamentalsRequest {
  identifier: AssetIdentifier;
}

export interface DataQualityIssue {
  code:
    | "MISSING_IDENTIFIER"
    | "MISSING_ASSET_CLASS"
    | "MISSING_CURRENCY"
    | "MISSING_VALUATION_DATE"
    | "STALE_VALUATION"
    | "MISSING_COST_BASIS"
    | "MISSING_LIQUIDITY"
    | "MISSING_TAX_TREATMENT"
    | "MANUALLY_VALUED"
    | "CUSTOM_REQUIRES_REVIEW"
    | "FX_MISSING_OR_STALE"
    | "SOURCE_NOT_VERIFIED"
    | "LOW_OCR_CONFIDENCE"
    | "STATEMENT_DATE_STALE"
    | "ADVISOR_EDITED_VALUE"
    | "QUANTITY_VALUE_MISMATCH"
    | "MARKET_DATA_UNAVAILABLE"
    | "MARKET_PRICE_STALE"
    | "MOCK_PRICE_USED"
    | "EXTERNAL_PRICE_DIFFERS_MATERIALLY"
    | "ADVISOR_APPROVED_VALUE_MISSING"
    | "DUPLICATE_HOLDING"
    | "LIABILITY_AS_ASSET"
    | "NEGATIVE_VALUE_REVIEW"
    | "DOCUMENT_TOTAL_MISMATCH";
  severity: "info" | "warning" | "critical";
  message: string;
  fieldHint?: string;
}

export interface RiskFlag {
  code: string;
  severity: "info" | "warning" | "critical";
  title: string;
  detail: string;
  relatedHoldingIds?: string[];
  relatedAccountIds?: string[];
}

export interface InsightContextValue {
  label: string;
  value: string;
}

/**
 * A Portfolio check's basis: a built-in Stratovell rule, the figure observed,
 * the rule's threshold (a product default, not a regulatory limit or the
 * client's policy), what it covers and what it can't see.
 */
export interface InsightBasis {
  source: "Built-in Stratovell rule";
  rule: string;
  observed?: string;
  threshold?: string;
  scope: string;
  /** The source valuation date, or the range of dates in the denominator. */
  valuationDates?: string;
  limitations: string[];
}

export interface Insight {
  id: string;
  category:
    | "concentration"
    | "currency"
    | "country"
    | "liquidity"
    | "fees"
    | "income"
    | "risk"
    | "tax"
    | "data_quality"
    | "valuation"
    | "compliance";
  severity: "info" | "warning" | "critical";
  title: string;
  detail: string;
  relatedHoldingIds?: string[];
  relatedAccountIds?: string[];
  context?: InsightContextValue[];
  /** A "Data to complete" item: which holdings are still open and which are done. */
  task?: { kind: DataTaskKind; openIds: string[]; doneIds: string[] };
  /** What the check is based on, written by the same engine pass (Portfolio checks). */
  basis?: InsightBasis;
  generatedAt: string;
}

export type DataTaskKind = "balance_only" | "missing_identifier" | "stale_value" | "missing_fx_rate" | "stale_fx_rate";

export type RecommendationType =
  | "buy"
  | "sell"
  | "hold"
  | "reduce"
  | "increase"
  | "rebalance"
  | "transfer"
  | "consolidate_accounts"
  | "tax_loss_harvest"
  | "improve_asset_location"
  | "currency_hedge"
  | "replace_high_fee_fund"
  | "increase_diversification"
  | "reduce_concentration"
  | "raise_cash"
  | "add_income_strategy"
  | "add_downside_protection"
  | "add_insurance_coverage"
  | "adjust_risk_level"
  | "refinance_liability"
  | "pay_down_debt"
  | "review_private_valuation"
  | "review_source_data"
  | "refresh_market_data"
  | "request_updated_statement"
  | "custom";

export type RecommendationStatus =
  | "draft"
  | "needs_review"
  | "approved"
  | "excluded"
  | "implemented";

/**
 * Where a recommendation came from. "claude": a live Claude run (the models
 * the provider reported and the prompt version). "example": a scripted demo,
 * the deterministic test provider or the prewritten sample, never a model.
 * "unrecorded": arrived without one (an AI draft from an older client).
 * An advisor's edit keeps the kind and records when it was edited.
 */
export interface RecommendationOrigin {
  /**
   * #123 (Codex review of #125): "connector" means returned through Use in Claude to a client registered with Claude's
   * own connector callback. Stratovell can't verify which model, if any, wrote it, so it is never "claude".
   */
  kind: "claude" | "advisor" | "example" | "unrecorded" | "connector";
  /** "test_client": returned through the connector by a client that isn't Claude (a local loopback test client). */
  source?: "scripted_demo" | "test_provider" | "sample_workspace" | "test_client";
  models?: string[];
  promptVersion?: string;
  editedByAdvisorAt?: string;
}

export interface Recommendation {
  id: string;
  title: string;
  type: RecommendationType;
  relatedAccountId?: string;
  relatedHoldingId?: string;
  /** Unused snapshot (only the sample sets it; nothing reads it). Not converted or displayed. */
  currentValue?: number;
  /** Target value for the linked holding, in `currency` (monetary even when actionAmount is a percent). */
  proposedValue?: number;
  /** In `currency` when the unit is "amount"; a share of the holding's value when "percent". */
  actionAmount?: number;
  actionAmountUnit?: "amount" | "percent";
  /**
   * The currency the money amounts are entered in. They're converted into the
   * reporting currency at the workspace's current rates (see
   * engines/recommendationAmounts); the label never changes on its own.
   */
  currency: CurrencyCode;
  /** Set by the v5 migration when an old label differed from the currency the amounts were calculated in. */
  currencyReview?: CurrencyReview;
  rationale: string;
  clientBenefit?: string;
  riskTradeoff?: string;
  taxNote?: string;
  complianceNote?: string;
  implementationStep?: string;
  priority: "low" | "medium" | "high";
  status: RecommendationStatus;
  includeInPdf: boolean;
  approvedByAdvisor: boolean;
  /** Set by an earlier version's rule-check template (removed in PR #110): which check it came from. Kept as history. */
  sourceInsightKey?: string;
  /**
   * Who prepared it (PR #110, Claude-led workflow). Stamped when the record is
   * created: by the server from the run's actual provider for an AI draft,
   * and "advisor" for one the advisor writes. Absent on records from before;
   * see engines/recommendationOrigin for what is shown for those.
   */
  origin?: RecommendationOrigin;
  /** Why the advisor rejected it (status "excluded"). */
  rejectionReason?: string;
  rejectedAt?: string;
  /** D2: a purchase of an investment not currently held (no relatedHoldingId). */
  destination?: ProposedDestination;
  /** D2: one leg of a linked replacement, applied all together or not at all. */
  linked?: { groupId: string; legs: number };
  /** #119: an allocation proposal's strategy record (advisory; its implementation legs are separate recommendations). */
  allocationStrategy?: AllocationStrategy;
  /**
   * UI polish PR 4 (8g): the sentences of Claude's own text in this record (the strategy's title, the rationale, the
   * client-basis reasons) that hold a figure Stratovell couldn't match, exactly as written, stamped by the server when
   * the run returned. Kept as Claude wrote them, never rewritten. Release candidate: the client document (with the
   * wording marker) leaves out any sentence that still states one of their figures, however it was re-punctuated or
   * reworded, until the advisor corrects the figure or confirms its source. The advisor record always prints them with
   * what became of each. Absent: none.
   */
  heldSentences?: string[];
  /**
   * Release candidate: the figures, as written, that the check couldn't match in `heldSentences`, stamped with them.
   * Absent on a record stamped before them: every figure the held sentences state is read as held.
   */
  heldFigures?: string[];
  /** Release candidate: the held figures whose source the advisor deliberately confirmed; they print. Absent: none. */
  confirmedFigures?: string[];
  /**
   * #119: this action implements an allocation proposal (its group, one action or several). Readiness rechecks its
   * eligibility against the facts being issued. Records saved before the marker are recognised from the strategy's
   * groups, or from origin.promptVersion naming the allocation task.
   */
  /** PR 6b: `exploratory` marks a leg of a decision that can't be approved (AllocationStrategy.exploratory). */
  allocationLeg?: { groupId: string; exploratory?: true };
  createdAt: string;
  updatedAt: string;
}

/** One asset class's weight, in percent of the in-scope portfolio. */
export interface ClassWeight {
  assetClass: AssetClass;
  pct: number;
}

/**
 * #119: Stratovell AI's allocation decision for an alternative's scope, kept on
 * an advisory recommendation. The proposed weights are the AI's judgment: not
 * the advisor's own desk targets and not a calculated result. What the
 * approved actions actually achieve always comes from the shared evaluator.
 */
export interface AllocationStrategy {
  /** "propose": change the mix. "maintain": keep the current mix (a justified hold, no trade). */
  outcome: "propose" | "maintain";
  /** The AI's proposed weights (every class in scope, total 100, cash included). */
  proposedWeights: ClassWeight[];
  /** The in-scope weights the engine reported when it was proposed. */
  currentWeights: ClassWeight[];
  /** The client-brief questions the rationale relies on. */
  objectiveRefs: CoreDiscoveryQuestionId[];
  /** What the client said (the recorded answer, quoted by Stratovell) and how it supports the decision (the AI's words). */
  clientBasis?: { question: CoreDiscoveryQuestionId; said: string; supports: string }[];
  /** A plausible alternative the AI considered, and why it wasn't chosen. */
  alternative?: { summary: string; weights?: ClassWeight[] };
  /** The implementation groups prepared with it (each group's legs are separate recommendations). */
  groupIds: string[];
  /**
   * What it was prepared on. `scopeAccountIds`: the accounts actually in scope (null only on records from
   * before #119's review). `material`: fingerprints of the facts a change of which needs the advisor's re-review.
   */
  basis: { inputRevision: string; scopeAccountIds: string[] | null; reportingCurrency: CurrencyCode; scopeTotal: number; material?: MaterialBasis };
  /** The advisor's explicit re-reviews after a material change, oldest first. */
  reviews?: { at: string; note: string; alternativeScope: string[]; material: MaterialBasis }[];
  /** PR 5c: what Claude cited, by evidence ref with its hash at decision time, and its own words kept apart. */
  citations?: AllocationCitations;
  /**
   * PR 6b: an exploratory decision, shown but never approved. `claude`: the reason Claude gave for marking it
   * incomplete (or null); `stratovell`: what Stratovell couldn't evaluate. Absent: executable.
   */
  exploratory?: AllocationExploratory;
}

/** PR 6b: why a decision is exploratory rather than executable. */
export interface AllocationExploratory {
  claude: string | null;
  stratovell: string[];
}

/** PR 5c: an evidence ref (MCP_EVIDENCE.md, spec 5.2) and the hash of what it named when it was cited. */
export interface CitedRef {
  ref: string;
  hash: string;
}

/**
 * PR 5c: the citations behind an allocation decision. Refs use the share's labels (A1, H3), never IDs; each hash lets
 * Stratovell say later which facts changed since Claude saw them. The texts are Claude's, never figures Stratovell uses.
 */
export interface AllocationCitations {
  schema: "stratovell-evidence-v1";
  /** client_basis by ref (client.*, risk.*, capacity.*), each with how it supports the decision. */
  basis: (CitedRef & { supports: string })[];
  /** Per feasible group the strategy keeps (groupIds): verified evidence, the objective served, and Claude's own words. */
  groups: {
    groupId: string;
    evidence: CitedRef[];
    objective?: CitedRef;
    assumptions: string[];
    judgement?: string;
    tradeOffs?: string;
    /** Missing or conflicting information the group depends on (gap.* and conflict.* refs). */
    unresolved: CitedRef[];
  }[];
  /** What Claude says it is unsure of. */
  uncertainties: string[];
  /**
   * #164 (Codex review of c8f860a): the sharing view the hashes were checked under when the advisor added the decision,
   * when it named holdings (IDs in this workspace). Absent: the private view. Never projected to Claude.
   */
  sharedAs?: { mode: "security_specific"; named: string[] };
}

/** #119: fingerprints of an allocation strategy's material facts (not a security measure). */
export interface MaterialBasis {
  /** The fingerprint recipe (2: the facts the engines consume). Absent: an earlier recipe, which asks for one re-review. */
  recipe?: number;
  /** The accounts in the alternative's scope. */
  scope: string;
  /** The reviewed client brief: every answer, its review status, conflicts and restrictions on file. */
  brief: string;
  /** The strategy's in-scope holdings: class, amount, currency, date, liquidity and restrictions. */
  holdings: string;
  /** The exchange rates those holdings and the reporting currency use, every leg of a cross rate included. */
  fx: string;
  /** The in-scope accounts' funding rules (eligible cash line, reserve). Recipe 2 and later. */
  funding?: string;
  /**
   * Codex's review of 54743d3 (finding 2): the in-scope accounts' recorded tax treatment and the in-scope investments'
   * cost basis. Absent on a basis recorded before it, which is then not compared on it.
   */
  tax?: string;
}

/**
 * A proposed-only investment (D2): stable identity, distinct from current
 * holdings, bought in a supported account with that account's eligible cash.
 * Dollar-based; no security search or quote is involved.
 */
export interface ProposedDestination {
  id: string;
  name: string;
  assetClass: AssetClass;
  accountId: string;
  currency: CurrencyCode;
  /** D2a: a manager/strategy sleeve, pinned to one strategy revision. Its terms are copied from that immutable revision. */
  strategy?: SleeveStrategyRef;
  /** PR 6c-1: a security Claude proposed outside the holdings, executable only once the advisor has reviewed it. */
  candidate?: CandidateRecord;
}

/** PR 6c-1: the identifier a candidate is named by (as given by Claude, or by the advisor for a described one). */
export interface CandidateIdentifierRef {
  type: "ticker" | "isin" | "cusip" | "figi";
  value: string;
}

/**
 * PR 6c-1 (EVIDENCE_BASED_PROPOSALS.md 8.3): a new security Claude proposed. "research": named by an identifier that
 * Stratovell resolved from public sources; "described": described only (a private share), for the advisor to identify.
 * Claude's asset class is a suggestion and never counts as a classification.
 */
export interface CandidateRecord {
  /** PR 6c-3: "approved": bought from the advisor's approved list; its review is the list entry, taken when accepted. */
  origin: "research" | "described" | "approved";
  identifier?: CandidateIdentifierRef;
  /** PR 6c-3: the list entry Claude bought, as it was when Claude saw it (its ID, name and last change). */
  approved?: { id: string; name: string; updatedAt: string };
  /** What the public sources returned (identifiers only from OpenFIGI; issuer name and SIC from SEC EDGAR). */
  resolution?: {
    identifiers: import("./classification").SecurityIdentifiers;
    issuerName?: string;
    industry?: import("./classification").IndustryClassification;
    sources: { source: "openfigi" | "sec_edgar"; retrievedAt: string }[];
  };
  description?: string;
  suggested: { assetClass: AssetClass };
  review?: CandidateReview;
}

/** PR 6c-1: the advisor's review: identification confirmed, a valuation input, and a classification Claude didn't supply. */
export interface CandidateReview {
  identifiedAt: string;
  /** Required for a described candidate: the identifier the advisor confirmed. */
  identifier?: CandidateIdentifierRef;
  valuation: { price: number; currency: CurrencyCode; asOf: string; source: string };
  classification: {
    source: "sec_edgar" | "advisor";
    assetClass: AssetClass;
    securityType: AssetType;
    /** SEC EDGAR's SIC with SEC EDGAR as the source; with the advisor, their category or a SIC code they entered themselves. */
    industry?: import("./classification").IndustryClassification;
    /** Codex review of ac050d7: the advisor's industry category, so a category restriction can be checked whatever the source. */
    advisorCategory?: string;
  };
  reviewedAt: string;
}

/**
 * PR 6c-3 (EVIDENCE_BASED_PROPOSALS.md 8.3): a security on the advisor's approved list, already identified, valued and
 * classified by the advisor. Reference data, like the model library. The price stays in the browser.
 */
export interface ApprovedSecurity {
  id: string;
  name: string;
  identifier: CandidateIdentifierRef;
  valuation: CandidateReview["valuation"];
  classification: Omit<CandidateReview["classification"], "source"> & { source: "advisor" };
  updatedAt: string;
}

/** PR 6c-3: what Claude may see of an approved-list entry: never the price or where it comes from. */
export interface ApprovedListEntry {
  id: string;
  /** "approved.A1", "approved.A2"…, in the list's order. */
  ref: string;
  name: string;
  /** Absent when the entry isn't named (a private share). */
  identifier?: CandidateIdentifierRef;
  assetClass: AssetClass;
  securityType: AssetType;
  industry?: import("./classification").IndustryClassification;
  /** Codex's review of 46f3750: the advisor's own industry category ("Your industry category" in the editor). */
  advisorCategory?: string;
  valuation: { currency: CurrencyCode; asOf: string };
  updatedAt: string;
}

/**
 * The strategy revision a proposed sleeve is pinned to (D2a), with the terms
 * the engine and readiness need. The minimum is in the destination's currency;
 * null means it wasn't supplied (never zero, never "eligible").
 */
export interface SleeveStrategyRef {
  id: string;
  revision: number;
  manager: string;
  name: string;
  minimum: number | null;
  /** The advisor's recorded review of an unsupplied minimum/eligibility; not a statement that eligibility passed. */
  review?: { note: string; recordedAt: string };
}

/** A fee component of a strategy (D2a), as supplied. Components are listed, never summed into an all-in figure. */
export interface StrategyFee {
  kind: "manager" | "platform" | "advisor" | "instrument" | "all_in";
  /** Annual rate in basis points. */
  rateBps: number;
  /** What the rate applies to, as supplied (e.g. "assets in the sleeve"). */
  basis: string;
}

/**
 * One immutable revision of a manager/strategy definition (D2a). Synthetic or
 * advisor-entered; it is not a verified offering. Unknowns stay null/empty.
 */
export interface StrategyRevision {
  id: string;
  revision: number;
  manager: string;
  name: string;
  /** e.g. "Separately managed account", "ETF model". */
  strategyType: string;
  currency: CurrencyCode;
  /** Minimum commitment in `currency`, or null when not supplied. */
  minimum: number | null;
  /** Supplied fee components; empty when none were supplied. */
  fees: StrategyFee[];
  /** Supplied asset-class mix in percent, with its source and date, or null when unknown. Never inferred from a name. */
  mix: { weights: Partial<Record<AssetClass, number>>; source: string; asOf: string } | null;
  provenance: "synthetic" | "custom";
  createdAt: string;
}

/**
 * One immutable revision of a saved model (D2a): asset-class target weights,
 * or a strategy allocation (strategy revisions plus cash). Percentages; the
 * remainder up to 100 is explicitly unallocated. A model never creates trades.
 */
export interface ModelRevision {
  id: string;
  revision: number;
  name: string;
  kind: "asset_class" | "strategy";
  /** asset_class models: weights by asset class. */
  assetWeights?: Partial<Record<AssetClass, number>>;
  /** strategy models: weights by pinned strategy revision. */
  strategyWeights?: { strategyId: string; strategyRevision: number; weight: number }[];
  /** strategy models: the weight held as eligible cash. */
  cashWeight?: number;
  provenance: "synthetic" | "custom";
  createdAt: string;
}

// Saved workspaces before v5 calculated recommendation amounts in whatever
// the reporting currency was, whatever their label said. The migration keeps
// that calculation (calculatedIn) and records the old label as evidence only:
// it may have been a default, so it doesn't prove the intended currency.
export interface CurrencyReview {
  legacyLabel: CurrencyCode;
  calculatedIn: CurrencyCode;
  status: "open" | "kept" | "changed";
  migratedAt: string;
  resolvedAt?: string;
}

/** An insight the advisor reviewed and set aside; keyed by insightKey(). */
export interface DismissedInsight {
  key: string;
  title: string;
  reason?: string;
  dismissedAt: string;
}

export interface ComplianceCheck {
  code: string;
  label: string;
  passed: boolean;
  detail?: string;
}

export interface SuitabilityCheck {
  code: string;
  label: string;
  outcome: "ok" | "review" | "fail";
  detail?: string;
}

export interface Assumption {
  id: string;
  label: string;
  value: string;
  category: "fx" | "valuation" | "market_data" | "performance" | "tax" | "general";
  note?: string;
}

export interface Disclosure {
  id: string;
  jurisdiction?: CountryCode | "GLOBAL";
  category:
    | "general"
    | "no_guarantee"
    | "tax_legal"
    | "data_source"
    | "valuation"
    | "market_data"
    | "delayed_quote"
    | "mock_fallback"
    | "fx"
    | "alternatives"
    | "illiquid"
    | "crypto"
    | "cross_border"
    | "advisor_approval"
    | "ocr_extraction"
    | "statement_data"
    | "fees"
    | "conflicts"
    | "not_an_offer"
    | "client_information"
    | "held_away";
  title: string;
  body: string;
  required: boolean;
}

export interface ExtractedField {
  fieldName: string;
  raw: string;
  normalized?: string | number;
  confidence: ConfidenceLevel;
  warning?: string;
}

export interface ExtractedHolding {
  id: string;
  accountHint?: string;
  symbol?: string;
  identifier?: AssetIdentifier;
  assetName?: string;
  quantity?: number;
  price?: number;
  marketValue?: number;
  currency?: CurrencyCode;
  costBasis?: number;
  unrealizedGainLoss?: number;
  yieldPct?: number;
  expenseRatio?: number;
  assetClass?: AssetClass;
  subAssetClass?: SubAssetClass;
  assetType?: AssetType;
  liquidity?: Liquidity;
  // As-of date of this value when the document states one (ISO yyyy-mm-dd).
  valuationDate?: string;
  isLiability?: boolean;
  notes?: string;
  fields: Record<string, ExtractedField>;
  warnings: DataQualityIssue[];
  confidence: ConfidenceLevel;
  sourceTrace: SourceTrace;
  status:
    | "extracted"
    | "needs_review"
    | "advisor_reviewed"
    | "approved"
    | "excluded"
    | "saved_to_proposal";
}

export interface ExtractedAccount {
  id: string;
  accountName?: string;
  accountType?: AccountType;
  institution?: string;
  accountNumberMasked?: string;
  statementDate?: string;
  clientNameDetected?: string;
  currency?: CurrencyCode;
  cashBalance?: number;
  holdings: ExtractedHolding[];
  fields: Record<string, ExtractedField>;
  warnings: DataQualityIssue[];
  confidence: ConfidenceLevel;
  /** A consolidated statement's account, reconciled with its own stated total (the review of 95a80e2). */
  reconciliation?: Reconciliation;
}

/**
 * Whether a statement holding several accounts could attribute every row to one of them (the review of 95a80e2):
 * "separate" — read as separate accounts; "unreliable" — read as one account, and the guided flow stops before commit.
 */
export interface AccountAttribution {
  status: "separate" | "unreliable";
  accounts: number;
  problem?: string;
}

export interface ExtractionResult {
  ok: boolean;
  accounts: ExtractedAccount[];
  warnings: DataQualityIssue[];
  rawText?: string;
  detectedInstitution?: string;
  extractionMethod: string;
  extractionMs: number;
  // What kind of document this was recognized as (e.g. a financial plan).
  documentKind?: DocumentKind;
  documentTitle?: string;
  clientNameDetected?: string;
  asOfDate?: string;
  pageCount?: number;
  reconciliation?: Reconciliation;
  accountAttribution?: AccountAttribution;
}

export type DocumentKind = "financial_plan_lifeview" | "statement_table" | "holdings_report" | "generated_proposal";

// Extracted totals checked against the totals the document itself states.
export interface Reconciliation {
  status: "matched" | "mismatch" | "unavailable";
  assetsStated?: number;
  assetsExtracted: number;
  liabilitiesStated?: number;
  liabilitiesExtracted: number;
  netWorthStated?: number;
  netWorthExtracted: number;
  // Differences up to this many currency units count as a match (rounding).
  tolerance: number;
  /** The currency the stated and extracted totals are in. */
  currency?: CurrencyCode;
  /** The review of bad7482: the stated total was printed in cents, so its rows should match it to the cent. */
  statedInCents?: boolean;
  /**
   * The review of bad7482: a document whose accounts are in different currencies has no single total. Each currency's
   * accounts are reconciled on their own; the document's stated and extracted amounts are then not a sum (0).
   */
  byCurrency?: CurrencySubtotal[];
  /**
   * The review of 46fa4f4: a printed household total that couldn't be compared with the accounts' totals (another
   * currency, or accounts in several), kept in its own currency. The stated total is then the accounts' verified sum.
   */
  uncomparedHouseholdTotal?: PrintedTotal;
  /**
   * The review of c692215: why the account total's currency couldn't be established, so its rows weren't checked
   * against it and it can't replace saved holdings: its totals name different currencies, or they name none and the
   * holdings don't establish exactly one.
   */
  currencyProblem?: CurrencyProblem;
}

/** Why an account total's currency couldn't be established (the review of c692215). */
export type CurrencyProblem = { kind: "conflict"; currencies: CurrencyCode[] } | { kind: "unknown"; holdingCurrencies: CurrencyCode[] };

/** A total as printed on a statement, in its own currency (none when the statement doesn't state one). */
export interface PrintedTotal {
  amount: number;
  currency?: CurrencyCode;
}

/** Verified accounts' stated and extracted totals in one currency (never summed across currencies). */
export interface CurrencySubtotal {
  currency: CurrencyCode;
  stated?: number;
  extracted: number;
}

export interface SourceDocument {
  id: string;
  fileName: string;
  sourceType: SourceType;
  sizeBytes?: number;
  uploadedAt: string;
  institution?: string;
  accountNumberMasked?: string;
  statementDate?: string;
  extractionStatus:
    | "uploaded"
    | "extracting"
    | "extracted"
    | "needs_review"
    | "market_data_pending"
    | "market_data_enriched"
    | "partially_reviewed"
    | "verified"
    | "saved_to_proposal"
    | "excluded"
    | "failed";
  extractionConfidence?: ConfidenceLevel;
  extractionMethod?: string;
  pageCount?: number;
  notes?: string;
  rawTextSample?: string;
  extraction?: ExtractionResult;
  /** Whether the import accounted for the whole document; set at import time. */
  importCompleteness?: ImportCompleteness;
  marketDataEnriched?: boolean;
  advisorVerified?: boolean;
}

// An import is complete when its rows reconcile with the document's stated
// total and none were left out as unreadable. "unknown": nothing to check
// against (no stated total).
export interface ImportCompleteness {
  status: "complete" | "incomplete" | "unknown";
  reason?: "total_mismatch" | "unreadable_rows" | "no_stated_total" | "total_unverified";
  stated?: number;
  extracted?: number;
  currency?: CurrencyCode;
  unreadableRows: number;
  /** total_unverified (import review): entered values the stated total can't include, and their other currencies. */
  unverifiedRows?: number;
  otherCurrencies?: CurrencyCode[];
  /** The review of bad7482: an import whose accounts are in different currencies: its totals by currency, never one sum. */
  byCurrency?: CurrencySubtotal[];
  /** The review of 46fa4f4: the statement's household total that couldn't be compared, in its own currency. */
  uncomparedHouseholdTotal?: PrintedTotal;
  /** #140: an unknown completeness because the account total's currency couldn't be established (no_stated_total). */
  currencyProblem?: CurrencyProblem;
}

export interface Holding {
  id: string;
  accountId: string;
  assetName: string;
  identifier?: AssetIdentifier;
  assetType?: AssetType;
  assetClass: AssetClass;
  subAssetClass?: SubAssetClass;
  country?: CountryCode;
  region?: string;
  currency: CurrencyCode;
  exchange?: string;
  quantity?: number;
  price?: number;
  nativeMarketValue: number;
  // computed display value in proposal output currency, set by engines:
  /**
   * Value in the reporting currency, set by normalizeHoldings. `null` means the
   * holding couldn't be valued (no usable FX rate); see NormalizedHolding.valuation.
   */
  reportingMarketValue?: number | null;
  /** The total cost basis, in the holding's own currency. */
  costBasis?: number;
  /** Advisor UX phase 1: the advisor's explicit answer that the cost basis isn't known (cleared when one is recorded). */
  costBasisUnknown?: { recordedAt: string };
  unrealizedGainLoss?: number;
  incomeYieldPct?: number;
  expenseRatioPct?: number;
  liquidity?: Liquidity;
  valuationDate?: string;
  valuationSource: ValuationSource;
  marketDataSource?: ValuationSource;
  quoteType?: QuoteType;
  priceFreshness?: "live" | "delayed" | "eod" | "stale" | "manual" | "mock";
  riskRating?: "low" | "moderate" | "elevated" | "high";
  taxTreatment?: string;
  restrictions?: string;
  advisorNotes?: string;
  dataQuality: DataQualityIssue[];
  sourceTrace?: SourceTrace;
  advisorVerification: AdvisorVerificationStatus;
  /** Only on a computed proposed portfolio: a proposed investment not currently held (never stored). */
  proposedOnly?: boolean;
  /** Advisor decisions that settle a "Data to complete" item. */
  dataAcks?: {
    /** Keep a balance-only account as one balance (no positions to add). */
    keepAsBalance?: boolean;
    /** Keep the value as of this date; void once the valuation date changes. */
    acceptedValuationDate?: string;
  };
  proposalApprovedValue?: ProposalApprovedValue;
  isLiability?: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * The advisor's reviewed record of how an account is taxed (advisor UX phase 1). Never derived from the account's type:
 * "brokerage" alone says nothing about tax treatment. "unknown" is the advisor's explicit answer that it isn't known;
 * an account without a record is simply not recorded yet.
 */
export type AccountTaxTreatment = "taxable" | "tax_deferred" | "tax_exempt";
export type AccountTaxTreatmentAnswer = AccountTaxTreatment | "unknown";
export interface AccountTaxTreatmentRecord {
  value: AccountTaxTreatmentAnswer;
  /** When the advisor recorded and reviewed it: entering the value is the review. */
  reviewedAt: string;
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  institution?: string;
  accountNumberMasked?: string;
  custodian?: string;
  baseCurrency: CurrencyCode;
  country?: CountryCode;
  registration?: string;
  asOf?: string;
  notes?: string;
  isLiabilityAccount?: boolean;
  /**
   * D2: the account's explicitly eligible cash and the minimum it must keep.
   * Only this cash line funds proposed investments and replacements here;
   * the reserve is in that line's own currency.
   */
  funding?: {
    cashHoldingId: string;
    reserve: number;
    /** The currency the reserve was stated in (its cash line's). Absent on a rule saved before reserves carried one: unknown, so it must be restated. */
    reserveCurrency?: CurrencyCode;
  };
  /** Advisor UX phase 1: the advisor's reviewed tax treatment. Absent: not recorded. */
  taxTreatment?: AccountTaxTreatmentRecord;
  createdAt: string;
  updatedAt: string;
}

export interface Household {
  id: string;
  name: string;
  primaryClientId: string;
  memberClientIds: string[];
  reportingCurrency: CurrencyCode;
  reportingCountry: CountryCode;
}

export interface AdvisorProfile {
  id: string;
  name: string;
  email: string;
  firmName: string;
  // Logo as a validated PNG/JPEG/WebP data URL (see domain/branding.ts). Never a
  // remote URL: the PDF renderer would fetch it server-side.
  logoDataUrl?: string;
  // Six-digit hex accent for section labels and highlights in the proposal.
  accentColor?: string;
  phone?: string;
  licenseNumbers?: string[];
  jurisdictions?: CountryCode[];
}

export interface ClientProfile {
  id: string;
  fullName: string;
  preferredName?: string;
  householdName?: string;
  countryOfResidence: CountryCode;
  taxResidency: CountryCode;
  reportingCountry: CountryCode;
  baseCurrency: CurrencyCode;
  proposalOutputCurrency: CurrencyCode;
  locale: string;
  riskTolerance: "conservative" | "moderate" | "growth" | "aggressive";
  investmentObjective: string;
  timeHorizonYears: number;
  liquidityNeeds: "low" | "moderate" | "high";
  incomeNeeds: "none" | "modest" | "significant";
  taxSensitivity: "low" | "moderate" | "high";
  esgPreferences?: string;
  restrictedSecurities?: string[];
  specialInstructions?: string;
  advisorDiscoveryNotes?: string;
  /**
   * #109: the advisor-completed discovery questionnaire. Absent means every
   * question is "Not discussed yet": legacy levels and defaults above are
   * never read as the client's answers. Where an existing field already means
   * the same thing it keeps the value (time horizon, tax sensitivity,
   * restricted investments); this record holds the rest and each question's
   * status and review. The older objective text and special instructions stay
   * profile fields (shown in the PDF) and are not discovery answers.
   */
  discovery?: ClientDiscovery;
}

export type DiscoveryObjective = "preserve_wealth" | "generate_income" | "grow_wealth" | "reduce_concentration" | "fund_spending";
export type DiscoveryLevel = "low" | "moderate" | "high";
/** PR 2: the overall risk assessment a document presents: the advisor's reviewed level and its review date, or none. */
export type PresentedRiskAssessment = { level: DiscoveryLevel; reviewedAt: string } | { level: null };
/**
 * The original ten questions: the client brief, the share, the basis fingerprint and Claude's citations use only these
 * until the evidence interface (PR 5) shares the rest.
 */
export type CoreDiscoveryQuestionId =
  | "objectives"
  | "timeHorizon"
  | "liquidity"
  | "income"
  | "lossWillingness"
  | "lossAbility"
  | "taxSensitivity"
  | "securitiesToRetain"
  | "restrictedInvestments"
  | "otherConstraints";
export type DiscoveryQuestionId =
  | CoreDiscoveryQuestionId
  // PR 1 of the evidence-based proposals plan (docs/roadmap/EVIDENCE_BASED_PROPOSALS.md section 3.2).
  | "household"
  | "cashFlow"
  | "reserve"
  | "otherLiabilities"
  | "outsideAssets"
  | "retirement"
  | "behaviour"
  | "experience"
  | "externalProfiles"
  | "riskAssessment"
  | "taxCircumstances"
  | "concentrations"
  | "preferences";

/**
 * Answer states. Unknown (the client doesn't know, or the figure isn't available yet) and Declined (the client chose
 * not to say) are answers about the information, never values; each question allows only the states the spec lists.
 */
export type DiscoveryState = "answered" | "not_discussed" | "unknown" | "declined";
export type DiscoveryFrequency = "monthly" | "quarterly" | "annually";
/** An amount as the client stated it: its own currency and period, never defaulted or converted. */
export interface StatedAmount {
  amount?: number;
  currency?: CurrencyCode;
  frequency?: DiscoveryFrequency;
}
export type HouseholdRelationship = "client" | "spouse_partner" | "child" | "parent" | "other";
export type DiscoveryVehicle = "individual_stocks" | "etfs" | "mutual_funds" | "bonds_to_maturity";

/** Restriction by category (spec 3.2 D): never official GICS; an industry names its scheme. */
export interface RestrictedCategory {
  kind: "asset_class" | "security_type" | "industry";
  /** For an industry: SEC SIC as published, or the advisor's own category. */
  scheme?: "sec_sic" | "advisor_category";
  value: string;
  label: string;
  appliesTo: "new_purchases" | "all_holdings";
}

export interface DiscoveryHousehold {
  /** By relationship and age in years as of the answer's date; never a name or date of birth. */
  members: { relationship: HouseholdRelationship; age?: number; dependant?: boolean; employment?: "employed" | "self_employed" | "retired" | "not_working" | "other" }[];
}
export interface DiscoveryCashFlow {
  incomes: { source: "employment" | "business" | "pension" | "government_benefit" | "rental" | "other"; amount?: number; currency?: CurrencyCode; frequency?: DiscoveryFrequency; stability?: "stable" | "variable" | "ends"; endsOn?: string; typicalLowYear?: number }[];
  essentialSpending?: StatedAmount;
  discretionarySpending?: StatedAmount;
}
export interface DiscoveryReserve {
  amount?: number;
  currency?: CurrencyCode;
  /** Held in an account in Stratovell (information only; no engine reserve), or elsewhere. */
  location?: "stratovell_account" | "elsewhere";
  accountId?: string;
  targetMonths?: number;
}
export interface DiscoveryLiabilities {
  /** Liabilities not imported; imported liability accounts are read from Accounts and never copied here. */
  items: { type: "mortgage" | "loan" | "credit_line" | "other"; balance?: number; currency?: CurrencyCode; payment?: number; paymentFrequency?: DiscoveryFrequency; rate?: number; rateType?: "fixed" | "variable"; resetDate?: string; endDate?: string }[];
}
export interface DiscoveryOutsideAssets {
  /** Held away and never included in the proposal. */
  items: { type: "held_away_account" | "property" | "business_interest" | "pension" | "insurance_cash_value" | "other"; description?: string; value?: number; currency?: CurrencyCode; asOf?: string; source: "statement" | "client_estimate" }[];
}
export interface DiscoveryRetirement {
  earners: { relationship: HouseholdRelationship; retired?: boolean; targetYear?: number }[];
  spendingGoal?: StatedAmount;
  benefits?: { type: "pension" | "government"; amount?: number; currency?: CurrencyCode; frequency?: DiscoveryFrequency; startYear?: number }[];
}
/** The client's own answers to the behavioural questions (spec 3.2.1), as given; never scored or mapped to a level. */
export interface DiscoveryBehaviour {
  declineResponse?: "sell_most" | "sell_some" | "wait" | "invest_more" | "not_sure";
  feeling?: "steady" | "balance" | "growth";
  tolerableFall?: "under_5" | "5_10" | "10_20" | "20_30" | "over_30" | "not_sure";
  pastDecline?: "sold_most" | "sold_some" | "held" | "bought_more" | "no_experience";
  /** When, in the client's words. */
  pastDeclineWhen?: string;
}
export interface DiscoveryExperience {
  years?: number;
  products: ("individual_stocks" | "funds" | "bonds" | "alternatives" | "options_leverage")[];
  decisions?: "client" | "client_with_advisor" | "delegated";
}
/** A risk profile from another tool or document, recorded exactly as given: never converted, mapped or re-scored. */
export interface ExternalRiskProfile {
  provider: string;
  date?: string;
  result: string;
  scale?: string;
  documentRef?: string;
}
/** The level the advisor adopts, with the rationale; the reconciliation when willingness and capacity differ. */
export interface DiscoveryRiskAssessment {
  level: DiscoveryLevel;
  rationale: string;
  reconciliation?: string;
}
export interface DiscoveryTax {
  filingStatus?: "single" | "joint" | "separate" | "head_of_household" | "other";
  /** The client's marginal rate as stated, in percent. */
  marginalRate?: number;
  /** Expected realised gains (or losses, negative) this year, as stated. */
  expectedGains?: { amount: number; currency?: CurrencyCode };
  lossCarryForward?: { amount: number; currency?: CurrencyCode };
  charitableIntent?: boolean;
  giftAppreciated?: boolean;
}
export interface DiscoveryConcentrations {
  positions: { key: string; label: string; intent: "keep" | "reduce_gradually" | "reduce_now" | "undecided"; reasons: ("low_cost_basis" | "employer_stock" | "lock_up" | "attachment" | "other")[]; constraints?: string }[];
}
export interface DiscoveryPreferences {
  vehicles?: { prefer: DiscoveryVehicle[]; avoid: DiscoveryVehicle[] };
  management?: "passive" | "active" | "either";
  incomeProducing?: boolean;
  homeCountry?: boolean;
  /** Values-based preferences: a preference, never an enforced restriction. */
  values?: string;
}

/** One question's state. A question with no state is "Not discussed yet". */
export interface DiscoveryAnswerState {
  status: DiscoveryState;
  /** Optional clarification recorded with the answer; part of the client brief. */
  note?: string;
  updatedAt: string;
  /** The advisor's review: the answer's content hash when reviewed. Stale once the answer changes. */
  review?: { reviewedAt: string; answerHash: string };
}

export interface ClientDiscovery {
  answers: { [Q in DiscoveryQuestionId]?: DiscoveryAnswerState };
  objectives?: { primary: DiscoveryObjective; secondary: DiscoveryObjective[] };
  /** A client instruction with its own currency and period, not an engine-enforced reserve. */
  liquidity?: { need: "none" | "planned"; amount?: number; currency?: CurrencyCode; timing?: "within_1_year" | "1_to_3_years" | "over_3_years" };
  /** A client instruction with its own currency and frequency, not an engine-enforced reserve. */
  income?: { need: "none" | "needed"; amount?: number; currency?: CurrencyCode; frequency?: "monthly" | "quarterly" | "annually" };
  lossWillingness?: DiscoveryLevel;
  lossAbility?: DiscoveryLevel;
  securitiesToRetain?: string[];
  otherConstraints?: string;
  restrictedCategories?: RestrictedCategory[];
  household?: DiscoveryHousehold;
  cashFlow?: DiscoveryCashFlow;
  reserve?: DiscoveryReserve;
  otherLiabilities?: DiscoveryLiabilities;
  outsideAssets?: DiscoveryOutsideAssets;
  retirement?: DiscoveryRetirement;
  behaviour?: DiscoveryBehaviour;
  experience?: DiscoveryExperience;
  externalProfiles?: ExternalRiskProfile[];
  riskAssessment?: DiscoveryRiskAssessment;
  tax?: DiscoveryTax;
  concentrations?: DiscoveryConcentrations;
  preferences?: DiscoveryPreferences;
  /** The advisor's note for the analysis. Part of the client brief sent with a live question (unlike advisorDiscoveryNotes). */
  analysisNote?: string;
  /**
   * #123 (Use in Claude): answers recorded in Stratovell but not reviewed (or changed since review), withheld from a
   * share. Set only on a share's projection, never by the store and never saved: the brief lists them as unknown.
   */
  withheldFromShare?: DiscoveryQuestionId[];
}

export type ProposalApprovalStatus =
  | "draft"
  | "in_review"
  | "advisor_approved"
  | "delivered";

export interface ProposalSection {
  key: string;
  label: string;
  enabled: boolean;
  required?: boolean;
}

// D1 working allocation desk (R02/R03/R05/R07/R19a minimum contracts).
// One working draft per workspace. It is a scenario, not an approval: its
// members are previewed with the shared proposal engine, while approval and
// PDF prose inclusion stay on each recommendation. Current holdings are never
// changed by a draft, and targets never create trades.

/** One accepted input value, as recorded for the draft (R19a minimum). */
export interface DraftInputValue {
  holdingId: string;
  accountId: string;
  /** The amount valuation uses, in `currency` (an approved value's own currency). */
  amount: number;
  currency: CurrencyCode;
  /** The valuation source kind actually used (approved values record their own source). */
  sourceKind: string;
  /** That value's own recorded calendar date, or null when none was recorded. */
  date: string | null;
}

/** An exchange rate used to value the draft's inputs. */
export interface DraftInputRate {
  base: CurrencyCode;
  quote: CurrencyCode;
  rate: number;
  asOf: string;
  source: string;
}

/** The accepted values and rates the draft was last edited against. Not an approval or snapshot. */
export interface DraftInputBasis {
  recordedAt: string;
  reportingCurrency: CurrencyCode;
  /** Identifies these inputs; recomputed from the workspace to tell whether they have changed since. */
  fingerprint: string;
  values: DraftInputValue[];
  rates: DraftInputRate[];
}

export interface WorkingDraft {
  id: string;
  name: string;
  /**
   * Accounts whose holdings form the allocation denominator (R02), or null
   * when the advisor hasn't chosen yet (every non-liability account is shown).
   */
  scopeAccountIds: string[] | null;
  /** Recommendations in this scenario, independent of approval and PDF prose. Saved order is the recommendations' own. */
  memberIds: string[];
  /** Desired weights by asset class, in percent of the selected scope. A target never creates a trade. */
  targets: Partial<Record<AssetClass, number>>;
  inputBasis: DraftInputBasis | null;
  /** D2a: the model revision this alternative is pinned to, or null. Newer revisions are never followed automatically. */
  model?: { id: string; revision: number } | null;
  createdAt: string;
  updatedAt: string;
}

export interface Proposal {
  id: string;
  clientId: string;
  advisorId: string;
  title: string;
  // Output currency and country come from the client (proposalOutputCurrency,
  // reportingCountry); a proposal doesn't keep its own copy.
  createdAt: string;
  updatedAt: string;
  approvalStatus: ProposalApprovalStatus;
  sections: ProposalSection[];
  recommendationIds: string[];
  assumptionIds: string[];
  disclosureIds: string[];
  notes?: string;
}

export interface PdfGenerationJob {
  id: string;
  proposalId: string;
  variant: "draft" | "final";
  startedAt: string;
  completedAt?: string;
  status: "pending" | "running" | "succeeded" | "failed";
  filename?: string;
  errorMessage?: string;
  warnings?: string[];
  /** D3: the approved version this document was rendered from, when it was. */
  snapshotId?: string;
  snapshotVersion?: number;
  /**
   * Task 7b: which document this is, as the server confirmed it. Entries recorded before document types have none and
   * are read by `documentTypeOf` (src/engines/pdfDocuments.ts).
   */
  documentType?: PdfDocumentType;
}

export type PdfDocumentType = "client_proposal" | "advisor_record";

/**
 * D3: everything the shared evaluator and the proposal template read, frozen
 * when a version is approved. Projected through the backup allow-list, so a
 * restored snapshot is byte-identical. Later edits never rewrite it.
 */
export interface SnapshotInputs {
  client: ClientProfile;
  advisor: AdvisorProfile;
  accounts: Account[];
  /** Holdings as stored (the template values them itself). */
  holdings: Holding[];
  /** The approved actions, in saved order. */
  recommendations: Recommendation[];
  proposal: Proposal;
  sections: ProposalSection[];
  /** The disclosures included, with their text as it was. */
  disclosures: Disclosure[];
  fxRates: FxRate[];
  fxConfirmation: FxConfirmation | null;
  /** Each import's completeness (forReadiness projection), for the issuance gate. */
  sourceDocuments: SourceDocument[];
  /** The pinned model revision (if any) and every strategy revision the approved sleeves or that model use. */
  models: ModelRevision[];
  strategies: StrategyRevision[];
  /**
   * #109 (PR #110 review): the client brief as presented in this version, frozen at approval. Its presence is the
   * rendering marker: a version with it presents the brief (never the older profile levels); a version approved
   * before it has none and renders exactly as it always did. Covered by the fingerprint.
   */
  clientBrief?: PresentedClientBrief;
  /**
   * Codex's review of 54743d3 (finding 3): the accounts table's wording, as for the brief: present on a version approved
   * from then on (type plus the recorded tax treatment), absent on an older one, which reprints as approved.
   */
  accountWording?: "type-and-tax-v1";
  /**
   * PR 2 (DISCOVERY_SCREENS.md): the overall risk assessment as this version presents it, frozen at approval: the
   * advisor's reviewed level and its review date, or not assessed. Absent on a version approved before it, which prints
   * no such row and renders exactly as approved. Covered by the fingerprint.
   */
  riskAssessment?: PresentedRiskAssessment;
  /**
   * PR 4 (EXPOSURE_ANALYSIS.md): the security classifications this version's exposure reads, frozen at approval: the
   * records for its holdings' and proposed destinations' keys, sorted by key. Absent when none was used, and on every
   * version approved before it. Covered by the fingerprint.
   */
  classifications?: import("./classification").SecurityClassification[];
  /**
   * Proposal delivery: the client document's layout marker, frozen at approval (domain/deliveryLayout). Present: the
   * client PDF leads with Your Proposal and the version's working record is in the advisor record. Absent (a version
   * approved before it): the client PDF reprints exactly as approved. Covered by the fingerprint.
   */
  deliveryLayout?: "client-story-v1";
  /**
   * Holding currency labels (#137): the client PDF's holdings appendix marker, frozen at approval
   * (domain/holdingCurrencyLabels). Present: the appendix prints the value in original currency, the approved value and the
   * reporting value, each with its currency code. Absent (a version approved before it): it reprints exactly as approved.
   * Covered by the fingerprint.
   */
  holdingCurrencyLabels?: "original-approved-reporting-v1";
  /**
   * PR 7 (RECOMMENDATION_EXPERIENCE.md): the documents' evidence layout, frozen at approval (domain/recordLayout).
   * Present: the advisor record adds Claude's Reasoning and Evidence and an Exposure page, and the client PDF's Your
   * Proposal states the approved strategy in plain language. Absent (a version approved before it): both reprint exactly
   * as approved. Covered by the fingerprint.
   */
  recordLayout?: "evidence-v1";
  /**
   * Final usability task 8 (FINAL_USABILITY.md): the client PDF's section choice, frozen at approval
   * (domain/clientSections). Present: the client PDF leaves out cross-border, manual-value and tax-loss harvesting
   * content when recorded evidence shows it doesn't apply. Absent (a version approved before it): it reprints its full
   * section set exactly as approved. Read only by the client PDF. Covered by the fingerprint.
   */
  clientSections?: "applicable-v1";
  /**
   * UI polish PR 3: the client PDF's wording, frozen at approval (domain/clientWording). Present: the client PDF prints no
   * advisor- or AI-workflow wording, a trade group's rationale once, no "no cash moves" boilerplate, and its trades' cash
   * apart from a planned withdrawal. Absent (a version approved before it): it reprints its words exactly as approved.
   * Read only by the client PDF. Covered by the fingerprint.
   */
  clientWording?: "plain-v1";
}

/** The client brief as a proposal presents it: what was recorded and reviewed, and what wasn't discussed. Never the private notes or the advisor's note for the analysis. */
export interface PresentedClientBrief {
  format: "discovery-brief-v1";
  answers: { question: DiscoveryQuestionId; label: string; status: "recorded" | "reviewed" | "review_stale"; answer: string; clarification?: string; reviewedAt?: string }[];
  notDiscussed: { question: DiscoveryQuestionId; label: string }[];
  conflicts: string[];
  missingDetails: string[];
  restrictionsOnFile: string[];
  counts: { answered: number; reviewed: number; stale: number; total: number };
  lastReviewedAt: string | null;
}

/** D3: results computed at approval with the shared evaluator (and recomputable from the inputs). */
export interface SnapshotResults {
  reportingCurrency: CurrencyCode;
  current: { total: number | null; byClass: { assetClass: AssetClass; value: number }[] };
  proposed: { total: number | null; byClass: { assetClass: AssetClass; value: number }[] };
  /** Units the evaluator left out, and actions it couldn't convert. */
  blocked: number;
  unresolved: number;
}

/**
 * D3: one approved version of the proposal's economic package. Append-only:
 * approving again creates the next version. Approving a version is distinct
 * from approving actions and from draft membership. A local application
 * record, not a tamper-proof book of record.
 */
export interface ApprovedSnapshot {
  id: string;
  version: number;
  approvedAt: string;
  approvedBy: { advisorId: string; name: string };
  note?: string;
  /** The alternative reviewed: its identity, scope, model pin and input basis. */
  alternative: {
    id: string;
    name: string;
    scopeAccountIds: string[] | null;
    targets: Partial<Record<AssetClass, number>>;
    model: { id: string; revision: number } | null;
    /** The accepted values and every rate the approved actions use, recorded at approval. */
    inputBasis: DraftInputBasis;
  };
  inputs: SnapshotInputs;
  results: SnapshotResults;
  /** Identifies `alternative` and `inputs` (canonical JSON hash); not a security measure. */
  fingerprint: string;
}

export interface CountryConfig {
  code: CountryCode;
  name: string;
  defaultCurrency: CurrencyCode;
  region: string;
  notes?: string;
  crossBorderReviewSuggested?: boolean;
}

export interface CurrencyConfig {
  code: CurrencyCode;
  symbol: string;
  name: string;
  decimals: number;
  group: "major" | "regional" | "custom";
}
