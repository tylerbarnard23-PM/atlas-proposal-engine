import { describe, expect, it } from "vitest";
import { nextAction } from "@/engines/nextAction";
import type { ProposalFacts } from "@/engines/proposalStatus";
import { readinessTasks } from "@/engines/readinessTasks";
import type { ComplianceCheck } from "@/domain/types";

// Task 3: one next action per screen, from the same readiness view every surface reads (Task 2) and the approved
// versions. Pure: it adds no rule.

const check = (code: string, passed: boolean): ComplianceCheck => ({ code, label: code, passed, detail: "" }) as ComplianceCheck;
const brief = { notDiscussed: 2, unreviewed: 3, conflicts: ["x"] };
// Checks in an order unlike the stages', so stage order is what the test sees.
const view = (failing: string[]) => readinessTasks(["recommendation_approved", "unverified_holdings", "advisor_profile", "client_profile", ...failing].filter((c, i, a) => a.indexOf(c) === i).map((c) => check(c, !failing.includes(c))), brief);

describe("nextAction", () => {
  it("starts statement-first when there are no holdings", () => {
    const a = nextAction({ holdings: 0, view: view(["holdings_present", "client_profile"]), latest: null });
    expect(a).toEqual({ label: "Upload the client's statements", href: "/onboarding", stage: "portfolio", button: "Upload statements" });
  });

  it("then names the first required item in stage order, linking to its stage", () => {
    const a = nextAction({ holdings: 8, view: view(["recommendation_approved", "unverified_holdings", "client_profile"]), latest: null });
    expect(a.stage).toBe("client");
    expect(a.label).toBe("Complete the client profile");
    expect(a.href).toBe("/engagement/client/profile");
    const b = nextAction({ holdings: 8, view: view(["recommendation_approved", "unverified_holdings"]), latest: null });
    expect(b.stage).toBe("portfolio");
    expect(b.href.startsWith("/engagement/portfolio/accounts")).toBe(true);
  });

  it("ignores optional and informational items", () => {
    const a = nextAction({ holdings: 8, view: view([]), latest: null });
    expect(a).toEqual({ label: "Approve version 1", href: "/engagement/deliver/review#approve-version", stage: "deliver", button: "Approve the version" });
  });

  it("asks for a new version when the latest no longer matches the workspace", () => {
    const a = nextAction({ holdings: 8, view: view([]), latest: { id: "s2", version: 2, current: false, finalIssued: true } });
    expect(a.label).toBe("Approve version 3");
  });

  it("then the final PDF for the current version, then the next proposal (8j)", () => {
    expect(nextAction({ holdings: 8, view: view([]), latest: { id: "s1", version: 1, current: true, finalIssued: false } })).toEqual({
      label: "Download the client proposal for version 1",
      href: "/engagement/deliver/review#latest-version",
      stage: "deliver",
      button: "Download the proposal",
    });
    expect(nextAction({ holdings: 8, view: view([]), latest: { id: "s1", version: 1, current: true, finalIssued: true } })).toEqual({ label: "Prepare the next proposal", href: "/engagement/proposal?step=review&next=1", stage: "proposal", button: "Prepare the next proposal" }); // 8j: version 1 stays available to present on Deliver
  });

  it("keeps every label short", () => {
    const cases = [
      nextAction({ holdings: 0, view: view([]), latest: null }),
      nextAction({ holdings: 8, view: view(["strategy_terms"]), latest: null }),
      nextAction({ holdings: 8, view: view(["some_future_code"]), latest: null }),
    ];
    for (const c of cases) expect(c.label.split(/\s+/).length).toBeLessThanOrEqual(12);
  });
});

// Task 7: the proposal's own facts (the share's confirmed state and this browser's waiting update) come before the
// Proposal stage's generic readiness items. Client and Portfolio items still come first, in stage order.
const facts = (p: Partial<ProposalFacts>): ProposalFacts => ({ shared: false, shareFailed: false, unsharedChanges: false, questionOpen: false, draftReturned: false, pending: 0, approved: 0, approvedHidden: 0, retrieved: false, approvedStale: false, latest: null, ...p });

describe("nextAction with the proposal's facts (Task 7)", () => {
  const approvalLeft = view(["approved_recs"]);
  it("Claude's open question outranks the generic approval instruction", () => {
    const a = nextAction({ holdings: 8, view: approvalLeft, latest: null, proposal: facts({ shared: true, questionOpen: true }) });
    expect(a).toEqual({ label: "Answer Claude's question", href: "/engagement/proposal#question-answers", stage: "proposal", button: "Answer the question" });
  });

  it("Client and Portfolio items still come first", () => {
    const a = nextAction({ holdings: 8, view: view(["client_profile", "approved_recs"]), latest: null, proposal: facts({ shared: true, questionOpen: true }) });
    expect(a.label).toBe("Complete the client profile");
  });

  it("a failed share leads back to Retry, on the question card when Claude asked", () => {
    expect(nextAction({ holdings: 8, view: approvalLeft, latest: null, proposal: facts({ shared: true, shareFailed: true }) })).toEqual({ label: "Retry sharing the update", href: "/engagement/proposal#share-control", stage: "proposal", button: "Retry sharing" });
    expect(nextAction({ holdings: 8, view: approvalLeft, latest: null, proposal: facts({ shared: true, shareFailed: true, questionOpen: true }) }).href).toBe("/engagement/proposal#question-answers");
  });

  it("a returned draft is reviewed before anything is approved", () => {
    expect(nextAction({ holdings: 8, view: approvalLeft, latest: null, proposal: facts({ shared: true, draftReturned: true }) })).toEqual({ label: "Review Claude's draft", href: "/engagement/proposal#allocation-review", stage: "proposal", button: "Review the draft" });
  });

  it("while Claude has the latest update and nothing is back: Continue in Claude; a change not yet shared: share it", () => {
    expect(nextAction({ holdings: 8, view: approvalLeft, latest: null, proposal: facts({ shared: true }) })).toEqual({ label: "Continue in Claude", href: "/engagement/proposal#share-control", stage: "proposal", button: "Continue in Claude" });
    expect(nextAction({ holdings: 8, view: approvalLeft, latest: null, proposal: facts({ shared: true, unsharedChanges: true }) }).label).toBe("Share the update with Claude");
  });

  it("recommendations waiting for the advisor are approved on the Proposal screen, Claude or not", () => {
    for (const p of [facts({ shared: true, pending: 2 }), facts({ pending: 1 }), facts({})]) {
      expect(nextAction({ holdings: 8, view: approvalLeft, latest: null, proposal: p })).toEqual({ label: "Approve a recommendation and include it in the PDF", href: "/engagement/proposal?step=review", stage: "proposal", button: "Review recommendations" });
    }
  });

  it("never names Claude as the one who approves, issues or presents", () => {
    const all = [
      nextAction({ holdings: 8, view: view([]), latest: null, proposal: facts({ shared: true, approved: 2 }) }),
      nextAction({ holdings: 8, view: view([]), latest: { id: "s1", version: 1, current: true, finalIssued: false }, proposal: facts({ shared: true, approved: 2 }) }),
      nextAction({ holdings: 8, view: view([]), latest: { id: "s1", version: 1, current: true, finalIssued: true }, proposal: facts({ shared: true, approved: 2 }) }),
    ];
    expect(all.map((a) => a.label)).toEqual(["Approve version 1", "Download the client proposal for version 1", "Prepare the next proposal"]);
    for (const a of all) expect(a.label).not.toMatch(/Claude/);
  });
});
