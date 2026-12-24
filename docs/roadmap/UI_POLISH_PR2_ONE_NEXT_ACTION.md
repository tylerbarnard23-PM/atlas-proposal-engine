# UI polish PR 2: recommendation review around one clear next action

Plan: `docs/roadmap/FINAL_UI_UX_POLISH_PLAN.md`, PR 2 (8a, 8l, 8m; backlog 1 and 2). Stacked on PR 1
(`feat/ui-pr1-repeat-proposals`). This PR changes presentation and the wording of guidance. It changes no gate, no
calculation and no stored field; STORE_VERSION stays 13, so no contract impact note is needed. Two store actions gain
optional arguments (below). They write only what the existing actions already write.

## What the advisor saw before (Okafor, version 2 from Claude's draft)

- The header had up to six buttons side by side: Analyze with Stratovell AI, Keep current holdings, New
  recommendation, Include all eligible, Start a new proposal and Approve version N, with more than one styled as
  primary.
- From "draft returned" to "version approved" took 5 clicks: Add, Include all eligible, Include, Approve version 2,
  Approve. Opening the approval dialog first got a refusal with a second Include all eligible button in it.
- The approval dialog listed names only. It didn't show what the version would hold: the mix, funding or trade count.
- Reject sat inside each card's collapsed details and asked for a reason first. A card rejected from the working
  proposal disappeared from view, so Reopen meant switching to All recommendations.
- Right after Prepare the next proposal, readiness said "Approve a recommendation" although the working list was
  empty. In the O1 state the header pill said "Ready to approve version 3" while the next step said to share first.
- The readiness list's buttons all read "Fix", and two checks with the same remedy showed two identical buttons.

## Decisions as built

1. **One primary action in the header (8a).** Approve version N is the primary button. While Start a new proposal is
   offered (an earlier version's recommendations are still in the proposal), that is the primary button and Approve
   version N is secondary. Keep current holdings, New recommendation and, outside the Proposal screen, Analyze with
   Stratovell AI move into a **More actions** menu (`MoreActions.tsx`: a button with `aria-expanded` and a plain list,
   closed by Escape or a click outside; no dependency added).
2. **The approval dialog shows what the version will hold (8l).** `VersionFigures` shows the after-approval rows,
   the funding line and the trade count. They come from `versionFigures(...)` in `keepOrMove.ts`: the same
   `compareKeepAndMove` evaluator, applied to the actions the successful approval plan approves
   (`approveVersionPlan(...).recommendations`), on the alternative the version will save. That is
   `reviewedAlternative` over the planned records, as the snapshot's capture picks it, which need not be the active
   working draft (Codex review of c248dfc). The snapshot's approved view applies
   the same set, so an example kept in the working proposal moves the Keep or move preview but not the dialog or the
   version (Codex review of a719e27). The page passes `figuresFor`, and the dialog shows figures only when the plan
   succeeds. The line reads "After approval: N trades." and no longer claims the preview's figures. The formatting helpers (`pct`, `money`, `fundingText`,
   `offModelText`, `targetText`) move out of `KeepOrMovePanel` into `keepOrMoveText.ts`, so both use the same rounding
   and words.
3. **Including explanations can be part of approving.** The dialog offers "Also show these N explanations in the
   client proposal", naming them. The preview runs the approval plan with that choice applied, so it shows what
   confirming does. Confirming calls `approveRecommendationsAndVersion(note, shown, include)`, which sets
   `includeInPdf` on those ids and approves in one store write (`approveVersionPlan(..., { include })`). If the
   eligible list changed since the dialog opened, the store refuses with `INCLUDE_CHANGED` and writes nothing.
4. **Reject and Reopen on the card.** Each card's right column has Reject next to Edit; one click rejects. A card
   rejected during this visit stays where it was, marked rejected, with Reopen and "Add a reason". That includes a
   recommendation frozen in an approved version: rejecting it removes its approval, which would otherwise move it
   into "From earlier versions", so the page passes the records rejected on this visit to `versionHistory` as
   exempt (Codex review of a719e27). Reopen puts it back at its old position in the working proposal
   (`reopenRecommendation(id, { intoWorkingProposal: { draftId, at } })`), unless another alternative now holds it.
   The page remembers the alternative each record was rejected from, and the store restores the place only while
   that alternative is still the working draft (Codex review of 856a175). After a switch, Reopen brings the record
   back as a draft without adding it to the other alternative. A reopened
   record is a draft again and needs approval, as before.
5. **Every readiness message names the action its button performs (8m).**
   - Each row's button reads the engine's action words ("Review values", "Add your details"), not "Fix".
   - Checks with the same action and target are one row with one button (`foldReadiness`). The count and the list of
     items are unchanged.
   - `approved_in_proposal`'s button is "Prepare the next proposal" and opens the Start-a-new-proposal confirmation
     (`?next=1`), the remedy its message names first.
   - Recommendations set aside as history by Prepare the next proposal no longer count as the working list in the
     `approved_recs` detail, so the step reads "Prepare the recommendations with Claude, or write your own". The
     check's pass or fail is unchanged.
   - The header pill follows the share-first rule: in the O1 state it reads "Update to share with Claude".
   - Optional and information rows name their action too ("Discuss the questions", "Review the answers", "See the
     conflicts", "See the notes"), so no row's button says only "Open".
6. **The approval dialog fits the window.** The dialog scrolls inside a box no taller than the window
   (`max-h-[calc(100dvh-2rem)]`, `overflow-y-auto`), so its Approve button is always reachable. Where the dialog
   lists the recommendations, the include box says "(marked in the list above)" instead of repeating every name; the
   refusal view, which has no list, still names them.
7. **More actions opens from its button's left edge** and is never wider than the window, so on a phone and on
   desktop the menu stays inside the content column.

## Rulings

- Ruling: the header keeps **Include all eligible**. It includes without approving, which the dialog checkbox can't
  do on its own, and existing tests rely on it. The duplicate Include button inside the approval refusal is removed.
  If wrong, the header has one more secondary button than the plan sketched.
- Ruling: the dialog's include box is ticked by default only when approval would otherwise be refused. When the
  approval is already allowed, approving changes no explanation the advisor set, as before. If wrong, an advisor who
  wanted them shown ticks one box.
- Ruling: include and approve are one store write, not two calls. A refusal after an include can't leave
  explanations shown that the advisor didn't approve.
- Ruling: one-click Reject records no reason; "Add a reason" stays on the rejected card. If wrong, the advisor record
  has fewer rejection reasons. No gate or PDF reads the reason.
- Ruling: Reopen restores the card's position only within the visit (the position is remembered on the page, not
  stored). After a reload, Reopen works as before.
- Ruling: the plan's 60/35/5 figures are what Okafor's version 2 shows in the browser. The unit test fixture is
  smaller and gives 59.8/35.4/4.8. The test checks that the dialog and the panel agree, not the plan's numbers.

## Message audit

Each readiness check, the step the list shows, the button and where it goes. The list is generated from
`READINESS_TABLE` through `readinessTasks`. A browser test opens each target used in the Okafor journey.

| Check | Kind | Step shown | Button | Goes to |
| --- | --- | --- | --- | --- |
| `client_discovery` | required | Complete required discovery | Finish required questions | `/engagement/client/goals?discovery=guided#discovery-guided` (Client › Goals) |
| `client_profile` | required | Complete the client profile | Complete the profile | `/engagement/client/profile` (Client › Profile) |
| `output_currency` | required | Choose the proposal's output currency | Choose the currency | `/engagement/client/profile` (Client › Profile) |
| `accounts_present` | required | Add at least one account | Add an account | `/engagement/portfolio/accounts` (Portfolio › Accounts) |
| `holdings_present` | required | Add or import holdings | Upload statements | `/engagement/portfolio/statements` (Portfolio › Statements) |
| `holdings_valued` | required | Value every holding in the reporting currency | Add exchange rates | `/market-data` (Firm › Exchange rates) |
| `imports_complete` | required | Account for every imported statement | Review the import | `/engagement/portfolio/accounts?review=1#holdings-review` (Portfolio › Accounts) |
| `unverified_holdings` | required | Confirm holding values | Confirm values | `/engagement/portfolio/accounts?review=1#holdings-review` (Portfolio › Accounts) |
| `stale_valuations` | required | Review out-of-date values | Review values | `/engagement/portfolio/accounts?review=1#holdings-review` (Portfolio › Accounts) |
| `market_data` | required | Review placeholder values | Review values | `/engagement/portfolio/accounts?review=1#holdings-review` (Portfolio › Accounts) |
| `fx_current` | required | Refresh or confirm the exchange rates in use | Review rates | `/market-data` (Firm › Exchange rates) |
| `fx_available` | required | Add exchange rates for proposed trades | Add exchange rates | `/market-data` (Firm › Exchange rates) |
| `approved_recs` | required | Approve a recommendation and include it in the PDF | Review recommendations | `/engagement/proposal?step=review` (Proposal) |
| `keep_current` | required | Give the reason for keeping current holdings | Give the reason | `/engagement/proposal?step=review` (Proposal) |
| `trades_funded` | required | Fund proposed purchases | Fund purchases | `/engagement/proposal?step=review` (Proposal) |
| `recommendation_currency` | required | Confirm recommendation currencies | Confirm currencies | `/engagement/proposal?step=review` (Proposal) |
| `recommendation_links` | required | Relink, reject or delete recommendations for holdings that are gone | Fix recommendations | `/engagement/proposal?step=review` (Proposal) |
| `trade_groups_whole` | required | Approve each trade group whole | Review trade groups | `/engagement/proposal?step=review` (Proposal) |
| `funding_reserves` | required | Apply linked replacements whole and keep cash reserves | Review funding | `/engagement/proposal?step=review` (Proposal) |
| `approved_in_proposal` | required | Prepare the next proposal, or bring approved recommendations into it | Prepare the next proposal | `/engagement/proposal?step=review&next=1` (Proposal) |
| `approved_alternative` | required | Approve one alternative's actions | Choose an alternative | `/engagement/proposal?step=review` (Proposal) |
| `actions_executable` | required | Correct approved actions that can't be carried out | Correct actions | `/engagement/proposal?step=review` (Proposal) |
| `allocation_eligible` | required | Unapprove or correct allocation actions no longer eligible | Review actions | `/engagement/proposal?step=review` (Proposal) |
| `allocation_executable` | required | Unapprove exploratory allocation proposals | Review proposals | `/engagement/proposal?step=review` (Proposal) |
| `allocation_current` | required | Re-review allocation strategies whose facts changed | Re-review strategies | `/engagement/proposal?step=review#strategy-rereview` (Proposal) |
| `strategy_terms` | required | Supply or review strategy minimums | Review minimums | `/engagement/proposal/allocation` (Proposal › Allocation desk) |
| `advisor_profile` | required | Add the advisor name and firm | Add your details | `/firm-branding` (Firm › Firm & Branding) |
| `disclosures_included` | required | Include the required disclosures | Include disclosures | `/assumptions-disclosures` (Firm › Disclosures) |

`approved_recs` reads in the words of its case:

| Detail | Step shown | Button | Goes to |
| --- | --- | --- | --- |
| No recommendations yet | Prepare the recommendations with Claude, or write your own | Prepare the proposal | `/engagement/proposal#prepare` |
| None approved yet | Approve a recommendation | Review recommendations | `/engagement/proposal?step=review` |
| Approved, but none shown in the client proposal | Show the approved recommendations in the client proposal | Include recommendations | `/engagement/proposal?step=review` |

Optional and information rows (they never block):

| Check | Kind | Step shown | Button | Goes to |
| --- | --- | --- | --- | --- |
| `discovery_recommended` | optional | Discuss N recommended questions | Discuss the questions | `/engagement/client/goals#client-discovery` (Client › Goals) |
| `discovery_unreviewed` | optional | Review N answers | Review the answers | `/engagement/client/goals#client-discovery` (Client › Goals) |
| `brief_not_discussed` | optional | Discuss N open discovery questions | Discuss the questions | `/engagement/client/goals#client-discovery` (Client › Goals) |
| `brief_unreviewed` | optional | Review N answers | Review the answers | `/engagement/client/goals#client-discovery` (Client › Goals) |
| `brief_conflicts` | info | N possible conflicts in the client's answers | See the conflicts | `/engagement/client/goals#client-brief` (Client › Goals) |
| `discovery_notes` | info | N notes on the recommended answers | See the notes | `/engagement/client/goals#client-discovery` (Client › Goals) |

Folded rows: `stale_valuations` and `market_data` share "Review values" and the holdings review, so they show as one
row. No other pair shares both the action and the target.

Next steps (`nextAction.ts`), in precedence order:

| State | Step | Button | Goes to |
| --- | --- | --- | --- |
| Share failed | Retry sharing the update | Retry sharing | `#share-control` (or `#question-answers`) |
| Claude asked a question | Answer Claude's question | Answer the question | `#question-answers` |
| Draft returned, unshared changes | Share the update with Claude | Share the update | `#share-control` |
| Draft returned | Review Claude's draft | Review the draft | `#allocation-review` |
| Approved version, change Claude hasn't seen | Share the update with Claude, then approve version N | Share the update | `#share-control` |
| Shared, waiting | Continue in Claude (or Share the update) | Continue in Claude | `#share-control` |
| No holdings | Upload the client's statements | Upload statements | Portfolio › Statements |
| A readiness item | the item's step | the item's button | the item's target |
| Recommendations to approve | Approve N recommendations | Review recommendations | `/engagement/proposal#review` |
| Ready, no current version | Approve version N | Approve the version | `/engagement/deliver/review#approve-version` |
| Approved, not downloaded | Download the client proposal for version N | Download the proposal | `/engagement/deliver/review#latest-version` |
| Issued | Prepare the next proposal | Prepare the next proposal | `/engagement/proposal?step=review&next=1` |

## Acceptance

- The dialog's figures equal the preview's for Okafor version 2 (60.0 / 35.0 / 5.0), from the same result.
- No two buttons on the review screen perform the same action.
- Clicks from "draft returned" to "version approved" go from 5 to 3 or fewer.
- The audit table is committed, and the browser run opens each target the journey shows.
- Existing approval and readiness tests pass. The one existing test edited is a source check that named a renamed variable.

## Results

Desktop (1360 × 900) and phone (iPhone 13) journeys on an isolated `pr2.localhost` server with its own new PGlite
database for each run, the recorded security data and the test Claude provider (`docs/evidence/ui-polish-pr2-2026-12-24/`):

- Desktop 41 of 41 checks passed; phone 45 of 45 (the phone run adds four width checks).
- Draft returned → version 2 approved: **3 clicks** (Add, Approve version 2, Approve). PR 1's journey took 5; the
  shortest path on 9b648f1 took 4.
- The dialog's rows equal the Keep or move preview's Move rows: Equity 60.0, Fixed Income 35.0, Cash 5.0, with
  "After approval: 8 trades." Okafor's working proposal holds no example, so the dialog and the preview agree here.
- A version 2 recommendation rejected on its card keeps its card, Reopen and "Add a reason"; Reopen returns it to
  its place, and approving it again restores the version 2 working proposal.
- Each readiness target the journey shows was opened and matched its path and anchor.
- Defects the first runs found, each fixed test-first: an optional row's button read "Open"; the dialog was taller
  than the 900 px window, so Approve could not be reached; the More actions menu opened past the column's left edge.
- Codex's review of a719e27 found two more, each reproduced first (a unit test, and on the a719e27 build the browser
  run: the rejected version 2 card vanished, and the dialog claimed the preview's figures) and then fixed: the dialog's
  figures included an example the version leaves out, and a rejected version member lost its card.
- Codex's review of c248dfc found that the figures used the active draft's scope and model even when the approved
  records belong to another alternative. A unit test reproduced it (60% equity target shown, 50% saved) before the fix.
- Codex's review of 856a175 found that Reopen could add a record to a different alternative if the advisor switched
  alternatives between Reject and Reopen. The place is now bound to the alternative it was rejected from.

