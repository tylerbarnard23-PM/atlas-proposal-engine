import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import type { ApprovedSnapshot } from "@/domain/types";
import { EQUITY, NOW, load, portfolio, store, textOf, type M } from "./support/allocationFixture";
import { chromium } from "./support/fakeChromium";

vi.mock("puppeteer-core", async () => (await import("./support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("./support/fakeChromium")).chromiumPathModule);

// #119, private UAT 0.1.4: a historical version's meeting view and draft copy stay available with their frozen figures
// and fingerprint, and say at the top of the cover when final issuance would refuse the version, and why. The decision
// is the final-PDF route's own, on the version's frozen inputs, at viewing or export time. Fictional data; the
// fixtures in tests/fixtures/allocation-aa1c1c2/ were approved by aa1c1c2's own code.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));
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

beforeEach(() => {
  vi.resetModules();
  chromium.reset();
  (globalThis as { window: { localStorage: Storage } }).window.localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const STATUS = "Final PDF can't be issued from this version";
const version = (name: string) => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "allocation-aa1c1c2", name), "utf8")) as ApprovedSnapshot;

async function post(v: ApprovedSnapshot, variant: "draft" | "final") {
  const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
  chromium.reset();
  const res = await POST(new Request(`http://localhost/api/proposals/p1/generate-pdf?variant=${variant}`, { method: "POST", body: JSON.stringify({ snapshot: v, timeZone: "UTC" }) }), { params: Promise.resolve({ id: "p1" }) });
  return { status: res.status, failing: res.status === 200 ? [] : (((await res.json()) as { failing?: string[] }).failing ?? []), html: chromium.html.join("") };
}
const meetingHtml = (m: M, v: ApprovedSnapshot) => m.renderToStaticMarkup(m.ProposalPdfTemplate(m.snapshotTemplateProps(v, { variant: "final", presentation: "meeting", timeZone: "UTC" })));
/** The first page: everything before the second page starts. */
const cover = (html: string) => {
  const from = html.indexOf('class="pdf-cover"');
  const to = html.indexOf('class="pdf-page"');
  expect(from).toBeGreaterThan(-1);
  expect(to).toBeGreaterThan(from);
  return textOf(`<div ${html.slice(from, to)}`);
};

describe.each([
  {
    what: "the archived negative rebalance",
    file: "rebalance-oversale-funds-purchase.version.json",
    failing: ["Proposed trades are funded", "Approved actions can be carried out as entered"],
    reason: "An investment can't go below zero",
    figure: "-$50.0K",
  },
  {
    what: "the retained trade-only version",
    file: "trade-only-retained.version.json",
    failing: ["Allocation actions still eligible"],
    reason: "a security the client wants to retain",
    figure: "Reduce Fictional Equity Fund by USD 50,000",
  },
])("$what", ({ file, failing, reason, figure }) => {
  it("refuses the final PDF", async () => {
    await load();
    expect(await post(version(file), "final")).toMatchObject({ status: 422, failing });
    expect(chromium.launches).toBe(0);
  });

  it("issues a draft copy whose first page says so and why, with the original figures and fingerprint", async () => {
    await load();
    const v = version(file);
    const res = await post(v, "draft");
    expect(res.status).toBe(200);
    const first = cover(res.html);
    expect(first).toContain(STATUS);
    for (const label of failing) expect(first).toContain(label);
    expect(first).toContain(reason);
    expect(first).toContain(v.fingerprint);
    expect(first).toContain(v.approvedBy.name);
    expect(first).toMatch(/Approved Nov 27, 2026/);
    expect(first).toMatch(/Checked Nov 27, 2026/);
    expect(textOf(res.html)).toContain(figure);
  });

  it("says the same at the top of the meeting view", async () => {
    const m = await load();
    const v = version(file);
    const html = meetingHtml(m, v);
    const first = cover(html);
    expect(first.indexOf(STATUS)).toBeGreaterThan(-1);
    expect(first.indexOf(STATUS)).toBeLessThan(first.indexOf("Confidential Wealth Proposal"));
    expect(first).toContain(reason);
    expect(first).toContain(v.fingerprint);
    expect(textOf(html)).toContain(figure);
  });
});

describe("an eligible historical version", () => {
  it("issues its final PDF with its original fingerprint, and no blocked status anywhere", async () => {
    const m = await load();
    const v = version("trade-only-eligible.version.json");
    const final = await post(v, "final");
    expect(final.status).toBe(200);
    expect(textOf(final.html)).toContain("6fce96ee1af24694");
    expect(textOf(final.html)).not.toContain(STATUS);
    const draft = await post(v, "draft");
    expect(draft.status).toBe(200);
    expect(textOf(draft.html)).not.toContain(STATUS);
    expect(textOf(meetingHtml(m, v))).not.toContain(STATUS);
  });

  it("labels the readiness checks as rerun now, not as the result recorded at approval", async () => {
    const m = await load();
    const t = textOf(meetingHtml(m, version("trade-only-eligible.version.json")));
    expect(t).not.toContain("Readiness at approval");
    expect(t).toMatch(/Readiness checks, rerun on this version's frozen inputs when this document was viewed or exported: (\d+) of \1 pass\./);
    expect(t).toMatch(/Approved by/);
  });
});

describe("the status is decided at viewing or export time", () => {
  it("a version that passed at approval shows blocked once its exchange rate is past policy, as its final PDF is", async () => {
    const m = await load();
    portfolio(m, "growth");
    m.useAtlasStore.setState({ client: { ...store(m).client, proposalOutputCurrency: "EUR" }, fxRates: [{ base: "USD", quote: "EUR", rate: 0.8, asOf: "2026-11-27T00:00:00.000Z", source: "ECB" }] });
    store(m).addDraftEdit(m.positionEditRecommendation({ holding: store(m).holdings.find((h) => h.id === EQUITY)!, kind: "reduce", amount: 10_000, reportingCurrency: "EUR", id: "rec_sale", now: NOW.toISOString() }));
    store(m).approveAllRecommendations(["rec_sale"]);
    const approval = store(m).approveVersion("Fictional approval.");
    if (!approval.ok) throw new Error(approval.failing.join("; "));
    expect(textOf(meetingHtml(m, approval.snapshot))).not.toContain(STATUS);

    vi.setSystemTime(new Date("2027-03-01T12:00:00Z"));
    const final = await post(approval.snapshot, "final");
    expect(final.status).toBe(422);
    const first = cover(meetingHtml(m, approval.snapshot));
    expect(first).toContain(STATUS);
    for (const label of final.failing) expect(first).toContain(label);
    expect(first).toMatch(/Approved Nov 27, 2026/);
    expect(first).toMatch(/Checked Mar 1, 2027/);
    const draft = await post(approval.snapshot, "draft");
    expect(cover(draft.html)).toContain(STATUS);
  });
});
