import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { approveAndShow, load, store, type M } from "../support/allocationFixture";
import { addedToProposal } from "../support/okaforDecision";
import type { FactsInput } from "@/engines/proposalStatus";

// FINAL_UI_UX_POLISH_PLAN.md, PR 1 (O1), Codex review of #188: Claude's proposal after the latest approval exempts the
// workspace from "share first" only while the advisor is taking that proposal up: adding its records, approving or
// rejecting them, rewording their reasons. A change Claude hasn't seen (an edited trade, another recommendation, a fact)
// asks for the share first again. The fictional Okafor household and the real-Claude run's decision through the real
// agent loop with a scripted stand-in (no provider call). Fictional data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

const T0 = new Date("2026-12-16T12:00:00Z");
let m: M;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  m = await load();
});
afterEach(() => vi.useRealTimers());

const T1 = "2026-12-24T10:00:00.000Z";
const T2 = "2026-12-24T11:00:00.000Z";

describe("O1: Claude's proposal is exempt from share-first only while it is being taken up", () => {
  it("the facts ask to share first when the workspace changed beyond taking up Claude's proposal", async () => {
    const { proposalFactsOf } = await import("@/engines/proposalStatus");
    const ids = ["n1", "n2"];
    const v1 = { id: "s1", version: 1, current: false, finalIssued: true, approvedAt: T1 };
    const input: FactsInput = {
      share: { revision: 2, hasDraft: true, draftProvenance: "verified" as const, decision: { revision: 2, at: T2, kind: "proposal" }, engagement: { inputRevision: "shared" } },
      inputRevision: "now",
      waitingCopy: false,
      recommendations: ids.map((id) => ({ id, status: "approved", approvedByAdvisor: true, includeInPdf: true, updatedAt: T2, origin: { kind: "connector" } })),
      memberIds: ids,
      returnedIds: ids,
      approvedNeedsReview: false,
      latest: v1,
    };
    expect(proposalFactsOf({ ...input, takenUpOnly: true }).shareFirst).toBe(false);
    expect(proposalFactsOf({ ...input, takenUpOnly: false }).shareFirst).toBe(true);
    // Not known yet (Claude's response not read): the proposal's time decides, as before.
    expect(proposalFactsOf({ ...input, takenUpOnly: null }).shareFirst).toBe(false);
  });

  it("adding, approving and rewording Claude's records is taking it up; any other change is not", async () => {
    const { takenUpOnly, returnedDraftOf } = await import("@/copilot/context");
    const { copilotRequest } = await import("@/copilot/request");
    const { r, legs, strategy } = await addedToProposal(m);
    const returned = returnedDraftOf(r.drafts);
    const shared = r.context.inputRevision;
    const now = () => copilotRequest(store(m), "").snapshot;
    // Added: the workspace changed (its own revision differs), but only by Claude's records.
    expect(copilotRequest(store(m), "").context.inputRevision).not.toBe(shared);
    expect(takenUpOnly(now(), returned, shared)).toBe(true);
    // Approved and shown, then a reason reworded (the advisor's own wording, PR 4).
    approveAndShow(m, [strategy.id, ...legs.map((l) => l.id)]);
    store(m).upsertRecommendation({ ...store(m).recommendations.find((x) => x.id === legs[0].id)!, rationale: "Reworded by the advisor." });
    expect(takenUpOnly(now(), returned, shared)).toBe(true);

    const before = store(m).recommendations;
    // A trade amount Claude didn't propose.
    const leg = before.find((x) => x.id === legs[0].id)!;
    store(m).upsertRecommendation({ ...leg, actionAmount: (leg.actionAmount ?? 0) + 1_000 });
    expect(takenUpOnly(now(), returned, shared)).toBe(false);
    m.useAtlasStore.setState({ recommendations: before });
    expect(takenUpOnly(now(), returned, shared)).toBe(true);
    // A recommendation of the advisor's own.
    store(m).upsertRecommendation({ ...leg, id: "rec_advisor_own", title: "Trim the bond fund", origin: undefined, linked: undefined, allocationLeg: undefined });
    expect(takenUpOnly(now(), returned, shared)).toBe(false);
    m.useAtlasStore.setState({ recommendations: before });
    // A fact Claude hasn't seen.
    m.useAtlasStore.setState({ client: { ...store(m).client, specialInstructions: "Retiring two years earlier than planned." } });
    expect(takenUpOnly(now(), returned, shared)).toBe(false);
  });
});
