// Shared by the rollback rehearsal steps: the fictional Okafor decision with two invented figures, the output
// directory, and a JSON writer. Fictional data only.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const OUT = process.env.RB_OUT ?? "";
if (!OUT) throw new Error("Set RB_OUT to the rehearsal's output directory.");
mkdirSync(OUT, { recursive: true });
export const put = (name: string, v: unknown) => writeFileSync(join(OUT, name), typeof v === "string" ? v : JSON.stringify(v, null, 2));
export const get = (name: string) => readFileSync(join(OUT, name), "utf8");
export const NOW = new Date("2026-12-16T12:00:00Z");
export const LIST_NAME = "Okafor household (rehearsal)";
export const AAPL = "h_okafor_aapl";
export const VTI = "h_okafor_vti";
export const AGG = "h_okafor_agg";
export const HELD_STRATEGY = "The household also saves USD 12,345 a year in fees.";
export const HELD_GROUP = "This keeps USD 9,999 more in bonds than the model needs.";
export const READ = { tools: [{ name: "get_portfolio_overview", input: {} }, { name: "get_scope_overview", input: {} }, { name: "get_client_evidence", input: {} }] };
export const DECISION = {
  outcome: "propose_changes",
  headline: "Move part of the equity into bonds already held",
  rationale: `Moving part of the equity into the bond fund already held suits the reviewed brief. ${HELD_STRATEGY}`,
  client_basis: [{ ref: "client.objectives", supports: "Growing wealth over 15 years supports keeping most of the portfolio in equity." }],
  proposed_weights: [
    { asset_class: "equity", pct: 71 },
    { asset_class: "fixed_income", pct: 26 },
    { asset_class: "cash", pct: 3 },
  ],
  alternative: { summary: "Keep today's mix." },
  uncertainties: ["Tax treatment is not recorded for the account."],
  groups: [
    { title: "Apple into the bond fund", rationale: `Sell USD 300,000 of Apple Inc. and buy USD 300,000 of the bond fund in the same account. ${HELD_GROUP}`, legs: [{ holding_id: AAPL, change: "reduce", amount: 300_000 }, { holding_id: AGG, change: "increase", amount: 300_000 }], evidence: ["holding.H1"], objective: "client.objectives", assumptions: [] },
    { title: "Rebuild cash", rationale: "Trim the total market fund by USD 25,000 to rebuild cash.", legs: [{ holding_id: VTI, change: "reduce", amount: 25_000 }], evidence: ["holding.H4"], objective: "client.objectives", assumptions: [] },
  ],
};
/** The text a reader sees: tags out, entities decoded, spaces collapsed. */
export const textOf = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
