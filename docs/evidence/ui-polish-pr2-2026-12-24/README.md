# PR 2 acceptance: one clear next action (8a, 8l, 8m, reject and reopen)

FINAL_UI_UX_POLISH_PLAN.md, PR 2; design note `docs/roadmap/UI_POLISH_PR2_ONE_NEXT_ACTION.md`. Desktop (1360x900)
and mobile (iPhone 13) runs on the built branch, 24 December 2026.

## How it ran

The harness is PR 1's (`docs/evidence/ui-polish-pr1-2026-12-24/README.md`), with these differences:

- **Origin:** `http://pr2.localhost:3991`. `mcp.cjs` refuses any origin that is not `http://<name>.localhost:<port>`,
  so the scripted client can never reach a production address.
- **Database:** each run had its own new PGlite database prepared by
  `docs/evidence/claude-plugin-poc-2026-12-21/prepare-db.mjs`. The final runs used separate databases for desktop
  and mobile.
- **Data and Claude:** the fictional Okafor backup (`okafor-repeat.json`), `COPILOT_MODE=test`, recorded security
  data, and the scripted connector client (`mcp.cjs`, `gen.py`, `claude-gate.sh`, `gates.sh`). No model calls were
  made. Consent goes through the real OAuth screens. The token and the throwaway credential key stay in mode-600 files
  outside the repository and are never printed.
- **Journey (`accept.cjs`):**
  1. Restore the backup and issue version 1.
  2. Prepare the next proposal, then open every readiness target the list shows.
  3. Check the header and More actions.
  4. Share with Claude and wait for its draft.
  5. Approve version 2 through the dialog.
  6. Check the O1 state, then share again.
  7. Wait for the revised draft, then reject and reopen a card.

## Results

- **Desktop:** 41 of 41 checks passed (`result-desktop.json`).
- **Mobile:** 45 of 45 checks passed (`result-mobile.json`). The four extra checks are phone-width checks.
- **Page errors:** none on either device.

| Item | What the run showed |
|---|---|
| 8a | While version 1's recommendations are still in the proposal, Start a new proposal is the one primary header action. Once Claude's draft is in, Approve version 2 is. Keep current holdings and New recommendation sit under More actions, which opens (`aria-expanded`), lists both, stays inside the content column and closes on Escape. No two header controls share a label. |
| 8l | The dialog's after-approval rows equal the Keep or move preview's Move rows: Equity 60.0 / 60.0, Fixed Income 35.0 / 35.0, Cash 5.0 / 5.0. The dialog reads "After approval: 8 trades." Its figures come from the actions the approval plan approves, which here are the same as the preview's (no example in the proposal). On the phone the dialog fits the width and scrolls to its Approve button. |
| Include step | "Also show these 8 explanations in the client proposal" is offered and ticked, because approval would otherwise be refused. Version 2 was approved with the 8 new recommendations only, each shown in the client proposal. |
| Clicks | Draft returned → version 2 approved: **3** (Add, Approve version 2, Approve). PR 1's journey took 5. The shortest path on 9b648f1 took 4: open the dialog, be refused, use its Include all eligible, then Approve. |
| 8m | After Prepare the next proposal, the step reads "Prepare the recommendations with Claude, or write your own" and its button reads "Prepare the proposal". No readiness button says only "Fix" or "Open", and no two rows perform the same action, in the empty proposal, O1 and revised-draft states. Each target opened matched its path and anchor: `approved_recs` → `/engagement/proposal#prepare`, `discovery_recommended` → `/engagement/client/goals#client-discovery`. |
| O1 | After version 2 and a target change, the next step reads "Share the update with Claude, then approve version 3" and the header pill reads "Update to share with Claude". After sharing, the step reads "Approve version 3". |
| Reject and Reopen | One click rejects (stored as `excluded`, the existing rejected status). The card stays where it was, struck through, with Reopen and "Add a reason". Reopen returns it to its old position (8 of 8) in the working proposal, and the card list is unchanged. |
| Rejecting a version member | Right after version 2 is approved, one of its recommendations is rejected on its card. It stays a card, not history, with Reopen and "Add a reason" (`screens/*-9-rejected-version-member.png`). Reopen returns it to position 1, and it waits for approval again; approving it on its card restores the version 2 working proposal. |
| Integrity | Version 1's snapshot is unchanged at the end. |

## Defects found during the runs and fixed test-first

- **An optional readiness row's button read "Open"** ("Discuss 8 recommended questions"). Optional and information
  rows now name their action. Test: `tests/uiPolish/oneNextActionPage.test.ts`, "optional and information items name
  their action too".
- **Approve could not be reached on desktop.** The dialog was taller than the 900 px window and did not scroll, and
  its include label repeated all 8 names (`screens/desktop-run1-dialog-too-tall.png`). The dialog now scrolls inside
  the window's height. Where the list is shown, the label says "(marked in the list above)". Tests: "the dialog
  box is limited to the window's height and scrolls" and "the include box names the explanations only where no list shows them".
- **The More actions menu opened past the column's left edge** (right-aligned under a left-hand button). It now
  opens from the button's left edge, no wider than the window. Test: "the More actions menu opens from its button's
  left edge and never wider than the window", which fails on the old class. The browser check is "8a: the More
  actions menu opens within the content column and the window".
- **Codex review of a719e27, two findings.** (1) The dialog's figures came from the draft preview, which applies an
  example kept in the working proposal; approval and the snapshot leave examples out. The figures now come from the
  approval plan's approved actions (`versionFigures`). Test: "an example in the working proposal is left out of the
  figures, as approval and the snapshot leave it out". (2) Rejecting a recommendation frozen in an approved version
  moved it into "From earlier versions", hiding Reopen and "Add a reason". Records rejected on this visit are now
  exempt from that filter. Test: "a version's recommendation rejected on the card would become history, unless
  exempt". On the a719e27 build the browser run failed both: "After approval: 8 trades, as the Keep or move preview
  shows.", and the rejected card was gone (`a719e27-run.txt`).
- **Codex review of c248dfc.** The figures used the active working draft's scope, targets and model even when the
  approved records belong to another alternative, which is the one the snapshot saves. `versionFigures` now picks it
  with `reviewedAlternative`, as the snapshot does. Test: "approved records held by another alternative are evaluated
  on that alternative's model, as the snapshot is" (60% shown before the fix, 50% after). Okafor has one alternative,
  so the browser runs (rerun on the fixed build, 41/41 and 45/45) show the same figures.
- **Codex review of 856a175.** Reopen remembered only a position, so after switching alternatives it could add the
  record to the new working draft. The page now remembers the alternative too, and the store restores the place only
  in that alternative. Test: "Reopen restores the place only in the alternative it was rejected from". Browser runs on
  the fixed build: 41/41 and 45/45.
- **The harness, not the app:** after the new reject-and-reopen step, the next step read "Approve 1 recommendation",
  because a reopened record needs approval again. The run now approves it on its card, as an advisor would.
- **The harness, not the app:** the first reject check expected a status `rejected`. Stratovell's rejected status
  has always been `excluded`, so the check was corrected.

## Screens

The `screens/` folder has nine screenshots per device, numbered in journey order. `desktop-run1-dialog-too-tall.png`
shows the defect before the fix.
