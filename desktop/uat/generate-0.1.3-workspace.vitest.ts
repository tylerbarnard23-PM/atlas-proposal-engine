// @ts-nocheck -- typed against the 0.1.3 source it is copied into (6e87cb5), not this branch: see below.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

// Private UAT 0.1.3 -> 0.1.4 upgrade (#119, PR #120): the fictional workspace the hosted Windows run starts from.
//
// This file runs ONLY inside a checkout of the 0.1.3 source (6e87cb5, PR #117), so both versions are approved, and
// their final PDFs issued, by 0.1.3's own store, shared evaluator, readiness rules and final-PDF route. It is not
// part of this repository's test suite (the suite includes tests/**/*.test.ts only). The committed output is
// tests/fixtures/uat-0.1.3/workspace.json with its manifest; tests/uatUpgradeWorkspace.test.ts opens it with this
// branch's code. Ids are random, so a regenerated workspace differs. To regenerate it:
//
//   git worktree add --detach ../stratovell-0.1.3 6e87cb5ccc7c528dab38cd9f7b47e0e68f3518bb
//   cp desktop/uat/generate-0.1.3-workspace.vitest.ts ../stratovell-0.1.3/tests/zz-uat-generate.test.ts
//   (cd ../stratovell-0.1.3 && npm ci && UAT_WORKSPACE_OUT="$PWD/../workspace.json" TZ=UTC npx vitest run tests/zz-uat-generate.test.ts)
//
// Fictional data only: one USD brokerage account, no client or firm details of any real person, no API key.
//   Version 1: buy USD 30,000 of the bond fund from cash (USD 45,960, USD 5,000 reserve). It should still issue in 0.1.4.
//   Version 2: a USD -800,000 "rebalance" of the USD 754,040 equity fund that funds a USD 800,000 bond purchase.
//     0.1.3 approved and issued this (its evaluator let an investment go below zero). 0.1.4 must keep it restorable
//     and viewable, say on its cover why it can't be issued, and refuse its final PDF.

vi.mock("puppeteer-core", async () => (await import("./support/fakeChromium")).puppeteerModule);
vi.mock("@/pdf/chromiumPath", async () => (await import("./support/fakeChromium")).chromiumPathModule);

const storage = vi.hoisted(() => {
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
  (globalThis as { window?: unknown }).window = { localStorage: s };
  return s;
});

/** The approval clock. Valuations are dated the day before. */
export const APPROVED_AT = new Date("2026-11-30T15:00:00Z");
const ASOF = "2026-11-29";
const CREATED = "2026-11-29T12:00:00Z";
const ACC = "acc_uat_brokerage";
const EQUITY = "h_uat_equity_fund";
const BONDS = "h_uat_bond_fund";
const CASH = "h_uat_cash";

beforeEach(() => {
  vi.resetModules();
  storage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(APPROVED_AT);
});
afterEach(() => vi.useRealTimers());

const holding = (id: string, assetName: string, assetClass: "equity" | "fixed_income" | "cash", value: number) => ({
  id,
  accountId: ACC,
  assetName,
  assetClass,
  assetType: assetClass === "cash" ? "cash" : "etf",
  currency: "USD",
  country: "US",
  nativeMarketValue: value,
  valuationDate: ASOF,
  valuationSource: { kind: "statement", asOf: ASOF, confidence: "high", note: "Fictional UAT fixture" },
  quoteType: "manual",
  priceFreshness: "manual",
  advisorVerification: "advisor_reviewed",
  liquidity: assetClass === "cash" ? "cash" : "daily",
  dataQuality: [],
  createdAt: CREATED,
  updatedAt: CREATED,
});

it("approves the two fictional versions with 0.1.3's own code and writes the saved workspace", async () => {
  const out = process.env.UAT_WORKSPACE_OUT;
  if (!out) throw new Error("Set UAT_WORKSPACE_OUT to the workspace.json to write.");
  const { useAtlasStore, STORAGE_KEY } = await import("@/store/useStore");
  const { newRecommendation } = await import("@/engines/recommendationAmounts");
  const store = () => useAtlasStore.getState();

  store().startNewClient();
  store().setAdvisor({ name: "Fictional Advisor", email: "advisor@example.invalid", firmName: "Fictional Test Firm" });
  useAtlasStore.setState({
    client: { ...store().client, fullName: "Fictional Upgrade Household", proposalOutputCurrency: "USD" },
    accounts: [{ id: ACC, name: "Fictional Brokerage", type: "brokerage", baseCurrency: "USD", country: "US", createdAt: CREATED, updatedAt: CREATED }],
    holdings: [holding(EQUITY, "Fictional Equity Fund", "equity", 754_040), holding(BONDS, "Fictional Bond Fund", "fixed_income", 200_000), holding(CASH, "Fictional Cash", "cash", 45_960)],
    recommendations: [],
    fxRates: [],
  } as never);
  store().setDraftScope([ACC]);
  store().setAccountFunding(ACC, { cashHoldingId: CASH, reserve: 5_000, reserveCurrency: "USD" });

  const action = (id: string, type: "buy" | "rebalance", holdingId: string, amount: number, title: string) => ({
    ...newRecommendation("USD"),
    id,
    title,
    type,
    relatedHoldingId: holdingId,
    relatedAccountId: ACC,
    rationale: "Fictional UAT action.",
    actionAmountUnit: "amount" as const,
    actionAmount: amount,
  });
  const approveActions = (recs: ReturnType<typeof action>[]) => {
    store().addDraftEdit(recs);
    for (const r of recs) store().upsertRecommendation({ ...store().recommendations.find((x) => x.id === r.id)!, status: "approved", approvedByAdvisor: true, includeInPdf: true });
  };
  const approve = (note: string) => {
    const r = store().approveVersion(note);
    if (!r.ok) throw new Error(`0.1.3 refused the version: ${r.failing.join("; ")}`);
    return r.snapshot;
  };

  approveActions([action("rec_uat_buy", "buy", BONDS, 30_000, "Add to Fictional Bond Fund")]);
  const v1 = approve("UAT version 1: should still issue after the upgrade (fictional).");

  for (const id of ["rec_uat_buy"]) store().upsertRecommendation({ ...store().recommendations.find((r) => r.id === id)!, status: "rejected", approvedByAdvisor: false, includeInPdf: false });
  approveActions([action("rec_uat_rebalance", "rebalance", EQUITY, -800_000, "Rebalance Fictional Equity Fund"), action("rec_uat_buy_large", "buy", BONDS, 800_000, "Add to Fictional Bond Fund")]);
  const v2 = approve("UAT version 2: approved under the earlier rule; 0.1.4 must refuse issuance (fictional).");

  // Both are genuine 0.1.3 versions: 0.1.3's own final-PDF route issues each of them.
  const { POST } = await import("@/app/api/proposals/[id]/generate-pdf/route");
  for (const v of [v1, v2]) {
    const res = await POST(new Request("http://localhost/api/proposals/p1/generate-pdf?variant=final", { method: "POST", body: JSON.stringify({ snapshot: v, timeZone: "UTC" }) }), { params: Promise.resolve({ id: "p1" }) });
    expect(res.status, `0.1.3 should issue version ${v.version}`).toBe(200);
  }

  const saved = storage.getItem(STORAGE_KEY);
  expect(saved).toBeTruthy();
  const parsed = JSON.parse(saved!) as { state: { snapshots: { id: string; version: number; fingerprint: string }[] }; version: number };
  expect(parsed.state.snapshots.map((s) => s.id)).toEqual([v1.id, v2.id]);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, saved!, "utf8");
  const manifest = {
    generatedBy: "desktop/uat/generate-0.1.3-workspace.vitest.ts in a 6e87cb5 checkout",
    approvedAt: APPROVED_AT.toISOString(),
    storeVersion: parsed.version,
    sha256: createHash("sha256").update(saved!, "utf8").digest("hex"),
    versions: parsed.state.snapshots.map((s) => ({ id: s.id, version: s.version, fingerprint: s.fingerprint })),
    expected: { [v1.id]: "issues in 0.1.3 and 0.1.4", [v2.id]: "issues in 0.1.3; refused in 0.1.4 (an investment can't go below zero)" },
  };
  writeFileSync(out.replace(/\.json$/, ".manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log(JSON.stringify(manifest, null, 2));
});
