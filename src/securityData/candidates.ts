import type { IndustryClassification, SecurityIdentifiers } from "@/domain/classification";
import { defaultDeps, type FetchLike, type SourceDeps } from "./http";
import { createOpenFigi, type OpenFigi } from "./openFigi";
import { createSecEdgar, secUserAgent, type SecEdgar } from "./secEdgar";
import figiMapping from "./recorded/openfigi-mapping.json";
import companyTickers from "./recorded/company_tickers.json";
import fundTickers from "./recorded/company_tickers_mf.json";
import cik1 from "./recorded/CIK0009990001.json";
import cik2 from "./recorded/CIK0009990002.json";
import cik4 from "./recorded/CIK0009990004.json";

// PR 6c-1 (EVIDENCE_BASED_PROPOSALS.md 8.3): a security Claude proposes outside the holdings must resolve from public
// identifiers, so Claude can't invent one. Only the identifier Claude gave is sent: never a client, account, value or
// note. OpenFIGI answers are reduced to identifiers at its parse boundary (L3); the issuer name and SIC come from SEC
// EDGAR. "Couldn't be checked" (a source off or unreachable) is never reported as "doesn't exist".

export interface CandidateIdentifier {
  type: "ticker" | "isin" | "cusip" | "figi";
  value: string;
}

export type CandidateResolution =
  | {
      status: "resolved";
      identifier: CandidateIdentifier;
      identifiers: SecurityIdentifiers;
      issuerName?: string;
      industry?: IndustryClassification;
      sources: { source: "openfigi" | "sec_edgar"; retrievedAt: string }[];
    }
  | { status: "not_found" | "ambiguous"; identifier: CandidateIdentifier }
  | { status: "unavailable"; identifier: CandidateIdentifier; detail: string };

export interface CandidateResolver {
  resolve(id: CandidateIdentifier): Promise<CandidateResolution>;
}

export const normalizeIdentifier = (id: CandidateIdentifier): CandidateIdentifier => ({ type: id.type, value: id.value.trim().toUpperCase() });
export const candidateKey = (id: CandidateIdentifier) => {
  const n = normalizeIdentifier(id);
  return `${n.type}:${n.value}`;
};

export function createCandidateResolver(deps: { sec: SecEdgar; figi: OpenFigi; now: () => number }): CandidateResolver {
  return {
    async resolve(raw) {
      const identifier = normalizeIdentifier(raw);
      const [f] = await deps.figi.map([identifier]);
      const s = identifier.type === "ticker" ? await deps.sec.lookupTicker(identifier.value) : null;
      const identifiers: SecurityIdentifiers = {};
      const sources: { source: "openfigi" | "sec_edgar"; retrievedAt: string }[] = [];
      let issuerName: string | undefined;
      let industry: IndustryClassification | undefined;
      if (f.ok) {
        Object.assign(identifiers, f.identifiers);
        sources.push({ source: "openfigi", retrievedAt: new Date(deps.now()).toISOString() });
      }
      if (s?.ok) {
        identifiers.cik = s.cik;
        if (s.kind === "fund") Object.assign(identifiers, { seriesId: s.seriesId, classId: s.classId });
        issuerName = s.issuerName || undefined;
        if (s.kind === "company" && s.industry) industry = s.industry;
        sources.push({ source: "sec_edgar", retrievedAt: s.retrievedAt });
      }
      if (sources.length) return { status: "resolved", identifier, identifiers, ...(issuerName ? { issuerName } : {}), ...(industry ? { industry } : {}), sources };
      const figiDown = !f.ok && f.reason === "unavailable";
      const secDown = !!s && !s.ok && (s.reason === "unavailable" || s.reason === "no_contact");
      if (!f.ok && f.reason === "ambiguous") return { status: "ambiguous", identifier };
      // Not found only when every source that would be asked answered; otherwise it couldn't be checked.
      if (figiDown) return { status: "unavailable", identifier, detail: !f.ok && f.reason === "unavailable" ? f.detail : "OpenFIGI couldn't be reached." };
      if (secDown) return { status: "unavailable", identifier, detail: s && !s.ok && s.reason === "no_contact" ? "SEC EDGAR isn't configured here (no contact set)." : "SEC EDGAR couldn't be reached." };
      return { status: "not_found", identifier };
    },
  };
}

/** The committed synthetic responses (fictional tickers, in each source's published shape). No request leaves. */
export function recordedSecurityFetch(): FetchLike {
  const reply = (status: number, value: unknown) => ({ ok: status >= 200 && status < 300, status, text: async () => (typeof value === "string" ? value : JSON.stringify(value)) });
  const submissions: Record<string, unknown> = { CIK0009990001: cik1, CIK0009990002: cik2, CIK0009990004: cik4 };
  const mapping = figiMapping as Record<string, unknown>;
  return async (url, init) => {
    if (url === "https://www.sec.gov/files/company_tickers.json") return reply(200, companyTickers);
    if (url === "https://www.sec.gov/files/company_tickers_mf.json") return reply(200, fundTickers);
    const m = /^https:\/\/data\.sec\.gov\/submissions\/(CIK\d{10})\.json$/.exec(url);
    if (m) return m[1] in submissions ? reply(200, submissions[m[1]]) : reply(404, "Not found");
    if (url === "https://api.openfigi.com/v3/mapping" && init?.method === "POST") {
      const jobs = JSON.parse(init.body ?? "[]") as { idType: string; idValue: string }[];
      return reply(200, jobs.map((j) => mapping[`${j.idType}:${j.idValue}`] ?? { warning: "No identifier found." }));
    }
    return reply(404, "Not found");
  };
}

const off = (detail: string): CandidateResolver => ({ resolve: async (id) => ({ status: "unavailable", identifier: normalizeIdentifier(id), detail }) });

/**
 * The resolver for this environment: `live` (the public sources; SEC EDGAR only with the configured contact),
 * `recorded` (the committed synthetic responses), otherwise off.
 */
export function candidateResolverFor(env: Record<string, string | undefined>, deps: SourceDeps = defaultDeps()): CandidateResolver {
  const mode = env.STRATOVELL_SECURITY_DATA;
  if (mode === "live") return createCandidateResolver({ sec: createSecEdgar({ ...deps, userAgent: secUserAgent(env) }), figi: createOpenFigi(deps), now: deps.now });
  if (mode === "recorded") {
    const rec: SourceDeps = { fetch: recordedSecurityFetch(), now: deps.now, sleep: async () => {} };
    // The recorded responses are never sent anywhere, so no SEC contact is involved.
    return createCandidateResolver({ sec: createSecEdgar({ ...rec, userAgent: "Stratovell recorded responses" }), figi: createOpenFigi(rec), now: deps.now });
  }
  return off("Public security data is off in this environment.");
}
