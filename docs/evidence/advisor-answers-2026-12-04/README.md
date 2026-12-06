# Answer Claude's question where it's shown: browser evidence (4 December 2026)

Advisor UX phase 1, first slice. Fictional Okafor engagement only (the engagement from the owner's live test the same day: one joint brokerage account, eight holdings read from a 30 November 2026 statement).

## How it was run
- **Where:** in the cloud session, on local production builds (`next build` + `next start`), not on the deployed site.
  - Before: `main` at d740840.
  - After: this branch.
- **Isolation:** an isolated `connector.localhost` origin, Use in Claude on PGlite, and a throwaway key ring. No Anthropic variables, no provider call, nothing touching production.
- **Claude's side:** played by the connector's scripted test client (not a model). It shares through the real consent page, reads the real MCP tools, and asks the owner's live question word for word:
  > Is Account 1 taxable or tax-deferred, and roughly what is the cost basis (or unrealized gain) on Holdings 1–4?
- **Script:** `walkthrough.cjs`. It restores the Okafor backup (kept out of Git). In that backup, Microsoft's cost basis is already on file at USD 402,000.
- **Results:** `results.txt` (27 checks, all passed: 7 before, 20 after).

## Before (main)
| File | What it shows |
| --- | --- |
| `before-01-accounts-assets-manual.png` | Holdings read from the statement show the source **MANUAL**. The account card says "Taxable Brokerage". |
| `before-02-question-dead-end.png` | The question sends the advisor to Client objectives, which has no field for either answer. |
| `before-03-production-badge.png` | From the live site, during the UX review: "Scripted demonstration · Claude is not connected", although Claude was connected through Use in Claude. |

## After (this branch)
| File | What it shows |
| --- | --- |
| `after-01-accounts-assets-statement-source.png` | Each statement holding reads **Statement** with the date Nov 30, 2026. The stored price type is unchanged. The account card says "Brokerage", with Tax treatment: Not recorded; nothing is inferred. |
| `after-02-badge-not-shared-yet.png` | The badge before any share: "Use in Claude · not shared yet". With the share live: "Claude connected · draft to review". |
| `after-03-answer-card.png` | Claude's question with the account and Holdings 1–4 by name. Microsoft's basis already on file shows as "On file". The others have an entry field or Unknown. |
| `after-04-answered.png` | The answers: Taxable (known), Apple USD 312,500 (known), NVIDIA Unknown, Microsoft kept on file, VTI still to answer. |
| `after-05-share-answer.png` | **Share answer with Claude**: the answer in this workspace's names, then exactly what Claude receives (by label), and the one sentence telling the advisor to continue in the same conversation. |
| `after-06-shared-continue.png` | After sharing through the same share: waiting for Claude, with the prompt to ask. |
| `after-07-accounts-same-record.png` | Accounts & Assets shows the same tax treatment, reviewed today. |

## Checks also confirmed in the run
- **Before the answer:** the test client's own tools read `tax_treatment: "not_recorded"` for a brokerage account.
- **After the answer:** they read `taxable`, and Holdings 1 to 4 read recorded 312,500, unknown, recorded 402,000, and not recorded.
- **Same records:** the answers are saved to the account and holdings themselves, the records Accounts & Assets and the share use.
