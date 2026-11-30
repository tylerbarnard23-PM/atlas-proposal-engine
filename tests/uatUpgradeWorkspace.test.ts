import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import type { ApprovedSnapshot } from "@/domain/types";
import { load, store, textOf, type M } from "./support/allocationFixture";
import { chromium } from "./support/fakeChromium";

vi.mock("puppeteer-core", async () => (await import("./support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("./support/fakeChromium")).chromiumPathModule);

// #119, private UAT 0.1.3 -> 0.1.4: the headless half of the upgrade check. The fictional workspace in
// tests/fixtures/uat-0.1.3/ was saved by 0.1.3's own code (desktop/uat/generate-0.1.3-workspace.vitest.ts, run in a
// 6e87cb5 checkout); the hosted Windows run (desktop/uat/) installs 0.1.3 on it and upgrades to 0.1.4. Here, this
// branch's code opens the same saved workspace, as 0.1.4 will: both versions are kept with their fingerprints,
// version 1 still issues, and version 2 (a USD -800,000 rebalance of a USD 754,040 holding, approved under the
// earlier rule) says on its cover why it can't be issued, and its final PDF is refused.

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

const DIR = path.join(__dirname, "fixtures", "uat-0.1.3");
const SAVED = fs.readFileSync(path.join(DIR, "workspace.json"), "utf8");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(DIR, "workspace.manifest.json"), "utf8")) as { sha256: string; versions: { id: string; version: number; fingerprint: string }[] };
const STATUS = "Final PDF can't be issued from this version";
/** A week after the fixture's approval. USD only, with manual valuations: version 1 also issued at every clock tried up to 30 June 2027. */
const SOON = new Date("2026-12-07T12:00:00Z");

beforeEach(() => {
  vi.resetModules();
  chromium.reset();
  const ls = (globalThis as unknown as { window: { localStorage: Storage } }).window.localStorage;
  ls.clear();
  ls.setItem("atlas-proposal-engine", SAVED);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(SOON);
});
afterEach(() => vi.useRealTimers());

async function opened() {
  const m = await load();
  await m.useAtlasStore.persist.rehydrate();
  return m;
}
const byVersion = (m: M, n: number) => store(m).snapshots.find((s: ApprovedSnapshot) => s.version === n)!;
async function post(v: ApprovedSnapshot, variant: "draft" | "final") {
  const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
  chromium.reset();
  const res = await POST(new Request(`http://localhost/api/proposals/p1/generate-pdf?variant=${variant}`, { method: "POST", body: JSON.stringify({ snapshot: v, timeZone: "UTC" }) }), { params: Promise.resolve({ id: "p1" }) });
  return { status: res.status, failing: res.status === 200 ? [] : (((await res.json()) as { failing?: string[] }).failing ?? []), html: chromium.html.join("") };
}
const meeting = (m: M, v: ApprovedSnapshot) => textOf(m.renderToStaticMarkup(m.ProposalPdfTemplate(m.snapshotTemplateProps(v, { variant: "final", presentation: "meeting", timeZone: "UTC" }))));

// The first test loads the app's modules cold, which can take longer than the default 5 s on a busy machine.
describe("the fictional workspace saved by 0.1.3, opened by this branch (0.1.4)", { timeout: 30_000 }, () => {
  it("is the committed fixture its manifest names", async () => {
    const { createHash } = await import("node:crypto");
    expect(createHash("sha256").update(SAVED, "utf8").digest("hex")).toBe(MANIFEST.sha256);
  });

  it("keeps both approved versions with their ids and fingerprints", async () => {
    const m = await opened();
    expect(store(m).snapshots.map((s: ApprovedSnapshot) => ({ id: s.id, version: s.version, fingerprint: s.fingerprint }))).toEqual(MANIFEST.versions);
    // Append-only: every field of each version is as 0.1.3 saved it.
    expect(store(m).snapshots).toEqual((JSON.parse(SAVED) as { state: { snapshots: ApprovedSnapshot[] } }).state.snapshots);
  });

  it("saves the whole workspace back as 0.1.3 saved it, every part", async () => {
    const m = await opened();
    const ls = (globalThis as unknown as { window: { localStorage: Storage } }).window.localStorage;
    ls.removeItem("atlas-proposal-engine");
    store(m).setHasHydrated(true); // any change makes persist write the whole workspace again
    const resaved = ls.getItem("atlas-proposal-engine");
    expect(resaved).not.toBeNull();
    const { stageChecks } = await import("../desktop/uat/workspaceCompare.mjs");
    const checks = stageChecks("0.1.4 resave", SAVED, resaved!);
    // Every part of the saved state has its own check (re-review of 2327b44: the full workspace, not four parts).
    const parts = Object.keys((JSON.parse(SAVED) as { state: object }).state).sort();
    expect(checks.map((c) => c.name)).toEqual([...parts, "store version"].map((p) => `0.1.4 resave: ${p} unchanged`));
    expect(checks.filter((c) => !c.pass)).toEqual([]);
  });

  it("still issues version 1, with no blocked status", async () => {
    const m = await opened();
    const v = byVersion(m, 1);
    const final = await post(v, "final");
    expect(final).toMatchObject({ status: 200, failing: [] });
    expect(textOf(final.html)).toContain(v.fingerprint);
    expect(textOf(final.html)).not.toContain(STATUS);
    expect(meeting(m, v)).not.toContain(STATUS);
  });

  it("refuses version 2's final PDF and says why at the top of its meeting view and draft copy", async () => {
    const m = await opened();
    const v = byVersion(m, 2);
    const final = await post(v, "final");
    expect(final.status).toBe(422);
    expect(final.failing).toEqual(expect.arrayContaining(["Approved actions can be carried out as entered"]));
    expect(chromium.launches).toBe(0);
    const view = meeting(m, v);
    expect(view).toContain(STATUS);
    expect(view).toContain("An investment can't go below zero");
    expect(view).toContain(v.fingerprint);
    const draft = await post(v, "draft");
    expect(draft.status).toBe(200);
    expect(textOf(draft.html)).toContain(STATUS);
  });
});
