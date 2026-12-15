import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import type { ShareView } from "@/server/connector/connector";
import { load, store, type M } from "./support/allocationFixture";
import { OKAFOR_HOLDINGS, okafor } from "./support/okaforFixture";
import { connect, gateHarness, list, propose, shareBody, call, type Harness } from "./support/connectorHarness";

// Task 5 (finding A, client side): one share control whose status comes only from what the server confirmed, an
// authorized copy that is exactly what is sent, and recovery from duplicate clicks, lost acknowledgments, reloads,
// stale tabs, failures and expired shares. Real connector handlers on PGlite; fictional Okafor data; no model call.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

const T0 = new Date("2026-12-12T16:28:00Z");
const S = () => import("@/components/connector/shareStatus");
const RETAINED = ["Apple Inc.", "NVIDIA Corporation", "Microsoft Corporation"];

/** An in-memory localStorage, shared by "tabs" of the same browser. */
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

/** A ShareView as `list` returns it, for the pure status cases. */
function view(over: Partial<ShareView> = {}): ShareView {
  return {
    id: "grant_okafor",
    clientName: "Claude",
    claude: true,
    engagement: { clientId: "c1", alternativeId: "a1", alternativeName: "Working draft", scopeAccountIds: [], inputRevision: "rev-A" },
    createdAt: "2026-12-12T16:00:00.000Z",
    expiresAt: "2026-12-13T16:00:00.000Z",
    hasDraft: false,
    revision: 2,
    revisionMode: "tracked",
    sharedAt: "2026-12-12T16:28:00.000Z",
    contentHash: "h",
    retrieved: null,
    decision: null,
    draftProvenance: null,
    timeline: [],
    ...over,
  };
}
const base = { known: true, ended: false, sending: null, pending: null, failure: null, inputRevision: "rev-A", seenRevision: 0 };

describe("the one share status, from the server's records only", () => {
  it("names each state with a short headline and one next action", async () => {
    const { shareStatus } = await S();
    const at = "2026-12-12T16:29:00.000Z";
    const cases: [Parameters<typeof shareStatus>[0], string, string, string | null][] = [
      [{ ...base, view: null, known: false }, "ready", "Ready to share", "connect"],
      [{ ...base, view: view() }, "saved", "Update 2 saved in Stratovell at 4:28 PM", "continue"],
      [{ ...base, view: view({ retrieved: { revision: 2, at } }) }, "retrieved", "Claude retrieved update 2 at 4:29 PM", "continue"],
      [{ ...base, view: view({ retrieved: { revision: 2, at }, hasDraft: true, decision: { revision: 2, at, verified: true, kind: "proposal" }, draftProvenance: "verified" }) }, "returned", "Proposal returned for update 2", "review"],
      // The review of 47512c3: a returned question is named as one; a decision saved before types were recorded, neutrally.
      [{ ...base, view: view({ retrieved: { revision: 2, at }, hasDraft: true, decision: { revision: 2, at, verified: true, kind: "question" }, draftProvenance: "verified" }) }, "returned", "Question returned for update 2", "review"],
      [{ ...base, view: view({ retrieved: { revision: 2, at }, hasDraft: true, decision: { revision: 2, at, verified: true }, draftProvenance: "verified" }) }, "returned", "Claude responded to update 2", "review"],
      // A draft for an earlier update isn't Claude's response to this one: the status is the current update's.
      [{ ...base, view: view({ retrieved: { revision: 2, at }, hasDraft: true, decision: null, draftProvenance: "verified" }) }, "retrieved", "Claude retrieved update 2 at 4:29 PM", "continue"],
      [{ ...base, view: view(), inputRevision: "rev-B" }, "changed", "Changes not yet shared", "share"],
      [{ ...base, view: null, ended: true }, "expired", "Sharing stopped or expired", "reconnect"],
      [{ ...base, view: null, known: true }, "expired", "Sharing stopped or expired", "reconnect"],
    ];
    for (const [input, state, headline, action] of cases) {
      const s = shareStatus(input);
      expect([s.state, s.headline, s.action?.kind ?? null]).toEqual([state, headline, action]);
      expect(s.headline.split(/\s+/).length).toBeLessThanOrEqual(25);
    }
  });

  it("an earlier read doesn't count as reading the latest update", async () => {
    const { shareStatus } = await S();
    expect(shareStatus({ ...base, view: view({ retrieved: { revision: 1, at: "2026-12-12T16:10:00.000Z" } }) }).state).toBe("saved");
  });

  it("labels a draft saved before update tracking as historical, never as the current update's decision", async () => {
    const { shareStatus } = await S();
    const s = shareStatus({ ...base, view: view({ revisionMode: "legacy", sharedAt: null, revision: 1, hasDraft: true, decision: null, draftProvenance: "historical" }) });
    // The review of 47512c3: it may be a question or a proposal, so it is named neutrally.
    expect([s.state, s.headline, s.action?.kind, s.action?.label]).toEqual(["returned", "Response returned before update tracking", "review", "Open Claude's response"]);
  });

  it("gives the recovery when Claude's proposal for an older update was refused", async () => {
    const { shareStatus } = await S();
    const s = shareStatus({ ...base, view: view({ retrieved: { revision: 2, at: "2026-12-12T16:29:00.000Z" }, timeline: [{ kind: "refused", revision: 2, at: "2026-12-12T16:30:00.000Z", detail: "stale" }] }) });
    expect(s.state).toBe("retrieved");
    expect(s.notice).toBe("Claude's response was for an older update, so it wasn't saved. Ask Claude to read update 2 and try again.");
    expect(s.action?.kind).toBe("continue");
  });

  it("shows sending, then a failure with retry, from the authorized copy", async () => {
    const { shareStatus, authorizeShare } = await S();
    const a = authorizeShare("grant_okafor", { inputs: {} as never, engagement: { inputRevision: "rev-B" } as never, from_sample: false, share_salt: "s" }, 2, T0);
    expect(shareStatus({ ...base, view: view(), inputRevision: "rev-B", sending: a })).toMatchObject({ state: "sending", headline: "Sending update 3", action: null });
    const failed = shareStatus({ ...base, view: view(), inputRevision: "rev-B", pending: a, failure: "Stratovell couldn't be reached." });
    expect(failed).toMatchObject({ state: "failed", headline: "Update failed. Retry", notice: "Stratovell couldn't be reached.", action: { kind: "retry", label: "Retry" } });
  });

  it("never shows a lower revision than one already seen", async () => {
    const { shownRevision } = await S();
    expect(shownRevision(3, view({ revision: 2 }))).toBe(3);
    expect(shownRevision(2, view({ revision: 4 }))).toBe(4);
    expect(shownRevision(0, null)).toBe(0);
  });

  it("lists the server's events in its order, in plain words", async () => {
    const { timelineLines } = await S();
    const lines = timelineLines([
      { kind: "shared", revision: 1, at: "2026-12-12T16:00:00.000Z" },
      { kind: "retrieved", revision: 1, at: "2026-12-12T16:01:00.000Z" },
      { kind: "refused", revision: 1, at: "2026-12-12T16:02:00.000Z", detail: "invalid" },
      { kind: "updated", revision: 2, at: "2026-12-12T16:28:00.000Z" },
      { kind: "retrieved", revision: 2, at: "2026-12-12T16:29:00.000Z" },
      { kind: "decided", revision: 2, at: "2026-12-12T16:30:00.000Z", verified: true, detail: "proposal" },
      { kind: "updated", revision: 3, at: "2026-12-12T16:40:00.000Z", detail: "untracked" },
      { kind: "decided", revision: 3, at: "2026-12-12T16:41:00.000Z", verified: true, detail: "question" },
      { kind: "decided", revision: 3, at: "2026-12-12T16:42:00.000Z", verified: true },
      { kind: "decided", revision: 3, at: "2026-12-12T16:43:00.000Z", verified: false },
    ]);
    expect(lines.map((l) => l.text)).toEqual([
      "Shared with Claude as update 1",
      "Claude retrieved update 1",
      "Claude's response for update 1 didn't pass the checks",
      "Update 2 saved",
      "Claude retrieved update 2",
      "Proposal returned for update 2",
      "Update 3 saved from an older Stratovell page",
      "Question returned for update 3",
      "Claude responded to update 3",
      "Claude responded without naming an update",
    ]);
  });
});

describe("the authorized copy and the outbox", () => {
  it("freezes what the advisor authorized and sends its revision and key together", async () => {
    const { authorizeShare, updateRequest } = await S();
    const body = { inputs: { a: [1] } as never, engagement: { inputRevision: "rev-A" } as never, from_sample: false, share_salt: "s" };
    const a = authorizeShare("grant_x", body, 4, T0);
    expect(a.key).toMatch(/^upd_[A-Za-z0-9_-]{24}$/);
    expect(a.inputRevision).toBe("rev-A");
    (body.inputs as unknown as { a: number[] }).a.push(2);
    expect((a.body.inputs as unknown as { a: number[] }).a).toEqual([1]);
    expect(Object.isFrozen((a.body.inputs as unknown as { a: number[] }).a)).toBe(true);
    expect(updateRequest(a, "owner")).toMatchObject({ action: "update", grant_id: "grant_x", owner_key: "owner", base_revision: 4, idempotency_key: a.key, share_salt: "s" });
  });

  it("a copy still sending when the page reloads comes back as not confirmed, with the same key", async () => {
    const storage = memoryStorage();
    const session = memoryStorage();
    let { submitShare, authorizeShare, ownPending, sendingNow } = await S();
    const a = authorizeShare("grant_x", { inputs: {} as never, engagement: { inputRevision: "r" } as never, from_sample: false, share_salt: "s" }, 1, T0);
    void submitShare(a, { storage, session, ownerKey: "o", fetch: () => new Promise<Response>(() => {}) });
    expect(sendingNow("grant_x")?.key).toBe(a.key);
    await Promise.resolve();
    vi.resetModules();
    ({ ownPending, sendingNow } = await S());
    expect(sendingNow("grant_x")).toBeNull();
    expect(ownPending({ storage, session }, "grant_x")?.key).toBe(a.key);
    expect(ownPending({ storage, session }, "grant_y")).toBeNull();
  });

  it("ignores an outbox entry that isn't a well-formed authorized copy", async () => {
    const { loadOutbox, OUTBOX_PREFIX } = await S();
    const storage = memoryStorage();
    storage.setItem(`${OUTBOX_PREFIX}grant_x:short`, JSON.stringify({ shareId: "grant_x", key: "short", baseRevision: 1, body: {} }));
    expect(loadOutbox(storage, "grant_x", "short")).toBeNull();
    const key = "upd_aaaaaaaaaaaaaaaaaaaaaaaa";
    storage.setItem(`${OUTBOX_PREFIX}grant_x:${key}`, "{not json");
    expect(loadOutbox(storage, "grant_x", key)).toBeNull();
  });
});

describe("sharing an update through the real connector", () => {
  let h: Harness;
  let m: M;
  let owner: string;
  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    h = await gateHarness(T0);
    m = await load();
    okafor(m);
    owner = randomBytes(32).toString("base64url");
  });
  afterEach(async () => {
    vi.useRealTimers();
    await h.close();
  });
  let session: Storage;
  beforeEach(() => {
    session = memoryStorage();
  });
  const deps = (over: Partial<{ fetch: (u: string, i?: RequestInit) => Promise<Response>; storage: Storage }> = {}) => ({ fetch: h.fetch, storage: memoryStorage(), session, ownerKey: owner, ...over });
  const authorized = async (grantId: string, salt: string, baseRevision: number) => (await S()).authorizeShare(grantId, await shareBody(m, salt), baseRevision);

  it("a second click while sending sends nothing", async () => {
    const { grantId, salt } = await connect(h, m, owner);
    const { submitShare, retryShare, shareStatus } = await S();
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    store(m).recordDiscoveryReview();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const sent: string[] = [];
    const slow = async (u: string, i?: RequestInit) => {
      sent.push(i!.body as string);
      await gate;
      return h.fetch(u, i);
    };
    const d = deps({ fetch: slow });
    const a = await authorized(grantId, salt, 1);
    const first = submitShare(a, d);
    const second = await submitShare(a, d);
    expect(second).toEqual({ kind: "busy" });
    expect(shareStatus({ ...base, view: (await list(h, owner))[0], inputRevision: a.inputRevision, sending: a }).headline).toBe("Sending update 2");
    release();
    expect(await first).toMatchObject({ kind: "saved", revision: 2 });
    expect(sent).toHaveLength(1);
    const [s] = await list(h, owner);
    expect(s.timeline.filter((e) => e.kind === "updated")).toHaveLength(1);
    expect(shareStatus({ ...base, view: s, inputRevision: a.inputRevision }).headline).toBe("Update 2 saved in Stratovell at 4:28 PM");
  });

  it("a lost acknowledgment: the retry sends the same copy and key, and the update is saved once", async () => {
    const { grantId, salt } = await connect(h, m, owner);
    const { submitShare, retryShare, loadOutbox, shareStatus } = await S();
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    store(m).recordDiscoveryReview();
    const storage = memoryStorage();
    const bodies: string[] = [];
    let lose = true;
    const lossy = async (u: string, i?: RequestInit) => {
      bodies.push(i!.body as string);
      const res = await h.fetch(u, i);
      if (lose) {
        lose = false;
        throw new TypeError("Failed to fetch");
      }
      return res;
    };
    const a = await authorized(grantId, salt, 1);
    const lostAck = await submitShare(a, deps({ fetch: lossy, storage }));
    expect(lostAck).toMatchObject({ kind: "retry" });
    // The server did save it, so the page must not say nothing was saved: it says the save wasn't confirmed.
    expect((lostAck as { reason: string }).reason).toBe("Stratovell didn't confirm this update. Retrying is safe: it can't be saved twice.");
    const pending = loadOutbox(storage, grantId, a.key)!;
    expect(pending.key).toBe(a.key);
    expect(shareStatus({ ...base, view: (await list(h, owner))[0], inputRevision: a.inputRevision, pending, failure: "Stratovell couldn't be reached." }).state).toBe("failed");
    // The retry builds nothing new: the stored copy is sent again.
    const retried = await retryShare(grantId, a.key, deps({ fetch: lossy, storage }));
    expect(retried).toMatchObject({ kind: "saved", revision: 2, duplicate: true });
    expect(bodies[1]).toBe(bodies[0]);
    expect(loadOutbox(storage, grantId, a.key)).toBeNull();
    const [s] = await list(h, owner);
    expect(s.revision).toBe(2);
    expect(s.timeline.filter((e) => e.kind === "updated")).toHaveLength(1);
  });

  it("a failed request keeps the copy; the retry succeeds", async () => {
    const { grantId, salt } = await connect(h, m, owner);
    const { submitShare, retryShare, loadOutbox } = await S();
    const storage = memoryStorage();
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    store(m).recordDiscoveryReview();
    const a = await authorized(grantId, salt, 1);
    const down = async () => new Response(JSON.stringify({ error: "The service is unavailable.", code: "unavailable", retryable: true }), { status: 503 });
    expect(await submitShare(a, deps({ fetch: down, storage }))).toEqual({ kind: "retry", reason: "The service is unavailable." });
    expect(loadOutbox(storage, grantId, a.key)?.key).toBe(a.key);
    expect(await retryShare(grantId, a.key, deps({ storage }))).toMatchObject({ kind: "saved", revision: 2, duplicate: false });
  });

  it("edits made while sending stay unshared, and the conflict they create is shown", async () => {
    const { grantId, salt, token } = await connect(h, m, owner);
    const { submitShare, retryShare, shareStatus } = await S();
    const { inputRevisionOf } = await import("@/copilot/context");
    store(m).setDiscoveryAnswer("objectives", { primary: "grow_wealth", secondary: ["reduce_concentration"] });
    store(m).recordDiscoveryReview();
    const a = await authorized(grantId, salt, 1);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = async (u: string, i?: RequestInit) => {
      await gate;
      return h.fetch(u, i);
    };
    const sending = submitShare(a, deps({ fetch: slow }));
    // While it is in flight, the advisor picks Apple, NVIDIA and Microsoft as positions to keep.
    store(m).setDiscoveryAnswer("securitiesToRetain", { securities: RETAINED });
    store(m).recordDiscoveryReview();
    release();
    expect(await sending).toMatchObject({ kind: "saved", revision: 2 });
    // Claude reads what was authorized (no positions to keep), not what the page holds now.
    const now = await shareBody(m, salt);
    expect(JSON.stringify(now.inputs)).not.toBe(JSON.stringify(a.body.inputs));
    const brief = (JSON.parse((await call(h, token, "get_portfolio_overview")).first) as { client: { client_brief: { possible_conflicts: string[]; answers: { question: string; answer: string }[] } } }).client.client_brief;
    expect(brief.possible_conflicts).toEqual([]);
    expect(brief.answers.find((x) => x.question === "Securities to retain")?.answer).toBe("None");
    // Here, the three picks are kept, the update reads as unshared, and the checks show the conflict.
    const { answerValue } = await import("@/engines/clientDiscovery");
    expect(answerValue(store(m).client, "securitiesToRetain")).toEqual({ securities: RETAINED });
    const [s] = await list(h, owner);
    expect(s.engagement.inputRevision).toBe(a.inputRevision);
    expect(shareStatus({ ...base, view: s, inputRevision: inputRevisionOf(store(m)) }).state).toBe("changed");
    const { shareChecks } = await import("@/engines/shareChecks");
    expect(shareChecks(store(m)).map((c) => c.id)).toContain("retain_conflict");
  });

  it("a delayed acknowledgment for update 2 never confirms a later edit", async () => {
    const { grantId, salt } = await connect(h, m, owner);
    const { submitShare, retryShare, shareStatus } = await S();
    const { inputRevisionOf } = await import("@/copilot/context");
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    store(m).recordDiscoveryReview();
    const a = await authorized(grantId, salt, 1);
    expect(await submitShare(a, deps())).toMatchObject({ kind: "saved", revision: 2 });
    store(m).setDiscoveryAnswer("timeHorizon", { years: 9 });
    store(m).recordDiscoveryReview();
    const s = shareStatus({ ...base, view: (await list(h, owner))[0], inputRevision: inputRevisionOf(store(m)), seenRevision: 2 });
    expect([s.state, s.headline, s.revision]).toEqual(["changed", "Changes not yet shared", 2]);
  });

  it("an update from a tab based on an older revision is refused; the copy is dropped with what to do", async () => {
    const { grantId, salt } = await connect(h, m, owner);
    const { submitShare, retryShare, loadOutbox } = await S();
    const storage = memoryStorage();
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    store(m).recordDiscoveryReview();
    const stale = await authorized(grantId, salt, 1);
    // Another tab shared update 2 first.
    store(m).setDiscoveryAnswer("timeHorizon", { years: 11 });
    store(m).recordDiscoveryReview();
    expect(await submitShare(await authorized(grantId, salt, 1), deps())).toMatchObject({ kind: "saved", revision: 2 });
    const r = await submitShare(stale, deps({ storage }));
    expect(r).toEqual({ kind: "stale", latest: 2, message: "Update 2 was already shared from another tab or window. Check your changes and share again." });
    expect(loadOutbox(storage, grantId, stale.key)).toBeNull();
    expect((await list(h, owner))[0].revision).toBe(2);
  });

  it("a duplicate whose share moved on shows the newer update", async () => {
    const { grantId, salt } = await connect(h, m, owner);
    const { submitShare } = await S();
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    store(m).recordDiscoveryReview();
    const a = await authorized(grantId, salt, 1);
    expect(await submitShare(a, deps())).toMatchObject({ kind: "saved", revision: 2, latestRevision: 2 });
    store(m).setDiscoveryAnswer("timeHorizon", { years: 11 });
    store(m).recordDiscoveryReview();
    expect(await submitShare(await authorized(grantId, salt, 2), deps())).toMatchObject({ kind: "saved", revision: 3 });
    expect(await submitShare(a, deps())).toMatchObject({ kind: "saved", revision: 2, latestRevision: 3, duplicate: true });
  });

  it("a stopped share reads as stopped or expired, and the copy is dropped", async () => {
    const { grantId, salt } = await connect(h, m, owner);
    const { submitShare, retryShare, loadOutbox, shareStatus } = await S();
    const storage = memoryStorage();
    await h.fetch("/api/connector", { method: "POST", body: JSON.stringify({ action: "revoke", grant_id: grantId, owner_key: owner }) });
    const copy = await authorized(grantId, salt, 1);
    const r = await submitShare(copy, deps({ storage }));
    expect(r).toMatchObject({ kind: "ended" });
    expect(loadOutbox(storage, grantId, copy.key)).toBeNull();
    expect(shareStatus({ ...base, view: (await list(h, owner)).find((s) => s.id === grantId) ?? null, ended: true }).headline).toBe("Sharing stopped or expired");
  });

  it("a stale proposal from Claude is refused, and the status says how to recover", async () => {
    const { grantId, salt, token } = await connect(h, m, owner);
    const { submitShare, retryShare, shareStatus } = await S();
    await call(h, token, "get_portfolio_overview");
    store(m).setDiscoveryAnswer("timeHorizon", { years: 12 });
    store(m).recordDiscoveryReview();
    expect(await submitShare(await authorized(grantId, salt, 1), deps())).toMatchObject({ kind: "saved", revision: 2 });
    const refused = await propose(h, token, 1);
    expect(refused.isError).toBe(true);
    const [s] = await list(h, owner);
    const status = shareStatus({ ...base, view: s, inputRevision: s.engagement.inputRevision });
    expect(status.notice).toBe("Claude's response was for an older update, so it wasn't saved. Ask Claude to read update 2 and try again.");
    expect(s.hasDraft).toBe(false);
    // Claude reads update 2 and proposes again: the proposal is returned for update 2.
    expect((await propose(h, token)).isError).toBe(false);
    const after = shareStatus({ ...base, view: (await list(h, owner))[0], inputRevision: s.engagement.inputRevision });
    expect([after.state, after.headline, after.notice]).toEqual(["returned", "Proposal returned for update 2", null]);
  });

  it("the new page always sends the revision it was based on and a request key", async () => {
    const { grantId, salt } = await connect(h, m, owner);
    const { submitShare } = await S();
    const seen: Record<string, unknown>[] = [];
    const spy = async (u: string, i?: RequestInit) => {
      seen.push(JSON.parse(i!.body as string));
      return h.fetch(u, i);
    };
    await submitShare(await authorized(grantId, salt, 1), deps({ fetch: spy }));
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ action: "update", base_revision: 1, idempotency_key: expect.stringMatching(/^upd_/) });
    expect(OKAFOR_HOLDINGS.length).toBe(8);
  });
});
