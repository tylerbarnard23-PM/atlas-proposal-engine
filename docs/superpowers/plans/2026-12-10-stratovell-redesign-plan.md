# Stratovell redesign, Phases 1 and 2: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Status:** revision 2, after the independent review of a5b4615. For Codex review. Do not execute until the owner approves the design and this plan. The prioritized order is under "Revision 2: prioritized order".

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
- **Trade limits:** `groups 8`, `legs_per_group 4`, `legs 24`. A decision over any limit is refused whole, never trimmed. Task 1 is a production rule change and needs the owner's separate approval before it starts; until then the four-trade-line limit stays.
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

6. **A lost confirmation.** The server saves update N but the page never hears back. The retry, with the same idempotency key, returns revision N and writes nothing. Test in Task 4.
7. **A conflicting answer.** Keeping Apple, NVIDIA and Microsoft while reducing concentration blocks the share with the plain-English explanation and two inline resolutions; nothing reaches the server. Test in Task 5.
8. **Facts change after a delivered version.** Version 1 reprints as approved; the current proposal reads "Changed since approval" and can't be approved as a version or generated until it is revised or re-reviewed and approved. Test in Task 7b.

---

## Revision 2: prioritized order (after the independent review of a5b4615)

Ordered by risk to the advisor and by dependency. Each line is one draft PR from `main`, reviewed before the next starts.

| Priority | Task | Why first | Depends on |
|---|---|---|---|
| 1 | Task 4: share revision, read marker, decided revision, idempotency key | The unreproduced share failure can only be diagnosed with these records; duplicate protection is a correctness fix | Impact note |
| 2 | Task 5: share status, timeline, pre-share checks recalculated on what would be sent, conflict explanation | Stops invalid briefs and contradictory states before any layout work | 4 |
| 3 | Task 6: question card, answered state with Continue in Claude, withdrawal card | Removes the second-entry and stale-question problems from the recording | 5 |
| 4 | Task 7 and 7b: one proposal status, Changed since approval, versions through `approvedSnapshot` | Prevents an unresolved proposal ever reading as ready or delivered | 2 (readiness), 6 |
| 5 | Task 2: readiness grouped by task | One readiness count everywhere | none |
| 6 | Task 3: stage shell and legacy redirects | The four-stage navigation, once the parts it shows are right | 2, 5, 6, 7 |
| 7 | Task 8: Stop sharing with consequences | Small and independent | 4 |
| 8 | Task 9: cleanup, prototype removal | After the stages ship | all |
| Held | Task 1: trade limits | Production rule change: separate owner approval | owner |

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

### Task 4: Share revision and read marker on the server (finding A, server side)

**Files:**
- Modify: `src/server/hosted/migrations.ts`: add `0003_share_revision` and add it to `CONNECTOR_MIGRATIONS`
- Modify: `src/server/connector/connector.ts:341-425`, the update and list actions, plus the MCP `get_portfolio_overview` path
- Test: `tests/connector.test.ts`

**Interfaces:**
- Produces:
  - Grant columns: `revision integer not null default 1`, `shared_at timestamptz`, `read_revision integer`, `read_at timestamptz`.
  - The `update` body takes `base_revision: number`. The response is `{ updated: true, revision: number, sharedAt: string }`.
  - If the stored revision is not equal to `base_revision`, the response is 409: `{ error: "This engagement was updated from another tab (update N). Refresh to see it.", revision: N }`.
  - `ShareView` gains `revision`, `sharedAt`, `readRevision` and `readAt`.
  - MCP `get_portfolio_overview` includes `share_revision` and sets `read_revision` and `read_at` on the grant.
  - The `update` body also takes `idempotency_key` (base revision plus a content hash, computed in the browser). The grant stores `last_key`. An update whose key equals `last_key` returns `{ updated: true, revision, sharedAt, duplicate: true }` and writes nothing; a different key on a stale `base_revision` is refused 409 as above.
  - `propose_allocation` records `decided_revision` with the stored draft or question, and `list` returns it, so the browser can say which update a decision came from (the fourth tracked stage).

- [ ] **Step 1: Write the failing tests** in `tests/connector.test.ts`, using the existing Postgres-backed harness:
  - `update increments revision and returns it`: create a share (revision 1), update with `base_revision: 1`. The response has `revision: 2`, and `list` shows `revision: 2` and `sharedAt` set.
  - `stale base_revision is refused 409 and changes nothing`: update with `base_revision: 1` twice. The second returns 409 with `revision: 2`, and the inputs are unchanged.
  - `MCP read records read_revision`: call `get_portfolio_overview` with the token. Its JSON has `share_revision: 2`, and `list` shows `readRevision: 2` and `readAt` set.
  - `update clears read marker`: after an update, `readRevision` stays at the old value and differs from `revision` until the next read.
  - `same key is saved once`: send update with key K, then again with key K (a lost confirmation). The second returns the same revision with `duplicate: true`, and the row's `revision` rose once.
  - `decision names its revision`: after a share at revision 2 and a test-client decision, `list` shows `decidedRevision: 2`.

- [ ] **Step 2: Run** `TZ=UTC npx vitest run tests/connector.test.ts`. Expected: the new tests FAIL. CI runs the Postgres tests; locally they need the Postgres from `docs/evidence` setups.

- [ ] **Step 3: Implement.** In the existing `for update` transaction:
  - compare the revision, then `set revision = revision + 1, shared_at = now()`;
  - set the read marker with one `update … set read_revision = revision, read_at = now()` inside the MCP handler, after a successful `get_portfolio_overview`.

- [ ] **Step 4: Run** the focused tests. Expected: PASS.

- [ ] **Step 5: Commit** with the message `feat(connector): share revisions and Claude read marker`.

### Task 5: ShareStatus and pre-share checks in the Proposal stage (findings A and B, client side)

**Files:**
- Create:
  - `src/engines/shareChecks.ts`, moved from `src/prototype/engine.ts:shareChecks`
  - `src/components/connector/ShareStatus.tsx`
- Modify:
  - `src/components/connector/ShareUpdate.tsx`
  - `src/components/connector/shareState.ts`
  - `src/store/useStore.ts`: persisted `shareStatus` per share id, with a migration
- Remove: the share button from `src/app/client-objectives/page.tsx`. One share control per engagement (acceptance A7).
- Test: `tests/shareChecks.test.ts`, `tests/shareStatus.test.ts`

**Interfaces:**
- Consumes: Task 4's `revision`, `sharedAt`, `readRevision` and `readAt`.
- Produces:
  - `export type ShareLevel = "required" | "unknown_ok" | "optional"`.
  - `export function shareChecks(ws, opts: { discrepancyOpen: boolean }): { id: string; level: ShareLevel; label: string; field: string }[]`.
  - `export type SharePhase = "ready" | "sending" | "saved" | "failed" | "expired"`.
  - `export function sharePhaseAfterRehydrate(p: SharePhase): SharePhase`, which maps `"sending"` to `"failed"`.

- [ ] **Step 1: Write the failing tests:**
  - `withdrawal without currency is required`: Okafor with a withdrawal and no currency yields an item with `level: "required"` and `id: "w_ccy"`.
  - `tax and cost basis are unknown_ok`.
  - `positions to keep is optional and never blocks`.
  - `uses only existing validators`: spy on `missingDetailsOf`, `briefReadiness`, `taxTreatmentStatus` and `costBasisStatus`. Remove each spy's effect in turn and check that the corresponding item disappears.
  - `sending rehydrates to failed`.
  - `a second click while sending sends nothing`: render `ShareUpdate` with a mocked fetch, click twice. `fetch` is called once, and the button reads `Sending update 2`.
  - `checks run on what would be sent`: with Apple, NVIDIA and Microsoft retained and reducing concentration an objective, the share action refuses before `fetch`, and the item reads "Reducing concentration is one of the goals, but the clients want to keep Apple, NVIDIA and Microsoft, 57% of their investments."
  - `both resolutions clear it`: keep none, or drop reducing concentration; the other answers are unchanged.
  - `timeline order`: submitted, saved, read, decision, from the server's records only.

- [ ] **Step 2: Run** the two test files. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Port `ShareStatus` from `src/components/prototype/ProposalPrepare.tsx`, with the exact state lines from spec section 6.
  - Send `base_revision`.
  - On a 409, show the server's message and refresh.
  - Disable Share while any `required` item is open.
  - Render each item's inline field, reusing the stage's own field components.

- [ ] **Step 4: Run** the focused tests, then the browser check on an isolated origin with the connector test client:
  - share;
  - force a failure with the test client's failure switch, if one exists; otherwise block the route in Playwright;
  - retry;
  - confirm "Update 2 saved" and then "Claude read update 2".

  Expected: all pass.

- [ ] **Step 5: Commit** with the message `feat(share): visible share revisions and pre-share checks`.

### Task 6: Question card writes the canonical field (finding C)

**Files:**
- Create: `src/components/engagement/QuestionCard.tsx`
- Modify: `src/components/copilot/CopilotWorkspace.tsx`. The existing answer card is replaced by `QuestionCard`. Keep #126's resolution of question references (`questionHref`, label pairing).
- Test: `tests/questionCard.test.ts`

**Interfaces:**
- Consumes:
  - `recordAnswer` and `recordReview` (clientDiscovery)
  - `withTaxTreatment`, `withCostBasis` (taxFacts)
  - the Task 5 share action
- Produces: `export function fieldForQuestion(q: { refs: DiscoveryQuestionId[]; text: string }): "discovery" | "tax" | "costBasis" | "retain" | "withdrawal"`.

- [ ] **Step 1: Write the failing tests:**
  - `currency question maps to withdrawal`.
  - `saving writes the canonical record`: after save, `missingDetailsOf(ws)` no longer contains the currency, and the Client stage selector shows USD.
  - `save and share sends one update`.
  - `stopped share keeps the answer and asks to reconnect`.
  - `answered state`: once the answer is saved as a revision after the one Claude asked about, the card shows "Answer shared", the status is "Awaiting Claude" and the next action is "Continue in Claude" (the prototype's `questionState`).
  - `withdrawal card writes one record`: changing the currency on the card changes Goals and risk, and sharing sends one update.

- [ ] **Step 2: Run** `TZ=UTC npx vitest run tests/questionCard.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.** The card shows:
  - the question;
  - "What this decides";
  - "On record now";
  - the field;
  - a single button labelled `Save answer and share with Claude`.

  Map questions with `fieldForQuestion`. Unmatched questions fall back to the discovery question named in `refs`.

- [ ] **Step 4: Run** the focused tests. Expected: PASS.

- [ ] **Step 5: Commit** with the message `feat(proposal): answer Claude's questions in the canonical field`.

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

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement** with the existing snapshot functions; add no new staleness rule.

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
