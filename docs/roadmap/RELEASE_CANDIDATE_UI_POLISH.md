# Release candidate: the final UI/UX polish (PR 1–7 integrated)

Status: **in preparation on `feat/final-ui-ux-polish` (24 Dec 2026).** Not merged to `main`, not deployed, no demo
recorded. The owner reviews the integrated result first ([FINAL_UI_UX_POLISH_PLAN.md](FINAL_UI_UX_POLISH_PLAN.md)).

## Phase 1: integration

The seven reviewed PRs were merged into `feat/final-ui-ux-polish` (from d833ed4) in dependency order. Each merge is a
`--no-ff` merge of the PR's reviewed head, so the head commit is kept unchanged. PR #186 and PR #188 were stacked, so
they were retargeted to `feat/final-ui-ux-polish` before the push, and GitHub then recorded every PR as merged.

| PR | Reviewed head | Merge commit | Result |
|---|---|---|---|
| #185 PR 1 repeat proposals | 437e61c | 77bdd02 | Merged, no conflicts |
| #186 PR 2 one next action | 2c8c589 | 63a6d10 | Merged, no conflicts (retargeted from PR 1's branch) |
| #187 PR 3 client PDF wording | 5e97988 | 5ddc062 | Merged, no conflicts |
| #188 PR 4 draft claims | ad6233b | 6529732 | Merged, no conflicts (retargeted from PR 3's branch). After this merge, the tree is identical to ad6233b's, so PR 1–3's commits aren't duplicated. |
| #189 PR 5 preparation | a25861a | 6788282 | Merged, no conflicts |
| #190 PR 6 sharing | 16a488a | d3169d7 | Merged, no conflicts |
| #191 PR 7 responsiveness and restore | c0829ec | 04dfed4 | Merged, no conflicts |

Checks on the integrated tree (04dfed4):
- Typecheck passed.
- Tests: 3046 passed, 44 skipped, 4 failed. The 4 failures are in `tests/pdfPageNotice.test.ts`. They fail only in
  this container and pass in CI.

## Phase 2, item 1: rollback compatibility of the persisted additions

Three persisted additions are in the candidate:
- `listName`: an optional field of the v13 backup envelope (PR 7).
- `clientWording`: an optional marker frozen in an approved version's inputs (PR 3).
- `heldSentences`: an optional field on a recommendation (PR 4). It is copied into the approved version with the record.

None of them changes `STORE_VERSION` (13) or needs a migration. The rehearsal
([evidence](../evidence/rc-rollback-2026-12-24/README.md)) ran three steps on fictional Okafor data. Step 1 saved the
data on the candidate. Step 2 read it with the previous deployment's source (`main` 17dc0ec, whose `src` is production's
7809724). Step 3 read the result on the candidate again.

**What the previous deployment does with data the candidate saved:**
1. **It loads the saved workspace unchanged.** Version 1's fingerprint still matches on the old code. Its stored record
   and the held sentences stay intact through an edit and a save there.
2. **It refuses to print any version the candidate approved.** The final-PDF route checks the version against the old
   strict schema first, and every version the candidate approves carries `clientWording`. The route answers "Not a valid
   approved version: … Unrecognized key". Nothing is changed or produced.
3. **It refuses to restore any backup the candidate wrote**, with or without a list name. The backup carries
   `clientWording` with its approved versions and `heldSentences` with Claude's records. Nothing is changed.
4. **It can't back up the workspace.** The old export allow-list drops the new fields, so version 1 no longer matches its
   fingerprint, and the export is refused: "Approved version 1's contents don't match its fingerprint … Nothing was
   exported or changed."
5. **It approves new versions as it always did.** Version 2 approved there has no wording marker and no held sentences,
   so its client PDF prints Claude's unmatched figures. That is the old deployment's own behaviour; the hold is
   PR 4's.

**Rolling forward (step 3) recovers everything:**
- Both versions pass the final-PDF route's check.
- Version 1 reprints exactly as in step 1, client PDF and advisor record.
- Version 2 reprints exactly as the previous deployment printed it.
- Both of step 1's backups restore, the named one with its list name.
- The workspace exports again and restores, with its list name.

Nothing strips a fingerprinted field or rewrites an approved record on either build.

### Recovery procedure if the candidate has to be rolled back

The previous deployment can't consume what the candidate saved. The data is never lost, though: the browser save stays
intact, and the candidate reads it again.

1. **Prefer a roll-forward fix.** Redeploy the candidate's commit, or a fix on top of it, instead of the previous
   deployment.
2. **If the previous deployment must run for a while:**
   - Tell advisors that versions approved on the candidate can't be printed or issued, and that the workspace can't be
     backed up there. Nothing is lost or changed. Every refusal says so and changes nothing.
   - Don't clear browser storage, and don't restore older backups over those workspaces.
   - A version approved during the rollback prints Claude's unmatched figures. Before approving, correct or remove any
     figure that Claude's draft flagged.
   - Keep the candidate's backup files. They restore after the roll-forward.
3. **Roll forward.** Deploy the candidate (or its fix). Every workspace, version, reprint and backup returns as in
   step 3. Versions approved during the rollback reprint as they were approved.

The production database is not involved: none of these fields is stored on the server, and the connector's tables are
unchanged.

## Phase 2, item 2: unsupported numerical claims (impact note, written before the fix)

**Defect, confirmed by reading the code (PR 4 at ad6233b, merged as 6529732):**
- A held sentence is matched only by exact text (`withoutHeld`, `stillHeld` in `src/engines/clientWording.ts`).
- Any change releases the claim into the client PDF: a full stop changed to an exclamation mark, an added comma, a double
  space, a line break, a case change, or a thousands separator removed.
- After an edit, the advisor record no longer lists Claude's original claim, because `stillHeld` filters it out.
- Rewording the sentence around the same unmatched figure also releases it. The figure itself wasn't corrected.

**The rule after the fix:**
- A held claim stays out of the client PDF until one of two things happens:
  - **A meaningful correction:** the advisor removes the unmatched figure or changes its value.
  - **A deliberate confirmation of its source:** the advisor confirms it from the held-sentence note.
- Punctuation, spacing, case, a currency symbol for its code ("$9,999" for "USD 9,999") and thousands separators are
  not corrections. Neither is rewording around the same figure.
- Codex review of #192: a currency code in any case ("usd 9999" for "USD 9999") and an amount written without its
  separators are read as the same figure too. Before this, an ungrouped amount with a lowercased code wasn't read as a
  figure, so it released the sentence. Only the hold reads text this way; the Copilot's figure check is unchanged.
  Tests: `tests/uiPolish/heldClaimEdits.test.ts`, written first and seen to fail.
- Holds are matched by the figure, in any sentence of the record's Claude-written text. Merging or splitting sentences
  doesn't release a figure.
- The advisor record always prints Claude's original sentence, with what happened to it:
  - left out of the client proposal;
  - corrected by the advisor;
  - source confirmed by the advisor.

**Impact (CONTRACT_IMPACT_CHECKLIST):**
- **Engine and ordering, desk and previews, readiness, alternatives, money semantics:** N/A. The hold is presentation
  only. No calculation, approval rule or readiness gate changes.
- **Store paths:** affected.
  - `Recommendation` gains two optional fields:
    - `heldFigures`: the unmatched figures as written, stamped with `heldSentences`;
    - `confirmedFigures`: the figures the advisor confirmed.
  - Confirmation goes through `upsertRecommendation`, as an edit does. It reaches the group's other legs that hold the
    same figure, as `groupReasonEdits` does.
  - A record without `heldFigures` (saved by PR 4 builds before this fix) reads the figures from its held sentences.
  - `STORE_VERSION` stays 13. No migration.
- **Backups:** affected. The strict v13 recommendation schema accepts both optional fields; export, restore and reload
  are tested through the real paths. Older backups are unchanged.
- **Approved versions:** the fields are frozen with the record, so the fingerprint covers them.
  - Versions approved before PR 3, with no wording marker, print as approved. Holds apply only with the marker, as
    before.
  - The candidate is unreleased, so no production version carries a hold.
  - Only a version approved on an unreleased PR 4 preview build, after an edit that kept the unmatched figure, would
    reprint differently: that sentence would now be left out of its client PDF. Previews hold fictional data only.
- **Copilot and connector:** affected. `withHeldSentences` also stamps `heldFigures`. Neither field is shared with Claude
  (tested).
- **Final-PDF route:** reads the version's frozen records, so it follows the same rule. No route change.
- **Rollback:** the same class as `heldSentences` (item 1). The previous deployment refuses them in backups and versions,
  and never strips them from the browser save.
- **Privacy and authority:** unchanged. Fictional data only; no new service, key or provider. The advisor alone
  confirms a source.

## Phase 2, item 3: the readiness-badge follow-up

PR 1's evidence noted that the top bar's pill read "Ready to approve version 3" while the next step said to share the
update with Claude first. PR 2 (8m) resolved it before integration:
- `readinessPillState` reads the same `shareFirst` fact as the next action and the Proposal screen.
- In that state the pill reads "Update to share with Claude" and opens the share step
  (`tests/uiPolish/oneNextActionPage.test.ts`, "8m: the top bar's pill follows the share-first rule").

The integrated journey found one case PR 2 did not cover:
- **Case:** after version 1, the advisor changed the client's time horizon.
- **Result:** the approved strategy then needed re-review (`allocation_current`, a Proposal-stage check). The next step
  said "Share the update with Claude, then approve version 2", but the pill read "Final PDF: 1 to resolve" and opened
  the readiness list. The pill and the next step disagreed, which was misleading.
- **Fix (RED tests first):** the pill now follows the next action's order:
  - Client and Portfolio checks come before the share-first rule.
  - Proposal checks come after it.
  - In the share-first state the pill reads "Update to share with Claude" and opens the share step.
  - Tests: `tests/uiPolish/oneNextActionPage.test.ts` (three new cases in the 8m pill block).
- **What stays the same:** only the pill's words and link change. Every readiness check still runs and still counts on
  Approve & present. Approval, the final PDF and the final-PDF route are unchanged.
- **Browser check:** the rerun journey shows the pill and the next step agree at status 12, on desktop and on phone.

## Phase 3: integrated acceptance

Evidence: [rc-journey-2026-12-24](../evidence/rc-journey-2026-12-24/README.md). Every run used fictional Okafor data, its
own `*.localhost` origin and its own disposable PostgreSQL database, with the scripted connector (`COPILOT_MODE=test`).
No real Claude call was made. The baseline is `main` 17dc0ec, whose `src` is identical to production's 7809724.

| Check | Candidate | Baseline (production code) |
|---|---|---|
| Statement import and guided discovery, desktop and phone | 3/3 each; 32 clicks, 12 required questions, no repeat visits | the same |
| Full journey, desktop | 54/54 checks, 81 clicks, 0 page errors | 42/42 checks, 88 clicks, 0 page errors |
| Full journey, phone | 54/54 checks, 81 clicks, 0 page errors | 42/42 checks, 88 clicks, 0 page errors |
| Landing, statement table, list-name backup, phone fit | 11/11 desktop, 11/11 phone | 6/11 desktop, 4/11 phone (the defects PR 6 and PR 7 fix) |
| Both domain configurations (connector) | 27/27 | not rerun (unchanged since #182) |
| Real-PostgreSQL suites (the CI job's 7 files) | 154/154 | not rerun |

The baseline has fewer checks because it lacks the behaviour that the candidate's extra checks test.

## Production release and rollback checklist

This release has no database migration, dependency change or new environment variable. The server's tables are
unchanged (`0001`–`0004`, as in production).

**Before the merge** (owner approval required):
1. The owner approves, naming the PR's reviewed head SHA.
2. Confirm CI is green on that head, the real-PostgreSQL job included, and the Codex review is complete.
3. In Vercel, note the current production deployment (7809724) as the rollback target.

**Merge and deploy:**
4. Merge pinned to the head: `gh pr merge N --merge --match-head-commit SHA`.
5. Wait for main's CI and for the Vercel production deployment to be Ready on the merge commit.

**Production checks** (fictional sample only):
6. Both domains serve the new deployment. Connector metadata at each domain names that domain. Plugin 0.1.2 still
   connects at `stratovell.vercel.app`.
7. On the landing page, an early tap on Try a sample proposal opens the sample.
8. On an existing workspace, version 1's fingerprint is unchanged and it reprints as before.
9. In a Claude draft with an unmatched figure, the figure is held from the client PDF and shown in the advisor record.
10. Record the release on the PR and its issue.

**Rollback:**
- Prefer a roll-forward fix.
- If the candidate must be withdrawn, use Vercel's instant rollback to the noted production deployment, then follow the
  recovery procedure above. No database step is needed.
- Don't clear browser storage, and keep candidate backups for the roll-forward.

## Traceability matrix

Every finding in [FINAL_UI_UX_POLISH_PLAN.md](FINAL_UI_UX_POLISH_PLAN.md), with where it was implemented, what tests it,
and its evidence. Tests are under `tests/uiPolish/` unless a path is given. Evidence is under `docs/evidence/`. Phase 3
re-checks each finding in the integrated browser journey.

| Finding | Implemented in (merge) | Tests | Evidence | Status |
|---|---|---|---|---|
| 8a One next action in review and approval (backlog 1) | PR 2 (63a6d10) | `oneNextActionPage` (8a), `oneNextAction` | `ui-polish-pr2-2026-12-24` | Done |
| 8b Returned, outdated, shared and revised drafts told apart | PR 1 (77bdd02) | `repeatProposalsHistory` (8b) | `ui-polish-pr1-2026-12-24` | Done |
| 8c One Prepare with Claude button per screen | PR 5 (6788282) | `preparationScreens` (8c) | `ui-polish-pr5-2026-12-24` | Done |
| 8d Simpler questionnaire guidance and progress | PR 5 (6788282) | `preparationScreens` (8d), `phoneFit` | `ui-polish-pr5-2026-12-24` | Done |
| 8e Draft-status wording; no empty agent trace | PR 4 (6529732) | `draftClaims` (8e) | `ui-polish-pr4-2026-12-24` | Done |
| 8f Client wording apart from advisor and AI wording (backlog 6, 7) | PR 3 (5ddc062) | `tests/pdf/clientWording.test.ts`, `tests/pdf/conciseClientPdf.test.ts` | `ui-polish-pr3-2026-12-24` | Done |
| 8g Unmatched claims in client proposals; trade funding vs planned withdrawal | PR 3 (wording), PR 4 (claims), release-candidate fix (859743c) | `tests/pdf/clientWording.test.ts`, `draftClaims` (8q and 8g), `heldClaimEdits` | `ui-polish-pr3-…`, `ui-polish-pr4-…`, `rc-rollback-2026-12-24` | Done; hardened here (Phase 2 item 2) |
| 8h Responsiveness, statement table, list names after restore (backlog 3, 4) | PR 7 (04dfed4) | `landingBeforeLoad`, `statementTableDensity`, `backupListName`, `phoneFit` | `ui-polish-pr7-2026-12-24`, `rc-rollback-2026-12-24` | Done |
| 8i Shorter LinkedIn demonstration (backlog 9) | Not in this release | None | None | Deferred: after the release, on the owner's instruction |
| 8j Prepare the next proposal after an issue | PR 1 (77bdd02) | `repeatProposalsHistory` (8j) | `ui-polish-pr1-2026-12-24` | Done |
| 8k Issued versions' recommendations read as history | PR 1 (77bdd02) | `repeatProposalsHistory` (8k) | `ui-polish-pr1-2026-12-24` | Done |
| 8l Approval dialog shows the preview's figures | PR 2 (63a6d10) | `oneNextAction` (8l), `oneNextActionPage` (8l) | `ui-polish-pr2-2026-12-24` | Done |
| 8m One next action and button per readiness message | PR 2 (63a6d10) | `oneNextAction` (8m), `oneNextActionPage` (8m) | `ui-polish-pr2-2026-12-24` | Done; the readiness-badge follow-up (Phase 2 item 3) was completed in integration: with a Proposal check open, the pill now follows the share-first step |
| 8n Shorter consent presentation | PR 6 (d3169d7) | `consentLists` | `ui-polish-pr6-2026-12-24` | Done |
| 8o Concentration instruction and retained securities in sync | PR 5 (6788282) | `keepRetainSync` | `ui-polish-pr5-2026-12-24` | Done |
| 8p The two connector entries explained | PR 6 (d3169d7) | `connectorEntries` | `ui-polish-pr6-2026-12-24` | Done |
| 8q Unsupported claims shown beside the claim, with what to do | PR 4 (6529732), release-candidate fix (859743c) | `draftClaims` (8q and 8g), `heldClaimEdits` | `ui-polish-pr4-2026-12-24` | Done |
| O1 A shared change after an approval names the share first | PR 1 (77bdd02), Codex fix via PR 4 | `repeatProposalsHistory` (O1), `shareFirstTakeUp` | `ui-polish-pr1-2026-12-24` | Done |
| O2 Leg amounts in group titles aren't flagged | PR 4 (6529732) | `draftClaims` (O2) | `ui-polish-pr4-2026-12-24` | Done |
| Backlog 2 Reject and reopen in fewer clicks | PR 2 (63a6d10) | `oneNextActionPage` (8a: Reject is one click) | `ui-polish-pr2-2026-12-24` | Done |
| Backlog 5 Workspaces live in one browser | Not in this release | None | None | A known product limit, not a defect. Backups are the way to move a workspace. |
| Persisted additions across rollback | Phase 2 item 1 | `rc-rollback-2026-12-24/scripts` | `rc-rollback-2026-12-24` | Verified |
