import type { Account, ClientProfile, DiscoveryQuestionId, FxRate, Holding, Recommendation, SourceDocument, ValuationSource, WorkingDraft } from "@/domain/types";
import { scopeAccountIds } from "@/engines/allocationDesk";
import { QUESTIONS, questionStatus } from "@/engines/clientDiscovery";
import type { CopilotSnapshot } from "./snapshot";

// #123: what "Use in Claude" may share. The advisor previews exactly this on the consent page and approves it before
// anything leaves the browser; the server applies the same function again to what it receives, so an over-full upload
// is cut down to the same set. Built field by field from allowlists, nested structures included, so a new field is
// never shared by accident. Idempotent.
//
// Codex's review of #125 (findings 1–3):
//   - Scope: only the active proposal's effective investment scope, resolved once with the desk's own rule (an empty
//     scope stays empty; liabilities are excluded unless chosen). Only those accounts and their holdings, only the
//     active alternative (no other alternatives) and only its member actions that stay inside the scope.
//   - Nested text: valuation sources keep their kind, date and confidence; approved values drop who locked them;
//     strategy re-reviews and sleeve reviews keep no notes; earlier AI rationale isn't carried. Free-text brief
//     answers (clarifications, other constraints, securities to retain) are shared only once reviewed. The
//     alternative's own name isn't shared.
//   - Import completeness: each statement with holdings in scope travels as "Statement N" with its recorded
//     completeness and nothing else, and holdings keep only their link to it, so an unresolved import blocks trade
//     sizing exactly as on the web path.

export const CONNECTOR_NEVER_SHARED = [
  "your private discovery notes",
  "original statements, file names and source documents",
  "the client's and household's names",
  "your name, email and firm",
  "institutions and account numbers",
  "account and holding notes, and who confirmed a value",
  "accounts outside the proposal's scope, other alternatives and their actions",
  "brief answers not yet reviewed (their text)",
] as const;

type Obj = Record<string, unknown>;
const pick = <T extends object>(o: T | undefined | null, keys: readonly string[]): Obj => {
  const out: Obj = {};
  if (!o) return out;
  for (const k of keys) if ((o as Obj)[k] !== undefined) out[k] = (o as Obj)[k];
  return out;
};

const CLIENT_KEYS = ["id", "countryOfResidence", "taxResidency", "reportingCountry", "baseCurrency", "proposalOutputCurrency", "locale", "riskTolerance", "timeHorizonYears", "liquidityNeeds", "incomeNeeds", "taxSensitivity", "restrictedSecurities"] as const;
const ACCOUNT_KEYS = ["id", "type", "baseCurrency", "country", "registration", "asOf", "isLiabilityAccount", "funding", "createdAt", "updatedAt"] as const;
const HOLDING_KEYS = [
  "id", "accountId", "assetName", "identifier", "assetType", "assetClass", "subAssetClass", "country", "region", "currency", "exchange", "quantity", "price",
  "nativeMarketValue", "reportingMarketValue", "costBasis", "unrealizedGainLoss", "incomeYieldPct", "expenseRatioPct", "liquidity", "valuationDate",
  "marketDataSource", "quoteType", "priceFreshness", "riskRating", "taxTreatment", "restrictions", "advisorVerification", "proposedOnly",
  "isLiability", "createdAt", "updatedAt",
] as const;
const REC_KEYS = [
  "id", "type", "relatedAccountId", "relatedHoldingId", "currentValue", "proposedValue", "actionAmount", "actionAmountUnit", "currency", "currencyReview", "priority",
  "status", "includeInPdf", "approvedByAdvisor", "origin", "linked", "allocationLeg", "createdAt", "updatedAt",
] as const;
const DOC_COMPLETENESS_KEYS = ["status", "reason", "stated", "extracted", "currency", "unreadableRows"] as const;
/** Brief answers whose text is free text: shared only once the advisor has reviewed them. */
const FREE_TEXT_ANSWERS: DiscoveryQuestionId[] = ["securitiesToRetain", "otherConstraints"];
/** The active alternative's shared name: the advisor's own name for it stays in the browser. */
export const SHARED_ALTERNATIVE_NAME = "Active proposal";

const valuationSource = (v: ValuationSource | undefined) => (v ? pick(v, ["kind", "asOf", "confidence"]) : undefined);

/** The workspace fields the minimum inputs are built from (the Copilot request's snapshot, or the store's state). */
export interface ConnectorSource {
  client: ClientProfile;
  accounts: Account[];
  holdings: Holding[];
  fxRates: FxRate[];
  recommendations: Recommendation[];
  fxConfirmation?: CopilotSnapshot["fxConfirmation"];
  sourceDocuments?: SourceDocument[];
  workingDraft: WorkingDraft;
  alternatives?: WorkingDraft[];
}

export type ConnectorInputs = CopilotSnapshot & { workingDraft: WorkingDraft };

/** The reviewed brief only: free text from answers not yet reviewed stays in the browser; private notes never leave. */
function sharedDiscovery(client: ClientProfile): ClientProfile["discovery"] {
  const d = client.discovery;
  if (!d) return undefined;
  const reviewed = (q: DiscoveryQuestionId) => questionStatus(client, q) === "reviewed";
  const answers: Obj = {};
  for (const { id } of QUESTIONS) {
    const a = d.answers[id];
    if (!a) continue;
    answers[id] = { ...pick(a, ["status", "updatedAt", "review"]), ...(a.note !== undefined && reviewed(id) ? { note: a.note } : {}) };
  }
  return {
    answers,
    ...pick(d, ["objectives", "liquidity", "income", "lossWillingness", "lossAbility", "analysisNote"]),
    ...(d.securitiesToRetain !== undefined ? { securitiesToRetain: reviewed("securitiesToRetain") ? d.securitiesToRetain : [] } : {}),
    ...(d.otherConstraints !== undefined ? { otherConstraints: reviewed("otherConstraints") ? d.otherConstraints : "" } : {}),
  } as ClientProfile["discovery"];
}

/** The minimum analysis inputs, as a Copilot snapshot the existing tools read. Idempotent. */
export function connectorInputs(ws: ConnectorSource): ConnectorInputs {
  const scope = scopeAccountIds(ws.accounts, ws.workingDraft);
  const inScope = new Set(scope);
  const accounts = ws.accounts.filter((a) => inScope.has(a.id));
  const holdings = ws.holdings.filter((h) => inScope.has(h.accountId));
  const holdingIds = new Set(holdings.map((h) => h.id));
  // The active alternative's member actions that stay inside the scope; a linked group goes whole or not at all.
  const members = new Set(ws.workingDraft.memberIds);
  const inside = (r: Recommendation) =>
    members.has(r.id) && (!r.relatedAccountId || inScope.has(r.relatedAccountId)) && (!r.relatedHoldingId || holdingIds.has(r.relatedHoldingId)) && (!r.destination || inScope.has(r.destination.accountId));
  const candidates = ws.recommendations.filter((r) => members.has(r.id));
  const brokenGroups = new Set(candidates.filter((r) => !inside(r) && r.linked).map((r) => r.linked!.groupId));
  const recs = candidates.filter((r) => inside(r) && !(r.linked && brokenGroups.has(r.linked.groupId)));
  // Statements behind the holdings in scope, by an opaque label.
  const docIds = [...new Set(holdings.map((h) => h.sourceTrace?.sourceDocumentId).filter((x): x is string => !!x))];
  const docs = (ws.sourceDocuments ?? []).filter((d) => docIds.includes(d.id));
  const docLabel = new Map(docs.map((d, i) => [d.id, `doc_${i + 1}`]));
  const accountNo = new Map(accounts.map((a, i) => [a.id, i + 1]));

  const client = { ...pick(ws.client, CLIENT_KEYS), fullName: "Client", discovery: sharedDiscovery(ws.client) } as unknown as ClientProfile;
  return {
    client,
    advisor: { id: "advisor", name: "", email: "", firmName: "" } as CopilotSnapshot["advisor"],
    accounts: accounts.map((a) => ({ ...pick(a, ACCOUNT_KEYS), name: `Account ${accountNo.get(a.id)}` }) as unknown as Account),
    holdings: holdings.map((h) => {
      const doc = h.sourceTrace?.sourceDocumentId ? docLabel.get(h.sourceTrace.sourceDocumentId) : undefined;
      const approved = h.proposalApprovedValue;
      return {
        ...pick(h, HOLDING_KEYS),
        // Only the kind, date and confidence of a value's source: never the statement, provider or note behind it.
        valuationSource: valuationSource(h.valuationSource),
        ...(approved ? { proposalApprovedValue: { ...pick(approved, ["amount", "currency", "lockedAt"]), source: valuationSource(approved.source) } } : {}),
        ...(doc ? { sourceTrace: { sourceDocumentId: doc, sourceType: h.sourceTrace!.sourceType } } : {}),
        dataQuality: [],
      } as unknown as Holding;
    }),
    fxRates: ws.fxRates.map((r) => pick(r, ["base", "quote", "rate", "asOf", "source"]) as unknown as FxRate),
    recommendations: recs.map((r) => {
      const s = r.allocationStrategy;
      const dest = r.destination;
      return {
        ...pick(r, REC_KEYS),
        title: "Recorded action",
        rationale: "",
        ...(s
          ? {
              allocationStrategy: {
                ...pick(s, ["outcome", "proposedWeights", "currentWeights", "objectiveRefs", "groupIds", "basis"]),
                ...(s.reviews ? { reviews: s.reviews.map((x) => ({ ...pick(x, ["at", "alternativeScope", "material"]), note: "" })) } : {}),
              },
            }
          : {}),
        ...(dest
          ? {
              destination: {
                ...pick(dest, ["id", "name", "assetClass", "accountId", "currency"]),
                ...(dest.strategy ? { strategy: { ...pick(dest.strategy, ["id", "revision", "manager", "name", "minimum"]), ...(dest.strategy.review ? { review: { note: "", recordedAt: dest.strategy.review.recordedAt } } : {}) } } : {}),
              },
            }
          : {}),
      } as unknown as Recommendation;
    }),
    disclosures: [],
    sourceDocuments: docs.map((d, i) => ({ id: docLabel.get(d.id)!, fileName: `Statement ${i + 1}`, sourceType: d.sourceType, extractionStatus: d.extractionStatus, ...(d.importCompleteness ? { importCompleteness: pick(d.importCompleteness, DOC_COMPLETENESS_KEYS) } : {}) }) as unknown as SourceDocument),
    fxConfirmation: ws.fxConfirmation ?? null,
    workingDraft: {
      ...pick(ws.workingDraft, ["id", "targets", "model", "createdAt", "updatedAt"]),
      name: SHARED_ALTERNATIVE_NAME,
      scopeAccountIds: scope,
      memberIds: recs.map((r) => r.id),
      inputBasis: null,
    } as unknown as WorkingDraft,
    alternatives: [],
  };
}

/** What the consent page summarises before the advisor approves: derived from the very inputs that are shared. */
export interface ConnectorPreview {
  briefShared: number;
  briefWithheld: string[];
  analysisNote: boolean;
  restrictedSecurities: number;
  accounts: { label: string; type: string; currency: string }[];
  holdings: number;
  holdingRestrictions: number;
  actions: number;
  statements: { label: string; complete: boolean }[];
  reportingCurrency: string;
  emptyScope: boolean;
}

export function connectorPreview(inputs: ConnectorInputs, source?: ConnectorSource): ConnectorPreview {
  const answers = inputs.client.discovery?.answers ?? {};
  const withheld = source ? FREE_TEXT_ANSWERS.filter((q) => source.client.discovery?.answers[q] && questionStatus(source.client, q) !== "reviewed").map((q) => QUESTIONS.find((x) => x.id === q)!.label) : [];
  return {
    briefShared: Object.values(answers).filter((a) => a?.status === "answered").length,
    briefWithheld: withheld,
    analysisNote: !!inputs.client.discovery?.analysisNote?.trim(),
    restrictedSecurities: inputs.client.restrictedSecurities?.length ?? 0,
    accounts: inputs.accounts.map((a) => ({ label: a.name, type: String(a.type), currency: String(a.baseCurrency) })),
    holdings: inputs.holdings.length,
    holdingRestrictions: inputs.holdings.filter((h) => h.restrictions?.trim()).length,
    actions: inputs.recommendations.length,
    statements: (inputs.sourceDocuments ?? []).map((d) => ({ label: d.fileName, complete: d.importCompleteness?.status !== "incomplete" && d.importCompleteness?.status !== "unknown" })),
    reportingCurrency: inputs.client.proposalOutputCurrency || "USD",
    emptyScope: inputs.accounts.length === 0,
  };
}
