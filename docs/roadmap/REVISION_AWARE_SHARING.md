# Revision-aware Claude sharing (redesign Task 4)

Status: in implementation on `claude/revision-aware-sharing`, a clean branch from `main` (12 December 2026). Plan: [Task 4](../superpowers/plans/2026-12-10-stratovell-redesign-plan.md). Design: [spec §6](../superpowers/specs/2026-12-10-stratovell-redesign-design.md). The approved prototype (PR #142) is the visual and behavioural reference and is not part of this branch.

## Why
The recorded "Share the update" failure is unreproduced. Today the server can't say which update Claude read or which update a returned proposal was decided from. A lost acknowledgment or a second tab can also silently overwrite an update. This task makes those facts server records, so later screens show only states the server has confirmed.

## What changes (server only; no screen changes in this PR)
- **Server-controlled revision.** A share starts at revision 1. Every saved update adds 1. The browser can't set it.
- **Event log** (`stratovell_connector_events`): `shared`, `updated`, `retrieved`, `decided` and `refused` events, each with its revision and time. Updates also store their idempotency key and a server-computed content hash. This is the source for the redesigned sharing timeline.
- **Idempotent, non-overwriting updates.** An update may carry `base_revision` and `idempotency_key`.
  - A replayed key with the same content returns its original revision and writes nothing, even after newer updates.
  - The same key with different content is refused, and so is a stale base revision.
  - An update without these fields (today's frontend) saves as before and still gets a revision and an event.
- **Revision-verified decisions.**
  - The connector's `propose_allocation` takes `share_revision`.
  - A decision is accepted only for the current revision, and only if `get_portfolio_overview` and `get_scope_overview` were both recorded at that revision through this share.
  - Otherwise it is refused with instructions to read the latest update and retry.
  - `share_revision` is required on every share, whether the caller sends it or not (round 2, finding 1). A decision without it is refused, never saved as unverified.
  - No revision is inferred from the access token.

## Round 2: Codex's review of 260fbd0
Three findings, each reproduced on `260fbd0` before any fix: 23 tests failed for the reason the finding describes, 28 passed (PGlite, plus a real Postgres 16). This note was committed before the code.

**Finding 1: the revision check is skipped when the field is omitted.** At `260fbd0`, `share_revision` was checked only when present. An older conversation, or anything calling the endpoint directly, could still save a draft by leaving it out.
- **Legacy versus revision-aware.** Each grant records `revision_mode`.
  - `legacy`: created before the migration, or by the released code during the transition.
  - `tracked`: created by the revision-aware code.
  The mode is provenance only. The rule for new decisions is the same in both modes.
- **The server requires the revision for every new decision.** It doesn't depend on what the caller sends, what protocol version it negotiated, or which token it holds. Checks run in this order; each refusal records a `refused` event with the reason in brackets, and no call:
  1. Missing (`missing`).
  2. Not a whole number of at least 1 (`invalid`).
  3. Not the current revision (`stale`).
  4. A draft is already waiting (`already_decided`).
  5. The brief and scope weren't both read at that revision (`unverified`).
  Every accepted decision is therefore verified.
- **Historical drafts keep no invented provenance.**
  - A new column, `draft_revision`, is set only when the revision-aware code saves a draft.
  - A draft without it is reported as `draftProvenance: "historical"`, with no decision revision.
  - A draft with it is reported as `"verified"`.
  - A historical draft can't be replaced by a new decision: the advisor shares an update, which clears it.
- **Approved proposals** live in the browser workspace and are not touched.
- Tests (`tests/connectorRevision.test.ts`):
  - an older conversation submitting without a revision after a newer one read the update;
  - an omitted revision after both reads;
  - malformed revisions (null, a string, 1.5, 0, an array, an object), arguments sent as an array, and a JSON-RPC batch;
  - an older protocol version;
  - an update sent without the new fields, followed by a stale revision;
  - a refreshed token, and an expired share.

**Finding 2: the released code can write to a migrated database without keeping the history.** The migration runs before the deploy. The released code keeps serving during the deploy, and again after a rollback. It creates and updates grants and saves drafts, and knows nothing about revisions.
- **Database triggers (part of `0003`, which is unreleased and edited in place) keep the history true, whichever code writes.**
  - The revision-aware code marks its own transactions with `set_config('stratovell.connector_writer', 'revision-aware', true)`. The setting is local to the transaction.
  - Every other write is treated as the released code's:
    - **Grant inserted:** a `shared` event at revision 1 is added, marked `untracked`, with no content hash.
    - **Inputs or engagement changed:** the revision advances by one, `draft_revision` is cleared, and an `updated` event marked `untracked` is added. A tab or conversation still on the replaced revision is then stale, as it would be after any update.
    - **Draft written:** the write is refused, and the whole released transaction rolls back. The released code can't save a proposal on a migrated database, so it can't bypass the revision check or the advisor's review.
  - Reads, recorded reads, Stop sharing and expiry clean-up by the released code are unaffected. Its recorded reads carry no revision, so they never verify a decision.
- Tests (`tests/connectorTransition.test.ts`) replay the released code's exact SQL (main at `507048f`) on the migrated schema, on PGlite and on a real Postgres:
  - a grant created after the migration;
  - an update after the migration;
  - an update after the revision-aware code started tracking the share;
  - a proposal during the transition;
  - a rollback after revision-aware shares exist, then rolling forward again.

**Finding 3: the status responses read the grant and its events separately.** `list` and `draft` ran two statements, so a write committed between them could pair a revision with another revision's events, or a decision with no draft.
- Each response now reads the grant row and its events in one SQL statement, as a `json_agg` subquery. In Postgres's default isolation, one statement sees one snapshot.
- The decision is derived from the row: `draft_revision` equals `revision` and a draft exists. The time comes from that revision's `decided` event.
- Tests on PGlite and on a real Postgres pause the status request after its first read of the share table. Then an update, a decision or a Stop sharing commits from another connection. Each test checks:
  - no event is later than the reported revision;
  - exactly one save is at the reported revision, at `sharedAt`;
  - a decision is reported exactly when a draft is;
  - the draft and its decision arrive together;
  - a stopped share is either whole or absent.

## Contract impact (docs/CONTRACT_IMPACT_CHECKLIST.md)

| Area | Status | Notes |
|---|---|---|
| Engine and ordering | N/A | No calculation changes. `propose_allocation` still runs through `executeTool` and the same engines. `share_revision` is stripped before the shared evaluator sees the call. |
| Desk and previews | N/A | No desk or preview code changes. |
| Store paths | N/A | The browser store and its persisted version are unchanged. The browser's share status arrives in Task 5. |
| Readiness | N/A | No readiness rule changes. The final-PDF route is untouched. |
| Copilot | **Affected** | See "Copilot details" below. |
| Backups | N/A | Workspace backups contain no connector data. |
| Transitions | N/A | Holdings and accounts are untouched. |
| Alternatives | N/A | Unchanged. A share stays bound to one client, alternative, sample status and salt, as today. |
| Money semantics | N/A | No currency, valuation or funding change. |
| Privacy and authority | **Affected** | See "Privacy and authority details" below. |
| Persisted connector contract | **Affected** | See "Persisted contract details" below. |

**Copilot details.** Paths: `src/server/connector/connector.ts` and `src/server/connector/session.ts`.
- The connector's `tools/list` adds a required `share_revision` to `propose_allocation`. The web path's tool definitions in `src/copilot/tools.ts` are unchanged.
- Successful `get_portfolio_overview` and `get_scope_overview` results gain one extra text block naming the revision.
- `CONNECTOR_INSTRUCTIONS` asks Claude to cite it.
- `CONNECTOR_PROMPT_VERSION` moves to a new date, so drafts from the revision-aware connector are distinguishable. Earlier drafts keep their recorded version.
- Recorded calls carry their revision.
- Evidence: the existing `connector*.test.ts` suites pass unchanged (compatibility), and `tests/connectorRevision.test.ts` covers the new path.

**Privacy and authority details.**
- The new table holds no client data, only:
  - revision numbers and timestamps;
  - the browser's random idempotency keys;
  - content hashes (SHA-256 of inputs that already carry the share's random salt);
  - short refusal reasons.
- Rows are deleted with the grant on revocation or expiry (`on delete cascade`), as the inputs and draft are today.
- There is no new service, key, provider or model, and no live Claude call.
- Advisor authority is unchanged: nothing is added or approved from Claude's side.

**Persisted contract details.** Migration `0003_share_revision`, which is additive:
- on grants:
  - `revision integer not null default 1`;
  - `revision_mode text not null default 'legacy'`, either `legacy` or `tracked`;
  - `draft_revision integer`, null for a historical draft;
- the events table and its indexes;
- a backfill of one `shared` event per existing grant (content hash unknown);
- two triggers on grants, for writes not marked as revision-aware (finding 2).

Existing grants read as revision 1 in `legacy` mode. An existing draft is historical and has no decision revision. The released code's reads keep working, its updates are recorded as untracked revisions, and its draft writes are refused.

## Compatibility
- **Today's frontend.**
  - `update` without `base_revision` and `idempotency_key` succeeds as before. Responses only add fields.
  - Error responses keep their status codes and `error` text and add `code` and `retryable`.
  - `list` adds fields and keeps `hasDraft`.
- **Claude conversations started before this release** may still use the old `propose_allocation` schema. Their decision is refused with instructions to read the share again and cite its revision. Claude re-lists the tools and retries; nothing is saved until it does. The update fields stay optional for today's frontend.
- **Historical records, approved versions and PDFs** live in the browser workspace and are untouched. A draft returned before the migration stays readable as historical, with no revision claimed for it.

### Strict enforcement (follow-up to Task 5, Codex's review of 58c81df, item 5)
- Every `update` must carry both `base_revision` and `idempotency_key`. Without them the server answers 400 `invalid`, not retryable, "This page is out of date. Reload Stratovell and share again.", and writes nothing.
- This does not rely on older tabs having closed. A tab opened before the redesigned sharing page, however long it stays open, is refused rather than allowed to overwrite a newer update. Reloading it loads the current page, which sends both fields.
- Every current sharing path builds its update with `updateRequest` (`src/components/connector/shareStatus.ts`), the only owner `update` builder outside the server; a source test enforces this. The unversioned `updateShare` helper is removed.
- It ships with the redesigned sharing frontend (#144) or straight after it, never before.

## Release order (requires the owner's separate approval)
The simplest safe strategy is migrate, then deploy, with no separate maintenance mode.
1. **Migrate:** run `npm run hosted:migrate` against the production database. From then until the deploy completes, the released code:
   - keeps sharing, updating, reading, Stop sharing and showing drafts;
   - has its shares and updates recorded as untracked revisions;
   - can't save a proposal. Claude's `propose_allocation` gets an error, and nothing is saved.
   That window is in effect connector maintenance for proposals only, and needs no flag. Keep it short: deploy straight after.
2. **Deploy.** If the new code starts before the migration, it reports Use in Claude as unavailable and fails closed. The API-key path doesn't need `0003`.
3. **Rollback** (redeploying the released code) needs no database change. The same rules apply as in step 1:
   - revision-aware shares stay listed and their drafts readable;
   - updates are recorded as untracked revisions, which makes earlier reads stale;
   - proposals are refused until the revision-aware code is back.
   On rolling forward, Claude reads the share again before deciding.
4. **Undoing the migration** is not needed for rollback, and isn't part of this release. If it were ever wanted, dropping the triggers restores the released code's full behaviour.

## Known limits
- Verification proves that the brief and scope for revision N were read through this share before the decision. It can't prove which conversation read them, or what the model reasoned from. Several conversations on one share see the same revision's data.
- The browser doesn't show the new states until Task 5.
- "Sharing stopped" is confirmed by the revoke response (`stopped: true, stoppedAt`). The share's events are deleted with it, as its inputs and draft are, so no stopped event is kept on the server.
- Concurrent updates and decisions on one share are serialized by its row lock; unique indexes on one save per revision and one save per request key are a backstop. Real-Postgres tests hold the row from a third connection so the two requests really contend.
- **Released-code writes after the migration:**
  - Recorded as `untracked`, with no content hash. The server can't tell whether such an update changed the content, so it always counts as a new revision.
  - Its timestamp is the database clock, not the application's.
  - While the released code serves, Claude's proposals fail with a server error rather than a friendly message.
- The writer marker is a transaction setting, not a security boundary. Only this application has database credentials, and the triggers exist to keep its two versions from corrupting the history, not to stop a hostile database client.
- "Sending update" is a browser state while the request is in flight and is never stored. "Changes not yet shared" compares the tab's authorized copy and its acknowledged content hash with the server's latest content hash.
