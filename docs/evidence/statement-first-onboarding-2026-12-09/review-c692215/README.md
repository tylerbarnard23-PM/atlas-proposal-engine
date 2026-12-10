# #139: the review of c692215, one order-independent rule for repeated account totals (9 December 2026)

Code at `3c0a3b1` (impact note `e8ef8ee`; rule in `8d37b50`; review badge in `3c0a3b1`). Fictional statements only (`pdfs/`, made from `tests/fixtures/syntheticStatementPdf.ts`: `sweepShortLines`, `sweepFullLines`, `sweepMixedCurrencyLines`, `sweepSummaryPage`); no real client data, no AI call.

Each test statement has two pages for the same account: the rows page and a summary page, each printing the account total once. "Rows first" and "summary first" are the two page orders.

## What Update did on `c692215`

`update-decisions-on-c692215.txt`, from `planStatementImport` against the saved November statement (USD 2.00 sweep). The $2-short December statement:

| Totals | Rows first | Summary first |
|---|---|---|
| `USD 3,454,137` and `CAD 3,454,137.00` | refused, wrong reason ("states no total") | **allowed** (USD tolerance) |
| `USD 3,454,137` and unlabelled `3,454,137.00` | **allowed** (unlabelled total not read) | **allowed** |
| unlabelled totals, USD and CAD holdings | refused, wrong reason ("states no total") | refused, wrong reason |

## Preview run

On the branch preview alias (serving `3c0a3b1`), in fresh Playwright contexts, desktop (1360×900) and phone (iPhone 13):

| Script | Result | What it covers |
|---|---|---|
| `onb-round6.cjs` | `results-round6.txt`: 36/36 | The refusals, each in both page orders: Update disabled with the reason (CAD and USD named; the USD 2.00 difference; currency not established). For the two currency problems, the review's badge and warning name it, and the generic "doesn't state totals" badge is gone. After each Cancel, the saved workspace is unchanged byte for byte; after a reload, the sweep is still saved ($3,500,000.00). Controls: a USD and an unlabelled total in whole dollars leave Update available in both orders. The fully reconciled statement with a USD and an unlabelled total updates the account, sweep included ($3,454,137.00 after a reload; summary first on desktop, rows first on phone). |
| `../review-ed50b74/onb-round5.cjs` | `results-round5-rerun.txt`: 20/20 | Unchanged. |
| `../review-46fa4f4/onb-round4.cjs` | `results-round4-rerun.txt`: 40/40 | Unchanged. |
| `../onb-round3.cjs` | `results-round3-rerun.txt`: 47/47 | Unchanged (includes the real two-tab retry). |
| `../../statement-first-onboarding-2026-12-08/onb-safeguards.cjs` | `results-safeguards-rerun.txt`: 37/37 | Unchanged. |
| `../onb-accept.cjs` | `results-journey-rerun.txt`: 51/51 | Unchanged. |

`onb-round6.cjs` ran 36/36 locally first on `http://onb.localhost:3139` (a `next start` build). The first local build (`8d37b50`) showed the review's generic badge ("The document doesn't state totals to check against") above the currency warning. `3c0a3b1` replaces it, and the script now checks the badge.

## Regressions

`tests/statementImportReplacementAttribution.test.ts`, section 8: 13 new tests (42 in the file), through `planStatementImport`, `saveStatementImport` and a reload. On `c692215`, 9 fail (`regressions-on-c692215.txt`):
- **USD/CAD, in both orders.** Summary first, Update went through. Rows first, it was refused with the wrong reason.
- **USD/unlabelled, in both orders.** Update went through in both.
- **Currency not established, in both orders.** Refused, with the wrong reason.
- **The fully reconciled control, in both orders.** It fails only at its `statedInCents` assertion; the update succeeded on `c692215` too.
- **The backup round-trip of a USD/CAD statement.** The new `currencyProblem` field is missing on `c692215`.

4 pass on both: the whole-dollar control and the household-total control, each in both orders.
