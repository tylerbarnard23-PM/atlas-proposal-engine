# #139: the review of bad7482, preview evidence (9 December 2026)

Code at `2ad58be` (impact note `518aacc`). Fictional statements only (`pdfs/`, made from `tests/fixtures/syntheticStatementPdf.ts`); no real client data, no AI call.

Run on the branch preview alias (serving `2ad58be`) in fresh Playwright contexts on desktop (1360×900) and phone (iPhone 13), with the workspace origin isolated per context:

| Script | Result | What it covers |
|---|---|---|
| `onb-round3.cjs` | `results-round3.txt`: 47/47 | I. USD 2.00 sweep: Update refused with the difference, Cancel + reload keep the sweep, the reconciled statement updates. J. declared/undeclared equal totals stop in onboarding and the Import Center; repeated-header and equal-balance controls import. K. USD/CAD subtotals by currency in review, the commit panel, Accounts & Assets and the saved completeness; household total labelled USD and converted. L. a real two-tab retry. |
| `../statement-first-onboarding-2026-12-08/onb-safeguards.cjs` | `results-safeguards.txt`: 37/37 | The previous round's safeguards, unchanged. |
| `onb-accept.cjs` | `results-journey.txt`: 51/51 | The onboarding journey. Intended change: its goals check now expects "Household total (USD)". |

`results-round3-local-first-run.txt` is the first local run (45/47): it caught the review badge printing CAD 150,000 as "$150,000.00"; the badge now uses currency codes.

## The two-tab retry (L)

Two pages in one browser context on the same origin. Tab B takes the workspace's real Web Lock (`stratovell-workspace:atlas-proposal-engine`) through `navigator.locks.request`, then renames the household in its own form, so its save waits. Tab A clicks Add, so its commit waits behind B's (2 pending requests observed). B releases the lock; B's save lands first; A reports "Another Stratovell tab saved changes to this engagement first, so the statement wasn't added", shows B's household name, and keeps the statement for review (`39-two-tab-refused.png`). Add again succeeds; after reload both tabs show B's household name, two accounts and $4,019,135.00 (`40-two-tab-retry-saved.png`).

## Regressions

`tests/statementImportReplacementAttribution.test.ts`: 10 tests. On `bad7482` 6 fail (`regressions-on-bad7482.txt`: the sweep update, both equal-total documents, and the three USD/CAD tests); the 4 controls pass on both.
