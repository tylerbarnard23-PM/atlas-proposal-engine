# Multiple-client management: browser acceptance (13 December 2026)

Fictional households only (Halvorsen, Varga, Osei; every name is marked "fictional"). The run used a production build (`next start`) on the isolated origin `http://proposal.localhost:3979`, a fresh PostgreSQL database and the fake Claude provider. No real client data, no Claude call.

`acceptance-run.cjs` ran once as desktop (1360×900) and once as phone (iPhone 13): **74 of 74 checks passed** (37 per device), recorded in `results.json`. Rerun on 14 December after the owner removed the engagement #1 restore exception.

| Step | What was checked | Screens |
|---|---|---|
| First visit | The clients home is empty and offers Upload a statement first | `d-01-empty.png` |
| Create | Upload a statement opens `/onboarding?e=<new id>`; Enter manually opens accounts; three distinct engagements | `d-03-list-three.png`, `p-03-list-three.png` |
| Search, rename | Accent- and case-insensitive search; rename changes only the list label | |
| Archive | Archive with Undo; Archived filter; Move back to active | `d-05-archived-notice.png` |
| Two tabs | Each tab edits its own client; each stays on its client after reload without `?e=` | |
| Backup, replace | A backup of the same client offers Replace; the restore puts the saved state back | `d-07-restore-replace.png` |
| Delete | Blocked while the client is shared with Claude; Stop sharing (1) clears it; typed name; backup downloaded first | `p-08-delete-blocked-shared.png`, `d-09-delete-ready.png` |
| Old tab | A tab left open on the deleted client says so and its edit is not saved; the key stays a deleted marker | `d-10-old-tab-after-delete.png` |
| Restore new | The deleted client's backup restores as a new engagement | `d-12-list-after-restore.png` |
| Legacy | A browser holding only the pre-registry workspace sees it adopted as client #1, key unchanged | `d-13-legacy-adopted.png` |
| One client per engagement | In engagement #1, Settings' restore of another client's backup says so and points to the clients list; Replace is disabled; the workspace and its list entry keep their client | `d-14-legacy-other-client-refused.png`, `p-14-legacy-other-client-refused.png` |

The share list in the delete step is stubbed in the browser (one fictional active share) to exercise the blocker and the confirmed revocation; the server's share and revocation rules are covered by the real-PostgreSQL tests.
