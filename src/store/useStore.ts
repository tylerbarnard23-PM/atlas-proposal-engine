"use client";

import { openToSource } from "@/engines/classificationEnrichment";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type {
  Account,
  AccountTaxTreatmentAnswer,
  AdvisorProfile,
  ApprovedSnapshot,
  AssetClass,
  ClientProfile,
  DiscoveryQuestionId,
  CurrencyCode,
  DismissedInsight,
  Disclosure,
  FxConfirmation,
  FxRate,
  FxRefreshRecord,
  Holding,
  Insight,
  MarketDataResult,
  ModelRevision,
  PdfGenerationJob,
  Proposal,
  ProposalSection,
  Recommendation,
  SourceDocument,
  StrategyRevision,
  WorkingDraft,
  ApprovedSecurity,
} from "@/domain/types";
import { SEED_ACCOUNTS } from "@/data/seedAccounts";
import { SEED_ADVISOR, SEED_CLIENT } from "@/data/seedClient";
import { sampleClient } from "@/data/sampleBrief";
import { SEED_FX_RATES } from "@/data/seedFxRates";
import { SEED_HOLDINGS } from "@/data/seedHoldings";
import { SEED_MARKET_QUOTES } from "@/data/seedMarketData";
import { DISCLOSURE_LIBRARY } from "@/domain/disclosureLibrary";
import { safeId, todayIso } from "@/utils/formatting";
import { DEFAULT_PROPOSAL_SECTIONS } from "@/engines/proposalEngine";
import { confirmStaleRates } from "@/engines/fxPolicy";
import { fxClock } from "@/engines/fxClock";
import { cashBasisCurrency, markRemovedLinks } from "@/engines/recommendationLinks";
import { contextMismatch, type AgentContext } from "@/copilot/context";
import { forReadiness } from "@/engines/importCompleteness";
import { migrateRecommendationCurrency, withApprovalRule } from "@/engines/recommendationAmounts";
import { exampleKind, knownOrigin, withOrigin } from "@/engines/recommendationOrigin";
import { candidateProblems, deskActions, draftBasisInputs, legacyWorkingDraft, needsIntentRestatement, newWorkingDraft, recordInputBasis, scopeAccountIds } from "@/engines/allocationDesk";
import { materialBasis, strategyAlternative } from "@/engines/allocationBasis";
import { allocationLegGroups, approvalRestriction, approvedSecurity, isExploratory, MAX_APPROVED_LIST, reviewedCandidate, withApprovedEntry, type ApprovedSecurityInput, type CandidateReviewInput } from "@/engines/allocationProposal";
import { normalizeHoldings } from "@/engines/normalizationEngine";
import { statementConfirmation } from "@/engines/statementSuggestions";
import { LEGACY_SAMPLE_FIRM_NAME } from "@/domain/branding";
import type { ImportedWorkspace } from "@/ingestion/documents/toWorkspace";
import { decisionProblem, planStatementImport, type StatementDecision, attributionProblem } from "@/engines/importOverlap";
import { discoveryProblem, type RestoredWorkspace } from "@/engines/workspaceBackup";
import { findRevision, modelProblems, nextRevision, strategyProblems } from "@/engines/strategyProposals";
import { UMA_MODELS, UMA_STRATEGIES } from "@/data/umaStory";
import { buildSnapshot } from "@/engines/approvedSnapshot";
import { approveVersionPlan, includeAllPlan, tradeGroupApprovalPlan, wholeGroupsOnly } from "@/engines/bulkApproval";
import { approvalIntegrityProblem } from "@/engines/tradeGroupIntegrity";
import { newProposalPlan } from "@/engines/proposalScope";
import { costBasisMissingIds, costBasisWriteAllowed, withCostBasis, withTaxTreatment } from "@/engines/taxFacts";
import { answerHash, markNotDiscussed, questionStatus, recordAnswer, recordAnswerState, recordReview, requiredDiscovery, reviewCompletes, setAnalysisNote, setClarification, type DiscoveryValues, type ReviewCheck } from "@/engines/clientDiscovery";
import { discoveryFactsOf } from "@/engines/complianceEngine";
import { SAMPLE_WORKSPACE_KEY, workspaceKeyFor } from "@/engines/sampleSession";
import { ENGAGEMENT_BINDING, SAMPLE_MODE, ACTIVE_STORAGE_KEY, ACTIVE_ENGAGEMENT_ID, currentEngagementId } from "./binding";
import { carriedAdvisor, engagementForClient, readRegistry } from "@/engines/engagements";
import { blankWorkspace, STORE_VERSION } from "./blankWorkspace";
import type { ShareSettings } from "@/copilot/connectorInputs";
import type { CorrectableField, SecurityClassification, SuggestedFields } from "@/domain/classification";
import {
  acceptSuggestion,
  classificationFor,
  classificationProblems,
  correctClassification,
  mergeSourceUpdate,
  normalClassificationKey,
  recordSuggestion,
  type SourceConflict,
} from "@/engines/securityClassification";
import { createTabSync, freshBeforeActions, type LockManagerLike } from "./tabSync";
import { checkSavedWorkspace, markWorkspaceLoadFailed } from "./workspaceLoad";

/** The browser storage key every saved workspace lives under; never renamed. */
export const STORAGE_KEY = "atlas-proposal-engine";
export { STORE_VERSION };

export { ENGAGEMENT_BINDING, SAMPLE_MODE, ACTIVE_STORAGE_KEY, ACTIVE_ENGAGEMENT_ID, currentEngagementId };
/**
 * #123 (Codex re-review of #124): whether this tab's key held a saved workspace when the tab loaded, read before the
 * store hydrates (hydration saves the seeded state when nothing was saved). "Start your own engagement" uses it to tell a
 * first-time visitor (a blank client) from a returning advisor (their saved work).
 */
export const WORKSPACE_SAVED_AT_LOAD: boolean = (() => {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(ACTIVE_STORAGE_KEY) != null;
  } catch {
    return false;
  }
})();

/**
 * #127: two tabs, one saved workspace. This tab never writes over a save it hasn't seen: it adopts another tab's save
 * before each action, refuses a write when the saved copy changed under it, and never writes over a newer version.
 */
export const tabSync = createTabSync<AtlasState>({
  key: ACTIVE_STORAGE_KEY,
  version: STORE_VERSION,
  area: () => window.localStorage,
  // An engagement's key is created only by New engagement or a restore, never by a save (a deleted or missing one).
  seedWhenMissing: ENGAGEMENT_BINDING.kind !== "engagement",
  // The review of 0a074fe: every write to the saved copy runs inside this workspace's Web Lock, shared by its tabs.
  locks: () => (window as { navigator?: { locks?: LockManagerLike } }).navigator?.locks,
  // The launch review: a save without its workspace is a loading failure, never loaded as the sample.
  check: checkSavedWorkspace,
});
/** Adopts another tab's save now, if there is one (true when it did). Store actions already do this first. */
export const syncWithOtherTabs = (): boolean => tabSync.freshen();
/**
 * #127, the review of 38920cc: the workspace this tab shows, exactly as persist would save it. A restore preview records
 * it, and the restore is refused if it changed before the restore runs.
 */
export const shownWorkspace = (): string => JSON.stringify(useAtlasStore.getState());

/** Why Start your own engagement didn't start a blank client, or why it wasn't saved (the review of d18b736). */
export type StartOwnOutcome =
  | { ok: true }
  | { ok: false; why: "saved" }
  | { ok: false; why: "refused" | "dropped" | "newer" | "failed" | "deleted"; error?: string };

/**
 * #123 / #127: Start your own engagement. Starts a blank client only when no engagement is saved (none at load, and
 * none another tab saved since), and resolves once the blank client is actually saved, so the caller may then leave
 * the page. A competing save wins over it, and a failed write leaves the saved engagement as it was.
 */
export async function startOwnEngagement(): Promise<StartOwnOutcome> {
  // An engagement saved in another tab after this page loaded is followed first, and kept like one found at load.
  if (WORKSPACE_SAVED_AT_LOAD || syncWithOtherTabs() || tabSync.adoptions() > 0) return { ok: false, why: "saved" };
  const mark = tabSync.mark();
  const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
  // A blank client the browser wouldn't save is discarded: the tab shows the saved engagement again, so a later save
  // from this tab can't write the blank client over it.
  const reported = (r: StartOwnOutcome): StartOwnOutcome => {
    if (!r.ok && r.why === "failed") tabSync.revert();
    return r;
  };
  try {
    try {
      useAtlasStore.getState().startNewClient();
    } catch (err) {
      // Codex's review of 5f31828: without Web Locks the save runs, and can fail, inside startNewClient (a quota error
      // is thrown synchronously). Report the outcome the save recorded, never leave the page waiting.
      const recorded = await tabSync.settled(mark);
      return reported(recorded.ok ? { ok: false, why: "failed", error: message(err) } : recorded);
    }
    return reported(await tabSync.settled(mark, () => JSON.stringify({ state: useAtlasStore.getState(), version: STORE_VERSION })));
  } catch (err) {
    return reported({ ok: false, why: "failed", error: message(err) });
  } finally {
    tabSync.release(mark);
  }
}

/** How adding a statement ended (the review of 95a80e2): success only once the save has landed. */
export type StatementSaveOutcome =
  | { ok: true; added: number; updated: number }
  | { ok: false; why: "invalid"; error: string }
  | { ok: false; why: "refused" | "dropped" | "newer" | "failed" | "deleted"; error: string };

/**
 * The review of 95a80e2: adds a reviewed statement to the engagement and resolves once it is actually saved, with the
 * workspace's existing save-result handling (as Start your own engagement). A statement the browser wouldn't save is
 * discarded from this tab, which shows the saved household again; if another tab saved first, this tab shows that
 * save. Either way the caller keeps the statement for review, so the advisor can add it again against the household
 * as now saved.
 */
export async function saveStatementImport(imported: ImportedWorkspace, decisions: Record<string, StatementDecision | undefined>): Promise<StatementSaveOutcome> {
  const mark = tabSync.mark();
  const message = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/\.$/, "");
  const failed = (error: unknown): StatementSaveOutcome => {
    tabSync.revert();
    return { ok: false, why: "failed", error: `The browser couldn't save the statement (${message(error)}). Nothing was added: the household is as it was. Free some browser storage or close other Stratovell tabs, then add the statement again.` };
  };
  try {
    let applied: { ok: true; added: number; updated: number } | { ok: false; error: string };
    try {
      applied = useAtlasStore.getState().applyStatementImport(imported, decisions);
    } catch (err) {
      // Without Web Locks the save runs, and can fail, inside the action (a quota error is thrown synchronously).
      const recorded = await tabSync.settled(mark);
      return recorded.ok || recorded.why === "failed" ? failed(recorded.ok ? err : (recorded.error ?? err)) : outcome(recorded);
    }
    if (!applied.ok) return { ok: false, why: "invalid", error: applied.error };
    const saved = await tabSync.settled(mark, () => JSON.stringify({ state: useAtlasStore.getState(), version: STORE_VERSION }));
    if (saved.ok) return applied;
    return saved.why === "failed" ? failed(saved.error ?? "unknown error") : outcome(saved);
  } catch (err) {
    return failed(err);
  } finally {
    tabSync.release(mark);
  }

  function outcome(r: { why: "refused" | "dropped" | "newer" | "failed" | "deleted" }): StatementSaveOutcome {
    if (r.why === "deleted")
      return { ok: false, why: "deleted", error: "This client was deleted in this browser, so the statement wasn't added. Open your clients to choose another engagement." };
    if (r.why === "newer")
      return { ok: false, why: "newer", error: "A newer version of Stratovell saved this workspace in another tab, so the statement wasn't added. Reload this tab, then add the statement again." };
    return {
      ok: false,
      why: r.why === "dropped" ? "dropped" : "refused",
      error: "Another Stratovell tab saved changes to this engagement first, so the statement wasn't added. This page now shows the household as saved there: check where the statement goes, then add it again.",
    };
  }
}

export interface AtlasState {
  client: ClientProfile;
  advisor: AdvisorProfile;
  accounts: Account[];
  holdings: Holding[];
  fxRates: FxRate[];
  recommendations: Recommendation[];
  insights: Insight[];
  dismissedInsights: DismissedInsight[];
  sourceDocuments: SourceDocument[];
  marketDataByIdentifier: Record<string, MarketDataResult>;
  proposalSections: ProposalSection[];
  proposal: Proposal;
  disclosures: Disclosure[];
  pdfHistory: PdfGenerationJob[];
  /** Outcome of the last FX refresh attempt (#26). */
  fxRefresh: FxRefreshRecord | null;
  /** The advisor's confirmation of stale rates in use; checked against its fingerprint and expiry (#26). */
  fxConfirmation: FxConfirmation | null;
  /** The one working allocation draft (D1): scope, members, targets and the inputs it was edited against. */
  workingDraft: WorkingDraft;
  /** D2: the other named alternatives (inactive drafts), each with its own actions. */
  alternatives: WorkingDraft[];
  /** D2a: the library of immutable strategy and model revisions (append-only; kept when a new client starts). */
  strategies: StrategyRevision[];
  models: ModelRevision[];
  /** PR 6c-3: the advisor's approved list (reference data, like the models): identified, valued and classified. */
  approvedList: ApprovedSecurity[];
  /** D3: the engagement's approved versions, append-only; a later edit never rewrites one. */
  snapshots: ApprovedSnapshot[];
  /** PR 3: one classification per security (spec 7.1), with source, date, corrections and any AI suggestion apart. */
  classifications: SecurityClassification[];
  /**
   * PR 5a: how this engagement's next share treats securities (absent: private). Security-specific names only the
   * holdings ticked here; the share records the mode and the server re-applies it. Not in backups: a restore is private.
   */
  shareSettings?: ShareSettings;
  hasHydrated: boolean;
}

export interface AtlasActions {
  setClient: (patch: Partial<ClientProfile>) => void;
  // #109 client discovery: each answer is the advisor's explicit record; editing one leaves its review stale.
  setDiscoveryAnswer: <Q extends DiscoveryQuestionId>(question: Q, value: DiscoveryValues[Q]) => void;
  /** "Not discussed yet": the question is unknown again (an existing profile field keeps its value but isn't read as the answer). */
  setDiscoveryNotDiscussed: (question: DiscoveryQuestionId) => void;
  /**
   * PR 1: the client doesn't know (Unknown) or chose not to say (Declined), with a note. Only where the question
   * allows that state; otherwise nothing changes. Either one clears the question's own recorded answer.
   */
  setDiscoveryState: (question: DiscoveryQuestionId, state: "unknown" | "declined", note: string) => void;
  setDiscoveryClarification: (question: Exclude<DiscoveryQuestionId, "otherConstraints">, note: string) => void;
  /** The advisor's review of every answered question, dated now. */
  /** Reviews the given answers (a section's), or every recorded answer when no list is given. */
  /**
   * Dates the advisor's review. With the displayed fingerprints (Codex P2 on #178: { question: answer hash as shown }),
   * only the answers still as shown that the one review rule accepts; each changed one is reported, never reviewed.
   * Without them (Share the update's fix), every answer on file.
   */
  recordDiscoveryReview: (shown?: Partial<Record<DiscoveryQuestionId, string>>) => { reviewed: DiscoveryQuestionId[]; changed: DiscoveryQuestionId[] };
  /**
   * Confirm & next (20 Dec): the advisor's review of the answer they were shown, identified by its fingerprint. Records
   * the review only when the answer is unchanged and the review completes the question; an answer already complete is
   * confirmed without writing. Otherwise nothing is written and the reason says what is missing.
   */
  confirmDiscoveryAnswer: (question: DiscoveryQuestionId, answerHash: string) => ReviewCheck;
  // PR 3 (spec 7.1): classifications. Each refuses, changing nothing, a record that breaks a rule. Holdings never change.
  /** Records a sourced classification; a refresh of an existing one keeps the advisor's corrections and reports conflicts. */
  recordClassification: (record: SecurityClassification) => { ok: true; conflicts: SourceConflict[] } | { ok: false; error: string };
  /** PR 8: records what a source stated, only where the record is still open to a source (none, or "not yet classified"). */
  enrichClassifications: (records: SecurityClassification[]) => { recorded: string[]; kept: string[] };
  /** An advisor correction, with its reason, kept in the record's history. */
  correctClassificationField: <F extends CorrectableField>(key: string, field: F, to: SecurityClassification[F], reason: string) => { ok: true } | { ok: false; error: string };
  /** Claude's suggestion, kept apart (unverified, uncounted) until the advisor accepts it. */
  suggestClassification: (key: string, fields: SuggestedFields) => { ok: true } | { ok: false; error: string };
  acceptClassificationSuggestion: (key: string, reason: string) => { ok: true } | { ok: false; error: string };
  removeClassification: (key: string) => void;
  /** PR 5a: private, or security-specific with the holdings named (unknown holdings are dropped). */
  setShareSettings: (settings: ShareSettings) => void;
  /** Task 6: the advisor's review of these questions only (a recorded answer confirmed on Claude's question card). */
  reviewDiscoveryAnswers: (questions: DiscoveryQuestionId[]) => void;
  /** Task 6: an answer the advisor gives on Claude's question card: recorded and reviewed by them, that question only. */
  answerReviewed: <Q extends DiscoveryQuestionId>(question: Q, value: DiscoveryValues[Q]) => void;
  /** The advisor's note for the analysis (part of the client brief; unlike the private discovery notes, it is sent with a live question). */
  setAnalysisNote: (note: string) => void;
  setAdvisor: (patch: Partial<AdvisorProfile>) => void;
  upsertAccount: (account: Account) => void;
  removeAccount: (id: string) => void;
  /**
   * Adds or replaces a holding. Returns false (nothing changes) when it would write a new or changed cost basis that
   * can't be recorded (costBasisWriteAllowed), the same rule as the forms; an import's raw amount, unchanged, passes.
   */
  upsertHolding: (holding: Holding) => boolean;
  removeHolding: (id: string) => void;
  /** Replaces the holdings. Returns false (nothing changes) when any would add or change a cost basis the rule refuses. */
  setHoldings: (holdings: Holding[]) => boolean;
  upsertRecommendation: (rec: Recommendation) => void;
  removeRecommendation: (id: string) => void;
  /** Sets the value-check state of several holdings at once (Confirm all, and its Undo). */
  setHoldingsVerification: (ids: string[], verification: Holding["advisorVerification"]) => void;
  /**
   * Final usability task 5: at the end of import review, the advisor confirms the saved document's statement values that
   * reconciled and passed every check (statementConfirmation), with the bulk confirm's own record. Fix round 1: only
   * the values the review showed (`shownIds`, matched to the saved holdings by their source rows) that still pass on
   * saved state; never one that wasn't shown. Returns the ids confirmed; anything else is left for its own check.
   */
  confirmStatementValues: (documentId: string, shownIds: readonly string[]) => string[];
  /** Merges fields into one holding (used by the in-place "Data to complete" fixes). */
  patchHolding: (id: string, patch: Partial<Holding>) => boolean;
  /** Advisor UX phase 1: the advisor's reviewed tax treatment for an account (or Unknown), dated now. Never inferred. */
  recordAccountTaxTreatment: (accountId: string, value: AccountTaxTreatmentAnswer) => void;
  /**
   * Advisor UX phase 1: the advisor's answer about a holding's cost basis: an amount in the holding's own currency, or
   * "unknown". Returns false (nothing changes) for an amount that can't be recorded or a holding that isn't here.
   */
  recordHoldingCostBasis: (holdingId: string, basis: number | "unknown") => boolean;
  /** Puts a deleted recommendation back at its old position (Undo). */
  restoreRecommendation: (rec: Recommendation, index: number) => void;
  setInsights: (insights: Insight[]) => void;
  dismissInsight: (d: DismissedInsight) => void;
  restoreInsight: (key: string) => void;
  /** Records the advisor's decision not to propose it (status "excluded"). */
  rejectRecommendation: (id: string, reason?: string) => void;
  /**
   * Brings a rejected recommendation back as a draft. With `intoWorkingProposal`, it also returns to the place it held
   * in that alternative, but only while that alternative is still the working draft.
   */
  reopenRecommendation: (id: string, opts?: { intoWorkingProposal?: { draftId: string; at: number } }) => void;
  addSourceDocument: (doc: SourceDocument) => void;
  updateSourceDocument: (id: string, patch: Partial<SourceDocument>) => void;
  setMarketData: (identifierKey: string, result: MarketDataResult) => void;
  applyMarketDataResults: (results: { holdingId: string; result: MarketDataResult }[]) => void;
  setFxRates: (rates: FxRate[]) => void;
  /** Stores a merged refresh (engines/fxPolicy mergeFxRefresh): its rates and its outcome. */
  applyFxRefresh: (result: { rates: FxRate[]; record: FxRefreshRecord }) => void;
  setFxConfirmation: (confirmation: FxConfirmation | null) => void;
  /** Confirms the stale or unverified rates in use now, at the shared FX clock's current instant (so it's valid at once). */
  confirmFxRates: () => void;
  toggleSection: (key: string) => void;
  setProposalNotes: (notes: string) => void;
  // Optional disclosures only; required ones always stay in the proposal.
  toggleDisclosure: (id: string) => void;
  /**
   * Approves every pending recommendation, or (#113) only those among `ids` (the records in view). Returns how many.
   * Final usability task 3, fix round 1: whether each explanation is shown in the client proposal stays as stored.
   */
  approveAllRecommendations: (ids?: string[]) => number;
  /** PR 6c-1: records the advisor's review of a candidate purchase (validated). It never approves. */
  reviewCandidate: (recommendationId: string, review: CandidateReviewInput) => { ok: true } | { ok: false; error: string };
  /** PR 6c-3: adds an approved-list entry, or replaces the one with `id`. Returns the problems; nothing is saved while there are any. */
  saveApprovedSecurity: (input: ApprovedSecurityInput, id?: string) => string[];
  /** PR 6c-3: removes an approved-list entry. A purchase already drafted from it keeps what it recorded. */
  removeApprovedSecurity: (id: string) => void;
  /**
   * #113: takes examples (prewritten samples, scripted or test-provider
   * examples) out of the working proposal: withdraws their approval and PDF
   * inclusion and removes them from the working draft. Records, origins,
   * other alternatives and approved versions are unchanged. Non-examples
   * among `ids` are ignored; a linked replacement is withdrawn as a whole.
   * Returns how many records changed.
   */
  withdrawExamplesFromProposal: (ids: string[]) => number;
  /**
   * REPEAT_PROPOSALS.md: start the next proposal from the current recorded holdings. Every recommendation frozen in an
   * approved version is taken off the working proposal, unapproved and left out of the client proposal (newProposalPlan);
   * other work, scope, targets and funding rules stay. Versions, holdings and documents are never changed.
   */
  startNewProposal: () => { ok: true; setAside: number; version: number } | { ok: false; reason: string };
  recordPdfJob: (job: PdfGenerationJob) => void;
  resetSeed: () => void;
  // Clears the client, accounts, holdings and recommendations but keeps the
  // firm & branding, which are set once and reused for every client.
  startNewClient: () => void;
  // Loads an imported document as a new engagement (keeps firm & branding). Ignored for a document whose rows can't be
  // attributed to its accounts (attributionProblem), as onboarding's applyStatementImport refuses it.
  loadImportedEngagement: (imported: ImportedWorkspace) => void;
  // Adds an imported document's accounts and holdings to the current client. Ignored for an unattributable document.
  addImportedToEngagement: (imported: ImportedWorkspace) => void;
  /**
   * Statement-first onboarding: commits one statement, all or nothing. Each statement account is added, or, by the
   * advisor's explicit choice, updates an account it overlaps (planStatementImport): that account's holdings are replaced
   * by the statement's and the account record is kept. Refused, with nothing written, when an overlapping account has no
   * decision. Holdings an update removes are handled as a deleted holding is (references kept, marked unresolved).
   */
  applyStatementImport: (imported: ImportedWorkspace, decisions: Record<string, StatementDecision | undefined>) => { ok: true; added: number; updated: number } | { ok: false; error: string };
  clearAll: () => void;
  setHasHydrated: (b: boolean) => void;
  /**
   * Replaces the workspace with a validated backup (engines/workspaceBackup),
   * all or nothing: the browser save is checked before anything changes, and
   * if it fails the current workspace stays exactly as it was (R23a).
   */
  /**
   * Replaces the workspace with a backup, as one coordinated write (#127): refused over a newer version's save or a save
   * another tab made since this tab last read it; a failed restore rolls back only over its own write. With `shown`
   * (`shownWorkspace()` when the advisor's preview was made), it is also refused when this tab no longer shows that
   * workspace, so a confirmation never applies to a workspace the advisor didn't see.
   */
  restoreWorkspace: (next: RestoredWorkspace, opts?: { shown?: string }) => Promise<{ ok: true } | { ok: false; error: string; changed?: true }>;
  /**
   * #119: the advisor's explicit re-review of an allocation strategy after a material change (scope, brief,
   * holdings or rates). Records the note and the facts as they are now; the strategy keeps its own scope and
   * weights. Throws without a note.
   */
  reviewAllocationStrategy: (id: string, note: string) => void;
  // Working draft (D1). None of these changes a holding, an approval or the
  // final-PDF inputs; each records the inputs the draft is now edited against.
  /** The accounts in the allocation scope; null goes back to "not chosen" (every non-liability account). */
  setDraftScope: (accountIds: string[] | null) => void;
  setDraftMember: (recommendationId: string, member: boolean) => void;
  /** A target weight in percent of the scope, or null to clear it. Targets never create trades. */
  setDraftTarget: (assetClass: AssetClass, pct: number | null) => void;
  /** Saves an explicit position edit (or a linked replacement's legs) as unapproved recommendations in the draft. */
  addDraftEdit: (rec: Recommendation | Recommendation[]) => void;
  /**
   * D4: accepts Copilot drafts into the active alternative as unapproved
   * members, only if the answer's context still describes the workspace.
   * Idempotent: a draft already in the workspace is skipped, never replaced.
   */
  acceptAgentDrafts: (drafts: Recommendation[], context: AgentContext) => { ok: true; added: string[]; skipped: string[] } | { ok: false; error: string };
  /** Records the current accepted values and rates as the draft's inputs. */
  recordDraftInputs: () => void;
  // D2. Funding rules live on the account, so every engine path sees them.
  /** Chooses an account's eligible cash line and minimum reserve, or clears them (null). */
  /** A reserve is stated in its cash line's currency (`reserveCurrency` must match it); null removes the rule. */
  setAccountFunding: (accountId: string, funding: { cashHoldingId: string; reserve: number; reserveCurrency: CurrencyCode } | null) => void;
  /** Copies the active draft into a new named alternative with new action IDs and no approvals, and makes it active. */
  duplicateDraft: (name: string) => void;
  /** Makes another alternative the active (editable) draft. */
  setActiveDraft: (id: string) => void;
  renameActiveDraft: (name: string) => void;
  // D2a. The library is append-only: an edit saves the next revision of the same ID.
  /** Saves a strategy (a new ID) or the next revision of `input.id`. Returns why it can't be saved, or [] when saved. */
  saveStrategy: (input: Omit<StrategyRevision, "id" | "revision" | "createdAt"> & { id?: string }) => string[];
  /** Saves a model (a new ID) or the next revision of `input.id`. Returns why it can't be saved, or [] when saved. */
  saveModel: (input: Omit<ModelRevision, "id" | "revision" | "createdAt"> & { id?: string }) => string[];
  /** Adds the synthetic example strategies and models that aren't already in the library. */
  addSyntheticLibrary: () => void;
  /**
   * Pins the active alternative to a model revision (null unpins). An
   * asset-class model sets the draft's targets; neither kind creates actions
   * or approvals. A newer revision is never followed automatically.
   */
  pinModel: (model: { id: string; revision: number } | null) => void;
  /** Records the advisor's review of a sleeve whose minimum wasn't supplied. A review, not verified eligibility. */
  recordSleeveReview: (recommendationId: string, note: string) => void;
  /**
   * D3: approves the next version of the economic package, only when the
   * shared readiness passes now. Appends it and changes nothing else: action
   * approvals, drafts and holdings stay as they are.
   */
  approveVersion: (note?: string) => { ok: true; snapshot: ApprovedSnapshot } | { ok: false; failing: string[] };
  /**
   * Final usability task 3: "Approve version". Re-reads the workspace now (when the advisor confirms), approves every
   * pending recommendation of the active alternative and approves the next version, in one write, only when every
   * record is eligible (bulkApproval) and the shared readiness passes on the result (approveVersionPlan, then
   * buildSnapshot). Otherwise nothing changes and every reason is returned. Never changes what the client proposal shows.
   * `shown`: the pending records the advisor saw in the dialog; if the set to approve is different now, nothing changes.
   */
  /** 8l: `include` is the explanations the dialog listed for showing in the client proposal; checked against includeAllPlan. */
  approveRecommendationsAndVersion: (note?: string, shown?: string[], include?: string[]) => { ok: true; approved: string[]; snapshot: ApprovedSnapshot } | { ok: false; reasons: string[] };
  /**
   * Final polish P1: "Include all eligible in the client proposal". Re-plans now (includeAllPlan) and, only when the
   * records to include are exactly those the advisor saw (`shown`), turns on "Show in client proposal" for them. Changes
   * nothing else: no approval, no status, no version.
   */
  /**
   * Final polish P1: records Unknown for the missing cost bases the advisor was shown (costBasisMissingIds), in one
   * write. Refused, changing nothing, when that list changed since it was shown. Never touches an amount or an Unknown.
   */
  recordMissingCostBasisUnknown: (shown: string[]) => { ok: true; recorded: string[] } | { ok: false; reason: string };
  includeAllEligible: (shown: string[]) => { ok: true; included: string[] } | { ok: false; reasons: string[] };
  /**
   * Codex review of 29264cb (P1): approves (or unapproves) every trade of one trade group, read from the complete set, in
   * one write; refused, with nothing written, while a trade is rejected, deleted or not eligible (tradeGroupApprovalPlan).
   */
  setTradeGroupApproval: (groupId: string, approved: boolean) => { ok: true; ids: string[] } | { ok: false; reasons: string[] };
}

function initialProposal(): Proposal {
  const now = new Date().toISOString();
  return {
    id: "prop_blackwell_2026q2",
    clientId: SEED_CLIENT.id,
    advisorId: SEED_ADVISOR.id,
    title: "Harrow household — 2026 Wealth Proposal",
    createdAt: now,
    updatedAt: now,
    approvalStatus: "draft",
    sections: DEFAULT_PROPOSAL_SECTIONS,
    recommendationIds: [],
    assumptionIds: [],
    disclosureIds: DISCLOSURE_LIBRARY.filter((d) => d.required).map((d) => d.id),
  };
}

const seedState = (): AtlasState => ({
  // #123: a newly opened fictional sample arrives with its client brief answered and reviewed (src/data/sampleBrief.ts),
  // so a proposal can be prepared on the first visit. The advisor's own seed keeps an undiscussed brief.
  client: SAMPLE_MODE ? sampleClient(new Date().toISOString()) : SEED_CLIENT,
  advisor: SEED_ADVISOR,
  accounts: SEED_ACCOUNTS,
  holdings: SEED_HOLDINGS,
  fxRates: SEED_FX_RATES,
  // #111: the fictional portfolio arrives with no recommendations. The advisor
  // reviews the client's objectives, runs an analysis and adds the drafts they
  // choose. The prewritten samples (SEED_RECOMMENDATIONS) stay a fixture for
  // tests that load them explicitly; a saved workspace keeps whatever it holds.
  recommendations: [],
  insights: [],
  dismissedInsights: [],
  sourceDocuments: [],
  marketDataByIdentifier: Object.fromEntries(SEED_MARKET_QUOTES.map((q) => [`${q.identifier.type}:${q.identifier.value}`, q])),
  proposalSections: DEFAULT_PROPOSAL_SECTIONS,
  proposal: initialProposal(),
  disclosures: DISCLOSURE_LIBRARY,
  pdfHistory: [],
  fxRefresh: null,
  fxConfirmation: null,
  workingDraft: newWorkingDraft(new Date().toISOString()),
  alternatives: [],
  strategies: [],
  models: [],
  approvedList: [],
  snapshots: [],
  classifications: [],
  hasHydrated: false,
});

const blankState = (): AtlasState => blankWorkspace();
/**
 * Multiple clients (owner, 14 Dec): an engagement keeps one client identity. Inside an engagement tab, starting over or
 * loading a document resets this engagement's client (a blank workspace that keeps its client id); a different client
 * is added from the clients list. Before the list exists, a blank workspace gets a new client as before.
 */
const blankForThisEngagement = (current: AtlasState): AtlasState => {
  const fresh = blankState();
  if (!currentEngagementId()) return fresh;
  const id = current.client.id;
  return { ...fresh, client: { ...fresh.client, id }, proposal: { ...fresh.proposal, clientId: id } };
};

// Upgrades a workspace saved by an earlier version of the app. Exported so
// each step can be unit-tested.
export function migrateAtlasState(persisted: unknown, version: number): AtlasState {
  const state = persisted as AtlasState;
  if (version < 2 && state?.advisor?.name === "Margaret S. Whitfield, CFA, CFP®") {
    state.advisor = { ...state.advisor, name: SEED_ADVISOR.name };
  }
  if (version < 2 && Array.isArray(state?.pdfHistory)) {
    state.pdfHistory = state.pdfHistory.filter((j) => j.status !== "running");
  }
  // v3: new disclosures (fees, conflicts, not-an-offer, client-provided
  // information, held-away assets) and a strengthened data-source text.
  // The library has no in-app editor, so refresh it from the source and
  // add any newly required disclosure to the proposal.
  if (version < 3 && state) {
    state.disclosures = DISCLOSURE_LIBRARY;
    if (state.proposal) {
      const ids = new Set(state.proposal.disclosureIds ?? []);
      for (const d of DISCLOSURE_LIBRARY) if (d.required) ids.add(d.id);
      state.proposal = { ...state.proposal, disclosureIds: [...ids] };
    }
  }
  // v4: white-label branding. The sample firm is renamed so it no longer
  // shares the product's name, and the old remote-logo URL field is dropped
  // (the PDF server would have fetched it); logos are now uploaded images.
  if (version < 4 && state?.advisor) {
    const { firmLogoUrl: _dropped, ...advisor } = state.advisor as AdvisorProfile & { firmLogoUrl?: string };
    void _dropped;
    state.advisor =
      advisor.firmName === LEGACY_SAMPLE_FIRM_NAME
        ? { ...advisor, firmName: SEED_ADVISOR.firmName, email: SEED_ADVISOR.email }
        : advisor;
  }
  // v5 (#24): recommendation amounts are denominated in their own currency.
  // Until now the engine calculated them in the reporting currency whatever
  // their label said, so each takes that currency (every effect stays the
  // same); a differing old label is kept for the advisor to review. The
  // proposal's own output currency and country are dropped: the client
  // settings are the only source.
  if (version < 5 && state) {
    const calculatedIn = state.client?.proposalOutputCurrency || "USD";
    const now = new Date().toISOString();
    if (Array.isArray(state.recommendations)) {
      state.recommendations = state.recommendations.map((r) => migrateRecommendationCurrency(r, calculatedIn, now));
    }
    if (state.proposal) {
      const { outputCurrency: _c, outputCountry: _k, ...proposal } = state.proposal as Proposal & { outputCurrency?: string; outputCountry?: string };
      void _c;
      void _k;
      state.proposal = proposal;
    }
  }
  // v6 (#26): rate age is computed from each rate's date, so the stored
  // isStale flag (never set by the app) is dropped. Every rate, date and
  // source is kept; nothing else changes.
  if (version < 6 && state && Array.isArray(state.fxRates)) {
    state.fxRates = state.fxRates.map((r) => {
      const { isStale: _drop, ...rate } = r as FxRate & { isStale?: boolean };
      void _drop;
      return rate;
    });
  }
  // v7 (D1): one working draft. An existing workspace's draft holds its
  // approved recommendations, in saved order, so its preview equals the
  // proposal it already had; nothing about the recommendations changes.
  // Idempotent: a draft that's already there is kept.
  if (version < 7 && state && !state.workingDraft) {
    state.workingDraft = legacyWorkingDraft(Array.isArray(state.recommendations) ? state.recommendations : [], new Date().toISOString());
  }
  // v8 (D2): named alternatives (none yet), funding rules on accounts (none
  // yet). Nothing existing changes. Idempotent.
  if (version < 8 && state && !Array.isArray(state.alternatives)) {
    state.alternatives = [];
  }
  // v9 (D2a): an empty strategy/model library; no alternative is pinned to a
  // model (an absent pin reads as none). Nothing existing changes. Idempotent.
  if (version < 9 && state) {
    if (!Array.isArray(state.strategies)) state.strategies = [];
    if (!Array.isArray(state.models)) state.models = [];
  }
  // v10 (D3): no approved versions yet; earlier documents name none.
  // Nothing existing changes. Idempotent.
  if (version < 10 && state && !Array.isArray(state.snapshots)) {
    state.snapshots = [];
  }
  // PR 6c-3: an empty approved list (additive, no version change). Nothing existing changes. Idempotent.
  if (state && !Array.isArray(state.approvedList)) state.approvedList = [];
  // v13 (PR 3): an empty classification list. Nothing existing changes. Idempotent.
  if (version < 13 && state && !Array.isArray(state.classifications)) {
    state.classifications = [];
  }
  // v11 (#109): client discovery. Nothing is added: a profile without a
  // discovery record has every question "Not discussed yet", and its older
  // levels and defaults are never read as the client's answers. Approved
  // versions are untouched. Idempotent.
  // v12 (PR 1): the new discovery questions and the Unknown and Declined
  // states. Nothing is added or rewritten: a new question with no state is
  // "Not discussed yet", and every recorded answer and review hash is kept.
  return state;
}

/** The same checks, apart from the random id and the derivation time each one is given when it is derived. */
function sameInsights(a: Insight[], b: Insight[]): boolean {
  const content = (list: Insight[]) =>
    JSON.stringify(
      list.map(({ id: _id, ...rest }) => rest),
      (key, value) => (key === "generatedAt" ? undefined : value)
    );
  return a.length === b.length && content(a) === content(b);
}

// The draft after a change, with the inputs it is now edited against.
function draftChange(s: AtlasState, patch: Partial<WorkingDraft>): { workingDraft: WorkingDraft } {
  const now = new Date().toISOString();
  const draft = { ...s.workingDraft, ...patch };
  const inputs = draftBasisInputs({ holdings: s.holdings, accounts: s.accounts, recommendations: s.recommendations, fxRates: s.fxRates, reportingCurrency: s.client.proposalOutputCurrency, draft });
  return { workingDraft: { ...draft, inputBasis: recordInputBasis(inputs, now), updatedAt: now } };
}

// A recommendation saved without an amount keeps its legacy effect, but a new
// approval needs an explicit size first (R07): the approval isn't recorded.
// PR 6b: an exploratory decision's records are never approved either.
// PR 6c-1: with the decision's records and the client, so an unreviewed or restricted candidate keeps it exploratory.
/** Final usability task 3, fix round 1: Approve version refuses when the pending set differs from what the dialog showed. */
const COST_BASIS_CHANGED = "The list changed after you opened it. Nothing was recorded: review the updated list and record again.";
const INCLUDE_CHANGED = "The list changed after you opened this. Nothing was changed: review the updated list and include again.";
const LIST_CHANGED = "The list changed after you opened this. Nothing was approved: review the updated list and approve again.";
function sameIds(a: string[], b: string[]): boolean {
  const x = new Set(a);
  const y = new Set(b);
  return x.size === y.size && [...x].every((id) => y.has(id));
}

function guardApproval(
  prev: Recommendation | undefined,
  next: Recommendation,
  ws: { recommendations: Recommendation[]; client: ClientProfile; holdings: Holding[]; classifications: SecurityClassification[]; workingDraft?: WorkingDraft; alternatives?: WorkingDraft[] }
): Recommendation {
  const approving = next.approvedByAdvisor && !prev?.approvedByAdvisor;
  // Codex review of 7a98738 (P1): nor while it, or its group or decision, would buy what the client now restricts.
  // Codex review of 29264cb (P1): nor a rejected record (it is reopened first), nor a trade of an incomplete group.
  if (!approving || (!needsIntentRestatement(next) && !isExploratory(next, ws.recommendations, ws.client) && !approvalRestriction(next, ws) && !approvalIntegrityProblem(prev?.status === "excluded" ? { ...next, status: prev.status } : next, ws.recommendations, ws.workingDraft ? [ws.workingDraft, ...(ws.alternatives ?? [])] : undefined))) return next;
  return { ...next, approvedByAdvisor: false, status: prev?.status ?? "draft", includeInPdf: prev?.includeInPdf ?? false };
}

/** PR 3: one classification changed by an engine rule, or nothing changed and the reason. */
function commitClassification(
  get: () => AtlasState,
  set: (patch: Partial<AtlasState>) => void,
  key: string,
  change: (c: SecurityClassification) => SecurityClassification
): { ok: true } | { ok: false; error: string } {
  const list = get().classifications;
  const current = classificationFor(list, key);
  if (!current) return { ok: false, error: "There is no classification for this security." };
  try {
    const next = change(structuredClone(current));
    set({ classifications: list.map((c) => (c === current ? next : c)) });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** The edited client, unless the edit takes a valid discovery outside the persisted schema (#159 review). */
/** Displayed fingerprints ({ question: hash }), as opposed to nothing or an event a handler passed along. */
function isShownFingerprints(x: unknown): x is Partial<Record<DiscoveryQuestionId, string>> {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  // An empty set of fingerprints reviews nothing; it never widens to every answer.
  return Object.values(x).every((v) => typeof v === "string");
}

function withinSchema(before: ClientProfile, after: ClientProfile): Partial<AtlasState> {
  return discoveryProblem(after.discovery) && !discoveryProblem(before.discovery) ? {} : { client: after };
}

export const useAtlasStore = create<AtlasState & AtlasActions>()(
  persist(
    (set, get) =>
      // #127: every action first adopts a save another tab made since this tab last read or wrote (src/store/tabSync.ts).
      freshBeforeActions({
      ...seedState(),
      setClient: (patch) => set((s) => ({ client: { ...s.client, ...patch } })),
      // #159 review: an answer that backups and approved versions would refuse (a fractional age, a rate over 100%) is
      // not recorded; the form shows why. A discovery already outside the schema isn't locked by this.
      // PR 5 (8o): with the portfolio's concentration facts, so an entry in Securities to retain can record Keep.
      setDiscoveryAnswer: (question, value) =>
        set((s) => withinSchema(s.client, recordAnswer(s.client, question, value, new Date().toISOString(), discoveryFactsOf(s.holdings, s.fxRates, s.client.proposalOutputCurrency, s.classifications)))),
      setDiscoveryNotDiscussed: (question) => set((s) => ({ client: markNotDiscussed(s.client, question, new Date().toISOString()) })),
      setDiscoveryState: (question, state, note) => set((s) => withinSchema(s.client, recordAnswerState(s.client, question, state, note, new Date().toISOString()))),
      setDiscoveryClarification: (question, note) => set((s) => withinSchema(s.client, setClarification(s.client, question, note, new Date().toISOString()))),
      // Only displayed fingerprints narrow the review (an event passed as a handler argument never does). 21 Dec (Codex
      // P2 on #178): an answer whose fingerprint differs from what was shown (another tab changed it, adopted when this
      // action ran) is reported as changed and not reviewed; the others only when the one review rule accepts them.
      recordDiscoveryReview: (shown) => {
        const s = get();
        const now = new Date().toISOString();
        if (!isShownFingerprints(shown)) {
          const after = recordReview(s.client, now);
          const ids = Object.keys(after.discovery?.answers ?? {}) as DiscoveryQuestionId[];
          set({ client: after });
          return { reviewed: ids.filter((q) => questionStatus(s.client, q) !== "reviewed" && questionStatus(after, q) === "reviewed"), changed: [] };
        }
        const facts = discoveryFactsOf(s.holdings, s.fxRates, s.client.proposalOutputCurrency, s.classifications);
        const asked = Object.keys(shown) as DiscoveryQuestionId[];
        const changed = asked.filter((q) => answerHash(s.client, q) !== shown[q]);
        const reviewed = asked.filter((q) => !changed.includes(q) && reviewCompletes(s.client, q, facts).ok);
        if (reviewed.length) set({ client: recordReview(s.client, now, reviewed) });
        return { reviewed, changed };
      },
      confirmDiscoveryAnswer: (question, shown) => {
        const s = get();
        if (answerHash(s.client, question) !== shown) return { ok: false, reason: "This answer changed after it was shown, perhaps in another tab. Check it, then confirm again." };
        const facts = discoveryFactsOf(s.holdings, s.fxRates, s.client.proposalOutputCurrency, s.classifications);
        if (questionStatus(s.client, question) === "reviewed") {
          const issue = requiredDiscovery(s.client, facts).items.find((i) => i.question === question)?.issue ?? null;
          return issue ? { ok: false, reason: issue } : { ok: true };
        }
        const check = reviewCompletes(s.client, question, facts);
        if (check.ok) set({ client: recordReview(s.client, new Date().toISOString(), [question]) });
        return check;
      },
      recordClassification: (record) => {
        const list = get().classifications;
        const existing = classificationFor(list, record.key);
        try {
          if (!existing) {
            const problems = classificationProblems(record);
            if (problems.length) return { ok: false, error: problems.join(" ") };
            set({ classifications: [...list, structuredClone(record)] });
            return { ok: true, conflicts: [] };
          }
          const merged = mergeSourceUpdate(existing, structuredClone(record));
          set({ classifications: list.map((c) => (c === existing ? merged.record : c)) });
          return { ok: true, conflicts: merged.conflicts };
        } catch (e) {
          return { ok: false, error: (e as Error).message };
        }
      },
      enrichClassifications: (records) => {
        const recorded: string[] = [];
        const kept: string[] = [];
        for (const r of records) {
          // Checked again as it writes: the advisor may have recorded this security while the lookup ran.
          const open = r.provenance.status === "verified" && openToSource(classificationFor(get().classifications, r.key));
          if (open && get().recordClassification(r).ok) recorded.push(r.key);
          else kept.push(r.key);
        }
        return { recorded, kept };
      },
      correctClassificationField: (key, field, to, reason) =>
        commitClassification(get, set, key, (c) => correctClassification(c, field, to, reason, new Date().toISOString())),
      suggestClassification: (key, fields) => commitClassification(get, set, key, (c) => recordSuggestion(c, fields, new Date().toISOString())),
      acceptClassificationSuggestion: (key, reason) => commitClassification(get, set, key, (c) => acceptSuggestion(c, reason, new Date().toISOString())),
      removeClassification: (key) =>
        set((s) => ({ classifications: s.classifications.filter((c) => normalClassificationKey(c.key) !== normalClassificationKey(key)) })),
      setShareSettings: (next) =>
        set((s) => {
          if (next.mode !== "private" && next.mode !== "security_specific") return {};
          // PR 6c-3: an approved-list entry can be named like a holding.
          const ids = new Set([...s.holdings.map((h) => h.id), ...s.approvedList.map((e) => e.id)]);
          return { shareSettings: { mode: next.mode, named: next.mode === "security_specific" ? [...new Set(next.named)].filter((id) => ids.has(id)) : [] } };
        }),
      reviewDiscoveryAnswers: (questions) => set((s) => ({ client: recordReview(s.client, new Date().toISOString(), questions) })),
      answerReviewed: (question, value) =>
        set((s) => {
          const now = new Date().toISOString();
          const facts = discoveryFactsOf(s.holdings, s.fxRates, s.client.proposalOutputCurrency, s.classifications);
          return { client: recordReview(recordAnswer(s.client, question, value, now, facts), now, [question]) };
        }),
      setAnalysisNote: (note) => set((s) => ({ client: setAnalysisNote(s.client, note) })),
      setAdvisor: (patch) => set((s) => ({ advisor: { ...s.advisor, ...patch } })),
      upsertAccount: (account) =>
        set((s) => ({
          accounts: s.accounts.some((a) => a.id === account.id)
            ? s.accounts.map((a) => (a.id === account.id ? { ...a, ...account } : a))
            : [...s.accounts, account],
        })),
      // Recommendations linked to what's removed are kept for review, not
      // deleted or redirected (engines/recommendationLinks).
      removeAccount: (id) =>
        set((s) => ({
          accounts: s.accounts.filter((a) => a.id !== id),
          holdings: s.holdings.filter((h) => h.accountId !== id),
          recommendations: markRemovedLinks(
            s.recommendations,
            { holdingIds: new Set(s.holdings.filter((h) => h.accountId === id).map((h) => h.id)), accountIds: new Set([id]) },
            todayIso()
          ),
        })),
      upsertHolding: (h) => {
        const was = get().holdings.find((x) => x.id === h.id);
        if (!costBasisWriteAllowed(was, was ? { ...was, ...h } : h)) return false;
        set((s) => ({
          holdings: s.holdings.some((x) => x.id === h.id)
            ? s.holdings.map((x) => (x.id === h.id ? { ...x, ...h } : x))
            : [...s.holdings, h],
        }));
        return true;
      },
      removeHolding: (id) =>
        set((s) => ({
          holdings: s.holdings.filter((h) => h.id !== id),
          recommendations: markRemovedLinks(s.recommendations, { holdingIds: new Set([id]), accountIds: new Set() }, todayIso()),
        })),
      setHoldings: (holdings) => {
        const was = new Map(get().holdings.map((h) => [h.id, h]));
        if (!holdings.every((h) => costBasisWriteAllowed(was.get(h.id), h))) return false;
        set({ holdings });
        return true;
      },
      // Every save goes through the edit rules: a material change to an
      // approved recommendation clears its approval (see withApprovalRule).
      upsertRecommendation: (rec) =>
        set((s) => ({
          recommendations: s.recommendations.some((r) => r.id === rec.id)
            ? s.recommendations.map((r) => (r.id === rec.id ? withOrigin(r, withApprovalRule(r, guardApproval(r, { ...r, ...rec }, s)), new Date().toISOString()) : r))
            : [...s.recommendations, withOrigin(undefined, guardApproval(undefined, rec, s), new Date().toISOString())],
        })),
      removeRecommendation: (id) =>
        set((s) => ({ recommendations: s.recommendations.filter((r) => r.id !== id) })),
      patchHolding: (id, patch) => {
        const was = get().holdings.find((h) => h.id === id);
        if (!was || !costBasisWriteAllowed(was, { ...was, ...patch })) return false;
        set((s) => ({
          holdings: s.holdings.map((h) => (h.id === id ? { ...h, ...patch, updatedAt: todayIso() } : h)),
        }));
        return true;
      },
      recordAccountTaxTreatment: (accountId, value) =>
        set((s) => {
          const at = new Date().toISOString();
          return { accounts: s.accounts.map((a) => (a.id === accountId ? withTaxTreatment(a, value, at) : a)) };
        }),
      recordHoldingCostBasis: (holdingId, basis) => {
        const h = get().holdings.find((x) => x.id === holdingId);
        const next = h ? withCostBasis(h, basis, new Date().toISOString()) : null;
        if (!next) return false;
        set((s) => ({ holdings: s.holdings.map((x) => (x.id === holdingId ? next : x)) }));
        return true;
      },
      confirmStatementValues: (documentId, shownIds) => {
        const s = get();
        const doc = s.sourceDocuments.find((d) => d.id === documentId);
        if (!doc) return [];
        const shown = new Set(shownIds);
        const ids = statementConfirmation(s.holdings, doc, { rates: s.fxRates, reportingCurrency: s.client.proposalOutputCurrency }).eligibleIds.filter((id) => shown.has(id));
        if (ids.length) get().setHoldingsVerification(ids, "advisor_approved");
        return ids;
      },
      setHoldingsVerification: (ids, verification) =>
        set((s) => {
          const target = new Set(ids);
          const now = todayIso();
          return {
            holdings: s.holdings.map((h) => (target.has(h.id) ? { ...h, advisorVerification: verification, updatedAt: now } : h)),
          };
        }),
      restoreRecommendation: (rec, index) =>
        set((s) => {
          if (s.recommendations.some((r) => r.id === rec.id)) return {};
          const next = [...s.recommendations];
          next.splice(Math.max(0, Math.min(index, next.length)), 0, rec);
          return { recommendations: next };
        }),
      // #127: the checks are re-derived whenever holdings change, each time with new random ids and a new derivation time.
      // Saving only when a check itself changed keeps two open tabs from re-saving each other's identical checks back
      // and forth. An unchanged check keeps the id and time it was first saved with.
      setInsights: (insights) => {
        if (sameInsights(get().insights, insights)) return;
        tabSync.inBackground(() => set({ insights }));
      },
      dismissInsight: (d) =>
        set((s) => ({ dismissedInsights: [d, ...s.dismissedInsights.filter((x) => x.key !== d.key)] })),
      restoreInsight: (key) => set((s) => ({ dismissedInsights: s.dismissedInsights.filter((x) => x.key !== key) })),
      // A rejected recommendation also leaves the working draft (reopening it
      // doesn't put it back: joining the draft is an explicit choice).
      rejectRecommendation: (id, reason) =>
        set((s) => ({
          ...(s.workingDraft.memberIds.includes(id) ? draftChange(s, { memberIds: s.workingDraft.memberIds.filter((x) => x !== id) }) : {}),
          alternatives: s.alternatives.map((d) => (d.memberIds.includes(id) ? { ...d, memberIds: d.memberIds.filter((x) => x !== id) } : d)),
          recommendations: s.recommendations.map((r) =>
            r.id === id
              ? {
                  ...r,
                  status: "excluded",
                  approvedByAdvisor: false,
                  includeInPdf: false,
                  rejectionReason: reason?.trim() || undefined,
                  rejectedAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                }
              : r
          ),
        })),
      reopenRecommendation: (id, opts) =>
        set((s) => {
          const recommendations = s.recommendations.map((r) =>
            r.id === id ? { ...r, status: "draft" as const, rejectionReason: undefined, rejectedAt: undefined, updatedAt: new Date().toISOString() } : r
          );
          // FINAL_UI_UX_POLISH_PLAN.md 8a: Reopen on the card returns a recommendation rejected from the working proposal to
          // the place it held there (saved order is the evaluation order), unless another alternative holds it meanwhile.
          // Codex review of 856a175: only into the alternative it was rejected from, so switching alternatives (another
          // screen, another tab) before Reopen never adds it to a different one.
          const into = opts?.intoWorkingProposal;
          const at = into && into.draftId === s.workingDraft.id ? into.at : null;
          const elsewhere = s.alternatives.some((d) => d.memberIds.includes(id));
          if (at == null || at < 0 || elsewhere || s.workingDraft.memberIds.includes(id) || !recommendations.some((r) => r.id === id)) return { recommendations };
          const memberIds = [...s.workingDraft.memberIds];
          memberIds.splice(Math.max(0, Math.min(at, memberIds.length)), 0, id);
          return { recommendations, ...draftChange({ ...s, recommendations }, { memberIds }) };
        }),
      addSourceDocument: (doc) => set((s) => ({ sourceDocuments: [doc, ...s.sourceDocuments] })),
      updateSourceDocument: (id, patch) =>
        set((s) => ({
          sourceDocuments: s.sourceDocuments.map((d) => (d.id === id ? { ...d, ...patch } : d)),
        })),
      setMarketData: (key, result) =>
        set((s) => ({ marketDataByIdentifier: { ...s.marketDataByIdentifier, [key]: result } })),
      applyMarketDataResults: (results) =>
        set((s) => {
          const md = { ...s.marketDataByIdentifier };
          for (const { result } of results) {
            md[`${result.identifier.type}:${result.identifier.value}`] = result;
          }
          return { marketDataByIdentifier: md };
        }),
      setFxRates: (rates) => set({ fxRates: rates }),
      applyFxRefresh: ({ rates, record }) => set({ fxRates: rates, fxRefresh: record }),
      setFxConfirmation: (confirmation) => set({ fxConfirmation: confirmation }),
      confirmFxRates: () => {
        const s = get();
        // fxClock.now() catches the on-screen time up first: a confirmation
        // timed after a stale snapshot would read as future-dated (invalid).
        const now = new Date(fxClock.now());
        set({ fxConfirmation: confirmStaleRates({ holdings: s.holdings, accounts: s.accounts, recommendations: s.recommendations, fxRates: s.fxRates, reportingCurrency: s.client.proposalOutputCurrency, now }) });
      },
      toggleSection: (key) =>
        set((s) => ({
          proposalSections: s.proposalSections.map((p) =>
            p.key === key ? { ...p, enabled: !p.enabled } : p
          ),
          proposal: {
            ...s.proposal,
            sections: s.proposal.sections.map((p) => (p.key === key ? { ...p, enabled: !p.enabled } : p)),
          },
        })),
      setProposalNotes: (notes) => set((s) => ({ proposal: { ...s.proposal, notes } })),
      toggleDisclosure: (id) =>
        set((s) => {
          const d = s.disclosures.find((x) => x.id === id);
          if (!d || d.required) return {};
          const ids = s.proposal.disclosureIds;
          return {
            proposal: {
              ...s.proposal,
              disclosureIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id],
            },
          };
        }),
      reviewCandidate: (recommendationId, review) => {
        const s = get();
        const r = reviewedCandidate(s.recommendations.find((x) => x.id === recommendationId), review, new Date().toISOString());
        if (!r.ok) return r;
        set({ recommendations: s.recommendations.map((x) => (x.id === recommendationId ? r.rec : x)) });
        return { ok: true };
      },
      saveApprovedSecurity: (input, id) => {
        const s = get();
        if (id && !s.approvedList.some((e) => e.id === id)) return ["That approved-list entry no longer exists."];
        if (!id && s.approvedList.length >= MAX_APPROVED_LIST) return [`The approved list holds at most ${MAX_APPROVED_LIST} securities.`];
        const r = approvedSecurity(input, id ?? safeId("appr"), new Date().toISOString());
        if (!r.ok) return [r.error];
        set({ approvedList: id ? s.approvedList.map((e) => (e.id === id ? r.entry : e)) : [...s.approvedList, r.entry] });
        return [];
      },
      removeApprovedSecurity: (id) => set((s) => ({ approvedList: s.approvedList.filter((e) => e.id !== id) })),
      approveAllRecommendations: (ids) => {
        // Rejected recommendations are a decision already made: not "pending".
        // One saved without an amount needs an explicit size first (R07).
        const only = ids ? new Set(ids) : null;
        const skip = (r: Recommendation) => (only != null && !only.has(r.id)) || r.approvedByAdvisor || r.status === "excluded" || needsIntentRestatement(r) || isExploratory(r, get().recommendations, get().client) || approvalRestriction(r, get()) != null;
        // Codex review of 29264cb: a trade group is approved whole or not at all, judged on the complete set.
        const pending = wholeGroupsOnly(get().recommendations.filter((r) => !skip(r)), get().recommendations, [get().workingDraft, ...get().alternatives]);
        const approve = new Set(pending.map((r) => r.id));
        const now = new Date().toISOString();
        set((s) => ({
          recommendations: s.recommendations.map((r) => (approve.has(r.id) ? { ...r, approvedByAdvisor: true, status: "approved", updatedAt: now } : r)),
        }));
        return pending.length;
      },
      // Upsert by id: a job is recorded as "running" and later updated to its
      // final status, which must replace the running entry, not add another.
      recordPdfJob: (job) =>
        set((s) => ({
          pdfHistory: s.pdfHistory.some((j) => j.id === job.id)
            ? s.pdfHistory.map((j) => (j.id === job.id ? job : j))
            : [job, ...s.pdfHistory].slice(0, 25),
        })),
      resetSeed: () => set({ ...seedState(), hasHydrated: true }),
      startNewClient: () =>
        set((s) => {
          const fresh = blankForThisEngagement(s);
          // Task 6: the allow-listed advisor and firm fields only. The strategy/model library is the advisor's reference
          // data, kept like the firm.
          const advisor = carriedAdvisor(s.advisor) ?? fresh.advisor;
          return { ...fresh, advisor, strategies: s.strategies, models: s.models, approvedList: s.approvedList, proposal: { ...fresh.proposal, advisorId: advisor.id } };
        }),
      loadImportedEngagement: (imported) =>
        set((s) => {
          // The review of bad7482: a document whose rows can't be attributed to its accounts is never saved (the Import
          // Center disables its Save too); one account statement at a time.
          if (attributionProblem(imported)) return {};
          const fresh = blankForThisEngagement(s);
          const name = imported.clientName?.trim() || "Imported client";
          const advisor = carriedAdvisor(s.advisor) ?? fresh.advisor;
          return {
            ...fresh,
            advisor,
            strategies: s.strategies,
            models: s.models,
            approvedList: s.approvedList,
            client: { ...fresh.client, fullName: name, householdName: name },
            accounts: imported.accounts,
            holdings: imported.holdings,
            sourceDocuments: [imported.sourceDocument],
            proposal: { ...fresh.proposal, advisorId: advisor.id, title: `${name} — Wealth Proposal` },
          };
        }),
      addImportedToEngagement: (imported) =>
        set((s) =>
          attributionProblem(imported)
            ? {}
            : {
                accounts: [...s.accounts, ...imported.accounts],
                holdings: [...s.holdings, ...imported.holdings],
                sourceDocuments: [imported.sourceDocument, ...s.sourceDocuments],
              }
        ),
      applyStatementImport: (imported, decisions) => {
        const s = get();
        const plan = planStatementImport(imported, s);
        const problem = attributionProblem(imported) ?? decisionProblem(plan, decisions);
        if (problem) return { ok: false, error: problem };
        const now = todayIso();
        const added: Account[] = [];
        const holdings: Holding[] = [];
        const updated = new Map<string, Account>();
        for (const p of plan) {
          const d = decisions[p.incoming.id];
          if (d?.kind === "update") {
            const target = s.accounts.find((a) => a.id === d.accountId)!;
            updated.set(target.id, { ...target, asOf: p.incoming.asOf ?? target.asOf, accountNumberMasked: target.accountNumberMasked ?? p.incoming.accountNumberMasked, updatedAt: now });
            holdings.push(...p.holdings.map((h) => ({ ...h, accountId: target.id })));
          } else {
            added.push(p.incoming);
            holdings.push(...p.holdings);
          }
        }
        const removed = new Set(s.holdings.filter((h) => updated.has(h.accountId)).map((h) => h.id));
        set({
          accounts: [...s.accounts.map((a) => updated.get(a.id) ?? a), ...added],
          holdings: [...s.holdings.filter((h) => !removed.has(h.id)), ...holdings],
          sourceDocuments: [imported.sourceDocument, ...s.sourceDocuments],
          recommendations: removed.size ? markRemovedLinks(s.recommendations, { holdingIds: removed, accountIds: new Set() }, now) : s.recommendations,
        });
        return { ok: true, added: added.length, updated: updated.size };
      },
      clearAll: () => set(blankState()),
      setHasHydrated: (b) => set({ hasHydrated: b }),
      setDraftScope: (accountIds) => set((s) => draftChange(s, { scopeAccountIds: accountIds == null ? null : [...new Set(accountIds)] })),
      // A linked replacement joins or leaves as a whole. An action that
      // belongs to another alternative can't join this one (each
      // alternative's actions are its own).
      setDraftMember: (id, member) =>
        set((s) => {
          const rec = s.recommendations.find((r) => r.id === id);
          if (member && (!rec || rec.status === "excluded")) return {};
          const ids = rec?.linked ? s.recommendations.filter((r) => r.linked?.groupId === rec.linked!.groupId).map((r) => r.id) : [id];
          if (member && s.alternatives.some((d) => ids.some((x) => d.memberIds.includes(x)))) return {};
          const others = s.workingDraft.memberIds.filter((x) => !ids.includes(x));
          return draftChange(s, { memberIds: member ? [...others, ...ids] : others });
        }),
      withdrawExamplesFromProposal: (ids) => {
        const s = get();
        const chosen = s.recommendations.filter((r) => ids.includes(r.id) && exampleKind(r) != null);
        const groups = new Set(chosen.map((r) => r.linked?.groupId).filter(Boolean));
        const affected = new Set(s.recommendations.filter((r) => chosen.includes(r) || (r.linked && groups.has(r.linked.groupId))).map((r) => r.id));
        const changing = s.recommendations.filter((r) => affected.has(r.id) && (r.approvedByAdvisor || r.includeInPdf || s.workingDraft.memberIds.includes(r.id)));
        if (changing.length === 0) return 0;
        const now = new Date().toISOString();
        set((st) => {
          // Not a content edit: the origin is untouched, exactly like Unapprove.
          const recommendations = st.recommendations.map((r) => (affected.has(r.id) ? { ...r, approvedByAdvisor: false, includeInPdf: false, status: r.status === "excluded" ? r.status : ("draft" as const), updatedAt: now } : r));
          return { recommendations, ...draftChange({ ...st, recommendations }, { memberIds: st.workingDraft.memberIds.filter((x) => !affected.has(x)) }) };
        });
        return changing.length;
      },
      startNewProposal: () => {
        const plan = newProposalPlan(get(), new Date().toISOString());
        if (!plan.ok) return plan;
        // Not a content edit: origins are untouched, exactly like Unapprove. The draft's input basis is recorded again,
        // so a decision Claude made on the earlier proposal no longer matches it.
        set((st) => ({ recommendations: plan.recommendations, ...draftChange({ ...st, recommendations: plan.recommendations }, { memberIds: plan.memberIds }) }));
        return { ok: true, setAside: plan.setAside, version: plan.version };
      },
      setDraftTarget: (assetClass, pct) =>
        set((s) => {
          const targets = { ...s.workingDraft.targets };
          if (pct == null) delete targets[assetClass];
          else if (Number.isFinite(pct) && pct >= 0 && pct <= 100) targets[assetClass] = pct;
          else return {};
          return draftChange(s, { targets });
        }),
      addDraftEdit: (input) =>
        set((s) => {
          const now = new Date().toISOString();
          // A desk edit is the advisor's own; an accepted AI draft arrives with the origin its run stamped.
          const recs = (Array.isArray(input) ? input : [input]).map((r) => withOrigin(s.recommendations.find((x) => x.id === r.id), r, now));
          const ids = new Set(recs.map((r) => r.id));
          const next = { ...s, recommendations: [...s.recommendations.filter((r) => !ids.has(r.id)), ...recs.map((r) => guardApproval(undefined, r, { recommendations: [...s.recommendations.filter((x) => !ids.has(x.id)), ...recs], client: s.client, holdings: s.holdings, classifications: s.classifications }))] };
          return { recommendations: next.recommendations, ...draftChange(next, { memberIds: [...s.workingDraft.memberIds.filter((x) => !ids.has(x)), ...ids] }) };
        }),
      acceptAgentDrafts: (drafts, context) => {
        const s = get();
        const existing = new Set(s.recommendations.map((r) => r.id));
        const skipped = drafts.filter((d) => existing.has(d.id)).map((d) => d.id);
        const fresh = drafts.filter((d) => !existing.has(d.id));
        // A repeated accept (a retry or a second click) finds everything already there.
        if (fresh.length === 0) return { ok: true, added: [], skipped };
        const mismatch = contextMismatch(context, { ...s, sourceDocuments: s.sourceDocuments.map(forReadiness) });
        if (mismatch) return { ok: false, error: mismatch };
        // The selection together, as it would join the alternative: each draft was
        // simulated on its own run's path, not necessarily alongside the others chosen.
        const ccy = s.client.proposalOutputCurrency;
        const problems = candidateProblems({
          holdings: normalizeHoldings(s.holdings, s.fxRates, ccy),
          accounts: s.accounts,
          recommendations: s.recommendations,
          draft: s.workingDraft,
          candidates: fresh,
          fx: { reportingCurrency: ccy, rates: s.fxRates },
        });
        if (problems.length > 0) return { ok: false, error: `Not accepted: ${problems.join(" ")}` };
        // Whatever the draft says, it joins unapproved and out of the PDF. Its
        // origin is the one the server stamped from the run (Claude, a script or
        // the test provider); one without such an origin is never Claude's or the advisor's.
        const stamped = (d: Recommendation) => (d.origin && (d.origin.kind === "claude" || d.origin.kind === "example" || d.origin.kind === "connector") ? d.origin : { kind: "unrecorded" as const });
        // #164 (Codex review of c8f860a): a strategy's citations keep the security-specific view the card checked them
        // under (the engagement's, then private), so the frozen record rebuilds the same view.
        const ids = new Set([...s.holdings.map((h) => h.id), ...(s.approvedList ?? []).map((e) => e.id)]);
        const named = s.shareSettings?.mode === "security_specific" ? s.shareSettings.named.filter((x) => ids.has(x)) : [];
        const viewed = (d: Recommendation): Recommendation =>
          d.allocationStrategy?.citations && named.length ? { ...d, allocationStrategy: { ...d.allocationStrategy, citations: { ...d.allocationStrategy.citations, sharedAs: { mode: "security_specific", named } } } } : d;
        // PR 6c-3: a purchase from the approved list takes the entry as its review, if unchanged since Claude saw it.
        get().addDraftEdit(fresh.map((d) => ({ ...withApprovedEntry(viewed(d), s.approvedList), origin: stamped(d), status: "needs_review" as const, approvedByAdvisor: false, includeInPdf: false })));
        return { ok: true, added: fresh.map((d) => d.id), skipped };
      },
      setAccountFunding: (accountId, funding) =>
        set((s) => {
          const account = s.accounts.find((a) => a.id === accountId);
          if (!account || account.isLiabilityAccount) return {};
          if (funding) {
            const h = s.holdings.find((x) => x.id === funding.cashHoldingId);
            if (!h || h.accountId !== accountId || h.assetClass !== "cash" || h.isLiability) return {};
            if (!Number.isFinite(funding.reserve) || funding.reserve < 0) return {};
            // The reserve is stated in its cash line's currency; another currency is never relabelled.
            if (funding.reserveCurrency !== cashBasisCurrency(h)) return {};
          }
          const { funding: _old, ...rest } = account;
          void _old;
          const updated = funding
            ? { ...rest, funding: { cashHoldingId: funding.cashHoldingId, reserve: funding.reserve, reserveCurrency: funding.reserveCurrency }, updatedAt: todayIso() }
            : { ...rest, updatedAt: todayIso() };
          return { accounts: s.accounts.map((a) => (a.id === accountId ? updated : a)) };
        }),
      duplicateDraft: (name) =>
        set((s) => {
          const now = new Date().toISOString();
          const source = deskActions(s.recommendations, s.workingDraft, "draft");
          // New action and group IDs; the proposed investment keeps its identity.
          const groupIds = new Map<string, string>();
          // #119: a copy of an allocation action is still one (records saved before the marker gain it here).
          const allocationLegs = allocationLegGroups(s.recommendations);
          // Codex review of ccf33ad: a copy of an exploratory decision's leg stays exploratory (its own marker, or its strategy's).
          const exploratoryGroups = new Set(s.recommendations.flatMap((x) => (x.allocationStrategy?.exploratory ? x.allocationStrategy.groupIds : [])));
          // Codex review of ac050d7: the copies are their own decision, so their allocation groups are new as well, the
          // same new ID for a leg's group, its linked group and the copied strategy's groups.
          const regroup = (g: string) => groupIds.get(g) ?? (groupIds.set(g, safeId("grp")), groupIds.get(g)!);
          const copies = source.map((r) => {
            const linked = r.linked ? { ...r.linked, groupId: regroup(r.linked.groupId) } : undefined;
            // D2a: a sleeve's recorded minimum review is this alternative's decision, like approval; the copy starts without it.
            const strategy = r.destination?.strategy;
            const destination = strategy?.review ? { ...r.destination!, strategy: { id: strategy.id, revision: strategy.revision, manager: strategy.manager, name: strategy.name, minimum: strategy.minimum } } : r.destination;
            // Its known origin is resolved before the new ID (a sample's comes from its ID); an unknown one stays unknown.
            const origin = knownOrigin(r);
            const copy: Recommendation = { ...r, ...(origin ? { origin } : {}), id: safeId("rec"), status: "draft", approvedByAdvisor: false, includeInPdf: false, rejectionReason: undefined, rejectedAt: undefined, createdAt: now, updatedAt: now, ...(linked ? { linked } : {}), ...(destination ? { destination } : {}) };
            const allocationGroup = allocationLegs.get(r.id);
            if (allocationGroup) copy.allocationLeg = { groupId: regroup(allocationGroup), ...(r.allocationLeg?.exploratory || exploratoryGroups.has(allocationGroup) ? { exploratory: true as const } : {}) };
            // Codex review of b074d41: its citations name the copy's groups too, or the copy fails its record check on restore.
            if (r.allocationStrategy) {
              const { citations } = r.allocationStrategy;
              copy.allocationStrategy = { ...r.allocationStrategy, groupIds: r.allocationStrategy.groupIds.map(regroup), ...(citations ? { citations: { ...citations, groups: citations.groups.map((g) => ({ ...g, groupId: regroup(g.groupId) })) } } : {}) };
            }
            return copy;
          });
          const copy: WorkingDraft = { ...s.workingDraft, id: safeId("draft"), name: name.trim() || `Alternative ${s.alternatives.length + 2}`, memberIds: copies.map((r) => r.id), createdAt: now, updatedAt: now };
          const next = { ...s, recommendations: [...s.recommendations, ...copies], workingDraft: copy };
          return { recommendations: next.recommendations, alternatives: [...s.alternatives, s.workingDraft], ...draftChange(next, {}) };
        }),
      setActiveDraft: (id) =>
        set((s) => {
          const target = s.alternatives.find((d) => d.id === id);
          if (!target) return {};
          return { workingDraft: target, alternatives: [...s.alternatives.filter((d) => d.id !== id), s.workingDraft] };
        }),
      renameActiveDraft: (name) => set((s) => (name.trim() ? { workingDraft: { ...s.workingDraft, name: name.trim(), updatedAt: new Date().toISOString() } } : {})),
      saveStrategy: (input) => {
        const s = get();
        if (input.id && !s.strategies.some((x) => x.id === input.id)) return [`Strategy ${input.id} isn't in the library.`];
        const id = input.id ?? safeId("str");
        const rev: StrategyRevision = { ...input, id, revision: nextRevision(s.strategies, id), createdAt: new Date().toISOString() };
        const problems = strategyProblems(rev);
        if (problems.length === 0) set({ strategies: [...s.strategies, rev] });
        return problems;
      },
      saveModel: (input) => {
        const s = get();
        if (input.id && !s.models.some((x) => x.id === input.id)) return [`Model ${input.id} isn't in the library.`];
        const id = input.id ?? safeId("mdl");
        const rev: ModelRevision = { ...input, id, revision: nextRevision(s.models, id), createdAt: new Date().toISOString() };
        const problems = modelProblems(rev, s.strategies);
        if (problems.length === 0) set({ models: [...s.models, rev] });
        return problems;
      },
      addSyntheticLibrary: () =>
        set((s) => ({
          strategies: [...s.strategies, ...UMA_STRATEGIES.filter((x) => !findRevision(s.strategies, x.id, x.revision))],
          models: [...s.models, ...UMA_MODELS.filter((x) => !findRevision(s.models, x.id, x.revision))],
        })),
      pinModel: (model) =>
        set((s) => {
          if (!model) return draftChange(s, { model: null });
          const m = findRevision(s.models, model.id, model.revision);
          if (!m) return {};
          return draftChange(s, { model: { id: m.id, revision: m.revision }, ...(m.kind === "asset_class" ? { targets: { ...m.assetWeights } } : {}) });
        }),
      recordSleeveReview: (recommendationId, note) =>
        set((s) => {
          const text = note.trim();
          if (!text) return {};
          const now = new Date().toISOString();
          return {
            recommendations: s.recommendations.map((r) =>
              r.id === recommendationId && r.destination?.strategy && !r.relatedHoldingId
                ? { ...r, destination: { ...r.destination, strategy: { ...r.destination.strategy, review: { note: text, recordedAt: now } } }, updatedAt: now }
                : r
            ),
          };
        }),
      recordDraftInputs: () => set((s) => draftChange(s, {})),
      approveVersion: (note) => {
        const s = get();
        // The on-screen clock, caught up: the gate and the record share one instant.
        const result = buildSnapshot(s, { now: new Date(fxClock.now()), id: safeId("ver"), note });
        if (result.ok) set({ snapshots: [...s.snapshots, result.snapshot] });
        return result;
      },
      approveRecommendationsAndVersion: (note, shown, include) => {
        const s = get();
        const now = new Date(fxClock.now());
        // FINAL_UI_UX_POLISH_PLAN.md 8l: the explanations the dialog listed are shown in the same write, or nothing is.
        if (include?.length && !sameIds(include, includeAllPlan(s).ids)) return { ok: false, reasons: [INCLUDE_CHANGED] };
        const plan = approveVersionPlan(s, now, { include });
        if (!plan.ok) return plan;
        // Approve exactly the records the advisor confirmed: a set that changed meanwhile (another tab) is shown again first.
        if (shown && !sameIds(shown, plan.ids)) return { ok: false, reasons: [LIST_CHANGED] };
        // The version gate runs again on exactly what will be written; approvals and the version land together or not at all.
        const built = buildSnapshot({ ...s, recommendations: plan.recommendations }, { now, id: safeId("ver"), note });
        if (!built.ok) return { ok: false, reasons: built.failing };
        set({ recommendations: plan.recommendations, snapshots: [...s.snapshots, built.snapshot] });
        return { ok: true, approved: plan.ids, snapshot: built.snapshot };
      },
      recordMissingCostBasisUnknown: (shown) => {
        const s = get();
        const ids = costBasisMissingIds(s);
        if (!sameIds(shown, ids)) return { ok: false, reason: COST_BASIS_CHANGED };
        if (ids.length === 0) return { ok: true, recorded: [] };
        const at = new Date().toISOString();
        const todo = new Set(ids);
        set({ holdings: s.holdings.map((h) => (todo.has(h.id) ? withCostBasis(h, "unknown", at) ?? h : h)) });
        return { ok: true, recorded: ids };
      },
      includeAllEligible: (shown) => {
        const s = get();
        const plan = includeAllPlan(s);
        if (!sameIds(shown, plan.ids)) return { ok: false, reasons: [INCLUDE_CHANGED] };
        if (plan.ids.length === 0) return { ok: true, included: [] };
        const at = new Date(fxClock.now()).toISOString();
        const ids = new Set(plan.ids);
        set({ recommendations: s.recommendations.map((r) => (ids.has(r.id) ? { ...r, includeInPdf: true, updatedAt: at } : r)) });
        return { ok: true, included: plan.ids };
      },
      setTradeGroupApproval: (groupId, approved) => {
        const s = get();
        const plan = tradeGroupApprovalPlan(s, groupId, approved, new Date(fxClock.now()).toISOString());
        if (!plan.ok) return plan;
        if (plan.ids.length) set({ recommendations: plan.recommendations });
        return { ok: true, ids: plan.ids };
      },
      reviewAllocationStrategy: (id, note) => {
        const text = note.trim();
        if (!text) throw new Error("A re-review needs a note saying what was reviewed.");
        const s = get();
        const rec = s.recommendations.find((r) => r.id === id);
        const strategy = rec?.allocationStrategy;
        if (!rec || !strategy) throw new Error("No allocation strategy with that id.");
        const ccy = s.client.proposalOutputCurrency;
        const alt = strategyAlternative(id, [s.workingDraft, ...s.alternatives]);
        // The same fallback as readiness (strategiesNeedingReview), so a recorded review matches what it's checked against.
        const alternativeScope = alt ? scopeAccountIds(s.accounts, alt) : s.accounts.filter((a) => !a.isLiabilityAccount).map((a) => a.id);
        const strategyScope = strategy.basis.scopeAccountIds ?? alternativeScope;
        const material = materialBasis({ client: s.client, accounts: s.accounts, holdings: s.holdings, fxRates: s.fxRates, reportingCurrency: ccy }, strategyScope, alternativeScope);
        const now = new Date().toISOString();
        const reviewed = {
          ...strategy,
          basis: { ...strategy.basis, scopeAccountIds: strategyScope },
          reviews: [...(strategy.reviews ?? []), { at: now, note: text, alternativeScope, material }],
        };
        set({ recommendations: s.recommendations.map((r) => (r.id === id ? { ...r, allocationStrategy: reviewed, updatedAt: now } : r)) });
      },
      restoreWorkspace: async (next, opts) => {
        // #123: a backup is the advisor's own work; it is never restored into the fictional sample.
        if (SAMPLE_MODE) return { ok: false, error: "You're in the fictional sample. Leave the sample first, then restore your backup. Nothing was changed." };
        // Multiple clients (section 4.5, D4; owner, 14 Dec): once the client list is active, restoring here replaces this
        // client only, in every engagement including #1. Another client's backup is restored from the client list, as a
        // new client, so each engagement keeps one client identity and shares and approved versions never meet another
        // client's work. Before the list exists (first visit, no registry) the released restore is unchanged.
        // Codex's review of 90c55bf: the engagement is read now, not from the tab's load, so a first-visit tab whose
        // workspace another tab has since adopted as engagement #1 follows the same rule.
        const boundTo = currentEngagementId();
        if (boundTo && next.client.id !== get().client.id) {
          const name = next.client.householdName || next.client.fullName || "unnamed";
          const read = readRegistry(window.localStorage);
          const holder = read.ok && read.registry ? engagementForClient(read.registry, next.client.id) : null;
          if (holder && holder.id !== boundTo) {
            return { ok: false, error: `This backup is another client's (${name}), which already has its own engagement in your clients list, so it can't replace this one. Open that client from the list to restore it there. Nothing was changed.` };
          }
          return { ok: false, error: `This backup is another client's (${name}), so it can't replace this one. Restore it from your clients list as a new client. Nothing was changed.` };
        }
        // #127, the review of 0a074fe: the check, the write and any rollback are one coordinated operation on the saved
        // copy, with exactly what persist would write. If the browser refuses it (e.g. storage full), nothing has changed.
        // The text and the rollback point are taken when the operation runs (the review of 38920cc), so the saved copy is
        // exactly the workspace this tab then shows.
        let before = get();
        const r = await tabSync.replace(
          () => {
            before = get();
            return JSON.stringify({ state: { ...before, ...next, hasHydrated: true }, version: STORE_VERSION });
          },
          () => set({ ...next, hasHydrated: true }),
          () => set(before),
          // Re-checked inside the operation: adoption in another tab between the check above and this write refuses it.
          () => (next.client.id === get().client.id || currentEngagementId() === boundTo) && (opts?.shown === undefined || shownWorkspace() === opts.shown)
        );
        if (r.ok) return { ok: true };
        switch (r.why) {
          case "newer":
            return { ok: false, error: "A newer version of Stratovell saved this workspace in another tab, so the backup wasn't restored and that save was kept. Reload this tab, then restore the backup if you still want to." };
          case "refused":
            return { ok: false, error: "Another Stratovell tab saved changes after this tab last loaded them, so the backup wasn't restored and that save was kept. This tab now shows it; restore the backup again if you still want to replace it." };
          case "deleted":
            return { ok: false, error: "This client was deleted in this browser, so the backup wasn't restored here. Restore it from the client list instead. Nothing was changed." };
          case "changed":
            return { ok: false, changed: true, error: "This workspace changed after the restore preview was made, so the backup wasn't restored. The preview now shows the workspace it would replace; confirm again if you still want to." };
          case "kept":
            return { ok: false, error: `The restored workspace couldn't be applied (${r.error}), and another Stratovell tab saved changes meanwhile, so that save was kept. This tab now shows it.` };
          default:
            return { ok: false, error: `The browser couldn't save the restored workspace (${r.error ?? "unknown error"}). Nothing was changed.` };
        }
      },
      // A restore replaces the whole workspace, so it must not first adopt a save the advisor hasn't seen and then write
      // over it: tabSync.replace refuses instead, and this tab shows that save.
    }, tabSync.freshen, ["restoreWorkspace"]),
    {
      name: ACTIVE_STORAGE_KEY,
      // #127: saved through the cross-tab guard (src/store/tabSync.ts). Without a window, nothing is saved, as before.
      storage: typeof window === "undefined" ? undefined : tabSync.storage,
      onRehydrateStorage: () => (state, error) => {
        // The launch review: a save that can't be read or upgraded is reported, never waited on for ever, and nothing is
        // written over it (tabSync refuses every write from here on). The page offers its original text for download.
        if (error !== undefined || !state) {
          tabSync.fail();
          markWorkspaceLoadFailed(ACTIVE_STORAGE_KEY, error);
          return;
        }
        // Adopting another tab's save writes nothing back, so two tabs never echo each other.
        if (!tabSync.refreshing()) state.setHasHydrated(true);
      },
      version: STORE_VERSION,
      // v2: the seeded fictional advisor no longer carries real credential
      // marks (CFA, CFP®); strip them from workspaces saved before the change,
      // and drop "running" PDF jobs orphaned by the old append-only history.
      migrate: (persisted, version) => migrateAtlasState(persisted, version),
    }
  )
);

if (typeof window !== "undefined") {
  tabSync.connect(() => void useAtlasStore.persist?.rehydrate());
  if (typeof window.addEventListener === "function") tabSync.listen(window);
}

// Server-safe snapshot used by API routes that don't have access to localStorage.
export function serverSnapshot(): AtlasState {
  return seedState();
}
