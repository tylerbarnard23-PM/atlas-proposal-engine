import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerValue, questionStatus } from "@/engines/clientDiscovery";
import * as derive from "@/prototype/derive";
import { nextAction } from "@/prototype/derive";
import { DEFAULT_SIM, latestVersion, proposalStale, questionState, shareChanged, shareHash, useProto, type ProtoState } from "@/prototype/store";

// Redesign prototype, revision 3 after the independent review of PR #142 at 21a2787. Each group was written first and
// run against 21a2787, where it fails (docs/evidence/redesign-prototype-2026-12-10/revision3/vitest-on-21a2787.txt).

const g = useProto.getState;
const THREE = ["Apple Inc.", "NVIDIA Corporation", "Microsoft Corporation"];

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
const share = (what?: string, opts?: { answering?: string }) => settle((g().sendShare as (w?: string, o?: { answering?: string }) => Promise<boolean>)(what, opts));
const ask = () => settle(g().askClaude());
const liquidity = (s: { client: ProtoState["ws"]["client"] }) => answerValue(s.client, "liquidity");

/** Claude asks for the withdrawal currency after the answer about retained positions is shared (USD 15,000 recorded). */
async function currencyQuestion() {
  await jump(13);
  g().setSim({ askCurrency: true });
  await ask();
  const q = g().claude.question!;
  expect(q.field).toBe("liquidity");
  return q;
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

describe("1: sharing sends exactly what the advisor authorized", () => {
  it("answers changed while the update is sending are never included; they stay unshared", async () => {
    await jump(11);
    g().answer("securitiesToRetain", { securities: [] });
    const sending = g().sendShare("your answer to Claude's question");
    await vi.advanceTimersByTimeAsync(300);
    expect(g().share.status).toBe("sending");
    // Codex's case: the conflicting picks are made while the request is in flight.
    g().answer("securitiesToRetain", { securities: THREE });
    expect(await settle(sending)).toBe(true);
    const s = g();
    expect(answerValue(s.server.ws!.client, "securitiesToRetain")?.securities).toEqual([]);
    expect(answerValue(s.ws.client, "securitiesToRetain")?.securities).toEqual(THREE);
    expect(shareChanged(s)).toBe(true);
    expect(questionStatus(s.ws.client, "securitiesToRetain")).not.toBe("reviewed");
    expect(questionState(s)).not.toBe("answer_shared");
    // The unshared, conflicting answer can't be shared either.
    expect(await share()).toBe(false);
    expect(g().server.revision).toBe(s.server.revision);
  });

  it("the retry key and the confirmed revision come from the authorized copy, not the later edits", async () => {
    await jump(11);
    g().answer("securitiesToRetain", { securities: [] });
    const authorized = shareHash(g());
    const sending = g().sendShare("your answer to Claude's question");
    await vi.advanceTimersByTimeAsync(300);
    g().answer("securitiesToRetain", { securities: ["Apple Inc."] });
    await settle(sending);
    const s = g();
    expect(s.share.hash).toBe(authorized);
    expect(s.server.key!.split(":")[1]).toBe(authorized);
    expect(shareHash({ ws: s.server.ws!, discrepancy: s.discrepancy })).toBe(authorized);
    expect(shareHash(s)).not.toBe(authorized);
  });

  it("Claude reads only the authorized answer", async () => {
    await jump(11);
    g().answer("securitiesToRetain", { securities: [] });
    const sending = g().sendShare("your answer to Claude's question");
    await vi.advanceTimersByTimeAsync(300);
    g().answer("securitiesToRetain", { securities: THREE });
    await settle(sending);
    await ask();
    expect(g().claude.phase).toBe("proposal");
    expect(g().proposal.weights).toBe("76 / 21 / 3");
  });
});

describe("2: confirming an answer that is already recorded", () => {
  it("confirming USD 15,000 advances the conversation without an artificial change", async () => {
    const q = await currencyQuestion();
    expect(liquidity(g().ws)).toMatchObject({ amount: 15_000, currency: "USD" });
    const before = g().server.revision;
    expect(await share("your answer to Claude's question", { answering: q.id })).toBe(true);
    const s = g();
    expect(s.server.revision).toBe(before + 1);
    expect(questionState(s)).toBe("answer_shared");
    expect(nextAction(s).label).toBe("Continue in Claude");
    await ask();
    expect(g().claude.phase).toBe("proposal");
  });

  it("an accidental second submission of the same confirmation is not saved again", async () => {
    const q = await currencyQuestion();
    await share("your answer to Claude's question", { answering: q.id });
    const s = g();
    expect(await share("your answer to Claude's question", { answering: q.id })).toBe(false);
    expect(g().server.revision).toBe(s.server.revision);
    expect(g().timeline.length).toBe(s.timeline.length);
  });

  it("a confirmation whose acknowledgment is lost is saved once when retried", async () => {
    const q = await currencyQuestion();
    const before = g().server.revision;
    g().setSim({ dropAck: true });
    expect(await share("your answer to Claude's question", { answering: q.id })).toBe(false);
    expect(g().server.revision).toBe(before + 1);
    expect(await share("your answer to Claude's question", { answering: q.id })).toBe(true);
    expect(g().server.revision).toBe(before + 1);
    expect(g().timeline.at(-1)!.kind).toBe("deduplicated");
    expect(questionState(g())).toBe("answer_shared");
  });
});

describe("3: what Claude received versus what the advisor changed since", () => {
  it("EUR shared, then changed to USD: never shown as shared; one action shares the change", async () => {
    const q = await currencyQuestion();
    g().setWithdrawalCurrency("EUR");
    expect(await share("your answer to Claude's question", { answering: q.id })).toBe(true);
    g().setWithdrawalCurrency("USD");
    let s = g();
    // "Answer shared" is shown only while the current answer is the one Claude received.
    if (questionState(s) === "answer_shared") expect(liquidity(s.ws)).toEqual(liquidity(s.server.ws!));
    expect(questionState(s)).toBe("answer_changed");
    expect(liquidity(s.server.ws!)?.currency).toBe("EUR");
    expect(nextAction(s)).toEqual({ label: "Share the change with Claude", stage: "proposal", anchor: "question" });
    expect(await share("your change")).toBe(true);
    s = g();
    expect(questionState(s)).toBe("answer_shared");
    expect(liquidity(s.server.ws!)?.currency).toBe("USD");
    expect(nextAction(s).label).toBe("Continue in Claude");
  });
});

describe("4: no duplicate actions or dead ends after a change since approval", () => {
  it("once the change is shared, Continue in Claude has one place: the change card", async () => {
    await jump(18);
    g().answer("liquidity", { need: "planned", amount: 150_000, currency: "USD", timing: "within_1_year" });
    expect(await share("the changed facts")).toBe(true);
    expect((derive as unknown as { continueAt: (s: ProtoState) => string | null }).continueAt(g())).toBe("changed");
  });

  it("a question Claude asks about the change is answered on the proposal stage, then the proposal is revised", async () => {
    await jump(18);
    g().setSim({ askCurrency: true });
    g().answer("liquidity", { need: "planned", amount: 150_000, currency: "USD", timing: "within_1_year" });
    expect(await share("the changed facts")).toBe(true);
    await ask();
    let s = g();
    expect(s.claude.phase).toBe("question");
    expect(nextAction(s)).toEqual({ label: "Answer Claude's question", stage: "proposal", anchor: "question" });
    expect(await share("your answer to Claude's question", { answering: s.claude.question!.id })).toBe(true);
    s = g();
    expect(questionState(s)).toBe("answer_shared");
    expect(nextAction(s)).toEqual({ label: "Continue in Claude", stage: "proposal", anchor: "question" });
    await ask();
    s = g();
    expect(s.claude.phase).toBe("proposal");
    expect(s.proposal.weights).toBe("76 / 18 / 6");
    expect(proposalStale(s)).toBe(false);
  });

  it("an incomplete changed brief names what is missing and points to its field", async () => {
    await jump(18);
    g().answer("liquidity", { need: "planned", amount: 150_000, timing: "within_1_year" });
    const s = g();
    expect(proposalStale(s)).toBe(true);
    expect(nextAction(s)).toEqual({ label: "Resolve 1 item before sharing the change", stage: "proposal", anchor: "changed" });
    expect(await share("the changed facts")).toBe(false);
    g().setWithdrawalCurrency("USD");
    expect(nextAction(g()).label).toBe("Review what changed");
  });
});

describe("5: an approved version's advisor record keeps its own sharing history", () => {
  it("later updates don't change version 1's record", async () => {
    await jump(18);
    const v1 = latestVersion(g()) as ReturnType<typeof latestVersion> & { sharing?: { updates: number; decidedFrom: number | null; events: { text: string }[] } };
    expect(v1.sharing).toMatchObject({ updates: 2, decidedFrom: 2 });
    const captured = JSON.stringify(v1.sharing);
    g().answer("liquidity", { need: "planned", amount: 150_000, currency: "USD", timing: "within_1_year" });
    await share("the changed facts");
    await ask();
    g().approve();
    g().approveVersion();
    await settle(g().generate());
    const [first, second] = g().versions as (typeof v1)[];
    expect(JSON.stringify(first.sharing)).toBe(captured);
    expect(second.sharing).toMatchObject({ updates: 3, decidedFrom: 3 });
  });
});
