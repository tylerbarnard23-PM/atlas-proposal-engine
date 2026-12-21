import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

// Codex P2 on #178: a review must confirm what the advisor was shown (the rendered answer plus their own pending list
// edit), never content adopted from another tab while the review was being committed. Each "tab" is a fresh module
// instance of the real store sharing one localStorage, as browser tabs on one origin do. No storage events fire here,
// so another tab's save is adopted only when this tab next acts (freshBeforeActions), which is the finding's case.
// Fictional data only.

const ls = vi.hoisted(() => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
});
function session() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => (data.has(k) ? data.get(k)! : null), setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}
let shared = session();

async function tab() {
  const win = Object.assign(new EventTarget(), { localStorage: ls, sessionStorage: shared, location: { search: "", href: "http://localhost/", pathname: "/", hash: "" }, history: { pushState() {}, replaceState() {} } });
  (globalThis as { window?: unknown }).window = win;
  vi.resetModules();
  return {
    ...(await import("@/store/useStore")),
    ...(await import("@/engines/clientDiscovery")),
    ...(await import("@/engines/complianceEngine")),
    ...(await import("@/components/profile/discoveryGuidance")),
  };
}
type T = Awaited<ReturnType<typeof tab>>;
const st = (t: T) => t.useAtlasStore.getState();
const status = (t: T, q: Parameters<T["questionStatus"]>[1]) => t.questionStatus(st(t).client, q);
/** Each listed answer's fingerprint as displayed (no pending edits), with the engine's existing answerHash. */
const shownOf = (t: T, qs: readonly Parameters<T["questionStatus"]>[1][]) => Object.fromEntries(qs.map((q) => [q, t.answerHash(st(t).client, q)]));

/** Every required question answered as the advisor would; nothing reviewed. */
function answerRequired(t: T) {
  const s = st(t);
  s.setDiscoveryAnswer("objectives", { primary: "grow_wealth", secondary: [] });
  s.setDiscoveryAnswer("timeHorizon", { years: 15 });
  s.setDiscoveryAnswer("liquidity", { need: "none" });
  s.setDiscoveryAnswer("income", { need: "none" });
  s.setDiscoveryAnswer("lossWillingness", { level: "moderate" });
  s.setDiscoveryClarification("lossWillingness", "Would accept a fall of 10 to 20% (synthetic).");
  s.setDiscoveryAnswer("lossAbility", { level: "moderate" });
  s.setDiscoveryClarification("lossAbility", "15-year horizon, no withdrawals (synthetic).");
  s.setDiscoveryAnswer("behaviour", { declineResponse: "wait", feeling: "balance", tolerableFall: "10_20", pastDecline: "held" });
  s.setDiscoveryAnswer("riskAssessment", { level: "moderate", rationale: "Both assessments moderate; long horizon (synthetic)." });
  s.setDiscoveryAnswer("taxSensitivity", { level: "high" });
  s.setDiscoveryAnswer("securitiesToRetain", { securities: ["AAPL"] });
  s.setDiscoveryAnswer("restrictedInvestments", { securities: [] });
}

/** Two tabs on one workspace: A made the answers, B loaded them and shows them. */
async function twoTabs() {
  const a = await tab();
  st(a).startNewClient();
  answerRequired(a);
  const b = await tab();
  expect(st(b).client.id).toBe(st(a).client.id);
  return { a, b };
}

/** What Confirm & next does in tab B: the displayed answer, the advisor's pending list edit, then the field's commit. */
function guidedConfirmIn(b: T, q: Parameters<T["questionStatus"]>[1], displayed: ReturnType<typeof st>["client"], pending: Record<string, unknown> = {}) {
  return b.guidedConfirm({
    question: q,
    displayed,
    pending,
    commitPending: () => {
      for (const [k, v] of Object.entries(pending)) st(b).setDiscoveryAnswer(k as never, v as never);
    },
    confirm: (question, hash) => st(b).confirmDiscoveryAnswer(question, hash),
    current: () => st(b).client,
  });
}

beforeEach(() => {
  ls.clear();
  shared = session();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-21T12:00:00Z"));
});

describe("Confirm & next confirms what was displayed, with the advisor's own pending list edit", () => {
  it("another tab changes the clarification while this tab commits a list field: nothing is reviewed, the list is kept", async () => {
    const { a, b } = await twoTabs();
    const displayed = st(b).client;
    st(a).setDiscoveryClarification("securitiesToRetain", "Changed in the other tab (synthetic).");

    const r = guidedConfirmIn(b, "securitiesToRetain", displayed, { securitiesToRetain: { securities: ["AAPL", "MSFT"] } });

    expect(r.ok).toBe(false);
    expect(status(b, "securitiesToRetain")).not.toBe("reviewed");
    expect(b.answerValue(st(b).client, "securitiesToRetain")).toEqual({ securities: ["AAPL", "MSFT"] });
    expect(st(b).client.discovery?.answers.securitiesToRetain?.note).toBe("Changed in the other tab (synthetic).");
    expect(!r.ok && r.reason).toMatch(/clarification changed in another tab/i);
    expect(!r.ok && r.reason).toMatch(/Check it, then confirm again/);
  });

  it("after that refusal, confirming what is now displayed reviews it (one more press, only because something changed)", async () => {
    const { a, b } = await twoTabs();
    const displayed = st(b).client;
    st(a).setDiscoveryClarification("securitiesToRetain", "Changed in the other tab (synthetic).");
    expect(guidedConfirmIn(b, "securitiesToRetain", displayed, { securitiesToRetain: { securities: ["AAPL", "MSFT"] } }).ok).toBe(false);

    expect(guidedConfirmIn(b, "securitiesToRetain", st(b).client).ok).toBe(true);
    expect(status(b, "securitiesToRetain")).toBe("reviewed");
  });

  it("another tab changes a risk-assessment dependency: the assessment isn't reviewed, and the message names the answer", async () => {
    const { a, b } = await twoTabs();
    const displayed = st(b).client;
    st(a).setDiscoveryAnswer("lossWillingness", { level: "high" });

    const r = guidedConfirmIn(b, "riskAssessment", displayed);

    expect(r.ok).toBe(false);
    expect(status(b, "riskAssessment")).not.toBe("reviewed");
    expect(!r.ok && r.reason).toMatch(/Willingness to accept losses changed in another tab/);
  });

  it("an ordinary pending list edit is confirmed on the first press, with no second confirmation", async () => {
    const b = await tab();
    st(b).startNewClient();
    answerRequired(b);
    const r = guidedConfirmIn(b, "securitiesToRetain", st(b).client, { securitiesToRetain: { securities: ["AAPL", "NVDA"] } });
    expect(r).toEqual({ ok: true });
    expect(status(b, "securitiesToRetain")).toBe("reviewed");
    expect(b.answerValue(st(b).client, "securitiesToRetain")).toEqual({ securities: ["AAPL", "NVDA"] });
  });

  it("the displayed fingerprint applies the pending edit with the same rule the store uses", async () => {
    const b = await tab();
    st(b).startNewClient();
    answerRequired(b);
    const shown = b.displayedFingerprints(st(b).client, ["securitiesToRetain", "timeHorizon"], { securitiesToRetain: { securities: ["NVDA"] } });
    st(b).setDiscoveryAnswer("securitiesToRetain", { securities: ["NVDA"] });
    expect(shown.securitiesToRetain).toBe(b.answerHash(st(b).client, "securitiesToRetain"));
    expect(shown.timeHorizon).toBe(b.answerHash(st(b).client, "timeHorizon"));
  });
});

describe("Mark reviewed, Review section and Review all ready answers never verify newly adopted information", () => {
  it("individual: Mark reviewed on Securities to retain after another tab changed its clarification reviews nothing", async () => {
    const { a, b } = await twoTabs();
    const shown = shownOf(b, ["securitiesToRetain"]);
    st(a).setDiscoveryClarification("securitiesToRetain", "Changed in the other tab (synthetic).");
    const r = st(b).recordDiscoveryReview(shown);
    expect(status(b, "securitiesToRetain")).not.toBe("reviewed");
    expect(r.reviewed).toEqual([]);
    expect(r.changed).toEqual(["securitiesToRetain"]);
  });

  it("section: Review section on the risk section reviews the unchanged answers and not the one whose dependency changed", async () => {
    const { a, b } = await twoTabs();
    const ids = ["lossWillingness", "lossAbility", "behaviour", "riskAssessment"] as const;
    const shown = shownOf(b, ids);
    st(a).setDiscoveryAnswer("behaviour", { declineResponse: "sell_some", feeling: "balance", tolerableFall: "10_20", pastDecline: "held" });
    const r = st(b).recordDiscoveryReview(shown);
    expect(status(b, "riskAssessment")).not.toBe("reviewed");
    expect(r.changed.sort()).toEqual(["behaviour", "riskAssessment"]);
    expect(r.reviewed.sort()).toEqual(["lossAbility", "lossWillingness"]);
    expect(status(b, "riskAssessment")).not.toBe("reviewed");
    expect(status(b, "behaviour")).not.toBe("reviewed");
  });

  it("bulk: Review all ready answers reviews only what was displayed unchanged", async () => {
    const { a, b } = await twoTabs();
    const all = ["objectives", "timeHorizon", "liquidity", "income", "lossWillingness", "lossAbility", "behaviour", "riskAssessment", "taxSensitivity", "securitiesToRetain", "restrictedInvestments"] as const;
    const shown = shownOf(b, all);
    st(a).setDiscoveryAnswer("timeHorizon", { years: 3 });
    const r = st(b).recordDiscoveryReview(shown);
    expect(status(b, "timeHorizon")).toBe("recorded");
    expect(r.changed).toEqual(["timeHorizon"]);
    expect(r.reviewed).not.toContain("timeHorizon");
    expect(r.reviewed.length).toBe(all.length - 1);
    expect(status(b, "timeHorizon")).toBe("recorded");
  });

  it("with no other tab, the same calls review what was shown (no extra confirmation)", async () => {
    const b = await tab();
    st(b).startNewClient();
    answerRequired(b);
    const r = st(b).recordDiscoveryReview(shownOf(b, ["timeHorizon", "securitiesToRetain"]));
    expect(r).toEqual({ reviewed: ["timeHorizon", "securitiesToRetain"], changed: [] });
  });

  it("Share the update's fix, called with nothing, still reviews every answer on file", async () => {
    const b = await tab();
    st(b).startNewClient();
    answerRequired(b);
    st(b).recordDiscoveryReview();
    expect(status(b, "timeHorizon")).toBe("reviewed");
    expect(status(b, "riskAssessment")).toBe("reviewed");
  });
});

describe("recovery instructions name what changed", () => {
  it("names the answer, the clarification, the status or the supporting answer", async () => {
    const b = await tab();
    st(b).startNewClient();
    answerRequired(b);
    const before = st(b).client;
    st(b).setDiscoveryAnswer("timeHorizon", { years: 4 });
    expect(b.changedSinceShown(before, st(b).client, "timeHorizon")).toEqual(["the answer"]);
    st(b).setDiscoveryClarification("lossAbility", "Different note (synthetic).");
    expect(b.changedSinceShown(before, st(b).client, "lossAbility")).toEqual(["the clarification"]);
    expect(b.changedSinceShown(before, st(b).client, "riskAssessment")).toEqual(["Ability to absorb losses"]);
    st(b).setDiscoveryState("income", "unknown", "Client unsure (synthetic).");
    expect(b.changedSinceShown(before, st(b).client, "income")).toContain("its status");
    expect(b.changedMessage("riskAssessment", ["Ability to absorb losses"])).toBe(
      "Not confirmed: Ability to absorb losses changed in another tab after this was shown, and your assessment rests on it. Check it, then confirm again.",
    );
    expect(b.changedMessage("timeHorizon", ["the answer"], "review")).toBe("Not reviewed: the answer changed in another tab after this was shown. Check it, then review it again.");
  });
});

describe("every review control sends the displayed fingerprint", () => {
  const src = (p: string) => readFileSync(p, "utf8");
  it("no review control passes a bare list of questions or hashes the store after a commit", () => {
    const q = src("src/components/profile/DiscoveryQuestionnaire.tsx");
    const p = src("src/components/profile/discoveryPrimitives.tsx");
    expect(q).not.toMatch(/recordReview\(ids\)/);
    expect(p).not.toMatch(/review\(\[q\]\)/);
    expect(q).not.toMatch(/answerHash\(st\.client/);
    expect(q).toMatch(/guidedConfirm\(/);
  });
});
