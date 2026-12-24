# PR 4: as PR 2's gen.py, plus two invented figures (USD 12,345 in the strategy, USD 9,999 in a group) Stratovell can't match.
# Builds the scripted connector's one decision from the share it just read (claude/read-<tag>.json).
# Every ref is taken from that read, so the decision cites the current revision's hashes.
# usage: python3 -I gen.py <tag> <out.json> [revision_override]
import json, sys, os
D = os.path.dirname(os.path.abspath(__file__))
tag, out = sys.argv[1], sys.argv[2]
r = json.load(open(os.path.join(D, "claude", f"read-{tag}.json")))
scope = json.loads(r["get_scope_overview"]["texts"][0])
ev = json.loads(r["get_client_evidence"]["texts"][0])
rev = scope["context"]["input_revision"] if len(sys.argv) < 4 else int(sys.argv[3])
cites = {q["ref"]: q["cite"] for q in ev["questions"]}
cites.update({f"risk.{k}": v["cite"] for k, v in ev["risk"].items() if isinstance(v, dict) and "cite" in v})
pos = {p["name"]: p for p in scope["positions"]}
acc = {a["name"]: a for a in scope["scope_accounts"]}
H = lambda n: pos[f"Holding {n}"]
c = lambda ref: cites[ref]
conc = {k: v for k, v in cites.items() if k.startswith("client.concentrations")}
print("revision", rev, "concentration refs", list(conc))
objective = c("client.objectives")
decision = {
  "share_revision": rev,
  "outcome": "propose_changes",
  "headline": "New proposal from current holdings: reach the advisor's 60/35/5 target",
  "rationale": "Stratovell calculated: equity is 84.1% against the advisor's 60% target, fixed income 11.1% against 35%, cash 4.8% against 5%, and this proposal starts from current recorded holdings with no earlier actions in it. Claude suggests: the reviewed brief (grow wealth over 15 years, overall risk moderate, no income or liquidity need) supports the advisor's target. Account 2 moves first, then Holdings 1 and 2 in Account 1 are trimmed; Holding 3 is left unchanged. Proceeds stay in each account and go to fixed income already held there, with USD 7,567 kept as cash to reach 5%. The household also saves USD 12,345 a year in fees.",
  "proposed_weights": [{"asset_class": "equity", "pct": 60}, {"asset_class": "fixed_income", "pct": 35}, {"asset_class": "cash", "pct": 5}],
  "client_basis": [
    {"ref": objective, "supports": "Growing wealth over the long term supports keeping a majority in equity while moving toward the advisor's target."},
    {"ref": c("client.time_horizon"), "supports": "A 15-year horizon supports a 60% equity weight rather than a lower one."},
    {"ref": c("risk.overall"), "supports": "Overall risk is moderate, which fits 60/35/5 better than today's 84% equity."},
    {"ref": c("client.liquidity"), "supports": "No liquidity need is recorded, so cash is kept only at the 5% target."},
  ],
  "uncertainties": [
    "Cost basis is not recorded for any holding, so the taxable effect of the Account 1 sales is not known.",
    "Tax treatment is not recorded for either account; the order of sales is a judgement, not a tax calculation.",
  ],
  "alternative": {"summary": "Sell Holding 4 in full instead of trimming Holdings 1 and 2, as the earlier version did.", "weights": [{"asset_class": "equity", "pct": 60}, {"asset_class": "fixed_income", "pct": 35}, {"asset_class": "cash", "pct": 5}]},
  "groups": [
    {"title": "Account 2: move Holding 9 and Holding 10 into Holding 11",
     "rationale": "Sell Holding 9 and Holding 10 in Account 2 and buy more of Holding 11 (fixed income) in the same account.",
     "legs": [{"holding_id": H(9)["holding_id"], "change": "reduce", "amount": 272460}, {"holding_id": H(10)["holding_id"], "change": "reduce", "amount": 96450}, {"holding_id": H(11)["holding_id"], "change": "increase", "amount": 368910}],
     "evidence": [c("risk.overall"), acc["Account 2"]["account_ref"], H(9)["holding_ref"], H(10)["holding_ref"], H(11)["holding_ref"]],
     "objective": objective, "trade_offs": "Account 2 ends with no equity."},
    {"title": "Account 1: reduce Holding 1 by USD 325,000 into Holding 6",
     "rationale": "Reduce Holding 1 in Account 1 (21.9%, the largest position) and buy more of Holding 6 (fixed income) in Account 1. This keeps USD 9,999 more in bonds than the model needs.",
     "legs": [{"holding_id": H(1)["holding_id"], "change": "reduce", "amount": 325000}, {"holding_id": H(6)["holding_id"], "change": "increase", "amount": 325000}],
     "evidence": [c("risk.overall"), H(1)["holding_ref"], H(6)["holding_ref"]],
     "objective": objective, "trade_offs": "A taxable sale with cost basis not recorded."},
    {"title": "Account 1: reduce Holding 2 by USD 274,904; USD 267,337 into Holding 7, USD 7,567 kept as cash",
     "rationale": "Reduce Holding 2 in Account 1 (18.5%) and buy more of Holding 7 (fixed income), keeping USD 7,567 in cash to reach the 5% target.",
     "legs": [{"holding_id": H(2)["holding_id"], "change": "reduce", "amount": 274904}, {"holding_id": H(7)["holding_id"], "change": "increase", "amount": 267337}],
     "evidence": [c("risk.overall"), c("client.liquidity"), H(2)["holding_ref"], H(7)["holding_ref"]],
     "objective": objective, "trade_offs": "Holding 2 stays a sizeable position."},
  ],
}
json.dump(decision, open(out, "w"), indent=1)
print("wrote", out)
