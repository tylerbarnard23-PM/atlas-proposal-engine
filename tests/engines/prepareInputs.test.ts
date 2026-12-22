import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { load, store, type M } from "../support/allocationFixture";
import { OKAFOR_ACC } from "../support/okaforFixture";
import { IRA, household } from "../support/okaforDecision";

// Final polish P1: Proposal preparation shows what Claude will work from (the draft's allocation targets) and the
// funding confirmations still outstanding in scope, from the recorded workspace. Fictional Okafor household.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

let m: M & typeof import("@/engines/prepareInputs") & typeof import("@/engines/statementSuggestions");
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-22T12:00:00Z"));
  m = { ...(await load()), ...(await import("@/engines/prepareInputs")), ...(await import("@/engines/statementSuggestions")) };
});
afterEach(() => vi.useRealTimers());
const inputs = () => {
  const s = store(m);
  return m.prepareInputs(s, m.normalizeHoldings(s.holdings, s.fxRates, s.client.proposalOutputCurrency));
};

describe("prepareInputs", () => {
  it("lists the draft's targets and the in-scope account whose eligible cash isn't confirmed, with the statement suggestion", () => {
    household(m);
    const p = inputs();
    expect(p.targets.map((t) => [t.assetClass, t.pct])).toEqual([
      ["equity", 60],
      ["fixed_income", 35],
      ["cash", 5],
    ]);
    expect(p.targetTotal).toBe(100);
    const ira = p.funding.find((f) => f.accountId === IRA)!;
    expect(ira.suggestion).toMatchObject({ cashHoldingId: "h_ira_cash", amount: 96_990, currency: "USD" });
  });

  it("an account leaves the list once its eligible cash is confirmed; an account outside the scope is never listed", () => {
    household(m);
    const before = inputs().funding.map((f) => f.accountId);
    for (const f of inputs().funding) if (f.suggestion) store(m).setAccountFunding(f.accountId, m.eligibleCashFunding(f.suggestion));
    expect(inputs().funding.filter((f) => f.suggestion)).toEqual([]);
    expect(before).toContain(IRA);
    store(m).setDraftScope([OKAFOR_ACC]);
    expect(inputs().funding.map((f) => f.accountId)).not.toContain(IRA);
  });

  it("no target set: an empty list, never zeros", () => {
    household(m);
    for (const c of ["equity", "fixed_income", "cash"]) store(m).setDraftTarget(c as never, null);
    expect(inputs().targets).toEqual([]);
    expect(inputs().targetTotal).toBeNull();
  });
});
