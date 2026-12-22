import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { load, store, type M } from "../support/allocationFixture";
import { AGG, IRA_VTI, VXUS, household } from "../support/okaforDecision";
import { VTI } from "../support/okaforFixture";

// Final polish P1: one explicit action records every missing cost basis in a taxable account as Unknown. It never
// overwrites a recorded amount or an existing Unknown, never touches a tax-advantaged account, and refuses a stale list.
// Fictional Okafor household.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

let m: M & typeof import("@/engines/taxFacts");
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-22T12:00:00Z"));
  m = { ...(await load()), ...(await import("@/engines/taxFacts")) };
});
afterEach(() => vi.useRealTimers());
const h = (id: string) => store(m).holdings.find((x) => x.id === id)!;

describe("record missing cost basis as Unknown", () => {
  it("lists only the taxable account's holdings with nothing recorded", () => {
    household(m);
    store(m).recordHoldingCostBasis(VTI, 400_000);
    const ids = m.costBasisMissingIds(store(m));
    expect(ids).toContain(VXUS);
    expect(ids).toContain(AGG);
    expect(ids).not.toContain(VTI); // an amount is recorded
    expect(ids).not.toContain(IRA_VTI); // the IRA is tax-advantaged
  });

  it("records Unknown for the shown list, keeps the recorded amount, and leaves an existing Unknown as it was", () => {
    household(m);
    store(m).recordHoldingCostBasis(VTI, 400_000);
    store(m).recordHoldingCostBasis(AGG, "unknown");
    const earlier = h(AGG).costBasisUnknown;
    vi.setSystemTime(new Date("2026-12-22T13:00:00Z"));
    const shown = m.costBasisMissingIds(store(m));
    const r = store(m).recordMissingCostBasisUnknown(shown);
    expect(r).toEqual({ ok: true, recorded: shown });
    expect(h(VTI).costBasis).toBe(400_000);
    expect(h(VTI).costBasisUnknown).toBeUndefined();
    expect(h(AGG).costBasisUnknown).toEqual(earlier);
    expect(h(VXUS).costBasisUnknown).toEqual({ recordedAt: "2026-12-22T13:00:00.000Z" });
    expect(h(IRA_VTI).costBasisUnknown).toBeUndefined();
    expect(m.costBasisMissingIds(store(m))).toEqual([]);
  });

  it("refuses a list that changed since it was shown, and changes nothing", () => {
    household(m);
    const shown = m.costBasisMissingIds(store(m));
    store(m).recordHoldingCostBasis(VXUS, 50_000); // recorded in another tab after the list was shown
    const before = store(m).holdings;
    expect(store(m).recordMissingCostBasisUnknown(shown)).toMatchObject({ ok: false });
    expect(store(m).holdings).toBe(before);
    expect(h(VXUS).costBasis).toBe(50_000);
  });
});
