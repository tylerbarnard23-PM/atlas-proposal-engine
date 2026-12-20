import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOW, load, portfolio, request, store, type M } from "../support/allocationFixture";

// Final review F2 (docs/roadmap/FINAL_USABILITY.md): a classification record that names a security type but has no
// corrections list reached trustedField (securityClassification.ts), which reads `corrections.some`, and threw. The
// final-PDF route and the Copilot request now keep only the records the client PDF already accepts (one predicate,
// usableRecords): a malformed record is ignored, as other unusable records are, and the request is answered.
// Fictional data only; no provider call.

vi.mock("puppeteer-core", async () => (await import("../support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("../support/fakeChromium")).chromiumPathModule);
vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));
vi.hoisted(() => {
  const data = new Map<string, string>();
  const s = {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
  (globalThis as { window?: unknown }).window = { localStorage: s, location: { search: "" } };
});

let m: M;
beforeEach(async () => {
  vi.resetModules();
  (globalThis as { window: { localStorage: Storage } }).window.localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  m = await load();
  portfolio(m, "cash_and_caution");
});
afterEach(() => vi.useRealTimers());

/** For every holding: a record with a trusted security type and no corrections list, and one whose corrections isn't a list. */
const malformed = () =>
  store(m).holdings.flatMap((h) => [
    { key: `holding:${h.id}`, securityType: "common_stock", assetClass: "equity", provenance: { status: "advisor_entered", source: "advisor" } },
    { key: `holding:${h.id}`, securityType: "common_stock", provenance: { status: "verified", source: "sec" }, corrections: "none" },
  ]);

async function postFinal(classifications: unknown[]) {
  const s = store(m);
  const body = {
    state: {
      client: s.client,
      advisor: s.advisor,
      accounts: s.accounts,
      holdings: s.holdings,
      recommendations: s.recommendations,
      sections: s.proposal.sections,
      disclosures: s.disclosures.filter((d) => s.proposal.disclosureIds.includes(d.id)),
      proposal: s.proposal,
      fxRates: s.fxRates,
      sourceDocuments: [],
      fxConfirmation: null,
      workingDraft: s.workingDraft,
      alternatives: s.alternatives,
      classifications,
    },
    timeZone: "UTC",
  };
  const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
  const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "p1" }) });
  return { status: res.status, body: res.status === 200 ? null : ((await res.json()) as { error: string; failing?: string[] }) };
}

describe("F2: the final-PDF route ignores a malformed classification record", () => {
  it("answers as it does without the record (never a 500)", async () => {
    const without = await postFinal(store(m).classifications);
    const withBad = await postFinal([...store(m).classifications, ...malformed()]);
    expect(withBad.status).not.toBe(500);
    expect(withBad).toEqual(without);
  });
});

describe("F2: the Copilot request ignores a malformed classification record", () => {
  it("the parsed snapshot keeps only usable records", async () => {
    const { parseCopilotRequest } = await import("@/copilot/snapshot");
    const good = { key: "holding:h_x", securityType: "etf", provenance: { status: "advisor_entered", source: "advisor" }, corrections: [] };
    const body = request(m);
    const parsed = parseCopilotRequest({ ...body, snapshot: { ...body.snapshot, classifications: [good, ...malformed()] } });
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.value.snapshot.classifications).toEqual([good]);
    // A request with no classifications still has none (an older browser's request reads as before).
    const { classifications: _c, ...older } = body.snapshot;
    const plain = parseCopilotRequest({ ...body, snapshot: older });
    if (!plain.ok) throw new Error(plain.error);
    expect(plain.value.snapshot.classifications).toBeUndefined();
  });

  it("Prepare allocation proposal answers through the real route (never a 500)", async () => {
    const body = request(m);
    const res = await m.handleCopilotPost(
      new Request("http://127.0.0.1:3000/api/copilot", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, snapshot: { ...body.snapshot, classifications: [...store(m).classifications, ...malformed()] } }) }),
      { ...m.defaultDeps(), env: { COPILOT_MODE: "test" } } as never
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as { allocation?: unknown }).allocation).toBeDefined();
  });
});
