import { describe, expect, it } from "vitest";
import { PROPOSAL_STATUSES, proposalStatus, proposalStrip, type ProposalFacts } from "@/engines/proposalStatus";

// Task 7: one proposal status, derived (never stored) from the workspace and the share's confirmed facts. The nine
// words are the plan's, exactly. Precedence: a matching version first, then changed facts, then Claude's open
// question (the owner's 13 Dec rule: it outranks approval guidance), then a returned draft, pending, approved, waiting.

const none: ProposalFacts = {
  shared: false,
  shareFailed: false,
  unsharedChanges: false,
  questionOpen: false,
  draftReturned: false,
  pending: 0,
  approved: 0,
  approvedHidden: 0,
  retrieved: false,
  approvedStale: false,
  latest: null,
};
const f = (p: Partial<ProposalFacts>): ProposalFacts => ({ ...none, ...p });
const v1 = (current: boolean, finalIssued: boolean) => ({ id: "s1", version: 1, current, finalIssued });

describe("proposalStatus", () => {
  it("uses the plan's nine words exactly, plus Draft out of date (review of #150)", () => {
    expect(PROPOSAL_STATUSES).toEqual([
      "Not started",
      "Awaiting Claude",
      "Additional information required",
      "Draft out of date",
      "Draft ready for review",
      "Awaiting advisor approval",
      "Approved",
      "Changed since approval",
      "Ready to deliver",
      "Delivered",
    ]);
  });

  it.each([
    ["nothing shared and nothing drafted", f({}), "Not started"],
    ["shared, nothing back yet", f({ shared: true }), "Awaiting Claude"],
    ["Claude asked a question", f({ shared: true, questionOpen: true }), "Additional information required"],
    ["Claude's draft is back, not yet added", f({ shared: true, draftReturned: true }), "Draft ready for review"],
    ["added and waiting for the advisor", f({ shared: true, pending: 3 }), "Awaiting advisor approval"],
    ["written by the advisor, no Claude", f({ pending: 1 }), "Awaiting advisor approval"],
    ["approved, nothing pending", f({ shared: true, approved: 3 }), "Approved"],
    ["a Keep current approved by the advisor alone", f({ approved: 1 }), "Approved"],
    ["approved, then the facts changed", f({ approved: 3, approvedStale: true }), "Changed since approval"],
    ["the approved version still matches", f({ approved: 3, latest: v1(true, false) }), "Ready to deliver"],
    ["its final PDF was issued", f({ approved: 3, latest: v1(true, true) }), "Delivered"],
  ])("%s → %s", (_, facts, status) => {
    expect(proposalStatus(facts)).toBe(status);
  });

  it("an open question outranks a returned draft and pending approvals", () => {
    expect(proposalStatus(f({ shared: true, questionOpen: true, draftReturned: true, pending: 2, approved: 1 }))).toBe("Additional information required");
  });

  it("changed facts outrank an earlier delivered version that no longer matches", () => {
    expect(proposalStatus(f({ approved: 2, approvedStale: true, latest: v1(false, true) }))).toBe("Changed since approval");
  });

  it("a version that no longer matches isn't delivered or ready", () => {
    expect(proposalStatus(f({ approved: 2, latest: v1(false, true) }))).toBe("Approved");
  });

  it("a failed share or unshared change doesn't invent a status of its own", () => {
    expect(proposalStatus(f({ shared: true, shareFailed: true }))).toBe("Awaiting Claude");
    expect(proposalStatus(f({ shared: true, unsharedChanges: true, approved: 1 }))).toBe("Approved");
  });
});

describe("proposalStrip", () => {
  it("marks Prepare, Claude, Review and Approve from the same facts", () => {
    expect(proposalStrip(f({}))).toEqual({ prepare: "current", claude: "todo", review: "todo", approve: "todo" });
    expect(proposalStrip(f({ shared: true, questionOpen: true }))).toEqual({ prepare: "done", claude: "current", review: "todo", approve: "todo" });
    expect(proposalStrip(f({ shared: true, draftReturned: true }))).toEqual({ prepare: "done", claude: "done", review: "current", approve: "todo" });
    expect(proposalStrip(f({ shared: true, pending: 2 }))).toEqual({ prepare: "done", claude: "done", review: "done", approve: "current" });
    expect(proposalStrip(f({ shared: true, approved: 2 }))).toEqual({ prepare: "done", claude: "done", review: "done", approve: "done" });
  });

  it("the manual path skips Claude without blocking anything", () => {
    expect(proposalStrip(f({ pending: 1 }))).toEqual({ prepare: "done", claude: "skipped", review: "done", approve: "current" });
    expect(proposalStrip(f({ approved: 1 }))).toEqual({ prepare: "done", claude: "skipped", review: "done", approve: "done" });
  });

  it("changed facts reopen Approve", () => {
    expect(proposalStrip(f({ shared: true, approved: 2, approvedStale: true })).approve).toBe("current");
  });
});
