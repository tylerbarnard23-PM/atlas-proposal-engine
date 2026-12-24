import { describe, expect, it } from "vitest";
import { nextAction, NEXT_PROPOSAL_HREF } from "@/engines/nextAction";
import { CLAUDE_WORK, claudeWorkLine, proposalFactsOf, type FactsInput, type ProposalFacts } from "@/engines/proposalStatus";
import { versionHistory, outsideProposalDetail } from "@/engines/proposalScope";
import { readinessTasks } from "@/engines/readinessTasks";
import { linksNeedingReview } from "@/engines/recommendationLinks";
import type { ComplianceCheck, Recommendation } from "@/domain/types";

// FINAL_UI_UX_POLISH_PLAN.md, PR 1 (8j, 8k, 8b, O1): repeat proposals and history. Presentation and next-step rules
// only: no gate, calculation or stored field changes. Fictional data only.

const check = (code: string, passed: boolean): ComplianceCheck => ({ code, label: code, passed, detail: "" }) as ComplianceCheck;
const ready = readinessTasks(["recommendation_approved", "client_profile"].map((c) => check(c, true)), { notDiscussed: 0, unreviewed: 0, conflicts: [] });
const none: ProposalFacts = { shared: false, shareFailed: false, unsharedChanges: false, questionOpen: false, draftReturned: false, pending: 0, approved: 0, approvedHidden: 0, retrieved: false, approvedStale: false, latest: null };
const f = (p: Partial<ProposalFacts>): ProposalFacts => ({ ...none, ...p });

describe("8j: Prepare the next proposal after a version is issued", () => {
  const issued = { id: "s2", version: 2, current: true, finalIssued: true };

  it("is the next action once the latest version is issued and still matches", () => {
    const a = nextAction({ holdings: 8, view: ready, latest: issued, proposal: f({ approved: 3, latest: issued }) });
    expect(a).toEqual({ label: "Prepare the next proposal", href: NEXT_PROPOSAL_HREF, stage: "proposal", button: "Prepare the next proposal" });
    // It opens the existing Start-a-new-proposal confirmation on the Proposal screen's review step.
    expect(NEXT_PROPOSAL_HREF).toBe("/engagement/proposal?step=review&next=1");
  });

  it("is also the next action without proposal facts (the client home's summary has them; older callers don't)", () => {
    expect(nextAction({ holdings: 8, view: ready, latest: issued }).label).toBe("Prepare the next proposal");
  });

  it("doesn't replace the earlier steps: approve, then download, then prepare the next", () => {
    expect(nextAction({ holdings: 8, view: ready, latest: null }).label).toBe("Approve version 1");
    expect(nextAction({ holdings: 8, view: ready, latest: { ...issued, finalIssued: false } }).label).toBe("Download the client proposal for version 2");
    expect(nextAction({ holdings: 8, view: ready, latest: { ...issued, current: false } }).label).toBe("Approve version 3");
  });

  it("names the remedy for an earlier version's actions outside every proposal in the same words", () => {
    const r = { id: "r1", approvedByAdvisor: true } as Recommendation;
    expect(outsideProposalDetail([r], [{ version: 1, inputs: { recommendations: [{ id: "r1" }] } }])).toMatch(/^1 approved recommendation from version 1 isn't in any proposal\. Prepare the next proposal to set it aside/);
  });
});

describe("O1: a shared change after an approval names the share before the next version", () => {
  const v2 = { id: "s2", version: 2, current: false, finalIssued: true };

  it("says to share the update, then approve version 3", () => {
    const a = nextAction({ holdings: 8, view: ready, latest: v2, proposal: f({ shared: true, unsharedChanges: true, approved: 8, approvedStale: true, shareFirst: true, latest: v2 }) });
    expect(a).toEqual({ label: "Share the update with Claude, then approve version 3", href: "/engagement/proposal#share-control", stage: "proposal", button: "Share the update" });
  });

  it("without a share, or once the update is shared, it is Approve version 3 as before", () => {
    expect(nextAction({ holdings: 8, view: ready, latest: v2, proposal: f({ approved: 8, approvedStale: true, latest: v2 }) }).label).toBe("Approve version 3");
    expect(nextAction({ holdings: 8, view: ready, latest: v2, proposal: f({ shared: true, approved: 8, approvedStale: true, latest: v2 }) }).label).toBe("Approve version 3");
  });

  it("Claude's open question and a waiting retry still come first", () => {
    const base = { shared: true, unsharedChanges: true, approved: 8, approvedStale: true, shareFirst: true, latest: v2 };
    expect(nextAction({ holdings: 8, view: ready, latest: v2, proposal: f({ ...base, shareFailed: true }) }).label).toBe("Retry sharing the update");
    expect(nextAction({ holdings: 8, view: ready, latest: v2, proposal: f({ ...base, unsharedChanges: false, questionOpen: true }) }).label).toBe("Answer Claude's question");
  });
});

describe("8b: one vocabulary for Claude's work", () => {
  type Share = NonNullable<FactsInput["share"]>;
  const share = (p: Partial<Share>): Share => ({ revision: 1, hasDraft: false, decision: null, draftProvenance: null, engagement: { inputRevision: "rev-a" }, retrieved: null, timeline: [], ...p });
  const facts = (s: Share | null, p: Partial<FactsInput> = {}) =>
    proposalFactsOf({ share: s, inputRevision: "rev-a", waitingCopy: false, recommendations: [], memberIds: [], returnedIds: null, approvedNeedsReview: false, latest: null, ...p });
  const proposal = (revision: number) => ({ revision, at: "2026-12-23T10:00:00Z", kind: "proposal" as const });
  const decided = (revision: number, detail: "proposal" | "question") => ({ kind: "decided", revision, at: "2026-12-23T10:00:00Z", verified: true, detail });

  it("has exactly four labels", () => {
    expect(CLAUDE_WORK).toEqual(["Draft returned", "Out of date", "Update shared", "Revised"]);
  });

  it("Update shared: the latest update is with Claude and nothing has come back for it", () => {
    expect(facts(share({})).claudeWork).toBe("Update shared");
    // An earlier update's draft doesn't answer the latest one.
    expect(facts(share({ revision: 2, hasDraft: true, decision: proposal(1), timeline: [decided(1, "proposal")] })).claudeWork).toBe("Update shared");
  });

  it("Draft returned: Claude's first draft, for the latest update, not yet added", () => {
    expect(facts(share({ hasDraft: true, decision: proposal(1), timeline: [decided(1, "proposal")] })).claudeWork).toBe("Draft returned");
  });

  it("Revised: a draft for the latest update after Claude drafted an earlier one", () => {
    expect(facts(share({ revision: 2, hasDraft: true, decision: proposal(2), timeline: [decided(1, "proposal"), decided(2, "proposal")] })).claudeWork).toBe("Revised");
    // An earlier question isn't an earlier draft.
    expect(facts(share({ revision: 2, hasDraft: true, decision: proposal(2), timeline: [decided(1, "question"), decided(2, "proposal")] })).claudeWork).toBe("Draft returned");
  });

  it("Out of date: the returned draft predates the workspace's latest changes", () => {
    expect(facts(share({ hasDraft: true, decision: proposal(1), timeline: [decided(1, "proposal")] }), { inputRevision: "rev-b" }).claudeWork).toBe("Out of date");
  });

  it("none: no share, unshared changes with nothing returned, an open question, or the draft already added", () => {
    expect(facts(null).claudeWork).toBeNull();
    expect(facts(share({}), { inputRevision: "rev-b" }).claudeWork).toBeNull();
    expect(facts(share({ hasDraft: true, decision: { ...proposal(1), kind: "question" } })).claudeWork).toBeNull();
    expect(facts(share({ hasDraft: true, decision: proposal(1) }), { returnedIds: ["r1"], memberIds: ["r1"] }).claudeWork).toBeNull();
  });

  it("each label has one explanatory line", () => {
    for (const w of CLAUDE_WORK) expect(claudeWorkLine(w)).toMatch(/\.$/);
    expect(claudeWorkLine("Out of date")).toMatch(/earlier update|before your latest changes/);
  });
});

describe("8k: recommendations from issued versions read as history", () => {
  const rec = (id: string, p: Partial<Recommendation> = {}) => ({ id, title: id, approvedByAdvisor: false, includeInPdf: false, status: "draft", ...p }) as Recommendation;
  const versions = [
    { version: 1, approvedAt: "2026-12-21T09:00:00Z", inputs: { recommendations: [{ id: "a" }, { id: "b" }, { id: "c" }] } },
    { version: 2, approvedAt: "2026-12-23T09:00:00Z", inputs: { recommendations: [{ id: "d" }] } },
  ];

  it("groups set-aside recommendations by the latest version that froze them, newest first", () => {
    const recs = [rec("a"), rec("b"), rec("c", { approvedByAdvisor: true }), rec("d"), rec("w")];
    const h = versionHistory(recs, [{ memberIds: ["w"] }], versions);
    expect(h.groups.map((g) => ({ version: g.version, approvedAt: g.approvedAt, ids: g.recommendations.map((r) => r.id) }))).toEqual([
      { version: 2, approvedAt: "2026-12-23T09:00:00Z", ids: ["d"] },
      { version: 1, approvedAt: "2026-12-21T09:00:00Z", ids: ["a", "b"] },
    ]);
    // An approved one outside every proposal still needs the advisor (readiness names it), so it stays in the list.
    expect([...h.ids].sort()).toEqual(["a", "b", "d"]);
  });

  it("a version's recommendation still in any alternative is working, not history", () => {
    const h = versionHistory([rec("a"), rec("b")], [{ memberIds: [] }, { memberIds: ["a"] }], versions);
    expect(h.groups.map((g) => g.recommendations.map((r) => r.id))).toEqual([["b"]]);
  });

  it("nothing is history before a version exists", () => {
    expect(versionHistory([rec("a")], [{ memberIds: [] }], []).groups).toEqual([]);
  });

  // Codex review of 926f804 (P2): a set-aside record whose holding or account was deleted still fails readiness's
  // "Recommendations linked to current holdings and accounts", which sends the advisor to relink, reject or delete it on
  // its card. History has no such controls, so the record stays in the working list until that check is satisfied.
  it("a set-aside recommendation that still needs a fix for readiness stays actionable, not history", () => {
    const recs = [rec("a", { relatedHoldingId: "h_gone" }), rec("b", { relatedHoldingId: "h_live" }), rec("d", { relatedHoldingId: "h_gone", status: "excluded" })];
    const ws = { recommendations: recs, holdings: [{ id: "h_live" }], accounts: [] };
    const needsFix = new Set(linksNeedingReview(ws).map((l) => l.recommendationId));
    const h = versionHistory(recs, [{ memberIds: [] }], versions, needsFix);
    expect(needsFix).toEqual(new Set(["a"]));
    expect([...h.ids].sort()).toEqual(["b", "d"]);
    expect(h.groups.map((g) => ({ version: g.version, ids: g.recommendations.map((r) => r.id) }))).toEqual([
      { version: 2, ids: ["d"] },
      { version: 1, ids: ["b"] },
    ]);
  });
});

describe("O1 on the Proposal screen: its primary step agrees with the next step", () => {
  // Found in PR 1's browser acceptance: the next step said Share the update, but the screen offered "Approve the version
  // and issue the PDF" and showed no share control, so the next step's button had nothing to open.
  const v2 = { id: "s2", version: 2, current: false, finalIssued: false };
  const share = { id: "g1", hasDraft: false, changed: true, expiresAt: "2099-01-01T00:00:00Z" };

  it("leads to the share control when a shared engagement changed after its last approval", async () => {
    const { proposalStep, workFactsOf } = await import("@/components/copilot/proposalStep");
    const work = workFactsOf(f({ shared: true, unsharedChanges: true, approvedStale: true, shareFirst: true, approved: 8, latest: v2 }), []);
    expect(proposalStep(null, { connector: true, share, work }).key).toBe("share");
  });

  // Codex review of 6e5dbf9 (P2): the next action doesn't depend on a hosted sign-in, so neither does this step. A
  // signed-in advisor who also shares through the connector gets the same share control.
  it("leads to the share control for a signed-in advisor with a connector share too", async () => {
    const { proposalStep, workFactsOf } = await import("@/components/copilot/proposalStep");
    const work = workFactsOf(f({ shared: true, unsharedChanges: true, approvedStale: true, shareFirst: true, approved: 8, latest: v2 }), []);
    const signedIn = { available: true, message: null, provider: "fake", model: null, signIn: { github: true, dev: false }, user: { login: "advisor", provider: "github" }, connection: null, session: null, ceilings: {}, minimumUsd: 1 } as unknown as Parameters<typeof proposalStep>[0];
    expect(proposalStep(signedIn, { connector: true, share, work }).key).toBe("share");
    // Without a connector share there is no share control, and the step is unchanged.
    expect(proposalStep(signedIn, { connector: true, share: null, work }).key).not.toBe("share");
  });

  it("still leads to approval while recommendations wait, when nothing changed since the share", async () => {
    const { proposalStep, workFactsOf } = await import("@/components/copilot/proposalStep");
    const work = workFactsOf(f({ shared: true, approved: 8, latest: { ...v2, current: true } }), []);
    expect(proposalStep(null, { connector: true, share: { ...share, changed: false }, work }).key).toBe("issue");
  });
});

// Codex review of f8db097 (P2): the share-first rule is one fact, read from the share and the versions, and both the next
// action and the Proposal screen's step follow it. It asks for a share only when the change since the last approval is
// one Claude hasn't answered: an approval after Claude's latest proposal for the shared revision, or no proposal at all.
// Taking up Claude's own proposal (adding its actions, approving them) is not a change to share back to Claude.
describe("Share first: one rule from the share and the versions", () => {
  const T1 = "2026-12-24T10:00:00.000Z";
  const T2 = "2026-12-24T11:00:00.000Z";
  const T3 = "2026-12-24T12:00:00.000Z";
  const rec = (id: string, p: Partial<FactsInput["recommendations"][number]> = {}) => ({ id, status: "needs_review", approvedByAdvisor: false, includeInPdf: false, updatedAt: T2, origin: { kind: "connector" }, ...p });
  const share = (p: Partial<NonNullable<FactsInput["share"]>> = {}): NonNullable<FactsInput["share"]> => ({ revision: 2, hasDraft: false, decision: null, draftProvenance: null, engagement: { inputRevision: "shared" }, ...p });
  const claudeAt = (at: string) => share({ hasDraft: true, draftProvenance: "verified", decision: { revision: 2, at, kind: "proposal" } });
  const base: FactsInput = { share: null, inputRevision: "now", waitingCopy: false, recommendations: [], memberIds: [], approvedNeedsReview: false, latest: null };
  const facts = (p: Partial<FactsInput>) => proposalFactsOf({ ...base, ...p });
  const ids = ["n1", "n2", "n3"];

  it("after an approval that took up Claude's proposal, a later change is shared first (O1)", () => {
    const v2 = { id: "s2", version: 2, current: false, finalIssued: false, approvedAt: T3 };
    const p = facts({ share: claudeAt(T2), recommendations: ids.map((id) => rec(id, { approvedByAdvisor: true, includeInPdf: true })), memberIds: ids, returnedIds: ids, latest: v2 });
    expect(p.shareFirst).toBe(true);
    expect(nextAction({ holdings: 8, view: ready, latest: v2, proposal: p }).label).toBe("Share the update with Claude, then approve version 3");
  });

  it("with no proposal from Claude for the shared revision, a change after the approval is shared first", () => {
    const v1 = { id: "s1", version: 1, current: false, finalIssued: true, approvedAt: T1 };
    expect(facts({ share: share(), latest: v1 }).shareFirst).toBe(true);
  });

  it("adding Claude's proposal after the last approval leads to approving it, on both surfaces", async () => {
    const { proposalStep, workFactsOf } = await import("@/components/copilot/proposalStep");
    const v1 = { id: "s1", version: 1, current: false, finalIssued: true, approvedAt: T1 };
    // Claude's proposal (T2) came after version 1 (T1). Adding it changed the workspace, so the share reads as changed.
    const p = facts({ share: claudeAt(T2), recommendations: ids.map((id) => rec(id)), memberIds: ids, returnedIds: ids, latest: v1 });
    expect(p.unsharedChanges && p.approvedStale).toBe(true);
    expect(p.shareFirst).toBe(false);
    expect(nextAction({ holdings: 8, view: ready, latest: v1, proposal: p }).label).toBe("Approve 3 recommendations");
    const view = { id: "g1", hasDraft: true, changed: true, expiresAt: "2099-01-01T00:00:00Z" };
    expect(proposalStep(null, { connector: true, share: view, work: workFactsOf(p, ids), added: { pending: 3 } }).key).toBe("approve");
  });

  it("once those are approved one by one, the next step is the version, not another share", () => {
    const v1 = { id: "s1", version: 1, current: false, finalIssued: true, approvedAt: T1 };
    const p = facts({ share: claudeAt(T2), recommendations: ids.map((id) => rec(id, { approvedByAdvisor: true, includeInPdf: true })), memberIds: ids, returnedIds: ids, latest: v1 });
    expect(p.shareFirst).toBe(false);
    expect(nextAction({ holdings: 8, view: ready, latest: v1, proposal: p }).label).toBe("Approve version 2");
  });

  it("when the rule holds, the Proposal screen leads to the share control even with added actions waiting", async () => {
    const { proposalStep, workFactsOf } = await import("@/components/copilot/proposalStep");
    const v2 = { id: "s2", version: 2, current: false, finalIssued: false, approvedAt: T3 };
    const p = facts({ share: claudeAt(T2), recommendations: [...ids.map((id) => rec(id, { approvedByAdvisor: true, includeInPdf: true })), rec("h1")], memberIds: [...ids, "h1"], returnedIds: ids, latest: v2 });
    expect(p.shareFirst).toBe(true);
    expect(nextAction({ holdings: 8, view: ready, latest: v2, proposal: p }).href).toBe("/engagement/proposal#share-control");
    const view = { id: "g1", hasDraft: true, changed: true, expiresAt: "2099-01-01T00:00:00Z" };
    expect(proposalStep(null, { connector: true, share: view, work: workFactsOf(p, ["h1"]), added: { pending: 1 } }).key).toBe("share");
    // Claude's draft waiting for review and Claude's question still come first, as in the next action.
    expect(proposalStep(null, { connector: true, share: view, work: workFactsOf(p, ["h1"]), review: true }).key).toBe("review");
  });

  it("is false without a share or without a change", () => {
    const v1 = { id: "s1", version: 1, current: false, finalIssued: true, approvedAt: T1 };
    expect(facts({ latest: v1 }).shareFirst).toBe(false);
    expect(facts({ share: share(), inputRevision: "shared", latest: v1 }).shareFirst).toBe(false);
  });
});
