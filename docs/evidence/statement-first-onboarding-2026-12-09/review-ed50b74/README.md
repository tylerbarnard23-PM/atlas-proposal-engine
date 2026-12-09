# #139: the review of ed50b74, a repeated total's printed precision (9 December 2026)

Code at `ff9109d` (impact note `2efb010`). Fictional statements only (`pdfs/`, made from `tests/fixtures/syntheticStatementPdf.ts`: `sweepShortLines`, `sweepFullLines`, `sweepSummaryPage`); no real client data, no AI call.

Each test statement has two pages: the rows page, whose account total is printed in whole dollars (`USD 3,454,137`), and a summary page for the same account, whose total is printed in cents (`USD 3,454,137.00`). "Rows first" puts the cents total last; "summary first" puts it first. On `ed50b74`, only the last occurrence decided precision, so "summary first" fell back to the reader's USD 3.45 tolerance.

Run on the branch preview alias (serving `ff9109d`) in fresh Playwright contexts, desktop (1360×900) and phone (iPhone 13):

| Script | Result | What it covers |
|---|---|---|
| `onb-round5.cjs` | `results-round5.txt`: 20/20 | The saved November statement (USD 2.00 sweep, $3,500,000.00). The $2-short December statement with its total printed twice, in both page orders: the review shows the $2.00 difference and Update is disabled, naming the USD 2.00 difference; Cancel leaves the saved workspace byte for byte; after a reload the sweep is still saved. Controls: whole dollars in both occurrences leave Update available in both orders; the fully reconciled statement with its total printed twice updates the account, sweep included ($3,454,137.00 after a reload): summary first on desktop, rows first on phone. |

The same script ran 20/20 locally first on `http://onb.localhost:3139` (a `next start` build of `ff9109d`). The only change before the preview run was a label: the whole-dollar control is named by page order, since neither of its occurrences prints cents.

## Regressions

`tests/statementImportReplacementAttribution.test.ts`, section 7: 8 new tests (29 in the file), through the normal save path (`planStatementImport`, `saveStatementImport`, reload). On `ed50b74` 2 fail (`regressions-on-ed50b74.txt`):
- the $2-short statement, cents first and whole dollars last: Update refused, store and storage unchanged, the sweep survives a reload;
- the fully reconciled statement in the same order, at its `statedInCents` assertion only (its update succeeds on `ed50b74` too).

The other 6 pass on both:
- the $2-short statement, whole dollars first and cents last (already refused on `ed50b74`);
- the fully reconciled statement in that order;
- whole dollars in both occurrences, in both orders (Update stays available);
- two different totals, in both orders (the document still stops before saving).
