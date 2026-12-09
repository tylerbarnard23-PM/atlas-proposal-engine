# #139: the review of 46fa4f4, preview evidence (9 December 2026)

Code at `318573b` (impact note `6d4826f`). Fictional statements only (`pdfs/`, made from `tests/fixtures/syntheticStatementPdf.ts`); no real client data, no AI call.

Run on the branch preview alias (serving `318573b`) in fresh Playwright contexts, desktop (1360×900) and phone (iPhone 13):

| Script | Result | What it covers |
|---|---|---|
| `onb-round4.cjs` | `results-round4.txt`: 40/40 | P. printed precision: `3,454,137.00 USD` and `USD 3,454,137.00` with the rows USD 2.00 short block Update (the $2.00 difference shown); the saved sweep survives Cancel and reload; `3,454,137 USD` leaves Update available; the full `3,454,137.00 USD` statement updates. Q. USD accounts, CAD household total: both figures apart, explained, in the review, Accounts & Assets and the saved record, after a reload and after a backup exported and restored into a fresh browser. R. the "consolidating two accounts" footer statement saves through onboarding and the Import Center; "This statement covers two accounts.", "Consolidated statement: 2 accounts" and the undeclared equal-totals document still stop in both. |
| `../onb-round3.cjs` | `results-round3-rerun.txt`: 47/47 | The previous round's checks, unchanged, including the real two-tab retry. |
| `../../statement-first-onboarding-2026-12-08/onb-safeguards.cjs` | `results-safeguards-rerun.txt`: 37/37 | Unchanged. |
| `../onb-accept.cjs` | `results-journey-rerun.txt`: 51/51 | Unchanged. |

The first local run of `onb-round4.cjs` stopped at the Import Center step: its "Load as new client" asks for confirmation, which the script dismisses. The script now adds the statement to a fresh blank household with "Add to current client"; no product change.

## Regressions

`tests/statementImportReplacementAttribution.test.ts`: 11 new tests (21 in the file). On `46fa4f4` 6 fail (`regressions-on-46fa4f4.txt`):
- the `3,454,137.00 USD` refusal;
- the full `3,454,137.00 USD` control, at its `statedInCents` assertion only (its update would succeed on `46fa4f4` too);
- the three household-total tests;
- the footer statement.

The `USD 3,454,137.00` refusal, the two whole-dollar controls and the two declared-document controls pass on both.
