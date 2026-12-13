import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import type { ShareView } from "@/server/connector/connector";
import type { LockManagerLike } from "@/store/tabSync";
import { load, store, type M } from "./support/allocationFixture";
import { okafor } from "./support/okaforFixture";
import { connect, gateHarness, list, shareBody, type Harness } from "./support/connectorHarness";

// Codex's review of 58c81df: consent bound to the exact copy reviewed; one outbox entry per authorization, so no tab's
// answer removes or replaces another's; a status that never reads a failed check as an ended share and never moves
// backwards; pending copies removed when a share ends, and never recreated afterwards. Each "tab" is its own module
// instance with this browser's localStorage and its own sessionStorage. Real connector handlers on PGlite; fictional data.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

const T0 = new Date("2026-12-12T16:28:00Z");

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

/** Web Locks as #127 uses them: one exclusive lock per name, granted in order. Records the names requested. */
function serialLocks(): LockManagerLike & { names: string[] } {
  const tails = new Map<string, Promise<unknown>>();
  const names: string[] = [];
  return {
    names,
    request<T>(name: string, cb: () => T | Promise<T>): Promise<T> {
      names.push(name);
      const run = (tails.get(name) ?? Promise.resolve()).then(() => cb());
      tails.set(name, run.catch(() => undefined));
      return run;
    },
  };
}

const outboxKeys = (s: Storage) => Array.from({ length: s.length }, (_, i) => s.key(i)!).filter((k) => k.startsWith("stratovell-share-outbox:"));
const body = (rev: string, extra: Record<string, unknown> = {}) => ({ inputs: { v: rev, ...extra } as never, engagement: { clientId: "c1", alternativeId: "a1", inputRevision: rev } as never, from_sample: false, share_salt: "s" });

describe("consent covers the exact copy the advisor reviewed", () => {
  it("holds only for the same share and the same content, whatever the key order", async () => {
    const { consentFor, consentHolds } = await import("@/components/connector/shareStatus");
    const c = consentFor("grant_x", body("rev-A", { w: { amount: 150000, currency: "USD" } }));
    expect(consentHolds(c, "grant_x", { share_salt: "s", from_sample: false, engagement: { inputRevision: "rev-A", alternativeId: "a1", clientId: "c1" } as never, inputs: { w: { currency: "USD", amount: 150000 }, v: "rev-A" } as never })).toBe(true);
    expect(consentHolds(c, "grant_x", body("rev-A", { w: { amount: 99000, currency: "USD" } }))).toBe(false);
    expect(consentHolds(c, "grant_y", body("rev-A", { w: { amount: 150000, currency: "USD" } }))).toBe(false);
    expect(consentHolds(c, "grant_x", { ...body("rev-A", { w: { amount: 150000, currency: "USD" } }), engagement: { clientId: "c1", alternativeId: "a2", inputRevision: "rev-A" } as never })).toBe(false);
    expect(consentHolds(null, "grant_x", body("rev-A"))).toBe(false);
  });

  it("authorizes the reviewed copy only while the copy built now is identical", async () => {
    const { consentFor, authorizeConsented } = await import("@/components/connector/shareStatus");
    const reviewed = body("rev-A", { w: 150000 });
    const c = consentFor("grant_x", reviewed);
    // Another tab changed the withdrawal after the tick: nothing is authorized; the advisor confirms again.
    expect(authorizeConsented(c, "grant_x", body("rev-B", { w: 99000 }), 1)).toBeNull();
    const a = authorizeConsented(c, "grant_x", body("rev-A", { w: 150000 }), 1)!;
    expect(a.body).toEqual(reviewed);
    expect(a.baseRevision).toBe(1);
    expect(Object.isFrozen(a.body)).toBe(true);
  });

  it("a tick given at update 2 doesn't cover sharing after another tab shared update 3", async () => {
    const { consentFor, consentHolds, authorizeConsented } = await import("@/components/connector/shareStatus");
    const reviewed = body("rev-A", { w: 150000 });
    const c = consentFor("grant_x", reviewed, 2);
    expect(consentHolds(c, "grant_x", reviewed, 2)).toBe(true);
    expect(consentHolds(c, "grant_x", reviewed, 3)).toBe(false);
    expect(authorizeConsented(c, "grant_x", reviewed, 3)).toBeNull();
    expect(authorizeConsented(c, "grant_x", reviewed, 2)?.baseRevision).toBe(2);
  });
});

describe("one outbox entry per authorization, across tabs", () => {
  let h: Harness;
  let m: M;
  let owner: string;
  let local: Storage;
  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    h = await gateHarness(T0);
    m = await load();
    okafor(m);
    owner = randomBytes(32).toString("base64url");
    local = memoryStorage();
  });
  afterEach(async () => {
    vi.useRealTimers();
    await h.close();
  });

  /** A tab: its own module instance, this browser's localStorage, its own sessionStorage (kept across its reloads). */
  async function tab(session: Storage = memoryStorage(), fetch: (u: string, i?: RequestInit) => Promise<Response> = h.fetch) {
    vi.resetModules();
    const mod = await import("@/components/connector/shareStatus");
    const locks = serialLocks();
    return { mod, session, locks, deps: { fetch, storage: local, session, ownerKey: owner, locks } };
  }
  const edit = (years: number) => {
    store(m).setDiscoveryAnswer("timeHorizon", { years });
    store(m).recordDiscoveryReview();
  };

  it("two tabs share at once with different keys: each sends its own copy, one is saved, the other is told", async () => {
    const { grantId, salt } = await connect(h, m, owner);
    const sent: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const held = async (u: string, i?: RequestInit) => {
      sent.push(JSON.parse(i!.body as string).idempotency_key);
      await gate;
      return h.fetch(u, i);
    };
    const A = await tab(undefined, held);
    const B = await tab(undefined, held);
    edit(12);
    const a = A.mod.authorizeShare(grantId, await shareBody(m, salt), 1);
    edit(11);
    const b = B.mod.authorizeShare(grantId, await shareBody(m, salt), 1);
    const pa = A.mod.submitShare(a, A.deps);
    const pb = B.mod.submitShare(b, B.deps);
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(outboxKeys(local).sort()).toEqual([`stratovell-share-outbox:${grantId}:${a.key}`, `stratovell-share-outbox:${grantId}:${b.key}`].sort());
    release();
    const [ra, rb] = await Promise.all([pa, pb]);
    expect(sent.sort()).toEqual([a.key, b.key].sort());
    expect([ra.kind, rb.kind].sort()).toEqual(["saved", "stale"]);
    expect(outboxKeys(local)).toEqual([]);
    const [s] = await list(h, owner);
    expect(s.revision).toBe(2);
    expect(s.timeline.filter((e) => e.kind === "updated")).toHaveLength(1);
    expect(A.locks.names.every((n) => n === `stratovell-share-outbox:${grantId}`)).toBe(true);
  });

  it("a delayed answer for tab A removes only A's copy; tab B's retry copy and key stay", async () => {
    const { grantId, salt } = await connect(h, m, owner);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const A = await tab(undefined, async (u, i) => {
      await gate;
      return h.fetch(u, i);
    });
    const B = await tab(undefined, async () => {
      throw new TypeError("Failed to fetch");
    });
    edit(12);
    const a = A.mod.authorizeShare(grantId, await shareBody(m, salt), 1);
    const pa = A.mod.submitShare(a, A.deps);
    edit(11);
    const b = B.mod.authorizeShare(grantId, await shareBody(m, salt), 1);
    expect(await B.mod.submitShare(b, B.deps)).toMatchObject({ kind: "retry" });
    release();
    expect(await pa).toMatchObject({ kind: "saved", revision: 2 });
    expect(B.mod.ownPending(B.deps, grantId)?.key).toBe(b.key);
    expect(outboxKeys(local)).toEqual([`stratovell-share-outbox:${grantId}:${b.key}`]);
    expect(A.mod.ownPending(A.deps, grantId)).toBeNull();
  });

  it("a lost acknowledgment survives a reload of the same tab, and the retry sends exactly that copy", async () => {
    const { grantId, salt } = await connect(h, m, owner);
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
    const session = memoryStorage();
    const before = await tab(session, lossy);
    edit(12);
    const a = before.mod.authorizeShare(grantId, await shareBody(m, salt), 1);
    expect(await before.mod.submitShare(a, before.deps)).toMatchObject({ kind: "retry" });
    edit(9); // edited after the failure: never sent with the retry
    const reloaded = await tab(session, lossy);
    const pending = reloaded.mod.ownPending(reloaded.deps, grantId)!;
    expect(pending.key).toBe(a.key);
    expect(await reloaded.mod.retryShare(grantId, pending.key, reloaded.deps)).toMatchObject({ kind: "saved", revision: 2, duplicate: true });
    expect(bodies[1]).toBe(bodies[0]);
    expect(reloaded.mod.ownPending(reloaded.deps, grantId)).toBeNull();
    expect(outboxKeys(local)).toEqual([]);
  });

  it("a retry never sends another pending copy: if its own copy has gone, nothing is sent", async () => {
    const { grantId, salt } = await connect(h, m, owner);
    const calls: string[] = [];
    const counting = async (u: string, i?: RequestInit) => {
      calls.push(JSON.parse(i!.body as string).idempotency_key);
      throw new TypeError("Failed to fetch");
    };
    const A = await tab(undefined, counting);
    const B = await tab(undefined, counting);
    edit(12);
    const a = A.mod.authorizeShare(grantId, await shareBody(m, salt), 1);
    edit(11);
    const b = B.mod.authorizeShare(grantId, await shareBody(m, salt), 1);
    await A.mod.submitShare(a, A.deps);
    await B.mod.submitShare(b, B.deps);
    calls.length = 0;
    expect(await A.mod.retryShare(grantId, a.key, A.deps)).toMatchObject({ kind: "retry" });
    expect(calls).toEqual([a.key]);
    // A's copy was confirmed from elsewhere and removed; B's is still waiting. A's Retry sends nothing.
    local.removeItem(`stratovell-share-outbox:${grantId}:${a.key}`);
    calls.length = 0;
    expect(await A.mod.retryShare(grantId, a.key, A.deps)).toEqual({ kind: "gone" });
    expect(calls).toEqual([]);
    expect(B.mod.ownPending(B.deps, grantId)?.key).toBe(b.key);
  });

  it("Share sends the copy this tab authorized, never one another tab left waiting", async () => {
    const { grantId, salt } = await connect(h, m, owner);
    const A = await tab(undefined, async () => {
      throw new TypeError("Failed to fetch");
    });
    edit(12);
    const a = A.mod.authorizeShare(grantId, await shareBody(m, salt), 1);
    await A.mod.submitShare(a, A.deps);
    const sent: string[] = [];
    const B = await tab(undefined, async (u, i) => {
      sent.push(JSON.parse(i!.body as string).idempotency_key);
      return h.fetch(u, i);
    });
    edit(11);
    const b = B.mod.authorizeShare(grantId, await shareBody(m, salt), 1);
    expect(await B.mod.submitShare(b, B.deps)).toMatchObject({ kind: "saved", revision: 2 });
    expect(sent).toEqual([b.key]);
    expect(A.mod.ownPending(A.deps, grantId)?.key).toBe(a.key);
  });

  it("a second click in the same tab while sending sends nothing", async () => {
    const { grantId, salt } = await connect(h, m, owner);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const sent: string[] = [];
    const A = await tab(undefined, async (u, i) => {
      sent.push("x");
      await gate;
      return h.fetch(u, i);
    });
    edit(12);
    const a = A.mod.authorizeShare(grantId, await shareBody(m, salt), 1);
    const first = A.mod.submitShare(a, A.deps);
    expect(await A.mod.submitShare(A.mod.authorizeShare(grantId, await shareBody(m, salt), 1), A.deps)).toEqual({ kind: "busy" });
    release();
    expect(await first).toMatchObject({ kind: "saved" });
    expect(sent).toHaveLength(1);
  });

  it("a confirmed stop removes every pending copy of that share and refuses to record one later", async () => {
    const { grantId, salt } = await connect(h, m, owner);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const A = await tab(undefined, async () => {
      await gate;
      throw new TypeError("Failed to fetch");
    });
    const B = await tab(undefined, async () => {
      throw new TypeError("Failed to fetch");
    });
    edit(12);
    const b = B.mod.authorizeShare(grantId, await shareBody(m, salt), 1);
    await B.mod.submitShare(b, B.deps);
    local.setItem("stratovell-share-outbox:grant_other:upd_AAAAAAAAAAAAAAAAAAAAAAAA", "kept");
    const a = A.mod.authorizeShare(grantId, await shareBody(m, salt), 1);
    const late = A.mod.submitShare(a, A.deps);
    await vi.waitFor(() => expect(outboxKeys(local)).toContain(`stratovell-share-outbox:${grantId}:${a.key}`));
    await A.mod.endShare(A.deps, grantId);
    expect(outboxKeys(local)).toEqual(["stratovell-share-outbox:grant_other:upd_AAAAAAAAAAAAAAAAAAAAAAAA"]);
    release();
    // The late answer is a failure worth retrying, but the share has ended: nothing comes back.
    await late;
    expect(outboxKeys(local)).toEqual(["stratovell-share-outbox:grant_other:upd_AAAAAAAAAAAAAAAAAAAAAAAA"]);
    expect(A.mod.ownPending(A.deps, grantId)).toBeNull();
    expect(B.mod.ownPending(B.deps, grantId)).toBeNull();
    // A tab that hasn't heard yet can't record a new copy for the stopped share, and sends nothing.
    const sent: string[] = [];
    const C = await tab(undefined, async () => {
      sent.push("x");
      return new Response("{}", { status: 500 });
    });
    expect(await C.mod.submitShare(C.mod.authorizeShare(grantId, await shareBody(m, salt), 1), C.deps)).toMatchObject({ kind: "ended" });
    expect(sent).toEqual([]);
    expect(outboxKeys(local)).toEqual(["stratovell-share-outbox:grant_other:upd_AAAAAAAAAAAAAAAAAAAAAAAA"]);
  });

  it("the server's share_ended answer ends the share here; a temporary failure keeps the copy", async () => {
    const { grantId, salt } = await connect(h, m, owner);
    const A = await tab(undefined, async () => new Response(JSON.stringify({ error: "The service is unavailable.", code: "unavailable", retryable: true }), { status: 503 }));
    edit(12);
    const a = A.mod.authorizeShare(grantId, await shareBody(m, salt), 1);
    expect(await A.mod.submitShare(a, A.deps)).toMatchObject({ kind: "retry" });
    expect(A.mod.ownPending(A.deps, grantId)?.key).toBe(a.key);
    await h.fetch("/api/connector", { method: "POST", body: JSON.stringify({ action: "revoke", grant_id: grantId, owner_key: owner }) });
    const B = await tab(A.session);
    expect(await B.mod.retryShare(grantId, a.key, B.deps)).toMatchObject({ kind: "ended" });
    expect(outboxKeys(local)).toEqual([]);
    expect(local.getItem(`stratovell-share-ended:${grantId}`)).not.toBeNull();
  });

  it("a successful listing ends shares it no longer lists or that expired; a failed one changes nothing", async () => {
    const { pruneOutbox } = await import("@/components/connector/shareStatus");
    const d = { storage: local, session: memoryStorage(), locks: serialLocks() };
    const k = (id: string) => `stratovell-share-outbox:${id}:upd_AAAAAAAAAAAAAAAAAAAAAAAA`;
    for (const id of ["grant_live", "grant_gone", "grant_old"]) local.setItem(k(id), "x");
    const live = { id: "grant_live", expiresAt: "2026-12-13T00:00:00.000Z" };
    const old = { id: "grant_old", expiresAt: "2026-12-12T00:00:00.000Z" };
    expect((await pruneOutbox(d, [live, old], T0)).sort()).toEqual(["grant_gone", "grant_old"]);
    expect(outboxKeys(local)).toEqual([k("grant_live")]);
    expect(await pruneOutbox(d, null, T0)).toEqual([]);
    expect(outboxKeys(local)).toEqual([k("grant_live")]);
  });

  it("a listing asked before a copy was recorded doesn't end that share, and old stop markers are cleared", async () => {
    const { pruneOutbox, authorizeShare, ENDED_PREFIX } = await import("@/components/connector/shareStatus");
    const d = { storage: local, session: memoryStorage(), locks: serialLocks() };
    // The list was asked at T0; a copy for a share it couldn't know about yet was recorded a second later.
    const later = authorizeShare("grant_new", body("rev-B"), 1, new Date(T0.getTime() + 1000));
    local.setItem(`stratovell-share-outbox:grant_new:${later.key}`, JSON.stringify(later));
    expect(await pruneOutbox(d, [], T0)).toEqual([]);
    expect(outboxKeys(local)).toEqual([`stratovell-share-outbox:grant_new:${later.key}`]);
    expect(local.getItem(`${ENDED_PREFIX}grant_new`)).toBeNull();
    // Stop markers outlive any request still in flight, then go (a week), so they don't pile up.
    local.setItem(`${ENDED_PREFIX}grant_week`, new Date(T0.getTime() - 8 * 86_400_000).toISOString());
    local.setItem(`${ENDED_PREFIX}grant_hour`, new Date(T0.getTime() - 3_600_000).toISOString());
    await pruneOutbox(d, [], T0);
    expect(local.getItem(`${ENDED_PREFIX}grant_week`)).toBeNull();
    expect(local.getItem(`${ENDED_PREFIX}grant_hour`)).not.toBeNull();
  });
});

describe("the status says only what was confirmed", () => {
  const view = (over: Partial<ShareView> = {}): ShareView => ({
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
    timeline: [{ kind: "updated", revision: 2, at: "2026-12-12T16:28:00.000Z" }],
    ...over,
  });
  const base = { known: true, ended: false, unchecked: false, sending: null, pending: null, failure: null, inputRevision: "rev-A", seenRevision: 0 };

  it("names saved, retrieved, returned, changed, unchecked and stopped distinctly", async () => {
    const { shareStatus } = await import("@/components/connector/shareStatus");
    const at = "2026-12-12T16:29:00.000Z";
    const cases: [Parameters<typeof shareStatus>[0], string, string, string | null][] = [
      [{ ...base, view: view() }, "saved", "Update 2 saved in Stratovell at 4:28 PM", "continue"],
      [{ ...base, view: view({ retrieved: { revision: 2, at } }) }, "retrieved", "Claude retrieved update 2 at 4:29 PM", "continue"],
      [{ ...base, view: view({ hasDraft: true, decision: { revision: 2, at, verified: true, kind: "proposal" }, draftProvenance: "verified" }) }, "returned", "Proposal returned for update 2", "review"],
      [{ ...base, view: view(), inputRevision: "rev-B" }, "changed", "Changes not yet shared", "share"],
      [{ ...base, view: view(), unchecked: true }, "unchecked", "Unable to check sharing status", "check"],
      [{ ...base, view: null, unchecked: true }, "unchecked", "Unable to check sharing status", "check"],
      [{ ...base, view: null, ended: true }, "expired", "Sharing stopped or expired", "reconnect"],
    ];
    for (const [input, state, headline, action] of cases) {
      const s = shareStatus(input);
      expect([s.state, s.headline, s.action?.kind ?? null]).toEqual([state, headline, action]);
    }
  });

  it("a failed check never reads as an ended share, and an unconfirmed update can still be retried", async () => {
    const { shareStatus, authorizeShare } = await import("@/components/connector/shareStatus");
    const a = authorizeShare("grant_okafor", body("rev-B"), 2, T0);
    expect(shareStatus({ ...base, view: null, known: true, unchecked: true }).state).toBe("unchecked");
    expect(shareStatus({ ...base, view: view(), unchecked: true, pending: a }).state).toBe("failed");
  });

  it("status answers apply in the order they were asked; a failed answer keeps the last confirmed list", async () => {
    const { listingAfter } = await import("@/components/connector/shareStatus");
    const v2 = view();
    const v3 = view({ revision: 3, timeline: [...v2.timeline, { kind: "updated", revision: 3, at: "2026-12-12T16:40:00.000Z" }] });
    let l = listingAfter({ seq: 0, shares: null, failed: false }, { seq: 2, shares: [v3] });
    expect(l).toEqual({ seq: 2, shares: [v3], failed: false });
    // The answer to an earlier request arrives late: ignored.
    l = listingAfter(l, { seq: 1, shares: [v2] });
    expect(l.shares).toEqual([v3]);
    // A failed check: the last list stays, marked unchecked.
    l = listingAfter(l, { seq: 3, shares: null });
    expect(l).toEqual({ seq: 3, shares: [v3], failed: true });
    // A newer answer that still shows an older view of the share (a lower revision) doesn't move it back.
    l = listingAfter(l, { seq: 4, shares: [v2] });
    expect(l).toEqual({ seq: 4, shares: [v3], failed: false });
    // The same revision with fewer confirmed events doesn't move it back either.
    const read = view({ revision: 3, retrieved: { revision: 3, at: "2026-12-12T16:41:00.000Z" }, timeline: [...v3.timeline, { kind: "retrieved", revision: 3, at: "2026-12-12T16:41:00.000Z" }] });
    l = listingAfter(l, { seq: 5, shares: [read] });
    l = listingAfter(l, { seq: 6, shares: [v3] });
    expect(l.shares).toEqual([read]);
    // A successful list without the share: it ended.
    expect(listingAfter(l, { seq: 7, shares: [] }).shares).toEqual([]);
  });

  it("a list shown while Use in Claude was still loading is never taken as confirmed: a failed first check stays unknown", async () => {
    const { listingAfter, listingUnavailable, sharesShown } = await import("@/components/connector/shareStatus");
    // Before the connector's status arrives the page shows no shares, but nothing was confirmed.
    const before = listingUnavailable(1);
    expect(sharesShown(before, false)).toEqual({ shares: [], failed: false });
    // Then the first real check fails: unknown (null), marked unchecked; not "nothing shared".
    const after = listingAfter(before, { seq: 2, shares: null });
    expect(sharesShown(after, true)).toEqual({ shares: null, failed: true });
    // An answer to the request asked before the connector was known is ignored.
    expect(listingAfter(listingUnavailable(3), { seq: 2, shares: [] }).seq).toBe(3);
  });

  it("Stratovell AI shows Unable to check, not Sharing stopped, when the status request failed", async () => {
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { ProposalStart } = await import("@/components/copilot/ProposalStart");
    const here = { clientId: "c1", alternativeId: "a1", sampleMode: false, drafts: [] };
    const html = renderToStaticMarkup(
      React.createElement(ProposalStart, {
        info: null,
        onChanged: () => {},
        clientName: "Okafor Household",
        briefLine: "",
        inSample: false,
        scope: { count: 1, total: 1, text: "Account 1" },
        question: "",
        onPrepare: () => {},
        preparing: false,
        after: {},
        sample: { inPlace: true, onRun: () => {} },
        claude: { status: { available: true, mcpUrl: "https://stratovell.test/api/mcp" }, shares: null, failed: true, refresh: () => {}, current: null, here, updating: null, setUpdating: () => {}, viewing: "grant_okafor", onStopped: () => {} },
        work: { pendingApproval: 0, toIssue: false, issued: false },
        details: null,
      } as never)
    );
    expect(html).toContain("Unable to check sharing status");
    expect(html).not.toMatch(/Sharing (stopped or expired|expired or stopped)/);
    expect(html).toMatch(/data-testid="share-check-again"/);
    // The connection panel says the same, not "Checking…" forever or "Nothing shared".
    expect(html).toContain("Unable to check the shares from this browser");
    expect(html).not.toContain("Nothing shared from this browser");
  });
});

describe("every update uses the revision contract", () => {
  it("only updateRequest builds an owner update, and the unversioned helper is gone", () => {
    const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));
    const builders = files("src")
      .filter((f) => !f.startsWith("src/prototype/") && !f.startsWith("src/server/"))
      .filter((f) => /action:\s*"update"/.test(fs.readFileSync(f, "utf8")));
    expect(builders).toEqual(["src/components/connector/shareStatus.ts"]);
    expect(fs.readFileSync("src/components/connector/useConnector.ts", "utf8")).not.toMatch(/export async function updateShare/);
  });
});

describe("a returned draft says where it came from", () => {
  it("names the update for a verified draft, and says a draft from before tracking isn't tied to one", async () => {
    const { draftProvenanceLine } = await import("@/components/connector/shareState");
    expect(draftProvenanceLine({ draftProvenance: "verified", decision: { revision: 2, at: "", verified: true }, revision: 2 })).toBe("Returned for update 2.");
    expect(draftProvenanceLine({ draftProvenance: "historical", decision: null, revision: 3 })).toBe("Returned before Stratovell tracked updates, so it isn't tied to one. Check it against the current answers.");
    expect(draftProvenanceLine({ draftProvenance: null, decision: null, revision: 1 })).toBeNull();
    const page = fs.readFileSync("src/components/copilot/CopilotWorkspace.tsx", "utf8");
    expect(page).toMatch(/data-testid="draft-provenance"/);
  });
});

describe("names and the privacy summary", () => {
  it("the consent page and Stratovell AI name the household from the household information", () => {
    expect(fs.readFileSync("src/app/oauth/authorize/page.tsx", "utf8")).toMatch(/householdNameOf\(state\.client\)/);
    expect(fs.readFileSync("src/components/copilot/CopilotWorkspace.tsx", "utf8")).toMatch(/clientName=\{householdNameOf\(state\.client\) \?\? ""\}/);
  });

  it("the privacy summary is one short line, with the full list on demand", () => {
    const panel = fs.readFileSync("src/components/connector/ClaudeConnection.tsx", "utf8");
    const block = panel.slice(panel.indexOf('data-testid="use-in-claude-data"'));
    expect(block).toMatch(/<details/);
    expect(block).toMatch(/<summary[^>]*>[^<]{10,160}<\/summary>/);
  });
});
