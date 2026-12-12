# Advisor sharing experience and pre-sharing checks (redesign Task 5)

Stacked on PR #143 at `711e7d0` (Task 4, accepted by Codex on 12 December 2026). It doesn't change the server contract; it is the first frontend to use it. Owner's request: 12 December 2026. Prototype: revision 3 (`origin/claude/modest-johnson-1odyqg`, `src/prototype/engine.ts:shareChecks`, `src/prototype/store.ts:sendShare`, `src/components/prototype/ProposalPrepare.tsx`). The prototype is a reference only; nothing here imports it.

## Why
The owner's live test showed a "Share the update" press that left no record anywhere: no sent or unsent state and no revision. There were also two identically labelled buttons, and a consent button below long text. Task 4 gave the server revisions, idempotency keys and an event timeline. This task makes the page use them. The status, next action and timeline then come from the server's records, so they can't disagree.

## What changes
1. **One share control per engagement.** It lives in the Claude panel on Stratovell AI (`/copilot`, `ProposalStart`), the only place a share is updated. The four-stage Proposal page (Task 3) doesn't exist yet. When it ships it moves this one component, not a copy.
   - **Removed:**
     - the separate "Share the update with Claude" step and panel (`update_share`, `ShareUpdate` as its own panel);
     - the second "Share the engagement with Claude again" link in the notice under it;
     - Client objectives' "Share the updated brief with Claude" button.
   - Client objectives keeps one plain "Continue to Stratovell AI" link to the same address. The deep link `/copilot?share=<id>&update=1` still works and opens the share control.
2. **Eight states, from confirmed server information only.** One pure function, `shareStatus()` in `src/components/connector/shareStatus.ts`, derives them. The page holds no second copy of the status.

   | State | When | Headline (sentence case, 25 words or fewer) | One next action |
   |---|---|---|---|
   | Ready to share | No share for this engagement yet | Ready to share | Connect Claude (the existing setup steps) |
   | Sending update N | This tab is sending the authorized copy | Sending update N | none (control disabled) |
   | Update saved | The server's latest revision N matches the workspace | Update N saved at 4:28 PM | Continue in Claude (copy the prompt) |
   | Update retrieved | The server recorded Claude's read of revision N | Claude read update N at 4:29 PM | Continue in Claude |
   | Proposal returned | The draft is the current revision's decision | Proposal returned for update N | Review the proposal |
   | Changes not yet shared | The workspace differs from the server's latest revision | Changes not yet shared | Share the update (after the checks) |
   | Update failed | An authorized copy wasn't confirmed (network, server, reload) | Update failed. Retry | Retry (same copy, same key) |
   | Sharing expired or stopped | The share was stopped, expired or isn't this browser's | Sharing expired or stopped | Reconnect |

   - **Legacy drafts.** A draft returned before revisions existed (`draftProvenance: "historical"`) reads "Proposal returned before update tracking". It is never called the current update's decision.
   - **Refused decisions.** When Claude's last decision was refused (stale, missing, invalid, unverified or already decided), a one-line notice states it with the recovery, for example "Claude's proposal was for update 2. Ask Claude to read update 3 and try again." That refusal is the "stale proposal" case, and the status stays on the confirmed revision.
3. **A compact timeline, details on demand.** The server's `timeline` events, oldest first, in plain words ("Update 2 saved", "Claude read update 2", "Proposal returned for update 2", "Proposal for update 1 refused: an older update"). They sit in a `<details>` below the status. What Claude receives (`SharePreview`) is in its own `<details>`. Consent is one checkbox beside the one button.
4. **Pre-sharing checks from existing validators.** `shareChecks()` in `src/engines/shareChecks.ts` is a list built only from:
   - `missingDetailsOf`, `briefReadiness` (issues, after recording the advisor's review as sharing does) and `conflictsOf`, from `clientDiscovery` and `allocationProposal`;
   - `taxTreatmentStatus`, `costBasisStatus` and `hasCostBasisQuestion` (`taxFacts`);
   - `questionStatus` for positions to keep and investments to avoid;
   - `evaluateWorkspaceReadiness` for valuations, run on the share's scope (its accounts and their holdings) so an account outside the proposal never blocks it.

   It adds no rule of its own, only a level and words.

   | Level | Items | Effect |
   |---|---|---|
   | Required | Withdrawal currency (`w_ccy`), timing (`w_time`), amount (`w_amt`); the retain-versus-concentration conflict (`retain_conflict`); any other brief issue (`brief_*`); holdings without a reporting value (`holdings_valued`); an import that didn't account for its whole document (`imports_complete`) | Share disabled until fixed |
   | Can be unknown | Tax treatment per account (`tax_<account>`), cost basis on taxable holdings (`basis`) | "Record unknown" counts as answered and is shared as unknown |
   | Optional | Positions to keep, investments to avoid (`opt_*`); unconfirmed, out-of-date or placeholder values (`unverified_holdings`, `stale_valuations`, `market_data`); old exchange rates (`fx_current`) | Shown; Claude sees the same facts and may ask |

   - **Conflicting objectives** use the prototype's plain words, with the engine's valuation of the retained positions: "Reducing concentration is one of the goals, but the clients want to keep Apple, NVIDIA and Microsoft, 57% of their investments." Two inline resolutions write the same discovery answers the questionnaire writes: keep none of them, or stop reducing concentration. Other answers are unchanged.
   - **The withdrawal currency** is chosen inline with the questionnaire's own field.
   - **Tax treatment and cost basis** go through the existing tax-fact controls (`recordAccountTaxTreatment`, `recordHoldingCostBasis` with "unknown"). The rest link to the field's own page and anchor.
   - **Unconfirmed values are optional, not required.** The share already tells Claude each holding's `advisorVerification`, source and date, and the final PDF's readiness gate still requires them. Sharing for analysis isn't delivery.
5. **Reliable sharing and recovery.** Pressing Share runs the checks on the copy that would be sent. If nothing required is open, it captures an **authorized copy** and records it before sending:
   - the deep-frozen request body (`inputs`, `engagement` with its `inputRevision`, `from_sample`, `share_salt`);
   - `base_revision`, the server's latest revision from `list`;
   - an `idempotency_key` (`upd_` and 24 random characters);
   - `authorizedAt`.

   The copy is kept in a small per-share outbox in `localStorage` (`stratovell-share-outbox:<grant id>`, beside the existing owner key) until the server answers. The request sends exactly that copy.

   | Event | What happens |
   |---|---|
   | Duplicate clicks | One authorized copy per share at a time: while one exists, the control only retries it. A second click while sending does nothing |
   | Lost acknowledgment | Retry sends the same body and key; the server returns `duplicate` and the revision it saved, and writes nothing |
   | Browser reload | A copy still "sending" at reload becomes "Update failed. Retry". The retry is safe because of the key |
   | Multiple tabs | The outbox is shared by tabs of the same browser; a retry from either tab is the same request. An update based on an older revision is refused by the server (`stale_base`): the copy is discarded, the list refreshed, and the page says "Update N was already shared. Check your changes and share again." |
   | Failed requests | Network failure, 5xx or `unavailable`: the copy is kept and the state is "Update failed. Retry" with the reason. Any other refusal (`invalid`, `other_engagement`, `key_conflict`): the copy is discarded and the server's message shown |
   | Expired or stopped share | `share_ended`, or the share missing from `list`: "Sharing expired or stopped", Reconnect; the outbox for it is discarded and every answer stays |
   | Edits during submission | The request carries the authorized copy, so later edits are never sent. After the save, the workspace's `inputRevision` differs from the saved revision's, so the status is "Changes not yet shared" |

   - **A delayed acknowledgment never confirms newer content.** The status always shows the server's latest revision from `list` (refreshed after every response and on focus), never the acknowledgment's revision alone. The page never shows a lower revision than the highest one it has seen. "Saved" means the latest revision's `inputRevision` equals the workspace's, so an acknowledgment for update 2 can't read as confirming an edit made after it. An acknowledgment with `latestRevision` above its own `revision` shows the newer one.
6. **Old tabs (transition to mandatory revision fields).** The new frontend always sends `base_revision` and `idempotency_key` together; a test pins this. Until the follow-up server PR, the server still accepts the released frontend's updates without them. That is the current production code, and a browser tab opened before this release keeps it until reloaded.
   - **Today**, such an update is accepted as the next revision, recorded in the timeline, and every tab of the new frontend then shows it as the latest update. It can't confirm an older acknowledgment or attach a decision to the wrong revision, because decisions name `share_revision` (Task 4).
   - **The follow-up** (one small server PR after this frontend is in production, owner approval required) makes both fields required on `update`. A request without them is refused with `400 invalid` and the message "This page is out of date. Reload Stratovell and share again." Nothing is written. So an old tab can never overwrite a newer shared update. A test in that PR sends the released frontend's request body and expects the refusal.
   - **Release order (revised in round 2).** Waiting does not retire old tabs: a tab can stay open indefinitely. The follow-up's refusal is the protection, so it ships with this frontend or straight after it. See round 2, item 5.

## Codex review of 58c81df (round 2)
Task 5 was accepted except for these findings. Each is reproduced with a failing test on `58c81df` before its fix.

1. **Consent covers the exact copy reviewed.** The checkbox records the copy that was on screen: the share, the engagement (client, proposal, sample status) and the full request body as canonical text. Share sends that recorded copy, and only while the copy built now is identical. A change from this tab or another tab (the store adopts the other tab's save) clears the tick and asks for fresh confirmation. Once sending starts, the copy is frozen; later edits show as Changes not yet shared.
2. **One outbox entry per authorization, never shared between tabs.**
   - Entries are keyed by share and request key (`stratovell-share-outbox:<share>:<key>`). This tab keeps the keys it authorized in `sessionStorage`, so a reload of the same tab finds them.
   - An answer removes only its own entry. Retry is bound to the key shown and sends exactly that entry. If the entry has gone (confirmed elsewhere, or the share ended), nothing is sent and the status is checked again.
   - Share never picks up a waiting entry from another tab.
   - Writes and removals run under a Web Lock per share, through the `LockManagerLike` used by `src/store/tabSync.ts` (#127). Without Web Locks they run at once, as there.
   - Another tab's unconfirmed entry isn't retried from this tab. The server's list shows whether it was saved, and the workspace still shows any unshared change.
3. **Status says only what was confirmed.**
   - States, in order: Sending update N; Update failed. Retry; Sharing stopped or expired (confirmed: the server said `share_ended`, a successful list doesn't include the share, or its expiry has passed); Unable to check sharing status (the last status request failed: "Check again", and nothing is cleared); Changes not yet shared; Proposal returned for update N; Claude retrieved update N; Update N saved in Stratovell.
   - A failed status request keeps the last confirmed list and is never read as an ended share.
   - Status responses are applied only in the order they were requested. A share's view never moves backwards: a lower revision, or fewer events for the same revision, is ignored.
4. **Pending information is removed when the share ends.**
   - On a confirmed stop or expiry (Stop sharing, `share_ended`, or a successful list), every outbox entry for that share is removed and a tombstone (`stratovell-share-ended:<share>`) is written under the same lock.
   - A later write for that share is refused, so a late request or another tab can't recreate it.
   - A temporary failure (network, 5xx, failed status request) keeps the entry for retry.
5. **Strict revision contract.**
   - Every current update path sends `base_revision` and `idempotency_key`: only `updateRequest` builds an update, and a test scans the source for any other.
   - The first share goes through the consent page (OAuth approval), not `update`.
   - The unused unversioned helper `updateShare` is removed.
   - The narrowly scoped server change goes in a separate draft PR stacked on this one, so it can be reviewed and enabled on its own. It refuses an `update` without both fields with `400 invalid`, "This page is out of date. Reload Stratovell and share again.", and writes nothing.
   - Waiting one share lifetime is no longer assumed to retire old tabs: an old tab can stay open indefinitely. The refusal is the protection, so the server change can ship with or straight after this frontend.
6. **Also in this round.**
   - A returned draft shows its provenance where it is reviewed: "Returned for update N", or, for a draft saved before revisions, "Returned before Stratovell tracked updates" (from the server's `draftProvenance`).
   - The privacy summary under Claude connection is one line with the full list on demand.
   - The consent page and the Stratovell AI header name the household with `householdNameOf` (household name, then client name). This is display only in the advisor's browser: what is shared stays masked by `shareEngagement`, unchanged.

| Area | Impact |
|---|---|
| Engine, desk, readiness, transitions, money | **N/A.** No calculation, readiness or desk change. |
| Store paths and backups | **N/A.** The outbox, tombstones and this tab's keys stay outside the persisted workspace (`localStorage` and `sessionStorage`), so they are not in backups and need no store migration. |
| Copilot and privacy | **Unchanged.** The request body is identical; only its storage keys and the consent binding change. Names shown on the consent page were already in the advisor's own workspace and are not shared. |
| Server contract | **#144: none.** The follow-up PR makes the two update fields required. |

## Contract impact (docs/CONTRACT_IMPACT_CHECKLIST.md)
| Area | Impact |
|---|---|
| Engine and ordering | **N/A.** No calculation changes. `shareChecks` calls the existing validators; the retained share uses `normalizeHoldings`' reporting values, the same as the brief. Evidence: a test removes each validator's finding and checks that the item disappears. |
| Desk and previews | **N/A.** The desk and recommendation previews are untouched. |
| Store paths | **Affected, no new action.** Inline fixes call existing store actions (`setDiscoveryAnswer`, `recordDiscoveryReview`, `recordAccountTaxTreatment`, `recordHoldingCostBasis`). Holdings are never mutated by a check. Evidence: resolving the conflict changes only the two answers; other answers are unchanged. |
| Readiness | **Affected (consumer).** `evaluateWorkspaceReadiness` is reused for the valuation items on the share's scope. No readiness code, gate or final-PDF route changes. Evidence: the final-PDF gate tests stay unchanged and pass. |
| Copilot | **N/A for the snapshot and tools.** Same `copilotRequest`, `connectorShare` and `shareEngagement` body; only `base_revision` and `idempotency_key` are added to the owner `update` request, which Task 4 accepts. Demo mode needs no key. |
| Backups | **N/A, by design.** The outbox is connector state, like the owner key: it is kept in `localStorage` outside the persisted workspace (`useStore`), so it isn't in backups and needs no store version or migration. This deviates from the plan's "persisted `shareStatus` in useStore"; reason: a backup restored elsewhere must never carry an authorization to send. |
| Transitions | **N/A.** No holding or account reference changes. |
| Alternatives | **Affected (consumer).** The share stays tied to its alternative (`currentShare`); the checks run on that alternative's scope. |
| Money semantics | **Affected (wording only).** The retained-positions percentage is shown only when every in-scope position has a reporting value; otherwise the sentence omits it, never a zero. |
| Privacy and authority | **Unchanged.** The same masked share and consent preview. The outbox holds the same masked body that is sent, only in this browser. There are no new services, keys or calls, and no live Claude call in tests or acceptance; the scripted MCP test client stands in for Claude. |

## Out of scope
- **Task 6:** question cards answering in place.
- **Task 7:** proposal versions.
- **Task 3:** the four-stage pages.
- **Task 1:** the trade-limit change (held).
- No production migration or deploy, no merge, no Video 2.

## Release gate for real PostgreSQL
The connector's real-PostgreSQL suites (`connectorRevision`, `connectorTransition`, `hostedRealPostgres`, plus `shareStatus`, which runs the share control's recovery against the real handlers) run in CI from this PR. The `postgres-connector` job ("Connector on real PostgreSQL") uses a `postgres:16` service and sets `STRATOVELL_PG_TEST_URL`, so a release no longer relies on a manually reported run. Its last step fails the job if any case in those files was skipped or none passed, so a missing or misnamed variable can't turn the job green. A release needs both CI jobs green on the head being released. To run the same suites locally against any disposable PostgreSQL 16 database:

```bash
STRATOVELL_PG_TEST_URL=postgres://USER@127.0.0.1:5432/DB TZ=UTC npx vitest run tests/connectorRevision.test.ts tests/connectorTransition.test.ts tests/hostedRealPostgres.test.ts tests/shareStatus.test.ts
```

Without the variable, the real-PostgreSQL cases skip, and the run reports them as skipped. Report passed and skipped counts separately.
