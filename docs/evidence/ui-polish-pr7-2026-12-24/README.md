# UI polish PR 7: responsiveness and backup restoration (24 Dec 2026)

Fictional data only. Each run uses its own `*.localhost` origin in a new browser context, so no saved workspace was touched. Nothing ran on a Gateway, and no Claude calls were made.

- **Before:** the build of `feat/ui-pr6-sharing` (PR 6, the base of this stack), on port 3994.
- **After:** the build of this branch, on port 3996.
- **Viewports:** desktop 1440×900, and phone (iPhone 13 emulation).
- **Script:** `scripts/pr7.cjs <before|after> <desktop|phone> <port> <statementsDir> <outDir>`, with the fictional Okafor statements from `docs/evidence/discovery-confirm-next-2026-12-20/statements`.
- **Results:** in `pr7-<before|after>-<desktop|phone>.json`. Screenshots are in `shots/`, colour-reduced, and phone shots are halved.

## Checks

| Check | Before, desktop | Before, phone | After, desktop | After, phone |
| --- | --- | --- | --- | --- |
| A. "Upload statements" tapped before the page has loaded goes somewhere | no | no | yes | yes |
| A. "Enter manually" tapped before load goes somewhere | no | no | yes | yes |
| A. "Try a sample proposal" tapped before load goes somewhere | no | no | yes | yes |
| B. The statement screen fits the page width | yes | yes | yes | yes |
| C. The client's name in the list changes as renamed | yes | yes | yes | yes |
| C. The backup format and version are unchanged (`atlas-workspace-backup`, 13) | yes | yes | yes | yes |
| C. Restore as a new client keeps the backup's list name | no | no | yes | yes |
| C. Restore over the client applies the backup's list name | no | no | yes | yes |
| C. The client list fits the page width | yes | yes | yes | yes |
| D1. The PDF preview shows the page's full width | yes | no (43.6%) | yes | yes (scale 0.436) |
| D2. The questionnaire's view switch stays inside its card | yes | no (16 px past it) | yes | yes |
| **Passed** | **6/11** | **4/11** | **11/11** | **11/11** |

In section A the page's scripts are held back, so it never finishes loading. Before this PR, the three buttons did nothing in that state. They are now links:

- "Upload statements" goes to `/sample/start-own?next=/onboarding`.
- "Enter manually" goes to `/sample/start-own?next=/engagement/portfolio/accounts`.
- "Try a sample proposal" goes to `/sample/open?next=/engagement/proposal`.

Each of those pages handles the request without the landing page's scripts. Once the page has loaded, a click runs the action as before.

### Console errors

| Run | Errors |
| --- | --- |
| Before | 36 |
| After | 71 |

Every one is `Failed to load resource: net::ERR_FAILED`, which is section A holding back the scripts on purpose. The after run has more because the early taps now reach other pages, and those pages' scripts are held back too. No other console or page errors were recorded.

## Statement review table (B)

| | Before, desktop | After, desktop | Before, phone | After, phone |
| --- | --- | --- | --- | --- |
| Columns | 8 | 5 | 8 | 5 |
| Table width (px) | 854 | 854 | 832 | 617 |
| Table height (px) | 650 | 580 | 710 | 748 |
| Average row height (px) | 71.4 | 62.4 | 78.9 | 78.9 |

**What moved:**
- The account type appears once in the account's row.
- When all of an account's rows share a date, that date also appears once in the account's row.
- A differing or missing date, and a stated category, appear under the asset's name.

**Effect:**
- On desktop the table is 70 px shorter.
- On a phone it is 215 px narrower, so less sideways scrolling inside the table.
- On a phone it is 38 px taller, because the account row gains its detail line while the asset rows keep their height.

Values, classes, cost basis and sources are unchanged.

## Phone fit (D)

**PDF preview (D1).** The document is 816 px wide.
- Before, the 356 px frame showed 43.6% of each page's width, and the rest was cut off.
- After, the frame scales the document to fit at 0.436 (the meeting view's own fit scale) and shows the whole width. The frame keeps its height.

The template, the issued PDF and print are unchanged.

**Questionnaire view switch (D2).** Before, the switch ran 16 px past the edge of its card on a phone. After, below the `sm` breakpoint:
- the switch fills the card's width in two equal halves;
- the labels wrap;
- each half is 44 px tall, a full touch target.

From `sm` up it is the same inline switch as before.

## Backup rehearsal across the two builds

`scripts/rehearsal.cjs <oldPort> <newPort> <statementsDir> <outDir>`, desktop, with each step on its own origin. The old build is the one before PR 7, and the new build is PR 7's. Results are in `pr7-rehearsal.json`: **8/8 checks passed** with no console or page errors.

| Backup | Restored on | Result |
| --- | --- | --- |
| Made on the old build (renamed in the list, but the old build writes no name) | New build | Restores as today. The list shows the household's name. |
| Made on the new build with a list name | New build | Restores with the name ("Name in your client list" is shown in the preview). |
| Made on the new build without a list name (no `listName` key, the same keys as the old build's) | Old build | Restores as today. |
| Made on the new build with a list name | Old build | Refused with the old build's usual strict-check message, `Unrecognized key: "listName"`, and the list is unchanged (`shots/rehearsal-4-new-named-on-old.png`). |

All three backups keep `atlas-workspace-backup`, version 13.

The last row is the rollback cost. If this change were rolled back, a backup that carries a list name would not restore on the old build until the field was removed. Backups without one restore on either build.

## Screenshots

| Area | Files in `shots/` |
| --- | --- |
| A, landing after an early tap | `*-A-landing-after-early-tap.png` |
| B, statement table and screen | `after-*-B-statement-table.png`, `after-*-B-statement-screen.png` |
| C, restore previews and the list after restore | `after-*-C-restore-new-preview.png`, `after-*-C-restore-replace-preview.png`, `*-C-list-after-restore-new.png` |
| D, PDF preview and view switch | `*-D-pdf-preview.png`, `*-D-view-switch.png` |
