# One coordinated write per workspace: browser evidence (PR #127, the review of 0a074fe)

Two Stratovell tabs share one origin and one saved workspace. A third page on the same origin holds the workspace's real Web Lock (`stratovell-workspace:atlas-proposal-engine`), so saves and restores from both tabs queue behind it and overlap exactly, instead of depending on timing. Each scenario runs in a fresh browser context on the isolated origin `http://tabs.localhost:3977`, served by a local `next start` of this branch, so no saved workspace is touched. The data is fictional: the Blackwell sample household, plus "Fictional Okafor" account names typed in. No AI, connector or network call.

Script: [walkthrough.cjs](walkthrough.cjs). Results: [results.txt](results.txt), **19 of 19 passed** (at the review of 38920cc; 14 of 14 at `38920cc`).

| # | Scenario | What it shows |
|---|---|---|
| 1 | Tabs A and B each add an account while the lock is held, so both saves wait. | A's save lands. B's save is refused inside its own lock grant and never written. B shows the "wasn't saved" alert and A's account ([01](01-overlapping-saves-tab-b-refused.png)); A, whose save won, shows no alert ([02](02-overlapping-saves-tab-a-won.png)). When B adds its account again, it is saved on top of A's. |
| 2 | A save from a newer store version lands where tab A hasn't heard of it yet; A then restores a backup. | The restore is refused and says why, the newer save is kept byte for byte, and A says to reload ([03](03-restore-over-newer-format-refused.png)). |
| 3 | Tab B's save and tab A's restore both wait for the lock; B's lands first. | The restore is refused, tells the advisor and keeps B's save. The preview now describes the workspace a second attempt would replace, 16 accounts instead of 15 ([04](04-restore-overlapping-save-refused.png)). Restoring again replaces it, as the advisor chose, and B follows ([05](05-restore-again-succeeds.png)). |
| 4 | The review of 38920cc: tab A's restore preview is open when tab B saves. | The preview refreshes to the workspace it would now replace, 16 accounts instead of 15, and says to confirm again ([06](06-preview-refreshed-confirm-again.png)). The fresh confirmation restores. After a reload the displayed workspace is the saved restored one: same counts, and the saved copy is unchanged by the reload ([07](07-after-reload-restored.png)). B follows. |

**Not shown in the browser.** A rollback needs the restore to fail after its write, and an edit while a restore waits needs a second action on the settings page during it; a page can't trigger either reliably. That case is covered deterministically in `tests/tabSync.test.ts`, along with the other scenarios, using an injected lock manager that grants each request in a chosen order.
