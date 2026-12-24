import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { proposalStatus, proposalStrip, type ProposalFacts } from "@/engines/proposalStatus";
import { nextAction } from "@/engines/nextAction";
import { readinessPillState, stageMarkers } from "@/engines/deliverState";
import type { ReadinessView } from "@/engines/readinessTasks";
import { confirmStop, confirmStopAll, StopSharingDialog, stopDialogLines } from "@/components/connector/StopSharingDialog";
import { connectionsLeftOpen, engagementShares } from "@/components/connector/shareState";
import { shareEngagement } from "@/copilot/connectorMask";
import { proposalStep, workFactsOf } from "@/components/copilot/proposalStep";

// Review of #149, #150 and #151 (docs/roadmap/REDESIGN_CORRECTIONS.md). Each block reproduces one finding on b701302.

const none: ProposalFacts = { shared: false, shareFailed: false, unsharedChanges: false, questionOpen: false, draftReturned: false, pending: 0, approved: 0, approvedHidden: 0, retrieved: false, approvedStale: false, latest: null };
const f = (p: Partial<ProposalFacts>): ProposalFacts => ({ ...none, ...p });
const ready = { ready: true, count: 0, byStage: { client: [], portfolio: [], proposal: [], deliver: [] } } as unknown as ReadinessView;
const issued2 = { id: "s2", version: 2, current: true, finalIssued: true };

/** Every surface for one set of facts. */
function surfaces(p: ProposalFacts, view: ReadinessView = ready) {
  const status = proposalStatus(p);
  return {
    status,
    action: nextAction({ holdings: 8, view, latest: p.latest, proposal: p }),
    pill: readinessPillState(view, p.latest, p),
    markers: stageMarkers({ view, holdings: 8, status }),
    strip: proposalStrip(p),
  };
}

describe("finding 4: status, next action, pill and markers agree", () => {
  it("approved and pending recommendations together: approve the pending ones before any version step", () => {
    const s = surfaces(f({ approved: 1, pending: 1 }));
    expect(s.status).toBe("Awaiting advisor approval");
    expect(s.action).toEqual({ label: "Approve 1 recommendation", href: "/engagement/proposal#review", stage: "proposal", button: "Review recommendations" });
    expect(s.pill).toEqual({ tone: "warning", text: "1 to approve" });
    expect(s.markers).toMatchObject({ proposal: false, deliver: false });
  });

  it("an issued version that still matches, with a new recommendation pending: the work, not Delivered", () => {
    const s = surfaces(f({ approved: 2, pending: 2, latest: issued2 }));
    expect(s.status).toBe("Awaiting advisor approval");
    expect(s.action.label).toBe("Approve 2 recommendations");
    expect(s.pill).toEqual({ tone: "warning", text: "Version 2 issued · 2 to approve" });
    expect(s.markers).toMatchObject({ proposal: false, deliver: false });
    expect(s.strip.approve).toBe("current");
  });

  it("an issued version that still matches, with Claude's question open: answer it", () => {
    const s = surfaces(f({ shared: true, questionOpen: true, approved: 2, latest: issued2 }));
    expect(s.status).toBe("Additional information required");
    expect(s.action.label).toBe("Answer Claude's question");
    expect(s.pill).toEqual({ tone: "warning", text: "Version 2 issued · Claude's question to answer" });
    expect(s.markers.deliver).toBe(false);
  });

  it("an issued version that still matches, with Claude's draft returned: review it", () => {
    const s = surfaces(f({ shared: true, draftReturned: true, approved: 2, latest: issued2 }));
    expect(s.status).toBe("Draft ready for review");
    expect(s.action.label).toBe("Review Claude's draft");
    expect(s.pill.text).toBe("Version 2 issued · Claude's draft to review");
  });

  it("a returned draft prepared before the advisor's latest changes is out of date: share the update", () => {
    const s = surfaces(f({ shared: true, draftReturned: true, unsharedChanges: true }));
    expect(s.status).toBe("Draft out of date");
    expect(s.action).toEqual({ label: "Share the update with Claude", href: "/engagement/proposal#share-control", stage: "proposal", button: "Share the update" });
    expect(s.pill).toEqual({ tone: "warning", text: "Claude's draft out of date" });
    expect(s.strip.claude).toBe("current");
  });

  it("nothing under way: the issued version is delivered on every surface", () => {
    const s = surfaces(f({ shared: true, approved: 2, latest: issued2 }));
    expect(s.status).toBe("Delivered");
    expect(s.action.label).toBe("Prepare the next proposal");
    expect(s.pill).toEqual({ tone: "positive", text: "Version 2 issued" });
    expect(s.markers).toMatchObject({ proposal: true, deliver: true });
  });

  it("the Proposal screen's own step reads the same facts: a manual pending recommendation isn't offered issuing or stopping", () => {
    const work = workFactsOf(f({ shared: true, approved: 2, pending: 1, latest: issued2 }), ["r9"]);
    const step = proposalStep(null, { connector: true, share: { id: "g1", hasDraft: false, changed: false, expiresAt: "2099-01-01T00:00:00.000Z" }, work });
    expect(step.key).toBe("approve");
    const done = workFactsOf(f({ shared: true, approved: 2, latest: issued2 }), []);
    expect(proposalStep(null, { connector: true, share: { id: "g1", hasDraft: false, changed: false, expiresAt: "2099-01-01T00:00:00.000Z" }, work: done }).key).toBe("stop_sharing");
    const toIssue = workFactsOf(f({ approved: 2, latest: { ...issued2, finalIssued: false } }), []);
    expect(proposalStep(null, { work: toIssue }).key).toBe("issue");
  });
});

describe("finding 2: a lost revocation acknowledgment is checked on the server", () => {
  const at = new Date("2026-12-14T10:00:00.000Z");

  it("the server deleted the share but the answer was lost: stopped, confirmed by the list", async () => {
    const ended = vi.fn();
    const r = await confirmStop("g1", { stop: async () => Promise.reject(new Error("network")), list: async () => [{ id: "g2" }], ended, now: () => at });
    expect(r).toEqual({ ok: true, at });
    expect(ended).toHaveBeenCalledWith("g1");
  });

  it("a retry after the share was already deleted (stopped: false) is a confirmed stop, not 'nothing changed'", async () => {
    const r = await confirmStop("g1", { stop: async () => false, list: async () => [], ended: () => {}, now: () => at });
    expect(r).toEqual({ ok: true, at });
  });

  it("the share is still listed: only then does it say Claude can still read it", async () => {
    const r = await confirmStop("g1", { stop: async () => false, list: async () => [{ id: "g1" }], ended: () => {}, now: () => at });
    expect(r).toEqual({ ok: false, unknown: false, error: "Stratovell couldn't stop sharing. Claude can still read this engagement; try again." });
  });

  it("neither the stop nor the check answered: it claims neither outcome", async () => {
    const r = await confirmStop("g1", { stop: async () => Promise.reject(new Error("network")), list: async () => null, ended: () => {}, now: () => at });
    expect(r).toEqual({ ok: false, unknown: true, error: "Stratovell couldn't confirm whether sharing stopped. Check again before you rely on it." });
    const html = renderToStaticMarkup(React.createElement(StopSharingDialog, { open: true, busy: false, error: r.ok ? null : r.error, unknown: true, onCancel: () => {}, onConfirm: () => {} }));
    expect(html).toContain(">Check again<");
    expect(html).not.toContain("Nothing changed");
  });
});

describe("finding 3: one connection against all Claude access to the engagement", () => {
  const share = (id: string, clientId: string, alternativeId: string, createdAt: string, extra: Partial<{ fromSample: boolean; expiresAt: string }> = {}) => ({
    id,
    hasDraft: false,
    createdAt,
    expiresAt: extra.expiresAt ?? "2099-01-01T00:00:00.000Z",
    engagement: { clientId, alternativeId, inputRevision: "r", fromSample: extra.fromSample ?? false },
  });
  const here = { clientId: "c1", alternativeId: "a1", sampleMode: false, inputRevision: "r" };

  it("every live share for the client, any proposal; not another client's, an expired one or the sample's", () => {
    const list = [
      share("g1", "c1", "a1", "2026-12-14T09:00:00Z"),
      share("g2", "c1", "a2", "2026-12-14T09:30:00Z"),
      share("g3", "c2", "a1", "2026-12-14T09:40:00Z"),
      share("g4", "c1", "a1", "2026-12-13T09:00:00Z", { expiresAt: "2026-12-13T10:00:00Z" }),
      share("g5", "c1", "a1", "2026-12-14T09:50:00Z", { fromSample: true }),
    ];
    expect(engagementShares(list as never, here, new Date("2026-12-14T10:00:00Z")).map((s) => s.id)).toEqual(["g2", "g1"]);
  });

  it("real shares carry per-share masked IDs: the connection list still counts the others to the same client", () => {
    // Each share masks the client with its own salt, so two shares' raw client IDs never match.
    const salted = (id: string, salt: string, clientId: string, createdAt: string) => ({
      id,
      hasDraft: false,
      createdAt,
      expiresAt: "2099-01-01T00:00:00.000Z",
      engagement: shareEngagement({ clientId, alternativeId: "a1", alternativeName: "Working draft", scopeAccountIds: null, inputRevision: "r" } as never, salt, false),
    });
    const list = [salted("f", "11".repeat(16), "c1", "2026-12-14T09:00:00Z"), salted("g", "22".repeat(16), "c1", "2026-12-14T09:10:00Z"), salted("x", "33".repeat(16), "c2", "2026-12-14T09:20:00Z")];
    expect(list[0].engagement.clientId).not.toBe(list[1].engagement.clientId);
    expect(connectionsLeftOpen(list[0] as never, list as never, here)).toBe(1);
    expect(connectionsLeftOpen(list[1] as never, list as never, here)).toBe(1);
    // Another engagement's share: its client can't be matched from here, so no count is claimed.
    expect(connectionsLeftOpen(list[2] as never, list as never, here)).toBe(0);
  });

  it("stopping one of several says the others stay open, never that Claude loses access to the engagement", () => {
    const lines = stopDialogLines({ kind: "one", others: 2 });
    expect(lines[0]).toBe("Claude loses access through this connection right away.");
    expect(lines[1]).toBe("2 other connections to this engagement stay open until you stop them.");
    expect(lines.join(" ")).not.toContain("loses access to this engagement");
    expect(stopDialogLines({ kind: "one", others: 1 })[1]).toBe("1 other connection to this engagement stays open until you stop it.");
  });

  it("stopping the only connection, or all of them, removes Claude's access to the engagement", () => {
    expect(stopDialogLines({ kind: "one", others: 0 })[0]).toBe("Claude loses access to this engagement right away.");
    expect(stopDialogLines({ kind: "all", count: 3 })[0]).toBe("Claude loses all access to this engagement right away: 3 connections stop.");
  });

  it("stop all stops each share with the verified stop and reports any it couldn't confirm", async () => {
    const at = new Date("2026-12-14T10:00:00.000Z");
    const stop = vi.fn(async (id: string) => id !== "g2");
    const r = await confirmStopAll(["g1", "g2"], { stop, list: async () => null, ended: () => {}, now: () => at });
    expect(stop.mock.calls.map((c) => c[0])).toEqual(["g1", "g2"]);
    expect(r).toEqual({ ok: false, stopped: ["g1"], unknown: true, error: "1 of 2 connections couldn't be confirmed as stopped. Check again before you rely on it." });
  });
});
