import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestPdf } from "@/components/proposal/requestPdf";
import type { PdfGenerationJob } from "@/domain/types";

// Task 7b: every new PDF history entry records which document it is, as the server confirmed it (X-Document-Type).
// The advisor record is recorded too. A response that doesn't confirm the requested document is a failure: nothing is
// downloaded and no success is claimed.

let clicks = 0;
beforeEach(() => {
  clicks = 0;
  vi.stubGlobal("document", { createElement: () => ({ click: () => clicks++ }), body: { appendChild: () => {}, removeChild: () => {} } });
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
});
afterEach(() => vi.unstubAllGlobals());

const respond = (headers: Record<string, string>) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new Blob(["%PDF"]), { status: 200, headers: { "Content-Type": "application/pdf", ...headers } })));

async function run(document?: "advisor_record") {
  const jobs: PdfGenerationJob[] = [];
  const r = await requestPdf({ proposalId: "prop_1", variant: "final", body: {}, record: (j) => jobs.push(j), snapshot: { id: "ver_1", version: 1 }, document });
  return { r, last: jobs.at(-1)!, jobs };
}

describe("requestPdf records the confirmed document type", () => {
  it("a client proposal the server confirms is recorded as one", async () => {
    respond({ "X-Filename": "SAMPLE_Okafor_Household_Wealth_Proposal_v1_2026-12-13.pdf", "X-Document-Type": "client_proposal" });
    const { r, last } = await run();
    expect(r.ok).toBe(true);
    expect(last).toMatchObject({ status: "succeeded", documentType: "client_proposal", snapshotId: "ver_1" });
    expect(clicks).toBe(1);
  });

  it("the advisor record is recorded, as an advisor record", async () => {
    respond({ "X-Filename": "SAMPLE_Okafor_Household_Advisor_Record_v1_2026-12-13.pdf", "X-Document-Type": "advisor_record" });
    const { last, jobs } = await run("advisor_record");
    expect(jobs[0]).toMatchObject({ status: "running", documentType: "advisor_record" });
    expect(last).toMatchObject({ status: "succeeded", documentType: "advisor_record" });
  });

  it("a response that doesn't confirm the document is a failure, and nothing is downloaded", async () => {
    respond({ "X-Filename": "SAMPLE_Okafor_Household_Wealth_Proposal_v1_2026-12-13.pdf" });
    const missing = await run();
    expect(missing.r.ok).toBe(false);
    expect(missing.last.status).toBe("failed");
    respond({ "X-Filename": "x.pdf", "X-Document-Type": "advisor_record" });
    const other = await run();
    expect(other.last.status).toBe("failed");
    expect(clicks).toBe(0);
  });
});
