import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import { sampleClient } from "@/data/sampleBrief";
import { SEED_CLIENT } from "@/data/seedClient";
import { briefReadiness } from "@/engines/allocationProposal";
import { QUESTIONS, clientBrief, questionStatus } from "@/engines/clientDiscovery";
import { proposalStep, aiWorkFacts, CLAUDE_NOTE, type AiWorkFacts } from "@/components/copilot/proposalStep";
import { currentShare } from "@/components/connector/shareState";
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

  it("Try with a sample opens Stratovell AI", async () => {
    const { SAMPLE_HOME } = await import("@/engines/sampleSession");
    expect(SAMPLE_HOME).toBe("/copilot");
    expect(fs.readFileSync("src/components/landing/LandingActions.tsx", "utf8")).toMatch(/"Continue the sample" : "Try with a sample"/);
  });
});

const none: AiWorkFacts = { pendingApproval: 0, toIssue: false, issued: false };
const share = (over: Partial<{ id: string; hasDraft: boolean; changed: boolean; expiresAt: string }> = {}) => ({ id: "grant_a", hasDraft: false, changed: false, expiresAt: "2026-12-03T12:00:00.000Z", ...over });

describe("Stratovell AI's one primary action with Use in Claude", () => {
  it("follows the proposal from connecting Claude to stopping the share", () => {
    const step = (o: Parameters<typeof proposalStep>[1]) => proposalStep(null, { connector: true, work: none, ...o });
    expect(step({ share: null })).toMatchObject({ key: "claude", label: "Connect Claude", note: CLAUDE_NOTE });
    expect(step({ share: share() })).toMatchObject({ key: "ask_claude", label: "Copy the prompt for Claude" });
    expect(step({ share: share({ hasDraft: true }) })).toMatchObject({ key: "open_review", label: "Review Claude's proposal", href: "/copilot?share=grant_a" });
    // The engagement changed after it was shared (the question was answered): share the update, with fresh consent.
    expect(step({ share: share({ hasDraft: true, changed: true }) })).toMatchObject({ key: "update_share", label: "Share the update with Claude" });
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

describe("where the AI-prepared work stands, from the workspace", () => {
  const rec = (kind: string, approvedByAdvisor: boolean, updatedAt = "2026-12-02T10:00:00.000Z", status = "proposed") => ({ origin: { kind }, approvedByAdvisor, updatedAt, status });
  const final = (startedAt: string, status = "succeeded") => ({ variant: "final", status, startedAt });
  it("counts only Claude's and connector actions, and an issue only from a final PDF after the last approval", () => {
    expect(aiWorkFacts([], [])).toEqual(none);
    expect(aiWorkFacts([rec("advisor", false), rec("example", false)], [])).toEqual(none);
    expect(aiWorkFacts([rec("connector", false), rec("claude", true)], [])).toEqual({ pendingApproval: 1, toIssue: true, issued: false });
    expect(aiWorkFacts([rec("connector", true)], [final("2026-12-02T09:00:00.000Z")])).toEqual({ pendingApproval: 0, toIssue: true, issued: false });
    expect(aiWorkFacts([rec("connector", true)], [final("2026-12-02T11:00:00.000Z", "failed")])).toMatchObject({ toIssue: true });
    expect(aiWorkFacts([rec("connector", true)], [{ variant: "draft", status: "succeeded", startedAt: "2026-12-02T11:00:00.000Z" }])).toMatchObject({ toIssue: true });
    expect(aiWorkFacts([rec("connector", true)], [final("2026-12-02T11:00:00.000Z")])).toEqual({ pendingApproval: 0, toIssue: false, issued: true });
    expect(aiWorkFacts([rec("connector", false, undefined, "excluded")], [])).toEqual(none);
    // The connector's local test client stands in for Claude (its actions are labelled examples from a test client).
    expect(aiWorkFacts([{ origin: { kind: "example", source: "test_client" }, approvedByAdvisor: false, updatedAt: NOW, status: "proposed" }], [])).toMatchObject({ pendingApproval: 1 });
    expect(aiWorkFacts([{ origin: { kind: "example", source: "scripted_demo" }, approvedByAdvisor: false, updatedAt: NOW, status: "proposed" }], [])).toEqual(none);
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
  it("ignores expired shares, other engagements, other proposals, and the sample from outside it (and the reverse)", () => {
    expect(currentShare([view({ expiresAt: "2026-12-02T11:00:00.000Z" })], here, at)).toBeNull();
    expect(currentShare([view()], { ...here, clientId: "cli_y" }, at)).toBeNull();
    expect(currentShare([view()], { ...here, alternativeId: "alt_y" }, at)).toBeNull();
    expect(currentShare([view()], { ...here, sampleMode: false }, at)).toBeNull();
    expect(currentShare([view({}, { fromSample: false })], here, at)).toBeNull();
  });
});
