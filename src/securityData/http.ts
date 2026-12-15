// Shared plumbing for the public-source adapters (PR 3). Server only. Each adapter takes these as injected
// dependencies, so tests answer from fixtures and a virtual clock, and nothing here reaches the network on its own.

export interface FetchReply {
  ok: boolean;
  status: number;
  text(): Promise<string>;
}
export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<FetchReply>;

export interface SourceDeps {
  fetch: FetchLike;
  /** Milliseconds since the epoch. */
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

/** Spaces calls at least `minIntervalMs` apart, in the order they were asked for. */
export function rateGate(deps: Pick<SourceDeps, "now" | "sleep">, minIntervalMs: number) {
  let last = -Infinity;
  let queue: Promise<void> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(async () => {
      const wait = last + minIntervalMs - deps.now();
      if (wait > 0) await deps.sleep(wait);
      last = deps.now();
    });
    queue = run.catch(() => {});
    return run.then(task);
  };
}

/** A small time-limited cache of successful answers. Failures are never cached. */
export function ttlCache<T>(now: () => number, ttlMs: number, maxEntries = 500) {
  const entries = new Map<string, { at: number; value: T }>();
  return {
    async get(key: string, load: () => Promise<T>): Promise<T> {
      const hit = entries.get(key);
      if (hit && now() - hit.at < ttlMs) return hit.value;
      const value = await load();
      if (entries.size >= maxEntries) entries.delete(entries.keys().next().value as string);
      entries.set(key, { at: now(), value });
      return value;
    },
  };
}

/** A source that answered with an error or couldn't be reached. Distinct from "not found". */
export class SourceUnavailable extends Error {
  constructor(readonly detail: string) {
    super(detail);
  }
}

/** A request to a public source is given up after this long, and reported as "couldn't be reached". */
export const SOURCE_TIMEOUT_MS = 10_000;

export const defaultDeps = (opts: { timeoutMs?: number } = {}): SourceDeps => ({
  fetch: async (url, init) => {
    const signal = AbortSignal.timeout(opts.timeoutMs ?? SOURCE_TIMEOUT_MS);
    const r = await globalThis.fetch(url, { method: init?.method ?? "GET", headers: init?.headers, body: init?.body, cache: "no-store", signal });
    return { ok: r.ok, status: r.status, text: () => r.text() };
  },
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});
