import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import { sampleClient } from "@/data/sampleBrief";
import { SEED_CLIENT } from "@/data/seedClient";
import { briefReadiness } from "@/engines/allocationProposal";
import { QUESTIONS, clientBrief, questionStatus } from "@/engines/clientDiscovery";
import { proposalStep, aiWorkFacts, CLAUDE_NOTE, type AiWorkFacts } from "@/components/copilot/proposalStep";
import { currentShare, shareResultStep } from "@/components/connector/shareState";
import { maskId } from "@/copilot/connectorInputs";

// #123 (owner's request after the first live test): Use in Claude folded into Stratovell AI, one Try with a sample
// action, and a sample whose objectives are reviewed so a proposal can be shown on the first visit. Fictional data.

const NOW = "2026-12-02T12:00:00.000Z";

describe("the fictional sample's client brief", () => {
  it("answers and reviews every question, with nothing withheld, conflicting or missing: ready for a proposal", () => {
    const c = sampleClient(NOW);
    for (const q of QUESTIONS) expect(questionStatus(c, q.id), q.id).toBe("reviewed");
    const b = clientBrief(c);
    expect(b.counts).toMatchObject({ answered: QUESTIONS.length, reviewed: QUESTIONS.length, stale: 0 });
    expect(b.conflicts).toEqual([]);
    expect(b.missingDetails).toEqual([]);
    expect(briefReadiness(c)).toEqual({ ready: true, issues: [], unknowns: [] });
    // Recorded through the discovery engine: the profile fields it shares keep their values.
    expect(c.timeHorizonYears).toBe(25);
    expect(c.restrictedSecurities).toEqual(["BAYN.DE"]);
    expect(c.taxSensitivity).toBe("high");
  });

  it("only a newly opened sample gets it; the advisor's own seed keeps an undiscussed brief", () => {
    expect(SEED_CLIENT.discovery).toBeUndefined();
    expect(briefReadiness(SEED_CLIENT).ready).toBe(false);
    const store = fs.readFileSync("src/store/useStore.ts", "utf8");
    expect(store).toMatch(/client: SAMPLE_MODE \? sampleClient\(new Date\(\)\.toISOString\(\)\) : SEED_CLIENT,/);
    expect(store).toMatch(/export const STORE_VERSION = 11;/); // nothing persisted changes shape
  });

  it("Try a fictional sample opens Stratovell AI", async () => {
    const { SAMPLE_HOME } = await import("@/engines/sampleSession");
    expect(SAMPLE_HOME).toBe("/copilot");
    expect(fs.readFileSync("src/components/landing/LandingActions.tsx", "utf8")).toMatch(/"Continue the sample" : "Try a fictional sample"/);
  });
});

const none: AiWorkFacts = { pendingApproval: 0, toIssue: false, issued: false };
// (aiWorkFacts also lists the pending IDs; toMatchObject(none) ignores them.)
const share = (over: Partial<{ id: string; hasDraft: boolean; changed: boolean; expiresAt: string }> = {}) => ({ id: "grant_a", hasDraft: false, changed: false, expiresAt: "2026-12-03T12:00:00.000Z", ...over });

describe("Stratovell AI's one primary action with Use in Claude", () => {
  it("follows the proposal from connecting Claude to stopping the share", () => {
    const step = (o: Parameters<typeof proposalStep>[1]) => proposalStep(null, { connector: true, work: none, ...o });
    expect(step({ share: null })).toMatchObject({ key: "claude", label: "Connect Claude", note: CLAUDE_NOTE });
    // Task 5: once shared, the one share control carries the next action (continue, review or share the update), from
    // the server's records; the step only says it is there.
    expect(step({ share: share() })).toMatchObject({ key: "share", label: null });
    expect(step({ share: share({ hasDraft: true }) })).toMatchObject({ key: "share", label: null });
    expect(step({ share: share({ hasDraft: true, changed: true }) })).toMatchObject({ key: "share", label: null });
    // Added actions wait for approval, approved ones for the issued PDF; then the share can be stopped.
    expect(step({ share: share({ hasDraft: true, changed: true }), work: { pendingApproval: 2, toIssue: false, issued: false } })).toMatchObject({ key: "approve", href: "/recommendations" });
    expect(step({ share: share({ hasDraft: true, changed: true }), work: { pendingApproval: 0, toIssue: true, issued: false } })).toMatchObject({ key: "issue", label: "Approve the version and issue the PDF", href: "/review" });
    expect(step({ share: share({ hasDraft: true, changed: true }), work: { pendingApproval: 0, toIssue: false, issued: true } })).toMatchObject({ key: "stop_sharing", label: "Stop sharing with Claude" });
    // Once stopped, a new proposal starts by connecting again.
    expect(step({ share: null, work: { pendingApproval: 0, toIssue: false, issued: true } }).key).toBe("claude");
  });

  it("a result on the page comes first; the API-key path keeps its own steps", () => {
    expect(proposalStep(null, { connector: true, share: share({ changed: true }), question: { text: "Q?", viaConnector: true } }).key).toBe("answer");
    expect(proposalStep(null, { connector: true, share: share(), review: true }).key).toBe("review");
    // Without Use in Claude, a share is never offered.
    expect(proposalStep(null, { connector: false, share: share({ hasDraft: true }) }).key).toBe("checking");
  });
});

describe("where the AI-prepared work stands, for the alternative open here", () => {
  const rec = (id: string, kind: string, approvedByAdvisor: boolean, updatedAt = "2026-12-02T10:00:00.000Z", status = "proposed", source?: string) => ({ id, origin: { kind, ...(source ? { source } : {}) }, approvedByAdvisor, updatedAt, status });
  const A = { id: "alt_a", memberIds: ["r1", "r2", "r3"] };
  const snap = (id: string, alt: string, recs: { id: string; updatedAt: string }[]) => ({ id, alternative: { id: alt }, inputs: { recommendations: recs } });
  // A new entry records its document type (Task 7b); the overrides below show the advisor record isn't the client's.
  const final = (snapshotId?: string, status = "succeeded"): { variant: string; status: string; snapshotId?: string; documentType?: "client_proposal" | "advisor_record" } => ({ variant: "final", status, documentType: "client_proposal", ...(snapshotId ? { snapshotId } : {}) });
  const facts = (recommendations: ReturnType<typeof rec>[], pdfHistory: ReturnType<typeof final>[] = [], snapshots: ReturnType<typeof snap>[] = [], draft = A) => aiWorkFacts({ recommendations, pdfHistory, snapshots, draft });
  const T1 = "2026-12-02T10:00:00.000Z";
  const T2 = "2026-12-02T11:00:00.000Z";

  it("counts only Claude's, connector and test-client actions in this alternative, never excluded ones", () => {
    expect(facts([])).toMatchObject(none);
    expect(facts([rec("r1", "advisor", false), rec("r2", "example", false, T1, "proposed", "scripted_demo")])).toMatchObject(none);
    expect(facts([rec("r1", "connector", false), rec("r2", "claude", true)])).toEqual({ pendingApproval: 1, pendingIds: ["r1"], toIssue: true, issued: false });
    expect(facts([rec("r1", "connector", false, T1, "excluded")])).toMatchObject(none);
    // The connector's local test client stands in for Claude (its actions are labelled examples from a test client).
    expect(facts([rec("r1", "example", false, T1, "proposed", "test_client")])).toMatchObject({ pendingApproval: 1, pendingIds: ["r1"] });
  });

  it("finding 2: another alternative's pending action doesn't change this one's step, and the approval link focuses this one's", () => {
    // r9 belongs only to alternative B; A is open, with its own work approved and issued.
    const recs = [rec("r1", "connector", true, T1), rec("r9", "connector", false)];
    const done = facts(recs, [final("v1")], [snap("v1", "alt_a", [{ id: "r1", updatedAt: T1 }])]);
    expect(done).toEqual({ pendingApproval: 0, pendingIds: [], toIssue: false, issued: true });
    expect(proposalStep(null, { connector: true, share: share({ hasDraft: true }), work: done }).key).toBe("stop_sharing");
    // With B open, its own action waits for approval, and the link focuses it.
    const b = facts(recs, [final("v1")], [snap("v1", "alt_a", [{ id: "r1", updatedAt: T1 }])], { id: "alt_b", memberIds: ["r9"] });
    expect(b).toMatchObject({ pendingApproval: 1, pendingIds: ["r9"], issued: false });
    expect(proposalStep(null, { connector: true, share: null, work: b })).toMatchObject({ key: "approve", href: "/recommendations?view=draft&focus=r9" });
    // Work just added here joins the open alternative, so it still waits for approval after Add changed the inputs.
    const added = facts([...recs, rec("r3", "connector", false, T2)], [final("v1")], [snap("v1", "alt_a", [{ id: "r1", updatedAt: T1 }])]);
    expect(proposalStep(null, { connector: true, share: share({ hasDraft: true, changed: true }), work: added })).toMatchObject({ key: "approve", href: "/recommendations?view=draft&focus=r3" });
  });

  it("finding 3: issued only by a final PDF whose approved version, of this alternative, holds every approved action as it stands", () => {
    const v1 = snap("v1", "alt_a", [{ id: "r1", updatedAt: T1 }]);
    const v2 = snap("v2", "alt_a", [{ id: "r1", updatedAt: T1 }, { id: "r2", updatedAt: T2 }]);
    const recs = [rec("r1", "connector", true, T1), rec("r2", "connector", true, T2)];
    // r2 was approved after v1. Reprinting v1, even later, doesn't issue it.
    const reprint = facts(recs, [final("v1"), final("v1")], [v1]);
    expect(reprint).toMatchObject({ toIssue: true, issued: false });
    expect(proposalStep(null, { connector: true, share: share({ hasDraft: true }), work: reprint }).key).toBe("issue");
    // A PDF of another alternative's version, or with no version, doesn't count; neither does a failed or draft PDF.
    expect(facts(recs, [final("vb"), final()], [snap("vb", "alt_b", [{ id: "r1", updatedAt: T1 }, { id: "r2", updatedAt: T2 }])])).toMatchObject({ issued: false });
    expect(facts(recs, [final("v2", "failed"), { variant: "draft", status: "succeeded", snapshotId: "v2" }], [v2])).toMatchObject({ issued: false });
    // Task 7b: the advisor record of the right version is in the history too now; it is the advisor's, not the client's.
    expect(facts(recs, [{ ...final("v2"), documentType: "advisor_record" }], [v2])).toMatchObject({ issued: false });
    expect(facts(recs, [final("v2")], [v2])).toMatchObject({ issued: true });
    // An action edited and approved again after its version was approved isn't the one in that version.
    expect(facts([rec("r1", "connector", true, T2)], [final("v1")], [v1])).toMatchObject({ issued: false });
    // The correct current version: issued, so the next step is Stop sharing.
    const current = facts(recs, [final("v2"), final("v1")], [v1, v2]);
    expect(current).toEqual({ pendingApproval: 0, pendingIds: [], toIssue: false, issued: true });
    expect(proposalStep(null, { connector: true, share: share({ hasDraft: true }), work: current }).key).toBe("stop_sharing");
  });
});

describe("finding 1: a review link binds the page to the share it opens", () => {
  it("shows the opened share's draft, keeps it on a refresh of the same share, and never keeps another share's", () => {
    // Task 6: the step reads a draft's share and revision (tests/draftIdentity.test.ts); the share rules are unchanged.
    const from = (id: string) => ({ key: `share:${id}@1`, shareId: id, revision: 1, question: false });
    const draft = (id: string, available = true) => ({ shareId: id, available, waiting: false, key: available ? `share:${id}@1` : null, revision: available ? 1 : 0, latestRevision: 1 });
    // Opening A, then B, then A again in the same tab: the page was cleared on each switch (from = null), so each shows its own.
    expect(shareResultStep(null, draft("grant_a"))).toBe("show");
    expect(shareResultStep(from("grant_a"), draft("grant_a"))).toBe("keep"); // focus refresh of A keeps the Add state
    expect(shareResultStep(from("grant_a"), draft("grant_b"))).toBe("show"); // B's draft replaces A's
    expect(shareResultStep(from("grant_b"), draft("grant_a"))).toBe("show"); // and back
    // Unavailable (stopped, expired, other engagement): content from that share or another one is cleared.
    expect(shareResultStep(from("grant_a"), draft("grant_a", false))).toBe("clear");
    expect(shareResultStep(from("grant_a"), draft("grant_b", false))).toBe("clear");
    expect(shareResultStep(null, draft("grant_b", false))).toBe("keep");
    // An analysis the advisor ran here after opening the share stays.
    expect(shareResultStep("run", draft("grant_a"))).toBe("keep");
  });

  it("re-review of d2945da: stopping the share being viewed clears its unadded draft at once; stopping another share doesn't", () => {
    const src = fs.readFileSync("src/components/copilot/CopilotWorkspace.tsx", "utf8");
    const fn = src.slice(src.indexOf("function onStopped(id: string)"), src.indexOf("\n  }\n", src.indexOf("function onStopped(id: string)")));
    expect(fn).toMatch(/if \(id !== viewing\) return;\s*if \(fromId\(\) === id\) clearShareResult\(\);\s*setShare\(\{ state: "stopped" \}\);/);
    // A later refresh of a share stopped here keeps it stopped (it isn't re-read as gone or reloaded).
    expect(src).toMatch(/if \(stoppedShares\.current\.has\(shareId\)\) \{\s*if \(fromId\(\) === shareId\) clearShareResult\(\);\s*return setShare\(\{ state: "stopped" \}\);/);
    // Both Stop buttons report a confirmed stop to the page: the main one and each row's. Task 8: both go through the one
    // Stop sharing confirmation, which reports a stop only once the server confirmed it.
    // Review of #151: the main stop acts on every live connection to the engagement, and reports each one stopped.
    expect(fs.readFileSync("src/components/copilot/ProposalStart.tsx", "utf8")).toMatch(/<StopSharingButton\s+shareId=\{engagement\.length === 1 \? engagement\[0\]\.id : undefined\}\s+shareIds=\{engagement\.length > 1[\s\S]*?onStopped=\{\(_, ids\) => \{\s*ids\.forEach\(\(id\) => p\.claude\.onStopped\(id\)\);/);
    expect(fs.readFileSync("src/components/connector/ClaudeConnection.tsx", "utf8")).toMatch(/<StopSharingButton[\s\S]*?onStopped=\{\(\) => \{\s*p\.onStopped\?\.\(s\.id\);/);
    expect(fs.readFileSync("src/components/connector/StopSharingDialog.tsx", "utf8")).toMatch(/setPinned\(null\);\s*setUnknown\(false\);\s*onStopped\(r\.at, r\.stopped\);/);
  });

  it("the page clears the previous grant's result, selection and Add state when the link changes, and shows loading", () => {
    const src = fs.readFileSync("src/components/copilot/CopilotWorkspace.tsx", "utf8");
    // Task 6: the result on the page names its share and revision; fromId() is its share.
    expect(src).toMatch(/if \(fromId\(\) !== shareId\) \{\s*clearShareResult\(\);\s*setShare\(\{ state: "loading" \}\);/);
    expect(src).not.toMatch(/setResult\(\(cur\) => cur \?\? found\)/);
    const clear = src.slice(src.indexOf("const clearShareResult"), src.indexOf("}, []);", src.indexOf("const clearShareResult")));
    for (const f of ["setResult(null)", "setSelected(new Set())", "setAddedHere(new Set())", "setNote(null)", "setFromShare(null)"]) expect(clear).toContain(f);
  });
});

describe("the share for the engagement open here", () => {
  const salt = "a".repeat(32);
  const here = { clientId: "cli_x", alternativeId: "alt_x", sampleMode: true, inputRevision: "rev_1" };
  const view = (over: Record<string, unknown> = {}, eng: Record<string, unknown> = {}) => ({
    id: "grant_1",
    hasDraft: false,
    createdAt: "2026-12-02T10:00:00.000Z",
    expiresAt: "2026-12-03T10:00:00.000Z",
    ...over,
    engagement: { clientId: maskId(salt, "client", "cli_x"), alternativeId: maskId(salt, "alt", "alt_x"), alternativeName: "Active proposal", scopeAccountIds: null, inputRevision: "rev_1", fromSample: true, shareSalt: salt, ...eng },
  });
  const at = new Date("2026-12-02T12:00:00.000Z");
  it("matches through the share-scoped IDs, newest first, and says whether the engagement changed since", () => {
    expect(currentShare(null, here, at)).toBeNull();
    expect(currentShare([view()], here, at)).toEqual({ id: "grant_1", hasDraft: false, changed: false, expiresAt: "2026-12-03T10:00:00.000Z" });
    expect(currentShare([view(), view({ id: "grant_2", createdAt: "2026-12-02T11:00:00.000Z", hasDraft: true })], here, at)).toMatchObject({ id: "grant_2", hasDraft: true });
    expect(currentShare([view()], { ...here, inputRevision: "rev_2" }, at)).toMatchObject({ changed: true });
  });
  it("Codex's re-review of d2945da: an opened review link's share is the current one, never a newer share for the same proposal", () => {
    const a = view({ id: "grant_a", createdAt: "2026-12-02T10:00:00.000Z", hasDraft: true });
    const b = view({ id: "grant_b", createdAt: "2026-12-02T11:00:00.000Z", hasDraft: true });
    // Without a review link, the newest share for this proposal.
    expect(currentShare([a, b], here, at)?.id).toBe("grant_b");
    // Viewing A: Stop sharing and Share the update act on A.
    expect(currentShare([a, b], { ...here, opened: "grant_a" }, at)?.id).toBe("grant_a");
    expect(currentShare([b, a], { ...here, opened: "grant_a" }, at)?.id).toBe("grant_a");
    // A stopped, expired or foreign opened share: none, with no fallback to B.
    expect(currentShare([b], { ...here, opened: "grant_a" }, at)).toBeNull();
    expect(currentShare([view({ id: "grant_a", expiresAt: "2026-12-02T11:00:00.000Z" }), b], { ...here, opened: "grant_a" }, at)).toBeNull();
    expect(currentShare([view({ id: "grant_a" }, { fromSample: false }), b], { ...here, opened: "grant_a" }, at)).toBeNull();
  });

  it("ignores expired shares, other engagements, other proposals, and the sample from outside it (and the reverse)", () => {
    expect(currentShare([view({ expiresAt: "2026-12-02T11:00:00.000Z" })], here, at)).toBeNull();
    expect(currentShare([view()], { ...here, clientId: "cli_y" }, at)).toBeNull();
    expect(currentShare([view()], { ...here, alternativeId: "alt_y" }, at)).toBeNull();
    expect(currentShare([view()], { ...here, sampleMode: false }, at)).toBeNull();
    expect(currentShare([view({}, { fromSample: false })], here, at)).toBeNull();
  });
});
