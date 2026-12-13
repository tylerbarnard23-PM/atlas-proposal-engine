import type { PdfDocumentType, PdfGenerationJob } from "@/domain/types";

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
