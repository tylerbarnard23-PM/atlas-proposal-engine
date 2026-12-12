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
  - A decision without `share_revision` (a conversation whose tools were listed before this release) is kept and marked unverified.
  - No revision is inferred from the access token.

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
- `revision integer not null default 1` on grants;
- the events table and its indexes;
- a backfill of one `shared` event per existing grant (content hash unknown).

Existing grants read as revision 1, and an existing draft has no verified decision. Old code ignores the new column and table.

## Compatibility
- **Today's frontend.**
  - `update` without `base_revision` and `idempotency_key` succeeds as before. Responses only add fields.
  - Error responses keep their status codes and `error` text and add `code` and `retryable`.
  - `list` adds fields and keeps `hasDraft`.
- **Claude conversations started before this release** may still use the old `propose_allocation` schema. Their decisions are saved and marked `verified: false`. A later follow-up, after the new frontend is in production, makes `share_revision` and the update fields required.
- **Historical records, approved versions and PDFs** live in the browser workspace and are untouched. A draft returned before the migration stays readable, with no revision claimed for it.

## Release order (requires the owner's separate approval)
1. Run `npm run hosted:migrate` against the production database. It adds `0003_share_revision`, and the old code keeps working with it.
2. Deploy. Until the migration has run, the new code reports Use in Claude as unavailable and fails closed. The API-key path doesn't need `0003`.

## Known limits
- Verification proves that the brief and scope for revision N were read through this share before the decision. It can't prove which conversation read them, or what the model reasoned from. Several conversations on one share see the same revision's data.
- The browser doesn't show the new states until Task 5.
- "Sharing stopped" is confirmed by the revoke response (`stopped: true, stoppedAt`). The share's events are deleted with it, as its inputs and draft are, so no stopped event is kept on the server.
- Concurrent updates and decisions on one share are serialized by its row lock; unique indexes on one save per revision and one save per request key are a backstop. Real-Postgres tests hold the row from a third connection so the two requests really contend.
- "Sending update" is a browser state while the request is in flight and is never stored. "Changes not yet shared" compares the tab's authorized copy and its acknowledged content hash with the server's latest content hash.
