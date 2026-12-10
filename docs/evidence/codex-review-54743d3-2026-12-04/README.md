# Codex's review of 54743d3: browser evidence (4 December 2026)

These are the fixes for Codex's five findings on PR #126, replayed in the browser on the fictional Okafor engagement. The contract impact note was posted before the changes: [#126 comment](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/126#issuecomment-7419666287).

## How it was run
- **Where:** in the cloud session, on local production builds (`next build` + `next start`), not on the deployed site.
  - **Before:** the PR head before these fixes, 54743d3 ("prev").
  - **After:** this branch.
- **Isolation:** an isolated `connector.localhost` origin, Use in Claude on PGlite, and a throwaway key ring. No Anthropic variables, no provider call, nothing touching production.
- **Claude's side:** played by the connector's scripted test client (not a model). It shares through the real consent page, asks through the real MCP tools, and reads the answers back with them.
- **Script:** `walkthrough.cjs`. The Okafor backup it restores stays out of Git; Microsoft's cost basis is already on file in it.
- **Results:** `results.txt`, 22 checks, all passed. The 10 "prev" checks confirm each finding reproduces on 54743d3; the 12 "after" checks confirm the fixes.

## The findings in the browser
| Finding | Before (54743d3) | After (this branch) |
| --- | --- | --- |
| 1. Wrong holdings | `prev-05-holdings-2-and-99.png`: "What is the cost basis of Holdings 2 and 99?" shows NVIDIA only; 99 is dropped silently. | `after-05-holdings-2-and-99.png`: no rows to edit. The card names "Holdings 2 and 99", says Holding 99 wasn't in what was shared, and says to ask Claude which one it means. |
| 3. PDF wording | `prev-06-pdf-accounts.png`: the account is recorded tax-exempt, yet the proposal says "Taxable Brokerage". | `after-06-pdf-accounts.png`: "Brokerage · Tax-exempt". |
| 4. Routing | `prev-04-retirement-question.png`: "When will you retire and begin withdrawals from the IRA?" opens the tax answer card. | `after-04-retirement-question.png`: no tax card; the question leads to Client objectives. |
| 4. Share button | — | Before any answer there is no "Share answer with Claude". After answering, the step is Share answer (`after-02-answered.png`), and the summary lists only what was answered, not Microsoft's basis, which Claude already had (`after-03-share-answer.png`). |
| 5. Amount | `prev-01-mistyped-amount.png`: "1,50" is saved as $150. | `after-01-mistyped-amount.png`: "1,50" is refused with the expected format, and nothing is saved. |

## Covered by tests rather than screenshots
These live in `tests/advisorAnswers.test.ts`, in the group "Codex's review of 54743d3", and run on real consent, owner and MCP handlers on PGlite:
- **Finding 1:** reopening a share after the holdings are reordered (Holding 2 is still NVIDIA). The share index carries nothing identifying.
- **Finding 2:**
  - Changing an in-scope tax treatment or cost basis after adding a strategy blocks a new version until it is re-reviewed.
  - Version 1, and its reprint, are kept as approved.
  - Confirming the same value again, or a cash basis, isn't a change.
  - A strategy recorded before the tax part existed isn't asked about it.
- **Finding 3:** issuing a new version ("Brokerage · Tax-exempt") versus reprinting the same version without the marker ("Taxable Brokerage", otherwise byte for byte). Both are accepted by the final-PDF route. The older-version hashes in `tests/approvedSnapshot.test.ts` still match.
- **Finding 4:** an unrelated edit makes the draft stale but answers nothing, and the same value as shared isn't an answer.
- **Finding 5:** "," and "1,50" are invalid. Zero, Unknown and an invalid entry stay distinct.
