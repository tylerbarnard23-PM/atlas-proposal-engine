import { describe, expect, it, vi } from "vitest";

// Codex's review of 58c81df, finding 2, on the 58c81df code: two tabs of one browser share one outbox entry per share.
// Each "tab" is its own module instance (vi.resetModules), with the same localStorage. Not committed: evidence only.

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return { get length() { return m.size; }, clear: () => m.clear(), getItem: (k) => m.get(k) ?? null, key: (i) => [...m.keys()][i] ?? null, removeItem: (k) => void m.delete(k), setItem: (k, v) => void m.set(k, String(v)) };
}
const body = (rev: string) => ({ inputs: { v: rev } as never, engagement: { inputRevision: rev } as never, from_sample: false, share_salt: "s" });
const tab = async () => {
  vi.resetModules();
  return import("@/components/connector/shareStatus");
};
const ok = (revision: number) => new Response(JSON.stringify({ updated: true, revision, latestRevision: revision }), { status: 200 });

describe("58c81df: one outbox entry per share, shared by tabs", () => {
  it("tab B's Share sends tab A's pending copy instead of the copy B's advisor authorized", async () => {
    const storage = memoryStorage();
    const A = await tab();
    const B = await tab();
    const a = A.authorizeShare("grant_x", body("rev-A"), 1);
    const b = B.authorizeShare("grant_x", body("rev-B"), 1);
    const sent: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const pA = A.shareUpdate("grant_x", () => a, { storage, ownerKey: "o", fetch: async (_u, i) => { sent.push(JSON.parse(i!.body as string).idempotency_key); await held; return ok(2); } });
    await B.shareUpdate("grant_x", () => b, { storage, ownerKey: "o", fetch: async (_u, i) => { sent.push(JSON.parse(i!.body as string).idempotency_key); return ok(2); } });
    release();
    await pA;
    expect(sent).toEqual([a.key, b.key]);
  });

  it("tab A's answer deletes the retry copy that tab B is holding", async () => {
    const storage = memoryStorage();
    const A = await tab();
    const B = await tab();
    const a = A.authorizeShare("grant_x", body("rev-A"), 1);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const pA = A.shareUpdate("grant_x", () => a, { storage, ownerKey: "o", fetch: async () => { await held; return ok(2); } });
    // Tab B retries what it finds waiting and loses the acknowledgment: it keeps a retry copy...
    expect(await B.shareUpdate("grant_x", () => { throw new Error("unused"); }, { storage, ownerKey: "o", fetch: async () => { throw new TypeError("Failed to fetch"); } })).toMatchObject({ kind: "retry" });
    const kept = B.loadOutbox(storage, "grant_x");
    release();
    await pA;
    // ...which tab A's late answer removes.
    expect({ before: kept?.key ?? null, after: B.loadOutbox(storage, "grant_x")?.key ?? null }).toEqual({ before: a.key, after: a.key });
  });
});
