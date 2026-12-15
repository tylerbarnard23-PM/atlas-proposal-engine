import { describe, expect, it } from "vitest";
import { draftKeyOf, shareLookupOf, shareResultStep, shareStateFor, type IncomingDraft, type ShownResult } from "@/components/connector/shareState";

// Redesign Task 6 (Codex's integration cases): a draft returned through a share is identified by the share AND the
// update it was returned for, so a new proposal (or a second question) on the same share replaces the earlier one, and
// an answer to an older lookup can't put the older draft back. A failed draft lookup proves nothing about the share.

const A = "grant_a";
const B = "grant_b";
const shown = (revision: number, question = false, shareId = A): ShownResult => ({ key: `share:${shareId}@${revision}`, shareId, revision, question });
const incoming = (o: Omit<Partial<IncomingDraft>, "revision"> & { revision?: number | null }): IncomingDraft => {
  const revision = o.revision === undefined ? 1 : o.revision;
  const available = o.available ?? true;
  return {
    shareId: A,
    available,
    waiting: false,
    key: available ? `share:${o.shareId ?? A}@${revision ?? "historical"}` : null,
    revision: revision ?? 0,
    latestRevision: revision ?? 1,
    ...o,
  } as IncomingDraft;
};

describe("a returned draft is identified by its share and revision", () => {
  it("draftKeyOf names the update the draft was returned for, or historical, and nothing when there is no draft", () => {
    expect(draftKeyOf(A, { result: {}, decision: { revision: 2 }, draftProvenance: "verified" })).toBe("share:grant_a@2");
    expect(draftKeyOf(A, { result: {}, decision: null, draftProvenance: "historical" })).toBe("share:grant_a@historical");
    expect(draftKeyOf(A, { result: null, decision: null, draftProvenance: null })).toBeNull();
  });

  it("a question at update 1, then a proposal at update 2 on the same share: the proposal replaces the question", () => {
    expect(shareResultStep(null, incoming({ revision: 1 }))).toBe("show");
    expect(shareResultStep(shown(1, true), incoming({ revision: 2, latestRevision: 2 }))).toBe("show");
  });

  it("a second question at update 2 replaces the first question", () => {
    expect(shareResultStep(shown(1, true), incoming({ revision: 2 }))).toBe("show");
  });

  it("the same draft again (a focus refresh) keeps the advisor's add state", () => {
    expect(shareResultStep(shown(2), incoming({ revision: 2 }))).toBe("keep");
  });

  it("an answer for an older update arriving after a newer draft is shown is ignored, never shown", () => {
    expect(shareResultStep(shown(2), incoming({ revision: 1, latestRevision: 2 }))).toBe("ignore");
    expect(shareResultStep(shown(2), incoming({ revision: null, key: "share:grant_a@historical" }))).toBe("ignore");
  });

  it("no draft yet after the answer was shared: the question stays, as answered; a proposal for an older update is cleared", () => {
    const waiting = incoming({ available: false, waiting: true, revision: null, latestRevision: 2 });
    expect(shareResultStep(shown(1, true), waiting)).toBe("keep_answered");
    expect(shareResultStep(shown(1, false), waiting)).toBe("clear");
    // Still update 1 with no draft can't follow a question for update 1; nothing is kept that the server doesn't hold.
    expect(shareResultStep(shown(1, true), incoming({ available: false, waiting: true, revision: null, latestRevision: 1 }))).toBe("clear");
  });

  it("the earlier rules hold: another share's draft shows, an unavailable share clears, a run here is kept", () => {
    expect(shareResultStep(shown(3, false, B), incoming({ revision: 1 }))).toBe("show");
    expect(shareResultStep(shown(1), incoming({ available: false, waiting: false, revision: null }))).toBe("clear");
    expect(shareResultStep(null, incoming({ available: false, waiting: false, revision: null }))).toBe("keep");
    expect(shareResultStep("run", incoming({ revision: 5 }))).toBe("keep");
  });
});

describe("a failed draft lookup is not an ended share", () => {
  it("only the server's share_ended answer, or no owner key in this browser, ends it; anything else failed", () => {
    expect(shareLookupOf({ status: 200, body: { result: null, engagement: {} } })).toMatchObject({ kind: "ok" });
    expect(shareLookupOf({ status: 404, body: { code: "share_ended" } })).toEqual({ kind: "ended" });
    expect(shareLookupOf({ noOwnerKey: true })).toEqual({ kind: "ended" });
    expect(shareLookupOf({ status: 503, body: { error: "unavailable" } })).toEqual({ kind: "failed" });
    expect(shareLookupOf({ status: 500, body: null })).toEqual({ kind: "failed" });
    expect(shareLookupOf({ status: 404, body: null })).toEqual({ kind: "failed" });
    expect(shareLookupOf({ thrown: true })).toEqual({ kind: "failed" });
  });

  it("a failed lookup reads as unchecked, never gone; an ended one is gone", () => {
    const here = { clientId: "c", alternativeId: "a", sampleMode: false, alternativeIds: ["a"] };
    expect(shareStateFor({ kind: "failed" }, here)).toEqual({ state: "unchecked" });
    expect(shareStateFor({ kind: "ended" }, here)).toEqual({ state: "gone" });
  });
});
