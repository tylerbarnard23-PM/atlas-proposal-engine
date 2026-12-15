import type { FundExposure, IndustryClassification } from "@/domain/classification";
import type { CountryCode } from "@/domain/types";
import { sicIndustry } from "@/engines/securityClassification";
import { parseNport } from "./nport";
import { rateGate, SourceUnavailable, ttlCache, type SourceDeps } from "./http";

// SEC EDGAR (PR 3, owner L4 of 14 December 2026). The SEC asks automated clients to identify themselves with a
// contact in the User-Agent. That contact is configuration only (STRATOVELL_SEC_USER_AGENT, or the older
// SEC_USER_AGENT); none is invented or shipped, and without one no SEC request is made at all.

/** At most 8 requests a second, well under the SEC's published limit of 10. */
export const SEC_MIN_INTERVAL_MS = 125;
const LIST_TTL_MS = 24 * 60 * 60 * 1000;
const SUBMISSIONS_TTL_MS = 60 * 60 * 1000;
const NPORT_TTL_MS = 24 * 60 * 60 * 1000;
/** How many of a trust's recent NPORT-P filings are searched for the fund's own series. */
const MAX_NPORT_FILINGS = 12;

const COMPANY_TICKERS = "https://www.sec.gov/files/company_tickers.json";
const FUND_TICKERS = "https://www.sec.gov/files/company_tickers_mf.json";

/** EDGAR's state codes for the fifty states and DC. Any other code (a territory or a foreign code) is kept as EDGAR's own code. */
const US_STATES = new Set(
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" ")
);

/** The configured SEC contact, or null. Never a default. */
export function secUserAgent(env: Record<string, string | undefined>): string | null {
  const raw = [env.STRATOVELL_SEC_USER_AGENT, env.SEC_USER_AGENT].find((v) => v !== undefined && v.trim() !== "");
  if (raw === undefined) return null;
  const v = raw.trim();
  // eslint-disable-next-line no-control-regex
  return v.length > 200 || /[\u0000-\u001f\u007f]/.test(v) ? null : v;
}

/** Where EDGAR says the business address is: a country only when the code is a US state, otherwise EDGAR's code. */
export function edgarLocation(code: string | undefined): { issuerCountry?: CountryCode; issuerLocationCode?: string } {
  const c = code?.trim().toUpperCase();
  if (!c) return {};
  return US_STATES.has(c) ? { issuerCountry: "US" } : { issuerLocationCode: c };
}

export type SecLookup =
  | { ok: true; kind: "company"; cik: string; issuerName: string; industry?: IndustryClassification; issuerCountry?: CountryCode; issuerLocationCode?: string; retrievedAt: string }
  | { ok: true; kind: "fund"; cik: string; seriesId: string; classId: string; issuerName: string; fund?: FundExposure; fundNote?: string; retrievedAt: string }
  | { ok: false; reason: "no_contact" | "not_listed" }
  | { ok: false; reason: "unavailable"; detail: string };

export interface SecEdgar {
  lookupTicker(ticker: string): Promise<SecLookup>;
}

interface Submissions {
  name?: string;
  sic?: string;
  sicDescription?: string;
  addresses?: { business?: { stateOrCountry?: string } };
  filings?: { recent?: { accessionNumber?: string[]; form?: string[] } };
}

const pad = (cik: number | string) => String(cik).replace(/^0+/, "").padStart(10, "0");

export function createSecEdgar(deps: SourceDeps & { userAgent: string | null }): SecEdgar {
  const gate = rateGate(deps, SEC_MIN_INTERVAL_MS);
  const lists = ttlCache<unknown>(deps.now, LIST_TTL_MS, 4);
  const submissions = ttlCache<Submissions>(deps.now, SUBMISSIONS_TTL_MS);
  const nport = ttlCache<string | null>(deps.now, NPORT_TTL_MS);

  const get = (url: string, missingOk = false): Promise<string | null> =>
    gate(async () => {
      let r;
      try {
        r = await deps.fetch(url, { headers: { "User-Agent": deps.userAgent!, Accept: "application/json, application/xml" } });
      } catch {
        throw new SourceUnavailable("SEC EDGAR couldn't be reached.");
      }
      if (missingOk && r.status === 404) return null;
      if (!r.ok) throw new SourceUnavailable(`SEC EDGAR answered ${r.status}.`);
      return r.text();
    });
  const getJson = async <T>(url: string): Promise<T> => {
    const text = await get(url);
    try {
      return JSON.parse(text ?? "") as T;
    } catch {
      throw new SourceUnavailable("SEC EDGAR sent an answer Stratovell couldn't read.");
    }
  };

  async function findFund(ticker: string) {
    const list = (await lists.get(FUND_TICKERS, () => getJson(FUND_TICKERS))) as { fields?: string[]; data?: unknown[][] };
    const f = list.fields ?? [];
    const [ci, si, cl, sy] = ["cik", "seriesId", "classId", "symbol"].map((k) => f.indexOf(k));
    if ([ci, si, cl, sy].some((i) => i < 0)) throw new SourceUnavailable("SEC EDGAR's fund list has an unexpected shape.");
    const row = (list.data ?? []).find((r) => String(r[sy]).toUpperCase() === ticker);
    return row ? { cik: pad(row[ci] as number), seriesId: String(row[si]), classId: String(row[cl]) } : null;
  }
  async function findCompany(ticker: string) {
    const list = (await lists.get(COMPANY_TICKERS, () => getJson(COMPANY_TICKERS))) as Record<string, { cik_str: number; ticker: string }>;
    const row = Object.values(list).find((r) => r?.ticker?.toUpperCase() === ticker);
    return row ? pad(row.cik_str) : null;
  }
  const submissionsOf = (cik: string) => submissions.get(cik, () => getJson<Submissions>(`https://data.sec.gov/submissions/CIK${cik}.json`));

  async function fundExposure(cik: string, seriesId: string, s: Submissions): Promise<{ fund?: FundExposure; fundNote?: string }> {
    const recent = s.filings?.recent ?? {};
    const filings = (recent.form ?? []).map((form, i) => ({ form, accession: recent.accessionNumber?.[i] })).filter((f) => f.form === "NPORT-P" && f.accession);
    for (const f of filings.slice(0, MAX_NPORT_FILINGS)) {
      const url = `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${f.accession!.replace(/-/g, "")}/primary_doc.xml`;
      const xml = await nport.get(url, () => get(url, true));
      const parsed = xml ? parseNport(xml) : null;
      if (!parsed || parsed.seriesId !== seriesId) continue;
      return parsed.exposure.ok ? { fund: parsed.exposure.fund } : { fundNote: parsed.exposure.reason };
    }
    return { fundNote: `No N-PORT filing for series ${seriesId} was found in the trust's recent filings.` };
  }

  return {
    async lookupTicker(input) {
      if (!deps.userAgent) return { ok: false, reason: "no_contact" };
      const ticker = input.trim().toUpperCase().replace(/\./g, "-");
      const retrievedAt = new Date(deps.now()).toISOString();
      try {
        const fund = await findFund(ticker);
        if (fund) {
          const s = await submissionsOf(fund.cik);
          return { ok: true, kind: "fund", ...fund, issuerName: s.name ?? "", ...(await fundExposure(fund.cik, fund.seriesId, s)), retrievedAt };
        }
        const cik = await findCompany(ticker);
        if (!cik) return { ok: false, reason: "not_listed" };
        const s = await submissionsOf(cik);
        const industry = sicIndustry(s.sic ?? "", s.sicDescription ?? "");
        return { ok: true, kind: "company", cik, issuerName: s.name ?? "", ...(industry ? { industry } : {}), ...edgarLocation(s.addresses?.business?.stateOrCountry), retrievedAt };
      } catch (e) {
        if (e instanceof SourceUnavailable) return { ok: false, reason: "unavailable", detail: e.detail };
        throw e;
      }
    },
  };
}
