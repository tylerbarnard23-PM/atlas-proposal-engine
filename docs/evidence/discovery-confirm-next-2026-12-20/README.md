# Discovery: Confirm & next (20 December 2026)

Evidence for the questionnaire correction described in
[the design](../../superpowers/specs/2026-12-20-discovery-confirm-next-design.md) and
[the contract impact note](../../roadmap/DISCOVERY_GUIDANCE.md#confirm--next-20-dec-contract-impact-note-written-before-the-first-code-change).

## How it was measured

- The fictional Okafor household, imported from two synthetic statements ([statements/](statements/)) through
  the normal onboarding screen. No answers were reviewed before the run, and nothing was written to the store by
  script: every answer, review and navigation was a click or a keystroke in Chromium.
- **Before:** `main` at `d47b971`, using [scripts/repro.cjs](scripts/repro.cjs).
- **After:** this branch, using [scripts/after.cjs](scripts/after.cjs).
- Each run used its own `*.localhost` origin. Desktop was 1440×900; phone was 390×844.
- The same five answers were typed in both runs:
  - objectives;
  - the three behaviour fields;
  - one Keep on a concentrated position.
- **What was counted:**
  - **Clicks:** every click and tap.
  - **Primary:** presses of the guided step's main button.
  - **Reviews:** answers whose review date was written.
  - **Repeat visits:** questions the guided step showed more than once.

## Before and after

| Run | Clicks | Primary presses | Reviews | Repeat visits | Checks |
| --- | ---: | ---: | ---: | ---: | --- |
| Before: advisor presses only the main button | 55 | 24 | 12 | **12** (every question shown twice) | — |
| Before: advisor marks each answer reviewed, then presses Save & next | 43 | 12 | 12 | 0 | — |
| Before: probes D1–D7 | 60 | 25 | 13 | 0 | 8 of 8 defects reproduced |
| **After: fresh completion** | **32** | **12** | **12** | **0** | 3 of 3 passed |
| **After: interrupted and resumed** | **32** | **12** | **12** | **0** | 5 of 5 passed |
| **After: probes and edits to reviewed answers** | 45 | 19 | 17 | 0 | 12 of 12 passed |

- Desktop and phone gave identical counts in every run. The per-run JSON is in [results/](results/).
- There were no console errors in any run.
- **Fresh completion:** one press of **Confirm & next** per required question (12 in total), and no separate Mark
  reviewed control. That is 23 fewer clicks than an advisor who used only the main button before (−42%), and 11
  fewer than the most diligent path before (−26%).
- **Probes and edits:** these runs include deliberate wrong turns and later edits, which explains the extra
  presses and reviews:
  - Confirm pressed on an empty and on an incomplete question;
  - Keep chosen after Securities to retain was reviewed;
  - a supporting risk answer changed after the assessment was reviewed;
  - one answer edited from the summary.

## Defects reproduced on `main`, and what happens now

| Id | On `main` (before) | On this branch (after) |
| --- | --- | --- |
| D1a | Save & next moved past an unanswered question. | The step stays on the question, says "Not confirmed yet. Not discussed yet." and focuses the field. |
| D1b | Save & next moved past an answered question that was not reviewed, so every question came round twice. | Confirm & next records the review of the exact answer shown and moves on. |
| D1c | On the last question, Save & next wrapped back to an earlier open question. | Confirm & next goes to the next open question. There is no wrap-around while work remains. |
| D2 | Save & finish was offered while questions were still open, and left the advisor on one. | Confirm & finish appears only when this confirmation completes required discovery. It ends on the client summary. |
| D3 | Mark reviewed was accepted while required behaviour fields were missing. | The review is refused and nothing is stored. The missing fields are named and the first one is focused. |
| D4 | Choosing Keep for a concentrated position reopened Securities to retain, with no explanation. | The order already puts Concentrated positions first. If it reopens, the step says: "Updated when you chose Keep for Apple Inc. in Concentrated positions. Check the list, then confirm it again." |
| D5 | Editing a supporting answer reopened the risk assessment, with no explanation. | The step says: "Willingness to accept losses changed after your review, and your assessment rests on it. Check the assessment, then confirm it again." |
| D6 | Individual, section and bulk reviews could each accept a different set of answers. | All three use one rule, `reviewCompletes`, in the engine. Mark reviewed is disabled with "Not yet: …". |
| D7 | Reload kept the question, but focus landed on a Mark reviewed control the guided step no longer needed. | Reload keeps the question, the text being typed and the progress. Focus lands on Confirm & next or on the missing field. |

## Screenshots

- **Before** (`shots/before-*`):
  - the start of each run;
  - the questionnaire where each run ended;
  - Mark reviewed accepted on an incomplete answer;
  - an open question after Save & finish;
  - Keep reopening Securities to retain;
  - the reopened risk assessment.
- **After** (`shots/final-*`, taken from the final build of this branch):
  - the guided start;
  - "Not confirmed yet" on an unanswered question and on an incomplete one;
  - the full questionnaire applying the same rule;
  - both explanations for a reopened answer;
  - the state after reloading;
  - the final client summary with Continue to Proposal.

## Checks (local, this branch, final build)

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed. |
| `TZ=UTC npx vitest run` | 2688 passed, 28 skipped, 4 failed. The 4 failures are the known sandbox-only `tests/pdfPageNotice.test.ts` cases (pdf.js fonts), which pass in CI. |
| `TZ=UTC npm run eval` | 2 of 2 passed. |
| `npm run build` | Passed. |
| New `tests/discoveryConfirmNext.test.ts` | 20 of 20 passed. Before the implementation, 18 of them failed ([checks/red-unit.txt](checks/red-unit.txt)). |

- CI repeats these checks on the pull request.
- The two private-PDF tests are among the skipped tests, as before.

## 21 December: confirming what was displayed (Codex P2 on #178)

**Finding.** Confirm & next blurred the field first. The list commit that blur triggers is a store action, so it adopted any save another tab had made, and the expected fingerprint was then taken from that adopted state. A review could therefore date an answer the advisor never saw. Mark reviewed, Review section and Review all ready answers reviewed the adopted state in the same way.

**Fix** (impact note in [DISCOVERY_GUIDANCE.md](../../roadmap/DISCOVERY_GUIDANCE.md), committed first):

- Each review control captures the displayed answer when it is pressed (on pointerdown, before focus moves), together with the advisor's own list still being typed (applied with the store's `recordAnswer`).
- The store reviews an answer only while its fingerprint still equals that one, and reports any answer that changed.
- The message names what changed and says to check it, then confirm or review again. For example: "the clarification", "the answer", or "Willingness to accept losses … and your assessment rests on it".
- An ordinary pending list edit is still confirmed on the first press.
- Share the update's fix (no fingerprints) still reviews every answer on file.
- `answerHash`, the review shape, the one review rule and STORE_VERSION 13 are unchanged.

**Failing first:**

- [checks/a5-red-unit.txt](checks/a5-red-unit.txt): `tests/discoveryDisplayedFingerprint.test.ts` had 11 of 12 tests failing on the pre-fix code. Individual, section and bulk review dated the other tab's change.
- The same two-tab browser probe was run on the pre-fix build `40d33fd` (desktop). Five checks failed: guided, individual, section, bulk and risk dependency. See [checks/a5-twotab.txt](checks/a5-twotab.txt) and [results/result-before-twotab-desktop.json](results/result-before-twotab-desktop.json). In that run Confirm & next dated the review of a clarification it never displayed; see `shots/before-twotab-desktop-01-guided-changed.png`.

**After** (local build of this branch, `COPILOT_MODE=test`, isolated `*.localhost` origins, fictional Okafor statements):

| Run | Desktop | Phone |
| --- | --- | --- |
| Fresh (clicks / primary / reviews / repeat visits / checks) | 32 / 12 / 12 / 0 / 3 of 3 | 32 / 12 / 12 / 0 / 3 of 3 |
| Resume | 32 / 12 / 12 / 0 / 5 of 5 | 32 / 12 / 12 / 0 / 5 of 5 |
| Probes | 45 / 19 / 17 / 0 / 12 of 12 | 45 / 19 / 17 / 0 / 12 of 12 |
| Two tabs ([scripts/twotab.cjs](scripts/twotab.cjs)) | 11 of 11 | 11 of 11 |

- The normal journeys are identical to 20 December.
- In the two-tab probe, tab A saves while tab B's button is held down. Each case is then confirmed with one more press:
  1. Confirm & next with a list still being typed, while A changes the clarification. Nothing is reviewed, B's list is kept and the clarification is named.
  2. Mark reviewed: not reviewed.
  3. Review section: not reviewed.
  4. Review all ready answers: not reviewed.
  5. Mark reviewed on the overall assessment while A changes the willingness rationale it rests on: not reviewed, and the message names that answer.
- Screenshots are `shots/a5-twotab-*`.

**Checks** (local, final build):

| Check | Result |
| --- | --- |
| Typecheck | Passed. |
| Full tests | 2700 passed, 28 skipped, 4 failed. The 4 failures are the same sandbox-only `pdfPageNotice` cases noted above. |
| Eval | 2 of 2 passed. |
| Build | Passed. |

The summary is in [checks/a5-tests-summary.txt](checks/a5-tests-summary.txt).

### Follow-up: the bulk control and the advisor's own list edit (Codex P2 on bbdc0f9)

**Finding.** "Review all ready answers reviewed" is rendered by the questionnaire itself, but the pending-edits registry was mounted inside it. The bulk control therefore could not see a list the advisor was still typing. It took the saved list as the displayed one, then reported that the answer had "changed in another tab", which was false, and did not review it.

**Fix.** The registry now wraps the whole questionnaire (`DiscoveryQuestionnaire.tsx`), so the bulk, section and individual controls all read the same pending edits. Nothing else changed.

**Failing first.** Probe case 6 was added to [scripts/twotab.cjs](scripts/twotab.cjs). It uses one tab: type a further ticker into the retained-securities list, then press Review all ready answers reviewed. On the build of `bbdc0f9` it failed with the false message; see [results/result-red6-twotab-desktop.json](results/result-red6-twotab-desktop.json) and `shots/red6-twotab-desktop-06-bulk-own-pending-edit.png`.

**After** (fresh build of this commit, same setup as above):

| Run | Desktop | Phone |
| --- | --- | --- |
| Two tabs, cases 1 to 6 | 12 of 12 | 12 of 12 |
| Fresh (clicks / primary / reviews / repeat visits / checks) | 32 / 12 / 12 / 0 / 3 of 3 | 32 / 12 / 12 / 0 / 3 of 3 |
| Resume | 32 / 12 / 12 / 0 / 5 of 5 | 32 / 12 / 12 / 0 / 5 of 5 |
| Probes | 45 / 19 / 17 / 0 / 12 of 12 | 45 / 19 / 17 / 0 / 12 of 12 |

- Case 6 now reviews the list as typed on the first press, with no message.
- Cases 1 to 5 still refuse to review another tab's change and say what to check.
- All logs are in [checks/a6-twotab.txt](checks/a6-twotab.txt), with results in `results/result-a6-*.json`.

**Checks** (local):

| Check | Result |
| --- | --- |
| Typecheck | Passed. |
| Discovery suites | 148 passed. |
| Full tests | 2700 passed, 28 skipped, 4 failed. The 4 failures are the same sandbox-only `pdfPageNotice` cases. |
| Eval | 2 of 2 passed. |
| Build | Passed. |

The summaries are `checks/a6-*.txt`.

### Follow-up: editing an answer that was already reviewed (Codex P2 on 2f2f5c9)

**Finding.** Review section and Review all ready answers chose which answers to review from the saved statuses. Suppose the advisor was editing a list that was already reviewed, and another answer was ready. The press then covered only the other answer. Committing the edit also added an outstanding item above the button, which moved it from under the pointer, so the click itself could be lost. In addition, an earlier "changed in another tab" message reappeared when the advisor later edited that answer themselves.

**Fix** (UI only; no store, hash or review-rule change):

- **Which answers to review.** Each review control now chooses them from the displayed answers, with the advisor's own edits applied (`useShownOnPress` passes the displayed client to `reviewable`).
- **Keeping the click.** A mouse press keeps focus in the field until the click (`preventDefault` on mousedown). The click handler then commits the edit (`commitFieldEdit`) before reviewing, so nothing moves between press and release. Keyboard presses are unchanged.
- **Stale messages.** A "changed in another tab" message is cleared once every answer it names is reviewed (`useChangedMessage`), so it cannot reappear later.

**Failing first.** Probe cases 7 and 8 were added to [scripts/twotab.cjs](scripts/twotab.cjs). On the build of `2f2f5c9`, three checks failed:

- the earlier message reappeared;
- bulk review reviewed nothing;
- section review reviewed only Tax sensitivity and left the edited list unreviewed.

See [results/result-red78-twotab-desktop.json](results/result-red78-twotab-desktop.json) and `shots/red78-twotab-desktop-07-*` and `shots/red78-twotab-desktop-08-*`.

**After** (fresh build of this commit):

| Run | Desktop | Phone |
| --- | --- | --- |
| Two tabs, cases 1 to 8 | 15 of 15 | 15 of 15 |
| Fresh (clicks / primary / reviews / repeat visits / checks) | 32 / 12 / 12 / 0 / 3 of 3 | 32 / 12 / 12 / 0 / 3 of 3 |
| Resume | 32 / 12 / 12 / 0 / 5 of 5 | 32 / 12 / 12 / 0 / 5 of 5 |
| Probes | 45 / 19 / 17 / 0 / 12 of 12 | 45 / 19 / 17 / 0 / 12 of 12 |

- Cases 7 and 8 review the edited list and the other ready answer on one press, with no message.
- Cases 1 to 5 still refuse another tab's change and say what to check.
- Logs are in [checks/a7-twotab.txt](checks/a7-twotab.txt).

**Checks** (local):

| Check | Result |
| --- | --- |
| Typecheck | Passed. |
| Discovery suites | 148 passed. |
| Full tests | 2700 passed, 28 skipped, 4 failed. The 4 failures are the same sandbox-only `pdfPageNotice` cases. |
| Eval | 2 of 2 passed. |
| Build | Passed. |
