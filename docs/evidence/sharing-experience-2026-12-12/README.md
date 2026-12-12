# Task 5 acceptance: the Okafor household through the new sharing workflow

Fictional data only. No real Claude call. The labelled MCP test client ("Fictional MCP test client (test client)") stands in for Claude, over the real connector (OAuth, `/api/mcp`, `/api/connector`).

- **Build:** `npm run build` of `claude/sharing-experience`, started with `next start` on the isolated origin `http://connector.localhost:3976` (`COPILOT_MODE=hosted`, `COPILOT_LIVE_PROVIDER=fake`, `STRATOVELL_DEV_SIGNIN=1`, `STRATOVELL_CONNECTOR=1`).
- **Database:** a disposable PostgreSQL 16 database, migrated with `migrate.mts` (0001 to 0003). Not production.
- **Browsers:** Playwright Chromium, desktop 1440×900 and iPhone 13. Each run uses a fresh browser context, so no saved workspace is touched.
- **Result:** desktop 21/21, mobile 21/21 (`desktop/results.json`, `mobile/results.json`, logs alongside).

## What each screenshot shows

| # | Screenshot | Check |
|---|---|---|
| 1 | `01-consent-required-items` | Withdrawal of 15,000 has no currency, and the keep-versus-concentration conflict (Apple, NVIDIA and Microsoft, 66%), are required before the first share. Share is disabled. |
| 2 | `02-consent-resolved` | Both resolved inline (currency chosen, conflict answered). Share is enabled. |
| 3 | `03-update-1-saved` | Update 1 saved (server-confirmed). The connection row says "Shown above" rather than repeating the status. |
| 4 | `04-update-1-retrieved` | Claude read update 1 (retrieval confirmed through the share). |
| 5 | `05-proposal-1-returned` | Proposal returned for update 1. |
| 6 | `06-changes-not-yet-shared` | The withdrawal changes on Client objectives; "Continue to Stratovell AI" lands on the one control: Changes not yet shared, one Share button. |
| 7 | `07-update-failed-not-sent` | The request never reaches the server: Update failed. Retry. The server still holds update 1. |
| 8 | `08-update-failed-retry` | The retry reaches the server but its acknowledgement is lost: still Update failed. Retry, which survives a reload. |
| 9 | `09-update-2-saved-after-retry` | The second retry sends the same copy and key: Update 2 saved exactly once (the server is at revision 2, not 3). |
| 10 | `10-sending-update-3` | Sending update 3 while the request is held. |
| 11 | `11-edit-during-send-unshared` | Another tab changes the withdrawal to 99,000 during the send. Update 3 holds the authorized USD 120,000; the page shows Changes not yet shared. |
| 12 | `12-stale-refused-history` | The test client proposes for update 2 while update 3 is the latest. Refused with recovery: "Call get_portfolio_overview and get_scope_overview to read update 3, then call propose_allocation again with share_revision 3." The refusal is in Sharing history. |
| 13 | `13-final-full` | Full page. "Proposal returned for update 1" stays in the history. |

## Rerun

```bash
npx tsx docs/evidence/sharing-experience-2026-12-12/migrate.mts postgres://USER@127.0.0.1:PORT/DBNAME
```

Then start the build as above with `DATABASE_URL` set to that database and a fresh `STRATOVELL_CREDENTIAL_KEYS=k1:<base64 32 bytes>`, and run:

```bash
node docs/evidence/sharing-experience-2026-12-12/run.cjs <outDir> desktop
```

The `run.cjs` script needs Playwright on `NODE_PATH`. It expects the server on port 3976 and the test client's callback at `127.0.0.1:47999`.

## Round 2: Codex's review of 58c81df

Same setup (local build, isolated origin, disposable database, test client, no real Claude call). Files in `round-2/`.

### Reproduced on 58c81df, before any fix (`round-2/repro-58c81df/`)

Browser run (`repro.cjs`, desktop, build of 58c81df), every check confirming the defect:

| Finding | What happened on 58c81df |
|---|---|
| 1. Consent | Tick, then another tab changes the withdrawal to 99,000: the tick stays and Share sends USD 99,000 without fresh confirmation (`d-03-f1-after`). |
| 3. Status | A held status answer arriving late moved "Update 3 saved…" back to "Changes not yet shared" (`d-04-f3a-backwards`). A status request answered 503 showed "Sharing expired or stopped" (`d-05-f3b-failed-check`). |
| 4. Revocation | After Stop sharing, the share's pending update stayed in the browser. |
| 6. Historical draft | A draft with no tracked update opened with no provenance (`d-06-f6-historical-draft`). The privacy summary was 118 words, always open. |

Vitest with two module instances as two tabs (`outboxRepro.58c81df.ts.txt`, run as `tests/zzRepro58c81df.test.ts` against 58c81df; output in `outbox-vitest.txt`): tab B's Share sent tab A's pending copy (A's key) instead of B's, and tab A's late answer deleted B's retry copy. `tests/shareRecovery.test.ts` was committed first and failed 19 of 19 on 58c81df (`shareRecovery-red-on-58c81df.txt`).

### After the fixes (`round-2/after/`)

`run-r2.cjs` runs the Task 5 journey above, then the round-2 scenarios. Desktop 36/36, mobile 36/36, no page errors.

| Screenshot | Check |
|---|---|
| `14-r2-consent-cleared-by-other-tab` | Ticked, then another tab changes the withdrawal to 88,000: the tick clears, Share is disabled, and the page says why. Confirmed again, Claude receives USD 88,000 as update 4. |
| `15-r2-unable-to-check` | The status request fails: "Unable to check sharing status", with Check again. Never "Sharing stopped or expired". |
| `16-r2-unable-to-check-after-reload` | The same after a reload, when no list was ever confirmed (this run found and fixed that case: the page had read "Nothing shared from this browser"). Check again then shows "Claude retrieved update 4". |
| (log) | A status answer requested earlier and delivered after a newer one is ignored: the status stays "Proposal returned for update 4". |
| `17-r2-historical-draft` | The opened draft first reads "Returned for update 4."; after its tracked update is removed in the database (as a pre-tracking row), it opens with "Returned before Stratovell tracked updates, so it isn't tied to one. Check it against the current answers." |
| `18-r2-historical-status` | The share control: "Proposal returned before update tracking". |
| `19-r2-stopped-outbox-cleared` | A failed update leaves one waiting copy; Stop sharing removes it and marks the share ended in this browser. |

The consent page and Stratovell AI name "Okafor Household" from the household information, and the privacy summary is one line with the full list on demand (checked in the log).

Rerun: start the build as above, then `node round-2/after/run-r2.cjs <outDir> desktop|mobile` (Playwright on `NODE_PATH`, `psql` on `PATH`, `ACCEPT_DB` pointing at the disposable database).
