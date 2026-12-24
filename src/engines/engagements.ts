// Multiple-client management (docs/roadmap/MULTI_CLIENT_MANAGEMENT.md, approved 13 December 2026).
//
// Adopt, don't move: the workspace saved before this release stays at `atlas-proposal-engine` as engagement #1, and
// every engagement created afterwards keeps the same `{state, version}` envelope under its own key. A small registry
// lists them. Each tab binds to one engagement key when it loads, exactly as the fictional sample is sealed today, so a
// pending save, an old tab or an async answer can only ever land in the engagement that tab loaded.
//
// Deleting never leaves a key empty: the workspace is replaced by a marker that holds no client data and carries a store
// version far above any real one. Every build since the #127 release refuses to write over a newer version, so an older
// tab still showing the deleted client can't write it back (section 4.7).

import { SAMPLE_WORKSPACE_KEY, inSample, type StorageLike } from "./sampleSession";
import type { AdvisorProfile } from "@/domain/types";
import { checkLogoDataUrl, isCustomFirm, isValidAccentColor } from "@/domain/branding";

export const REGISTRY_KEY = "stratovell-engagements";
/** The Web Lock every registry change runs under. */
export const REGISTRY_LOCK = "stratovell-engagements";
/** This tab's engagement (sessionStorage), so a reload stays on the same client. */
export const TAB_ENGAGEMENT_KEY = "stratovell-tab-engagement";
/** The engagement most recently opened in this browser (localStorage): where a new tab without an address opens. */
export const LAST_ENGAGEMENT_KEY = "stratovell-last-engagement";
export const ENGAGEMENT_KEY_PREFIX = "stratovell-engagement:";
/** The workspace saved before multiple clients existed. Never renamed. */
export const LEGACY_WORKSPACE_KEY = "atlas-proposal-engine";
/**
 * Engagement #1's ID is fixed, so two tabs adopting the existing workspace at the same moment write the same entry and
 * the adoption is idempotent without a lock.
 */
export const LEGACY_ENGAGEMENT_ID = "eng_0000000000000001";
export const DELETED_MARKER_VERSION = 1_000_000;
export const ENGAGEMENT_ID = /^eng_[a-z0-9]{16}$/;

/** The Web Locks API, or a stand-in in tests. */
export interface LockManagerLike {
  request<T>(name: string, callback: () => T | Promise<T>): Promise<T>;
}

/** The lock every write to a workspace's saved copy runs under (src/store/tabSync.ts uses the same name). */
export const workspaceLockName = (key: string) => `stratovell-workspace:${key}`;

export interface EngagementEntry {
  /** "eng_" + 16 characters; never reused. */
  id: string;
  /** Where its workspace is saved. */
  key: string;
  /** The client the engagement was created or adopted for. One live engagement per client in a browser (D4). */
  clientId: string;
  /** The advisor's own name for the engagement; null shows the client's household name. */
  label: string | null;
  createdAt: string;
  archivedAt: string | null;
  /** Tombstone: the workspace was deleted; the entry stays so an old link or tab can't bring it back. */
  deletedAt: string | null;
}

export interface Registry {
  format: "stratovell-engagements";
  version: 1;
  entries: EngagementEntry[];
}

/**
 * Per-tab memory (sessionStorage) kept per engagement: a tab that switches client (a full page load in the same tab)
 * never finds the other client's open share or typed question. Unchanged in the sample and before any engagement exists.
 */
export const tabMemoryKey = (base: string, engagementId: string | null) => (engagementId ? `${base}:${engagementId}` : base);

export const keyForEngagement = (id: string) => (id === LEGACY_ENGAGEMENT_ID ? LEGACY_WORKSPACE_KEY : `${ENGAGEMENT_KEY_PREFIX}${id}`);

/** What a deleted engagement's key holds instead of its workspace. */
export function deletedMarker(engagementId: string, deletedAt: string): string {
  return JSON.stringify({ stratovellDeleted: { engagementId, deletedAt }, state: null, version: DELETED_MARKER_VERSION });
}

export function isDeletedMarker(raw: string | null | undefined): boolean {
  if (raw == null || !raw.includes('"stratovellDeleted"')) return false;
  try {
    const v = JSON.parse(raw) as { stratovellDeleted?: unknown; state?: unknown };
    return !!v && typeof v === "object" && !!v.stratovellDeleted && v.state === null;
  } catch {
    return false;
  }
}

/** The client a saved workspace holds, read without trusting it. */
export function clientIdOfWorkspace(raw: string | null): string | null {
  if (raw == null || isDeletedMarker(raw)) return null;
  try {
    const id = (JSON.parse(raw) as { state?: { client?: { id?: unknown } } })?.state?.client?.id;
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}

const isEntry = (e: unknown): e is EngagementEntry => {
  const x = e as Record<string, unknown>;
  return (
    !!x &&
    typeof x.id === "string" &&
    ENGAGEMENT_ID.test(x.id) &&
    typeof x.key === "string" &&
    typeof x.clientId === "string" &&
    (x.label === null || typeof x.label === "string") &&
    typeof x.createdAt === "string" &&
    (x.archivedAt === null || typeof x.archivedAt === "string") &&
    (x.deletedAt === null || typeof x.deletedAt === "string")
  );
};

/** The registry: null when this browser has none yet; not ok when it can't be read (never overwritten then). */
export function readRegistry(storage: Pick<StorageLike, "getItem">): { ok: true; registry: Registry | null } | { ok: false } {
  let raw: string | null;
  try {
    raw = storage.getItem(REGISTRY_KEY);
  } catch {
    return { ok: false };
  }
  if (raw == null) return { ok: true, registry: null };
  try {
    const v = JSON.parse(raw) as Partial<Registry>;
    if (v?.format !== "stratovell-engagements" || v.version !== 1 || !Array.isArray(v.entries) || !v.entries.every(isEntry)) return { ok: false };
    return { ok: true, registry: { format: "stratovell-engagements", version: 1, entries: v.entries } };
  } catch {
    return { ok: false };
  }
}

const emptyRegistry = (): Registry => ({ format: "stratovell-engagements", version: 1, entries: [] });

function writeRegistry(storage: StorageLike, reg: Registry): boolean {
  const text = JSON.stringify(reg);
  try {
    storage.setItem(REGISTRY_KEY, text);
    return storage.getItem(REGISTRY_KEY) === text;
  } catch {
    return false;
  }
}

/** Entries not deleted, newest first. */
export const liveEntries = (reg: Registry) => reg.entries.filter((e) => !e.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** The live engagement for a client, if any (D4: one per client ID). Enforced here only, so households can come later. */
export const engagementForClient = (reg: Registry, clientId: string): EngagementEntry | null => liveEntries(reg).find((e) => e.clientId === clientId) ?? null;

/**
 * Migration (section 5): on every load, before binding. Writes a registry if there is none, and adopts the workspace at
 * the legacy key as engagement #1 when it holds one that isn't listed yet. The workspace text is never rewritten.
 */
export function ensureAdopted(storage: StorageLike, now: Date): { ok: true; registry: Registry } | { ok: false } {
  const read = readRegistry(storage);
  if (!read.ok) return { ok: false };
  const reg = read.registry ?? emptyRegistry();
  let legacy: string | null;
  try {
    legacy = storage.getItem(LEGACY_WORKSPACE_KEY);
  } catch {
    return { ok: false };
  }
  const clientId = clientIdOfWorkspace(legacy);
  const listed = reg.entries.find((e) => e.key === LEGACY_WORKSPACE_KEY);
  let next = reg;
  if (clientId && !listed) {
    next = { ...reg, entries: [...reg.entries, { id: LEGACY_ENGAGEMENT_ID, key: LEGACY_WORKSPACE_KEY, clientId, label: null, createdAt: now.toISOString(), archivedAt: null, deletedAt: null }] };
  } else if (clientId && listed && !listed.deletedAt && listed.clientId !== clientId && !engagementForClient(reg, clientId)) {
    // A build released before this one only knows this key, and its Start a new client replaces the client in place:
    // the entry follows the workspace, so the list, restore routing and review links name the client it now holds.
    next = { ...reg, entries: reg.entries.map((e) => (e === listed ? { ...e, clientId } : e)) };
  }
  if (read.registry && next === reg) return { ok: true, registry: reg };
  return writeRegistry(storage, next) ? { ok: true, registry: next } : { ok: false };
}

export type EngagementStatus = "live" | "archived" | "deleted" | "missing";
export type Binding =
  | { kind: "sample"; key: string }
  /** No engagements in this browser yet: today's single workspace, including its first-visit behaviour. */
  | { kind: "legacy"; key: string }
  | { kind: "engagement"; engagementId: string; key: string; status: EngagementStatus };

function statusOf(storage: Pick<StorageLike, "getItem">, entry: EngagementEntry | undefined): EngagementStatus {
  if (!entry) return "missing";
  let raw: string | null = null;
  try {
    raw = storage.getItem(entry.key);
  } catch {
    raw = null;
  }
  if (entry.deletedAt || isDeletedMarker(raw)) return "deleted";
  if (raw == null) return "missing";
  return entry.archivedAt ? "archived" : "live";
}

const quiet = (fn: () => void) => {
  try {
    fn();
  } catch {
    /* not kept: binding still holds for this load */
  }
};

/**
 * Which engagement this tab works on, decided once at load: the sample when its flag is set; else `?e=` in the address;
 * else the engagement this tab had (a reload); else the one most recently opened in this browser; else the newest. A
 * named engagement that is deleted or not in this browser is still bound (and saves nothing): never another client.
 */
export function bindTab(opts: { storage: StorageLike; session: StorageLike | null; search: string }): Binding {
  const { storage, session } = opts;
  if (inSample(storage)) return { kind: "sample", key: SAMPLE_WORKSPACE_KEY };
  const read = readRegistry(storage);
  const entries = read.ok && read.registry ? read.registry.entries : [];
  const byId = (id: string | null | undefined) => (id && ENGAGEMENT_ID.test(id) ? id : null);
  let fromUrl: string | null = null;
  try {
    fromUrl = byId(new URLSearchParams(opts.search).get("e"));
  } catch {
    fromUrl = null;
  }
  let fromTab: string | null = null;
  quiet(() => void (fromTab = byId(session?.getItem(TAB_ENGAGEMENT_KEY))));
  let last: string | null = null;
  quiet(() => void (last = byId(storage.getItem(LAST_ENGAGEMENT_KEY))));
  const known = (id: string | null) => (id ? entries.find((e) => e.id === id) : undefined);
  const bindable = (id: string | null) => {
    const s = statusOf(storage, known(id));
    return s === "live" || s === "archived";
  };
  const chosen = fromUrl ?? fromTab ?? (bindable(last) ? last : null) ?? (read.ok && read.registry ? liveEntries(read.registry).find((e) => bindable(e.id))?.id ?? null : null);
  if (!chosen) return { kind: "legacy", key: LEGACY_WORKSPACE_KEY };
  const entry = known(chosen);
  const status = statusOf(storage, entry);
  quiet(() => session?.setItem(TAB_ENGAGEMENT_KEY, chosen));
  if (status === "live" || status === "archived") quiet(() => storage.setItem(LAST_ENGAGEMENT_KEY, chosen));
  return { kind: "engagement", engagementId: chosen, key: entry?.key ?? keyForEngagement(chosen), status };
}

export interface RegistryDeps {
  storage: StorageLike;
  /** Web Locks; destructive operations are refused without them. */
  locks: LockManagerLike | null;
  now?: () => Date;
  newId?: () => string;
}

export type RegistryResult<T = object> = ({ ok: true } & T) | { ok: false; code: RegistryCode; error: string };
export type RegistryCode = "no_locks" | "registry_unreadable" | "registry_write_failed" | "not_found" | "client_exists" | "blocked" | "marker_failed" | "write_failed" | "exists" | "changed" | "client_mismatch";

const fail = (code: RegistryCode, error: string) => ({ ok: false as const, code, error });
const UNREADABLE = fail("registry_unreadable", "This browser's list of clients couldn't be read, so nothing was changed.");
const WRITE_FAILED = fail("registry_write_failed", "This browser couldn't save its list of clients, so nothing was changed.");

function newEngagementId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return `eng_${Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("")}`;
}

const underLock = <T>(deps: RegistryDeps, name: string, op: () => T | Promise<T>): Promise<T> => (deps.locks ? deps.locks.request(name, op) : Promise.resolve().then(op));

/** Changes one entry under the registry lock. */
function updateEntry(deps: RegistryDeps, id: string, change: (e: EngagementEntry) => EngagementEntry): Promise<RegistryResult<{ entry: EngagementEntry }>> {
  return underLock(deps, REGISTRY_LOCK, () => {
    const read = readRegistry(deps.storage);
    if (!read.ok || !read.registry) return UNREADABLE;
    const entry = read.registry.entries.find((e) => e.id === id && !e.deletedAt);
    if (!entry) return fail("not_found", "That engagement isn't in this browser.");
    const next = change(entry);
    if (!writeRegistry(deps.storage, { ...read.registry, entries: read.registry.entries.map((e) => (e.id === id ? next : e)) })) return WRITE_FAILED;
    return { ok: true as const, entry: next };
  });
}

/**
 * A new engagement: its workspace written and read back first, then its entry. If the entry can't be saved, the
 * workspace written for it is removed again. Refused when a live engagement already holds the client (D4).
 */
export function createEngagement(deps: RegistryDeps, opts: { workspaceText: string; clientId: string; label?: string | null }): Promise<RegistryResult<{ entry: EngagementEntry }>> {
  const now = (deps.now ?? (() => new Date()))();
  return underLock(deps, REGISTRY_LOCK, () => {
    const read = readRegistry(deps.storage);
    if (!read.ok) return UNREADABLE;
    const reg = read.registry ?? emptyRegistry();
    if (engagementForClient(reg, opts.clientId)) return fail("client_exists", "This client already has an engagement in this browser. Open it from the client list instead.");
    const id = (deps.newId ?? newEngagementId)();
    const key = keyForEngagement(id);
    if (reg.entries.some((e) => e.id === id) || deps.storage.getItem(key) != null) return fail("exists", "A new engagement couldn't be given an unused name. Nothing was changed; try again.");
    try {
      deps.storage.setItem(key, opts.workspaceText);
      if (deps.storage.getItem(key) !== opts.workspaceText) throw new Error("the new workspace didn't read back the same");
    } catch (err) {
      quiet(() => deps.storage.removeItem(key));
      return fail("write_failed", `This browser couldn't save the new engagement (${(err as Error).message}). Nothing was changed.`);
    }
    const entry: EngagementEntry = { id, key, clientId: opts.clientId, label: opts.label?.trim() || null, createdAt: now.toISOString(), archivedAt: null, deletedAt: null };
    if (!writeRegistry(deps.storage, { ...reg, entries: [...reg.entries, entry] })) {
      quiet(() => deps.storage.removeItem(key));
      return WRITE_FAILED;
    }
    return { ok: true as const, entry };
  });
}

export const renameEngagement = (deps: RegistryDeps, id: string, label: string | null) => updateEntry(deps, id, (e) => ({ ...e, label: label?.trim() || null }));

export const setArchived = (deps: RegistryDeps, id: string, archived: boolean) =>
  updateEntry(deps, id, (e) => ({ ...e, archivedAt: archived ? (deps.now ?? (() => new Date()))().toISOString() : null }));

/**
 * Deletes an engagement: its workspace is replaced by the deleted marker (read back), then its entry is tombstoned, inside
 * the engagement's own Web Lock and then the registry's, so no save of that workspace can land between them. Refused,
 * changing nothing, without Web Locks or when the caller found a reason it isn't safe (`blockers`).
 */
export function deleteEngagement(deps: RegistryDeps, id: string, opts: { blockers: string[] }): Promise<RegistryResult> {
  if (!deps.locks) return Promise.resolve(fail("no_locks", "This browser can't coordinate Stratovell's tabs (no Web Locks), so deleting isn't safe here. Nothing was deleted."));
  if (opts.blockers.length) return Promise.resolve(fail("blocked", opts.blockers.join(" ")));
  const at = (deps.now ?? (() => new Date()))().toISOString();
  const read = readRegistry(deps.storage);
  if (!read.ok || !read.registry) return Promise.resolve(UNREADABLE);
  const entry = read.registry.entries.find((e) => e.id === id && !e.deletedAt);
  if (!entry) return Promise.resolve(fail("not_found", "That engagement isn't in this browser."));
  return underLock(deps, workspaceLockName(entry.key), () =>
    underLock(deps, REGISTRY_LOCK, () => {
      const now = readRegistry(deps.storage);
      if (!now.ok || !now.registry) return UNREADABLE;
      const current = now.registry.entries.find((e) => e.id === id && !e.deletedAt);
      if (!current) return fail("not_found", "That engagement isn't in this browser.");
      const before = deps.storage.getItem(current.key);
      const marker = deletedMarker(id, at);
      try {
        deps.storage.setItem(current.key, marker);
        if (deps.storage.getItem(current.key) !== marker) throw new Error("the deletion didn't read back the same");
      } catch (err) {
        quiet(() => (before == null ? deps.storage.removeItem(current.key) : deps.storage.setItem(current.key, before)));
        return fail("marker_failed", `This browser couldn't delete the engagement (${(err as Error).message}). Nothing was deleted.`);
      }
      // The marker alone already stops every save. If the tombstone can't be written, the list still reads the marker.
      writeRegistry(deps.storage, { ...now.registry, entries: now.registry.entries.map((e) => (e.id === id ? { ...e, deletedAt: at } : e)) });
      return { ok: true as const };
    })
  );
}

/** Where a backup for this client goes: a new engagement, or (if the advisor confirms) over the same client's (D4). */
export function restoreDestination(reg: Registry, backupClientId: string): { kind: "new" } | { kind: "replace"; entry: EngagementEntry } {
  const entry = engagementForClient(reg, backupClientId);
  return entry ? { kind: "replace", entry } : { kind: "new" };
}

/**
 * Replaces an engagement's workspace with a restored backup of the same client (section 4.5): pinned to the workspace
 * the advisor previewed (`shown`), inside the engagement's Web Lock and then the registry's, written and read back, the
 * previous text put back if it doesn't read back the same. Refused, changing nothing, without Web Locks, with blockers,
 * for another client's backup, or when the workspace changed since the preview.
 */
export function replaceEngagementWorkspace(deps: RegistryDeps, id: string, opts: { text: string; shown: string; blockers?: string[]; label?: string | null }): Promise<RegistryResult> {
  if (!deps.locks) return Promise.resolve(fail("no_locks", "This browser can't coordinate Stratovell's tabs (no Web Locks), so replacing a client isn't safe here. Nothing was changed."));
  if (opts.blockers?.length) return Promise.resolve(fail("blocked", opts.blockers.join(" ")));
  const read = readRegistry(deps.storage);
  if (!read.ok || !read.registry) return Promise.resolve(UNREADABLE);
  const entry = read.registry.entries.find((e) => e.id === id && !e.deletedAt);
  if (!entry) return Promise.resolve(fail("not_found", "That engagement isn't in this browser."));
  return underLock(deps, workspaceLockName(entry.key), () =>
    underLock(deps, REGISTRY_LOCK, () => {
      const now = readRegistry(deps.storage);
      if (!now.ok || !now.registry) return UNREADABLE;
      const current = now.registry.entries.find((e) => e.id === id && !e.deletedAt);
      if (!current) return fail("not_found", "That engagement isn't in this browser.");
      if (clientIdOfWorkspace(opts.text) !== current.clientId) return fail("client_mismatch", "This backup is another client's, so it can't replace this engagement. Restore it as a new client instead.");
      const before = deps.storage.getItem(current.key);
      if (before !== opts.shown) return fail("changed", "This client's workspace changed after the preview (another tab saved it). Nothing was replaced; preview the backup again.");
      try {
        deps.storage.setItem(current.key, opts.text);
        if (deps.storage.getItem(current.key) !== opts.text) throw new Error("the restored workspace didn't read back the same");
      } catch (err) {
        quiet(() => (before == null ? deps.storage.removeItem(current.key) : deps.storage.setItem(current.key, before)));
        return fail("write_failed", `This browser couldn't save the restored workspace (${(err as Error).message}). Nothing was replaced.`);
      }
      // UI polish PR 7: the backup's name for the client in the list, in the same locked operation. A backup without
      // one keeps the current name. If the list can't be saved, the previous workspace (and list) is put back.
      const label = opts.label?.trim() || null;
      if (label && label !== current.label) {
        const listBefore = deps.storage.getItem(REGISTRY_KEY);
        if (!writeRegistry(deps.storage, { ...now.registry, entries: now.registry.entries.map((e) => (e.id === id ? { ...e, label } : e)) })) {
          quiet(() => (listBefore == null ? deps.storage.removeItem(REGISTRY_KEY) : deps.storage.setItem(REGISTRY_KEY, listBefore)));
          quiet(() => (before == null ? deps.storage.removeItem(current.key) : deps.storage.setItem(current.key, before)));
          return fail("registry_write_failed", "This browser couldn't save its list of clients, so the backup wasn't restored. Nothing was replaced.");
        }
      }
      return { ok: true as const };
    })
  );
}

/**
 * Final usability task 6: the advisor and firm-branding fields a new engagement keeps from the one it is started after
 * (D2: firm settings stay in each workspace). An allow-list: nothing else of the advisor object, and nothing of the
 * client, is ever carried.
 */
export const FIRM_ADVISOR_FIELDS = ["id", "name", "email", "firmName", "phone", "logoDataUrl", "accentColor", "licenseNumbers", "jurisdictions"] as const satisfies readonly (keyof AdvisorProfile)[];
type FirmField = (typeof FIRM_ADVISOR_FIELDS)[number];

const isText = (x: unknown): x is string => typeof x === "string";
const isTextList = (x: unknown): x is string[] => Array.isArray(x) && x.every((i) => typeof i === "string");
/** Each allow-listed field's check: the same checks the PDF route applies to a logo and an accent. */
const FIELD_OK: Record<FirmField, (x: unknown) => boolean> = {
  id: isText,
  name: isText,
  email: isText,
  firmName: isText,
  phone: isText,
  logoDataUrl: (x) => checkLogoDataUrl(x).ok,
  accentColor: isValidAccentColor,
  licenseNumbers: isTextList,
  jurisdictions: isTextList,
};

/** A fresh advisor built from the allow-listed fields only; null when there is no advisor (no ID) to carry. */
export function carriedAdvisor(value: unknown): AdvisorProfile | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== "string" || !v.id) return null;
  // The required text fields start empty; a field that fails its check is left out (never copied unchecked).
  const out: Record<string, unknown> = { name: "", email: "", firmName: "" };
  for (const k of FIRM_ADVISOR_FIELDS) if (FIELD_OK[k](v[k])) out[k] = Array.isArray(v[k]) ? [...(v[k] as string[])] : v[k];
  return out as unknown as AdvisorProfile;
}

/**
 * The engagement a new client copies its firm from. Today's order: the one opened last in this browser, then the
 * newest. Task 6: the first in that order whose firm is the advisor's own wins, so the fictional sample firm (seeded
 * into the advisor's key on a first visit) never replaces it; else the first whose firm can be copied; else today's
 * choice. `firmOf` is the copy's own read (version-gated, allow-listed: firmOfWorkspace), so an engagement whose firm
 * wouldn't be copied is never chosen for it. The sample's own key is never in the registry, so it is never a source.
 */
export function firmSource(reg: Registry, firmOf: (key: string) => AdvisorProfile | null, lastOpened: string | null): EngagementEntry | null {
  const live = liveEntries(reg);
  const last = live.find((e) => e.id === lastOpened);
  const order = last ? [last, ...live.filter((e) => e !== last)] : live;
  const firms = order.map((e) => {
    try {
      return firmOf(e.key);
    } catch {
      return null;
    }
  });
  const own = firms.findIndex((a) => !!a && isCustomFirm(a));
  const readable = firms.findIndex((a) => !!a);
  return order[own >= 0 ? own : readable >= 0 ? readable : 0] ?? null;
}

/** When each engagement was last opened in this browser (the client list's "Last opened"); informational only. */
export const OPENED_KEY = "stratovell-engagement-opened";

export function readOpened(storage: Pick<StorageLike, "getItem">): Record<string, string> {
  try {
    const v = JSON.parse(storage.getItem(OPENED_KEY) ?? "{}") as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((kv): kv is [string, string] => ENGAGEMENT_ID.test(kv[0]) && typeof kv[1] === "string"));
  } catch {
    return {};
  }
}

export function recordOpened(storage: StorageLike, id: string, now: Date): void {
  quiet(() => storage.setItem(OPENED_KEY, JSON.stringify({ ...readOpened(storage), [id]: now.toISOString() })));
}
