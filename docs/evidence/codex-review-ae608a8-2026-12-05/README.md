# Codex's re-review of ae608a8: browser evidence (5 December 2026)

This is the focused browser check for the two cases visible in the browser: value-review Undo after a later cost-basis answer, and a ticker held in two accounts. The third case (the cents rule on every store write) is covered by tests. Impact note: [#126 comment](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/126#issuecomment-7441131660).

## How it was run
- **Where:** in the cloud session, on local production builds (`next build` + `next start`), not the deployed site.
  - **prev:** the PR head before these fixes, ae608a8.
  - **after:** this branch.
- **Isolation:** an isolated `connector.localhost` origin, Use in Claude on PGlite, and a throwaway key ring. No Anthropic variables, no provider call, nothing touching production.
- **Claude's side:** played by the connector's scripted test client (not a model), through the real consent page and MCP tools.
- **Data:** the fictional Okafor backup, kept out of Git, in three variants:
  - Apple's cost basis 100.00, unconfirmed;
  - Apple's cost basis 100.004 (as an import could store it), unconfirmed;
  - VTI also held in a fictional "Okafor Rollover IRA", both accounts in scope.
- **The later answer in the Undo case:** the cost basis of 150.00 is written on the Accounts & Assets page, through the store action the mounted value-review table already holds. That is the same store the answer card writes to: `upsertHolding` on ae608a8, `patchHolding` on this branch. A test harness step is needed because the answer card is on Stratovell AI, and leaving Accounts & Assets drops value review's Undo.
- **Script:** `walkthrough.cjs`.
- **Results:** `results.txt`.
  - **after:** 5 of 5.
  - **prev:** 1 of 5. Only the genuinely ambiguous question passes, as it should on both.

## What it shows
| Case | prev (ae608a8) | after (this branch) |
| --- | --- | --- |
| Undo, original basis 100.00: correct the value to $900,000, record 150.00, Undo | `prev-undo-100.00.png`: the valuation comes back, but so does the old basis (100). The 150.00 answer is lost. | `after-undo-100.00.png`: $879,320.00 from the statement, unconfirmed as before, and the basis stays 150.00. |
| Undo, original basis 100.004 | `prev-undo-100.004.png`: the store refuses the whole-record Undo (the sub-cent basis), so the corrected $900,000 stays, and the Undo button is gone. | `after-undo-100.004.png`: the statement valuation is restored and the basis stays 150.00. |
| "…Vanguard Total Stock Market ETF (VTI) in the Joint Brokerage?" | `prev-vti-joint.png`: no rows; it asks which one. | `after-vti-joint.png`: only the joint account's VTI. |
| "…(VTI) in the Okafor Joint Brokerage?" | `prev-vti-joint-full.png`: both VTI holdings, the IRA's included. | `after-vti-joint-full.png`: only the joint account's VTI. |
| "…Vanguard Total Stock Market ETF (VTI)?" | `prev-vti-ambiguous.png`: asks which one. | `after-vti-ambiguous.png`: asks which one, naming the name and ticker as one reference. |

## Covered by tests rather than screenshots
These are in `tests/advisorAnswers.test.ts`, group "Codex's re-review of ae608a8". All 7 tests fail on ae608a8.
- **Undo:** the same steps for 100.00 and 100.004. A restore that fails keeps its Undo. Confirm then Correct is undone in full. The component uses only field-scoped writes.
- **Names:** both accounts named means both holdings. "in the Okafor accounts", or two accounts that share the words "Joint Brokerage", stay ambiguous.
- **Cents:**
  - 500000.004 is refused, new or changed, by `recordHoldingCostBasis`, `upsertHolding`, `patchHolding`, `setHoldings` and the entry parser.
  - 500000.00 and 500000.01 are accepted by each.
  - A raw imported 500000.004 is kept through unrelated edits on each write.
