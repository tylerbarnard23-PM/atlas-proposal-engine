import { describe, expect, it } from "vitest";
import { latestVersionFacts, readinessPillState } from "@/engines/deliverState";
import { nextAction } from "@/engines/nextAction";
import type { PdfGenerationJob } from "@/domain/types";
import type { ReadinessView } from "@/engines/readinessTasks";

// Task 7b: the readiness pill, the Deliver marker, each version's status and the next action read the same facts: the
// shared readiness view and the latest version (whether the working proposal still matches it, and whether its client
// proposal was issued, read from the typed PDF history).

const snap = (id: string, version: number) => ({ id, version });
const job = (p: Partial<PdfGenerationJob>): PdfGenerationJob => ({ id: "pdf", proposalId: "prop", variant: "final", status: "succeeded", startedAt: "2026-12-13T10:00:00.000Z", completedAt: "2026-12-13T10:00:05.000Z", ...p });
const view = (count: number): ReadinessView => ({ ready: count === 0, count, byStage: { client: [], portfolio: [], proposal: [], deliver: [] } }) as unknown as ReadinessView;

describe("latestVersionFacts", () => {
  it("none before a version is approved", () => {
    expect(latestVersionFacts([], [], () => true)).toBeNull();
  });

  it("the highest version, whether it matches the working proposal, and whether its client proposal was issued", () => {
    const snaps = [snap("v1", 1), snap("v2", 2)];
    expect(latestVersionFacts(snaps, [], (s) => s.id === "v2")).toEqual({ id: "v2", version: 2, current: true, finalIssued: false });
    expect(latestVersionFacts(snaps, [job({ snapshotId: "v2", documentType: "client_proposal" })], () => false)).toEqual({ id: "v2", version: 2, current: false, finalIssued: true });
  });

  it("the advisor record, a failed job and an earlier version's PDF don't issue it", () => {
    const history = [job({ snapshotId: "v2", documentType: "advisor_record" }), job({ snapshotId: "v2", documentType: "client_proposal", status: "failed" }), job({ snapshotId: "v1", documentType: "client_proposal" })];
    expect(latestVersionFacts([snap("v1", 1), snap("v2", 2)], history, () => true)?.finalIssued).toBe(false);
  });
});

describe("the readiness pill agrees with the version and the next step", () => {
  it("work left: the count", () => {
    expect(readinessPillState(view(2), null)).toEqual({ tone: "warning", text: "Final PDF: 2 to resolve" });
  });

  it("ready with no version, or with a version the working proposal no longer matches: approve the next version", () => {
    expect(readinessPillState(view(0), null)).toEqual({ tone: "positive", text: "Ready to approve version 1" });
    expect(readinessPillState(view(0), { id: "v1", version: 1, current: false, finalIssued: true })).toEqual({ tone: "positive", text: "Ready to approve version 2" });
    expect(nextAction({ holdings: 8, view: view(0), latest: { id: "v1", version: 1, current: false, finalIssued: true } }).label).toBe("Approve version 2");
  });

  it("a current version: issue its client proposal, then it is issued", () => {
    const open = { id: "v1", version: 1, current: true, finalIssued: false };
    expect(readinessPillState(view(0), open)).toEqual({ tone: "positive", text: "Ready to issue version 1" });
    expect(nextAction({ holdings: 8, view: view(0), latest: open }).label).toBe("Download the client proposal for version 1");
    const done = { ...open, finalIssued: true };
    expect(readinessPillState(view(0), done)).toEqual({ tone: "positive", text: "Version 1 issued" });
    expect(nextAction({ holdings: 8, view: view(0), latest: done }).label).toBe("Prepare the next proposal");
  });
});
