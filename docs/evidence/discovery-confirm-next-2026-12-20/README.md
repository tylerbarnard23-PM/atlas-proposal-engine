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
| New `tests/discoveryConfirmNext.test.ts` | 20 of 20 passed. Before the implementation, 18 of them failed ([logs/red-unit.log](logs/red-unit.log)). |

- CI repeats these checks on the pull request.
- The two private-PDF tests are among the skipped tests, as before.
