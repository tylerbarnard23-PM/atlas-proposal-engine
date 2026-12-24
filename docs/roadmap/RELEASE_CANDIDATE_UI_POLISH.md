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

The integrated journey checks it again in the browser. No readiness or approval safeguard changes.
