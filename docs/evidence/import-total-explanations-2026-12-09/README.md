# #140: explaining the total decisions, preview evidence (9 December 2026)

Code at `8295e8c` (impact note `aa71e83`). Fictional statements only, reused from `../statement-first-onboarding-2026-12-09/` (`pdfs/` and the `review-ed50b74/pdfs/` and `review-c692215/pdfs/` copies). No real client data, no AI call.

Run with `onb-140.cjs` on the branch preview alias (serving `8295e8c`), in fresh Playwright contexts on desktop (1360×900) and phone (iPhone 13): `results-140.txt`, 74/74. The same script against a local `next start` on an isolated `*.localhost` origin: `results-140-local.txt`, 74/74.

## What it checks

**A. The USD 2.00 shortfall** (total printed once, and printed twice in both page orders):
- The import badge is neutral: "Within rounding of the statement's total", giving the currency and the amount short. It never says "Matches the statement's total".
- The account row says the same thing ("within rounding: USD 2.00 short").
- One Update warning gives the same figures and why Update is blocked. Update stays disabled.
- The commit line doesn't prompt you to add a second account.
- Cancel leaves the saved workspace unchanged, byte for byte, and the sweep survives a reload.

**Controls:**
- Whole dollars only (both orders): Update stays available, as before.
- Exact match: the badge reads "Matches the statement's total" and the update succeeds, showing $3,510,000.00 after a reload.

**B. Saved currency problems:**
- USD and CAD account totals: "its account total is printed in different currencies (CAD and USD)".
- Unlabelled totals over USD and CAD holdings: "its account total doesn't state a currency and its holdings are in several currencies (CAD, USD)".

For each, in both page orders:
- At review, the explanation appears once and Still open names the currencies.
- Once saved, the Import incomplete notice (Accounts & Assets) and readiness (PDF Preview) give the same sentence.
- The sentence is unchanged after a reload, and after a backup restored into a fresh browser and reloaded.

## Screenshots (desktop; `phone-` prefix for iPhone 13)

| File | Screen |
|---|---|
| `71-shortfall-review.png` | Import review: the neutral within-rounding badge and the account row |
| `71-shortfall-update-warning.png` | The Update warning and the commit line |
| `72-saved-conflict-review.png` | USD/CAD totals at review: one explanation, Still open names the currencies |
| `72-saved-conflict-accounts-<order>.png`, `72-saved-conflict-readiness-<order>.png` | Saved: Import incomplete and readiness, after the backup restore |
| `73-saved-unknown-*.png` | The same for unlabelled totals over USD and CAD holdings |

## Regressions

`tests/statementImportReplacementAttribution.test.ts`: 53 tests. On `d9ec091` 15 fail (`regressions-on-d9ec091.txt`):
- the 8 new #140 tests;
- 7 existing tests whose refusal sentence was intentionally reworded.
