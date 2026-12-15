import { afterEach, describe, expect, it, vi } from "vitest";
import { createOpenFigi } from "@/securityData/openFigi";
import { candidateResolverFor } from "@/securityData/candidates";
import { cachedOpenFigi, OPENFIGI_CACHE_TTL_MS } from "@/securityData/openFigi";
import { defaultDeps, type FetchLike } from "@/securityData/http";
import { holdingsLookupAvailable, securityDataMode } from "@/securityData/mode";
import { fakeNet } from "./support/securityDataNet";

// Launch configuration (docs/roadmap/LAUNCH_CONFIGURATION.md): SEC EDGAR stays in the code but is never asked unless
// an environment explicitly sets live; identifier-only OpenFIGI is the default for candidates; the holdings lookup is
// off unless live or recorded. The network is the fictional fake; nothing leaves the test.

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

const deps = (net: ReturnType<typeof fakeNet>) => ({ fetch: net.fetch, now: net.now, sleep: net.sleep });
const reply = (status: number, value: unknown) => ({ ok: status >= 200 && status < 300, status, text: async () => (typeof value === "string" ? value : JSON.stringify(value)) });
/** A fake OpenFIGI that answers each job from `answer`, and records every request body. */
function figiNet(answer: (job: { idType: string; idValue: string; exchCode?: string }) => unknown, status = () => 200) {
  let t = Date.parse("2026-12-15T12:00:00Z");
  const bodies: { idType: string; idValue: string; exchCode?: string }[][] = [];
  const fetch: FetchLike = async (url, init) => {
    if (url !== "https://api.openfigi.com/v3/mapping") throw new Error(`unexpected request to ${url}`);
    const jobs = JSON.parse(init?.body ?? "[]");
    bodies.push(jobs);
    const s = status();
    return s === 200 ? reply(200, jobs.map(answer)) : reply(s, "Too many requests");
  };
  return { fetch, bodies, now: () => t, sleep: async (ms: number) => void (t += ms), advance: (ms: number) => void (t += ms) };
}
const one = (figi: string) => ({ data: [{ figi, compositeFIGI: figi, shareClassFIGI: "BBG0SHARE001", name: "DROPPED", securityDescription: "DROPPED" }] });

describe("the security data mode", () => {
  it("is identifier-only when unset, and anything unrecognised is off", () => {
    expect(securityDataMode({})).toBe("identifiers");
    expect(securityDataMode({ STRATOVELL_SECURITY_DATA: "" })).toBe("identifiers");
    expect(securityDataMode({ STRATOVELL_SECURITY_DATA: "identifiers" })).toBe("identifiers");
    expect(securityDataMode({ STRATOVELL_SECURITY_DATA: "live" })).toBe("live");
    expect(securityDataMode({ STRATOVELL_SECURITY_DATA: "recorded" })).toBe("recorded");
    expect(securityDataMode({ STRATOVELL_SECURITY_DATA: "off" })).toBe("off");
    expect(securityDataMode({ STRATOVELL_SECURITY_DATA: "yes" })).toBe("off");
  });

  it("offers the holdings lookup only in live and recorded modes", () => {
    expect(holdingsLookupAvailable({})).toBe(false);
    expect(holdingsLookupAvailable({ STRATOVELL_SECURITY_DATA: "identifiers" })).toBe(false);
    expect(holdingsLookupAvailable({ STRATOVELL_SECURITY_DATA: "off" })).toBe(false);
    expect(holdingsLookupAvailable({ STRATOVELL_SECURITY_DATA: "live" })).toBe(true);
    expect(holdingsLookupAvailable({ STRATOVELL_SECURITY_DATA: "recorded" })).toBe(true);
  });
});

describe("identifier-only candidates (the launch default)", () => {
  it("resolve from OpenFIGI alone: identifiers only, no SEC request, no issuer name or industry", async () => {
    const net = fakeNet();
    const r = await candidateResolverFor({}, deps(net)).resolve({ type: "ticker", value: "zzqt" });
    expect(r).toEqual({
      status: "resolved",
      identifier: { type: "ticker", value: "ZZQT" },
      identifiers: { figi: "BBG0ZZQT0001", compositeFigi: "BBG0ZZQT0001", shareClassFigi: "BBG0ZZQTS001" },
      sources: [{ source: "openfigi", retrievedAt: new Date(net.now()).toISOString() }],
    });
    expect(net.calls.map((c) => new URL(c.url).host)).toEqual(["api.openfigi.com"]);
    // A SEC contact in the environment changes nothing: the SEC is asked only in live mode.
    const net2 = fakeNet();
    await candidateResolverFor({ STRATOVELL_SEC_USER_AGENT: "Fictional Test Harness test-contact@invalid.example" }, deps(net2)).resolve({ type: "ticker", value: "ZZQT" });
    expect(net2.calls.filter((c) => /sec\.gov/.test(c.url))).toEqual([]);
  });

  it("an identifier OpenFIGI doesn't know is not found, and ambiguous stays ambiguous", async () => {
    const net = fakeNet();
    const resolver = candidateResolverFor({}, deps(net));
    expect(await resolver.resolve({ type: "ticker", value: "ZZNO" })).toEqual({ status: "not_found", identifier: { type: "ticker", value: "ZZNO" } });
    expect(await resolver.resolve({ type: "ticker", value: "ZZAM" })).toEqual({ status: "ambiguous", identifier: { type: "ticker", value: "ZZAM" } });
  });

  it("OpenFIGI unreachable is 'couldn't be checked', with no SEC wording", async () => {
    const down: FetchLike = async () => {
      throw new Error("ECONNRESET");
    };
    const r = await candidateResolverFor({}, { fetch: down, now: () => 0, sleep: async () => {} }).resolve({ type: "ticker", value: "ZZQT" });
    expect(r).toMatchObject({ status: "unavailable" });
    expect(JSON.stringify(r)).not.toMatch(/SEC|EDGAR|contact|configured/);
  });

  it("off turns resolution off", async () => {
    const net = fakeNet();
    expect(await candidateResolverFor({ STRATOVELL_SECURITY_DATA: "off" }, deps(net)).resolve({ type: "ticker", value: "ZZQT" })).toMatchObject({ status: "unavailable" });
    expect(net.calls).toEqual([]);
  });
});

describe("OpenFIGI corrections from the live probe (docs/evidence/openfigi-live-2026-12-15)", () => {
  it("sends a US share-class ticker written with a dot the way OpenFIGI writes it", async () => {
    const net = figiNet((j) => (j.idValue === "BRK/B" ? one("BBG000DWG505") : { warning: "No identifier found." }));
    const [r] = await createOpenFigi(net).map([{ type: "ticker", value: "brk.b" }]);
    expect(net.bodies).toEqual([[{ idType: "TICKER", idValue: "BRK/B", exchCode: "US" }]]);
    expect(r).toEqual({ ok: true, identifiers: { figi: "BBG000DWG505", compositeFigi: "BBG000DWG505", shareClassFigi: "BBG0SHARE001" } });
  });

  it("leaves other tickers as given", async () => {
    const net = figiNet(() => ({ warning: "No identifier found." }));
    await createOpenFigi(net).map([{ type: "ticker", value: "AAPL" }, { type: "ticker", value: "A.BCD" }]);
    expect(net.bodies[0].map((j) => j.idValue)).toEqual(["AAPL", "A.BCD"]);
  });

  it("an identifier OpenFIGI calls invalid is not found; any other error is 'couldn't be checked'", async () => {
    const net = figiNet((j) => (j.idValue === "64990FAB1" ? { error: "Invalid idValue format." } : { error: "Internal error." }));
    const r = await createOpenFigi(net).map([{ type: "cusip", value: "64990FAB1" }, { type: "cusip", value: "999ZZQT01" }]);
    expect(r[0]).toEqual({ ok: false, reason: "not_found" });
    expect(r[1]).toMatchObject({ ok: false, reason: "unavailable" });
  });

  it("a rate-limited request is 'couldn't be checked', and the next lookup succeeds", async () => {
    let limited = true;
    const net = figiNet(() => one("BBG0ZZQT0001"), () => (limited ? 429 : 200));
    const figi = cachedOpenFigi(createOpenFigi(net), net.now);
    expect(await figi.map([{ type: "ticker", value: "ZZQT" }])).toEqual([{ ok: false, reason: "unavailable", detail: "OpenFIGI answered 429." }]);
    limited = false;
    expect(await figi.map([{ type: "ticker", value: "ZZQT" }])).toMatchObject([{ ok: true }]);
    expect(net.bodies).toHaveLength(2);
  });

  it("keeps found, not-found and ambiguous answers for 24 hours, and sends only the identifiers it doesn't have", async () => {
    expect(OPENFIGI_CACHE_TTL_MS).toBe(24 * 60 * 60 * 1000);
    const net = fakeNet();
    const figi = cachedOpenFigi(createOpenFigi(deps(net)), net.now);
    const first = await figi.map([{ type: "ticker", value: "ZZQT" }, { type: "ticker", value: "ZZNO" }, { type: "ticker", value: "ZZAM" }]);
    expect(net.calls).toHaveLength(1);
    const again = await figi.map([{ type: "ticker", value: "zzqt" }, { type: "ticker", value: "ZZNO" }, { type: "ticker", value: "ZZAM" }, { type: "isin", value: "XS0000ZZQT01" }]);
    expect(again.slice(0, 3)).toEqual(first);
    expect(net.calls).toHaveLength(2);
    expect(JSON.parse(net.calls[1].body!)).toEqual([{ idType: "ID_ISIN", idValue: "XS0000ZZQT01" }]);
    net.advance(OPENFIGI_CACHE_TTL_MS);
    await figi.map([{ type: "ticker", value: "ZZQT" }]);
    expect(net.calls).toHaveLength(3);
  });

  it("never keeps a 'couldn't be checked' answer", async () => {
    let down = true;
    const net = figiNet(() => one("BBG0ZZQT0001"), () => (down ? 503 : 200));
    const figi = cachedOpenFigi(createOpenFigi(net), net.now);
    await figi.map([{ type: "ticker", value: "ZZQT" }]);
    down = false;
    expect(await figi.map([{ type: "ticker", value: "ZZQT" }])).toMatchObject([{ ok: true }]);
  });

  it("a request that hangs is given up after the time limit", async () => {
    vi.stubGlobal("fetch", (_url: string, init: { signal?: AbortSignal }) => new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted")))));
    const d = defaultDeps({ timeoutMs: 20 });
    await expect(d.fetch("https://api.openfigi.com/v3/mapping", { method: "POST", body: "[]" })).rejects.toThrow();
    const [r] = await createOpenFigi({ ...d, sleep: async () => {} }).map([{ type: "ticker", value: "ZZQT" }]);
    expect(r).toEqual({ ok: false, reason: "unavailable", detail: "OpenFIGI couldn't be reached." });
  });
});

describe("GET /api/security-data", () => {
  const get = async () => {
    const { GET } = await import("@/app/api/security-data/route");
    const res = GET();
    return { status: res.status, json: await res.json() };
  };
  it("says the holdings lookup isn't available by default, so the screen offers none", async () => {
    vi.stubEnv("STRATOVELL_SECURITY_DATA", "");
    expect(await get()).toEqual({ status: 200, json: { holdingsLookup: false } });
  });
  it("says it is available in recorded and live modes", async () => {
    vi.stubEnv("STRATOVELL_SECURITY_DATA", "recorded");
    expect(await get()).toEqual({ status: 200, json: { holdingsLookup: true } });
    vi.resetModules();
    vi.stubEnv("STRATOVELL_SECURITY_DATA", "live");
    expect(await get()).toEqual({ status: 200, json: { holdingsLookup: true } });
  });
});
