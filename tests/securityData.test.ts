import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { secUserAgent, createSecEdgar, SEC_MIN_INTERVAL_MS } from "@/securityData/secEdgar";
import { parseNport } from "@/securityData/nport";
import { createOpenFigi, OPENFIGI_MIN_INTERVAL_MS } from "@/securityData/openFigi";
import { lookupSecurities, proposedClassification } from "@/securityData/lookup";
import { classificationProblems, fundBreakdown, sicIndustry } from "@/engines/securityClassification";
import { fakeNet } from "./support/securityDataNet";

// PR 3 (security intelligence): the public-source adapters on fictional fixtures in each source's published shape.
// No request leaves the test; nothing here is real issuer data.

const UA = "Fictional Test Harness test-contact@invalid.example";
const sec = (net: ReturnType<typeof fakeNet>, userAgent: string | null = UA) => createSecEdgar({ fetch: net.fetch, now: net.now, sleep: net.sleep, userAgent });
const figi = (net: ReturnType<typeof fakeNet>) => createOpenFigi({ fetch: net.fetch, now: net.now, sleep: net.sleep });
const secCalls = (net: ReturnType<typeof fakeNet>) => net.calls.filter((c) => /sec\.gov/.test(c.url));

describe("SEC contact (L4)", () => {
  it("is read from configuration only: never invented, never a default", () => {
    expect(secUserAgent({})).toBeNull();
    expect(secUserAgent({ STRATOVELL_SEC_USER_AGENT: "   " })).toBeNull();
    expect(secUserAgent({ STRATOVELL_SEC_USER_AGENT: "Name a@b.example\r\nX-Injected: 1" })).toBeNull();
    expect(secUserAgent({ STRATOVELL_SEC_USER_AGENT: ` ${UA} ` })).toBe(UA);
    expect(secUserAgent({ SEC_USER_AGENT: UA })).toBe(UA);
    expect(secUserAgent({ STRATOVELL_SEC_USER_AGENT: UA, SEC_USER_AGENT: "Other other@invalid.example" })).toBe(UA);
    // The repository never ships a contact address for the SEC.
    for (const f of ["src/securityData/secEdgar.ts", "src/market-data/providers/SecEdgarProvider.ts"]) expect(fs.readFileSync(f, "utf8")).not.toMatch(/@[a-z0-9-]+\.(com|example|org|net)/i);
  });

  it("makes no SEC request without a contact, and says why", async () => {
    const net = fakeNet();
    const r = await sec(net, null).lookupTicker("ZZQT");
    expect(r).toMatchObject({ ok: false, reason: "no_contact" });
    expect(net.calls).toEqual([]);
  });
});

describe("SEC EDGAR", () => {
  it("a company: CIK, name, SEC SIC industry and a US business address as the country", async () => {
    const net = fakeNet();
    const r = await sec(net).lookupTicker("zzqt");
    expect(r).toEqual({
      ok: true,
      kind: "company",
      cik: "0009990001",
      issuerName: "QUARTZLINE INSTRUMENTS INC",
      industry: sicIndustry("3571", "Electronic Computers"),
      issuerCountry: "US",
      retrievedAt: "2026-12-14T12:00:00.000Z",
    });
    for (const c of net.calls) expect(c.headers["User-Agent"]).toBe(UA);
  });

  it("a non-US location code stays the source's code: it is not turned into a country", async () => {
    const r = await sec(fakeNet()).lookupTicker("ZZFH");
    expect(r).toMatchObject({ ok: true, kind: "company", issuerLocationCode: "X0" });
    expect(r.ok && "issuerCountry" in r ? r.issuerCountry : undefined).toBeUndefined();
  });

  it("a ticker EDGAR doesn't list is not found, with nothing invented", async () => {
    expect(await sec(fakeNet()).lookupTicker("ZZNO")).toEqual({ ok: false, reason: "not_listed" });
  });

  it("a fund: series and class from the fund list, exposure from its own series' latest N-PORT", async () => {
    const net = fakeNet();
    const r = await sec(net).lookupTicker("ZZBM");
    expect(r).toMatchObject({ ok: true, kind: "fund", cik: "0009990002", seriesId: "S000999001", classId: "C000999001", issuerName: "BRIGHTMERE INDEX TRUST" });
    if (!r.ok || r.kind !== "fund") throw new Error("expected a fund");
    // The trust's latest NPORT-P is the bond fund's; the ETF's is the next one.
    expect(net.calls.filter((c) => c.url.endsWith("primary_doc.xml")).map((c) => c.url.split("/")[7])).toEqual(["000999000226000012", "000999000226000011"]);
    const f = r.fund!;
    expect(f).toMatchObject({ asOf: "2026-09-30", method: "holdings", coveragePct: 92 });
    expect(f.source).toMatch(/N-PORT/);
    expect(f.caveat).toMatch(/reported by the fund/i);
    const by = (d: string) => Object.fromEntries(f.weights.filter((w) => w.dimension === d).map((w) => [w.bucket, w.pct]));
    expect(by("country")).toEqual({ US: 65, SE: 15, JP: 12 });
    expect(by("currency")).toEqual({ USD: 65, SEK: 15, JPY: 12 });
    expect(by("asset_class")).toEqual({ EC: 82, STIV: 10 });
    expect(by("issuer_type")).toEqual({ CORP: 70, OTHER: 12, RF: 10 });
    expect(f.topHoldings?.[0]).toEqual({ key: "cusip:999ZZQT01", name: "QUARTZLINE INSTRUMENTS INC", pct: 30 });
    expect(f.topHoldings?.some((h) => /FUTURE/.test(h.name))).toBe(false); // the short position is not a holding
    // It is a valid fund record, and the uncovered 8% is "Not available", never zero or Other.
    expect(classificationProblems({ key: "ticker:ZZBM", securityType: "etf", assetClass: "equity", fund: f, provenance: { status: "verified", source: "sec_nport" }, corrections: [] })).toEqual([]);
    expect(fundBreakdown(f, "country").find((b) => b.bucket === "Not available")?.pct).toBe(8);
  });

  it("a bond fund's own filing is used when it is the latest", async () => {
    const net = fakeNet();
    const r = await sec(net).lookupTicker("ZZBF");
    if (!r.ok || r.kind !== "fund") throw new Error("expected a fund");
    expect(net.calls.filter((c) => c.url.endsWith("primary_doc.xml"))).toHaveLength(1);
    expect(r.fund?.coveragePct).toBe(98);
    expect(Object.fromEntries(r.fund!.weights.filter((w) => w.dimension === "issuer_type").map((w) => [w.bucket, w.pct]))).toEqual({ UST: 40, CORP: 35, NUSS: 15, RF: 8 });
  });

  it("stays under the SEC's rate (at most 8 a second) and caches the lists and submissions", async () => {
    expect(SEC_MIN_INTERVAL_MS).toBeGreaterThanOrEqual(125);
    const net = fakeNet();
    const s = sec(net);
    await s.lookupTicker("ZZQT");
    await s.lookupTicker("ZZFH");
    await s.lookupTicker("ZZQT");
    await s.lookupTicker("ZZBM");
    const calls = secCalls(net);
    for (let i = 1; i < calls.length; i++) expect(calls[i].at - calls[i - 1].at).toBeGreaterThanOrEqual(SEC_MIN_INTERVAL_MS);
    expect(calls.filter((c) => c.url.endsWith("company_tickers.json"))).toHaveLength(1);
    expect(calls.filter((c) => c.url.endsWith("CIK0009990001.json"))).toHaveLength(1);
    // A day later the lists are fetched again.
    net.advance(25 * 60 * 60 * 1000);
    await s.lookupTicker("ZZQT");
    expect(secCalls(net).filter((c) => c.url.endsWith("company_tickers.json"))).toHaveLength(2);
  });

  it("a source that fails is reported as unavailable, not as missing data", async () => {
    const net = fakeNet();
    const failing = createSecEdgar({ fetch: async (url, init) => (url.includes("submissions") ? { ok: false, status: 503, text: async () => "" } : net.fetch(url, init)), now: net.now, sleep: net.sleep, userAgent: UA });
    expect(await failing.lookupTicker("ZZQT")).toEqual({ ok: false, reason: "unavailable", detail: "SEC EDGAR answered 503." });
  });
});

describe("N-PORT parsing", () => {
  const xml = fs.readFileSync("tests/fixtures/securityData/sec/nport/000999000226000011.xml", "utf8");

  it("reads the series, report date, net assets and long positions as the SEC codes them", () => {
    const p = parseNport(xml);
    expect(p).toMatchObject({ seriesId: "S000999001", reportDate: "2026-09-30", netAssets: 1_000_000_000 });
    expect(p?.positions.filter((x) => x.long)).toHaveLength(5);
    expect(p?.positions.find((x) => x.name.startsWith("OKUMORI"))).toMatchObject({ issuerCat: "OTHER", currency: "JPY", country: "JP" });
  });

  it("refuses a leveraged or malformed filing rather than reporting wrong weights", () => {
    expect(parseNport("<not-nport/>")).toBeNull();
    const levered = xml.replace(/<pctVal>30\.0+<\/pctVal>/, "<pctVal>60.000000000000</pctVal>");
    expect(parseNport(levered)?.exposure).toEqual({ ok: false, reason: "Long positions total 122% of net assets; leveraged funds are not modelled." });
  });
});

describe("OpenFIGI (L3: identifiers only)", () => {
  it("keeps the FIGI, composite FIGI and share-class FIGI, and drops every descriptive field", async () => {
    const net = fakeNet();
    const r = await figi(net).map([{ type: "ticker", value: "ZZQT" }]);
    expect(r).toEqual([{ ok: true, identifiers: { figi: "BBG0ZZQT0001", compositeFigi: "BBG0ZZQT0001", shareClassFigi: "BBG0ZZQTS001" } }]);
    const text = JSON.stringify(r);
    for (const dropped of ["QUARTZLINE", "Common Stock", "Equity", "securityDescription", "marketSector", "exchCode", "name"]) expect(text).not.toContain(dropped);
  });

  it("sends identifiers only, with no key, and maps ISIN and CUSIP", async () => {
    const net = fakeNet();
    await figi(net).map([
      { type: "ticker", value: "zzqt" },
      { type: "isin", value: "XS0000ZZQT01" },
      { type: "cusip", value: "999ZZQT01" },
    ]);
    const [call] = net.calls;
    expect(call.headers["X-OPENFIGI-APIKEY"]).toBeUndefined();
    expect(call.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(call.body!)).toEqual([
      { idType: "TICKER", idValue: "ZZQT", exchCode: "US" },
      { idType: "ID_ISIN", idValue: "XS0000ZZQT01" },
      { idType: "ID_CUSIP", idValue: "999ZZQT01" },
    ]);
  });

  it("an ambiguous or unknown identifier gets no FIGI", async () => {
    const r = await figi(fakeNet()).map([
      { type: "ticker", value: "ZZAM" },
      { type: "ticker", value: "ZZNO" },
    ]);
    expect(r).toEqual([
      { ok: false, reason: "ambiguous" },
      { ok: false, reason: "not_found" },
    ]);
  });

  it("batches 10 jobs a request, at no more than 25 requests a minute", async () => {
    expect(OPENFIGI_MIN_INTERVAL_MS).toBeGreaterThanOrEqual(2400);
    const net = fakeNet();
    const ids = Array.from({ length: 23 }, (_, i) => ({ type: "ticker" as const, value: `ZZX${i}` }));
    const r = await figi(net).map(ids);
    expect(r).toHaveLength(23);
    expect(net.calls.map((c) => JSON.parse(c.body!).length)).toEqual([10, 10, 3]);
    for (let i = 1; i < net.calls.length; i++) expect(net.calls[i].at - net.calls[i - 1].at).toBeGreaterThanOrEqual(OPENFIGI_MIN_INTERVAL_MS);
  });
});

describe("lookup and the proposed record", () => {
  it("combines SEC and OpenFIGI facts under the statement's key, with each source and its retrieval time", async () => {
    const net = fakeNet();
    const [q, b, i] = await lookupSecurities(
      [
        { type: "ticker", value: "zzqt" },
        { type: "ticker", value: "ZZBM" },
        { type: "isin", value: "XS0000ZZQT01" },
      ],
      { sec: sec(net), figi: figi(net), now: net.now }
    );
    expect(q).toMatchObject({ key: "ticker:ZZQT", identifiers: { cik: "0009990001", figi: "BBG0ZZQT0001" }, issuerName: "QUARTZLINE INSTRUMENTS INC", issuerCountry: "US" });
    expect(q.sources.map((s) => s.source)).toEqual(["sec_edgar", "openfigi"]);
    expect(b).toMatchObject({ key: "ticker:ZZBM", identifiers: { cik: "0009990002", seriesId: "S000999001", classId: "C000999001", figi: "BBG0ZZBM0001" } });
    expect(b.fund?.coveragePct).toBe(92);
    expect(b.sources.map((s) => s.source)).toEqual(["sec_nport", "openfigi"]);
    expect(i).toMatchObject({ key: "isin:XS0000ZZQT01", identifiers: { figi: "BBG0ZZQT0002" } });
    expect(i.notes).toContain("SEC EDGAR is searched by ticker only.");
    expect(i.industry).toBeUndefined();
  });

  it("without a SEC contact the identifiers still resolve and the SEC part says why it is missing", async () => {
    const net = fakeNet();
    const [q] = await lookupSecurities([{ type: "ticker", value: "ZZQT" }], { sec: sec(net, null), figi: figi(net), now: net.now });
    expect(q.identifiers).toEqual({ figi: "BBG0ZZQT0001", compositeFigi: "BBG0ZZQT0001", shareClassFigi: "BBG0ZZQTS001" });
    expect(q.industry).toBeUndefined();
    expect(q.notes).toContain("SEC EDGAR was not asked: no SEC contact is configured.");
    expect(net.calls.some((c) => /sec\.gov/.test(c.url))).toBe(false);
  });

  it("the proposed record follows the holding's own type: an industry only on single-company equity", async () => {
    const net = fakeNet();
    const [q] = await lookupSecurities([{ type: "ticker", value: "ZZQT" }], { sec: sec(net), figi: figi(net), now: net.now });
    const stock = proposedClassification({ securityType: "stock", assetClass: "equity", currency: "USD" }, q);
    expect(classificationProblems(stock.record)).toEqual([]);
    expect(stock.record).toMatchObject({
      key: "ticker:ZZQT",
      securityType: "stock",
      industry: { scheme: "sec_sic", code: "3571" },
      issuerCountry: "US",
      provenance: { status: "verified", source: "sec_edgar", retrievedAt: "2026-12-14T12:00:00.000Z" },
      corrections: [],
    });
    expect(stock.record.provenance.sourceDetail).toMatch(/SEC EDGAR.*OpenFIGI/);
    // Held as a fund, the same ticker gets no industry, and the advisor is told why.
    const held = proposedClassification({ securityType: "etf", assetClass: "equity" }, q);
    expect(held.record.industry).toBeUndefined();
    expect(held.notes).toContain("The industry applies to single-company equity only, so it was left out for this etf.");
    expect(classificationProblems(held.record)).toEqual([]);
  });
});

describe("the existing SecEdgarProvider (corrected)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  const load = async (env: Record<string, string>) => {
    vi.stubEnv("STRATOVELL_SEC_USER_AGENT", env.STRATOVELL_SEC_USER_AGENT ?? "");
    vi.stubEnv("SEC_USER_AGENT", env.SEC_USER_AGENT ?? "");
    const net = fakeNet();
    vi.stubGlobal("fetch", async (url: string, init?: { headers?: Record<string, string> }) => {
      const r = await net.fetch(url, { headers: init?.headers });
      return { ok: r.ok, status: r.status, json: async () => JSON.parse(await r.text()) };
    });
    const { SecEdgarProvider } = await import("@/market-data/providers/SecEdgarProvider");
    return { net, p: SecEdgarProvider };
  };

  it("makes no request without a configured contact", async () => {
    const { net, p } = await load({});
    const r = await p.fetchFundamentals!({ identifier: { type: "ticker", value: "ZZQT" } } as never);
    expect(r).toMatchObject({ ok: false, warning: expect.stringMatching(/no SEC contact is configured/) });
    expect(net.calls).toEqual([]);
  });

  it("sends the configured contact, and states a country only when EDGAR does", async () => {
    const { net, p } = await load({ STRATOVELL_SEC_USER_AGENT: UA });
    expect(await p.fetchFundamentals!({ identifier: { type: "ticker", value: "ZZQT" } } as never)).toMatchObject({ ok: true, name: "QUARTZLINE INSTRUMENTS INC", industry: "Electronic Computers", country: "US" });
    const foreign = await p.fetchFundamentals!({ identifier: { type: "ticker", value: "ZZFH" } } as never);
    expect(foreign).toMatchObject({ ok: true, name: "FERNHOLLOW HOLDINGS PLC" });
    expect(foreign.country).toBeUndefined();
    for (const c of net.calls) expect(c.headers["User-Agent"]).toBe(UA);
  });
});
