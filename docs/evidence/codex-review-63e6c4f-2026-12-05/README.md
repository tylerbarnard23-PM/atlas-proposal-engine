# Codex's re-review of 63e6c4f: browser evidence (5 December 2026)

This is the focused browser check for account-to-holding pairing: the rows an advisor actually sees on the answer card when Claude's question pairs an investment with an account. Impact note: [#126 comment](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/126#issuecomment-7443269523).

## How it was run
- **Where:** in the cloud session, on local production builds (`next build` + `next start`), not the deployed site.
  - **prev:** the PR head before this fix, 63e6c4f.
  - **after:** this branch.
- **Isolation:** an isolated `connector.localhost` origin, Use in Claude on PGlite, and a throwaway key ring. No Anthropic variables, no provider call, nothing touching production.
- **Claude's side:** played by the connector's scripted test client (not a model), through the real consent page and MCP tools. Each question is asked through `propose_allocation` (`ask_question`), and the card is opened from the link it returns.
- **Data:** the fictional Okafor backup, kept out of Git. Its variant adds a fictional "Okafor Rollover IRA" holding VTI again, plus the Vanguard Total Bond Market ETF (BND) in both accounts. Both accounts are in scope.
- **What is checked:** each editable row's holding (`data-holding-id`) and the account name its row shows, or the clarification and no rows.
- **Script:** `walkthrough.cjs`.
- **Results:** `results.txt`.
  - **after:** 6 of 6.
  - **prev:** 2 of 6. The two that pass on both are "VTI in the Joint Brokerage and the Rollover IRA" and "VTI and BND?".

## What it shows
| Question | prev (63e6c4f) | after (this branch) |
| --- | --- | --- |
| "…VTI in the Joint Brokerage and BND in the Rollover IRA?" | `prev-pairing.png`: four rows, both VTIs and both BNDs. | `after-pairing.png`: two rows, the joint account's VTI and the IRA's BND. |
| "…Apple Inc. in the Rollover IRA?" (the IRA holds no Apple) | `prev-apple-in-ira.png`: the joint account's Apple, editable. | `after-apple-in-ira.png`: no rows; "that investment isn't held in the account named with it". |
| "…VTI in both accounts?" | `prev-vti-both-accounts.png`: no rows; asks which one. | `after-vti-both-accounts.png`: both VTI holdings, one per account. |
| "…VTI in the Joint Brokerage and the Rollover IRA?" | `prev-vti-joint-and-ira.png`: both VTI holdings. | `after-vti-joint-and-ira.png`: both VTI holdings. |
| "…VTI and BND?" | `prev-unclear-no-account.png`: no rows; asks. | `after-unclear-no-account.png`: no rows; asks. |
| "…VTI in the Joint Brokerage and BND?" | `prev-unclear-half-paired.png`: the joint VTI and the joint BND, the account reused for BND. | `after-unclear-half-paired.png`: no rows; asks which BND. |

## Covered by tests rather than screenshots
These are in `tests/advisorAnswers.test.ts`, group "Codex's re-review of 63e6c4f". All 5 tests fail on 63e6c4f.
- **The two reproduced failures**, each in several phrasings: the full account name, a possessive ("the Rollover IRA's Apple Inc."), name and ticker together, and an account written with the list.
- **Unclear pairings:** a BND the named IRA doesn't hold; "In the Joint Brokerage, what is …VTI?"; a second sentence ("…? And BND?"); "VTI/BND?"; a list sharing an account that holds only one of them.
- **The valid both-accounts case:** "in both accounts", "in both of the client's accounts", "in both the Joint Brokerage and the Rollover IRA", "in the Joint Brokerage and in the Rollover IRA", and "VTI in … and VTI in …". "Both" with VTI in three accounts is asked about.
- **The share's labels:** "Holding N in Account M" resolves when Holding N is in Account M. Otherwise it is clarified (`not_in_account`), with no rows. This runs through real consent and the MCP and owner handlers.
