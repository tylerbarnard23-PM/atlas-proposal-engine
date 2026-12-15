import type { SecurityIdentifiers } from "@/domain/classification";
import { rateGate, type SourceDeps } from "./http";

// OpenFIGI (PR 3, owner L3 of 14 December 2026): identifiers first. Permission to use FIGI identifiers is not
// permission to retain, redistribute or transmit OpenFIGI's descriptive fields, so the FIGI, composite FIGI and
// share-class FIGI are copied out of each answer and everything else is dropped here, at the parse boundary.
// Unauthenticated use: no key, at most 10 jobs a request and 25 requests a minute.

export const OPENFIGI_URL = "https://api.openfigi.com/v3/mapping";
export const OPENFIGI_MIN_INTERVAL_MS = 2400;
export const OPENFIGI_JOBS_PER_REQUEST = 10;

export interface LookupIdentifier {
  type: "ticker" | "isin" | "cusip" | "figi";
  value: string;
}

export type FigiResult =
  | { ok: true; identifiers: Pick<SecurityIdentifiers, "figi" | "compositeFigi" | "shareClassFigi"> }
  | { ok: false; reason: "not_found" | "ambiguous" }
  | { ok: false; reason: "unavailable"; detail: string };

export interface OpenFigi {
  map(ids: LookupIdentifier[]): Promise<FigiResult[]>;
}

// PR 6c-1: a FIGI is looked up as OpenFIGI's global identifier.
const ID_TYPE = { ticker: "TICKER", isin: "ID_ISIN", cusip: "ID_CUSIP", figi: "ID_BB_GLOBAL" } as const;
const FIGI = /^[A-Z0-9]{12}$/;
const figiOf = (v: unknown): string | undefined => (typeof v === "string" && FIGI.test(v) ? v : undefined);

// Launch probe (docs/evidence/openfigi-live-2026-12-15): OpenFIGI writes a US share class with a slash (BRK/B), and
// answers BRK.B with nothing. Only the request is rewritten; the identifier recorded is the one given.
const US_SHARE_CLASS = /^([A-Z]{1,5})\.([A-Z])$/;
const job = (id: LookupIdentifier) => {
  const idValue = id.value.trim().toUpperCase();
  return id.type === "ticker" ? { idType: ID_TYPE.ticker, idValue: idValue.replace(US_SHARE_CLASS, "$1/$2"), exchCode: "US" } : { idType: ID_TYPE[id.type], idValue };
};

/** One job's answer, reduced to the three identifiers. */
function identifiersOf(item: unknown): FigiResult {
  const data = (item as { data?: unknown })?.data;
  if (!Array.isArray(data) || data.length === 0) {
    const error = (item as { error?: unknown })?.error;
    // "Invalid idValue format." means no such identifier, which is an answer; any other error means it couldn't be checked.
    if (typeof error === "string" && /^invalid\b/i.test(error.trim())) return { ok: false, reason: "not_found" };
    return error ? { ok: false, reason: "unavailable", detail: "OpenFIGI couldn't map this identifier." } : { ok: false, reason: "not_found" };
  }
  const rows = data.map((d) => ({ figi: figiOf(d?.figi), composite: figiOf(d?.compositeFIGI) ?? figiOf(d?.figi), shareClass: figiOf(d?.shareClassFIGI) }));
  const composites = new Set(rows.map((r) => r.composite));
  if (composites.size !== 1 || rows.some((r) => !r.composite)) return { ok: false, reason: "ambiguous" };
  const [composite] = composites;
  const pick = rows.find((r) => r.figi === composite) ?? rows[0];
  if (!pick.figi) return { ok: false, reason: "not_found" };
  return { ok: true, identifiers: { figi: pick.figi, compositeFigi: composite, ...(pick.shareClass ? { shareClassFigi: pick.shareClass } : {}) } };
}

export function createOpenFigi(deps: SourceDeps): OpenFigi {
  const gate = rateGate(deps, OPENFIGI_MIN_INTERVAL_MS);
  return {
    async map(ids) {
      const out: FigiResult[] = [];
      for (let i = 0; i < ids.length; i += OPENFIGI_JOBS_PER_REQUEST) {
        const batch = ids.slice(i, i + OPENFIGI_JOBS_PER_REQUEST);
        const unavailable = (detail: string): FigiResult[] => batch.map(() => ({ ok: false, reason: "unavailable", detail }));
        const answers = await gate(async (): Promise<FigiResult[]> => {
          let r;
          try {
            r = await deps.fetch(OPENFIGI_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(batch.map(job)) });
          } catch {
            return unavailable("OpenFIGI couldn't be reached.");
          }
          if (!r.ok) return unavailable(`OpenFIGI answered ${r.status}.`);
          let parsed: unknown;
          try {
            parsed = JSON.parse(await r.text());
          } catch {
            return unavailable("OpenFIGI sent an answer Stratovell couldn't read.");
          }
          if (!Array.isArray(parsed) || parsed.length !== batch.length) return unavailable("OpenFIGI's answer didn't match the request.");
          return parsed.map(identifiersOf);
        });
        out.push(...answers);
      }
      return out;
    },
  };
}

/** How long a found, not-found or ambiguous answer is kept. An unavailable answer is never kept. */
export const OPENFIGI_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHED = 2000;

/** Keeps definitive answers per identifier, and sends only the identifiers it doesn't have. */
export function cachedOpenFigi(figi: OpenFigi, now: () => number, ttlMs = OPENFIGI_CACHE_TTL_MS): OpenFigi {
  const entries = new Map<string, { at: number; value: FigiResult }>();
  const keyOf = (id: LookupIdentifier) => JSON.stringify(job(id));
  return {
    async map(ids) {
      const out: (FigiResult | undefined)[] = ids.map((id) => {
        const hit = entries.get(keyOf(id));
        return hit && now() - hit.at < ttlMs ? hit.value : undefined;
      });
      const missing = ids.map((id, i) => ({ id, i })).filter((m) => !out[m.i]);
      if (missing.length) {
        const answers = await figi.map(missing.map((m) => m.id));
        missing.forEach((m, n) => {
          const value = answers[n];
          out[m.i] = value;
          if (value.ok || value.reason !== "unavailable") {
            const key = keyOf(m.id);
            entries.delete(key);
            if (entries.size >= MAX_CACHED) entries.delete(entries.keys().next().value as string);
            entries.set(key, { at: now(), value });
          }
        });
      }
      return out as FigiResult[];
    },
  };
}
