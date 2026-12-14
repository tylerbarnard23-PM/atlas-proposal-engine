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

const job = (id: LookupIdentifier) => {
  const idValue = id.value.trim().toUpperCase();
  return id.type === "ticker" ? { idType: ID_TYPE.ticker, idValue, exchCode: "US" } : { idType: ID_TYPE[id.type], idValue };
};

/** One job's answer, reduced to the three identifiers. */
function identifiersOf(item: unknown): FigiResult {
  const data = (item as { data?: unknown })?.data;
  if (!Array.isArray(data) || data.length === 0) {
    return (item as { error?: unknown })?.error ? { ok: false, reason: "unavailable", detail: "OpenFIGI couldn't map this identifier." } : { ok: false, reason: "not_found" };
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
