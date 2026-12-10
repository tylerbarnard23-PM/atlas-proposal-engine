# Import review: browser evidence, 7 December 2026

The first queued advisor-workflow priority (draft PR #128): review and correct a statement inside the PDF import, before loading it. The workflow and impact note are in [IMPORT_REVIEW.md](../../roadmap/IMPORT_REVIEW.md).

**Statement:** `IMPORT_REVIEW_LINES` in `tests/fixtures/syntheticStatementPdf.ts`. It is a fictional custodian and household ("Harbor Point Custody", "Fictional Rivera Household") with four positions and a stated total of USD 560,000.00.
- The Harbor Point Income Fund row has no readable market value (the unmatched row).
- The statement gives no cost basis.

The PDF is generated from that fixture with `textPdf()`. All data is synthetic.

**Run:** the production build of this branch (`next start -p 3977`), on isolated `*.localhost` origins with a fresh browser profile for each scenario. Command:

```
node walkthrough.cjs <rivera-statement.pdf> <outDir>
```

**Result: 14 of 14 checks pass** ([results.txt](results.txt)).

| Screenshot | What it shows |
|---|---|
| [01-before-review.png](01-before-review.png) | Before review: recognized USD 535,000.00 against the stated 560,000.00, a difference of 25,000.00. The unmatched row is "Value not read: not imported", never a zero. The cost-basis inputs appear for the two positions, and cash isn't asked. **Still open** lists two final-PDF blockers ("Imported documents fully accounted for"), the missing cost basis and what it does and doesn't block, and the values still to confirm. |
| [02-trace-unmatched-row.png](02-trace-unmatched-row.png) | Trace: the row opens to its page and the statement's own text. |
| [03-after-review.png](03-after-review.png) | After review: an entry with a fraction of a cent is refused first. Then 25,000 is entered for the fund, a cost basis of 281,250.50 for VTI, and Unknown for AGG and the fund. The account is "accounted for", each entry is labelled "entered by you" or "recorded by you", and no import blocker is left. The four values still need confirming. |
| [04-loaded-confirm-values.png](04-loaded-confirm-values.png) | Loaded: Accounts & Assets shows the reconciled import and the advisor's review summary (`SourceDocument.notes`). The fund is listed as an advisor-entered value on page 1. The same view survives a reload, checked in the saved workspace. |
| [05-unresolved-readiness.png](05-unresolved-readiness.png) | Left unresolved and loaded: PDF Preview's readiness names both blockers (rows add up to 535,000.00 against 560,000.00; one row couldn't be read). |
| [06-phone-still-open.png](06-phone-still-open.png) | At 390 px: the table scrolls inside its card and the page has no horizontal scroll. |

## Review of c2de17a: an entered value in another currency

**Statement:** `CAD_ROW_LINES` (fictional "Northwind Sample Custody"). Its USD row matches the USD 100.00 total, and one unreadable row is in CAD. The advisor enters CAD 25.00. Command: `node cad-walkthrough.cjs <northwind-statement.pdf> <outDir> <origin>`.

**Result: 9 of 9 pass** ([results-cad.txt](results-cad.txt)). The first walkthrough was rerun on the same build and still passes 14 of 14 ([results.txt](results.txt)).

| Screenshot | What it shows |
|---|---|
| [07-cad-entry-unverified.png](07-cad-entry-unverified.png) | The CAD value is kept as entered ("CAD 25.00 entered by you"), and the subtotal is per currency ("USD 100.00 + CAD 25.00"), never 125. The account says "total can't be verified", the alert explains why, and Still open lists the final-PDF blocker. |
| [08-cad-loaded.png](08-cad-loaded.png) | Accounts & Assets gives the same reason. After a reload the saved workspace still holds `total_unverified` and the CAD 25 holding. |
| [09-cad-readiness.png](09-cad-readiness.png) | PDF Preview readiness names the blocker. |
