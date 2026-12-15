import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeNet } from "./support/securityDataNet";

// PR 3: POST /api/security-data accepts identifiers only, is off unless STRATOVELL_SECURITY_DATA=live, and asks the
// SEC only with a configured contact. The network is the fictional fake; nothing leaves the test.

const UA = "Fictional Test Harness test-contact@invalid.example";
let net: ReturnType<typeof fakeNet>;

beforeEach(() => {
  net = fakeNet();
  vi.stubGlobal("fetch", async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
    const r = await net.fetch(url, init);
    return { ok: r.ok, status: r.status, text: r.text };
  });
  vi.stubEnv("STRATOVELL_SECURITY_DATA", "live");
  vi.stubEnv("STRATOVELL_SEC_USER_AGENT", UA);
  vi.stubEnv("SEC_USER_AGENT", "");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

const post = async (body: unknown) => {
  const { POST } = await import("@/app/api/security-data/route");
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const res = await POST(new Request("http://okafor-sec.localhost/api/security-data", { method: "POST", headers: { "Content-Type": "application/json" }, body: text }));
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
};

describe("POST /api/security-data", () => {
  it("is off unless the deployment turns it on", async () => {
    vi.stubEnv("STRATOVELL_SECURITY_DATA", "");
    expect(await post({ securities: [{ type: "ticker", value: "ZZQT" }] })).toMatchObject({ status: 503, json: { code: "security_data_off" } });
    expect(net.calls).toEqual([]);
  });

  it("refuses anything but identifiers, before any request leaves the server", async () => {
    const cases: [unknown, number][] = [
      ["{ not json", 400],
      [{ securities: [{ type: "ticker", value: "ZZQT" }], client: "Okafor" }, 400],
      [{ securities: [{ type: "ticker", value: "ZZQT", name: "Quartzline", quantity: 10 }] }, 400],
      [{ securities: [{ type: "internal", value: "acct-1" }] }, 400],
      [{ securities: [{ type: "ticker", value: "Okafor household" }] }, 400],
      [{ securities: [{ type: "isin", value: "NOTANISIN" }] }, 400],
      [{ securities: [{ type: "cusip", value: "12345" }] }, 400],
      [{ securities: [] }, 400],
      [{ securities: Array.from({ length: 26 }, (_, i) => ({ type: "ticker", value: `ZZ${i}` })) }, 400],
      ["x".repeat(9_000), 413],
    ];
    for (const [body, status] of cases) expect((await post(body)).status, JSON.stringify(body).slice(0, 80)).toBe(status);
    expect(net.calls).toEqual([]);
  });

  it("answers with the sources' facts per identifier", async () => {
    const r = await post({ securities: [{ type: "ticker", value: "ZZQT" }, { type: "ticker", value: "ZZNO" }] });
    expect(r.status).toBe(200);
    const [q, no] = r.json.results as Record<string, unknown>[];
    expect(q).toMatchObject({ key: "ticker:ZZQT", identifiers: { cik: "0009990001", figi: "BBG0ZZQT0001" }, industry: { scheme: "sec_sic", code: "3571" } });
    expect(no).toMatchObject({ key: "ticker:ZZNO", notes: ["SEC EDGAR doesn't list this ticker.", "OpenFIGI has no identifier for it."] });
    // Only the identifiers left the server.
    const figi = net.calls.find((c) => c.url.includes("openfigi"))!;
    expect(JSON.parse(figi.body!)).toEqual([
      { idType: "TICKER", idValue: "ZZQT", exchCode: "US" },
      { idType: "TICKER", idValue: "ZZNO", exchCode: "US" },
    ]);
    for (const c of net.calls.filter((c) => /sec\.gov/.test(c.url))) expect(c.headers["User-Agent"]).toBe(UA);
  });

  it("without a SEC contact, OpenFIGI still answers and the SEC is never asked", async () => {
    vi.stubEnv("STRATOVELL_SEC_USER_AGENT", "");
    const r = await post({ securities: [{ type: "ticker", value: "ZZQT" }] });
    expect(r.status).toBe(200);
    expect((r.json.results as { notes: string[] }[])[0].notes).toContain("SEC EDGAR was not asked: no SEC contact is configured.");
    expect(net.calls.some((c) => /sec\.gov/.test(c.url))).toBe(false);
  });
});

describe("PR 8: STRATOVELL_SECURITY_DATA=recorded", () => {
  it("answers from the committed synthetic responses, labelled as such, and no request leaves the server", async () => {
    vi.stubEnv("STRATOVELL_SECURITY_DATA", "recorded");
    vi.stubEnv("STRATOVELL_SEC_USER_AGENT", "");
    const r = await post({ securities: [{ type: "ticker", value: "ZZQT" }, { type: "ticker", value: "AAPL" }] });
    expect(r.status).toBe(200);
    const [q, real] = r.json.results as { key: string; sources: { source: string; detail: string }[]; industry?: { code: string }; notes: string[] }[];
    expect(q.industry?.code).toMatch(/^\d{4}$/);
    // What kind of SEC listing it is (an operating company's ticker or a fund's), as SEC EDGAR's own lists state it.
    expect((q as { secListing?: string }).secListing).toBe("company");
    // Never presented as SEC EDGAR or OpenFIGI: these are synthetic fixtures in the sources' shape.
    expect(q.sources.length).toBeGreaterThan(0);
    for (const x of q.sources) {
      expect(x.source).toBe("synthetic_fixture");
      expect(x.detail).toMatch(/Synthetic recorded response/);
    }
    // A real ticker has no recorded response: nothing is invented for it.
    expect(real.sources).toEqual([]);
    expect(real.industry).toBeUndefined();
    expect(net.calls).toEqual([]);
  });

  it("keeps the identifiers-only schema and the limit of 25", async () => {
    vi.stubEnv("STRATOVELL_SECURITY_DATA", "recorded");
    expect((await post({ securities: [{ type: "ticker", value: "ZZQT", name: "Quartzline" }] })).status).toBe(400);
    expect((await post({ securities: Array.from({ length: 26 }, (_, i) => ({ type: "ticker", value: `ZZ${i}` })) })).status).toBe(400);
  });
});
