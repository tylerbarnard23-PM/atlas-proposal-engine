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
