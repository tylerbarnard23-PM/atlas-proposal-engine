import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load, store, textOf, type M } from "./support/allocationFixture";
import { AAPL, OKAFOR_ACC, okafor } from "./support/okaforFixture";

// The review of 47512c3: the question card says an answer was shared only when the copy the server confirmed carries
// it. An unreviewed answer isn't ready (the share withholds it); a newer revision alone proves nothing; what Claude
// received is read from the acknowledged copy itself, and when this browser has no record of it the card says so.
// Fictional data only.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

const T0 = new Date("2026-12-12T16:00:00Z");
const SALT = "s";
let m: M;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  m = await load();
});
afterEach(() => vi.useRealTimers());

function memoryStorage(): Storage {
  const s = new Map<string, string>();
  return {
    get length() {
      return s.size;
    },
    clear: () => s.clear(),
    getItem: (k) => s.get(k) ?? null,
    key: (i) => [...s.keys()][i] ?? null,
    removeItem: (k) => void s.delete(k),
    setItem: (k, v) => void s.set(k, String(v)),
  };
}

async function built() {
  const { useAtlasStore } = await import("@/store/useStore");
  const { buildShare } = await import("@/components/connector/shareBuild");
  return buildShare(useAtlasStore.getState(), SALT, false);
}
const rows = async () => ({ accounts: store(m).accounts.filter((a) => a.id === OKAFOR_ACC), holdings: store(m).holdings.filter((h) => h.accountId === OKAFOR_ACC) });

describe("the card as rendered on 47512c3's defects", () => {
  const view = (revision: number, inputRevision: string) =>
    ({ id: "grant_x", revision, engagement: { inputRevision, shareSalt: SALT, clientId: "c", alternativeId: "a" }, hasDraft: false, sharedAt: T0.toISOString(), contentHash: "hash-2", expiresAt: "2026-12-13T16:00:00Z", createdAt: T0.toISOString(), timeline: [] }) as never;
  async function card(fields: string[], v: unknown, askedRevision: number) {
    const { QuestionCard } = await import("@/components/engagement/QuestionCard");
    return renderToStaticMarkup(
      React.createElement(QuestionCard, {
        question: { text: "Should any holdings be kept whatever the mix?", decides: "Which positions can be sold.", fields } as never,
        scopeAccountIds: [OKAFOR_ACC],
        share: { view: v, askedRevision, grantHours: 24, refresh: () => {}, onEnded: () => {} } as never,
      })
    );
  }
  const consentDisabled = (html: string) => /<input[^>]*disabled=""[^>]*data-testid="question-consent"|<input[^>]*data-testid="question-consent"[^>]*disabled=""/.test(html);

  it("finding 1: a recorded but unreviewed answer (not a material question) isn't ready: no tick, no Share", async () => {
    okafor(m);
    store(m).setDiscoveryAnswer("securitiesToRetain", { securities: ["Apple Inc."] });
    const b = await built();
    // The share withholds it: Claude would not receive it.
    expect(b.inputs.client.discovery?.securitiesToRetain).toBeUndefined();
    const html = await card(["securitiesToRetain"], view(1, b.engagement.inputRevision), 1);
    expect(consentDisabled(html)).toBe(true);
    expect(textOf(html)).toContain("Confirm the answer so Claude receives it.");
  });

  it("findings 2 and 3: a later update with no record of what it carried isn't Answer shared, and today's values aren't shown as received", async () => {
    okafor(m);
    const b = await built();
    const html = await card(["securitiesToRetain"], view(2, b.engagement.inputRevision), 1);
    const text = textOf(html);
    expect(text).not.toContain("Answer shared");
    expect(text).not.toContain("Your answer");
    expect(text).toContain("this browser has no record of what it contained");
  });
});

describe("answers read from a payload", () => {
  it("a brief answer counts only when the payload carries it reviewed; share labels read back as names", async () => {
    const { payloadParts, payloadAnswers, carriesAll } = await import("@/components/engagement/payloadAnswers");
    okafor(m);
    store(m).setDiscoveryAnswer("securitiesToRetain", { securities: ["Apple Inc."] });
    const unreviewed = payloadAnswers(payloadParts((await built()).inputs), SALT, ["securitiesToRetain"], await rows(), store(m));
    expect(unreviewed).toEqual([{ field: "securitiesToRetain", label: "Securities to retain", value: null }]);
    expect(carriesAll(unreviewed)).toBe(false);
    store(m).reviewDiscoveryAnswers(["securitiesToRetain"]);
    const reviewed = payloadAnswers(payloadParts((await built()).inputs), SALT, ["securitiesToRetain"], await rows(), store(m));
    expect(reviewed[0].value).toMatch(/Apple/);
    expect(reviewed[0].value).not.toMatch(/Holding \d/);
    expect(carriesAll(reviewed)).toBe(true);
  });

  it("tax treatment and cost basis from the payload's own account and holding, Unknown included", async () => {
    const { payloadParts, payloadAnswers } = await import("@/components/engagement/payloadAnswers");
    okafor(m);
    const before = payloadAnswers(payloadParts((await built()).inputs), SALT, ["account_tax_treatment"], await rows(), store(m));
    expect(before.map((a) => a.value)).toEqual([null]);
    store(m).recordAccountTaxTreatment(OKAFOR_ACC, "unknown");
    store(m).recordHoldingCostBasis(AAPL, 312_500);
    const r = await rows();
    const after = payloadAnswers(payloadParts((await built()).inputs), SALT, ["account_tax_treatment", "cost_basis"], { accounts: r.accounts, holdings: r.holdings.filter((h) => h.id === AAPL) }, store(m));
    expect(after.map((a) => a.value)).toEqual(["Unknown", "USD 312,500.00"]);
  });
});

describe("receipts: what the server acknowledged, kept per revision", () => {
  async function authorized() {
    const { authorizeShare } = await import("@/components/connector/shareStatus");
    return authorizeShare("grant_x", (await built()).body, 1);
  }

  it("a lost acknowledgement's retry returns the saved copy's hash, and that writes the receipt", async () => {
    const { outcomeOf } = await import("@/components/connector/shareStatus");
    const o = outcomeOf(200, { updated: true, duplicate: true, revision: 2, latestRevision: 2, contentHash: "hash-2" });
    expect(o).toMatchObject({ kind: "saved", revision: 2, contentHash: "hash-2" });
    const { receiptOf, recordReceipt, receiptFor } = await import("@/components/connector/shareReceipts");
    okafor(m);
    const r = receiptOf(await authorized(), o as never);
    expect(r).toMatchObject({ shareId: "grant_x", revision: 2, contentHash: "hash-2", salt: SALT });
    const storage = memoryStorage();
    recordReceipt(storage, r!);
    expect(receiptFor(storage, "grant_x", 2, "hash-2")?.revision).toBe(2);
  });

  it("a receipt counts only for its own revision and the hash the server lists for it", async () => {
    const { receiptOf, recordReceipt, receiptFor } = await import("@/components/connector/shareReceipts");
    okafor(m);
    const storage = memoryStorage();
    recordReceipt(storage, receiptOf(await authorized(), { kind: "saved", revision: 2, latestRevision: 2, contentHash: "hash-2" } as never)!);
    expect(receiptFor(storage, "grant_x", 2, "another-hash")).toBeNull();
    expect(receiptFor(storage, "grant_x", 3, "hash-2")).toBeNull();
    expect(receiptFor(storage, "grant_x", 2, null)).toBeNull();
    // No hash in the acknowledgement (an older server): no receipt at all.
    expect(receiptOf(await authorized(), { kind: "saved", revision: 2, latestRevision: 2 } as never)).toBeNull();
  });

  it("another tab reads the receipt from the same storage; stopping the share removes it; five revisions at most", async () => {
    const { receiptOf, recordReceipt, receiptFor, clearReceipts } = await import("@/components/connector/shareReceipts");
    okafor(m);
    const shared = memoryStorage();
    const copy = await authorized();
    for (let n = 2; n <= 8; n++) recordReceipt(shared, receiptOf(copy, { kind: "saved", revision: n, latestRevision: n, contentHash: `hash-${n}` } as never)!);
    expect(receiptFor(shared, "grant_x", 8, "hash-8")).not.toBeNull();
    expect(receiptFor(shared, "grant_x", 3, "hash-3")).toBeNull();
    const { endShare } = await import("@/components/connector/shareStatus");
    await endShare({ storage: shared, session: memoryStorage() }, "grant_x");
    expect(receiptFor(shared, "grant_x", 8, "hash-8")).toBeNull();
    clearReceipts(shared, "grant_x");
  });
});

describe("the card's state from the confirmed revision and its receipt", () => {
  const status = (state: string, revision: number) => ({ state, revision, headline: "", notice: "" }) as never;
  it("a newer revision alone: can't confirm; a receipt without the answer: not included; with it: shared, or changed since", async () => {
    const { questionCardState } = await import("@/components/engagement/questionCardState");
    expect(questionCardState(status("saved", 1), 1, { kind: "none" })).toBe("open");
    expect(questionCardState(status("saved", 2), 1, { kind: "none" })).toBe("unconfirmed");
    expect(questionCardState(status("retrieved", 2), 1, { kind: "lacks" })).toBe("not_included");
    expect(questionCardState(status("changed", 2), 1, { kind: "has", changed: false, retrieved: true })).toBe("retrieved");
    expect(questionCardState(status("saved", 2), 1, { kind: "has", changed: false, retrieved: false })).toBe("saved");
    expect(questionCardState(status("changed", 2), 1, { kind: "has", changed: true, retrieved: true })).toBe("changed");
    expect(questionCardState(status("failed", 2), 1, { kind: "has", changed: true, retrieved: true })).toBe("failed");
  });
});

describe("whether a later revision answers the question (an unrelated update doesn't)", () => {
  const ans = (value: string | null) => [{ field: "securitiesToRetain" as const, label: "Securities to retain", value }];
  const r = (revision: number, value: string | null, answers?: number) => ({ revision, got: ans(value), ...(answers ? { answers } : {}) });
  const ev = async (receipts: ReturnType<typeof r>[], revision: number, now = ans("Apple Inc.")) => {
    const { answerEvidence } = await import("@/components/engagement/questionCardState");
    return answerEvidence({ fields: ["securitiesToRetain"], askedRevision: 1, revision, receipts, now, retrieved: false }).kind;
  };
  it("no receipt for the confirmed revision: none; one without the answer: lacks", async () => {
    expect(await ev([r(1, "None")], 2)).toBe("none");
    expect(await ev([r(1, "None"), r(2, null)], 2)).toBe("lacks");
  });
  it("an unrelated update carrying the answer Claude already had, not shared from the card: same", async () => {
    expect(await ev([r(1, "None"), r(2, "None")], 2, ans("None"))).toBe("same");
  });
  it("shared from the card (sharing there confirms an unchanged answer), or changed since the question: has", async () => {
    expect(await ev([r(1, "None"), r(2, "None", 1)], 2, ans("None"))).toBe("has");
    expect(await ev([r(1, "None"), r(2, "Apple Inc.")], 2)).toBe("has");
    // An unrelated update after the answer keeps it answered: revision 2 answered, and 3 carries the same answer.
    expect(await ev([r(1, "None"), r(2, "None", 1), r(3, "None")], 3, ans("None"))).toBe("has");
    // The answer changed again after the card's share: what revision 3 carries isn't what was confirmed, and isn't new.
    expect(await ev([r(1, "None"), r(2, "Apple Inc.", 1), r(3, "None")], 3, ans("None"))).toBe("same");
  });
  it("no record of what Claude had when it asked, and not shared from the card: unproven", async () => {
    expect(await ev([r(2, "Apple Inc.")], 2)).toBe("unproven");
    expect(await ev([r(2, "Apple Inc.", 1)], 2)).toBe("has");
  });
  it("a planned withdrawal still missing its currency isn't an answer", async () => {
    const { payloadParts, payloadAnswers } = await import("@/components/engagement/payloadAnswers");
    okafor(m, (st) => st.setDiscoveryAnswer("liquidity", { need: "planned", amount: 150_000, timing: "within_1_year" }));
    store(m).reviewDiscoveryAnswers(["liquidity"]);
    const a = payloadAnswers(payloadParts((await built()).inputs), SALT, ["liquidity"], await rows(), store(m));
    expect(a[0].value).toBeNull();
  });
});
