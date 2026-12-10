# Codex's re-review of 06b9e91: browser evidence (5 December 2026)

This is the focused Okafor browser check for the two findings on PR #126 at 06b9e91. The contract impact note: [#126 comment](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/126#issuecomment-7439186254).

## How it was run
- **Where:** in the cloud session, on a local production build of this branch (`next build` + `next start`), not the deployed site.
- **Isolation:** an isolated `connector.localhost` origin, Use in Claude on PGlite, and a throwaway key ring. No Anthropic variables, no provider call, nothing touching production.
- **Claude's side:** played by the connector's scripted test client (not a model). It shares through the real consent page, asks through the real MCP tools, and reads the answers back with them.
- **Data:** the fictional Okafor backup (kept out of Git), with Apple's cost basis set to 100.004, as an import could store it. Microsoft's cost basis (402,000) is already on file.
- **Script:** `walkthrough.cjs`.
- **Results:** `results.txt`, 12 checks, all passed.

## What it shows
| Check | Screenshot |
| --- | --- |
| The consent page lists Holding 1's cost basis as USD 100. The exact shared inputs carry `costBasis: 100`, never 100.004. | `01-consent-preview.png` |
| Claude's `get_scope_overview` and `get_holding` return `cost_basis: 100` for Holding 1. | (tool responses, in `results.txt`) |
| "What is the cost basis of Holding#2?" shows NVIDIA Corporation only, and Claude's text is translated to the name. | `02-holding-hash-2.png` |
| "What is the cost basis of Holding#2 and Holding#9?" shows no rows to edit. The card names "Holding#9" and says Holding 9 wasn't in what was shared. | `03-holding-hash-9.png` |
| The answer card shows Apple's basis on file as $100.00, and Change is prefilled with 100. Saving 100 records 100 and isn't an answer, so there is no Share answer with Claude: the card and the share agree on the value Claude had. | `04-card-cents.png` |
| Add holding refuses 10.005 with the expected format and the button disabled; 10.05 enables it. | `05-add-holding-subcent.png` |

## Covered by tests rather than screenshots
These live in `tests/advisorAnswers.test.ts`, group "Codex's re-review of 06b9e91", on real consent, owner and MCP handlers on PGlite:
- **Holding#2 after a reorder:** it still resolves to the holding shared as Holding 2, and "Holding#2 and Holding#4" to that share's pair.
- **Compact references:** "position#3" and "Stock#3" are unresolved.
- **Named holdings:** "VTI", held in two accounts, is ambiguous until the question names the account. A holding outside the proposal's scope is reported rather than showing every holding.
- **Re-review check:** re-recording an imported 280,000.004 as 280,000 needs no re-review; 280,000.01 does. The approved version keeps the raw import in its frozen inputs and reprints byte for byte, and the final-PDF route accepts it.
- **Store writes:** `upsertHolding` and `patchHolding` refuse a new or changed non-cent amount. An unchanged raw import passes through an unrelated edit or an Undo.
