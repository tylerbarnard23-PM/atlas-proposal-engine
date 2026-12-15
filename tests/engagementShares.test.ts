import { beforeEach, describe, expect, it, vi } from "vitest";
import { reviewLinkRoute } from "@/engines/engagementShares";
import { maskId } from "@/copilot/connectorInputs";
import type { Registry } from "@/engines/engagements";

// Multiple clients and Claude shares (docs/roadmap/MULTI_CLIENT_MANAGEMENT.md 4.3): a review link opens the engagement
// its share was made from, never the client bound in the tab; per-tab share memory is kept per engagement.

const entry = (id: string, clientId: string, deletedAt: string | null = null) => ({ id, key: `stratovell-engagement:${id}`, clientId, label: null, createdAt: "2026-12-14T09:00:00Z", archivedAt: null, deletedAt });
const reg: Registry = {
  format: "stratovell-engagements",
  version: 1,
  entries: [entry("eng_aaaaaaaaaaaaaaaa", "cli_reyes"), entry("eng_bbbbbbbbbbbbbbbb", "cli_lin"), entry("eng_cccccccccccccccc", "cli_gone", "2026-12-14T10:00:00Z")],
};
const here = { clientId: "cli_reyes", engagementId: "eng_aaaaaaaaaaaaaaaa" };

describe("review links open their own engagement", () => {
  it("stays here when the share is this client's", () => {
    expect(reviewLinkRoute(reg, { clientId: "cli_reyes" }, here)).toEqual({ kind: "here" });
  });
  it("opens the other engagement when the share is another client's in this browser", () => {
    expect(reviewLinkRoute(reg, { clientId: "cli_lin" }, here)).toEqual({ kind: "open", engagementId: "eng_bbbbbbbbbbbbbbbb" });
  });
  it("matches a masked share through its own share-scoped client ID", () => {
    const salt = "fictional-salt";
    expect(reviewLinkRoute(reg, { clientId: maskId(salt, "client", "cli_lin"), shareSalt: salt }, here)).toEqual({ kind: "open", engagementId: "eng_bbbbbbbbbbbbbbbb" });
    expect(reviewLinkRoute(reg, { clientId: maskId(salt, "client", "cli_reyes"), shareSalt: salt }, here)).toEqual({ kind: "here" });
  });
  it("says the client isn't here when its engagement was deleted or is in another browser", () => {
    expect(reviewLinkRoute(reg, { clientId: "cli_gone" }, here)).toEqual({ kind: "absent" });
    expect(reviewLinkRoute(reg, { clientId: "cli_elsewhere" }, here)).toEqual({ kind: "absent" });
    expect(reviewLinkRoute(null, { clientId: "cli_lin" }, here)).toEqual({ kind: "absent" });
  });
});

// Per-tab share memory: one tab can switch client (a full page load in the same tab keeps its sessionStorage).
const ls = vi.hoisted(() => {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => (data.has(k) ? data.get(k)! : null), setItem: (k: string, v: string) => void data.set(k, String(v)), removeItem: (k: string) => void data.delete(k), clear: () => data.clear() };
});
function session() {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => (data.has(k) ? data.get(k)! : null), setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}
async function load(search: string, s: ReturnType<typeof session>) {
  (globalThis as { window?: unknown }).window = Object.assign(new EventTarget(), { localStorage: ls, sessionStorage: s, location: { search } });
  vi.resetModules();
  const store = await import("@/store/useStore");
  const connector = await import("@/components/connector/useConnector");
  const pending = await import("@/components/copilot/pendingQuestion");
  return { store, connector, pending };
}

describe("share memory is kept per engagement", () => {
  beforeEach(() => ls.clear());
  it("a share opened on Reyes isn't this tab's share after switching to Lin, and comes back with Reyes", async () => {
    const { createEngagement, ensureAdopted } = await import("@/engines/engagements");
    ensureAdopted(ls, new Date());
    const ws = (id: string) => JSON.stringify({ state: { client: { id, fullName: id } }, version: 11 });
    const a = await createEngagement({ storage: ls, locks: null }, { workspaceText: ws("cli_reyes"), clientId: "cli_reyes" });
    const b = await createEngagement({ storage: ls, locks: null }, { workspaceText: ws("cli_lin"), clientId: "cli_lin" });
    if (!a.ok || !b.ok) throw new Error("setup");
    const tab = session();
    const onReyes = await load(`?e=${a.entry.id}`, tab);
    onReyes.connector.rememberActiveShare("grant_reyes1");
    onReyes.pending.savePendingQuestion("A question typed for Reyes");
    const onLin = await load(`?e=${b.entry.id}`, tab);
    expect(onLin.connector.activeShare()).toBeNull();
    expect(onLin.pending.peekPendingQuestion()).toBeNull();
    const back = await load(`?e=${a.entry.id}`, tab);
    expect(back.connector.activeShare()).toBe("grant_reyes1");
    expect(back.pending.peekPendingQuestion()).toBe("A question typed for Reyes");
  });
});
