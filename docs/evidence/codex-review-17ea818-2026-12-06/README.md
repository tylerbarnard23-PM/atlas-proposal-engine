# Codex's re-review of 17ea818: browser evidence (6 December 2026)

This is the focused check of the visible answer card when Claude pairs a numbered holding with accounts. Impact note: [#126 comment](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/126#issuecomment-7450754059).

## How it was run
- **Where:** in the cloud session, on local production builds (`next build` + `next start`), not the deployed site.
  - **prev:** the PR head before this fix, 17ea818.
  - **after:** this branch.
- **Isolation:** an isolated `connector.localhost` origin, Use in Claude on PGlite, and a throwaway key ring. No Anthropic variables, no provider call, nothing touching production.
- **Claude's side:** played by the connector's scripted test client (not a model), through the real consent page and MCP tools.
  - It reads the share's own labels from `get_scope_overview` ("Holding 1", "Account 1"), as Claude would, and asks with them through `propose_allocation` (`ask_question`).
  - Holding 1 is Apple, shared only in Account 1 (the Okafor Joint Brokerage).
- **Data:** the fictional Okafor backup, kept out of Git. Its variant adds a fictional "Okafor Rollover IRA" (Account 2) holding VTI and BND; BND is also in the joint account. Both accounts are in scope.
- **What is checked:** the editable rows (`data-holding-id`), and every input and Save or Unknown button on the card. Or, where the pairing is wrong, zero of them plus the clarification.
- **Script:** `walkthrough.cjs`.
- **Results:** `results.txt`.
  - **after:** 4 of 4.
  - **prev:** 2 of 4. The two valid pairings pass on both.

## What it shows
| Claude asks | prev (17ea818) | after (this branch) |
| --- | --- | --- |
| "…Holding 1 in Account 1 and Account 2?" | `prev-one-holding-two-accounts.png`: Apple offered for editing (3 controls). | `after-one-holding-two-accounts.png`: zero editable rows; "isn't held in every account named with it". |
| "…Holding 1 in both accounts?" | `prev-one-holding-both-accounts.png`: Apple offered for editing. | `after-one-holding-both-accounts.png`: zero editable rows; asks. |
| "…Holding 1 in Account 1 and Holding 11 in Account 2?" | `prev-valid-two-pairs.png`: Apple (joint) and BND (IRA). | `after-valid-two-pairs.png`: the same two. |
| "…Holding 4 and Holding 9 in both accounts?" | `prev-valid-both-accounts.png`: both VTI holdings. | `after-valid-both-accounts.png`: the same two. |

## Covered by tests rather than screenshots
These are in `tests/advisorAnswers.test.ts`, group "Codex's re-review of 17ea818" (3 tests). The first and third fail on 17ea818; the second (valid pairs) passes on both.
- **Asks with no rows:** "Accounts 1 and 2", "all accounts", and a list ("Holding 1 and Holding 4 in Account 1 and Account 2") where Account 2 holds neither.
- **Valid pairs kept:**
  - "Holding 1 in Account 1 and Holding N in Account 2";
  - two VTI holdings "in both accounts", or "in Account 1 and Account 2";
  - "Holding 1 in Account 1".
- **The original share:** the pairing is read from the share's index (`ShareIndex.holdings[].account`). After the share, moving Apple to the IRA in the workspace doesn't make "Holding 1 in Account 2" valid for that share. Shared again after the move, it is.
