import type { Account, ClientProfile, FxRate, Holding, Recommendation, WorkingDraft } from "@/domain/types";
import type { CopilotSnapshot } from "./snapshot";

// #123: what "Use in Claude" may share. The advisor previews exactly this on the consent page and approves it before
// anything leaves the browser; the server applies the same function again to what it receives, so an over-full
// upload is cut down to the same set. Built field by field from an allowlist, so a new field is never shared by
// accident.
//
// Shared: the reviewed client brief (the discovery answers and their review status, as the web path already sends
// to Claude), restricted securities, currencies and country; the accounts in the workspace as "Account 1", "Account 2"…
// with type, currency, country and funding rules; their holdings' asset names, classes, values, dates and source
// kinds; exchange rates; the active alternative's scope, actions and targets.
// Never shared: private discovery notes, original statements or source documents, the client's and household's
// names, the advisor's and firm's details, institutions, account numbers, account and holding notes, and the free
// text of existing recommendations.

export const CONNECTOR_NEVER_SHARED = [
  "your private discovery notes",
  "original statements and source documents",
  "the client's and household's names",
  "your name, email and firm",
  "institutions and account numbers",
  "account and holding notes",
] as const;

type Obj = Record<string, unknown>;
const pick = <T extends Obj>(o: T | undefined | null, keys: readonly string[]): Obj => {
  const out: Obj = {};
  if (!o) return out;
  for (const k of keys) if (o[k] !== undefined) out[k] = o[k];
  return out;
};

const CLIENT_KEYS = ["id", "countryOfResidence", "taxResidency", "reportingCountry", "baseCurrency", "proposalOutputCurrency", "locale", "riskTolerance", "timeHorizonYears", "liquidityNeeds", "incomeNeeds", "taxSensitivity", "restrictedSecurities", "discovery"] as const;
const ACCOUNT_KEYS = ["id", "type", "baseCurrency", "country", "registration", "asOf", "isLiabilityAccount", "funding", "createdAt", "updatedAt"] as const;
const HOLDING_KEYS = [
  "id", "accountId", "assetName", "identifier", "assetType", "assetClass", "subAssetClass", "country", "region", "currency", "exchange", "quantity", "price",
  "nativeMarketValue", "reportingMarketValue", "costBasis", "unrealizedGainLoss", "incomeYieldPct", "expenseRatioPct", "liquidity", "valuationDate",
  "marketDataSource", "quoteType", "priceFreshness", "riskRating", "taxTreatment", "restrictions", "advisorVerification", "proposedOnly", "proposalApprovedValue",
  "isLiability", "createdAt", "updatedAt",
] as const;
const REC_KEYS = [
  "id", "type", "relatedAccountId", "relatedHoldingId", "currentValue", "proposedValue", "actionAmount", "actionAmountUnit", "currency", "currencyReview", "priority",
  "status", "includeInPdf", "approvedByAdvisor", "origin", "destination", "linked", "allocationStrategy", "allocationLeg", "createdAt", "updatedAt",
] as const;
const DRAFT_KEYS = ["id", "name", "scopeAccountIds", "memberIds", "targets", "model", "inputBasis", "createdAt", "updatedAt"] as const;

/** The workspace fields the minimum inputs are built from (the Copilot request's snapshot, or the store's state). */
export interface ConnectorSource {
  client: ClientProfile;
  accounts: Account[];
  holdings: Holding[];
  fxRates: FxRate[];
  recommendations: Recommendation[];
  fxConfirmation?: CopilotSnapshot["fxConfirmation"];
  workingDraft: WorkingDraft;
  alternatives?: WorkingDraft[];
}

/** The minimum analysis inputs, as a Copilot snapshot the existing tools read. Idempotent. */
export function connectorInputs(ws: ConnectorSource): CopilotSnapshot & { workingDraft: WorkingDraft } {
  const accountNo = new Map(ws.accounts.map((a, i) => [a.id, i + 1]));
  const client = { ...pick(ws.client as unknown as Obj, CLIENT_KEYS), fullName: "Client" } as unknown as ClientProfile;
  // Private notes live outside the brief (advisorDiscoveryNotes); the brief itself is what the web path sends.
  return {
    client,
    advisor: { id: "advisor", name: "", email: "", firmName: "" } as CopilotSnapshot["advisor"],
    accounts: ws.accounts.map((a) => ({ ...pick(a as unknown as Obj, ACCOUNT_KEYS), name: `Account ${accountNo.get(a.id)}` }) as unknown as Account),
    holdings: ws.holdings.map(
      (h) =>
        ({
          ...pick(h as unknown as Obj, HOLDING_KEYS),
          // Only the kind and date of a value's source: never the statement or file it came from.
          valuationSource: h.valuationSource ? pick(h.valuationSource as unknown as Obj, ["kind", "asOf", "confidence"]) : undefined,
          dataQuality: [],
        }) as unknown as Holding
    ),
    fxRates: ws.fxRates.map((r) => pick(r as unknown as Obj, ["base", "quote", "rate", "asOf", "source"]) as unknown as FxRate),
    recommendations: ws.recommendations.map((r) => ({ ...pick(r as unknown as Obj, REC_KEYS), title: "Recorded action", rationale: "" }) as unknown as Recommendation),
    disclosures: [],
    fxConfirmation: ws.fxConfirmation ?? null,
    workingDraft: pick(ws.workingDraft as unknown as Obj, DRAFT_KEYS) as unknown as WorkingDraft,
    alternatives: (ws.alternatives ?? []).map((d) => pick(d as unknown as Obj, DRAFT_KEYS) as unknown as WorkingDraft),
  };
}

/** What the consent page summarises before the advisor approves. */
export interface ConnectorPreview {
  briefAnswers: number;
  briefReviewed: number;
  accounts: { label: string; type: string; currency: string }[];
  holdings: number;
  reportingCurrency: string;
  scope: string;
}

export function connectorPreview(inputs: CopilotSnapshot & { workingDraft: WorkingDraft }): ConnectorPreview {
  const answers = Object.values(inputs.client.discovery?.answers ?? {});
  const scope = inputs.workingDraft.scopeAccountIds;
  return {
    briefAnswers: answers.filter((a) => a?.status === "answered").length,
    briefReviewed: answers.filter((a) => a?.review).length,
    accounts: inputs.accounts.filter((a) => !scope || scope.includes(a.id)).map((a) => ({ label: a.name, type: String(a.type), currency: String(a.baseCurrency) })),
    holdings: inputs.holdings.filter((h) => !scope || scope.includes(h.accountId)).length,
    reportingCurrency: inputs.client.proposalOutputCurrency || "USD",
    scope: scope == null ? "every investment account" : `${scope.length} selected account${scope.length === 1 ? "" : "s"}`,
  };
}
