# Redesign prototype evidence, 10 December 2026

All data is fictional (the Okafor household; firm "Northfield Wealth Partners"). Claude is simulated in the prototype. No Claude call was made.

- `before/`: the current app on the local connector build. These are Video 2 scout frames covering onboarding, objectives, Stratovell AI, consent, recommendations, allocation desk and proposal builder.
- `after/`: the `/prototype` journey, captured by `walk.cjs` at 1440×900 on an isolated `proto.localhost` origin.
- `walk.txt`: cumulative clicks and inputs, plus screens, per step for the 18 Okafor steps. Total: 35 clicks and inputs, 7 screen transitions, 0 page errors.
- `states/`: failure, recovery and phone checks, captured by `states.cjs`. `results.txt` has 14 PASS lines and 0 page errors. It covers:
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
- `share-repro/`: the "Share the update" reproduction against a local connector build with a scripted MCP test client (fictional data). Four variants: recorded click, focus before the press, focus during the press, manual press.

  Each `log.txt` shows exactly one `{"action":"update"}` request, the server's `200 {"updated":true}`, and `brief changed on MCP true`. In `run-focus-during`, the final "FAILED elementFromPoint" line is a script artifact: the button had already disappeared after the update succeeded.

  Authorization codes are redacted.
