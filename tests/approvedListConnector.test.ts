import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { ACC, CASH, EQUITY, load, portfolio, store, type M } from "./support/allocationFixture";
import { call, connect, harness, type Harness } from "./support/connectorHarness";
import { shareRevisionIn } from "./support/shareRevision";

// PR 6c-3 (docs/roadmap/COMPLETE_PROPOSALS.md): the approved list through the Use in Claude connector. In a private share
// Claude reads "Approved security 1" with its class, type and the valuation's currency and date, never the name, ticker,
// price or where the price comes from; it proposes by ref; the returned purchase maps back to the real entry, which
// becomes its review when the advisor adds it. An entry removed meanwhile leaves the purchase for the advisor to review,
// rather than refusing Claude's whole result. Real consent, token, owner and MCP handlers on PGlite; no provider call.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

const T0 = new Date("2026-11-27T12:00:00Z");
const DIVIDEND = {
  name: "Fictional Harbor Dividend Fund",
  identifier: { type: "ticker", value: "ZZHD" },
  valuation: { price: 52.17, currency: "USD", asOf: "2026-11-20", source: "Custodian quote (fictional)" },
  classification: { source: "advisor", assetClass: "equity", securityType: "etf" },
};
const W = [
  { asset_class: "equity", pct: 68 },
  { asset_class: "fixed_income", pct: 27 },
  { asset_class: "cash", pct: 5 },
];
const PROPOSE = {
  outcome: "propose_changes",
  headline: "Move part of the equity fund to an approved dividend fund",
  rationale: "The client accepts moderate losses; the advisor's approved list has a lower-volatility equity fund.",
  client_basis: [{ question: "liquidity", supports: "The withdrawal falls within a year, so less is held in equities." }],
  proposed_weights: W,
  alternative: { summary: "Keep the equity fund only." },
  groups: [
    {
      title: "Replace part of the equity fund with Approved security 1",
      rationale: "Funded within the same account by the group's own sale.",
      legs: [
        { holding_id: "", change: "reduce", amount: 10_000 },
        { approved: { ref: "approved.A1" }, account_id: "", change: "increase", amount: 10_000 },
      ],
      evidence: ["client.liquidity"],
    },
  ],
};
type Candidate = { origin: string; approved?: { id: string; name: string; updatedAt: string }; review?: unknown };
type Draft = { id: string; destination?: { name: string; candidate?: Candidate } };

describe("PR 6c-3: the approved list through the connector", () => {
  let h: Harness;
  let m: M;
  let owner: string;
  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    h = await harness(T0);
    m = await load();
    portfolio(m, "cash_and_caution");
    store(m).setAccountFunding(ACC, { cashHoldingId: CASH, reserve: 1_000, reserveCurrency: "USD" });
    expect(store(m).saveApprovedSecurity(DIVIDEND as never)).toEqual([]);
    owner = randomBytes(32).toString("base64url");
  });
  afterEach(async () => {
    vi.useRealTimers();
    await h.close();
  });

  /** Claude reads the scope and proposes a purchase from the list, in the share's own terms. */
  async function proposeFromList(token: string) {
    const overview = await call(h, token, "get_portfolio_overview");
    const scope = await call(h, token, "get_scope_overview");
    const s = JSON.parse(scope.first) as { scope_accounts: { account_id: string }[]; positions: { holding_id: string; asset_class: string }[]; approved_list: Record<string, unknown>[] };
    await call(h, token, "get_client_evidence");
    const equity = s.positions.find((x) => x.asset_class === "equity")!;
    const g = PROPOSE.groups[0];
    const decision = { ...PROPOSE, groups: [{ ...g, legs: [{ ...g.legs[0], holding_id: equity.holding_id }, { ...g.legs[1], account_id: s.scope_accounts[0].account_id }] }] };
    const r = await call(h, token, "propose_allocation", { ...decision, share_revision: shareRevisionIn(overview.text) });
    return { scope: s, scopeText: scope.text, r };
  }
  async function returned() {
    const res = await h.fetch("/api/connector", { method: "POST", body: JSON.stringify({ action: "draft", grant_id: grant, owner_key: owner }) });
    const body = (await res.json()) as { result: import("@/copilot/agent").CopilotResult; engagement: import("@/copilot/connectorMask").ShareEngagement; index: import("@/copilot/connectorInputs").ShareIndex };
    const { unmaskShareResult } = await import("@/copilot/connectorMask");
    const { copilotRequest } = await import("@/copilot/request");
    return unmaskShareResult(body.result, body.engagement, copilotRequest(store(m), "").snapshot, body.index);
  }
  let grant = "";

  it("private: Claude reads an unnamed entry with no price, proposes it by ref, and the purchase maps back to the real entry as its review", async () => {
    const s = await connect(h, m, owner);
    grant = s.grantId;
    const { scope, scopeText, r } = await proposeFromList(s.token);
    expect(r.isError, r.text).toBe(false);
    expect(scope.approved_list).toEqual([expect.objectContaining({ ref: "approved.A1", name: "Approved security 1", asset_class: "equity" })]);
    expect(scopeText).not.toMatch(/Harbor|ZZHD|52\.17|Custodian/);
    expect(scope.approved_list[0]).not.toHaveProperty("identifier");

    const back = await returned();
    expect(back.ok, back.ok ? "" : back.error).toBe(true);
    if (!back.ok) return;
    const entry = store(m).approvedList[0];
    const leg = (back.result.drafts as Draft[]).find((d) => d.destination?.candidate)!;
    expect(leg.destination!.candidate).toMatchObject({ origin: "approved", approved: { id: entry.id, name: DIVIDEND.name, updatedAt: entry.updatedAt } });

    expect(store(m).acceptAgentDrafts(back.result.drafts, back.result.context)).toMatchObject({ ok: true });
    const all = store(m).recommendations;
    const saved = all.find((x) => x.id === leg.id)!;
    expect(saved.destination!.candidate!.review).toMatchObject({ valuation: DIVIDEND.valuation, classification: { source: "advisor", assetClass: "equity" } });
    expect(saved.title).toMatch(/Fictional Harbor Dividend Fund \(ZZHD\) \(from your approved list\)/);
    const { isExploratory } = await import("@/engines/allocationProposal");
    expect(isExploratory(saved, all, store(m).client)).toBe(false);
  });

  it("an entry removed after sharing leaves that purchase for the advisor to review; the rest of Claude's result still maps back", async () => {
    const s = await connect(h, m, owner);
    grant = s.grantId;
    const { r } = await proposeFromList(s.token);
    expect(r.isError, r.text).toBe(false);
    store(m).removeApprovedSecurity(store(m).approvedList[0].id);

    const back = await returned();
    expect(back.ok, back.ok ? "" : back.error).toBe(true);
    if (!back.ok) return;
    const drafts = back.result.drafts as Draft[];
    // The sale of the client's own holding is in the workspace's terms.
    expect(JSON.stringify(drafts)).toContain(EQUITY);
    expect(store(m).acceptAgentDrafts(back.result.drafts, back.result.context)).toMatchObject({ ok: true });
    const all = store(m).recommendations;
    const saved = all.find((x) => x.id === drafts.find((d) => d.destination?.candidate)!.id)!;
    expect(saved.destination!.candidate!.review).toBeUndefined();
    const { isExploratory } = await import("@/engines/allocationProposal");
    expect(isExploratory(saved, all, store(m).client)).toBe(true);
  });
});
