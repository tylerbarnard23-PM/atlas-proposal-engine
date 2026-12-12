# Stratovell redesign, Phases 1 and 2: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Status:** revision 3 accepted as the design baseline on 12 December 2026; Task 4 refined the same day and in implementation on `claude/revision-aware-sharing` (a clean branch from `main`, without the prototype or demo-video tooling). Later tasks start only after the previous PR is reviewed. The order is under "Prioritized order (revision 3)". Production work starts from a clean branch off `main` after visual approval; PR #142 stays the design reference and is never merged.

**Goal:** Move the production app to the four-stage engagement (Client, Portfolio, Proposal, Deliver) with one readiness count and a reliable guided Claude workflow, as prototyped at `/prototype`.

**Architecture:**
- New stage routes compose existing page sections. They don't rewrite them.
- Old routes redirect to a stage and anchor.
- All figures still come from the existing engines (`allocationProposal`, `complianceEngine`, `clientDiscovery`, `taxFacts`).
- Server changes are limited to:
  - a share revision and a read marker on connector grants;
  - published trade limits on `propose_allocation`.

**Tech Stack:** Next.js 16 (app router), React 19, TypeScript, Zustand 5 (persisted `useStore`), Tailwind 4, Vitest, Playwright for browser checks, Postgres for connector grants.

**Spec:** `docs/superpowers/specs/2026-12-10-stratovell-redesign-design.md`. The prototype source in `src/prototype/` and `src/components/prototype/` is the reference behaviour.

## Global Constraints

- **One evaluator.** No second calculation path. Pages, hooks, routes and the Copilot call the engines in `src/engines/`.
- **Impact notes.** Before Task 1, Task 4 and Task 5, post an impact note following `docs/CONTRACT_IMPACT_CHECKLIST.md`. Those tasks change the tool contract, a persisted connector contract and the store.
- **Fictional data.** No live Claude call, real client data, provider or model change, or production deployment without the owner's approval.
- **Status vocabulary,** exactly:
  - Not started
  - Awaiting Claude
  - Additional information required
  - Draft ready for review
  - Awaiting advisor approval
  - Approved
  - Changed since approval
  - Ready to deliver
  - Delivered
- **Trade limits:** `groups 8`, `legs_per_group 4`, `legs 24`. A decision over any limit is refused whole, never trimmed. Task 1 is a production rule change and needs the owner's separate approval before it starts; until then the four-trade-line limit stays. It ships as its own PR and is never bundled with the sharing, readiness or stage work.
- **Server before client, compatible both ways.** A server change ships first and keeps the current production frontend working unchanged: every new request field is optional, every response change is additive, and migrations only add columns with defaults. A server rule that depends on the new frontend (for example requiring `base_revision`) is enabled only in a later PR, after that frontend is in production.
- **Copy.** Guidance is 25 words or fewer per readiness item. Sentence case. No all-caps labels. No middle-dot separators.
- **Layout.** No horizontal page scroll at 390 px width.
- **Required checks per PR:**
  - `npm run typecheck`
  - `TZ=UTC npx vitest run`
  - `TZ=UTC npm run eval`
  - `npm run build`
  - browser checks only where the change is visible, on isolated `*.localhost` origins
- **Prototype isolation.** The prototype stays isolated until Task 9 removes it. Production code never imports `src/prototype/`.
- **Branching.** Each implementation PR branches from `main`, not from `claude/modest-johnson-1odyqg`, so it carries neither the prototype nor the demo-video tooling (`tools/demo-video/`).

## Review Focus

1. **Two tabs share the same engagement.** If one tab shares update 3 while the other still shows update 2, the stale tab must show "Update 3 saved" after refresh and must never send a revision lower than the server's. Test in Task 4.
2. **Reload or network loss mid-share.** The persisted "sending" state must recover to "failed, Share the update again" with every answer kept, never a spinner forever. Test in Task 5.
3. **Answering a question after the share was stopped or expired.** The answer is saved to its canonical field. The share step reports "Reconnect" and doesn't drop the answer. Test in Task 6.
4. **A Claude decision of exactly 8 groups or 24 legs is accepted, and 9 or 25 is refused whole** with a message naming the limit and the count. Test in Task 1.
5. **Old bookmarks and in-app links** (`/client-objectives?q=liquidity`, `/copilot?share=…`, `/recommendations`) land on the right stage and anchor with the query preserved. Test in Task 3.

6. **A lost confirmation.** The server saves update N but the page never hears back. The retry, with the same idempotency key, returns revision N and writes nothing, even after a newer update. Test in Task 4.
7. **A conflicting answer.** Keeping Apple, NVIDIA and Microsoft while reducing concentration blocks the share with the plain-English explanation and two inline resolutions; nothing reaches the server. Test in Task 5.
8. **Facts change after a delivered version.** Version 1 reprints as approved; the current proposal reads "Changed since approval" and can't be approved as a version or generated until it is revised or re-reviewed and approved. Test in Task 7b.
9. **Edits while an update is sending.** The page sends the copy the advisor authorized when they pressed Share. An answer changed while it is in flight (for example Apple, NVIDIA and Microsoft picked after "None" was shared) is never included; it stays as an unshared change. Test in Tasks 4 and 5.
10. **Confirming an unchanged answer.** Confirming USD 15,000 when Claude asks about the withdrawal advances the conversation once; a second click of the same confirmation saves nothing. Test in Tasks 5 and 6.
11. **What Claude received versus what changed since.** An answer shared in EUR and then changed to USD is never labelled "Answer shared"; the card shows both and one action shares the change. Test in Task 6.
12. **An earlier version's advisor record.** It keeps the sharing history captured when it was approved; later updates don't change it. Test in Task 7b.

---

## Prioritized order (revision 3)

Ordered by risk to the advisor and by dependency. Each line is one draft PR from `main`, reviewed before the next starts. Order set by the owner on 12 December 2026: Task 4, then unified readiness, pre-sharing checks, inline questions, proposal status and versioning, the four-stage interface, disconnect behaviour and cleanup. Readiness lands before every task that consumes it; the trade-limit change stays held and separate.

| Priority | Task | Why first | Depends on |
|---|---|---|---|
| 1 | Task 4: server-controlled revisions, revision-verified decisions, idempotent updates and the event timeline, compatible with today's frontend | The unreproduced share failure can only be diagnosed with these records; duplicate and stale-tab protection are correctness fixes | Impact note |
| 2 | Task 2: unified readiness grouped by task | One readiness count, consumed by every later stage (owner's order, 12 Dec) | none |
| 3 | Task 5: pre-sharing checks, authorized copy, share status and timeline | Stops invalid or altered briefs; first consumer of Task 4's events | 4, 2 |
| 4 | Task 6: inline questions, explicit confirmation, shared versus changed answers | Removes the second-entry, stale-question and mislabelled-answer problems | 5 |
| 5 | Task 7 and 7b: proposal status and versioning with frozen records | Prevents an unresolved proposal ever reading as ready or delivered | 2, 6 |
| 6 | Task 3: the four-stage interface and legacy redirects | The navigation, once the parts it shows are right | 2, 5, 6, 7 |
| 7 | Task 8: disconnect (Stop sharing) behaviour | Reuses Task 4's revocation tests | 4 |
| 8 | Task 9: cleanup, prototype removal | After the stages ship | all |
| Held | Task 1: trade limits | Production rule change: separate owner approval and its own PR | owner |

A small follow-up PR, stacked on Task 5, makes `base_revision` and `idempotency_key` required on updates (Task 4, follow-up). It ships with Task 5 or straight after it, never before; a tab from before Task 5 is then refused with "This page is out of date. Reload Stratovell and share again." rather than waited out. Until it ships, the server accepts the current frontend's updates unchanged. `share_revision` is required on decisions from this release (Codex round 2, finding 1): an older Claude conversation is refused with instructions and nothing is saved.

---

## File structure

| File | Responsibility |
|---|---|
| `src/copilot/tools.ts` (modify) | Trade-limit constants, schema `maxItems`, refusal message; `MAX_DRAFTS_PER_RUN` for `draft_recommendation` only |
| `src/copilot/agent.ts` (modify) | Prompt states the limits; version bumps |
| `src/engines/readinessTasks.ts` (create) | Groups `ComplianceCheck` codes by advisor task, with why/how/where text |
| `src/engines/proposalStatus.ts` (create) | Derives the single proposal status from workspace and share facts |
| `src/engines/shareChecks.ts` (create) | Pre-share list with levels, built only from existing validators (moves `shareChecks` out of the prototype) |
| `src/app/engagement/[stage]/page.tsx` (create) | Stage routes `client`, `portfolio`, `proposal`, `deliver` |
| `src/components/engagement/StageRail.tsx`, `NextRail.tsx` (create) | Stage rail and next-step rail; ported from `src/components/prototype/Shell.tsx` |
| `src/lib/legacyRoutes.ts` (create) | Old route → stage and anchor map; used by `next.config` redirects and in-app links |
| `src/server/hosted/migrations.ts` (modify) | Migration `0003_share_revision` |
| `src/server/connector/connector.ts` (modify) | Revision on update, read marker on MCP read, both in `list` |
| `src/components/connector/ShareStatus.tsx` (create) | Every finding A state, ported from the prototype |
| `src/components/engagement/QuestionCard.tsx` (create) | Answer Claude's question in its canonical field |
| `src/components/engagement/StopSharingDialog.tsx` (create) | Finding F |

---

### Task 1: Published trade limits (finding D)

**Files:**
- Modify: `src/copilot/tools.ts:51`, `src/copilot/tools.ts:884`, `src/copilot/tools.ts:966-967`
- Modify: `src/engines/allocationProposal.ts:54`
- Modify: `src/copilot/agent.ts:13-25`
- Modify: the `get_scope_overview` result in `src/copilot/tools.ts`
- Test: `tests/copilot.test.ts`, `tests/allocationLimits.test.ts` (create)
- Eval: update the baselines that `TZ=UTC npm run eval` reports as changed

**Interfaces:**
- Produces:
  - `export const DECISION_LIMITS = { groups: 8, legsPerGroup: 4, legs: 24 } as const` in `src/engines/allocationProposal.ts`. It replaces `MAX_GROUPS`, and every `MAX_GROUPS` reference uses `DECISION_LIMITS.groups`.
  - `get_scope_overview` returns `limits: { groups: 8, legs_per_group: 4, legs: 24 }`.
  - `MAX_DRAFTS_PER_RUN` stays 5 and applies only to `draft_recommendation`.

- [ ] **Step 1: Write the failing tests** in `tests/allocationLimits.test.ts`. Use the Okafor fixture from `src/prototype/okafor.ts`, copied to `tests/fixtures/okafor.ts` so the tests don't depend on the prototype.
  - `accepts the two-group six-leg Okafor decision`: `executeTool(ctx, "propose_allocation", OKAFOR_PROPOSAL).isError === false`, and `ctx.drafts.length === 7`.
  - `accepts exactly 8 groups and 24 legs`.
  - `refuses 9 groups whole`: `isError` is true, the text contains `"at most 8 groups"` and `"has 9"`, and `ctx.drafts.length === 0`.
  - `refuses 25 legs whole`: the text contains `"at most 24 trade legs"`.
  - `refuses a group of 5 legs`, through schema validation.
  - `scope overview publishes the limits`: `JSON.parse(get_scope_overview).limits` deep-equals `{ groups: 8, legs_per_group: 4, legs: 24 }`.
  - Keep `caps drafts at 5 per request` (`tests/copilot.test.ts:84`) unchanged for `draft_recommendation`.

- [ ] **Step 2: Run** `TZ=UTC npx vitest run tests/allocationLimits.test.ts`. Expected: FAIL. Today the 6-leg decision returns "A decision can carry at most 5 records".

- [ ] **Step 3: Implement.** Replace the record cap at `tools.ts:966` with checks against `DECISION_LIMITS`, in this order: groups, then legs per group, then total legs. Use the refusal copy:
  - `A decision can include at most ${groups} groups; this one has ${n}. Nothing was saved.`
  - `A decision can include at most ${legs} trade legs; this one has ${n}. Nothing was saved.`

  Also:
  - Schema: `groups.max(DECISION_LIMITS.groups)`; legs `.max(DECISION_LIMITS.legsPerGroup)`.
  - The tool description gets the sentence: `Limits: up to 8 groups, 4 trade legs per group, 24 legs in total; a decision over a limit is refused whole.`
  - `agent.ts:25`: change "up to four funded implementation groups" to "up to eight funded implementation groups (4 legs each, 24 in total)".
  - Bump `TOOLS_VERSION` to `"claude-led-2026-12-XX-decision-limits"` and `ALLOCATION_TASK_VERSION`'s date. Use the actual date.

- [ ] **Step 4: Run** the focused tests, then `TZ=UTC npm run eval`. Expected: PASS. If the eval reports changed baselines for the version strings, update them in the same commit and list them in the PR.

- [ ] **Step 5: Commit** with the message `feat(ai): publish allocation decision limits (8 groups, 4 legs each, 24 total)`.

### Task 2: Readiness grouped by advisor task

**Files:**
- Create: `src/engines/readinessTasks.ts`
- Test: `tests/readinessTasks.test.ts`

**Interfaces:**
- Consumes: `evaluateWorkspaceReadiness(ws): ComplianceCheck[]` (`src/engines/complianceEngine.ts:359`).
- Produces:
  ```ts
  export type AdvisorTask = "client" | "portfolio" | "proposal" | "firm";
  export interface ReadinessItem {
    code: string;
    task: AdvisorTask;
    label: string;
    why: string;  // 25 words or fewer
    how: string;  // 25 words or fewer
    anchor: string;
  }
  export function readinessByTask(checks: ComplianceCheck[]): { open: ReadinessItem[]; byTask: Record<AdvisorTask, ReadinessItem[]>; ready: boolean };
  ```

- [ ] **Step 1: Write the failing tests:**
  - `every code evaluateWorkspaceReadiness can emit has a task`: run the evaluator on an empty workspace and on the Okafor fixture, then collect codes. `TASK_OF[code]` is defined for each code.
  - `why and how are at most 25 words`, for every entry.
  - `open count equals failed checks`: `readinessByTask(checks).open.length === checks.filter(c => !c.passed).length`.
  - `Okafor after confirm and approve has 0 open`: mirror `tests/prototype.test.ts`.

- [ ] **Step 2: Run** `TZ=UTC npx vitest run tests/readinessTasks.test.ts`. Expected: FAIL, because the module doesn't exist.

- [ ] **Step 3: Implement `readinessByTask`.** Move `TASK_OF` from `src/prototype/engine.ts` and `ADVICE` from `src/components/prototype/DeliverStage.tsx` into a `const TABLE: Record<string, Omit<ReadinessItem, "code" | "label">>`. An unknown code falls back to `task: "proposal"`, `anchor: "deliver#readiness"`, and the check's own `detail` as `how`.

- [ ] **Step 4: Run** the focused test. Expected: PASS.

- [ ] **Step 5: Commit** with the message `feat(readiness): group readiness by advisor task`.

### Task 3: Stage shell, rails and legacy redirects

**Files:**
- Create:
  - `src/app/engagement/[stage]/page.tsx`
  - `src/components/engagement/StageRail.tsx`
  - `src/components/engagement/NextRail.tsx`
  - `src/lib/legacyRoutes.ts`
- Modify:
  - `src/components/layout/Sidebar.tsx`: four stages, plus Firm and Settings under supporting navigation
  - `src/components/layout/AppShell.tsx`
  - `next.config.ts`: redirects
- Test: `tests/legacyRoutes.test.ts`; browser script `scripts/checks/stages.cjs`, kept in the scratchpad and not committed if the repo has no such folder

**Interfaces:**
- Consumes: `readinessByTask` (Task 2).
- Produces:
  - `export const LEGACY_ROUTES: Record<string, { stage: Stage; anchor?: string }>`.
  - `export function legacyTarget(path: string, search: string): string`.
  - `type Stage = "client" | "portfolio" | "proposal" | "deliver"`.
  - `nextAction(state): { label: string; stage: Stage; anchor: string }`, ported from `src/prototype/derive.ts`. It must call the real store selectors.

- [ ] **Step 1: Write the failing tests:**
  - `legacyTarget("/client-objectives", "?q=liquidity") === "/engagement/client?q=liquidity#cash-needs"`.
  - `legacyTarget("/copilot", "?share=grant_x") === "/engagement/proposal?share=grant_x#claude"`.
  - `legacyTarget("/recommendations", "") === "/engagement/proposal#review"`.
  - `/accounts-assets` maps to `portfolio#accounts`; `/review` maps to `deliver`.
  - `/firm-branding`, `/assumptions-disclosures`, `/market-data` and `/settings` are not redirected.

- [ ] **Step 2: Run** `TZ=UTC npx vitest run tests/legacyRoutes.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Each stage page composes the existing section components of the pages it replaces, in prototype order:
    - client: discovery groups;
    - portfolio: import, discrepancy, accounts and holdings;
    - proposal: checks, connection, share, Claude, review;
    - deliver: readiness, version, documents, stop sharing.
  - Port the rails from `src/components/prototype/Shell.tsx` and the CSS tokens from `src/app/prototype/proto.css` into `globals.css` under the `.app` scope.
  - Add redirects in `next.config.ts` from `LEGACY_ROUTES`, keeping the query. Anchors are applied client-side by a `useHashFocus()` hook on the stage page.

- [ ] **Step 4: Run** the focused tests, `npm run build`, and the browser check on `http://stages.localhost:<port>`:
  - every old route lands on its stage;
  - "Show me" focuses the target;
  - there is no horizontal scroll at 390 px.

  Expected: all pass.

- [ ] **Step 5: Commit** with the message `feat(nav): four-stage engagement with next-step rail and legacy redirects`.

### Task 4: Share, retrieval and decisions tied to a revision (finding A, server side)

The first implementation PR, refined on 12 December 2026 after revision 3 was accepted. Every consented share and update gets a server-controlled revision. Claude's decision names the revision it analysed, and the server checks that the brief and scope were read at that same revision. Today's frontend keeps working until Task 5 ships, and a decision made without a revision is never shown as verified. Impact note: `docs/roadmap/REVISION_AWARE_SHARING.md`.

**Files:**
- Modify: `src/server/hosted/migrations.ts`: add `0003_share_revision` and add it to `CONNECTOR_MIGRATIONS`
- Modify: `src/server/connector/connector.ts`: authorize, update, list, draft and revoke actions, and the MCP `tools/list` and `tools/call` paths
- Modify: `src/server/connector/session.ts`: `RecordedCall` gains `revision`
- Test: `tests/connectorRevision.test.ts` (create). It runs on PGlite always, and on a disposable real Postgres when `STRATOVELL_PG_TEST_URL` is set, including two-connection concurrency cases. The existing `tests/connector*.test.ts` suites stay unchanged and pass as the compatibility check.

**Interfaces (all additive):**
- Grant column: `revision integer not null default 1`. It is set only by the server: 1 at consent, then +1 for every saved update.
- Table `stratovell_connector_events`: `id bigserial`, `grant_id` (cascades with the grant), `revision`, `kind` (one of `shared`, `updated`, `retrieved`, `decided`, `refused`), `at`, `idempotency_key`, `content_hash`, `verified`, `detail`.
  - Unique: one `shared`/`updated` event per (grant, revision); one event per (grant, idempotency key).
  - The table holds no client data. It is deleted with the grant on revocation or expiry.
- `content_hash`: SHA-256 of the canonical JSON of the validated inputs and engagement, computed by the server. The browser never supplies it.
- Owner `update` body takes optional `base_revision: number` and `idempotency_key: string` (`^[A-Za-z0-9_.:-]{16,128}$`), sent together or not at all.
  - Success: `{ updated: true, revision, sharedAt, contentHash }`, plus `duplicate: true, latestRevision` for a replay.
  - Failure: `{ error, code, retryable, revision? }`, with `code` one of `share_ended` (404), `other_engagement` (409), `stale_base` (409), `key_conflict` (409), `invalid` (400) or `unavailable` (503). `retryable` is true only for `unavailable`: resending the same request with the same key is then safe. The other codes need a new request.
- Consent response gains `revision: 1, contentHash`. `revoke` gains `stoppedAt`. `draft` gains `revision` and `decision`.
- `ShareView` gains:
  - `revision`, `sharedAt`, `contentHash` (null for shares made before the migration);
  - `retrieved: { revision, at } | null`;
  - `decision: { revision, at, verified } | null`;
  - `timeline: { kind, revision, at, verified?, detail? }[]`, oldest first.
- MCP `tools/list`: the connector's `propose_allocation` schema gains required `share_revision` (integer). The web path's tool definitions are unchanged.
- MCP `get_portfolio_overview` and `get_scope_overview`: a successful result gains a second text block, `Stratovell share revision: N. When you call propose_allocation, set share_revision to N.`
- `RecordedCall` gains `revision: number`. `share_revision` is stripped before a call is recorded or replayed, so the shared evaluator sees exactly what it sees today.

**Rules (each in the existing `for update` transaction on the grant):**
1. **Ended share.** A stopped or expired share refuses update (404 `share_ended`), MCP calls (401, as today) and decisions. Nothing is written.
2. **Replay.** An `idempotency_key` already recorded for this grant with the same content hash returns that event's revision with `duplicate: true` and the grant's `latestRevision`. Nothing is written, even if newer updates exist: a retry never overwrites newer information.
3. **Key conflict.** A recorded key with a different content hash is refused (409 `key_conflict`). Nothing is written.
4. **Stale base.** A `base_revision` not equal to the grant's revision is refused (409 `stale_base`) with the current revision. Nothing is written.
5. **Save.** Write inputs and engagement, clear calls and draft, `revision = revision + 1`, and insert an `updated` event with the key and hash.
6. **Legacy update.** With neither field (today's frontend), rules 2 to 4 are skipped. The update saves as today and still gets a revision and an event, with no key.
7. **Retrieval.** `get_portfolio_overview` records a `retrieved` event once per revision. Both overview reads are recorded with the grant's revision.
8. **Revision-aware decision.** Every decision, on every share. `share_revision` is required whether or not the caller sends it (Codex round 2, finding 1). Missing or malformed: refused with instructions to read the share and cite its revision. A draft already waiting (including a historical one): refused, the advisor shares an update first.
   - **Stale.** It must equal the grant's revision. Otherwise: "This decision is for update S, but the advisor's latest update is N. Nothing was saved. Call get_portfolio_overview and get_scope_overview to read update N, then call propose_allocation again with share_revision N."
   - **Unverified.** The recorded calls at revision N must include both `get_portfolio_overview` and `get_scope_overview`. Otherwise: "Stratovell has no record that update N's client brief and investment scope were read through this share. Call get_portfolio_overview and get_scope_overview, read the results, then call propose_allocation again with share_revision N."
   - Every refusal records a `refused` event (`missing`, `invalid`, `stale`, `already_decided` or `unverified`) and no call. An accepted decision records `decided` with `verified: true`, and the draft carries `draft_revision`.
9. **No legacy decision.** A decision without `share_revision` is never saved. A draft saved before the migration is reported as historical (`draftProvenance: "historical"`), with no revision claimed for it. The released code's own draft writes are refused by a database trigger during the transition and after a rollback (finding 2; see `docs/roadmap/REVISION_AWARE_SHARING.md`).
10. **No token-based revision.** The token that made a call is not used to infer a revision, so token refresh and several conversations on one share behave the same.

- [ ] **Step 1: Write the failing tests** in `tests/connectorRevision.test.ts`, with fictional data and the scripted test-provider decision:
  - **Server-controlled revision:** consent returns revision 1. An update with `base_revision: 1` returns 2, and `list` shows `revision: 2`, `sharedAt` and `contentHash`. A browser-supplied `revision` field is ignored.
  - **Stale tab:** two tabs at revision 1. The first saves (revision 2). The second (base 1, other key) gets 409 `stale_base` with `revision: 2`, and the first tab's inputs stay.
  - **Lost acknowledgment:** the same request is sent twice. The second returns revision 2 with `duplicate: true`, and only one `updated` event exists.
  - **Retry after a newer update:** A (key Ka) saves revision 2, B saves revision 3, then A is retried. The response is revision 2, `duplicate: true`, `latestRevision: 3`, and B's inputs remain.
  - **Edits during submission:** A is sent with key Ka. A changed payload sent with the same key gets `key_conflict`. The changed payload with a new key and base 2 saves revision 3.
  - **Conflicting idempotency key:** the same key with different content gets 409 and nothing changes.
  - **Concurrent submissions (real Postgres):** two connections update at base 1 with different keys. Exactly one saves, and the other gets `stale_base`. The same key on both gives one save and one duplicate.
  - **Multiple conversations:**
    - two conversations read revision 2, then the advisor shares 3; the first proposes with `share_revision: 2` and is refused as stale;
    - the second reads 3 and proposes with 3, which is accepted and verified;
    - a second decision on the same revision is refused by the existing one-decision rule.
  - **Token refresh:** read with access token 1, refresh, then propose with token 2 and `share_revision: 1`. The decision is accepted and verified.
  - **Unverified submission:** `share_revision` equals the current revision, but the scope was never read at it. Refused, with no draft and a `refused` event.
  - **Omitted revision:** no `share_revision`, including from an older conversation after a newer one read the update. Refused (`missing`), nothing saved.
  - **Expired share:** past expiry, update returns 404 `share_ended`, MCP returns 401, and the events are gone with the grant.
  - **Revocation:** after revoke, update and MCP calls are refused. With real Postgres, a revoke racing an in-flight decision leaves either nothing or a deleted grant, never an orphan.
  - **Legacy frontend request:** an update without the new fields succeeds, gets a revision, and the existing `updated: true` contract holds.
  - **Migration:** a database at `0002_connector` holding a grant with a draft migrates to `0003`. The grant reads revision 1 with a backfilled `shared` event and `contentHash: null`, `decision` is null, `hasDraft` stays true, and the draft still opens.
  - **Timeline:** shared, retrieved, decided (verified), updated, refused (stale), retrieved, decided (verified), in that order, from the server's events only. `retrieved` and `decision` in `ShareView` describe the current revision; the timeline keeps every revision.
- [ ] **Step 2: Run** `TZ=UTC npx vitest run tests/connectorRevision.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** rules 1 to 10 and the migration (an additive `alter table`, the events table and indexes, and a backfill of one `shared` event per existing grant).
- [ ] **Step 4: Run** the focused test on PGlite, then with `STRATOVELL_PG_TEST_URL` on a disposable Postgres 16, then the existing connector suites unchanged. Expected: PASS.
- [ ] **Step 5: Commit** with the message `feat(connector): server-controlled share revisions and revision-verified decisions`.
- [ ] **Release order (owner-approved release only):** run `npm run hosted:migrate` (adds `0003_share_revision`) before deploying. The released code keeps sharing and reading; its updates are recorded as untracked revisions and its proposals are refused until the deploy. Rollback needs no database change. The new code reports the connector unavailable until the migration has run.
- [x] **Follow-up, stacked on Task 5:** require `base_revision` and `idempotency_key` on updates. A legacy request then gets 400 `invalid`, "This page is out of date. Reload Stratovell and share again.", and nothing is written. See `docs/roadmap/REVISION_AWARE_SHARING.md`, Strict enforcement.

**Timeline foundation for Task 5.** The browser shows only states backed by a confirmed server response or event:

| State | Source |
|---|---|
| Sending update | Request in flight; never persisted |
| Update received | `updated` or `shared` event, and the save response |
| Claude retrieved the update | `retrieved` event at that revision |
| Proposal returned for that update | `decided` event at that revision, and a draft whose `draft_revision` is that revision; a draft with none is historical |
| Changes not yet shared | The tab's authorized copy differs from its workspace, or the server's `contentHash` differs from the hash this tab was acknowledged with |
| Update failed, retry | An error response with `code` and `retryable` |
| Sharing stopped | `stopped: true` from revoke, or 404 `share_ended` |

### Task 5: One share control, share status and pre-share checks (findings A and B, client side)

Refined on 12 December 2026, when the owner started Task 5 stacked on #143 (`711e7d0`). Task 2 (unified readiness) hasn't shipped, so the valuation items call `evaluateWorkspaceReadiness` directly on the share's scope. Task 3's stage pages don't exist yet, so the control lives in the Claude panel on Stratovell AI. Impact note: `docs/roadmap/SHARING_EXPERIENCE.md`.

**Files:**
- Create:
  - `src/engines/shareChecks.ts`: the pre-share list from existing validators.
  - `src/components/connector/shareStatus.ts`: the pure status function, the authorized copy, the outbox and the response handling.
  - `src/components/connector/ShareStatus.tsx`: the one control: status, checks with inline fixes, consent, timeline.
- Modify:
  - `src/components/connector/useConnector.ts`: `updateShare` sends `base_revision` and `idempotency_key`, and returns the server's `code`, `retryable`, `revision`, `latestRevision`.
  - `src/components/copilot/ProposalStart.tsx`, `proposalStep.ts`, `CopilotWorkspace.tsx`: replace the `update_share` step, the `ShareUpdate` panel and the notice's second link with `ShareStatus`.
  - `src/app/client-objectives/page.tsx`: the share button becomes a plain continue link to the same address.
  - `src/components/copilot/QuestionAnswers.tsx`: point to the one control instead of a second `ShareUpdate`.
- Remove: `src/components/connector/ShareUpdate.tsx` once nothing renders it.
- **Not** `src/store/useStore.ts`. The outbox is connector state in `localStorage`, outside backups (impact note).
- Test: `tests/shareChecks.test.ts`, `tests/shareStatus.test.ts`, plus the updated `tests/firstVisit.test.ts` and `tests/stratovellAiFold.test.ts`.
- CI: a `postgres-connector` job in `.github/workflows/ci.yml`.

**Interfaces:**
- Consumes:
  - Task 4's `ShareView` (`revision`, `revisionMode`, `sharedAt`, `retrieved`, `decision`, `draftProvenance`, `timeline`);
  - the update response `{updated, revision, sharedAt, contentHash, duplicate?, latestRevision?}`;
  - refusals `{error, code, retryable, revision?}`.
- Produces:
  - **Checks.**
    - `export type ShareLevel = "required" | "unknown_ok" | "optional"`.
    - `export interface ShareCheck { id: string; level: ShareLevel; title: string; action: string; fix: ShareFix }`.
    - `export function shareChecks(ws: ShareCheckInputs, opts?: { now?: Date }): ShareCheck[]`. Here `ShareCheckInputs` holds the store fields `client, advisor, accounts, holdings, recommendations, disclosures, fxRates, sourceDocuments, fxConfirmation, workingDraft`.
    - `export const shareBlocked = (c: ShareCheck[]) => c.some((x) => x.level === "required")`.
    - `export function retainConflict(ws): { plain: string; names: string[]; share: number | null } | null`.
  - **Status.**
    - `export type ShareState = "ready" | "sending" | "saved" | "retrieved" | "returned" | "changed" | "failed" | "expired"`.
    - `export function shareStatus(input): { state; revision: number | null; headline: string; notice: string | null; action: ShareAction | null }`.
  - **Authorized copy and outbox.**
    - `export function authorizeShare(body, baseRevision): AuthorizedShare`, which is deep-frozen: `{ body, baseRevision, key, inputRevision, authorizedAt }`.
    - `export function rehydrateOutbox(raw): AuthorizedShare | null`.
    - `export function outcomeOf(response): "saved" | "retry" | "stale" | "ended" | "refused"`.
  - **Display rules.**
    - `export function timelineLines(events): { at; text }[]`.
    - `export function shownRevision(seen: number, view: ShareView | null): number`, which never goes down.

- [ ] **Step 1: Write the failing tests.**
  - `tests/shareChecks.test.ts`, on the Okafor fixture (`tests/support/okaforFixture.ts`):
    - `withdrawal without currency is required`: `id: "w_ccy"`, `level: "required"`, and the title names the amount.
    - `the retain conflict reads in plain English`: the title is "Reducing concentration is one of the goals, but the clients want to keep Apple, NVIDIA and Microsoft, 57% of their investments."
    - `both resolutions clear it`: keep none of them, or stop reducing concentration; the other answers are unchanged.
    - `tax treatment and cost basis can be unknown`: before, `unknown_ok`; after "unknown" is recorded, the item is gone.
    - `positions to keep and investments to avoid are optional and never block`.
    - `a holding without a reporting value is required, and an unconfirmed value is optional`.
    - `an account outside the proposal never blocks it`.
    - `follows the validators`: for each item, change only the input that validator reads and check that the item appears or disappears.
  - `tests/shareStatus.test.ts`:
    - each of the eight states and its headline;
    - `sending rehydrates to failed`;
    - `a second click while sending sends nothing`;
    - `the request carries base_revision and idempotency_key from the authorized copy`;
    - `a retry sends the same body and key`;
    - `edits while sending stay unshared` (the authorized body keeps "None"; the current workspace keeps the three picks; the status is `changed`);
    - `a lost acknowledgment's duplicate answer saves once`;
    - `a delayed acknowledgment for update 2 never confirms a later edit`;
    - `latestRevision above the acknowledgment shows the newer update`;
    - `stale_base discards the copy and asks to check and share again`;
    - `share_ended reads as expired or stopped`;
    - `a historical draft is labelled as such`;
    - `a refused stale decision gives the recovery`;
    - `timeline lines follow the server's order`.
- [ ] **Step 2: Run** `TZ=UTC npx vitest run tests/shareChecks.test.ts tests/shareStatus.test.ts`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** `shareChecks.ts` and `shareStatus.ts`. Run the two files again. Expected: PASS.
- [ ] **Step 4: UI.** Build `ShareStatus.tsx` following the prototype's visual direction, and wire it in place of the removed controls. Update `firstVisit` and `stratovellAiFold` for the single control. Copy is 25 words or fewer per routine line.
- [ ] **Step 5: CI job** `postgres-connector` with a `postgres:16` service running the three real-PostgreSQL suites.
- [ ] **Step 6: Acceptance.** The Okafor household runs on desktop (1440 px) and phone (390 px). The checks before it use the local connector build on an isolated `*.localhost` origin, the scripted MCP test client and a disposable database. They must show:
  - the missing currency caught;
  - the conflict resolved inline;
  - a share and a confirmed read;
  - a forced failure, then a retry;
  - an edit during sending that stays unshared;
  - a stale decision refused with recovery;
  - a historical draft unchanged.
- [ ] **Step 7: Run** the typecheck, full tests, eval and build, then commit and push. Open a draft PR stacked on `claude/revision-aware-sharing`.

### Task 6: Question card writes the canonical field, one answer-and-share workflow (finding C)

Refined 12 Dec 2026 for the owner's Task 6 requirements. The impact note is [`docs/roadmap/QUESTION_ANSWERS.md`](../../roadmap/QUESTION_ANSWERS.md); it is stacked on #145.

**Files:**
- Create:
  - `src/components/engagement/QuestionCard.tsx`, replacing `src/components/copilot/QuestionAnswers.tsx`
  - `src/components/connector/useShareAction.ts`, extracted from `ShareStatus.tsx`
  - `src/copilot/questionFields.ts`
- Modify:
  - `src/components/connector/shareState.ts` (`draftKeyOf`, `shareResultStep`)
  - `src/components/connector/useConnector.ts` (`openShare` outcome)
  - `src/components/copilot/CopilotWorkspace.tsx`, `ProposalStart.tsx` and `proposalStep.ts`
  - `src/copilot/tools.ts` (optional `question.fields`)
  - `src/store/useStore.ts` (`answerReviewed`)
  - `src/components/profile/DiscoveryQuestionnaire.tsx` (export the editors)
  - `.github/workflows/ci.yml`
- Test:
  - `tests/questionCard.test.ts`
  - `tests/draftIdentity.test.ts`
  - `tests/questionJourney.test.ts` (PGlite, plus PostgreSQL in CI)

**Interfaces:**
- `draftKeyOf(shareId: string, s: { decision?: { revision: number } | null; draftProvenance?: "verified" | "historical" | null }): string | null`
- `shareResultStep(shown: { key: string; revision: number; question: boolean } | "run" | null, incoming: { key: string | null; revision: number | null } | null): "show" | "keep" | "keep_answered" | "ignore" | "clear"`
- `openShare(id): Promise<{ kind: "ok"; share: OpenedShare } | { kind: "ended" } | { kind: "failed" }>`
- `questionFields(q: { text: string; fields?: QuestionField[] }): QuestionField[]`, where `QuestionField = DiscoveryQuestionId | "account_tax_treatment" | "cost_basis"`
- `questionCardState(i: { askedRevision: number; view: ShareView | null; sending: boolean; pending: boolean; changed: boolean }): "open" | "sending" | "failed" | "saved" | "retrieved" | "changed"`
- `useShareAction(view, opts)`, which returns `{ status, build, checks, consent, setConfirmed, confirmed, reconfirm, share, retry, pending, sending, message }`. ShareStatus and QuestionCard both use it.

**Steps:**
- [ ] **Step 1: Write the failing tests.**
  - `draftIdentity`:
    - a newer revision on the same share shows;
    - the same key keeps;
    - a lower revision is ignored;
    - no draft after a question keeps it as answered;
    - no draft after a proposal clears;
    - a failed lookup keeps the page and is never `ended`;
    - added actions and approved versions survive a replacement.
  - `questionCard`:
    - fields are mapped from `question.fields` and from the text;
    - answering writes the canonical record and its review;
    - confirming a recorded fact reviews it;
    - Unknown is offered only for tax treatment and cost basis;
    - an ambiguous reference offers nothing to edit;
    - the card states: open, sending, failed with Retry sending the exact copy, saved, retrieved, and changed since sharing;
    - one Continue in Claude per screen;
    - nothing is sent without the tick.
  - `questionJourney`, with real handlers:
    1. question at update 1;
    2. answer at update 2, with both revision fields;
    3. proposal at update 2;
    4. a second question;
    5. a stale lookup ignored.
- [ ] **Step 2: Run** `TZ=UTC npx vitest run tests/draftIdentity.test.ts tests/questionCard.test.ts tests/questionJourney.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** as in the impact note.
- [ ] **Step 4: Run** the focused tests, then the full suite, typecheck, eval and build. Add `shareRecovery` and `questionJourney` to the PostgreSQL job.
- [ ] **Step 5: Run the acceptance check.** The fictional Okafor journey, on desktop and mobile, against the real connector and an isolated PostgreSQL, using the labelled test client. It covers:
  - a missing withdrawal currency;
  - a fact that only needs confirming;
  - an explicitly unknown tax fact;
  - an ambiguous holding reference;
  - a failed share, then a retry;
  - an edit while sharing;
  - a second question;
  - a new proposal replacing the question;
  - a draft lookup failure, then recovery.

### Task 7: Proposal status and the merged Proposal stage (finding E)

**Files:**
- Create: `src/engines/proposalStatus.ts`
- Modify:
  - the Proposal stage page, so review lives below Claude's conversation
  - `src/app/recommendations/page.tsx` and `src/app/copilot/page.tsx`, which become redirects through Task 3's map
- Test: `tests/proposalStatus.test.ts`

**Interfaces:**
- Produces: `export type ProposalStatus` is the union of the nine strings in Global Constraints. `export function proposalStatus(f: { shared: boolean; questionOpen: boolean; draft: boolean; edited: boolean; approved: boolean; approvedStale: boolean; versionMatches: boolean; versionGenerated: boolean }): ProposalStatus`. `questionOpen` is false once the answer is saved in a later revision than the one Claude asked about; `approvedStale` comes from `allocation_current`; `versionMatches` from `snapshotStatus(...).kind === "matches"`. Precedence is as in `proposalStatus` in `src/prototype/store.ts`.

- [ ] **Step 1: Write the failing tests.** Use a table test, one row per status, including:
  - `draft && edited` gives `"Awaiting advisor approval"`;
  - an open question gives `"Additional information required"`, and the same question after its answer is shared gives `"Awaiting Claude"`;
  - an approved proposal whose facts changed gives `"Changed since approval"`, even with an earlier delivered version;
  - nothing shared gives `"Not started"`.

  Then `rail, deliver and home show the same status`: render all three with one state and compare their text.

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement.** `proposalStatus` derives the status; nothing new is stored. Replace every "No recommendations added yet" empty state with the status pill and `nextAction`.

- [ ] **Step 4: Run.** Expected: PASS.

- [ ] **Step 5: Commit** with the message `feat(proposal): one proposal status across the app`.

### Task 7b: Versions and changed facts (review finding 3)

**Files:**
- Modify: the Deliver stage (version history, reprint, approve version N), the Proposal stage (changed-facts card)
- Reuse, unchanged: `useStore.approveVersion`, `approvedSnapshot` (`snapshotStatus`, `snapshotReadiness`, `finalIssuanceBlockers`), `useStore.reviewAllocationStrategy`, `strategiesNeedingReview`
- Test: `tests/versionsChanged.test.ts`

- [ ] **Step 1: Write the failing tests** on the Okafor workspace:
  - approve and generate version 1 with a $15,000 withdrawal, then change it to $150,000;
  - `proposalStatus` is "Changed since approval"; readiness has `allocation_current`; approving version 2 and generating are refused;
  - the version 1 reprint uses its snapshot and shows $15,000;
  - after `reviewAllocationStrategy` with a note, or a revised and approved proposal, version 2 can be approved; version 1 is unchanged.
  - `one Continue in Claude`: after the change is shared, exactly one Continue in Claude action is rendered (on the changed-facts card).
  - `incomplete change`: a change with a missing required detail (no currency) names it inline with its field and offers no share action; the next action reads "Resolve 1 item before sharing the change".
  - `frozen advisor record`: version 1's record keeps the sharing history captured at its approval (updates shared, update decided from, events); sharing and approving version 2 doesn't change it.
  - `documents open directly`: the Client proposal button opens the client proposal and the Advisor record button opens the advisor record.

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement** with the existing snapshot functions; add no new staleness rule. Store the sharing history with the approved snapshot (Task 4's revisions and events at approval), and render each version's advisor record from it.

- [ ] **Step 4: Run.** Expected: PASS. Then the browser check of the case on desktop and at 390 px.

- [ ] **Step 5: Commit** with the message `feat(deliver): versions stay as approved; changed proposals need fresh approval`.

### Task 8: Stop sharing with consequences (finding F)

**Files:**
- Create: `src/components/engagement/StopSharingDialog.tsx`, ported from `src/components/prototype/DeliverStage.tsx`
- Modify: the existing revoke callers in `src/components/copilot/CopilotWorkspace.tsx`
- Test: `tests/stopSharing.test.ts`

**Interfaces:** Consumes the existing `revoke` action (`connector.ts`). There are no new server calls.

- [ ] **Step 1: Write the failing tests:**
  - `dialog lists four consequences`, with the exact lines:
    - "Claude loses access to this engagement immediately."
    - "The Claude conversation will need to sign in again."
    - "Approved recommendations and documents stay in Stratovell."
    - "You can share again at any time."
  - `after confirm shows stopped time and two actions`: "Back to engagements" and "Share again".
  - `approvals are kept`.

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement** the dialog (focus trap, Escape) and the stopped state.

- [ ] **Step 4: Run.** Expected: PASS.

- [ ] **Step 5: Commit** with the message `feat(share): explain what stopping sharing does`.

### Task 9: Cleanup (separate PR, no behaviour change)

**Files:**
- Remove:
  - `src/app/prototype/`
  - `src/components/prototype/`
  - `src/prototype/`
  - `tests/prototype.test.ts`
  - the `/prototype` bypass in `src/components/layout/AppShell.tsx`
- Remove after one release: the redirect-only page files for legacy routes. Redirects stay in `next.config.ts`.
- Modify: `docs/CLAUDE_HANDOFF.md` to record the change.

- [ ] **Step 1: Run** `rg "src/prototype|components/prototype"`. Expected: matches only in the files being removed.
- [ ] **Step 2: Remove** the files.
- [ ] **Step 3: Run** the required checks. Expected: all pass, and the test count drops by exactly the prototype tests.
- [ ] **Step 4: Commit** with the message `chore: remove redesign prototype after Phase 2`.

---

## Phases 3 to 9

These are roadmap items only, each needing its own design before planning:
- multiple clients
- risk profiling
- expanded discovery
- IPS
- client sign-off
- CRM and custodian integrations
- trading handoff

The Home engagement list from the prototype is the starting point for Phase 3.
