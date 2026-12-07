# Two Stratovell tabs, one saved workspace (#127)

Recorded on 6 December 2026. Fictional data only: the seeded Blackwell sample household, plus fictional "Okafor" names typed in. No AI, connector or network call. Each run used a fresh browser context on its own isolated `*.localhost` origin, so no saved workspace was touched. Production is unchanged.

- **prev:** a local build of `main` at `d740840` (what production serves), on `tabs-final-prev.localhost:3128`.
- **after:** a local build of this branch, on `tabs-final-after.localhost:3127` and `tabs-final-sweep.localhost:3127`.
- Both builds ran with Node 24 (`npm run build`, `next start`). The scripts: [evidence-run.cjs](evidence-run.cjs) and [echo-sweep.cjs](echo-sweep.cjs). Results: [results-after.json](results-after.json), [results-prev.json](results-prev.json), [results-echo-sweep.json](results-echo-sweep.json).

## Two tabs: **after 12 of 12, prev 5 of 12**

Tab A opens Accounts & Assets, then tab B opens it too. Tab B saves; tab A, opened earlier, then edits.

| # | Check | prev (`main`) | after |
|---|---|---|---|
| 0 | Opening other Stratovell pages (the consent page Claude opens, a dashboard) leaves the advisor's tab as it was: no notice, no save | PASS | PASS |
| 1 | Tab A shows that it now has tab B's change | FAIL: no notice ([prev-01](prev-01-tab-a-updated.png)) | PASS ([after-01](after-01-tab-a-updated.png)) |
| 2 | **The issue's example:** after tab A's edit, tab B's answer (a note and a confirmed value on Apple) is still saved | **FAIL: the note is gone and the value is unconfirmed again** | PASS |
| 3 | Tab A's own edit (a new account) is saved | PASS | PASS |
| 4 | The store version is unchanged (11) | PASS | PASS |
| 5 | Tab B shows tab A's new account without a reload | FAIL ([prev-02](prev-02-tab-b-has-a-account.png)) | PASS ([after-02](after-02-tab-b-has-a-account.png)) |
| 6 | A holding drawer opened in tab A before tab B's note keeps the note when tab A locks the value | FAIL: the note is gone ([prev-03](prev-03-drawer-after-lock.png)) | PASS ([after-03](after-03-drawer-after-lock.png)) |
| 7 | Tab A offers Undo for its own value confirmation | PASS | PASS |
| 8 | Tab A's Undo can't write its earlier copy of a holding over tab B's later note on it | FAIL: Undo was offered and erased the note ([prev-04](prev-04-undo-after-tab-b.png)) | PASS: Undo is dropped once tab A follows tab B ([after-04](after-04-undo-after-tab-b.png)) |
| 9 | Tab A writes nothing back after following tab B's save (no echo) | PASS (prev never follows) | PASS |
| 10 | After a reload, every change from both tabs is there | FAIL | PASS |
| 11 | A save from a newer store version (12) is never written over; tab A says to reload | FAIL: tab A saved it back as version 11 ([prev-05](prev-05-newer-version.png)) | PASS: the alert stays in view ([after-05](after-05-newer-version.png)) |

The five checks that pass on `main` don't depend on the fix: they guard that it changes nothing else.

## No echo on any page: **17 of 17**

For each app page: two tabs of that page, plus a third tab that changes a holding's value, so everything derived from holdings is derived again. Each tab's saves are counted while idle and after the change.

- **Found and fixed:** on Stratovell AI (and `/insights`, which opens it), Portfolio checks saved the checks it re-derives after every change, each time with new random ids and a new time. Two such tabs re-saved each other's identical checks without end: 65 saves each in two idle seconds, 176 after one change. `setInsights` now saves only when a check itself changed. Vitest has the regression (`tests/tabSync.test.ts`).
- **Now:** every page saves nothing while idle. After the change, each Stratovell AI tab saves the new checks once and stops. No tab showed the "wasn't saved" alert.
- The editing tab shows the routine "updated" notice when a Stratovell AI tab saved the new checks. That is expected: they are part of the saved workspace.

## What is not shown here
- **A refused write.** It needs two tabs to save within the same few milliseconds, which a script can't arrange reliably through the page. Vitest covers it with the real store: the write is refused, the tab follows the latest save and shows the alert, and the next edit saves on top.
- **The answer card from PR #126.** It isn't on `main`. Here, tab B's change is a note and a value confirmation in the holding drawer. The answer card saves through the same store actions, so it is covered the same way once both are merged.
