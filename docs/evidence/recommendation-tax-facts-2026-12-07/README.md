# Missing tax facts beside each action: browser evidence (7 December 2026)

This is the evidence for [RECOMMENDATION_TAX_FACTS.md](../../roadmap/RECOMMENDATION_TAX_FACTS.md).

**Setup:**
- **Build:** a local `next start` of this branch.
- **Browser:** a fresh in-memory Playwright profile on an isolated `*.localhost` origin.
- **Data:** fictional only: [workspace.json](workspace.json), the "growth" workspace from `tests/support/allocationFixture.ts`. That's one USD 500,000 brokerage account with no tax treatment recorded and no cost basis on any holding.
- No AI, connector or network call.

**Script:** [walkthrough.cjs](walkthrough.cjs), run as `node walkthrough.cjs <outDir> workspace.json [port]`.

## Results: 15 of 15 checks passed ([results.json](results.json))

| Step | What the advisor sees | Evidence |
|---|---|---|
| A purchase (add USD 20,000 to the bond fund) | No tax facts: a purchase realizes nothing. | |
| The same draft as a sale (trim USD 30,000 from the equity fund) | Beside the figures, before approval: "Tax facts this sale turns on: Fictional Taxable Account's tax treatment isn't recorded. Fictional Equity Fund's cost basis isn't recorded." The note links to Accounts & Assets. | [01](01-sale-editor-tax-facts.png) |
| Saved | The card says the same. | [02](02-sale-card-tax-facts.png) |
| Tax treatment recorded as Taxable on Accounts & Assets | Only the cost basis is left. | |
| Recorded as Tax-deferred instead | Nothing is listed: a sale inside the account realizes no taxable gain. No page errors. | [03](03-tax-deferred-no-facts.png) |

### Owner review of 06a4de2: an explicit target decides the direction

Run against `main` `b3432c7` with #132 and #133 combined. Each case runs in a fresh profile, and its editor is compared with its one saved card. Fictional Equity Fund is USD 350,000 today.

| Case | Editor | Saved card | Evidence |
|---|---|---|---|
| A Reduce whose Proposed value is USD 370,000 (an increase) | no tax facts | no tax facts | [04](04-target-increase-editor.png) |
| A Reduce whose Proposed value is USD 350,000 (unchanged) | no tax facts | no tax facts | |
| A Reduce whose Proposed value is USD 300,000 (a genuine reduction) | both missing facts | the same | |
| A tax-loss harvest (a tax-lot swap) | both missing facts | the same | [05](05-swap-card.png) |

No page errors.
