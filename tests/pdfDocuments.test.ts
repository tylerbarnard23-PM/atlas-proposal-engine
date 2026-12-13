import { describe, expect, it } from "vitest";
import { documentLabel, documentTypeOf, issueState, issuedClientProposal, lastClientProposalAttempt } from "@/engines/pdfDocuments";
import type { PdfGenerationJob } from "@/domain/types";

// Task 7b: the PDF history says which document each entry is. New entries record it; entries made before document
// types are read from Stratovell's own saved-file scheme, and anything else is unknown. Only a succeeded final client
// proposal of a version counts as issued.

const job = (p: Partial<PdfGenerationJob> = {}): PdfGenerationJob => ({ id: "pdf_1", proposalId: "prop_1", variant: "final", startedAt: "2026-12-13T10:00:00.000Z", completedAt: "2026-12-13T10:00:05.000Z", status: "succeeded", snapshotId: "ver_1", snapshotVersion: 1, ...p });

describe("documentTypeOf", () => {
  it("the recorded type wins over the file name", () => {
    expect(documentTypeOf(job({ documentType: "advisor_record", filename: "SAMPLE_Okafor_Household_Wealth_Proposal_v1_2026-12-13.pdf" }))).toBe("advisor_record");
    expect(documentTypeOf(job({ documentType: "client_proposal", filename: "anything.pdf" }))).toBe("client_proposal");
  });

  it("an entry from before document types is read from Stratovell's saved-file scheme", () => {
    expect(documentTypeOf(job({ filename: "SAMPLE_Okafor_Household_Wealth_Proposal_v1_2026-12-13.pdf" }))).toBe("client_proposal");
    expect(documentTypeOf(job({ variant: "draft", filename: "SAMPLE_Okafor_Household_Draft_Wealth_Proposal_v1_2026-12-13.pdf" }))).toBe("client_proposal");
    expect(documentTypeOf(job({ filename: "SAMPLE_Okafor_Household_Advisor_Record_v1_2026-12-13.pdf" }))).toBe("advisor_record");
  });

  it("anything else is unknown", () => {
    expect(documentTypeOf(job({ filename: "proposal_final.pdf" }))).toBe("unknown");
    expect(documentTypeOf(job({ filename: undefined, status: "failed" }))).toBe("unknown");
  });
});

describe("issuedClientProposal", () => {
  it("is the latest succeeded final client proposal of that version", () => {
    const a = job({ id: "a", documentType: "client_proposal", completedAt: "2026-12-13T10:00:05.000Z" });
    const b = job({ id: "b", documentType: "client_proposal", completedAt: "2026-12-13T11:00:05.000Z" });
    expect(issuedClientProposal([a, b], "ver_1")?.id).toBe("b");
    expect(issuedClientProposal([a, b], "ver_2")).toBeNull();
  });

  it("a failed, running or draft job, the advisor record and an unknown document never count", () => {
    const history = [
      job({ id: "f", documentType: "client_proposal", status: "failed", errorMessage: "Renderer failed" }),
      job({ id: "r", documentType: "client_proposal", status: "running", completedAt: undefined }),
      job({ id: "d", documentType: "client_proposal", variant: "draft" }),
      job({ id: "ar", documentType: "advisor_record" }),
      job({ id: "u", filename: "proposal_final.pdf" }),
    ];
    expect(issuedClientProposal(history, "ver_1")).toBeNull();
  });

  it("a legacy client proposal still counts", () => {
    expect(issuedClientProposal([job({ id: "l", filename: "SAMPLE_Okafor_Household_Wealth_Proposal_v1_2026-12-13.pdf" })], "ver_1")?.id).toBe("l");
  });
});

describe("lastClientProposalAttempt", () => {
  it("reports the newest final client-proposal attempt for the version, failed included", () => {
    const ok = job({ id: "ok", documentType: "client_proposal", startedAt: "2026-12-13T10:00:00.000Z" });
    const bad = job({ id: "bad", documentType: "client_proposal", status: "failed", errorMessage: "Renderer failed", startedAt: "2026-12-13T11:00:00.000Z" });
    expect(lastClientProposalAttempt([ok, bad], "ver_1")?.id).toBe("bad");
    expect(lastClientProposalAttempt([job({ documentType: "advisor_record" })], "ver_1")).toBeNull();
  });
});

describe("documentLabel", () => {
  it("names each document by its type and outcome, and only a succeeded final client proposal reads issued", () => {
    expect(documentLabel(job({ documentType: "client_proposal" }))).toEqual({ text: "Client proposal issued", tone: "positive" });
    expect(documentLabel(job({ documentType: "client_proposal", status: "failed", errorMessage: "Simulated renderer failure" }))).toEqual({ text: "Client proposal failed: Simulated renderer failure", tone: "negative" });
    expect(documentLabel(job({ documentType: "client_proposal", status: "running", completedAt: undefined }))).toEqual({ text: "Client proposal in progress", tone: "neutral" });
    expect(documentLabel(job({ documentType: "client_proposal", variant: "draft" }))).toEqual({ text: "Watermarked draft copy", tone: "neutral" });
    expect(documentLabel(job({ documentType: "advisor_record" }))).toEqual({ text: "Advisor record downloaded", tone: "neutral" });
    expect(documentLabel(job({ documentType: "advisor_record", status: "failed", errorMessage: "x" }))).toEqual({ text: "Advisor record failed: x", tone: "negative" });
    expect(documentLabel(job({ filename: "proposal_final.pdf" }))).toEqual({ text: "Document of unknown type (not counted as issued)", tone: "neutral" });
  });
});

describe("issueState", () => {
  it("says issued, not issued yet, or that the last attempt failed", () => {
    const ok = job({ id: "ok", documentType: "client_proposal", completedAt: "2026-12-13T10:00:05.000Z" });
    const bad = job({ id: "bad", documentType: "client_proposal", status: "failed", errorMessage: "Renderer failed", startedAt: "2026-12-13T11:00:00.000Z", completedAt: "2026-12-13T11:00:01.000Z" });
    expect(issueState([], "ver_1")).toEqual({ kind: "not_issued" });
    expect(issueState([bad], "ver_1")).toEqual({ kind: "failed", reason: "Renderer failed", at: "2026-12-13T11:00:01.000Z" });
    expect(issueState([ok], "ver_1")).toEqual({ kind: "issued", at: "2026-12-13T10:00:05.000Z" });
    // An earlier issue stands even when a later reprint failed: the client already has the document.
    expect(issueState([ok, bad], "ver_1")).toEqual({ kind: "issued", at: "2026-12-13T10:00:05.000Z", lastFailed: "Renderer failed" });
  });
});
