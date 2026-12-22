import { describe, expect, it } from "vitest";
import { nextAction } from "@/engines/nextAction";
import { proposalFactsOf, proposalStatus, proposalStatusLine, proposalStrip, type FactsInput, type ProposalFacts } from "@/engines/proposalStatus";
import { readinessTasks } from "@/engines/readinessTasks";
import { APPROVED_RECS_DETAIL } from "@/engines/complianceEngine";
import type { ComplianceCheck } from "@/domain/types";

// Final polish P2: the next step and the status agree with what the advisor actually has. Approving trades without
// showing them in the client proposal is not "Share the update"; no step says "approve" before a recommendation exists;
// "Claude has the latest update" only once the server confirms Claude retrieved it; no approval instruction once an
// approved version matches. Synthetic facts only.

const rec = (id: string, approved: boolean, shown: boolean) => ({ id, status: approved ? "approved" : "draft", approvedByAdvisor: approved, includeInPdf: shown, updatedAt: "2026-12-22T12:00:00Z" });
const base = (p: Partial<FactsInput> = {}): FactsInput => ({
  share: { revision: 2, hasDraft: true, decision: { revision: 2, at: "2026-12-22T11:00:00Z", kind: "proposal" }, draftProvenance: "verified", engagement: { inputRevision: "rev-at-share" } },
  inputRevision: "rev-now", // approving changed the workspace's fingerprint
  waitingCopy: false,
  recommendations: ["a", "b", "c"].map((id) => rec(id, true, false)),
  memberIds: ["a", "b", "c"],
  returnedIds: ["a", "b", "c"],
  approvedNeedsReview: false,
  latest: null,
  ...p,
});
const check = (code: string, passed: boolean, detail?: string): ComplianceCheck => ({ code, label: code, passed, ...(detail ? { detail } : {}) }) as ComplianceCheck;
const view = (detail: string) => readinessTasks([check("approved_recs", false, detail)], { notDiscussed: 0, unreviewed: 0, conflicts: [] });

describe("approved but not shown in the client proposal", () => {
  it("counts them apart, and the status asks for the advisor, not Claude", () => {
    const f = proposalFactsOf(base());
    expect(f).toMatchObject({ approved: 0, approvedHidden: 3, pending: 0, unsharedChanges: true, draftReturned: false });
    expect(proposalStatus(f)).toBe("Awaiting advisor approval");
    expect(proposalStatusLine(proposalStatus(f), f)).toMatch(/3 approved recommendations aren.t shown in the client proposal yet/);
  });

  it("the next step is to show them, never to share the update with Claude", () => {
    const f = proposalFactsOf(base());
    const a = nextAction({ holdings: 8, view: view(APPROVED_RECS_DETAIL.notShown), latest: null, proposal: f });
    expect(a.label).not.toMatch(/Share the update/);
    expect(a.label).toBe("Show the approved recommendations in the client proposal");
    expect(a.href).toContain("/engagement/proposal");
  });
});

describe("no step says approve before a recommendation exists", () => {
  it("with no recommendations the readiness item prepares them", () => {
    const item = view(APPROVED_RECS_DETAIL.none).required[0];
    expect(item.todo).toBe("Prepare the recommendations with Claude, or write your own");
    expect(item.todo).not.toMatch(/approve/i);
    expect(item.action).toBe("Prepare the proposal");
  });

  it("with recommendations waiting, it asks for an approval", () => {
    expect(view(APPROVED_RECS_DETAIL.noneApproved).required[0].todo).toBe("Approve a recommendation");
  });

  it("the compliance check states which case it is", async () => {
    const { evaluateReadiness } = await import("@/engines/complianceEngine");
    const run = (recommendations: unknown[]) => evaluateReadiness({ ...MIN, recommendations } as never).find((c) => c.code === "approved_recs")!;
    expect(run([]).detail).toBe(APPROVED_RECS_DETAIL.none);
    expect(run([rec("a", false, false)]).detail).toBe(APPROVED_RECS_DETAIL.noneApproved);
    expect(run([rec("a", true, false)]).detail).toBe(APPROVED_RECS_DETAIL.notShown);
    expect(run([rec("a", true, true)]).passed).toBe(true);
  });
});

describe("Claude has the update only once the server confirms it", () => {
  const waiting = (retrieved: { revision: number; at: string } | null) =>
    proposalFactsOf(base({ share: { revision: 3, hasDraft: false, decision: null, engagement: { inputRevision: "rev-now" }, retrieved }, recommendations: [], memberIds: [], returnedIds: [] }));

  it("saved, not retrieved", () => {
    const f = waiting(null);
    expect(f.retrieved).toBe(false);
    expect(proposalStatus(f)).toBe("Awaiting Claude");
    const line = proposalStatusLine("Awaiting Claude", f);
    expect(line).not.toMatch(/Claude has the latest/);
    expect(line).toMatch(/saved in Stratovell/);
  });

  it("retrieved for an earlier update is not retrieved", () => {
    expect(waiting({ revision: 2, at: "2026-12-22T11:00:00Z" }).retrieved).toBe(false);
  });

  it("retrieved for this update", () => {
    const f = waiting({ revision: 3, at: "2026-12-22T11:30:00Z" });
    expect(f.retrieved).toBe(true);
    expect(proposalStatusLine("Awaiting Claude", f)).toMatch(/Claude retrieved the latest update/);
  });
});

describe("no approval instruction once an approved version matches", () => {
  it("Ready to deliver and Delivered say nothing about approving", () => {
    const f: ProposalFacts = { ...proposalFactsOf(base({ recommendations: [rec("a", true, true)], memberIds: ["a"], inputRevision: "rev-at-share" })), latest: { id: "s1", version: 1, current: true, finalIssued: false } };
    for (const s of ["Ready to deliver", "Delivered"] as const) expect(proposalStatusLine(s, { ...f, latest: { ...f.latest!, finalIssued: s === "Delivered" } })).not.toMatch(/approve/i);
  });
});

const MIN = {
  client: { name: "Fictional", baseCurrency: "USD", proposalOutputCurrency: "USD", countryOfResidence: "US" },
  advisor: {},
  accounts: [],
  holdings: [],
  disclosures: [],
  unverifiedHoldingsCount: 0,
  staleValuationsCount: 0,
  marketDataIssuesCount: 0,
  insightsReviewedCount: 0,
  totalInsightsCount: 0,
};

// Acceptance run, 22 Dec: after Stop sharing, the strip said Claude was "not used" for a proposal Claude drafted.
describe("the Claude step after Stop sharing", () => {
  const claudeRec = (id: string) => ({ ...rec(id, true, true), origin: { kind: "connector" as const, source: "allocation_proposal" } });
  it("stays done when the proposal holds Claude's drafts, with no share left", () => {
    const f = proposalFactsOf(base({ share: null, recommendations: ["a", "b"].map(claudeRec) as FactsInput["recommendations"], memberIds: ["a", "b"] }));
    expect(f.claudeDrafted).toBe(true);
    expect(proposalStrip(f).claude).toBe("done");
  });
  it("is still not used for the advisor's own recommendations", () => {
    const own = (id: string) => ({ ...rec(id, true, true), origin: { kind: "advisor" as const, source: "manual" } });
    const f = proposalFactsOf(base({ share: null, recommendations: ["a"].map(own) as FactsInput["recommendations"], memberIds: ["a"] }));
    expect(f.claudeDrafted).toBe(false);
    expect(proposalStrip(f).claude).toBe("skipped");
  });
});
