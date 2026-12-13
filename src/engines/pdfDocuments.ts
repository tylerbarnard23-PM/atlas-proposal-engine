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
