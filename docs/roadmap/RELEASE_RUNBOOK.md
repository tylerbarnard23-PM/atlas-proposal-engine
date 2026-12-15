# Release runbook: PRs #143 to #165 (production migration, deployment and rollback)

This runbook releases the integrated candidate (`claude/release-candidate`, the reviewed stack #143 to #165 plus the corrections in [RELEASE_READINESS.md](RELEASE_READINESS.md)). Every step that touches production is the owner's, or needs the owner's separate approval at release time.

Nothing in this runbook has been run against production. The sequence was rehearsed on an isolated PostgreSQL 16 database and an isolated browser profile; the results are in [the rehearsal evidence](../evidence/release-rehearsal-2026-12-15/README.md).

## What changes

| Area | Released (`main`, `507048f`) | Release candidate | Compatibility |
|---|---|---|---|
| Database | Migrations 0001, 0002 | Adds `0003_share_revision`: share revisions, an events table, and triggers that record the released code's writes | Additive. Existing shares, tokens and drafts are kept; each share becomes `legacy` at revision 1, and a proposal saved before the release is labelled historical |
| Browser workspace | Store version 11, one workspace | Store version 13, multiple clients. The existing workspace is adopted as client #1 under the same key | Upgrades on first load. Adoption alone doesn't rewrite it; the first edit saves it as version 13 |
| Backups | Writes 11; restores 6 to 11 | Writes 13; restores 6 to 12 | Every existing backup restores in the release. A version-13 backup doesn't restore in the released code |
| Claude tools | No revision contract | `propose_allocation` needs `share_revision`; stale decisions are refused | Old conversations are told exactly what to call |
| Production variables | — | **No change needed** | See "Production configuration" |

The migration doesn't run at build time: `npm run build` is `next build`. It is applied only by `npm run hosted:migrate`.

## Recommended sequence

**Recommendation: migrate immediately before the merge.**

The release code, until the migration runs, fails closed: Claude and the advisor's share list get 503 "Use in Claude isn't available on this site right now." The released code, on the migrated schema, keeps working except for one thing: Claude can't save proposals, which fail with a server error and save nothing. Migrating first therefore limits the window to "proposals only", and only for the minutes the production build takes. Both orders are data-safe.

### Before release day

1. **Owner approval** for the merge, the production migration and the deployment.
2. **Confirm the reviewed head.** The release PR's head SHA is the one reviewed. CI is green on that SHA, including the "Connector on real PostgreSQL" job. There are no unresolved review threads.
3. **Pause Claude work.** Don't start new Claude proposals during the release. The window is short, but a proposal Claude tries to save inside it fails.

### Release

4. **Back up the database.** In the Neon console, create a branch of the production database at the current point in time (for example `pre-0003-2026-12-xx`). This is the restore point if something unexpected happens. The rehearsal never needed one.
5. **Back up the workspace if the released build can open it.** In the advisor's browser, download a backup from Settings › Backup & restore (Clients in this release). This is the advisor's own data, kept only in that browser.
   - **If the released build stays on "Loading workspace…"** (the defect fixed in this release, 15 Dec), skip this step; it doesn't block the release.
   - Neither the migration nor the deployment touches browser storage. This release never writes over a workspace it can't open.
   - After step 8, open the app in that browser. If the workspace opens, download a backup from Clients. If it doesn't, the page shows "Your saved workspace couldn't be opened" with **Download saved data**, the browser's original text, byte for byte.
6. **Migrate, inside the production build (owner decision, 15 Dec: no connection string leaves Vercel).**
   - Before the merge, set the production project's build command (Vercel project settings, or the API) to:
     `if [ "$VERCEL_ENV" = production ] && [ -n "$DATABASE_URL_UNPOOLED" ]; then DATABASE_URL="$DATABASE_URL_UNPOOLED" npm run hosted:migrate; fi && npm run build`
   - The merge's production build then runs the migration with the project's own direct (unpooled) connection before building. Preview builds skip it. The script never prints the connection string or any data.
   - Expected in the build log: `Applied: 0003_share_revision`. A later production build prints `The schema is already up to date.`
   - Each migration runs in one transaction. If it fails, nothing is applied, the build stops, and the released code keeps serving.
   - After step 8, set the build command back to the default (empty).
   - The alternative, when the owner chooses to provide the connection string: from a cloud shell on the release SHA, never the Gateway, run `DATABASE_URL=<direct connection string> npm run hosted:migrate` before the merge.
7. **Merge, pinned to the reviewed head, straight away:**

   ```bash
   gh pr merge <release PR> --merge --match-head-commit <SHA>
   ```

   Vercel builds `main` and promotes it to production automatically, as in previous releases. Until that deployment is live, the released code serves. During those minutes:
   - Claude's reads work.
   - The advisor's page updates work.
   - New shares work.
   - Claude's proposals fail and save nothing. This is the temporary connector outage.
8. **Wait for the production deployment** of the merge commit to read Ready in Vercel.

### Post-deployment checks

All checks use fictional data.

1. **Deployment:** Vercel shows the merge commit Ready on production, and `atlas-proposal-engine.vercel.app` serves it.
2. **Schema:** `stratovell_schema_migrations` lists 0001, 0002 and 0003. Owner, read-only.
3. **Workspace:**
   - The advisor's browser opens Clients, and the existing workspace appears as a client with its data.
   - If it can't be opened, the page says so and offers Download saved data, with nothing written (rehearsed on unreadable, unmigratable and empty saves).
   - A downloaded backup restores in a separate test browser profile.
4. **Connector:** Stratovell AI lists the existing shares. A share made before the release shows its earlier proposal, if it had one, as historical.
5. **Claude:** only with the owner's approval, because it is a real Claude call. In a new conversation on a fictional share:
   - `get_portfolio_overview` ends with "Stratovell share revision: N";
   - a proposal at that revision saves.
6. **Security data:** `POST /api/security-data` returns 503 `security_data_off`. It stays off in this release. Advisors enter classifications by hand, and Exposure says the public data lookup is off.
7. **Final PDF:** on the fictional sample, the gates still refuse an unready proposal and issue a ready one.
8. **Errors:** Vercel runtime errors for the first 30 minutes. Expect none from `/api/mcp` other than intended 4xx refusals.

Record the release, SHA and check results on the release PR, not in a docs-only PR.

## What older tabs and Claude conversations see

| Who | What happens | What to do |
|---|---|---|
| A browser tab opened before the deploy | Sharing an update is refused: "This page is out of date. Reload Stratovell and share again." Nothing changes on the server. Once a reloaded tab saves, older tabs show "A newer version of Stratovell saved this workspace…" and stop saving | Reload the tab |
| A Claude conversation from before the release | `propose_allocation` without `share_revision` is refused: "Call get_portfolio_overview and get_scope_overview to read update N, then call propose_allocation again with share_revision N." | Claude follows the instruction. If Claude says it can't pass `share_revision`, start a new conversation, or reconnect Stratovell in Claude's connector settings so it reloads the tool list |
| A proposal decided before the release | Kept and labelled historical (no revision is claimed for it) | Review it as before, or ask Claude for a fresh proposal |
| A Claude decision based on an older update | Refused: "This decision is for update N, but the advisor's latest update is M. Nothing was saved…" | Claude reads the latest update and decides again |

## Rollback

**How:** use Vercel's Instant Rollback to the previous production deployment (`507048f`). Don't change the database.

- The released code runs on the migrated schema. This was rehearsed (phase C).
- A down-migration isn't provided and isn't needed.
- Restoring the Neon branch from step 4 would discard every share, update and proposal made since the migration. Use it only for actual data loss, which the rehearsal didn't produce.

**Limitations while rolled back:**

- **Claude can't save proposals** on any share. Each attempt is a server error, with nothing saved. Reads, page updates and new shares keep working. Updates made then are recorded as untracked revisions, so Claude's later decisions on an older update are refused after the roll forward.
- **The advisor's workspace becomes read-only** once the release has saved it. The released build shows "A newer version of Stratovell saved this workspace in another tab. Changes made in this tab aren't saved. Reload this tab to keep working." The "another tab" wording is the released build's and can't be changed. Nothing the release saved is overwritten (rehearsed).
- **Clients created in the release aren't visible.** They aren't deleted, and they return on roll forward (rehearsed).
- **A version-13 backup can't be restored** in the released build. Keep it for the roll forward.
- **Vercel behaviour after an Instant Rollback:** new production deployments aren't assigned the production domain automatically until a deployment is promoted again. A later merge to `main` won't go live by itself.

**Roll forward:** promote the release deployment again, or a fixed one. Everything saved in the release is there (rehearsed: both clients, the edit, and the saved workspace byte-identical). Shares updated during the rollback are at their new revision.

## Production configuration

This release needs **no change** to production variables. The current names, read-only on 15 Dec, all production-only:
- `STRATOVELL_CONNECTOR`, `COPILOT_MODE`, `STRATOVELL_PUBLIC_ORIGIN`, `STRATOVELL_CREDENTIAL_KEYS`;
- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `STRATOVELL_ALLOWED_GITHUB_LOGINS`;
- the Neon integration's `DATABASE_URL` and related variables.

Two are deliberately **not** set, and the launch needs neither:
- `STRATOVELL_SECURITY_DATA` unset is the launch default: keyless OpenFIGI identifier mapping for new investment candidates only. SEC EDGAR and N-PORT are never asked, and holdings aren't looked up ([LAUNCH_CONFIGURATION.md](LAUNCH_CONFIGURATION.md)). Setting it to `off` turns OpenFIGI off too.
- `STRATOVELL_SEC_USER_AGENT` is read only in `live` mode, which the launch doesn't use. No SEC contact is needed.

Previews have no database or connector variables, so preview deployments of the release PR never reach production data.

## Known limits carried into the release

- `/api/security-data` and OAuth client registration accept requests without sign-in. This is a mild load surface. In the launch default the security-data route reports only that holdings lookup is off, refuses lookups, and makes no outside request.
- Proposals saved through the released code during the deploy window or a rollback return a raw server error instead of a friendly message. This is the released code's behaviour, and nothing is saved.
