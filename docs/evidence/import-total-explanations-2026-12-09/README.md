# #140 and the #141 review: explaining the total decisions, preview evidence (9 December 2026)

Code at `7d5693a`:
- impact notes `aa71e83` (#140) and `f9ee9f9` (#141 review);
- first round `8295e8c`.

Fictional data only, no AI call. Statements are reused from `../statement-first-onboarding-2026-12-09/` (`pdfs/`, `review-ed50b74/pdfs/`, `review-c692215/pdfs/`). The no-total control, `pdfs/okafor-sweep-no-total-2026-11-30.pdf`, is the saved sweep fixture (`SWEEP_SAVED_LINES`) without its total line.

Both scripts ran on the branch preview alias serving `7d5693a`, in fresh Playwright contexts on desktop (1360×900) and phone (iPhone 13).

| Script | Preview | Local (`next start`, `*.localhost`) |
|---|---|---|
| `onb-140.cjs` | `results-140.txt`: 74/74 | `results-140-local.txt`: 74/74 |
| `onb-141-backup.cjs` | `results-141-backup.txt`: 30/30 | `results-141-backup-local.txt`: 30/30 |

## onb-141-backup.cjs: statements saved by released #139, restored without reimporting

**A. On the released site (https://atlas-proposal-engine.vercel.app, still #139):**
- Each fictional statement is imported in a fresh browser.
- Released #139 says "no stated total" for the currency cases.
- A workspace backup is exported to `backups-139/`. Each file is checked to be in #139's shape: the completeness is `unknown` / `no_stated_total` with no `currencyProblem`, and the reason is on `extraction.reconciliation.currencyProblem`.

**B. On the preview:** each backup is restored into a fresh, empty browser. Nothing is reimported.

| Backup | Import incomplete (Accounts & Assets) and readiness (PDF Preview) |
|---|---|
| `backup-139-conflict.json` | "its account total is printed in different currencies (CAD and USD), so the import can't be checked against it and its completeness is unknown" |
| `backup-139-unknown.json` | "its account total doesn't state a currency and its holdings are in several currencies (CAD, USD), so …" |
| `backup-139-no-total.json` (control) | the existing line: "no stated total to check the import against, so completeness is unknown" |

For each backup:
- The text is the same after a reload, and after the preview's own backup is restored into another fresh browser.
- The stored completeness is byte for byte the one in the #139 backup: nothing is rewritten.
- Readiness carries the corrected advice: "… or the total itself can't be used (none was found, or its currency is conflicting or not stated)".

Screens: `81-restored-139-<conflict|unknown|no-total>-<accounts|readiness>.png`, with a `phone-` prefix for iPhone 13.

## onb-140.cjs: import review and fresh saves

**The USD 2.00 shortfall** (total printed once, and twice in both page orders):
- The badge reads "**Not an exact match.** 2 rows add up to USD 3,509,998.00, USD 2.00 short of the statement total of USD 3,510,000.00." It attributes no cause: the word "rounding" no longer appears in the review.
- The account row reads "USD 2.00 short of the statement total".
- One Update warning gives the same figures and says that an update replaces saved positions, so it must match to the cent. Update stays disabled.
- There is no prompt to add a second account.
- Cancel leaves the saved workspace unchanged byte for byte, and the sweep survives a reload.

**Controls:**
- Whole dollars only: Update stays available.
- Exact match: "Matches the statement's total", and the update succeeds ($3,510,000.00 after a reload).

**Fresh saves, both currency cases, both page orders:**
- Still open names the currencies.
- Once saved, the Import incomplete notice and readiness name them too, with the corrected advice.
- The text holds after a reload and after a backup restore.

Screens: `71-shortfall-review.png` and `71-shortfall-update-warning.png` (the corrected $2 badge and the Update warning), plus `72-*` and `73-*`, each with a `phone-` variant.

## Regressions

- `regressions-on-6e4985e.txt`: on the first round's code, 8 of the new tests fail:
  - the #139 records (both currency cases);
  - the read-only rule;
  - the approved version under #139;
  - the badge wording (both orders, plus the whole-dollar badge).

  The genuine no-total control passes on both.
- `regressions-on-d9ec091.txt`: the first round's 15 failures on `main`.
