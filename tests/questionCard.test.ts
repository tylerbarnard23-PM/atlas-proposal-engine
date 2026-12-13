import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load, store, textOf, type M } from "./support/allocationFixture";
import { AAPL, NVDA, OKAFOR_ACC, okafor } from "./support/okaforFixture";

// Task 6: Claude's question answered on the proposal screen, in the fields Stratovell already uses, and shared from the
// same card. Pure parts (which fields a question needs, the card's state, what was recorded) and the card as rendered.
// Interaction is covered by the browser acceptance run. Fictional data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

const T0 = new Date("2026-12-12T16:00:00Z");
let m: M;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  m = await load();
});
afterEach(() => vi.useRealTimers());

describe("which recorded fields a question needs", () => {
  it("the fields Claude names come first, deduplicated, in the card's order", async () => {
    const { questionFields } = await import("@/copilot/questionFields");
    expect(questionFields({ text: "Anything at all?", fields: ["cost_basis", "liquidity", "cost_basis"] })).toEqual(["liquidity", "cost_basis"]);
  });

  it("without them, the wording: withdrawals, tax facts, investments to keep or avoid, objectives", async () => {
    const { questionFields } = await import("@/copilot/questionFields");
    expect(questionFields({ text: "What currency is the planned withdrawal of 150,000 in?" })).toEqual(["liquidity"]);
    expect(questionFields({ text: "Is Account 1 taxable or tax-deferred, and roughly what is the cost basis (or unrealized gain) on Holdings 1–4?" })).toEqual(["account_tax_treatment", "cost_basis"]);
    expect(questionFields({ text: "Should any of the four holdings be kept whatever the mix?" })).toEqual(["securitiesToRetain"]);
    expect(questionFields({ text: "Are there investments the client won't hold?" })).toEqual(["restrictedInvestments"]);
    expect(questionFields({ text: "Which objective comes first: growth or preservation?" })).toEqual(["objectives"]);
    expect(questionFields({ text: "When do they need the money, and how much?" })).toEqual(["liquidity"]);
    // Nothing recognisable: no editor is guessed; the card links to Client objectives.
    expect(questionFields({ text: "How did the client feel about last year's meeting?" })).toEqual([]);
    // "Taxable income" is not an account's tax treatment (#126's rule, kept).
    expect(questionFields({ text: "Would a sale create taxable income this year?" })).toEqual([]);
  });

  it("only tax treatment and cost basis can be answered Unknown", async () => {
    const { unknownAllowed } = await import("@/copilot/questionFields");
    expect(unknownAllowed("account_tax_treatment")).toBe(true);
    expect(unknownAllowed("cost_basis")).toBe(true);
    for (const f of ["liquidity", "securitiesToRetain", "objectives", "restrictedInvestments", "otherConstraints"] as const) expect(unknownAllowed(f), f).toBe(false);
  });
});

describe("an answer on the card is the advisor's reviewed answer, in the one canonical record", () => {
  it("answerReviewed records the answer and reviews that question only", async () => {
    okafor(m);
    const { questionStatus } = await import("@/engines/clientDiscovery");
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    expect(questionStatus(store(m).client, "timeHorizon")).toBe("review_stale");
    store(m).answerReviewed("liquidity", { need: "planned", amount: 150_000, currency: "USD", timing: "within_1_year" });
    expect(questionStatus(store(m).client, "liquidity")).toBe("reviewed");
    expect(store(m).client.discovery!.answers.liquidity!.review!.reviewedAt).toBe(T0.toISOString());
    // Another edit stays the advisor's to review: nothing else is reviewed for them.
    expect(questionStatus(store(m).client, "timeHorizon")).toBe("review_stale");
  });

  it("confirming a recorded answer reviews it without changing it", async () => {
    okafor(m, (s) => s.setDiscoveryAnswer("securitiesToRetain", { securities: [] }));
    store(m).setDiscoveryAnswer("securitiesToRetain", { securities: ["Apple Inc."] });
    const recordedAt = store(m).client.discovery!.answers.securitiesToRetain!;
    const { questionStatus, answerValue } = await import("@/engines/clientDiscovery");
    store(m).reviewDiscoveryAnswers(["securitiesToRetain"]);
    expect(questionStatus(store(m).client, "securitiesToRetain")).toBe("reviewed");
    expect(answerValue(store(m).client, "securitiesToRetain")).toEqual({ securities: ["Apple Inc."] });
    // The answer's own record is unchanged; only the review is added.
    expect({ ...store(m).client.discovery!.answers.securitiesToRetain!, review: undefined }).toEqual({ ...recordedAt, review: undefined });
  });
});

describe("the card's state, from the share's confirmed status and the revision Claude asked about", () => {
  const status = (state: string, revision = 1) => ({ state, revision, headline: "", notice: null, action: null }) as never;
  it("open until an update after the question is saved; then what that update's receipt shows", async () => {
    const { questionCardState } = await import("@/components/engagement/questionCardState");
    const has = (changed = false, retrieved = false) => ({ kind: "has" as const, changed, retrieved });
    // Answering changes the engagement: still open (the answer isn't shared yet), never "changed since sharing".
    expect(questionCardState(status("changed", 1), 1, has())).toBe("open");
    expect(questionCardState(status("returned", 1), 1, has())).toBe("open");
    expect(questionCardState(status("sending", 1), 1, has())).toBe("sending");
    expect(questionCardState(status("failed", 1), 1, has())).toBe("failed");
    expect(questionCardState(status("saved", 2), 1, has())).toBe("saved");
    expect(questionCardState(status("retrieved", 2), 1, has(false, true))).toBe("retrieved");
    expect(questionCardState(status("changed", 2), 1, has(true))).toBe("changed");
    // Something else changed since, but not the answer: the answer was still shared.
    expect(questionCardState(status("changed", 2), 1, has(false))).toBe("saved");
    // A newer proposal replaces the card on the page; until it does, the answer reads as retrieved.
    expect(questionCardState(status("returned", 2), 1, has(false, true))).toBe("retrieved");
    expect(questionCardState(status("unchecked", 2), 1, has())).toBe("unchecked");
    expect(questionCardState(status("expired", 2), 1, has())).toBe("ended");
  });
});

describe("what is on record for the question's fields", () => {
  it("the withdrawal, account tax treatment and cost basis, as Stratovell records them", async () => {
    okafor(m, (s) => s.setDiscoveryAnswer("liquidity", { need: "planned", amount: 150_000, timing: "within_1_year" }));
    const { answerSummary } = await import("@/components/engagement/questionCardState");
    // The rows as the card reads them, from the store each time.
    const rows = () => ({ accounts: store(m).accounts.filter((a) => a.id === OKAFOR_ACC), holdings: store(m).holdings.filter((h) => h.id === AAPL || h.id === NVDA) });
    const before = answerSummary(store(m), ["liquidity", "account_tax_treatment", "cost_basis"], rows());
    expect(before).toEqual([
      { field: "liquidity", label: "Liquidity needs", value: expect.stringMatching(/150,000/) },
      { field: "account_tax_treatment", label: "Okafor Joint Brokerage", value: "Not recorded" },
      { field: "cost_basis", label: "Apple Inc.", value: "Not recorded" },
      { field: "cost_basis", label: "NVIDIA Corporation", value: "Not recorded" },
    ]);
    store(m).answerReviewed("liquidity", { need: "planned", amount: 150_000, currency: "USD", timing: "within_1_year" });
    store(m).recordAccountTaxTreatment(OKAFOR_ACC, "unknown");
    store(m).recordHoldingCostBasis(AAPL, 312_500);
    const after = answerSummary(store(m), ["liquidity", "account_tax_treatment", "cost_basis"], rows());
    expect(after.map((x) => x.value)).toEqual([expect.stringMatching(/USD 150,000/), "Unknown", "USD 312,500.00", "Not recorded"]);
  });
});

describe("the card as rendered", () => {
  const view = (revision = 1) =>
    ({ id: "grant_x", revision, engagement: { inputRevision: "rev-shared", shareSalt: "s", clientId: "c", alternativeId: "a" }, hasDraft: true, expiresAt: "2026-12-13T16:00:00Z", createdAt: T0.toISOString(), timeline: [] }) as never;
  async function card(question: Record<string, unknown>, share: object | null = { view: view(1), askedRevision: 1, grantHours: 24, refresh: () => {}, onEnded: () => {} }) {
    const { QuestionCard } = await import("@/components/engagement/QuestionCard");
    return renderToStaticMarkup(React.createElement(QuestionCard, { question: { decides: "How much cash to hold.", ...question } as never, scopeAccountIds: [OKAFOR_ACC], share: share as never }));
  }

  it("a withdrawal without its currency: the question, the withdrawal fields, the required item inline, Share disabled", async () => {
    okafor(m, (s) => s.setDiscoveryAnswer("liquidity", { need: "planned", amount: 150_000, timing: "within_1_year" }));
    const html = await card({ text: "What currency is the planned withdrawal of 150,000 in?", fields: ["liquidity"] });
    const text = textOf(html);
    expect(html).toMatch(/data-testid="question-card"[^>]*data-state="open"/);
    expect(text).toContain("Additional information required");
    expect(text).toContain("Claude asked about update 1");
    expect(text).toContain("What currency is the planned withdrawal of 150,000 in?");
    expect(html).toContain('id="qc-liquidity-currency"');
    expect(html).toMatch(/data-testid="check-w_ccy"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-testid="question-share"|<button[^>]*data-testid="question-share"[^>]*disabled=""/);
    expect(text).toContain("Share answer with Claude");
    // No Unknown for a withdrawal, and the details stay on demand.
    expect(html).not.toContain('data-testid="answer-unknown"');
    expect(html).toMatch(/<details[^>]*data-testid="question-preview"/);
    // One primary action on the card.
    expect(html.match(/data-testid="question-share"/g)).toHaveLength(1);
  });

  it("a reviewed answer isn't summarized above its own field: no second, contradictory 'Reviewed' line", async () => {
    okafor(m, (s) => s.answerReviewed("liquidity", { need: "planned", amount: 150_000, timing: "within_1_year" }));
    const html = await card({ text: "What currency is the planned withdrawal of 150,000 in?", fields: ["liquidity"] });
    expect(html).not.toContain('data-testid="answer-on-record"');
    expect(html).toMatch(/data-testid="check-w_ccy"/);
  });

  it("a known fact needs only confirming: what is on record, with Confirm, and nothing to type", async () => {
    okafor(m);
    store(m).setDiscoveryAnswer("securitiesToRetain", { securities: ["Apple Inc."] });
    const html = await card({ text: "Should any holdings be kept whatever the mix?", fields: ["securitiesToRetain"] });
    const text = textOf(html);
    expect(text).toContain("On record now");
    expect(text).toContain("Apple Inc.");
    expect(html).toContain('data-testid="answer-confirm"');
  });

  it("tax treatment offers Unknown; an ambiguous holding withholds every edit and the share", async () => {
    okafor(m);
    const tax = await card({ text: "Is Account 1 taxable?", fields: ["account_tax_treatment"], about: { accountIds: [OKAFOR_ACC], holdingIds: [] } });
    expect(tax).toMatch(/<option value="unknown">Unknown<\/option>/);
    const unclear = await card({ text: "What is the cost basis of Vanguard?", fields: ["cost_basis"], about: { accountIds: [], holdingIds: [], unresolved: [{ written: "Vanguard", missing: [] }] } });
    expect(unclear).toMatch(/data-state="unclear"/);
    expect(unclear).not.toContain('data-testid="question-share"');
    expect(unclear).not.toContain('data-testid="answer-holding-input"');
    expect(textOf(unclear)).toMatch(/Return to the same Claude conversation and ask/);
  });

  it("shared at a later update this browser has no receipt for: it can't confirm the answer was shared, and offers Share", async () => {
    okafor(m);
    const { useAtlasStore } = await import("@/store/useStore");
    const { buildShare } = await import("@/components/connector/shareBuild");
    const rev = buildShare(useAtlasStore.getState(), "s", false).engagement.inputRevision;
    const v = { ...(view(2) as object), hasDraft: false, sharedAt: T0.toISOString(), engagement: { inputRevision: rev, shareSalt: "s", clientId: "c", alternativeId: "a" } };
    const html = await card({ text: "Should any holdings be kept whatever the mix?", fields: ["securitiesToRetain"] }, { view: v, askedRevision: 1, grantHours: 24, refresh: () => {}, onEnded: () => {} });
    // The review of 47512c3: a later revision alone doesn't show the answer was in it (Answer shared and Continue in
    // Claude come only from that revision's receipt: questionReceipt.test.ts and the acceptance run).
    expect(html).toMatch(/data-state="unconfirmed"/);
    expect(textOf(html)).not.toContain("Answer shared");
    expect(textOf(html)).toContain("Update 2 was saved after Claude asked, but this browser has no record of what it contained");
    expect(html).toContain('data-testid="question-share"');
  });

  it("without a share (a run on this page): the answer fields and Prepare again, nothing about Claude", async () => {
    okafor(m, (s) => s.setDiscoveryAnswer("liquidity", { need: "planned", amount: 150_000, timing: "within_1_year" }));
    const html = await card({ text: "What currency is the planned withdrawal of 150,000 in?", fields: ["liquidity"] }, null);
    expect(html).not.toContain('data-testid="question-share"');
    expect(html).toContain('id="qc-liquidity-currency"');
  });
});

describe("the page's step while the card is on screen", () => {
  it("one action on the screen: the card's, with no second share control above it", async () => {
    const { afterResultStep } = await import("@/components/copilot/proposalStep");
    expect(afterResultStep({ question: { text: "What currency?", viaConnector: true, card: true } })).toMatchObject({ key: "answer", label: null, note: expect.stringMatching(/below/) });
    expect(afterResultStep({ question: { text: "What currency?", viaConnector: true, card: true, answered: true } })).toMatchObject({ key: "answer", label: null });
  });
});
