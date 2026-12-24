# PR 1 acceptance: repeat proposals and history (8j, 8k, 8b, O1)

FINAL_UI_UX_POLISH_PLAN.md, PR 1. Desktop (1360x900) and mobile (iPhone 13) runs on the built branch, 24 December 2026.

## How it ran

- **Data:** the fictional Okafor household backup (`okafor-repeat.json`, used for the #183 acceptance). Version 1 is
  approved there but not issued. The run issues it on screen first.
- **Server and browser:** the built app runs on an isolated origin, `http://pr1.localhost:3990`, with a fresh PGlite
  database prepared by `docs/evidence/claude-plugin-poc-2026-12-21/prepare-db.mjs`. The connector is on and
  `COPILOT_MODE=test` is set. There is no `ANTHROPIC_*` variable and the credential key is a throwaway. Each run uses a
  fresh browser context, so no saved workspace is touched.
- **Claude:** a scripted connector client stands in for Claude (`mcp.cjs`, `gen.py`, `claude-gate.sh`), so no model
  calls are made. At each gate it reads the share, builds one decision at the revision Stratovell reports, and returns
  it with `propose_allocation`. It releases the browser run only once Stratovell has saved the decision.
- **Consent and token:** the advisor's consent goes through the real OAuth screen (register, authorize with PKCE,
  consent, token). The token is kept in a mode-600 file outside the repository and never printed.
- **Name resolution:** `localhost-dns.cjs` resolves `*.localhost` for the node client. Chromium already does.

## Results

- **Desktop:** 31 of 31 checks passed (`result-desktop.json`, rerun on the fix for Codex's review of f8db097, which added one check).
- **Mobile:** 21 of 21 checks passed (`result-mobile.json`). Mobile stops after the history screen; the share steps
  are desktop only.
- **Page errors:** none on either device.

| Item | What the run showed |
|---|---|
| 8j | Before issue, the next step is still "Download the client proposal for version 1". After issue, Deliver shows "Prepare the next proposal" as the primary step, and download, advisor record and Present version 1 stay available as secondary. The client home and the next-step bar say the same. One click opens the confirmation (`?next=1`, removed from the address at once), and the second click confirms. A reload doesn't reopen it. |
| 8k | Version 1's 7 recommendations sit under a collapsed "From earlier versions (7)" group, with "From version 1 (approved Dec 23, 2026)". None of them is in the working list (All recommendations view) or in Include all eligible. Version 2 was approved with the 8 new recommendations only. |
| 8b | The same label and words appear wherever Claude's work is shown. "Update shared" shows after the share. "Draft returned" shows on the draft card and Recommendations, while the share panel gives way to Review. After the next update it is "Update shared" again, then "Revised" for Claude's second draft, then "Out of date" once the targets changed after it. |
| O1 | After version 2 was approved and the targets changed, the next step reads "Share the update with Claude, then approve version 3". Its button opens the share control, and after sharing the step reads "Approve version 3". |
| Integrity | Version 1's snapshot, including its fingerprint `bbc48329d199190f` and its issue record, is unchanged after Prepare the next proposal, after version 2, and at the end. |

## Defects found and fixed during the run (commit 8db10c0)

- **The share button had nothing to open.** The Proposal screen offered "Approve the version and issue the PDF" while
  the next step said "Share the update", and showed no share control. The screen now applies the same share-first
  rule as the next action. Regression test: `tests/uiPolish/repeatProposalsHistory.test.ts`, "O1 on the Proposal
  screen".
- **The confirmation could miss `?next=1`.** The flag was read only when the page loaded, but the next-step bar
  updates the address in place on that screen. It is now read from the search params whenever the address changes.

## Observed, left for PR 2 (recommendation review around one clear next action)

- Right after Prepare the next proposal, the working list is empty, but the next step is the readiness to-do
  "Approve a recommendation". The notice above it says "Prepare the proposal with Claude or build it yourself". The
  base branch does the same.
- In the O1 state the header readiness pill says "Ready to approve version 3" while the next step says to share first.

## Codex review of 926f804 (P2): set-aside records that still need a fix stay actionable

Codex found that a version 1 recommendation whose holding was later deleted moved into history, which has no controls,
while readiness still asked the advisor to relink, reject or delete it. History now leaves out any record the readiness
link check names (the same `linksNeedingReview`), so its card stays in the working list. Regression test:
`tests/uiPolish/repeatProposalsHistory.test.ts`, "a set-aside recommendation that still needs a fix for readiness stays
actionable, not history".

Browser check (`history-fix.cjs`), desktop 8 of 8 and mobile 8 of 8, no page errors:
1. After Prepare the next proposal, all 7 recommendations are history.
2. The Vanguard Total Stock Market ETF holding is removed in Accounts & Assets.
3. That recommendation leaves history (6 remain). Its card is back in the working list with the removed-holding badge,
   Reject and Delete.
4. Deleting it clears "Relink, reject or delete recommendations for holdings that are gone" from Still to resolve. The
   other 6 stay in history.

## Codex review of 6e5dbf9 (P2): share first for signed-in advisors too

Codex found that the share-first step (O1) applied only to advisors not signed in here. A signed-in advisor who also
shared through the connector saw the next step "Share the update with Claude, then approve version N", but the screen
showed no share control, so the button led nowhere. The next action doesn't depend on sign-in, and now neither does the
Proposal screen's step: any connector share that changed after the last approval leads to the share control. Regression
test: `tests/uiPolish/repeatProposalsHistory.test.ts`, "leads to the share control for a signed-in advisor with a
connector share too".

Browser check (`o1-signedin.cjs`, desktop): hosted mode with the local dev sign-in and the test provider (no model calls),
a fresh PGlite database and the fictional Okafor backup. The advisor signs in, shares through the scripted connector
client, then changes the target mix.
- On 6e5dbf9 (`o1-signed-in-before.json`), the next step reads "Share the update with Claude, then approve version 2" but
  no share control is on the screen.
- With the fix (`o1-signed-in-after.json`), 6 of 6 checks pass. The share control is on the screen, sharing works from
  it, and the next step then reads "Approve version 2". There are no page errors. Screenshot:
  `screens/desktop-o1-signed-in.png`.

## Codex review of f8db097 (P2): one share-first rule, and adding Claude's proposal isn't a change to share back

Codex found a second path where the two surfaces disagreed. After Claude's revised draft was added, the Proposal screen
offered approval, while the next step said "Share the update with Claude, then approve version N" and pointed at a share
control the screen didn't show. The cause was the rule itself: adding Claude's actions changes the workspace, so the
share read as changed and the rule asked the advisor to share Claude's own proposal back to Claude.

The rule is now one fact, `shareFirst`, worked out once in `proposalFactsOf` from the share and the versions. Both the
next action and the Proposal screen's step read it. It holds when a shared engagement changed after its last approval
and there was no later proposal from Claude for the shared revision: either Claude hasn't proposed, or its proposal
came before the latest approval (O1). A proposal that came after the latest approval is still being taken up, so adding
or approving it leads to approval. On the Proposal screen the rule comes after Claude's draft to review and its question,
and before actions added there, the same order as the next action. The latest version now carries its `approvedAt`
from the snapshot. Nothing is stored. Regression tests: `tests/uiPolish/repeatProposalsHistory.test.ts`, "Share first:
one rule from the share and the versions" (6 tests, failing first).

Browser check: the desktop journey (`accept.cjs`, with `gates.sh` answering the scripted Claude steps) has one more
check, "after adding Claude's draft, the next step is approval, not another share".
- On f8db097 (`result-desktop-on-f8db097.json`): 30 of 31. That check fails with "Share the update with Claude, then
  approve version 2".
- With the fix (`result-desktop.json`): 31 of 31. The step reads "Approve a recommendation", and the O1 steps later in
  the journey still lead to the share control and then "Approve version 3".
- `o1-signedin.cjs` still passes 6 of 6 on the fix.

## Codex review of 358a844 on #188 (P2): the exemption covers only taking up Claude's proposal

Codex found that the exemption above was too wide. It held as long as Claude's proposal came after the latest approval,
whatever the advisor changed afterwards. An advisor who added Claude's draft and then edited one of its trade amounts, or
added a recommendation of their own, was led to approval without sharing, so the next version could differ from what
Claude saw.

The exemption now also needs the workspace to differ from the revision Claude answered only by taking up Claude's
returned proposal. `takenUpOnly` (`src/copilot/context.ts`) leaves Claude's returned records out of the actions and the
alternative's members and compares the remaining workspace's revision with the shared one. Each of Claude's records
still in the workspace must also hold its trade as returned: its type, account, holding, amount, unit, currency,
destination and group. Adding, approving, rejecting, including and rewording Claude's records counts as taking it up.
Any other change asks for the share first again. The Proposal share provider keeps the returned trades in memory next
to the returned IDs, and nothing is stored. Until Claude's response has been read, the proposal's time decides alone, as
before. Regression tests: `tests/uiPolish/shareFirstTakeUp.test.ts` (2 tests, failing first).

Browser check: the desktop journey ends with a new scene. It undoes the target change, so Claude's second draft is
Revised again. It adds the draft, and the next step is approval. It then edits one of its amounts on Recommendations, and
the next step reads "Share the update with Claude, then approve version 3" (`screens/desktop-10-edited-share-first.png`).
The scene edits Claude's record by its own card (`rec-<id>`). Version 2 holds an approved trade with the same title,
because Claude proposed the same trades both times. An earlier run that edited version 2's record by title also led
to the share first, which is correct: it is also a change Claude hasn't seen.
- With the fix (`result-desktop.json`): 36 of 36. The phone journey (`result-mobile.json`) is 21 of 21 and ends before
  the connector scenes, as before.
- The full suite on this branch: 2928 passed, 44 skipped, and 4 failed in `tests/pdfPageNotice.test.ts`. Those 4
  fail only in this container and pass in CI. Typecheck, eval and build passed.

Observed, left open: the header's readiness badge reads "Ready to approve version 3" while the next step says to
share first. That was already so on 9b648f1 (`screens/desktop-7-o1.png`), because the badge reports readiness and
doesn't read `shareFirst`. It belongs with PR 2's one clear next action.
