import type { Account, ClientProfile, Holding, PdfDocumentType, PdfGenerationJob, Recommendation, ValuationSource } from "@/domain/types";
import { costBasisStatus, hasCostBasisQuestion, taxTreatmentStatus } from "./taxFacts";
import { resolveValuation } from "./valuationEngine";

// Task 7b: the one reader of the PDF history. A new entry records which document it is (the server confirms it); an
// entry recorded before document types is read from Stratovell's own saved-file scheme (snapshotFileName), and anything
// else is unknown. Only a succeeded final client proposal of a version counts as issued: a failed, running or draft job,
// the advisor record and an unknown document never do.

export type DocumentKind = PdfDocumentType | "unknown";

export function documentTypeOf(j: Pick<PdfGenerationJob, "documentType" | "filename">): DocumentKind {
  if (j.documentType) return j.documentType;
  const name = j.filename ?? "";
  if (/_Advisor_Record_v\d+_/.test(name)) return "advisor_record";
  if (/_Wealth_Proposal_v\d+_/.test(name)) return "client_proposal";
  return "unknown";
}

const done = (j: PdfGenerationJob) => j.completedAt ?? j.startedAt;
const newest = (jobs: PdfGenerationJob[], at: (j: PdfGenerationJob) => string) => jobs.reduce<PdfGenerationJob | null>((a, j) => (!a || at(j) > at(a) ? j : a), null);

/** The version's issued client proposal (the newest), or null. */
export function issuedClientProposal(history: PdfGenerationJob[], snapshotId: string): PdfGenerationJob | null {
  return newest(history.filter((j) => j.snapshotId === snapshotId && j.variant === "final" && j.status === "succeeded" && documentTypeOf(j) === "client_proposal"), done);
}

/** The newest attempt at the version's final client proposal, whatever its outcome, or null. */
export function lastClientProposalAttempt(history: PdfGenerationJob[], snapshotId: string): PdfGenerationJob | null {
  return newest(history.filter((j) => j.snapshotId === snapshotId && j.variant === "final" && documentTypeOf(j) === "client_proposal"), (j) => j.startedAt);
}

export type IssueState =
  | { kind: "not_issued" }
  | { kind: "failed"; reason: string; at: string }
  | { kind: "issued"; at: string; lastFailed?: string };

/** A version's client proposal: issued (an earlier issue stands even if a later reprint failed), not yet, or failed. */
export function issueState(history: PdfGenerationJob[], snapshotId: string): IssueState {
  const issued = issuedClientProposal(history, snapshotId);
  const last = lastClientProposalAttempt(history, snapshotId);
  const failed = last?.status === "failed" ? last : null;
  if (issued) {
    return failed && failed.startedAt > issued.startedAt ? { kind: "issued", at: done(issued), lastFailed: failed.errorMessage ?? "No reason was recorded." } : { kind: "issued", at: done(issued) };
  }
  if (failed) return { kind: "failed", reason: failed.errorMessage ?? "No reason was recorded.", at: done(failed) };
  return { kind: "not_issued" };
}

/** How a history entry is listed: by its type and outcome. Only a succeeded final client proposal reads "issued". */
export function documentLabel(j: PdfGenerationJob): { text: string; tone: "positive" | "negative" | "neutral" } {
  const kind = documentTypeOf(j);
  // A draft is a watermarked copy whatever its file name, and never issued.
  if (j.variant === "draft") return j.status === "failed" ? { text: `Draft copy failed: ${j.errorMessage ?? "no reason recorded"}`, tone: "negative" } : { text: "Watermarked draft copy", tone: "neutral" };
  if (kind === "unknown") return { text: "Document of unknown type (not counted as issued)", tone: "neutral" };
  const name = kind === "client_proposal" ? "Client proposal" : "Advisor record";
  if (j.status === "failed") return { text: `${name} failed: ${j.errorMessage ?? "no reason recorded"}`, tone: "negative" };
  if (j.status !== "succeeded") return { text: `${name} in progress`, tone: "neutral" };
  return kind === "client_proposal" ? { text: "Client proposal issued", tone: "positive" } : { text: "Advisor record downloaded", tone: "neutral" };
}

// ---------------------------------------------------------------------------------------------------------------------
// Final usability task 8 (docs/roadmap/FINAL_USABILITY.md): which topics a concise client PDF prints. Each predicate
// reads only what is recorded, through the shared engines, and returns true (the topic applies and is printed) unless
// recorded evidence shows it doesn't: an unknown always keeps it. The advisor record never uses them.
// ---------------------------------------------------------------------------------------------------------------------

export interface ClientTopics {
  crossBorder: boolean;
  manualValues: boolean;
  taxLossHarvest: boolean;
}
/** A version approved before the section choice, and the advisor record: every topic is printed. */
export const EVERY_TOPIC: ClientTopics = { crossBorder: true, manualValues: true, taxLossHarvest: true };

/**
 * Cross-border: false only when the client's tax residency and residence are the reporting country, every account is in
 * the reporting currency (and, where its country is recorded, the reporting country), and every holding passed (current
 * and proposed, cash and liabilities included) records the reporting currency and the reporting country.
 */
export function crossBorderApplies(input: { client: Pick<ClientProfile, "reportingCountry" | "taxResidency" | "countryOfResidence" | "proposalOutputCurrency">; accounts: Account[]; holdings: Holding[] }): boolean {
  const { client } = input;
  const country = client.reportingCountry;
  const currency = client.proposalOutputCurrency;
  if (!country || !currency) return true;
  if (client.taxResidency !== country || client.countryOfResidence !== country) return true;
  if (input.accounts.some((a) => a.baseCurrency !== currency || (a.country != null && a.country !== country))) return true;
  return input.holdings.length === 0 || input.holdings.some((h) => h.currency !== currency || h.country !== country);
}

// The value sources the app records that are neither a manual valuation nor unknown (a mock or placeholder is unknown).
const KNOWN_SOURCES = new Set<ValuationSource["kind"]>(["statement", "advisor_entered", "advisor_override", "market_data"]);

/** Manually valued holdings: false only when no holding's value, used or recorded, is a manual valuation or of unknown source. */
export function manualValuesApply(holdings: Holding[]): boolean {
  return holdings.length === 0 || holdings.some((h) => !KNOWN_SOURCES.has(resolveValuation(h).source.kind) || !KNOWN_SOURCES.has(h.valuationSource.kind));
}

const LOSS_EPSILON = 0.005; // half a cent, the evaluator's own tolerance

/**
 * Tax-loss harvesting: false only when no approved action is a harvest and every lot with a cost-basis question sits in an
 * account whose tax treatment is recorded; in a taxable account, its cost basis is recorded, its value used is in its own
 * currency and not below that basis, and any recorded unrealized gain or loss isn't negative.
 */
export function taxLossHarvestApplies(input: { accounts: Account[]; holdings: Holding[]; approved: Recommendation[] }): boolean {
  if (input.approved.some((r) => r.type === "tax_loss_harvest")) return true;
  for (const h of input.holdings) {
    if (!hasCostBasisQuestion(h)) continue;
    const account = input.accounts.find((a) => a.id === h.accountId);
    if (!account) return true;
    const treatment = taxTreatmentStatus(account);
    if (treatment.status !== "recorded") return true;
    if (treatment.value !== "taxable") continue;
    const basis = costBasisStatus(h);
    if (basis.status !== "recorded" || basis.amount == null) return true;
    if (h.unrealizedGainLoss != null && h.unrealizedGainLoss < 0) return true;
    const value = resolveValuation(h);
    if (value.currency !== h.currency || !Number.isFinite(value.amount)) return true;
    if (value.amount < basis.amount - LOSS_EPSILON) return true;
  }
  return false;
}

/** The three topics for one client document: its current holdings, the evaluator's proposed holdings and the approved set. */
export function clientTopics(input: { client: ClientProfile; accounts: Account[]; holdings: Holding[]; proposedHoldings: Holding[]; approved: Recommendation[] }): ClientTopics {
  return {
    crossBorder: crossBorderApplies({ client: input.client, accounts: input.accounts, holdings: [...input.holdings, ...input.proposedHoldings] }),
    manualValues: manualValuesApply(input.holdings),
    taxLossHarvest: taxLossHarvestApplies({ accounts: input.accounts, holdings: input.holdings, approved: input.approved }),
  };
}
