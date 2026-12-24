# UI polish PR 5: questionnaire and proposal preparation

Status: design and contract impact note, written before the first code change. Plan:
[FINAL_UI_UX_POLISH_PLAN.md](FINAL_UI_UX_POLISH_PLAN.md), PR 5 (items 8c, 8d and 8o). Backlog source:
[POST_MIGRATION_BACKLOG.md](POST_MIGRATION_BACKLOG.md).

Branch `feat/ui-pr5-preparation` from `feat/final-ui-ux-polish` (d833ed4). PRs 1 to 4 leave the files changed here
alone, apart from small edits to `readinessTasks.ts` and `shareChecks.ts`.

## What the advisor saw before

The fictional Okafor household was imported from its two synthetic statements on the d833ed4 build, using an isolated
`*.localhost` origin. No answer had been reviewed yet.

- **Client goals (onboarding).** **Prepare a preliminary draft with Claude** appears twice, in the status bar above
  the questionnaire and again below it. Both come from the same `next` element. Once discovery is complete and the
  guided view ends on its summary, the page offers **Prepare proposal with Claude** three times: in the status bar, in
  the summary, and below the questionnaire.
- **Client objectives.** The status bar and the guided summary both offer **Continue to Proposal**. A second copy of
  the next action sits at the page's end, below the private notes.
- **Proposal.** The first choices offer **Prepare with Claude**. The **Still to resolve** list under Approve repeats it
  as a link to the same screen's Prepare step ("Prepare the recommendations with Claude, or write your own").
- **The questionnaire's progress.**
  - The card header shows "0 of 12 required questions complete" with a bar.
  - The outstanding list heading repeats the count: "12 required questions outstanding".
  - The guided step repeats it a third time: "12 required questions left · Goals".
  - Each section header shows its own "0 of 4 required complete".
- **The questionnaire's guidance.** None of it says what to do in the section the advisor is working in:
  - a sentence next to the bulk review button ("Dates your review of each answer that is ready.");
  - a sentence on every optional group ("Recommended and optional. Worth discussing; these never block progress.");
  - an empty row holding only **Review section**.
- **8o (23 Dec acceptance).** Microsoft was already recorded as Reduce gradually under Concentrated positions. The
  advisor then added Microsoft to Securities to retain, but the concentration instruction still read Reduce gradually.
  The share carried both instructions until the advisor changed Microsoft to Keep in the second place.
  - Today the link runs one way only: Keep under Concentrated positions adds the position to Securities to retain
    (`recordAnswer`, `clientDiscovery.ts`).
  - Nothing runs the other way, and nothing removes a position from the list when Keep is changed.

## Decisions

### 8c: one Prepare action per screen

1. Client goals and Client objectives keep their status bar and drop the copy of the next action at the page's end.
   The status bar is each page's one place for its next action. The questionnaire's own **Finish required questions**
   switch stays.
2. `DiscoveryNextAction` adds no continue link of its own while the guided summary is on screen: that is, when
   discovery is complete and the view is guided. The summary's own button is the stage's primary action at that point.
   Nothing else changes: while required questions are open, the drafting link stays in the status bar.
3. On the Proposal screen, a **Still to resolve** item whose link leads to the same screen's Prepare step is shown as
   text, not as a link. The first choices (or the Prepare step itself) are on the same screen. Readiness items,
   their count and their text are unchanged everywhere else, including the header and the Deliver stage.

### 8d: one progress indicator, one line of guidance per section

1. The card header's count and bar are the questionnaire's one progress indicator, in both views.
   - The outstanding list's heading becomes **Still needed**, without a number.
   - The guided step's position line names the section only (for example "Goals"); the "N left" count goes.
   - Each section header keeps its one status ("1 of 4 required complete · 2 to review", "Complete" or "Nothing
     required"). That is the section's progress, not a second count of the whole questionnaire.
2. Each open section starts with one line of guidance, on the same row as **Review section**, from
   `sectionGuidance(section)` in `discoveryGuidance.ts`, worked out from the section's state:
   - Nothing required: "Nothing here is required. Record what the client tells you."
   - Required answers still to record: "Record the client's answer to each required question, then review it."
   - Answers waiting for review, none still to record: "Check each answer, then review the section."
   - Complete: "Complete. Any questions below are optional."
3. The optional group keeps a short label (**Recommended and optional**) without its sentence. The bulk review's
   sentence becomes a screen-reader description of the button only. The **How this works** disclosure is unchanged.

### 8o: Keep and Securities to retain are one fact

1. **One matching rule.** A Securities to retain entry names a concentrated position when, trimmed and ignoring case,
   it equals the position's key (the identifier, else the name) or its label (the holding's name). This is the
   comparison `namedIn` makes in the allocation engine. There is no partial or fuzzy match: "Microsoft" doesn't name
   "Microsoft Corporation".
2. **Writing Concentrated positions** (existing direction, extended). A position set to Keep is added to Securities to
   retain if no entry names it (as today). A position changed from Keep to another intent has every entry naming it
   removed. The list is written only when it changes.
3. **Writing Securities to retain** (new direction).
   - Every recorded concentration position that an entry names becomes Keep.
   - Every Keep position that no entry names any more becomes Undecided. The client's earlier intent isn't known, so
     no reduction is invented. The advisor then confirms the position (see 5).
   - With the portfolio's concentration facts (`recordAnswer`'s new optional `facts` argument, which the store passes),
     a concentrated position with no recorded intent that an entry names is added as Keep. A Concentrated positions
     answer that wasn't discussed yet is recorded the same way. The existing direction already records Securities to
     retain when it wasn't discussed.
   - An answer recorded as Unknown or Declined is left alone: it holds no intent.
   - The answer is written only when it changes.
4. **One write.** The mirrored answer is written in the same `recordAnswer` call, with the same timestamp. It goes
   through the internal writer, so the two directions can't call each other again.
5. **Reviews stay strict.** The mirrored answer's review, if it had one, becomes stale, because its value changed. A
   review only ever covers an answer as shown to the advisor, and the share sends reviewed answers only, so a
   half-reviewed pair can't travel: the stale side is withheld.
   - `staleReason` explains the change on both sides when the two answers changed in the same write: "Changed
     together with Concentrated positions: Keep for Microsoft Corporation is recorded in both. Check the list, then
     confirm it again."
   - If no Keep is recorded on either side: "Changed together with Securities to retain. Check the positions, then
     confirm them again."
   - Answer hashes and every existing review are unchanged.
6. **Older data.** A workspace or backup recorded before this PR may already hold the conflict, for example Microsoft
   retained but Reduce gradually. It restores unchanged.
   - A new required share check, `keep_conflict`, reports it before sharing, but only when both answers are reviewed
     and so would travel together: "Microsoft Corporation is in Securities to retain, but Concentrated positions
     records Reduce gradually." The reverse (Keep, but not in the list) is reported the same way.
   - Its resolutions are **Keep it** (records Keep, which adds it to the list) and **Don't retain it** (removes it from
     the list, which leaves the reduction as recorded, or turns a Keep with no entry into Undecided). Both go through
     the sync above.
   - The brief's conflicts and the approval gate don't change.
7. **Not changed.**
   - The allocation engine still reads Securities to retain only.
   - The `retain_conflict` check (reduce concentration while retaining) still works as before. Its **Keep none of
     them** now also moves Keep positions to Undecided, through rule 3.

## Contract impact note (CONTRACT_IMPACT_CHECKLIST.md)

| Area | Impact |
|---|---|
| Engine and ordering | **N/A.** No calculation changes. The allocation engine reads Securities to retain as before. Only the advisor's own edits change it, through the questionnaire, Claude's question card and the share-check resolutions. |
| Desk and previews | **N/A.** |
| Store paths | **Affected:** `setDiscoveryAnswer` and `answerReviewed` pass the portfolio's concentration facts to `recordAnswer`. These are the facts `recordDiscoveryReview` already computes. A recorded answer can now also change the linked answer, in the same write. `displayedClient` (the questionnaire's fingerprints of pending edits) passes the same facts, so a fingerprint still matches what the store would record. `answerReviewed` reviews only the question asked, as before. **Evidence:** engine tests in both directions (add, change, remove, a position with no intent, a question not discussed, Unknown left alone, no write when nothing changes); store tests through `setDiscoveryAnswer` and `answerReviewed`; existing fingerprint tests. |
| Readiness | **N/A** for readiness and the final-PDF route. The required set, review rule and brief gate are unchanged. **Affected** for sharing: there is a new required share check, `keep_conflict`. **Evidence:** share-check tests with a legacy conflicting workspace, both resolutions, and no check while one side is unreviewed. |
| Copilot | **Affected (values only):** the share projection is unchanged. It now receives one consistent instruction, because the two answers can no longer disagree after an edit, and a stale side is withheld as before. **Evidence:** a unit test on the projection: Microsoft added to Securities to retain, both reviewed; the projected share has Microsoft in the list and Keep in the concentrations. |
| Backups | **N/A to the schema:** no new field, still v13, STORE_VERSION 13, no migration. **Evidence:** a backup made before this change with a conflicting pair restores with the same answers, hashes and review statuses. The sync runs only on a new write. |
| Transitions | **N/A.** No references between records. |
| Alternatives | **N/A.** |
| Money semantics | **N/A.** |
| Privacy and authority | **N/A.** Synthetic data only. There is no new service, key, provider or model call. The advisor remains the only author of answers: every mirrored change comes from the advisor's own edit to the other view. |
| Frozen versions | **N/A.** Approved versions keep their frozen brief. |

**Rollback.** Reverting leaves answers recorded under this PR valid, because the stored shape is the same. Older code
would simply stop mirroring.

## Acceptance

- Each screen shows at most one **Prepare … with Claude** action. The browser count covers the goals page before and
  after discovery (full view and guided summary), Client objectives and Proposal, on desktop and on mobile.
- The questionnaire shows one count of the whole questionnaire, and each section shows one line of guidance (UI
  render tests).
- Marking Microsoft as Keep in either place updates the other. The next share's projection carries one consistent
  instruction (unit test on the share projection).
- Existing discovery and retained-security tests pass. Only the wording asserted for the removed counts changes.
- Backups made before this PR restore with the same answers.

## Results

Evidence: [docs/evidence/ui-polish-pr5-2026-12-24](../evidence/ui-polish-pr5-2026-12-24/README.md).

- **8c.** Once discovery is complete, every screen offers one Prepare or Continue action, on desktop and phone. That
  covers Client goals (guided summary and full view), Client objectives (both views) and Proposal. While discovery is
  open, Client goals shows Prepare once instead of twice. Proposal's Still to resolve names the Prepare step without
  linking back to it.
- **8d.** The card header's count is the questionnaire's only overall count. Each section (A to E) opens with one line
  of guidance. The optional group is labelled **Recommended and optional**, and the review help is for screen readers
  only.
- **8o.** Both directions pass in the browser on desktop and phone (Microsoft, five steps). They also pass in
  `tests/uiPolish/keepRetainSync.test.ts` (15 tests). Those tests cover:
  - the store passing the statement facts;
  - the share projection carrying one instruction;
  - `keep_conflict` on older data, with both resolutions;
  - a backup round trip.
- **Checks.**
  - `npm run typecheck` passed.
  - `TZ=UTC npx vitest run`: 2923 passed, 44 skipped, and 4 failed. The 4 failures are the `tests/pdfPageNotice.test.ts`
    real-Chromium cases, which fail only in this container and pass in CI.
  - `TZ=UTC npm run eval`: 2 passed. `npm run build` passed.
- **Existing tests changed.** Five assertions in `discoveryGuidanceUi`, one in `discoveryScreens` and one in
  `clientObjectivesEmptyRecommendations` changed. Each change follows the removed count, sentence or page-end copy. No
  other suite changed.
- **Ruling.** I dropped a guard I had planned on `keep_conflict` for an Unknown Securities to retain answer.
  `securitiesToRetain` has no Unknown or Declined state (`states: []`), so the guard could never run.
- **Noticed, left for later.**
  - **"Finish required questions" appears twice while discovery is open.** It is the status bar's primary action and
    one side of the questionnaire's view switch, as decided in the earlier discovery work. This PR doesn't change it.
  - **The Proposal screen repeats the brief's count.** "0 of 12 required discovery questions complete" appears in
    Client brief for analysis and again in Analysis inputs. This PR's 8d covers the questionnaire only.
  - **The view switch is clipped on the phone.** On a 390 px phone, "View full questionnaire" runs past the card's
    right edge. This belongs to PR 7 (responsiveness).
