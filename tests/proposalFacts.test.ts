import { describe, expect, it } from "vitest";
import { proposalFactsOf, type FactsInput } from "@/engines/proposalStatus";

// Task 7: the proposal's facts, read from what the workspace and the share already hold. Nothing new is stored: the
// share's confirmed state comes from the server's list, the waiting update from this browser's outbox, the rest from
// the workspace.

const T0 = "2026-12-13T10:00:00.000Z";
const T1 = "2026-12-13T10:05:00.000Z";
const T2 = "2026-12-13T10:10:00.000Z";
const rec = (id: string, p: Partial<FactsInput["recommendations"][number]> = {}) => ({ id, status: "needs_review", approvedByAdvisor: false, includeInPdf: false, updatedAt: T0, origin: { kind: "connector" }, ...p });
const share = (p: Partial<NonNullable<FactsInput["share"]>> = {}): NonNullable<FactsInput["share"]> => ({ revision: 1, hasDraft: false, decision: null, draftProvenance: null, engagement: { inputRevision: "r1" }, ...p });
const base: FactsInput = { share: null, inputRevision: "r1", waitingCopy: false, recommendations: [], memberIds: [], approvedNeedsReview: false, latest: null };
const f = (p: Partial<FactsInput>) => proposalFactsOf({ ...base, ...p });

describe("proposalFactsOf", () => {
  it("no share and nothing written: nothing to report", () => {
    expect(f({})).toEqual({ shared: false, shareFailed: false, unsharedChanges: false, questionOpen: false, draftReturned: false, pending: 0, approved: 0, approvedHidden: 0, retrieved: false, approvedStale: false, shareFirst: false, claudeDrafted: false, latest: null, claudeWork: null });
  });

  it("Claude's question for the update it has is open; for an earlier update it isn't", () => {
    expect(f({ share: share({ hasDraft: true, decision: { revision: 1, at: T1, kind: "question" } }) }).questionOpen).toBe(true);
    expect(f({ share: share({ revision: 2, hasDraft: true, decision: { revision: 1, at: T1, kind: "question" } }) }).questionOpen).toBe(false);
  });

  it("a returned proposal is ready for review until its records are in the alternative", () => {
    // The connector replays Claude's calls at the share's creation time, so a record's own timestamps can't say when it
    // was added: the response's record IDs (read with the draft, kept in memory only) do.
    const s = share({ revision: 2, hasDraft: true, decision: { revision: 2, at: T2, kind: "proposal" } });
    expect(f({ share: s }).draftReturned).toBe(true);
    expect(f({ share: s, returnedIds: ["a"] }).draftReturned).toBe(true);
    expect(f({ share: s, returnedIds: ["a"], recommendations: [rec("a")], memberIds: ["a"] }).draftReturned).toBe(false);
    // In the workspace but not in the open alternative: not added here.
    expect(f({ share: s, returnedIds: ["a"], recommendations: [rec("a")], memberIds: [] }).draftReturned).toBe(true);
    // Before its IDs are read (or when reading failed), it is still Claude's draft to review.
    expect(f({ share: s, returnedIds: null, recommendations: [rec("a")], memberIds: ["a"] }).draftReturned).toBe(true);
  });

  it("a response returned before update tracking is reviewed too", () => {
    expect(f({ share: share({ hasDraft: true, draftProvenance: "historical" }) }).draftReturned).toBe(true);
  });

  it("the workspace changed since the update Claude has; a failed update waits in this browser", () => {
    expect(f({ share: share(), inputRevision: "r2" }).unsharedChanges).toBe(true);
    expect(f({ share: share(), waitingCopy: true }).shareFailed).toBe(true);
    expect(f({ waitingCopy: true }).shareFailed).toBe(false);
  });

  it("counts the alternative's recommendations waiting for approval and approved for the PDF; excluded ones neither", () => {
    const recs = [rec("a"), rec("b", { approvedByAdvisor: true, includeInPdf: true, status: "approved" }), rec("c", { status: "excluded" }), rec("d", { approvedByAdvisor: true, includeInPdf: true }), rec("x")];
    expect(f({ recommendations: recs, memberIds: ["a", "b", "c", "d"] })).toMatchObject({ pending: 1, approved: 2 });
  });

  it("approved advice is stale when its facts changed, or the workspace no longer matches the approved version", () => {
    expect(f({ approvedNeedsReview: true }).approvedStale).toBe(true);
    expect(f({ latest: { id: "s1", version: 1, current: false, finalIssued: false } }).approvedStale).toBe(true);
    expect(f({ latest: { id: "s1", version: 1, current: true, finalIssued: false } }).approvedStale).toBe(false);
  });
});
