import fs from "node:fs";
import path from "node:path";
import type { FetchLike } from "@/securityData/http";

// A deterministic stand-in for SEC EDGAR and OpenFIGI, answering from the fictional fixtures in
// tests/fixtures/securityData. It records every request (URL, headers, body, virtual time) so tests can check what
// would have left the server, and its clock only moves when the code under test sleeps.

const DIR = path.join(__dirname, "..", "fixtures", "securityData");
const read = (p: string) => fs.readFileSync(path.join(DIR, p), "utf8");
const exists = (p: string) => fs.existsSync(path.join(DIR, p));

export interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
  at: number;
}

export function fakeNet(opts: { start?: number } = {}) {
  let t = opts.start ?? Date.parse("2026-12-14T12:00:00Z");
  const calls: RecordedCall[] = [];
  const figi = JSON.parse(read("openfigi/mapping.json")) as Record<string, unknown>;
  const reply = (status: number, text: string) => ({ ok: status >= 200 && status < 300, status, text: async () => text });
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, method: init?.method ?? "GET", headers: { ...(init?.headers ?? {}) }, body: init?.body, at: t });
    if (url === "https://www.sec.gov/files/company_tickers.json") return reply(200, read("sec/company_tickers.json"));
    if (url === "https://www.sec.gov/files/company_tickers_mf.json") return reply(200, read("sec/company_tickers_mf.json"));
    let m = /^https:\/\/data\.sec\.gov\/submissions\/(CIK\d{10})\.json$/.exec(url);
    if (m) return exists(`sec/submissions/${m[1]}.json`) ? reply(200, read(`sec/submissions/${m[1]}.json`)) : reply(404, "Not found");
    m = /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/(\d+)\/(\d{18})\/primary_doc\.xml$/.exec(url);
    if (m) return exists(`sec/nport/${m[2]}.xml`) ? reply(200, read(`sec/nport/${m[2]}.xml`)) : reply(404, "Not found");
    if (url === "https://api.openfigi.com/v3/mapping" && init?.method === "POST") {
      const jobs = JSON.parse(init.body ?? "[]") as { idType: string; idValue: string }[];
      if (jobs.length > 10) return reply(413, "Too many mapping jobs");
      return reply(200, JSON.stringify(jobs.map((j) => figi[`${j.idType}:${j.idValue}`] ?? { warning: "No identifier found." })));
    }
    return reply(404, "Not found");
  };
  return {
    fetch,
    calls,
    now: () => t,
    sleep: async (ms: number) => {
      t += Math.max(0, ms);
    },
    advance: (ms: number) => {
      t += ms;
    },
  };
}
