// The labelled test client's draft for Video 2 (a stand-in for Claude, not analysis). Fictional Okafor data only.
// It reads the shared scope and returns a fixed two-part decision: raise the planned withdrawal from the largest
// position, and move part of the second-largest single stock into the broad US index fund in the same account.
const L = require("../lib.cjs");

async function propose(token) {
  await L.call(token, "get_portfolio_overview");
  const s = JSON.parse((await L.call(token, "get_scope_overview")).texts[0]);
  const acct1 = s.scope_accounts[0].name;
  const eq = s.positions.filter((p) => p.account === acct1 && p.asset_class === "equity").sort((a, b) => b.current - a.current);
  const [first, second, , index] = eq; // the three single stocks lead; the index fund is the fourth-largest equity here
  const cash = 150_000, swap = 250_000;
  const amounts = Object.fromEntries(s.allocation.map((a) => [a.asset_class, a.current]));
  amounts.equity -= cash;
  amounts.cash += cash;
  const total = s.totals.current;
  const w = Object.entries(amounts).map(([asset_class, v]) => ({ asset_class, pct: Math.round((v / total) * 1000) / 10 }));
  const rest = w.slice(1).reduce((x, y) => x + y.pct, 0);
  w[0].pct = Math.round((100 - rest) * 10) / 10;
  const r = await L.call(token, "propose_allocation", {
    outcome: "propose_changes",
    headline: "Fund the planned withdrawal and reduce single-stock concentration",
    rationale:
      "Test client (not Claude), a fixed example: three single stocks make up over half of the household's investments. Set aside the planned withdrawal as cash, and move part of the second-largest stock into the broad US index fund already held in the same account. Cost basis isn't recorded, so the tax on these sales can't be estimated yet.",
    client_basis: [
      { question: "objectives", supports: "Reducing concentration is the primary objective." },
      { question: "liquidity", supports: "A withdrawal is planned within a year, so it is set aside as cash." },
      { question: "taxSensitivity", supports: "Tax sensitivity is high: sales are limited to two positions, and cost basis is needed before trading." },
    ],
    proposed_weights: w,
    alternative: { summary: "Keep today's mix: the withdrawal would be sold when it falls due, and the concentration would remain." },
    groups: [
      { title: "Set aside the planned withdrawal", rationale: "The proceeds stay as cash in the same account until the withdrawal.", legs: [{ holding_id: first.holding_id, change: "reduce", amount: cash }] },
      {
        title: "Move part of a single stock into the index fund",
        rationale: "Sold and reinvested in the same account, so cash is unchanged.",
        legs: [
          { holding_id: second.holding_id, change: "reduce", amount: swap },
          { holding_id: index.holding_id, change: "increase", amount: swap },
        ],
      },
    ],
  });
  return { r, link: L.linkIn(r.texts) };
}
module.exports = { propose };
