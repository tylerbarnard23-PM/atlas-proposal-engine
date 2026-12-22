import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { load as loadAll, store, type M } from "../support/allocationFixture";
import { IRA, household } from "../support/okaforDecision";

// Final polish P1: Proposal preparation shows the allocation targets and the outstanding funding confirmation, with a
// Confirm that saves the same funding rule the allocation desk saves. Fictional Okafor household; no provider call.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));
const nav = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => "/engagement/proposal",
  useRouter: () => ({ replace() {}, push() {}, prefetch() {} }),
}));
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
  (globalThis as { window?: unknown }).window = { localStorage: s, location: { search: "", href: "http://localhost/", pathname: "/", hash: "" }, history: { pushState() {}, replaceState() {} } };
});

let m: M & typeof import("@/engines/taxFacts") & { stage: typeof import("@/components/proposal/ProposalStage") };
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-22T12:00:00Z"));
  m = { ...(await loadAll()), ...(await import("@/engines/taxFacts")), stage: await import("@/components/proposal/ProposalStage") };
});
afterEach(() => vi.useRealTimers());
const page = () => {
  m.useAtlasStore.setState({ hasHydrated: true });
  return m.renderToStaticMarkup(React.createElement(m.stage.default));
};

describe("Proposal preparation inputs", () => {
  it("shows the 60 / 35 / 5 targets with Edit targets, and the IRA's unconfirmed eligible cash with a Confirm", () => {
    household(m);
    const html = page();
    expect(html).toContain('data-testid="prepare-inputs"');
    expect(html).toMatch(/data-testid="prepare-targets"[^>]*>[^<]*<span[^>]*>Equity 60%, Fixed Income 35%, Cash &amp; Equivalents 5%/);
    expect(html).toContain('data-testid="prepare-edit-targets"');
    expect(html).toMatch(new RegExp(`data-testid="eligible-cash-suggestion" data-account-id="${IRA}"`));
  });

  it("once confirmed, Funding says so and no Confirm is left", () => {
    household(m);
    for (const a of store(m).accounts) if (!a.funding) {
      const cash = store(m).holdings.find((h) => h.accountId === a.id && h.assetClass === "cash")!;
      store(m).setAccountFunding(a.id, { cashHoldingId: cash.id, reserve: 0, reserveCurrency: "USD" });
    }
    const html = page();
    expect(html).toContain("Eligible cash is confirmed for every account in scope.");
    expect(html).not.toContain('data-testid="eligible-cash-suggestion"');
  });
});

describe("Proposal preparation: missing cost basis", () => {
  it("offers to record the brokerage's missing cost bases as Unknown, and the row goes once they're recorded", () => {
    household(m);
    const html = page();
    expect(html).toContain('data-testid="prepare-cost-basis"');
    expect(html).toMatch(/Record \d+ missing cost bases as Unknown/);
    const r = store(m).recordMissingCostBasisUnknown(m.costBasisMissingIds(store(m)));
    expect(r.ok).toBe(true);
    expect(page()).not.toContain('data-testid="prepare-cost-basis"');
  });
});

describe("Proposal preparation: tax treatment", () => {
  it("suggests Taxable for the US joint brokerage and nothing for an account with no basis for one; confirming records it", () => {
    household(m);
    const html = page();
    expect(html).toContain('data-testid="prepare-tax-treatment"');
    expect(html).toMatch(/Okafor Joint Brokerage<\/span>:[^<]*suggested Taxable/);
    expect(html).toContain('data-testid="prepare-confirm-tax-suggestions"');
    const brokerage = store(m).accounts.find((a) => a.type === "brokerage")!;
    store(m).recordAccountTaxTreatment(brokerage.id, "taxable");
    expect(m.taxTreatmentStatus(store(m).accounts.find((a) => a.id === brokerage.id)!).value).toBe("taxable");
    expect(page()).not.toMatch(/Okafor Joint Brokerage<\/span>:[^<]*suggested/);
  });
});
