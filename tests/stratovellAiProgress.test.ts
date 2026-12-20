import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { approveAndShow } from "./support/allocationFixture";
import { completeRequiredDiscovery } from "./support/requiredDiscovery";

// Codex's review of 8136cd5 (#125), findings 2 and 3, through the real store: the main action on Stratovell AI reads only
// the alternative open here, and "issued" only from what a final PDF's approved version holds. Synthetic data only.

const storage = vi.hoisted(() => {
  const data = new Map<string, string>();
  const s = {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
  (globalThis as { window?: unknown }).window = { localStorage: s };
  return s;
});

const NOW = new Date("2026-12-02T12:00:00Z");
const ACC = "acc_uma_story";
const C = "sleeve_acc_uma_story_str_etf_c_r1";

async function load() {
  return {
    ...(await import("@/store/useStore")),
    ...(await import("@/engines/strategyProposals")),
    ...(await import("@/engines/normalizationEngine")),
    ...(await import("@/data/umaStory")),
    ...(await import("@/components/copilot/proposalStep")),
    ...(await import("@/engines/approvedSnapshot")),
    ...(await import("@/engines/deliverState")),
    ...(await import("@/engines/proposalStatus")),
  };
}
type M = Awaited<ReturnType<typeof load>>;
const store = (m: M) => m.useAtlasStore.getState();
const at = (iso: string) => vi.setSystemTime(new Date(iso));

beforeEach(() => {
  vi.resetModules();
  storage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

/** The managed-account story, its actions returned through the connector, approved as version 1. */
function approvedConnectorWork(m: M) {
  store(m).startNewClient();
  m.useAtlasStore.setState({ client: { ...store(m).client, fullName: "Managed Story Household (synthetic)", proposalOutputCurrency: "USD" }, accounts: [m.UMA_ACCOUNT], holdings: [m.UMA_CASH], recommendations: [] });
  store(m).setDraftScope([ACC]);
  store(m).setAccountFunding(ACC, { cashHoldingId: "h_uma_cash", reserve: 5_000, reserveCurrency: "USD" });
  store(m).addSyntheticLibrary();
  store(m).pinModel({ id: "mdl_uma_core", revision: 1 });
  const s = store(m);
  const plan = m.sleevePlan({
    model: m.UMA_STRATEGY_MODEL,
    strategies: s.strategies,
    basis: m.accountBasis({ account: s.accounts.find((a) => a.id === ACC), holdings: m.normalizeHoldings(s.holdings, s.fxRates, "USD"), fx: { reportingCurrency: "USD", rates: s.fxRates } }),
  });
  const recs = m.sleevePurchases({ plan, accountId: ACC, ids: { group: "grp_story", rec: (sid) => `rec_story_${sid}` }, now: NOW.toISOString() });
  store(m).addDraftEdit(recs.map((r) => ({ ...r, origin: { kind: "connector" as const } })));
  approveAndShow(m, store(m).workingDraft.memberIds);
  store(m).recordSleeveReview(store(m).recommendations.find((r) => r.destination?.id === C)!.id, "No published minimum; reviewed with the sponsor's terms (synthetic).");
  completeRequiredDiscovery(() => store(m));
  const v = store(m).approveVersion("Version 1 (synthetic).");
  if (!v.ok) throw new Error(v.failing.join("; "));
  return v.snapshot;
}

let jobs = 0;
function issue(m: M, snapshotId: string) {
  store(m).recordPdfJob({ id: `job_${++jobs}`, proposalId: store(m).proposal.id, variant: "final", status: "succeeded", documentType: "client_proposal", startedAt: new Date().toISOString(), snapshotId });
}
// Task 9: the page's work facts come from the one proposal status's facts (as useNextAction derives them), not from a
// second reading of the PDF history; aiWorkFacts is removed. The rules these tests pin are unchanged.
const facts = (m: M) => {
  const s = store(m);
  const latest = m.latestVersionFacts(s.snapshots, s.pdfHistory, (v) => m.snapshotStatus(v, s, new Date()).kind === "matches");
  const p = m.proposalFactsOf({ share: null, inputRevision: "", waitingCopy: false, recommendations: s.recommendations, memberIds: s.workingDraft.memberIds, returnedIds: null, approvedNeedsReview: false, latest });
  const members = new Set(s.workingDraft.memberIds);
  return m.workFactsOf(p, s.recommendations.filter((r) => members.has(r.id) && !r.approvedByAdvisor && r.status !== "excluded").map((r) => r.id));
};
const share = { id: "grant_x", hasDraft: true, changed: false, expiresAt: "2026-12-03T12:00:00.000Z" };
const step = (m: M) => m.proposalStep(null, { connector: true, share, work: facts(m) }).key;

describe("Stratovell AI's next step through the real store", () => {
  it("reprinting an older PDF doesn't issue a later approval; the correct current version does", async () => {
    const m = await load();
    const v1 = approvedConnectorWork(m);
    expect(facts(m)).toMatchObject({ pendingApproval: 0, toIssue: true, issued: false });
    at("2026-12-02T12:05:00Z");
    issue(m, v1.id);
    expect(facts(m)).toMatchObject({ toIssue: false, issued: true });
    expect(step(m)).toBe("stop_sharing");

    // A connector action is changed and approved again after version 1 (a new approval that version 1 doesn't hold).
    const changed = store(m).workingDraft.memberIds.map((id) => store(m).recommendations.find((r) => r.id === id)!).find((r) => r.destination?.id !== C)!;
    at("2026-12-02T12:10:00Z");
    store(m).upsertRecommendation({ ...changed, approvedByAdvisor: false, status: "draft", includeInPdf: false });
    expect(step(m)).toBe("approve");
    at("2026-12-02T12:15:00Z");
    approveAndShow(m, [changed.id]);
    expect(step(m)).toBe("issue");
    // Reprinting version 1 afterwards (the newest PDF) still leaves it to issue: Stop sharing isn't offered yet.
    at("2026-12-02T12:20:00Z");
    issue(m, v1.id);
    expect(facts(m)).toMatchObject({ toIssue: true, issued: false });
    expect(step(m)).toBe("issue");

    // Approving version 2 and issuing it does.
    at("2026-12-02T12:25:00Z");
    const v2 = store(m).approveVersion("Version 2 (synthetic).");
    if (!v2.ok) throw new Error(v2.failing.join("; "));
    issue(m, v2.snapshot.id);
    expect(facts(m)).toMatchObject({ pendingApproval: 0, toIssue: false, issued: true });
    expect(step(m)).toBe("stop_sharing");
  });

  it("switching alternatives: each one's own pending work and PDFs decide its step", async () => {
    const m = await load();
    const v1 = approvedConnectorWork(m);
    issue(m, v1.id);
    const a = store(m).workingDraft.id;
    expect(step(m)).toBe("stop_sharing");

    // Alternative B: a copy whose connector actions wait for approval. A's issued PDF doesn't count for B.
    store(m).duplicateDraft("Alternative B (synthetic)");
    const b = store(m).workingDraft;
    expect(b.id).not.toBe(a);
    const pendingB = facts(m);
    expect(pendingB.pendingApproval).toBe(b.memberIds.length);
    expect(pendingB.pendingIds).toEqual(b.memberIds);
    expect(m.proposalStep(null, { connector: true, share, work: pendingB })).toMatchObject({ key: "approve", href: `/engagement/proposal?step=review&view=draft&focus=${b.memberIds.join(",")}` });

    // Back on A, B's pending actions don't change A's step (Codex's case: they aren't among A's members).
    store(m).setActiveDraft(a);
    expect(store(m).workingDraft.memberIds.some((id) => b.memberIds.includes(id))).toBe(false);
    expect(facts(m)).toMatchObject({ pendingApproval: 0, issued: true });
    expect(step(m)).toBe("stop_sharing");

    // On B, approving its actions leaves them to issue: A's version 1 PDF is a different alternative's.
    store(m).setActiveDraft(b.id);
    approveAndShow(m, b.memberIds);
    expect(facts(m)).toMatchObject({ pendingApproval: 0, toIssue: true, issued: false });
    expect(step(m)).toBe("issue");
  });

  it("work just added from Stratovell AI joins the open alternative and waits for approval after Add changed the inputs", async () => {
    const m = await load();
    const v1 = approvedConnectorWork(m);
    issue(m, v1.id);
    const template = store(m).recommendations.find((r) => r.destination?.id !== C)!;
    store(m).addDraftEdit({ ...template, id: "rec_added_here", origin: { kind: "connector" }, approvedByAdvisor: false, status: "needs_review", includeInPdf: false });
    expect(store(m).workingDraft.memberIds).toContain("rec_added_here");
    expect(facts(m)).toMatchObject({ pendingApproval: 1, pendingIds: ["rec_added_here"] });
    expect(m.proposalStep(null, { connector: true, share: { ...share, changed: true }, work: facts(m) })).toMatchObject({ key: "approve", href: "/engagement/proposal?step=review&view=draft&focus=rec_added_here" });
  });
});
