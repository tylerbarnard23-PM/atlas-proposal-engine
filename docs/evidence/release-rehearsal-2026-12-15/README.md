# Release rehearsal, 15 Dec: migration, older code and the advisor's browser data

What the release does to existing data, checked against the released code (`main` at `507048f`, store version 11, migrations 0001 and 0002) and the release candidate (store version 13, migration 0003). The runbook built on these results is [RELEASE_RUNBOOK.md](../../roadmap/RELEASE_RUNBOOK.md).

- **Fictional data only.** Every share, workspace and client here is fictional. No Claude call was made, and no production database or credential was used.
- **Isolated.** One local PostgreSQL 16 database (`rehearsal_rel`), created empty for the run, and one browser profile on `http://rollback.localhost:3990`.

## 1. Database: released schema, migration, older code, roll forward

`run-db-rehearsal.sh` runs five phases against one database, alternating the two code versions. The phase files are `phaseA-released.test.ts.txt` (run by the released code) and `phaseB-release.test.ts.txt` (run by the release code); the script copies them into each worktree's `tests/`. They are stored as `.txt` so the repository's typecheck doesn't compile them. The outcomes are in `db-rehearsal-results.json`, which holds no token or key.

| Phase | Code | What happened | Result |
|---|---|---|---|
| A | released | Migrations 0001 and 0002. Four fictional shares made with the released code. Share 1 gets a Claude proposal; share 2 is read only; share 3 is stopped; share 4 gets a proposal, then an update from the page (which clears the draft) | 3 shares, 1 draft, 6 tokens; workspace at store version 11 |
| B0 | release, before migrating | Claude reads, and the advisor's share list | Both 503 "Use in Claude isn't available on this site right now." (`retryable`). Fails closed; nothing written |
| B | release | `migrate` applies `0003_share_revision`; a second run applies nothing | Rows unchanged. Each share gets one backfilled event and is `legacy` at revision 1 |
| | | Share 1's proposal from before the release | Kept, listed and opened; labelled `historical` |
| | | Share 3 (stopped before the release) | Still gone |
| | | Share 2 in an old Claude conversation: `propose_allocation` without `share_revision` | Refused with instructions: read the overview and scope, then call again with `share_revision 1`. Nothing saved |
| | | The overview read again | Ends with "Stratovell share revision: 1" |
| | | The proposal at revision 1 | Saved, `verified` |
| | | The version-11 workspace | Upgraded to version 13; the client kept |
| | | An older tab's update (no revision contract) | 400 "This page is out of date. Reload Stratovell and share again." Nothing changed |
| | | The same update after a reload | Revision 2 |
| | | A refresh token issued by the released code | Still refreshes (200) |
| | | A new share made by the release (share 5) | `tracked` |
| C | released, on the migrated schema (a rollback, or the deploy window) | Claude reads shares 1, 2 and 5 | All read |
| | | Share 1's historical proposal | Listed and opened |
| | | An update from a released page (share 2) | Saved (200) |
| | | A Claude proposal through the released code (share 5) | Refused by the database trigger. The released code doesn't handle that error, so Claude gets a server error (500). No draft saved |
| | | A new share made by the released code (share 6) | Made |
| D | release again (roll forward) | Share 2 | Revision 2, timeline `…, updated@2(untracked)`: the released page's update is recorded |
| | | A proposal for revision 1 on share 2 | Refused: "This decision is for update 1, but the advisor's latest update is 2. Nothing was saved…" |
| | | The proposal at revision 2 | Saved |
| | | Share 5 | Unaffected by the refused released proposal |
| | | Share 6 (made by the released code after the migration) | `legacy`, `shared@1(untracked)`, and Claude can decide it |
| | | Share 1 | Still historical |
| | | Stop sharing on share 1 | Its events are deleted (0 left); its token gets 401 |

The schema before and after the migration differs only by the 0003 additions: the columns, the events table and its indexes, the two functions and the two triggers.

## 2. Browser: release, rollback and roll forward

`rollback-browser.cjs`, driven by `run-rollback-browser.sh`, keeps one browser profile and swaps the server behind it: the released build, then the release build, then the released build again (a rollback), then the release build (roll forward). The checks are in `rollback-results.json`; all 12 pass.

| Phase | Server | Check | Result |
|---|---|---|---|
| released-1 | released | The advisor's workspace is saved under `atlas-proposal-engine` at store version 11 | Pass |
| release-1 | release | Adopted as engagement #1 under the same key | Pass |
| | | Adoption alone leaves the saved workspace byte-identical | Pass |
| | | An edit is saved by the release at store version 13 | Pass |
| | | A second client is saved under its own `stratovell-engagement:` key | Pass |
| released-2 | released (rollback) | The released build shows "A newer version of Stratovell saved this workspace in another tab. Changes made in this tab aren't saved. Reload this tab to keep working." | Pass (`rollback-3-rollback-notice.png`) |
| | | An edit in the released build overwrites nothing the release saved | Pass: no key changed |
| release-2 | release (roll forward) | Both clients are listed | Pass (`rollback-5-roll-forward-clients.png`) |
| | | Engagement #1 shows the edit made after the release | Pass |
| | | The second client opens with its data | Pass |
| | | Engagement #1's saved workspace is the one the release saved | Pass |

What a rollback means for the advisor, from these results:

- A workspace the release has saved is read-only in the released build. The notice says "in another tab", which is the released build's wording; it can't be changed after the fact.
- Clients created only in the release aren't visible in the released build. They aren't deleted, and they come back on roll forward.

## 3. Backups

Covered by the release's own suite, not rehearsed separately:

- **Version 12:** `tests/classificationStore.test.ts` ("a v12 file restores with none"). A v12 file restores as version 13 with no classifications.
- **Version 11:**
  - `tests/discoveryStore.test.ts` ("restores a v11 file with every answer and review intact");
  - `tests/approvedSnapshot.test.ts` (PR 1: "a v11 file with an approved version");
  - `tests/claudeLedWorkflow.test.ts` ("v11 backups carry origin through export, restore and reload").
- **Versions 6 to 10:** still supported (`SUPPORTED_OLDER_WORKSPACE_VERSIONS`).
- **The released code can't restore a version-13 backup.** It supports version 11 and older. During a rollback, keep version-13 backups for the roll forward.

## Reproduce

These scripts need the scratchpad worktrees used for this run: `wt-main` (detached at `507048f`, built) and `wt-rel` (the release candidate, built), and a local PostgreSQL 16 on port 55432.

- **Database:** `bash run-db-rehearsal.sh`
- **Browser:** `bash run-rollback-browser.sh`

Screenshots are at device scale 1.
