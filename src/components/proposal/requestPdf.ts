import type { PdfDocumentType, PdfGenerationJob } from "@/domain/types";
import { safeId, todayIso } from "@/utils/formatting";

/**
 * Asks the server to render a proposal PDF and downloads it, recording the job
 * (running, then succeeded or failed) in the PDF history. Shared by the PDF
 * Preview (live drafts) and Review & present (documents from a version).
 */
export async function requestPdf(input: {
  proposalId: string;
  variant: "draft" | "final";
  body: object;
  record: (job: PdfGenerationJob) => void;
  /** D3: the approved version the document is rendered from. */
  snapshot?: { id: string; version: number };
  /** Proposal delivery: the version's internal advisor record instead of the client document. */
  document?: "advisor_record";
}): Promise<{ ok: true; fileName: string } | { ok: false; error: string }> {
  // Task 7b: every entry records which document it is; a success only once the server confirms it.
  const documentType: PdfDocumentType = input.document ?? "client_proposal";
  const job: PdfGenerationJob = {
    id: safeId("pdf"),
    proposalId: input.proposalId,
    variant: input.variant,
    startedAt: todayIso(),
    status: "running",
    documentType,
    ...(input.snapshot ? { snapshotId: input.snapshot.id, snapshotVersion: input.snapshot.version } : {}),
  };
  const record = input.record;
  record(job);
  try {
    const query = `variant=${input.variant}${input.document ? `&document=${input.document}` : ""}`;
    const res = await fetch(`/api/proposals/${input.proposalId}/generate-pdf?${query}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Timestamps in the PDF (the prepared date) in this browser's time zone, as in the preview (#28).
      body: JSON.stringify({ ...input.body, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    });
    if (!res.ok) {
      const text = await res.text();
      let message = text;
      try {
        message = JSON.parse(text).error ?? text;
      } catch {}
      throw new Error(message || `HTTP ${res.status}`);
    }
    const confirmed = res.headers.get("X-Document-Type");
    if (confirmed !== documentType) throw new Error("The server didn't confirm which document it produced, so nothing was downloaded. Try again.");
    const blob = await res.blob();
    const fileName = res.headers.get("X-Filename") ?? `proposal_${input.variant}.pdf`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    record({ ...job, status: "succeeded", completedAt: todayIso(), filename: fileName });
    return { ok: true, fileName };
  } catch (err) {
    const error = (err as Error).message;
    record({ ...job, status: "failed", completedAt: todayIso(), errorMessage: error });
    return { ok: false, error };
  }
}
