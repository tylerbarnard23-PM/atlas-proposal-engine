# Unified Proposal stage evidence (Task 7), 13 Dec 2026

These are browser checks of the fictional Okafor household. They run on a production build (`next start`) with the real connector, the labelled scripted test client ("Fictional MCP test client (test client)", not Claude) and an isolated PostgreSQL 16 database. The origin is the isolated `proposal.localhost:3979`. Devices are desktop at 1440 x 900 and mobile at 390 x 844 (iPhone emulation). No saved workspace was touched, and no Claude call was made.

To run it: `p7-run.sh <worktree> <db> <script.cjs> <outDir> <desktop|mobile>`. The script recreates and migrates the database, starts the build with the connector and development sign-in, runs the check script and stops the server. `lib.cjs` holds the shared steps: seeding the reviewed Okafor workspace, connecting and sharing through the real `/api/connector` flow, and having the test client ask, retrieve and decide through the MCP endpoint.

## Before (`claude/four-stage-navigation` at 496e243): 6 of 6 defects reproduced on desktop and mobile
1. On Accounts, the holdings next step's "Show me" focused the page heading, not the control that confirms the values.
2. With Claude's question open, the next step was a generic "approve a recommendation" instruction.
3. Opened from the rail, Proposal had three tabs, and Claude's question card was not on the screen it opened.
4. After a reload, nothing said Claude had asked a question.
5. After a failed share, the next step on other screens did not lead back to Retry.
6. Opened from the rail, the returned proposal was not on the Proposal screen, and the next step did not mention it.

The screenshots, log and results are in `before-desktop/` and `before-mobile/` (`before.cjs`).

## After (`claude/proposal-stage`): 18 of 18 on desktop and 18 of 18 on mobile
0. Proposal is one screen with no section tabs. Its status reads "Not started", and it offers "Or write the recommendations yourself".
1. On Accounts, "Show me" adds `?review=1#holdings-review` and focuses "Confirm all without flags (8)".
2. After sharing with nothing back, the status is "Awaiting Claude" and the next step is "Continue in Claude".
3. With Claude's question open, the next step is "Answer Claude's question".
   - 3: the rail opens the Proposal screen with the question card. The status is "Additional information required", and Claude is the current step on the strip.
   - 3b: the next step's "Show me" focuses the question card.
4. After the answer is shared and the page reloads, the screen says "Claude asked a question about update 1" and "You've shared update 2 since. Claude hasn't read it yet." It never claims the question was answered, and the question's wording is not kept: "Its wording isn't kept after saving. Your Claude conversation has it."
   - 4b: the status and the next step agree ("Awaiting Claude", "Continue in Claude").
5. Sharing failures:
   - 5a: a change not yet shared gives "Share the update with Claude".
   - 5: a failed share gives "Retry sharing the update" on every screen.
   - 5b: "Open Proposal" lands on the share control, which shows Retry.
6. After the test client returns a Keep current proposal, the rail opens it on the Proposal screen. The status is "Draft ready for review" and the next step is "Review Claude's draft".
   - 6b: it is still there after a reload.
7. Adding and approving:
   - 7a: once added, the status is "Awaiting advisor approval" with 1 waiting.
   - 7b: "Show me" moves to the Review step.
   - 7c: once the advisor approves the row, the status is "Approved", the Proposal stage is marked done, and "Continue to Deliver" is offered.
   - 7d: Deliver opens with "Approve version 1" as the next step.
8. Home shows the same proposal status.

The `after-*/` folders hold the screenshots, the log and `*-results.json` (`after.cjs`).

## Not shown here
- Approving a version, the client PDF, the advisor record and Stop sharing are covered by Tasks 7b and 8 and by the end-to-end Okafor run.
- The test client stands in for Claude. A real Claude conversation was not used.
