import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerValue } from "@/engines/clientDiscovery";
import { mixOf, readinessOf, retainConflict, shareChecks } from "@/prototype/engine";
import { nextAction, stageDone } from "@/prototype/derive";
import { DEFAULT_SIM, latestVersion, proposalStale, proposalStatus, questionState, shareChanged, useProto, versionCurrent, type ProtoState } from "@/prototype/store";

// Redesign prototype, revision after the independent review of PR #142 at a5b4615: one regression group per finding,
// driving the prototype store (real engines, simulated Claude and server) with fake timers.

const g = useProto.getState;
const THREE = ["Apple Inc.", "NVIDIA Corporation", "Microsoft Corporation"];

/** Runs a store action that waits on timers to completion. */
async function settle<T>(p: Promise<T>): Promise<T> {
  let done = false;
  let value: T | undefined;
  void p.then((v) => {
    done = true;
    value = v;
  });
  while (!done) await vi.advanceTimersByTimeAsync(250);
  return value as T;
}

const jump = (step: number) => settle(g().jumpTo(step));
const share = (what?: string) => settle(g().sendShare(what));
const ask = () => settle(g().askClaude());
const kinds = (s: ProtoState) => s.timeline.map((e) => e.kind);

/** The four places the workflow is shown must agree (finding 1). */
function agreement(s: ProtoState) {
  return { question: questionState(s), status: proposalStatus(s), next: nextAction(s).label, last: s.timeline[s.timeline.length - 1]?.kind ?? null };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-10T15:00:00Z"));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  g().reset();
  g().setSim({ ...DEFAULT_SIM });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("finding 1: after an answer is shared, card, status, next action and timeline agree", () => {
  it("open question: additional information required, answer it", async () => {
    await jump(11);
    expect(agreement(g())).toEqual({ question: "open", status: "Additional information required", next: "Answer Claude's question", last: "question" });
  });

  it("answer shared: the question status goes, the next action is Continue in Claude", async () => {
    await jump(13);
    const s = g();
    // At a5b4615 the next action stayed "Answer Claude's question" and the card kept its warning here.
    expect(agreement(s)).toEqual({ question: "answer_shared", status: "Awaiting Claude", next: "Continue in Claude", last: "saved" });
    expect(s.share.revision).toBe(2);
    expect(s.claude.question!.askedRevision).toBe(1);
    expect(s.timeline.at(-1)!.text).toBe("Update 2 saved by Stratovell");
    expect(s.timeline.at(-2)!.text).toBe("Update 2 sent: your answer to Claude's question");
  });

  it("Continue in Claude reads the shared update and returns the proposal", async () => {
    await jump(13);
    await ask();
    const s = g();
    expect(agreement(s)).toEqual({ question: null, status: "Draft ready for review", next: "Review and approve the proposal", last: "decision" });
    expect(kinds(s).slice(-2)).toEqual(["read", "decision"]);
  });

  it("never shows the question warning while the next action is Continue in Claude, at any step", async () => {
    for (let step = 1; step <= 18; step++) {
      await jump(step);
      const a = agreement(g());
      if (a.question === "answer_shared") expect(a.status).not.toBe("Additional information required");
      if (a.status === "Additional information required") expect(a.next).toBe("Answer Claude's question");
      if (a.status === "Delivered" || a.status === "Ready to deliver") expect(readinessOf(g().ws, new Date()).ready && versionCurrent(g())).toBe(true);
    }
  });
});

describe("finding 2: answers are validated before anything is shared", () => {
  it("Apple, NVIDIA and Microsoft kept while reducing concentration: explained, not sent, answers kept", async () => {
    await jump(11);
    g().answer("securitiesToRetain", { securities: THREE });
    const s = g();
    const conflict = retainConflict(s.ws)!;
    expect(conflict.plain).toBe("Reducing concentration is one of the goals, but the clients want to keep Apple, NVIDIA and Microsoft, 57% of their investments.");
    expect(shareChecks(s.ws, { discrepancyOpen: false }).find((c) => c.fix.kind === "retain_conflict")?.level).toBe("required");
    const before = s.server.revision;
    expect(await share("your answer to Claude's question")).toBe(false);
    const after = g();
    expect(after.server.revision).toBe(before);
    expect(after.share.status).toBe("saved"); // the earlier update stays the shared one
    expect(kinds(after).at(-1)).toBe("blocked");
    expect(answerValue(after.ws.client, "securitiesToRetain")?.securities).toEqual(THREE);
    expect(agreement(after).next).toBe("Answer Claude's question");
  });

  it("an unvalued position makes the retained share unavailable, never a share of a smaller total", async () => {
    await jump(11);
    g().answer("securitiesToRetain", { securities: THREE });
    const ws = g().ws;
    const other = ws.holdings.find((h) => !THREE.includes(h.assetName) && h.assetClass !== "cash")!;
    // No CHF rate in the prototype's FX inputs, so the engine leaves this position unvalued.
    const unvalued = { ...ws, holdings: ws.holdings.map((h) => (h.id === other.id ? { ...h, currency: "CHF" as const } : h)) };
    const conflict = retainConflict(unvalued)!;
    expect(conflict.share).toBeNull();
    expect(conflict.plain).toBe("Reducing concentration is one of the goals, but the clients want to keep Apple, NVIDIA and Microsoft.");
    expect(retainConflict(ws)!.share).toBe(57);
  });

  it("resolved by keeping them and dropping reduce concentration: shared once, a proposal that keeps them", async () => {
    await jump(11);
    g().answer("securitiesToRetain", { securities: THREE });
    const obj = answerValue(g().ws.client, "objectives")!;
    g().answer("objectives", { ...obj, secondary: obj.secondary.filter((x) => x !== "reduce_concentration") });
    expect(shareChecks(g().ws, { discrepancyOpen: false }).filter((c) => c.level === "required")).toEqual([]);
    expect(await share("your answer to Claude's question")).toBe(true);
    await ask();
    const s = g();
    expect(s.proposal.weights).toBe("77 / 20 / 3");
    expect(s.proposal.groups.map((x) => x.problem)).toEqual([null, null]);
    const sold = s.proposal.groups.flatMap((x) => x.legs).filter((l) => l.change === "reduce").map((l) => l.holdingId);
    expect(sold).not.toContain("h_p_aapl");
    const equity = mixOf(s.ws, s.proposal.groups.flatMap((x) => x.legRecs), null).rows.find((r) => r.assetClass === "equity")!.resultPct;
    expect(Math.abs(equity - 77)).toBeLessThan(1);
  });

  it("resolved by keeping none: the original proposal", async () => {
    await jump(11);
    g().answer("securitiesToRetain", { securities: THREE });
    g().answer("securitiesToRetain", { securities: [] });
    expect(await share()).toBe(true);
    await ask();
    expect(g().proposal.weights).toBe("76 / 21 / 3");
  });

  it("a refused decision isn't resubmitted until the engagement changes", async () => {
    await jump(13);
    // An update saved before the pre-share check existed: its brief carries the conflict.
    const s0 = g();
    const conflicted = { ...s0.server.ws!, client: { ...s0.server.ws!.client } };
    useProto.setState({ server: { ...s0.server, ws: { ...conflicted, client: (await import("@/engines/clientDiscovery")).recordReview((await import("@/engines/clientDiscovery")).recordAnswer(conflicted.client, "securitiesToRetain", { securities: THREE }, new Date().toISOString()), new Date().toISOString()) } } });
    await ask();
    const s1 = g();
    expect(s1.claude.refused?.revision).toBe(2);
    expect(kinds(s1).at(-1)).toBe("refused");
    expect(nextAction(s1).label).toBe("Change the engagement, then share again");
    const trace = s1.claude.trace;
    await ask();
    const s2 = g();
    expect(s2.claude.trace).toBe(trace); // no new submission
    expect(kinds(s2).filter((k) => k === "refused")).toHaveLength(1);
    expect(s2.messages.at(-1)!.text).toContain("Nothing has changed since Stratovell refused");
  });

  it("only the trade-line limit earns a smaller resubmission", async () => {
    await jump(13);
    g().setSim({ limitMode: "today" });
    await ask();
    const s = g();
    expect(s.claude.limitNote).toContain("4-leg limit");
    expect(s.proposal.groups).toHaveLength(1);
  });
});

describe("finding 3: an approved version is preserved, a changed proposal needs fresh approval", () => {
  async function versionOneThenChange() {
    await jump(18);
    expect(proposalStatus(g())).toBe("Delivered");
    expect(latestVersion(g())!.n).toBe(1);
    g().answer("liquidity", { need: "planned", amount: 150_000, timing: "within_1_year", currency: "USD" });
  }

  it("the change is never shown as ready or delivered; version 1 stays as approved", async () => {
    await versionOneThenChange();
    const s = g();
    expect(proposalStale(s)).toBe(true);
    expect(versionCurrent(s)).toBe(false);
    expect(proposalStatus(s)).toBe("Changed since approval");
    expect(stageDone(s, "deliver")).toBe(false);
    expect(stageDone(s, "proposal")).toBe(false);
    expect(readinessOf(s.ws, new Date()).open.map((c) => c.code)).toEqual(["allocation_current"]);
    expect(nextAction(s)).toMatchObject({ label: "Review what changed", stage: "proposal", anchor: "changed" });
    // Neither a new version nor documents can be produced from the changed facts.
    expect(g().approveVersion()).toBe(false);
    await settle(g().generate());
    expect(g().versions).toHaveLength(1);
    const v1 = g().versions[0];
    expect(v1.withdrawal).toBe("15,000 USD");
    expect(answerValue(v1.snapshot.client, "liquidity")?.amount).toBe(15_000);
    expect(s.proposal.approvedBrief?.liquidity).toContain("15,000");
  });

  it("shared with Claude: a revised proposal, fresh approval, then version 2", async () => {
    await versionOneThenChange();
    expect(shareChanged(g())).toBe(true);
    expect(await share("the changed facts")).toBe(true);
    expect(nextAction(g()).label).toBe("Continue in Claude");
    await ask();
    let s = g();
    expect(s.proposal.weights).toBe("76 / 18 / 6");
    expect(s.proposal.groups.map((x) => x.problem)).toEqual([null, null]);
    expect(proposalStatus(s)).toBe("Draft ready for review");
    expect(s.ws.recommendations.some((r) => r.approvedByAdvisor)).toBe(false); // the earlier approval left the working proposal
    g().approve();
    s = g();
    expect(proposalStatus(s)).toBe("Approved");
    expect(nextAction(s).label).toBe("Approve version 2");
    expect(g().approveVersion()).toBe(true);
    await settle(g().generate());
    s = g();
    expect(proposalStatus(s)).toBe("Delivered");
    expect(s.versions.map((v) => [v.n, v.withdrawal, v.mix, !!v.generatedAt])).toEqual([
      [1, "15,000 USD", "76 / 21 / 3", true],
      [2, "150,000 USD", "76 / 18 / 6", true],
    ]);
  });

  it("re-reviewed by the advisor with a note: current again, then version 2", async () => {
    await versionOneThenChange();
    expect(g().reReview("  ")).toBe(false);
    expect(g().reReview("Confirmed the cash and the trims cover the larger withdrawal.")).toBe(true);
    const s = g();
    expect(proposalStale(s)).toBe(false);
    expect(proposalStatus(s)).toBe("Approved");
    expect(nextAction(s).label).toBe("Approve version 2");
    expect(g().approveVersion()).toBe(true);
    expect(g().versions.map((v) => v.withdrawal)).toEqual(["15,000 USD", "150,000 USD"]);
    expect(proposalStatus(g())).toBe("Ready to deliver");
  });

  it("a version is approved once per set of facts", async () => {
    await jump(17);
    expect(g().versions).toHaveLength(1);
    expect(g().approveVersion()).toBe(false);
    expect(g().versions).toHaveLength(1);
  });
});

describe("finding 4: the withdrawal currency, before and after sharing", () => {
  it("before sharing: a withdrawal without a currency is required and blocks the share", async () => {
    await jump(7);
    useProto.setState({ connection: { status: "connected", at: new Date().toISOString() } });
    expect(shareChecks(g().ws, { discrepancyOpen: false }).find((c) => c.id === "w_ccy")?.level).toBe("required");
    expect(await share()).toBe(false);
    expect(g().server.revision).toBe(0);
  });

  it("after sharing: Claude asks, the answer goes to the client record and is shared once", async () => {
    await jump(13);
    g().setSim({ askCurrency: true });
    await ask();
    let s = g();
    expect(s.claude.question?.field).toBe("liquidity");
    expect(agreement(s)).toMatchObject({ question: "open", status: "Additional information required", next: "Answer Claude's question" });
    const before = s.server.revision;
    // The card's fields write the one client record (the same fields as Goals and risk).
    g().setWithdrawalCurrency("EUR");
    expect(await share("your answer to Claude's question")).toBe(true);
    s = g();
    expect(s.server.revision).toBe(before + 1);
    expect(answerValue(s.ws.client, "liquidity")).toMatchObject({ amount: 15_000, currency: "EUR" });
    expect(answerValue(s.server.ws!.client, "liquidity")?.currency).toBe("EUR");
    expect(agreement(s)).toMatchObject({ question: "answer_shared", status: "Awaiting Claude", next: "Continue in Claude" });
    expect(await share()).toBe(false); // nothing new: not shared twice
    expect(g().server.revision).toBe(before + 1);
    await ask();
    expect(g().claude.phase).toBe("proposal");
  });
});

describe("finding 5: submitted, saved, read and decided are tracked; retries never duplicate", () => {
  it("a saved update whose confirmation is lost is saved once when retried", async () => {
    await jump(9);
    g().setSim({ dropAck: true });
    expect(await share()).toBe(false);
    let s = g();
    expect(s.server.revision).toBe(1);
    expect(s.share.revision).toBe(0);
    expect(s.share.status).toBe("failed");
    expect(kinds(s)).toEqual(["submitted", "unconfirmed"]);
    expect(await share()).toBe(true);
    s = g();
    expect(s.server.revision).toBe(1);
    expect(s.share.revision).toBe(1);
    expect(kinds(s)).toEqual(["submitted", "unconfirmed", "submitted", "deduplicated"]);
  });

  it("a double submission sends one update", async () => {
    await jump(9);
    const a = g().sendShare();
    const b = g().sendShare();
    expect(await settle(b)).toBe(false);
    expect(await settle(a)).toBe(true);
    expect(g().server.revision).toBe(1);
  });

  it("an unreachable server saves nothing; the retry is the first save", async () => {
    await jump(9);
    g().setSim({ failNextShare: true });
    expect(await share()).toBe(false);
    expect(g().server.revision).toBe(0);
    expect(await share()).toBe(true);
    expect(g().server.revision).toBe(1);
    expect(kinds(g())).toEqual(["submitted", "failed", "submitted", "saved"]);
  });

  it("the timeline records the four stages of a share in order", async () => {
    await jump(14);
    const k = kinds(g());
    expect(k.slice(0, 4)).toEqual(["submitted", "saved", "read", "question"]);
    expect(k.slice(-3)).toEqual(["saved", "read", "decision"]);
  });
});
