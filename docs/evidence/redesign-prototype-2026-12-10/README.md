# Redesign prototype evidence, 10 December 2026

All data is fictional (the Okafor household; firm "Northfield Wealth Partners"). Claude is simulated in the prototype. No Claude call was made.

- `before/`: the current app on the local connector build. These are Video 2 scout frames covering onboarding, objectives, Stratovell AI, consent, recommendations, allocation desk and proposal builder.
- `after/`: the `/prototype` journey, captured by `walk.cjs` at 1440×900 on an isolated `proto.localhost` origin. Refreshed for revision 2 from a production build (`next build` and `next start`).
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
