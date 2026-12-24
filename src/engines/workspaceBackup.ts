import { z } from "zod";
import type { AdvisorProfile, AllocationStrategy, ApprovedSecurity, ApprovedSnapshot, Disclosure, Holding, ModelRevision, Recommendation, SnapshotInputs, SourceDocument, StrategyRevision, WorkingDraft } from "@/domain/types";
import { checkLogoDataUrl, isValidAccentColor } from "@/domain/branding";
import { ACCOUNT_WORDING } from "@/domain/accountTaxonomy";
import { DELIVERY_LAYOUT } from "@/domain/deliveryLayout";
import { HOLDING_CURRENCY_LABELS } from "@/domain/holdingCurrencyLabels";
import { RECORD_LAYOUT } from "@/domain/recordLayout";
import { CLIENT_SECTIONS } from "@/domain/clientSections";
import { CLIENT_WORDING } from "@/domain/clientWording";
import { strategyRecordProblems } from "./allocationBasis";
import { normalizeHoldings } from "./normalizationEngine";
import { valuationSummary } from "./valuationTotals";
import { fxFreshness } from "./fxPolicy";
import { completenessOf } from "./importCompleteness";
import { linksNeedingReview, unresolvedFundingOf, unresolvedRecommendationLinks } from "./recommendationLinks";
import { legacyWorkingDraft } from "./allocationDesk";
import { findRevision, modelProblems, strategyProblems } from "./strategyProposals";
import { describeIssues } from "@/server/requestLimits";
import { localCalendarDay } from "@/utils/formatting";
import { snapshotIntegrity } from "./snapshotRecord";
import type { SecurityClassification } from "@/domain/classification";
import { classificationProblems } from "./securityClassification";

// Workspace backup and restore (R23a, #55)
// ----------------------------------------
// A versioned, browser-local file of the current engagement. Export writes an
// explicit allowlist of supported fields; restore validates the whole file
// (size, version, types, enums, values, unique IDs, references) before
// anything is written, previews it, and replaces the workspace only when the
// advisor confirms. The file is NOT encrypted: it is for the synthetic demo;
// real client data needs the protections in #59 first.
//
// Ownership: everything under `engagement` belongs to this client. `firm`
// (the advisor profile and branding) is shared and is kept on restore unless
// the advisor explicitly chooses the backup's.

export const BACKUP_FORMAT = "atlas-workspace-backup";
export const BACKUP_SCHEMA_VERSION = 1;
/** The saved-workspace schema (store version) the records follow. */
export const BACKUP_WORKSPACE_VERSION = 13;
/** The longest name the client list accepts (the rename dialog's limit), and so the longest a backup carries. */
export const LIST_NAME_MAX = 120;
/** Older workspace versions a backup may have, upgraded on restore. */
export const SUPPORTED_OLDER_WORKSPACE_VERSIONS = [6, 7, 8, 9, 10, 11, 12] as const;
/** The application's backup limit (UTF-8 bytes of the file); it also bounds a file read before validation. */
export const BACKUP_MAX_BYTES = 20 * 1024 * 1024;

export const BACKUP_NOTICE =
  "Not encrypted: this file holds the engagement's client and portfolio data in plain text. Use it with synthetic (demo) data only; real client data needs encrypted storage and the other protections in issue #59 first.";

export const BACKUP_OMISSIONS = [
  "Original source files (PDF, CSV and other uploads) are not included: Stratovell never stores them. Each document's name, dates, completeness and reconciliation are kept.",
  "Extracted rows and raw text of imported documents (Statement Workbench row review) are not included. The imported holdings, with their own source trace, are.",
  "The legacy security-quote cache is not included; Stratovell no longer uses it. Each holding keeps its own recorded value source and date.",
  "Generated insights are not included; they're recalculated.",
  "The disclosure library comes from the app, not the file; the proposal's selected disclosures are kept.",
  "Credentials and API keys are never part of a workspace or a backup.",
];

// ---------------------------------------------------------------------------
// Schemas. One definition per record serves both directions: strict for
// restore (unknown fields are rejected), and as the export allowlist.
// ---------------------------------------------------------------------------

// Limits match what the app itself permits: free text and lists have no
// per-field cap (the app imposes none), so only the whole file's size bounds
// them. Currency codes, enums and finite numbers are what the app writes.
const text = () => z.string();
const id = z.string().min(1);
const currency = z.string().regex(/^[A-Z]{3}$/, "Expected a three-letter currency code");
const country = z.string().min(1);
const finite = z.number().finite();
/** A timestamp the app generates (toISOString): must be a valid date. */
const date = z.string().refine((v) => Number.isFinite(Date.parse(v)), "Expected a valid date");
/** A calendar date taken from a document or entered by the advisor: kept as given (as the app does). */
const dateText = z.string();
const confidence = z.enum(["high", "medium", "low", "unknown"]);
const sourceType = z.enum(["manual", "csv", "excel", "pdf_text", "pdf_scanned", "image_screenshot", "pasted_text", "ofx_qfx", "api_feed", "custom"]);
const severity = z.enum(["info", "warning", "critical"]);
const assetClass = z.enum([
  "equity", "fixed_income", "cash", "commodity", "real_estate", "alternatives", "crypto", "private_equity", "private_credit",
  "hedge_fund", "venture", "business", "collectible", "insurance", "structured_product", "liability", "custom",
]);
const subAssetClass = z.enum([
  "us_large_cap", "us_mid_cap", "us_small_cap", "intl_developed", "emerging_markets", "global_equity", "us_treasury", "us_corporate_bond",
  "us_municipal", "intl_sovereign", "high_yield", "money_market", "cash_equivalents", "gold", "broad_commodity", "direct_real_estate", "reit",
  "private_equity_fund", "private_credit_fund", "hedge_fund", "venture_capital", "operating_business", "collectible", "btc", "eth",
  "stablecoin", "crypto_other", "annuity", "life_insurance", "structured_note", "mortgage", "consumer_debt", "business_debt", "custom", "unclassified",
]);
const assetType = z.enum([
  "stock", "etf", "mutual_fund", "bond", "treasury", "municipal_bond", "corporate_bond", "sovereign_bond", "cd", "cash", "currency", "option",
  "future", "structured_note", "annuity", "insurance_policy", "crypto", "stablecoin", "commodity", "precious_metal", "real_estate", "reit",
  "private_equity", "private_credit", "hedge_fund", "venture_investment", "business_equity", "collectible", "loan_receivable",
  "mortgage_liability", "credit_liability", "custom",
]);
const accountType = z.enum([
  "brokerage", "ira_traditional", "ira_roth", "401k", "pension", "trust", "joint", "individual", "bank_checking", "bank_savings", "custodial",
  "corporate", "foundation", "endowment", "insurance_policy_account", "annuity_account", "crypto_wallet", "real_estate_portfolio",
  "private_equity_account", "private_credit_account", "hedge_fund_account", "business_ownership", "liability_account", "custom",
]);
const liquidity = z.enum(["cash", "daily", "weekly", "monthly", "quarterly", "lockup", "illiquid"]);
const recommendationType = z.enum([
  "buy", "sell", "hold", "reduce", "increase", "rebalance", "transfer", "consolidate_accounts", "tax_loss_harvest", "improve_asset_location",
  "currency_hedge", "replace_high_fee_fund", "increase_diversification", "reduce_concentration", "raise_cash", "add_income_strategy",
  "add_downside_protection", "add_insurance_coverage", "adjust_risk_level", "refinance_liability", "pay_down_debt", "review_private_valuation",
  "review_source_data", "refresh_market_data", "request_updated_statement", "custom",
]);
const dataQualityCode = z.enum([
  "MISSING_IDENTIFIER", "MISSING_ASSET_CLASS", "MISSING_CURRENCY", "MISSING_VALUATION_DATE", "STALE_VALUATION", "MISSING_COST_BASIS",
  "MISSING_LIQUIDITY", "MISSING_TAX_TREATMENT", "MANUALLY_VALUED", "CUSTOM_REQUIRES_REVIEW", "FX_MISSING_OR_STALE", "SOURCE_NOT_VERIFIED",
  "LOW_OCR_CONFIDENCE", "STATEMENT_DATE_STALE", "ADVISOR_EDITED_VALUE", "QUANTITY_VALUE_MISMATCH", "MARKET_DATA_UNAVAILABLE",
  "MARKET_PRICE_STALE", "MOCK_PRICE_USED", "EXTERNAL_PRICE_DIFFERS_MATERIALLY", "ADVISOR_APPROVED_VALUE_MISSING", "DUPLICATE_HOLDING",
  "LIABILITY_AS_ASSET", "NEGATIVE_VALUE_REVIEW", "DOCUMENT_TOTAL_MISMATCH",
]);

function schemas(strict: boolean) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const obj = <T extends z.ZodRawShape>(shape: T) => (strict ? z.object(shape).strict() : z.object(shape));

  const identifier = obj({
    type: z.enum(["ticker", "cusip", "isin", "sedol", "figi", "lei", "internal", "wallet_address", "custom", "none"]),
    value: text(),
    exchange: text().optional(),
  });
  const sourceTrace = obj({
    sourceDocumentId: id.optional(),
    sourceType,
    page: z.number().int().nonnegative().optional(),
    rawText: text().optional(),
    extractionMethod: text().optional(),
    extractionConfidence: confidence.optional(),
    extractedAt: date.optional(),
    extractedFieldName: text().optional(),
  });
  const valuationSource = obj({
    kind: z.enum(["statement", "advisor_entered", "advisor_override", "market_data", "manual_valuation", "mock"]),
    providerId: text().optional(),
    providerName: text().optional(),
    asOf: dateText.optional(),
    confidence: confidence.optional(),
    note: text().optional(),
  });
  const dataQualityIssue = obj({ code: dataQualityCode, severity, message: text(), fieldHint: text().optional() });
  const holding = obj({
    id,
    accountId: id,
    assetName: text(),
    identifier: identifier.optional(),
    assetType: assetType.optional(),
    assetClass,
    subAssetClass: subAssetClass.optional(),
    country: country.optional(),
    region: text().optional(),
    currency,
    exchange: text().optional(),
    quantity: finite.optional(),
    price: finite.optional(),
    nativeMarketValue: finite,
    costBasis: finite.optional(),
    unrealizedGainLoss: finite.optional(),
    incomeYieldPct: finite.optional(),
    expenseRatioPct: finite.optional(),
    liquidity: liquidity.optional(),
    valuationDate: dateText.optional(),
    valuationSource,
    marketDataSource: valuationSource.optional(),
    quoteType: z.enum(["real_time", "delayed", "eod", "reference", "manual", "ocr_extracted", "advisor_entered", "mock"]).optional(),
    priceFreshness: z.enum(["live", "delayed", "eod", "stale", "manual", "mock"]).optional(),
    riskRating: z.enum(["low", "moderate", "elevated", "high"]).optional(),
    taxTreatment: text().optional(),
    restrictions: text().optional(),
    advisorNotes: text().optional(),
    dataQuality: z.array(dataQualityIssue),
    sourceTrace: sourceTrace.optional(),
    advisorVerification: z.enum(["unverified", "advisor_reviewed", "advisor_approved", "locked_for_proposal", "rejected"]),
    dataAcks: obj({ keepAsBalance: z.boolean().optional(), acceptedValuationDate: dateText.optional() }).optional(),
    proposalApprovedValue: obj({ amount: finite, currency, source: valuationSource, lockedAt: date.optional(), lockedBy: text().optional() }).optional(),
    isLiability: z.boolean().optional(),
    createdAt: date,
    updatedAt: date,
  });
  const account = obj({
    id,
    name: text(),
    type: accountType,
    institution: text().optional(),
    accountNumberMasked: text().optional(),
    custodian: text().optional(),
    baseCurrency: currency,
    country: country.optional(),
    registration: text().optional(),
    asOf: dateText.optional(),
    notes: text().optional(),
    isLiabilityAccount: z.boolean().optional(),
    // v8 (D2): the account's eligible cash and its reserve, in that line's currency.
    funding: obj({ cashHoldingId: id, reserve: finite.min(0), reserveCurrency: currency.optional() }).optional(),
    createdAt: date,
    updatedAt: date,
  });
  // Advisor UX phase 1 (additive, optional, still v11): the advisor's reviewed tax treatment of an account, never
  // inferred from its type, and a holding's explicit unknown cost basis. Older envelopes stay strict without them.
  const accountV11 = account.extend({
    taxTreatment: obj({ value: z.enum(["taxable", "tax_deferred", "tax_exempt", "unknown"]), reviewedAt: date }).optional(),
  });
  const holdingV11 = holding.extend({ costBasisUnknown: obj({ recordedAt: date }).optional() });
  const clientV10 = obj({
    id,
    fullName: text(),
    preferredName: text().optional(),
    householdName: text().optional(),
    countryOfResidence: country,
    taxResidency: country,
    reportingCountry: country,
    baseCurrency: currency,
    proposalOutputCurrency: currency,
    locale: text(),
    riskTolerance: z.enum(["conservative", "moderate", "growth", "aggressive"]),
    investmentObjective: text(),
    timeHorizonYears: finite,
    liquidityNeeds: z.enum(["low", "moderate", "high"]),
    incomeNeeds: z.enum(["none", "modest", "significant"]),
    taxSensitivity: z.enum(["low", "moderate", "high"]),
    esgPreferences: text().optional(),
    restrictedSecurities: z.array(text()).optional(),
    specialInstructions: text().optional(),
    advisorDiscoveryNotes: text().optional(),
  });
  // v11 (#109): client discovery. Each question's state, and the answers no
  // older field holds; amounts keep their own currency.
  const level = z.enum(["low", "moderate", "high"]);
  const objective = z.enum(["preserve_wealth", "generate_income", "grow_wealth", "reduce_concentration", "fund_spending"]);
  const answerState = obj({
    status: z.enum(["answered", "not_discussed"]),
    note: text().optional(),
    updatedAt: date,
    review: obj({ reviewedAt: date, answerHash: text() }).optional(),
  });
  const discovery = obj({
    answers: obj({
      objectives: answerState.optional(),
      timeHorizon: answerState.optional(),
      liquidity: answerState.optional(),
      income: answerState.optional(),
      lossWillingness: answerState.optional(),
      lossAbility: answerState.optional(),
      taxSensitivity: answerState.optional(),
      securitiesToRetain: answerState.optional(),
      restrictedInvestments: answerState.optional(),
      otherConstraints: answerState.optional(),
    }),
    objectives: obj({ primary: objective, secondary: z.array(objective) }).optional(),
    liquidity: obj({ need: z.enum(["none", "planned"]), amount: finite.min(0).optional(), currency: currency.optional(), timing: z.enum(["within_1_year", "1_to_3_years", "over_3_years"]).optional() }).optional(),
    income: obj({ need: z.enum(["none", "needed"]), amount: finite.min(0).optional(), currency: currency.optional(), frequency: z.enum(["monthly", "quarterly", "annually"]).optional() }).optional(),
    lossWillingness: level.optional(),
    lossAbility: level.optional(),
    securitiesToRetain: z.array(text()).optional(),
    otherConstraints: text().optional(),
    analysisNote: text().optional(),
  });
  const client = clientV10.extend({ discovery: discovery.optional() });
  // v12 (PR 1, docs/roadmap/DISCOVERY_ENGINE.md): Unknown and Declined states, and the new discovery questions.
  // Every new field is optional, so a v11 discovery validates unchanged; a v11 file still can't carry them.
  const answerStateV12 = answerState.extend({ status: z.enum(["answered", "not_discussed", "unknown", "declined"]) });
  const frequency = z.enum(["monthly", "quarterly", "annually"]);
  const relationship = z.enum(["client", "spouse_partner", "child", "parent", "other"]);
  const vehicle = z.enum(["individual_stocks", "etfs", "mutual_funds", "bonds_to_maturity"]);
  const stated = obj({ amount: finite.min(0).optional(), currency: currency.optional(), frequency: frequency.optional() });
  const stateFor = (keys: readonly string[]) => obj(Object.fromEntries(keys.map((k) => [k, answerStateV12.optional()])) as Record<string, z.ZodOptional<typeof answerStateV12>>);
  const discoveryV12 = discovery.extend({
    answers: stateFor([
      "objectives", "timeHorizon", "liquidity", "income", "lossWillingness", "lossAbility", "taxSensitivity", "securitiesToRetain",
      "restrictedInvestments", "otherConstraints", "household", "cashFlow", "reserve", "otherLiabilities", "outsideAssets", "retirement",
      "behaviour", "experience", "externalProfiles", "riskAssessment", "taxCircumstances", "concentrations", "preferences",
    ]),
    restrictedCategories: z.array(obj({
      kind: z.enum(["asset_class", "security_type", "industry"]),
      scheme: z.enum(["sec_sic", "advisor_category"]).optional(),
      value: text(),
      label: text(),
      appliesTo: z.enum(["new_purchases", "all_holdings"]),
    })).optional(),
    household: obj({ members: z.array(obj({
      relationship,
      age: z.number().int().min(0).max(130).optional(),
      dependant: z.boolean().optional(),
      employment: z.enum(["employed", "self_employed", "retired", "not_working", "other"]).optional(),
    })) }).optional(),
    cashFlow: obj({
      incomes: z.array(obj({
        source: z.enum(["employment", "business", "pension", "government_benefit", "rental", "other"]),
        amount: finite.min(0).optional(),
        currency: currency.optional(),
        frequency: frequency.optional(),
        stability: z.enum(["stable", "variable", "ends"]).optional(),
        endsOn: dateText.optional(),
        typicalLowYear: finite.min(0).optional(),
      })),
      essentialSpending: stated.optional(),
      discretionarySpending: stated.optional(),
    }).optional(),
    reserve: obj({ amount: finite.min(0).optional(), currency: currency.optional(), location: z.enum(["stratovell_account", "elsewhere"]).optional(), accountId: id.optional(), targetMonths: finite.min(0).optional() }).optional(),
    otherLiabilities: obj({ items: z.array(obj({
      type: z.enum(["mortgage", "loan", "credit_line", "other"]),
      balance: finite.min(0).optional(),
      currency: currency.optional(),
      payment: finite.min(0).optional(),
      paymentFrequency: frequency.optional(),
      rate: finite.optional(),
      rateType: z.enum(["fixed", "variable"]).optional(),
      resetDate: dateText.optional(),
      endDate: dateText.optional(),
    })) }).optional(),
    outsideAssets: obj({ items: z.array(obj({
      type: z.enum(["held_away_account", "property", "business_interest", "pension", "insurance_cash_value", "other"]),
      description: text().optional(),
      value: finite.optional(),
      currency: currency.optional(),
      asOf: dateText.optional(),
      source: z.enum(["statement", "client_estimate"]),
    })) }).optional(),
    retirement: obj({
      earners: z.array(obj({ relationship, retired: z.boolean().optional(), targetYear: z.number().int().optional() })),
      spendingGoal: stated.optional(),
      benefits: z.array(obj({ type: z.enum(["pension", "government"]), amount: finite.min(0).optional(), currency: currency.optional(), frequency: frequency.optional(), startYear: z.number().int().optional() })).optional(),
    }).optional(),
    behaviour: obj({
      declineResponse: z.enum(["sell_most", "sell_some", "wait", "invest_more", "not_sure"]).optional(),
      feeling: z.enum(["steady", "balance", "growth"]).optional(),
      tolerableFall: z.enum(["under_5", "5_10", "10_20", "20_30", "over_30", "not_sure"]).optional(),
      pastDecline: z.enum(["sold_most", "sold_some", "held", "bought_more", "no_experience"]).optional(),
      pastDeclineWhen: text().optional(),
    }).optional(),
    experience: obj({
      years: finite.min(0).optional(),
      products: z.array(z.enum(["individual_stocks", "funds", "bonds", "alternatives", "options_leverage"])),
      decisions: z.enum(["client", "client_with_advisor", "delegated"]).optional(),
    }).optional(),
    externalProfiles: z.array(obj({ provider: text(), date: dateText.optional(), result: text(), scale: text().optional(), documentRef: text().optional() })).optional(),
    riskAssessment: obj({ level, rationale: text(), reconciliation: text().optional() }).optional(),
    tax: obj({
      filingStatus: z.enum(["single", "joint", "separate", "head_of_household", "other"]).optional(),
      marginalRate: finite.min(0).max(100).optional(),
      expectedGains: obj({ amount: finite, currency: currency.optional() }).optional(),
      lossCarryForward: obj({ amount: finite, currency: currency.optional() }).optional(),
      charitableIntent: z.boolean().optional(),
      giftAppreciated: z.boolean().optional(),
    }).optional(),
    concentrations: obj({ positions: z.array(obj({
      key: text(),
      label: text(),
      intent: z.enum(["keep", "reduce_gradually", "reduce_now", "undecided"]),
      reasons: z.array(z.enum(["low_cost_basis", "employer_stock", "lock_up", "attachment", "other"])),
      constraints: text().optional(),
    })) }).optional(),
    preferences: obj({
      vehicles: obj({ prefer: z.array(vehicle), avoid: z.array(vehicle) }).optional(),
      management: z.enum(["passive", "active", "either"]).optional(),
      incomeProducing: z.boolean().optional(),
      homeCountry: z.boolean().optional(),
      values: text().optional(),
    }).optional(),
  });
  const clientV12 = clientV10.extend({ discovery: discoveryV12.optional() });
  const advisor = obj({
    id,
    name: text(),
    email: text(),
    firmName: text(),
    logoDataUrl: z
      .string()
      .optional()
      .superRefine((v, ctx) => {
        if (v === undefined) return;
        const check = checkLogoDataUrl(v);
        if (!check.ok) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Firm logo: ${check.reason}` });
      }),
    accentColor: z.string().optional().refine((v) => v === undefined || isValidAccentColor(v), "Firm accent color must be a six-digit hex value"),
    phone: text().optional(),
    licenseNumbers: z.array(text()).optional(),
    jurisdictions: z.array(country).optional(),
  });
  const recommendation = obj({
    id,
    title: text(),
    type: recommendationType,
    relatedAccountId: id.optional(),
    relatedHoldingId: id.optional(),
    currentValue: finite.optional(),
    proposedValue: finite.optional(),
    actionAmount: finite.optional(),
    actionAmountUnit: z.enum(["amount", "percent"]).optional(),
    currency,
    currencyReview: obj({
      legacyLabel: currency,
      calculatedIn: currency,
      status: z.enum(["open", "kept", "changed"]),
      migratedAt: date,
      resolvedAt: date.optional(),
    }).optional(),
    rationale: text(),
    clientBenefit: text().optional(),
    riskTradeoff: text().optional(),
    taxNote: text().optional(),
    complianceNote: text().optional(),
    implementationStep: text().optional(),
    priority: z.enum(["low", "medium", "high"]),
    status: z.enum(["draft", "needs_review", "approved", "excluded", "implemented"]),
    includeInPdf: z.boolean(),
    approvedByAdvisor: z.boolean(),
    sourceInsightKey: text().optional(),
    rejectionReason: text().optional(),
    rejectedAt: date.optional(),
    // v8 (D2): a proposed-only investment, and linked-replacement legs;
    // v9 (D2a): a sleeve destination pins its strategy revision and terms.
    destination: obj({
      id,
      name: text(),
      assetClass,
      accountId: id,
      currency,
      strategy: obj({
        id,
        revision: z.number().int().min(1),
        manager: text(),
        name: text(),
        minimum: finite.min(0).nullable(),
        review: obj({ note: text(), recordedAt: date }).optional(),
      }).optional(),
    }).optional(),
    linked: obj({ groupId: id, legs: z.number().int().min(1) }).optional(),
    createdAt: date,
    updatedAt: date,
  });
  // v11 (PR #110, the Claude-led workflow): who prepared it. Claude names the
  // models that answered; an example names what produced it; the other kinds
  // carry neither. Older envelopes can't carry an origin.
  const recommendationOrigin = obj({
    kind: z.enum(["claude", "advisor", "example", "unrecorded", "connector"]),
    source: z.enum(["scripted_demo", "test_provider", "sample_workspace", "test_client"]).optional(),
    models: z.array(text()).optional(),
    promptVersion: text().optional(),
    editedByAdvisorAt: date.optional(),
  }).refine(
    (o) => (o.kind === "claude" ? (o.models?.length ?? 0) > 0 && !o.source : o.kind === "example" ? !!o.source && !o.models : !o.source && !o.models),
    "A recommendation's origin is inconsistent"
  );
  // #119 (additive, optional, still v11): an allocation proposal's strategy record. The AI's weights are kept as
  // its judgment beside the weights when proposed; what approved actions achieve is always recalculated.
  const classWeight = obj({ assetClass, pct: finite.min(0).max(100) });
  const strategyQuestion = z.enum(["objectives", "timeHorizon", "liquidity", "income", "lossWillingness", "lossAbility", "taxSensitivity", "securitiesToRetain", "restrictedInvestments", "otherConstraints"]);
  const materialBasisSchema = obj({ recipe: z.number().int().positive().optional(), scope: text(), brief: text(), holdings: text(), fx: text(), funding: text().optional(), tax: text().optional() });
  // #119 review (finding 6): the same whole-record rules as creation (allowed and unique classes, coverage,
  // totals, a hold consistent with its weights, the alternative's mix); refused with the reason, before restore.
  const allocationStrategyShape = {
    outcome: z.enum(["propose", "maintain"]),
    proposedWeights: z.array(classWeight),
    currentWeights: z.array(classWeight),
    objectiveRefs: z.array(strategyQuestion),
    clientBasis: z.array(obj({ question: strategyQuestion, said: text(), supports: text() })).optional(),
    alternative: obj({ summary: text(), weights: z.array(classWeight).optional() }).optional(),
    groupIds: z.array(id),
    basis: obj({ inputRevision: text(), scopeAccountIds: z.array(id).nullable(), reportingCurrency: currency, scopeTotal: finite, material: materialBasisSchema.optional() }),
    reviews: z.array(obj({ at: date, note: text(), alternativeScope: z.array(id), material: materialBasisSchema })).optional(),
  };
  const strategyRules = (s: unknown, ctx: z.RefinementCtx) => {
    for (const problem of strategyRecordProblems(s as AllocationStrategy)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Allocation strategy: ${problem}` });
  };
  const allocationStrategy = obj(allocationStrategyShape).superRefine(strategyRules);
  // PR 5c (v13 only, unreleased): what Claude cited, by ref with its hash, and its own words kept apart.
  const citedRef = obj({ ref: text(), hash: text() });
  const allocationCitations = obj({
    schema: z.literal("stratovell-evidence-v1"),
    basis: z.array(obj({ ref: text(), hash: text(), supports: text() })),
    groups: z.array(obj({ groupId: id, evidence: z.array(citedRef), objective: citedRef.optional(), assumptions: z.array(text()), judgement: text().optional(), tradeOffs: text().optional(), unresolved: z.array(citedRef) })),
    uncertainties: z.array(text()),
    // #164 (Codex review of c8f860a): the security-specific view the decision was added under.
    sharedAs: obj({ mode: z.literal("security_specific"), named: z.array(id).min(1) }).optional(),
  });
  // PR 6b (v13 only, unreleased): an exploratory decision's reasons; absent means executable.
  const exploratory = obj({ claude: text().nullable(), stratovell: z.array(text()) });
  const allocationStrategyV13 = obj({ ...allocationStrategyShape, citations: allocationCitations.optional(), exploratory: exploratory.optional() }).superRefine(strategyRules);
  // #119: which allocation-proposal group an action implements (additive, optional, still v11).
  const recommendationV11 = recommendation.extend({ origin: recommendationOrigin.optional(), allocationStrategy: allocationStrategy.optional(), allocationLeg: obj({ groupId: id }).optional() });
  // PR 6c-1 (v13 only, unreleased): a candidate purchase: how it was named (identifiers only from OpenFIGI, the issuer and
  // SEC SIC from SEC EDGAR), Claude's suggested class, and the advisor's review. Never GICS.
  const candidateId = obj({ type: z.enum(["ticker", "isin", "cusip", "figi"]), value: text() });
  const candidateIndustry = obj({ scheme: z.enum(["sec_sic", "advisor_category", "licensed_vendor"]), code: text().optional(), label: text(), division: text().optional(), majorGroup: text().optional() });
  const candidate = obj({
    origin: z.enum(["research", "described", "approved"]),
    identifier: candidateId.optional(),
    // PR 6c-3: the approved-list entry a purchase was drafted from, as Claude saw it.
    approved: obj({ id, name: text().min(1), updatedAt: date }).optional(),
    resolution: obj({
      identifiers: obj({ figi: text().optional(), compositeFigi: text().optional(), shareClassFigi: text().optional(), cik: text().optional(), seriesId: text().optional(), classId: text().optional() }),
      issuerName: text().optional(),
      industry: candidateIndustry.optional(),
      sources: z.array(obj({ source: z.enum(["openfigi", "sec_edgar"]), retrievedAt: date })),
    }).optional(),
    description: text().optional(),
    suggested: obj({ assetClass }),
    review: obj({
      identifiedAt: date,
      identifier: candidateId.optional(),
      valuation: obj({ price: finite.positive(), currency, asOf: dateText, source: text().min(1) }),
      classification: obj({ source: z.enum(["sec_edgar", "advisor"]), assetClass, securityType: assetType, industry: candidateIndustry.optional(), advisorCategory: text().optional() }),
      reviewedAt: date,
    }).optional(),
  });
  const recommendationV13 = recommendationV11.extend({
    allocationStrategy: allocationStrategyV13.optional(),
    allocationLeg: obj({ groupId: id, exploratory: z.literal(true).optional() }).optional(),
    destination: recommendation.shape.destination.unwrap().extend({ candidate: candidate.optional() }).optional(),
    // UI polish PR 4 (8g): Claude's sentences held out of the client document (additive within v13; absent: none).
    heldSentences: z.array(text().min(1).max(4000)).max(200).optional(),
    // Release candidate: their unmatched figures and the ones the advisor confirmed (additive within v13; absent: none).
    heldFigures: z.array(text().min(1).max(200)).max(200).optional(),
    confirmedFigures: z.array(text().min(1).max(200)).max(200).optional(),
  });
  const fxRate = obj({
    base: currency,
    quote: currency,
    rate: finite.positive(),
    asOf: date,
    source: z.enum(["ECB", "Frankfurter", "Mock", "Manual"]),
    refreshedAt: date.optional(),
    notInLastRefresh: z.boolean().optional(),
  });
  const fxRefresh = obj({
    at: date,
    ok: z.boolean(),
    provider: text(),
    error: text().optional(),
    requested: z.array(currency),
    updated: z.array(text()),
    retained: z.array(text()),
    manualKept: z.array(text()),
  });
  // A record, re-evaluated against its fingerprint and lifetime after restore
  // (engines/fxPolicy); the times are checked there, not trusted here.
  const fxConfirmation = obj({
    confirmedAt: text(),
    expiresAt: text(),
    pairs: z.array(text()),
    oldestRateDate: text(),
    fingerprint: text(),
    reportingCurrency: currency,
  });
  const reconciliation = obj({
    status: z.enum(["matched", "mismatch", "unavailable"]),
    assetsStated: finite.optional(),
    assetsExtracted: finite,
    liabilitiesStated: finite.optional(),
    liabilitiesExtracted: finite,
    netWorthStated: finite.optional(),
    netWorthExtracted: finite,
    tolerance: finite,
    currency: currency.optional(),
  });
  // Metadata and an extraction summary only: never the extracted rows, raw
  // text or the file itself.
  const importCompletenessShape = {
    status: z.enum(["complete", "incomplete", "unknown"]),
    reason: z.enum(["total_mismatch", "unreadable_rows", "no_stated_total"]).optional(),
    stated: finite.optional(),
    extracted: finite.optional(),
    currency: currency.optional(),
    unreadableRows: z.number().int().nonnegative(),
  };
  const importCompleteness = obj(importCompletenessShape);
  const sourceDocument = obj({
    id,
    fileName: text(),
    sourceType,
    sizeBytes: finite.nonnegative().optional(),
    uploadedAt: date,
    institution: text().optional(),
    accountNumberMasked: text().optional(),
    statementDate: dateText.optional(),
    extractionStatus: z.enum([
      "uploaded", "extracting", "extracted", "needs_review", "market_data_pending", "market_data_enriched", "partially_reviewed",
      "verified", "saved_to_proposal", "excluded", "failed",
    ]),
    extractionConfidence: confidence.optional(),
    extractionMethod: text().optional(),
    pageCount: z.number().int().nonnegative().optional(),
    notes: text().optional(),
    extraction: obj({
      ok: z.boolean(),
      extractionMethod: text(),
      extractionMs: finite,
      documentKind: z.enum(["financial_plan_lifeview", "statement_table", "holdings_report", "generated_proposal"]).optional(),
      asOfDate: dateText.optional(),
      pageCount: z.number().int().nonnegative().optional(),
      detectedInstitution: text().optional(),
      reconciliation: reconciliation.optional(),
    }).optional(),
    importCompleteness: importCompleteness.optional(),
    marketDataEnriched: z.boolean().optional(),
    advisorVerified: z.boolean().optional(),
  });
  // Import review (the review of c2de17a; additive, optional, still v11): an import whose entered values the stated
  // total can't include stays unresolved, with that reason. Older envelopes stay strict without it.
  // The review of bad7482 (additive, optional, still v11): an import whose accounts are in different currencies keeps
  // its totals by currency, never one sum; a reconciliation records that its total was printed in cents. The review of
  // 46fa4f4 (additive, optional, still v11): a household total that could not be compared, kept in its own currency.
  const currencySubtotal = obj({ currency, stated: finite.optional(), extracted: finite });
  const printedTotal = obj({ amount: finite, currency: currency.optional() });
  // The review of c692215 (additive, optional, still v11): why an account total's currency couldn't be established.
  const currencyProblem = z.union([obj({ kind: z.literal("conflict"), currencies: z.array(currency) }), obj({ kind: z.literal("unknown"), holdingCurrencies: z.array(currency) })]);
  const sourceDocumentV11 = sourceDocument.extend({
    extraction: obj({
      ok: z.boolean(),
      extractionMethod: text(),
      extractionMs: finite,
      documentKind: z.enum(["financial_plan_lifeview", "statement_table", "holdings_report", "generated_proposal"]).optional(),
      asOfDate: dateText.optional(),
      pageCount: z.number().int().nonnegative().optional(),
      detectedInstitution: text().optional(),
      reconciliation: reconciliation.extend({ statedInCents: z.boolean().optional(), byCurrency: z.array(currencySubtotal).optional(), uncomparedHouseholdTotal: printedTotal.optional(), currencyProblem: currencyProblem.optional() }).optional(),
    }).optional(),
    importCompleteness: obj({
      ...importCompletenessShape,
      reason: z.enum(["total_mismatch", "unreadable_rows", "no_stated_total", "total_unverified"]).optional(),
      unverifiedRows: z.number().int().positive().optional(),
      otherCurrencies: z.array(currency).optional(),
      byCurrency: z.array(currencySubtotal).optional(),
      uncomparedHouseholdTotal: printedTotal.optional(),
      // #140 (additive, optional, still v11): why an unknown completeness's total couldn't be checked (its currency).
      currencyProblem: currencyProblem.optional(),
    }).optional(),
  });
  const section = obj({ key: text(), label: text(), enabled: z.boolean(), required: z.boolean().optional() });
  const proposal = obj({
    id,
    clientId: id,
    advisorId: id,
    title: text(),
    createdAt: date,
    updatedAt: date,
    approvalStatus: z.enum(["draft", "in_review", "advisor_approved", "delivered"]),
    sections: z.array(section),
    recommendationIds: z.array(id),
    assumptionIds: z.array(id),
    disclosureIds: z.array(id),
    notes: text().optional(),
  });
  const dismissedInsight = obj({ key: text(), title: text(), reason: text().optional(), dismissedAt: date });
  const pdfJob = obj({
    id,
    proposalId: id,
    variant: z.enum(["draft", "final"]),
    startedAt: date,
    completedAt: date.optional(),
    status: z.enum(["pending", "running", "succeeded", "failed"]),
    filename: text().optional(),
    errorMessage: text().optional(),
    warnings: z.array(text()).optional(),
  });
  // Versions before v11 validate the client without discovery.
  const engagement = obj({
    client: clientV10,
    accounts: z.array(account),
    holdings: z.array(holding),
    recommendations: z.array(recommendation),
    fxRates: z.array(fxRate),
    fxRefresh: fxRefresh.nullable(),
    fxConfirmation: fxConfirmation.nullable(),
    sourceDocuments: z.array(sourceDocument),
    proposal,
    proposalSections: z.array(section),
    dismissedInsights: z.array(dismissedInsight),
    pdfHistory: z.array(pdfJob),
    // Recommendations whose holding or account was removed (engines/
    // recommendationLinks), recorded so restore can tell them from corruption.
    unresolvedLinks: z.array(obj({ recommendationId: id, holdingId: id.optional(), accountId: id.optional() })),
  });
  // v7 (D1): the working draft. Targets are percentages of the scope.
  const inputValue = obj({ holdingId: id, accountId: id, amount: finite, currency, sourceKind: text(), date: dateText.nullable() });
  const inputRate = obj({ base: currency, quote: currency, rate: finite, asOf: text(), source: text() });
  const workingDraftV8 = obj({
    id,
    name: text(),
    scopeAccountIds: z.array(id).nullable(),
    memberIds: z.array(id),
    targets: z.partialRecord(assetClass, finite.min(0).max(100)),
    inputBasis: obj({ recordedAt: date, reportingCurrency: currency, fingerprint: text(), values: z.array(inputValue), rates: z.array(inputRate) }).nullable(),
    createdAt: date,
    updatedAt: date,
  });
  // v9 (D2a): the model revision an alternative is pinned to.
  const workingDraft = workingDraftV8.extend({ model: obj({ id, revision: z.number().int().min(1) }).nullable().optional() });
  // v8 (D2): inactive alternatives, each a working draft of its own actions.
  const engagementV7 = engagement.extend({ workingDraft: workingDraftV8 });
  // Removed or reclassified eligible cash and removed destination accounts
  // are declared like other removed links, so restore can tell them from corruption.
  const recommendationV8 = recommendation.extend({ destination: obj({ id, name: text(), assetClass, accountId: id, currency }).optional() });
  const engagementV8 = engagementV7.extend({
    recommendations: z.array(recommendationV8),
    alternatives: z.array(workingDraftV8),
    unresolvedLinks: z.array(obj({ recommendationId: id, holdingId: id.optional(), accountId: id.optional(), destinationAccountId: id.optional() })),
    unresolvedFunding: z.array(obj({ accountId: id, cashHoldingId: id, reason: z.enum(["removed", "not_cash", "reserve_currency"]) })),
  });
  // v9 (D2a): the library of immutable strategy and model revisions.
  const revision = z.number().int().min(1);
  const provenance = z.enum(["synthetic", "custom"]);
  const strategyRevision = obj({
    id,
    revision,
    manager: text(),
    name: text(),
    strategyType: text(),
    currency,
    minimum: finite.min(0).nullable(),
    fees: z.array(obj({ kind: z.enum(["manager", "platform", "advisor", "instrument", "all_in"]), rateBps: finite.min(0), basis: text() })),
    mix: obj({ weights: z.partialRecord(assetClass, finite.min(0).max(100)), source: text(), asOf: text() }).nullable(),
    provenance,
    createdAt: date,
  });
  const modelRevision = obj({
    id,
    revision,
    name: text(),
    kind: z.enum(["asset_class", "strategy"]),
    assetWeights: z.partialRecord(assetClass, finite.min(0).max(100)).optional(),
    strategyWeights: z.array(obj({ strategyId: id, strategyRevision: revision, weight: finite.min(0).max(100) })).optional(),
    cashWeight: finite.min(0).max(100).optional(),
    provenance,
    createdAt: date,
  });
  const engagementV9 = engagementV8.extend({
    recommendations: z.array(recommendation),
    workingDraft,
    alternatives: z.array(workingDraft),
    strategies: z.array(strategyRevision),
    models: z.array(modelRevision),
  });
  // v10 (D3): approved versions. Each freezes the records the evaluator and
  // the template read, with the same schemas, so restore checks them as
  // strictly as the live workspace (and recomputes their fingerprints).
  const disclosure = obj({
    id,
    jurisdiction: text().optional(),
    category: z.enum([
      "general", "no_guarantee", "tax_legal", "data_source", "valuation", "market_data", "delayed_quote", "mock_fallback", "fx", "alternatives",
      "illiquid", "crypto", "cross_border", "advisor_approval", "ocr_extraction", "statement_data", "fees", "conflicts", "not_an_offer",
      "client_information", "held_away",
    ]),
    title: text(),
    body: text(),
    required: z.boolean(),
  });
  const classTotals = obj({ total: finite.nullable(), byClass: z.array(obj({ assetClass, value: finite })) });
  // v11 (#109, PR #110 review): the client brief a version presents, frozen at approval. Older versions have none.
  const questionId = z.enum(["objectives", "timeHorizon", "liquidity", "income", "lossWillingness", "lossAbility", "taxSensitivity", "securitiesToRetain", "restrictedInvestments", "otherConstraints"]);
  const count = z.number().int().min(0);
  const presentedBrief = obj({
    format: z.literal("discovery-brief-v1"),
    answers: z.array(obj({ question: questionId, label: text(), status: z.enum(["recorded", "reviewed", "review_stale"]), answer: text(), clarification: text().optional(), reviewedAt: date.optional() })),
    notDiscussed: z.array(obj({ question: questionId, label: text() })),
    conflicts: z.array(text()),
    missingDetails: z.array(text()),
    restrictionsOnFile: z.array(text()),
    counts: obj({ answered: count, reviewed: count, stale: count, total: count }),
    lastReviewedAt: date.nullable(),
  });
  const snapshotOf = (clientSchema: typeof clientV10 | typeof client | typeof clientV12, withBrief = false) => obj({
    id,
    version: z.number().int().min(1),
    approvedAt: date,
    approvedBy: obj({ advisorId: id, name: text() }),
    note: text().optional(),
    alternative: obj({
      id,
      name: text(),
      scopeAccountIds: z.array(id).nullable(),
      targets: z.partialRecord(assetClass, finite.min(0).max(100)),
      model: obj({ id, revision }).nullable(),
      inputBasis: obj({ recordedAt: date, reportingCurrency: currency, fingerprint: text(), values: z.array(inputValue), rates: z.array(inputRate) }),
    }),
    inputs: obj({
      client: clientSchema,
      advisor,
      accounts: z.array(withBrief ? accountV11 : account),
      holdings: z.array(withBrief ? holdingV11 : holding),
      recommendations: z.array(withBrief ? recommendationV11 : recommendation),
      proposal,
      sections: z.array(section),
      disclosures: z.array(disclosure),
      fxRates: z.array(fxRate),
      fxConfirmation: fxConfirmation.nullable(),
      sourceDocuments: z.array(withBrief ? sourceDocumentV11 : sourceDocument),
      models: z.array(modelRevision),
      strategies: z.array(strategyRevision),
      // Codex's review of 54743d3 (finding 3): a version approved from then on names the accounts table's wording.
      // Proposal delivery: a version approved from then on names its client document's layout.
      // #137: and its holdings appendix's currency labels.
      ...(withBrief
        ? {
            clientBrief: presentedBrief.optional(),
            accountWording: z.literal(ACCOUNT_WORDING).optional(),
            deliveryLayout: z.literal(DELIVERY_LAYOUT).optional(),
            holdingCurrencyLabels: z.literal(HOLDING_CURRENCY_LABELS).optional(),
          }
        : {}),
      // PR 2 (v12, not yet released): a version approved from then on freezes the overall risk assessment it presents.
      ...(clientSchema === clientV12 ? { riskAssessment: z.union([obj({ level, reviewedAt: date }), obj({ level: z.null() })]).optional() } : {}),
    }),
    results: obj({ reportingCurrency: currency, current: classTotals, proposed: classTotals, blocked: z.number().int().min(0), unresolved: z.number().int().min(0) }),
    fingerprint: text(),
  });
  // A document generated from a version names it.
  const pdfJobV10 = pdfJob.extend({ snapshotId: id.optional(), snapshotVersion: z.number().int().min(1).optional() });
  const snapshotV10 = snapshotOf(clientV10);
  const engagementV10 = engagementV9.extend({ pdfHistory: z.array(pdfJobV10), snapshots: z.array(snapshotV10) });
  // v11 (#109): the client's discovery, also frozen in versions approved from now on.
  const snapshot = snapshotOf(client, true);
  // Task 7b: a document records which kind it is, so a version's issued client proposal no longer depends on its filename.
  const pdfJobV11 = pdfJobV10.extend({ documentType: z.enum(["client_proposal", "advisor_record"]).optional() });
  const engagementV11 = engagementV10.extend({ client, pdfHistory: z.array(pdfJobV11), accounts: z.array(accountV11), holdings: z.array(holdingV11), recommendations: z.array(recommendationV11), snapshots: z.array(snapshot), sourceDocuments: z.array(sourceDocumentV11) });
  // v12 (PR 1): the discovery questions and states; versions approved from now on freeze them too. A v11 version
  // validates under v12 unchanged (every new field optional), so it restores byte-identical.
  const snapshotV12 = snapshotOf(clientV12, true);
  const engagementV12 = engagementV11.extend({ client: clientV12, snapshots: z.array(snapshotV12) });
  // v13 (PR 3): one classification per security (spec 7.1). Each record is checked by the same rules the store applies
  // (an industry only on single-company equity, fund weights within their coverage, no Claude source), and the industry
  // scheme is SEC SIC, the advisor's own category or a licensed provider: never GICS.
  const classificationProvenance = obj({
    status: z.enum(["verified", "advisor_entered", "ai_suggested", "unknown"]),
    source: z.enum(["statement", "advisor", "sec_edgar", "sec_nport", "openfigi", "licensed_vendor", "synthetic_fixture", "claude"]),
    sourceDetail: text().optional(),
    methodology: text().optional(),
    effectiveDate: dateText.optional(),
    retrievedAt: date.optional(),
    reviewedBy: z.literal("advisor").optional(),
    reviewedAt: date.optional(),
  });
  const industry = obj({ scheme: z.enum(["sec_sic", "advisor_category", "licensed_vendor"]), code: text().optional(), label: text(), division: text().optional(), majorGroup: text().optional() });
  const fixedIncome = obj({ kind: z.enum(["government", "agency", "municipal", "corporate", "securitized", "mixed"]), issuerCountry: country.optional() });
  const fund = obj({
    asOf: dateText,
    source: text(),
    method: z.enum(["holdings", "country_weights", "currency_weights"]),
    coveragePct: finite,
    weights: z.array(obj({ dimension: z.enum(["asset_class", "country", "currency", "issuer_type"]), bucket: text(), pct: finite })),
    topHoldings: z.array(obj({ key: text(), name: text(), pct: finite })).optional(),
    caveat: text().optional(),
  });
  const correctable = z.enum(["securityType", "assetClass", "issuerCountry", "currency", "industry", "fixedIncome"]);
  const suggested = obj({ securityType: assetType.optional(), assetClass: assetClass.optional(), issuerCountry: country.optional(), currency: currency.optional(), industry: industry.optional(), fixedIncome: fixedIncome.optional() });
  const classification = obj({
    key: id,
    securityType: assetType,
    assetClass,
    issuerName: text().optional(),
    identifiers: obj({ figi: text().optional(), compositeFigi: text().optional(), shareClassFigi: text().optional(), cik: text().optional(), seriesId: text().optional(), classId: text().optional() }).optional(),
    issuerCountry: country.optional(),
    issuerLocationCode: text().optional(),
    currency: currency.optional(),
    industry: industry.optional(),
    fixedIncome: fixedIncome.optional(),
    fund: fund.optional(),
    provenance: classificationProvenance,
    corrections: z.array(obj({ at: date, field: correctable, from: z.unknown().optional(), to: z.unknown().optional(), reason: text() })),
    suggestion: obj({ fields: suggested, provenance: obj({ status: z.literal("ai_suggested"), source: z.literal("claude") }), at: date }).optional(),
  }).superRefine((c, ctx) => {
    for (const message of classificationProblems(c as SecurityClassification)) ctx.addIssue({ code: "custom", message });
  });
  // PR 4: a version approved from then on freezes the classifications its exposure reads (same strict record schema).
  // PR 7: and the documents' evidence layout marker. Final usability task 8: and the client PDF's section choice marker.
  const snapshotV13 = snapshotV12.extend({
    inputs: snapshotV12.shape.inputs.extend({
      classifications: z.array(classification).optional(),
      recommendations: z.array(recommendationV13),
      recordLayout: z.literal(RECORD_LAYOUT).optional(),
      clientSections: z.literal(CLIENT_SECTIONS).optional(),
      clientWording: z.literal(CLIENT_WORDING).optional(),
    }),
  });
  // PR 6c-3 (v13 only, unreleased, optional): the advisor's approved list, with the review rules of a candidate.
  const approvedSecurity = obj({
    id,
    name: text().min(1),
    identifier: candidateId,
    valuation: obj({ price: finite.positive(), currency, asOf: dateText, source: text().min(1) }),
    classification: obj({ source: z.literal("advisor"), assetClass, securityType: assetType, industry: candidateIndustry.optional(), advisorCategory: text().optional() }),
    updatedAt: date,
  });
  const engagementV13 = engagementV12.extend({ classifications: z.array(classification), recommendations: z.array(recommendationV13), snapshots: z.array(snapshotV13), approvedList: z.array(approvedSecurity).max(100).optional() });
  const listNameSchema = z
    .string()
    .min(1)
    .max(LIST_NAME_MAX)
    .refine((s) => s.trim() === s && s.length > 0, "must not start or end with spaces");
  const envelopeOf = <E extends z.ZodTypeAny, V extends number>(e: E, version: V) =>
    obj({
      format: z.literal(BACKUP_FORMAT),
      schemaVersion: z.literal(BACKUP_SCHEMA_VERSION),
      workspaceVersion: z.literal(version),
      exportedAt: date,
      notice: text(),
      omitted: z.array(text()),
      engagement: e,
      firm: obj({ advisor }),
    });
  // Older envelopes validate their own records strictly, so an older file can't carry newer fields.
  const accountV7 = account.omit({ funding: true });
  const recommendationV7 = recommendation.omit({ destination: true, linked: true });
  const olderEngagement = engagement.extend({ accounts: z.array(accountV7), recommendations: z.array(recommendationV7) });
  return {
    // UI polish PR 7: the advisor's name for the client in the client list, written only when the client has one, so a
    // backup without one is byte-identical to the format before. Version 13 files only; older ones can't carry it.
    envelope: envelopeOf(engagementV13, BACKUP_WORKSPACE_VERSION).extend({ listName: listNameSchema.optional() }),
    envelopeV12: envelopeOf(engagementV12, 12),
    envelopeV11: envelopeOf(engagementV11, 11),
    envelopeV10: envelopeOf(engagementV10, 10),
    envelopeV9: envelopeOf(engagementV9, 9),
    envelopeV8: envelopeOf(engagementV8, 8),
    envelopeV7: envelopeOf(olderEngagement.extend({ workingDraft: workingDraftV8 }), 7),
    envelopeV6: envelopeOf(olderEngagement, 6),
    engagement: engagementV13,
    advisor,
    snapshot: snapshotV13,
    snapshotInputs: snapshotV13.shape.inputs,
    discovery: discoveryV12,
  };
}

const STRICT = schemas(true);
const ALLOW = schemas(false);

export type WorkspaceBackup = z.infer<typeof STRICT.envelope>;

/** The client's name in the client list that a backup carries, or null (none, or an older backup). */
export const backupListName = (backup: WorkspaceBackup): string | null => backup.listName ?? null;

/** The name an export writes: the advisor's own name for the client, trimmed; none when it is empty. */
const listNameOf = (name: string | null | undefined) => name?.trim() || undefined;

/**
 * #159 review: whether a client's discovery would pass the check backups and approved versions apply, as an export
 * applies it (the allow-list projection, then the strict schema). The store refuses an edit that would fail it, so no
 * recorded answer can make a workspace unexportable or an approved version unissuable.
 */
export function discoveryProblem(discovery: unknown): string | null {
  if (discovery === undefined) return null;
  const r = STRICT.discovery.safeParse(allowlisted(ALLOW.discovery, discovery));
  return r.success ? null : describeIssues(r.error.issues, "discovery");
}
export type BackupEngagement = WorkspaceBackup["engagement"];

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/**
 * Keeps only the fields a schema names, at every depth (the export allowlist).
 * Zod 4 keeps `.refine`/`.superRefine` on the schema itself rather than wrapping
 * it, so an object with a refinement is still walked as that object; a
 * transform becomes a pipe, which is walked by the shape it accepts (`in`), as
 * Zod 3's `ZodEffects.innerType()` was.
 */
function allowlisted(schema: z.ZodTypeAny, value: unknown): unknown {
  if (value === undefined || value === null) return value;
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) return allowlisted(schema.unwrap() as z.ZodTypeAny, value);
  if (schema instanceof z.ZodPipe) return allowlisted((schema.in instanceof z.ZodTransform ? schema.out : schema.in) as z.ZodTypeAny, value);
  if (schema instanceof z.ZodArray) return Array.isArray(value) ? value.map((v) => allowlisted(schema.element as z.ZodTypeAny, v)) : value;
  if (schema instanceof z.ZodObject) {
    if (typeof value !== "object") return value;
    const out: Record<string, unknown> = {};
    for (const [k, s] of Object.entries(schema.shape as Record<string, z.ZodTypeAny>)) {
      const v = (value as Record<string, unknown>)[k];
      if (v !== undefined) out[k] = allowlisted(s, v);
    }
    return out;
  }
  return value;
}

/** What a workspace holds (the store's data, without its actions). */
export interface WorkspaceData {
  client: BackupEngagement["client"];
  advisor: AdvisorProfile;
  accounts: BackupEngagement["accounts"];
  holdings: Holding[];
  fxRates: BackupEngagement["fxRates"];
  recommendations: BackupEngagement["recommendations"];
  sourceDocuments: SourceDocument[];
  proposal: BackupEngagement["proposal"];
  proposalSections: BackupEngagement["proposalSections"];
  dismissedInsights: BackupEngagement["dismissedInsights"];
  pdfHistory: BackupEngagement["pdfHistory"];
  fxRefresh: BackupEngagement["fxRefresh"];
  fxConfirmation: BackupEngagement["fxConfirmation"];
  workingDraft: WorkingDraft;
  alternatives: WorkingDraft[];
  strategies: StrategyRevision[];
  models: ModelRevision[];
  /** D3: the engagement's approved versions (append-only). */
  snapshots: ApprovedSnapshot[];
  /** PR 3: one classification per security. */
  classifications: SecurityClassification[];
  /** PR 6c-3: the advisor's approved list (absent from older workspaces). */
  approvedList?: ApprovedSecurity[];
}

/**
 * D3: an approved version's inputs through the backup's own allowlist, so the
 * frozen record holds exactly what a backup keeps and restores byte-identical.
 */
export const projectSnapshotInputs = (inputs: SnapshotInputs): SnapshotInputs => structuredClone(allowlisted(ALLOW.snapshotInputs, inputs)) as SnapshotInputs;

export type SnapshotCheck = { ok: true; snapshot: ApprovedSnapshot } | { ok: false; error: string };

/**
 * D3: a version received from a browser (the final-PDF route): its shape,
 * checked strictly like a restore, then its fingerprint and results
 * recomputed from its own inputs. Never throws.
 */
export function checkSnapshot(raw: unknown): SnapshotCheck {
  const parsed = STRICT.snapshot.safeParse(raw);
  if (!parsed.success) return { ok: false, error: `Not a valid approved version: ${describeIssues(parsed.error.issues, "version")}.` };
  const snapshot = parsed.data as ApprovedSnapshot;
  const problem = snapshotIntegrity(snapshot);
  return problem ? { ok: false, error: `${problem} It may have been changed outside Stratovell.` } : { ok: true, snapshot };
}

/** The backup of a workspace at `now`, with the client's name in the client list when it has one of its own. */
export function createBackup(state: WorkspaceData, now: Date, opts: { listName?: string | null } = {}): WorkspaceBackup {
  const listName = listNameOf(opts.listName);
  const resolvable = (d: WorkingDraft): WorkingDraft => ({
    ...d,
    memberIds: d.memberIds.filter((id) => state.recommendations.some((r) => r.id === id)),
    scopeAccountIds: d.scopeAccountIds?.filter((id) => state.accounts.some((a) => a.id === id)) ?? null,
  });
  const sourceDocuments = state.sourceDocuments.map((d) => ({
    ...d,
    // Frozen here: the restored document has no extracted rows to derive it
    // from, and an incomplete import must keep blocking the final PDF.
    importCompleteness: d.importCompleteness ?? completenessOf(d),
  }));
  const engagement = {
    client: state.client,
    accounts: state.accounts,
    holdings: state.holdings,
    recommendations: state.recommendations,
    fxRates: state.fxRates,
    fxRefresh: state.fxRefresh ?? null,
    fxConfirmation: state.fxConfirmation ?? null,
    sourceDocuments,
    proposal: state.proposal,
    proposalSections: state.proposalSections,
    dismissedInsights: state.dismissedInsights,
    // A running or pending job was orphaned by a closed tab (as in the v2 migration).
    pdfHistory: state.pdfHistory.filter((j) => j.status === "succeeded" || j.status === "failed"),
    unresolvedLinks: unresolvedRecommendationLinks(state),
    unresolvedFunding: unresolvedFundingOf(state),
    // Only references that still resolve: a deleted recommendation or account
    // leaves the draft (in the app it is just ignored, so Undo can restore it).
    workingDraft: resolvable(state.workingDraft),
    alternatives: state.alternatives.map(resolvable),
    strategies: state.strategies,
    models: state.models,
    snapshots: state.snapshots,
    classifications: state.classifications ?? [],
    // Written only when the advisor has an approved list, so a backup without
    // one stays byte-identical to the format before the list existed.
    ...(state.approvedList?.length ? { approvedList: state.approvedList } : {}),
  };
  return {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    workspaceVersion: BACKUP_WORKSPACE_VERSION,
    exportedAt: now.toISOString(),
    notice: BACKUP_NOTICE,
    omitted: BACKUP_OMISSIONS,
    engagement: allowlisted(ALLOW.engagement, engagement) as BackupEngagement,
    firm: { advisor: allowlisted(ALLOW.advisor, state.advisor) as WorkspaceBackup["firm"]["advisor"] },
    ...(listName ? { listName } : {}),
  };
}

export const serializeBackup = (b: WorkspaceBackup) => JSON.stringify(b, null, 2);

/** An import's completeness as readiness sees it (stored, or derived for older imports). */
export const importCompletenessOf = (d: SourceDocument) => d.importCompleteness ?? completenessOf(d);

export type ExportedBackup = { ok: true; text: string; fileName: string; backup: WorkspaceBackup } | { ok: false; errors: string[] };

/**
 * The export contract: the exact text to download, checked by the same
 * validation a restore applies (including its UTF-8 size), so a file Atlas
 * writes can always be restored. Nothing is truncated or dropped to pass;
 * when it can't pass, the reasons say what to change. Never throws.
 */
export function exportBackup(state: WorkspaceData, now: Date, opts: { disclosureIds: string[]; listName?: string | null }): ExportedBackup {
  let backup: WorkspaceBackup;
  let text: string;
  try {
    backup = createBackup(state, now, { listName: opts.listName });
    text = serializeBackup(backup);
  } catch (err) {
    return { ok: false, errors: [`The backup couldn't be created (${(err as Error).message}). Nothing was exported or changed.`] };
  }
  const bytes = byteLength(text);
  if (bytes > BACKUP_MAX_BYTES) {
    return {
      ok: false,
      errors: [
        `The backup would be ${(bytes / 1024 / 1024).toFixed(1)} MB; the limit is ${BACKUP_MAX_BYTES / 1024 / 1024} MB. Shorten very long notes or remove records you no longer need, then export again. Nothing was exported or changed.`,
      ],
    };
  }
  const check = parseBackup(text, opts);
  if (!check.ok) {
    return { ok: false, errors: [...check.errors.map((e) => withRecordName(e, backup)), "Fix these in the workspace, then export again. Nothing was exported or changed."] };
  }
  return { ok: true, text, fileName: backupFileName(now), backup: check.backup };
}

// "engagement.holdings.3.nativeMarketValue: ..." -> names the record, so the advisor can find it.
function withRecordName(error: string, backup: WorkspaceBackup): string {
  const m = /^engagement\.(holdings|accounts|recommendations|sourceDocuments)\.(\d+)\./.exec(error);
  if (!m) return error;
  const list = backup.engagement[m[1] as "holdings"] as unknown as Record<string, unknown>[];
  const rec = list[Number(m[2])];
  const name = (rec?.assetName ?? rec?.name ?? rec?.title ?? rec?.fileName) as string | undefined;
  const kind = ({ holdings: "Holding", accounts: "Account", recommendations: "Recommendation", sourceDocuments: "Source document" } as Record<string, string>)[m[1]];
  return name ? `${kind} "${name}": ${error}` : error;
}

/** Reads and validates a chosen file; never throws (an unreadable file is reported). */
export async function readBackupFile(file: Pick<File, "size" | "name" | "text">, opts: { disclosureIds: string[] }): Promise<ParsedBackup> {
  if (file.size > BACKUP_MAX_BYTES) {
    return { ok: false, errors: [`${file.name} is larger than ${BACKUP_MAX_BYTES / 1024 / 1024} MB, so it isn't a Stratovell workspace backup.`] };
  }
  let text: string;
  try {
    text = await file.text();
  } catch (err) {
    return { ok: false, errors: [`${file.name} couldn't be read (${(err as Error).message || "unknown error"}).`] };
  }
  return parseBackup(text, opts);
}

/**
 * A generic name: no client or household identity, the viewer's local date. Final usability task 8b: the display name
 * (earlier exports were atlas-workspace-backup-<date>.json). Restore reads a file's text only, never its name, so a file
 * under the old name, or one the advisor renamed, restores the same; the format value (BACKUP_FORMAT) is unchanged.
 */
export const backupFileName = (now: Date = new Date()) => `stratovell-backup-${localCalendarDay(now)}.json`;

// ---------------------------------------------------------------------------
// Restore: validate everything first
// ---------------------------------------------------------------------------

export type ParsedBackup = { ok: true; backup: WorkspaceBackup } | { ok: false; errors: string[] };

const byteLength = (s: string) => new TextEncoder().encode(s).length;

export function parseBackup(text: string, opts: { disclosureIds: string[] }): ParsedBackup {
  if (byteLength(text) > BACKUP_MAX_BYTES) return { ok: false, errors: [`The file is larger than ${BACKUP_MAX_BYTES / 1024 / 1024} MB, so it isn't a Stratovell workspace backup.`] };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, errors: ["The file isn't valid JSON, so it can't be a Stratovell workspace backup."] };
  }
  const head = raw as Record<string, unknown> | null;
  if (!head || typeof head !== "object" || head.format !== BACKUP_FORMAT) return { ok: false, errors: ["This is not a Stratovell workspace backup."] };
  const newer =
    (typeof head.schemaVersion === "number" && head.schemaVersion > BACKUP_SCHEMA_VERSION) ||
    (typeof head.workspaceVersion === "number" && head.workspaceVersion > BACKUP_WORKSPACE_VERSION);
  if (newer) return { ok: false, errors: ["This backup was made by a newer version of Stratovell. Nothing was restored."] };
  const older = (SUPPORTED_OLDER_WORKSPACE_VERSIONS as readonly unknown[]).includes(head.workspaceVersion);
  if (head.schemaVersion !== BACKUP_SCHEMA_VERSION || (head.workspaceVersion !== BACKUP_WORKSPACE_VERSION && !older)) {
    return { ok: false, errors: [`This backup's version (${String(head.schemaVersion)}/${String(head.workspaceVersion)}) is not supported. Nothing was restored.`] };
  }
  // Each line bounded, so a hostile file can't produce an unbounded message (#86).
  const issues = (e: z.ZodError) => ({ ok: false as const, errors: e.issues.slice(0, 20).map((i) => describeIssues([i], "file")) });
  let backup: WorkspaceBackup;
  if (head.workspaceVersion === 6) {
    // A v6 backup is validated as v6 (unknown fields still rejected), then
    // upgraded like the store's v7–v10 migrations: its draft holds the
    // approved recommendations in saved order, with no other alternatives.
    // Deterministic: dated by the export.
    const v6 = STRICT.envelopeV6.safeParse(raw);
    if (!v6.success) return issues(v6.error);
    const e = v6.data.engagement;
    backup = { ...v6.data, workspaceVersion: BACKUP_WORKSPACE_VERSION, engagement: { ...e, workingDraft: legacyWorkingDraft(e.recommendations as Recommendation[], v6.data.exportedAt), alternatives: [], unresolvedFunding: [], strategies: [], models: [], snapshots: [], classifications: [] } } as WorkspaceBackup;
  } else if (head.workspaceVersion === 7) {
    // v7 → v10: no other alternatives, no funding rules, D2 actions, library or approved versions yet.
    const v7 = STRICT.envelopeV7.safeParse(raw);
    if (!v7.success) return issues(v7.error);
    backup = { ...v7.data, workspaceVersion: BACKUP_WORKSPACE_VERSION, engagement: { ...v7.data.engagement, alternatives: [], unresolvedFunding: [], strategies: [], models: [], snapshots: [], classifications: [] } } as WorkspaceBackup;
  } else if (head.workspaceVersion === 8) {
    // v8 → v10: an empty strategy/model library; no alternative is pinned to a model; no approved versions.
    const v8 = STRICT.envelopeV8.safeParse(raw);
    if (!v8.success) return issues(v8.error);
    backup = { ...v8.data, workspaceVersion: BACKUP_WORKSPACE_VERSION, engagement: { ...v8.data.engagement, strategies: [], models: [], snapshots: [], classifications: [] } } as WorkspaceBackup;
  } else if (head.workspaceVersion === 12) {
    // v12 → v13: no classifications yet. Everything else, approved versions included, restores unchanged.
    const v12 = STRICT.envelopeV12.safeParse(raw);
    if (!v12.success) return issues(v12.error);
    backup = { ...v12.data, workspaceVersion: BACKUP_WORKSPACE_VERSION, engagement: { ...v12.data.engagement, classifications: [] } } as WorkspaceBackup;
  } else if (head.workspaceVersion === 11) {
    // v11 → v12: the new discovery questions are "Not discussed yet"; recorded answers, reviews and versions are unchanged.
    const v11 = STRICT.envelopeV11.safeParse(raw);
    if (!v11.success) return issues(v11.error);
    backup = { ...v11.data, workspaceVersion: BACKUP_WORKSPACE_VERSION, engagement: { ...v11.data.engagement, classifications: [] } } as WorkspaceBackup;
  } else if (head.workspaceVersion === 10) {
    // v10 → v11: no discovery recorded; every question is "Not discussed yet". Approved versions restore unchanged.
    const v10 = STRICT.envelopeV10.safeParse(raw);
    if (!v10.success) return issues(v10.error);
    backup = { ...v10.data, workspaceVersion: BACKUP_WORKSPACE_VERSION, engagement: { ...v10.data.engagement, classifications: [] } } as WorkspaceBackup;
  } else if (head.workspaceVersion === 9) {
    // v9 → v11: no approved versions yet; earlier documents name none.
    const v9 = STRICT.envelopeV9.safeParse(raw);
    if (!v9.success) return issues(v9.error);
    backup = { ...v9.data, workspaceVersion: BACKUP_WORKSPACE_VERSION, engagement: { ...v9.data.engagement, snapshots: [], classifications: [] } } as WorkspaceBackup;
  } else {
    const parsed = STRICT.envelope.safeParse(raw);
    if (!parsed.success) return issues(parsed.error);
    backup = parsed.data;
  }
  const errors = referenceErrors(backup.engagement, new Set(opts.disclosureIds));
  return errors.length > 0 ? { ok: false, errors: errors.slice(0, 20) } : { ok: true, backup };
}

function referenceErrors(e: BackupEngagement, disclosureIds: Set<string>): string[] {
  const errors: string[] = [];
  const unique = (label: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const x of ids) {
      if (seen.has(x)) errors.push(`Duplicate ${label} ${x}.`);
      seen.add(x);
    }
    return seen;
  };
  const accounts = unique("account ID", e.accounts.map((a) => a.id));
  const holdings = unique("holding ID", e.holdings.map((h) => h.id));
  const recs = unique("recommendation ID", e.recommendations.map((r) => r.id));
  const docs = unique("source document ID", e.sourceDocuments.map((d) => d.id));
  unique("PDF job ID", e.pdfHistory.map((j) => j.id));
  unique("dismissed insight", e.dismissedInsights.map((d) => d.key));
  unique("security classification for", (e.classifications ?? []).map((c) => c.key));
  for (const h of e.holdings) {
    if (!accounts.has(h.accountId)) errors.push(`Holding ${h.id} refers to account ${h.accountId}, which isn't in the backup.`);
    const doc = h.sourceTrace?.sourceDocumentId;
    if (doc && !docs.has(doc)) errors.push(`Holding ${h.id} refers to source document ${doc}, which isn't in the backup.`);
  }
  // A recommendation's link either resolves or is recorded as unresolved
  // (its holding or account was removed in the app); anything else is corrupt.
  const recorded = new Map(e.unresolvedLinks.map((l) => [l.recommendationId, l]));
  unique("unresolved link for recommendation", e.unresolvedLinks.map((l) => l.recommendationId));
  for (const r of e.recommendations) {
    const l = recorded.get(r.id);
    const holdingMissing = !!r.relatedHoldingId && !holdings.has(r.relatedHoldingId);
    const accountMissing = !!r.relatedAccountId && !accounts.has(r.relatedAccountId);
    const destinationMissing = !!r.destination && !accounts.has(r.destination.accountId);
    if (holdingMissing && l?.holdingId !== r.relatedHoldingId) errors.push(`Recommendation ${r.id} refers to holding ${r.relatedHoldingId}, which isn't in the backup.`);
    if (accountMissing && l?.accountId !== r.relatedAccountId) errors.push(`Recommendation ${r.id} refers to account ${r.relatedAccountId}, which isn't in the backup.`);
    if (destinationMissing && l?.destinationAccountId !== r.destination!.accountId) errors.push(`Recommendation ${r.id} buys into account ${r.destination!.accountId}, which isn't in the backup.`);
    if (
      l &&
      ((l.holdingId && !holdingMissing) ||
        (l.accountId && !accountMissing) ||
        (l.destinationAccountId && !destinationMissing) ||
        (!l.holdingId && !l.accountId && !l.destinationAccountId))
    ) {
      errors.push(`The backup lists recommendation ${r.id}'s link as unresolved, but it isn't.`);
    }
  }
  for (const l of e.unresolvedLinks) if (!recs.has(l.recommendationId)) errors.push(`The backup lists an unresolved link for recommendation ${l.recommendationId}, which isn't in the backup.`);
  const p = e.proposal;
  if (p.clientId !== e.client.id) errors.push(`The proposal belongs to client ${p.clientId}, not the backup's client ${e.client.id}.`);
  for (const r of p.recommendationIds) if (!recs.has(r)) errors.push(`The proposal lists recommendation ${r}, which isn't in the backup.`);
  for (const d of p.disclosureIds) if (!disclosureIds.has(d)) errors.push(`The proposal includes disclosure ${d}, which this version of Stratovell doesn't have.`);
  for (const j of e.pdfHistory) if (j.proposalId !== p.id) errors.push(`PDF job ${j.id} belongs to proposal ${j.proposalId}, not this proposal.`);
  const drafts = [e.workingDraft, ...e.alternatives];
  unique("alternative ID", drafts.map((x) => x.id));
  const owner = new Map<string, string>();
  for (const d of drafts) {
    const label = d === e.workingDraft ? "The working draft" : `Alternative ${d.name}`;
    unique(`member of ${d.name}`, d.memberIds);
    for (const m of d.memberIds) {
      if (!recs.has(m)) errors.push(`${label} includes recommendation ${m}, which isn't in the backup.`);
      else if (owner.has(m) && owner.get(m) !== d.id) errors.push(`Recommendation ${m} is in more than one alternative; each alternative's actions are its own.`);
      owner.set(m, d.id);
    }
    for (const a of d.scopeAccountIds ?? []) if (!accounts.has(a)) errors.push(`${label}'s scope includes account ${a}, which isn't in the backup.`);
  }
  // D2a: library revisions are unique and valid; every pin and sleeve refers
  // to an existing revision, and a sleeve's pinned terms match that revision.
  unique("strategy revision", e.strategies.map((s) => `${s.id}@${s.revision}`));
  unique("model revision", e.models.map((m) => `${m.id}@${m.revision}`));
  for (const s of e.strategies) for (const p of strategyProblems(s as StrategyRevision)) errors.push(`Strategy ${s.id} revision ${s.revision}: ${p}`);
  for (const m of e.models) for (const p of modelProblems(m as ModelRevision, e.strategies as StrategyRevision[])) errors.push(`Model ${m.id} revision ${m.revision}: ${p}`);
  for (const d of drafts) if (d.model && !findRevision(e.models, d.model.id, d.model.revision)) errors.push(`${d.name} is pinned to model ${d.model.id} revision ${d.model.revision}, which isn't in the backup.`);
  for (const r of e.recommendations) {
    const s = r.destination?.strategy;
    if (!s) continue;
    const def = findRevision(e.strategies, s.id, s.revision);
    if (!def) errors.push(`Recommendation ${r.id} funds strategy ${s.id} revision ${s.revision}, which isn't in the backup.`);
    else if (def.minimum !== s.minimum || def.currency !== r.destination!.currency || def.manager !== s.manager || def.name !== s.name) {
      errors.push(`Recommendation ${r.id}'s sleeve terms don't match strategy ${s.id} revision ${s.revision}.`);
    }
  }
  // An eligible-cash rule either resolves or is declared unresolved, with the
  // reason the workspace itself gives (removed, or no longer a cash line).
  unique("unresolved funding for account", e.unresolvedFunding.map((f) => f.accountId));
  const declared = new Map(e.unresolvedFunding.map((f) => [f.accountId, f]));
  const actual = new Map(unresolvedFundingOf(e as Parameters<typeof unresolvedFundingOf>[0]).map((f) => [f.accountId, f]));
  for (const [accountId, f] of actual) {
    const d = declared.get(accountId);
    if (!d || d.cashHoldingId !== f.cashHoldingId || d.reason !== f.reason) {
      errors.push(
        f.reason === "removed"
          ? `Account ${accountId}'s eligible cash ${f.cashHoldingId} isn't in the backup.`
          : f.reason === "not_cash"
          ? `Account ${accountId}'s eligible cash ${f.cashHoldingId} isn't a cash line in that account.`
          : `Account ${accountId}'s reserve isn't stated in the currency of its eligible cash ${f.cashHoldingId}.`
      );
    }
  }
  for (const d of e.unresolvedFunding) if (!actual.has(d.accountId)) errors.push(`The backup lists account ${d.accountId}'s eligible cash as unresolved, but it isn't.`);
  // D3: approved versions are this engagement's, numbered once each, and
  // each still matches its own fingerprint and results.
  const snapshotIds = unique("approved version ID", e.snapshots.map((x) => x.id));
  unique("approved version number", e.snapshots.map((x) => String(x.version)));
  for (const x of e.snapshots) {
    if (x.inputs.client.id !== e.client.id) errors.push(`Approved version ${x.version} belongs to client ${x.inputs.client.id}, not the backup's client ${e.client.id}.`);
    const problem = snapshotIntegrity(x as ApprovedSnapshot);
    if (problem) errors.push(problem);
  }
  for (const j of e.pdfHistory) {
    if (j.snapshotId && !snapshotIds.has(j.snapshotId)) errors.push(`PDF job ${j.id} was generated from approved version ${j.snapshotId}, which isn't in the backup.`);
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Restore: the workspace it becomes, and its preview
// ---------------------------------------------------------------------------

export interface RestoredWorkspace extends WorkspaceData {
  disclosures: Disclosure[];
  insights: [];
  marketDataByIdentifier: Record<string, never>;
}

/**
 * The workspace a validated backup becomes. Firm settings are shared: the
 * current ones are kept (and the proposal linked to them) unless the advisor
 * chose the backup's. The disclosure library is the app's; required
 * disclosures are always in the proposal.
 */
export function restoredState(
  backup: WorkspaceBackup,
  current: { advisor: AdvisorProfile; disclosures: Disclosure[] },
  opts: { replaceFirm: boolean }
): RestoredWorkspace {
  const e = structuredClone(backup.engagement);
  const advisor = opts.replaceFirm ? (structuredClone(backup.firm.advisor) as AdvisorProfile) : current.advisor;
  const disclosureIds = new Set(e.proposal.disclosureIds);
  for (const d of current.disclosures) if (d.required) disclosureIds.add(d.id);
  return {
    client: e.client,
    advisor,
    accounts: e.accounts,
    holdings: e.holdings as Holding[],
    fxRates: e.fxRates,
    recommendations: e.recommendations,
    sourceDocuments: e.sourceDocuments.map((d) => ({ ...d, extraction: d.extraction ? { ...d.extraction, accounts: [], warnings: [] } : undefined })) as SourceDocument[],
    proposal: { ...e.proposal, advisorId: advisor.id, disclosureIds: [...disclosureIds] },
    proposalSections: e.proposalSections,
    dismissedInsights: e.dismissedInsights,
    pdfHistory: e.pdfHistory,
    fxRefresh: e.fxRefresh,
    fxConfirmation: e.fxConfirmation,
    workingDraft: e.workingDraft as WorkingDraft,
    alternatives: e.alternatives as WorkingDraft[],
    strategies: e.strategies as StrategyRevision[],
    models: e.models as ModelRevision[],
    snapshots: e.snapshots as ApprovedSnapshot[],
    classifications: e.classifications as SecurityClassification[],
    approvedList: (e.approvedList ?? []) as ApprovedSecurity[],
    disclosures: current.disclosures,
    insights: [],
    marketDataByIdentifier: {},
  };
}

export interface BackupPreview {
  incoming: {
    clientName: string;
    householdName?: string;
    reportingCurrency: string;
    exportedAt: string;
    accounts: number;
    holdings: number;
    recommendations: number;
    approvedRecommendations: number;
    /** Recommendations whose holding or account was removed and that aren't rejected: the final PDF waits for their review. */
    recommendationsNeedingReview: number;
    sourceDocuments: number;
    sourceFilesNotIncluded: string[];
    valuation: ReturnType<typeof valuationSummary>;
    /** The FX confirmation as it stands now (re-evaluated, never renewed). */
    fxConfirmation: "none" | "valid" | "expired" | "changed" | "invalid";
    /** D3: approved versions, restored exactly as approved. */
    approvedVersions: number;
    /** UI polish PR 7: the client's name in the client list that the backup carries, or null. */
    listName: string | null;
  };
  current: { clientName: string; accounts: number; holdings: number; recommendations: number; sourceDocuments: number; pdfHistory: number };
  firm: { keptFirmName: string; backupFirmName: string; differs: boolean };
  omitted: string[];
}

export function backupPreview(backup: WorkspaceBackup, current: WorkspaceData, now: Date): BackupPreview {
  const e = backup.engagement;
  const reporting = e.client.proposalOutputCurrency;
  const holdings = normalizeHoldings(e.holdings as Holding[], e.fxRates, reporting);
  const fx = fxFreshness({ holdings: e.holdings as Holding[], accounts: e.accounts, recommendations: e.recommendations, fxRates: e.fxRates, reportingCurrency: reporting, confirmation: e.fxConfirmation, now });
  const name = (c: { fullName: string; householdName?: string }) => c.fullName || c.householdName || "Unnamed client";
  return {
    incoming: {
      clientName: name(e.client),
      householdName: e.client.householdName,
      reportingCurrency: reporting,
      exportedAt: backup.exportedAt,
      accounts: e.accounts.length,
      holdings: e.holdings.length,
      recommendations: e.recommendations.length,
      approvedRecommendations: e.recommendations.filter((r) => r.approvedByAdvisor).length,
      recommendationsNeedingReview: linksNeedingReview({ recommendations: e.recommendations, holdings: e.holdings, accounts: e.accounts }).length,
      sourceDocuments: e.sourceDocuments.length,
      sourceFilesNotIncluded: e.sourceDocuments.map((d) => d.fileName),
      valuation: valuationSummary(holdings),
      fxConfirmation: e.fxConfirmation ? fx.confirmation.state : "none",
      approvedVersions: e.snapshots.length,
      listName: backupListName(backup),
    },
    current: {
      clientName: name(current.client),
      accounts: current.accounts.length,
      holdings: current.holdings.length,
      recommendations: current.recommendations.length,
      sourceDocuments: current.sourceDocuments.length,
      pdfHistory: current.pdfHistory.length,
    },
    firm: { keptFirmName: current.advisor.firmName, backupFirmName: backup.firm.advisor.firmName, differs: JSON.stringify(current.advisor) !== JSON.stringify(backup.firm.advisor) },
    omitted: backup.omitted,
  };
}
