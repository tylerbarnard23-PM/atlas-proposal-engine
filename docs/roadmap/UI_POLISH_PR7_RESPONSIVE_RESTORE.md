# UI polish PR 7: responsiveness and restore

Status: design and contract impact note, written before the first code change. Plan:
[FINAL_UI_UX_POLISH_PLAN.md](FINAL_UI_UX_POLISH_PLAN.md), PR 7 (item 8h; backlog items 3 and 4). Backlog source:
[POST_MIGRATION_BACKLOG.md](POST_MIGRATION_BACKLOG.md). PR 3 and PR 5 each recorded one phone defect for this PR, and
both are included.

Branch `feat/ui-pr7-responsive-restore` from `feat/final-ui-ux-polish` (d833ed4). PRs 1 to 6 don't touch the files
changed here.

## What the advisor saw before

The baseline was measured with `docs/evidence/ui-polish-pr7-2026-12-24/scripts/pr7.cjs`, on desktop (1440 × 900) and
iPhone 13. It ran on PR 6's build, which has no PR 7 change, against the fictional Okafor statements, each run on its
own `*.localhost` origin.

### 1. The landing page's first actions do nothing until the page has loaded (backlog 3)

**Upload client statements**, **Enter holdings manually** and **Try a fictional sample** are `<button>`s whose only
behaviour is a click handler. Until the page's scripts have loaded, a tap does nothing and shows nothing. With the
scripts held back, all three taps left the page where it was, on desktop and phone (0 of 3 acted).

### 2. The statement review table is loose and wide (8h)

On the Okafor brokerage statement it has 8 columns:

> Account / asset · Category · Account type · Asset class · As of · Value · Cost basis · Source

- **Category** is "—" on every row.
- **Account type** ("Taxable Brokerage") and **As of** ("Nov 30, 2026") repeat on every row of the account.

The narrow columns wrap the names, the type and the date onto two or three lines.

| | Desktop | Phone |
| --- | --- | --- |
| Average row height | 71 px | 79 px |
| Table height, 8 rows | 650 px | 710 px |
| Table width | 854 px (fits) | 832 px, 516 px wider than its frame |

### 3. A client's name in the list doesn't travel in its backup (backup 4)

1. Renamed the Okafor client "Okafor review 2027" in the client list.
2. Downloaded its backup, deleted the client and restored the backup. The row came back as "Okafor Household
   (fictional)", so the rename had to be done again.
3. Renamed the client again and restored the same backup over it. The row kept the later name.

The backup has no field for the name: it is kept only in the client list (`stratovell-engagements`), not in the
workspace.

### 4. Two phone defects recorded by earlier PRs

- **PDF preview, on a phone.** Recorded by PR 3. Deliver › PDF embeds the 8.5-inch document (816 px) in a frame as
  wide as the card, so the right part of each page is cut off. The page itself fits the width.
- **The questionnaire's view switch, on a 390 px phone.** Recorded by PR 5. "View full questionnaire" runs past the
  card's right edge: the switch can't shrink (`shrink-0`) and its two labels don't wrap.

## What changes

### A. Landing actions are links until the page has loaded

Each first action is a link to a page that handles it in any browser state, so a tap before load goes there. Once the
page has loaded, the same element keeps today's behaviour: the click handler prevents the link and does what it does
now.

| Action | Address before load | That page, in every state |
| --- | --- | --- |
| Upload client statements | `/sample/start-own?next=/onboarding` (`UPLOAD_START`) | **New visitor:** a blank client, then the upload. **Saved work:** says so and links to the client list, replacing nothing. **In the sample:** asks to leave it first. |
| Enter holdings manually | `/sample/start-own?next=/engagement/portfolio/accounts` (`MANUAL_START`) | the same |
| Try a fictional sample | `/sample/open?next=/engagement/proposal` | Explains the sample and opens it on **Open the sample**. The advisor's work isn't touched. |

These are the pages the loaded handlers already use or link to, so no new route is added. A returning advisor's
actions (Open your clients, Return to…) appear only after load, as today, and are already links.

### B. A compact statement table

The table drops from 8 columns to 5: Account / asset, Asset class, Value, Cost basis and Source.

- **Account type** is shown once, in the account's row.
- **As of** is shown once, in the account's row, when every row of the account has the same date. Otherwise, each row
  shows its date, or "Date not stated", under the asset's name, in the warning colour it uses now.
- **Category** is shown under the asset's name, only when the statement has one.

Nothing is removed from the review: every value, date and source, and every warning, is still shown. Cost basis entry
and the unmatched-row controls are unchanged. What the import saves is unchanged; this is display only.

### C. Backups keep the client's name in the list

- **Export.** Both exports add the advisor's name for the client as `listName`, a top-level text of 1 to 120
  characters (the rename dialog's limit). It is written only when the client has a name of its own, so a backup of a
  client without one stays byte-identical to today's. The two exports are the row menu's **Download backup** and
  Settings › Backup.
- **Preview.** When the file carries a name, the restore preview says "Name in your client list: …".
- **Restore as a new client.** The new entry gets the name.
- **Restore over the same client** (client list). The entry takes the backup's name, in the same locked write as the
  workspace. If the list can't be saved, the previous workspace is put back and nothing changes. A backup without a
  name leaves the current name as it is.
- **Settings › Backup › Restore.** After the workspace is restored, the engagement this tab shows takes the backup's
  name. If that one write fails, the restore still stands and the message says to rename the client from the list.

The format identifier `atlas-workspace-backup`, `schemaVersion` 1 and `workspaceVersion` 13 are unchanged. Restore reads
the field only from a version 13 file; older versions don't accept it.

### D. Phone layout

- **PDF preview.** On a frame narrower than the document, the document is scaled down to the frame's width, so the whole
  page width is visible. It is never scaled above its size. The scale comes from the frame's measured width, nothing
  else; the template and the issued PDF are not touched.
- **Questionnaire view switch.** On a phone, the switch takes the card's full width and each half wraps its label.
  From `sm` up, it is unchanged.

## Contract impact note

| Area | Note |
| --- | --- |
| Engine and ordering | **N/A.** No calculation changes. |
| Desk and previews | **N/A.** |
| Store paths | **N/A** for the store's state and `STORE_VERSION` (13): the name lives in the client list, which isn't part of the store. **Affected:** `restoreWorkspace`'s caller in `src/components/settings/WorkspaceBackupPanel.tsx` renames the bound engagement after a successful restore. **Evidence:** a test that a failed rename leaves the restore in place and says so. |
| Readiness | **N/A.** The PDF preview's frame scale is display only; the final-PDF route and the template are unchanged. |
| Copilot / connector | **N/A.** The list name isn't in any share. A test pins that the share projection never carries it. |
| Backups | **Affected:** `src/engines/workspaceBackup.ts` (the v13 strict envelope and the allow-list, `createBackup`, `exportBackup`, `backupPreview`); `src/components/clients/ClientDialogs.tsx` (row export, restore new and replace); `src/engines/engagements.ts` (`replaceEngagementWorkspace` takes an optional name). **Evidence:** export with and without a name (without one, byte-identical to today); a strict restore refuses a name that is empty, too long or not text; versions 6 to 12 restore as today and refuse the field; restore as new, over the same client, and from Settings each apply the name; a backup without one keeps the current name; a failed list write puts the workspace back. |
| Transitions | **N/A.** |
| Alternatives | **N/A.** |
| Money semantics | **N/A.** The statement table shows the same values, dates and currencies, rearranged. A test pins that each row's date, or "Date not stated", is still shown when the account's rows differ. |
| Privacy and authority | **N/A** for new data or services. The name is the advisor's own text, saved in a file that already holds the client's name and never leaves the browser. Fictional data only. |

**Rollback.** A backup that carries a name fails the strict check of any build before this change, which refuses it
with its usual message and changes nothing. Backups without a name restore on either build. The rehearsal below shows
both.

**Migration rehearsal.** There is no database or store migration. The rehearsal for this PR checks backups across the
two builds:
- a backup made before this change restores on the new build as it does today;
- a named backup made on the new build restores its name there;
- an unnamed one made on the new build restores on the old build.

## Tests (written first, to fail on d833ed4)

- `tests/uiPolish/landingBeforeLoad.test.ts`: as served, each first action is a link to the address in table A. The
  page's markup has no first action that is a bare button.
- `tests/uiPolish/statementTableDensity.test.ts`:
  - the review table has 5 columns;
  - the account type and a shared date appear once per account;
  - the dates show per row when they differ, with "Date not stated" kept;
  - Category shows only when it is stated.
- `tests/uiPolish/backupListName.test.ts`: covers the backup rows of the impact note, through `createBackup`,
  `exportBackup`, `parseBackup`, `restoreDestination`, `createEngagement` and `replaceEngagementWorkspace` with an
  in-memory storage and locks.
- `tests/uiPolish/phoneFit.test.ts`:
  - the preview's scale is the frame's width divided by 816 px, at most 1;
  - the view switch's classes are full width with wrapping labels below `sm`.

Existing backup, restore and client-list tests run unchanged.

## Results

Implementation: 7b68c08. The evidence is in [docs/evidence/ui-polish-pr7-2026-12-24](../evidence/ui-polish-pr7-2026-12-24/README.md).

**Checks in this container**
- Typecheck: passed.
- Full Vitest: 2,919 passed and 44 skipped (the two private-PDF tests are among the skips). The 4 failures are the `tests/pdfPageNotice.test.ts` tests that fail only in this container and pass in CI.
- The 20 PR 7 tests passed: 9 for the backup list name, 3 for the landing links, 5 for the statement table and 3 for the phone fit.
- The 51 statement-import integrity tests passed, including the one with its column positions updated on purpose.
- The discovery, client-list and backup suites: 124 passed.
- Extraction eval: exit 0.
- Build: passed.

**Browser checks on the build, before and after**

| | Before | After |
| --- | --- | --- |
| Desktop | 6/11 | 11/11 |
| Phone | 4/11 | 11/11 |

- **A. Landing taps:** all three first actions now act before the page has loaded.
- **B. Statement table:** 8 → 5 columns.
  - Desktop: 70 px shorter.
  - Phone: 215 px narrower, but 38 px taller because of the account detail line.
- **C. Backups:** both restores keep the backup's list name. The backup's format and version are unchanged.
- **D. Phone fit:**
  - The PDF preview now shows 100% of each page's width at scale 0.436, against 43.6% before.
  - The questionnaire's view switch now stays inside its card. Before, it ran 16 px past it.

No console or page errors were recorded apart from the deliberately blocked script requests in section A.

**Backup rehearsal across the two builds: 8/8 checks passed.**
- A backup made before this change restores on the new build as it does today.
- A named backup made on the new build restores its name there.
- An unnamed backup made on the new build restores on the old build.
- A named backup made on the new build is refused by the old build. The message is `Unrecognized key: "listName"`, and nothing changes. This is the rollback cost described above.
