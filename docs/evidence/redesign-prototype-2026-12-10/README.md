# Redesign prototype evidence, 10 December 2026

All data is fictional (the Okafor household; firm "Northfield Wealth Partners"). Claude is simulated in the prototype. No Claude call was made.

- `before/`: the current app on the local connector build. These are Video 2 scout frames covering onboarding, objectives, Stratovell AI, consent, recommendations, allocation desk and proposal builder.
- `after/`: the `/prototype` journey, captured by `walk.cjs` at 1440×900 on an isolated `proto.localhost` origin. Refreshed for revision 3 from a production build (`next build` and `next start`).
- `walk.txt` (desktop) and `walk-phone.txt` (iPhone 13, `PHONE=1`): cumulative clicks and inputs, plus screens, per step for the 18 Okafor steps. Each run totals 35 clicks and inputs, 7 screen transitions and 0 page errors.
- `states/` and `states.txt`: failure, recovery and phone checks, captured by `states.cjs`. There are 14 PASS lines and 0 page errors. They cover:
  - extraction failure and retry
  - share failure and retry
  - expired connection
  - returning advisor
  - today's trade limit
  - unfunded edit
  - generation failure
  - walkthrough mode
  - storage isolation
  - phone width
- `share-repro/`: the attempt to reproduce the "Share the update" failure against a local connector build with a scripted MCP test client (fictional data). Four variants: recorded click, focus before the press, focus during the press, manual press.

  Each `log.txt` shows exactly one `{"action":"update"}` request, the server's `200 {"updated":true}`, and `brief changed on MCP true`. In `run-focus-during`, the final "FAILED elementFromPoint" line is a script artifact: the button had already disappeared after the update succeeded.

  Authorization codes are redacted.

  **Classification: unreproduced.** None of the four variants failed. The runs show that the server path works for a single update. They do not show what failed in the original recording. The design spec (§6) lists the plausible failure points. It also specifies how the implementation tells apart a submitted update, the server's acknowledgment, Claude's retrieval and a returned decision, and how retries are protected against duplicates.

## Revision 2 (independent review of a5b4615)

`revision/` holds the review cases, run before and after the revision. All data is fictional. Claude is simulated.

- `before-a5b4615/`: `before.cjs` replays the reviewed cases on the prototype at a5b4615 (desktop). `results.txt` records:
  - **Finding 1:** after the answer is shared, the card still says "Additional information required" and the next action is still "Answer Claude's question".
  - **Finding 2:** keeping Apple, NVIDIA and Microsoft while reducing concentration is a goal, Share stays enabled. The invalid brief is sent and Claude refuses it with the engine's conflict text.
  - **Finding 3:** after version 1 is approved, the withdrawal changes from 15,000 to 150,000. The proposal still shows "Ready to deliver" and the next action is "Generate the client proposal", while one requirement is open.
- `desktop/` and `phone/`: `revision.cjs` runs each finding through the revised prototype on a production build. Results: 36 PASS on desktop at 1440×900 and 32 PASS on an iPhone 13 (the phone omits the desktop-only status pill checks). Neither run had page errors.
  - **Finding 1:** the question card becomes "Answer shared". The status reads Awaiting Claude, the next action is Continue in Claude, and the timeline shows the update saved. There is exactly one Continue in Claude button.
  - **Finding 2:** the conflict is explained in plain English and Share stays disabled. The three picks are preserved. Either resolution works, and the proposal that comes back keeps the three positions.
  - **Finding 3:** the proposal changes to "Changed since approval". It is never shown as delivered, and approving version 2 is blocked until the change is reviewed. Reprinting version 1 shows it exactly as approved (15,000 USD). Claude's revised 76 / 18 / 6 proposal is approved as version 2 and delivered, and version 1 stays listed.
  - **Finding 4:** Claude asks for the withdrawal currency after the share. The answer is written to the client record (the same value appears on Goals and risk) and is shared without being entered twice.
  - **Finding 5:** a share whose confirmation was lost is explained. Sharing again is confirmed as the same update, and the timeline says it wasn't saved twice.
- `revision.cjs` and `before.cjs`: the scripts. Run them with `BASE=http://proto.localhost:3977 node revision.cjs <out> [phone]`.
- Unit regressions for each finding are in `tests/prototype-workflow.test.ts`.

## Revision 3 (independent review of 21a2787)

`revision3/` holds the review cases, run on 21a2787 and on the fix. All data is fictional. Claude is simulated, and no Claude call was made.

- `vitest-on-21a2787.txt`: `tests/prototype-revision3.test.ts` run against unmodified 21a2787. 10 tests fail and 1 passes. The pass is "an accidental second confirmation isn't saved again": on 21a2787 a confirmation was never saved at all, so that check holds trivially there.
- `before-21a2787/desktop/`: `revision3.cjs` on a 21a2787 production build, 1440×900. 5 PASS, 23 FAIL. The failures show each reported defect:
  - **1. Edit while sending:** the card says "Answer shared" while it holds the Apple, NVIDIA and Microsoft picks made during the slow share.
  - **2. Confirming USD 15,000:** the confirmation doesn't advance.
  - **3. EUR then USD:** USD is shown under "Answer shared".
  - **4. After version 1:** sharing the $150,000 change gives two Continue in Claude buttons. The incomplete-change review case is new in revision 3, so on 21a2787 that check reads "no review case for it". The defect itself (no field, and a share that silently does nothing) is shown by the unit test "an incomplete changed brief names what is missing and points to its field".
  - **5. Delivery preview:** Advisor record opens the client tab, not the advisor record. After version 2, version 1's reprinted record reads "Claude: 3 updates shared", so a later update changed an approved record.
  - **6. Question about the change:** Claude asks about a change after version 1. The proposal stage never shows the question, the next step stays "Review what changed", and no action continues (`08-r6-question-about-change.png`, `09-r6-path-failed.png`).
- `before-21a2787/phone/`: on an iPhone 13 the run stops at the first case. The conflict choice "Keep Apple, NVIDIA and Microsoft; stop reducing concentration" doesn't wrap, and the page scrolls sideways (`01-conflict-choice-overflows.png`). This run found it, and revision 3 fixes it.
- `desktop/` and `phone/`: `revision3.cjs` on the fix. 34 PASS on desktop and 34 PASS on the iPhone 13, with no sideways scroll at any screenshot and no page errors.
- `rerun-revision2/`: the revision 2 checks (`revision/revision.cjs`) rerun on the fix. 36 PASS on desktop and 32 PASS on phone, the same as revision 2.
- `walk.txt`, `walk-phone.txt`, `states.txt`, `after/` and `states/` are refreshed from the fix. The walk is still 35 clicks and inputs and 7 screens on desktop and phone. `states.txt` has 14 PASS and 0 page errors.
- Unit regressions for each finding are in `tests/prototype-revision3.test.ts`, 11 tests.
- Run the browser checks with `BASE=http://proto.localhost:3977 node revision3.cjs <out> [phone]`.
