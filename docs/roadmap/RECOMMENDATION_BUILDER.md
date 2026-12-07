# Recommendation builder: show what changes as the advisor edits

This is the second of the three advisor-workflow priorities queued on 7 December 2026 ([draft PR #128](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/128); the acceptance checks are in `docs/roadmap/ADVISOR_UX_PHASES.md` on that branch).
- The owner decided to build before recording.
- Order: 1. Import review (in review, draft PR #129), 2. Recommendation builder (this), 3. Proposal delivery (queued).

> **Recommendation builder: show what changes as the advisor edits.** Put current position value, proposed value, net change, and the account supplying cash beside the draft action. Compare **Keep current** with **Move toward my model** using the same scope and funding rules. Show missing tax facts alongside affected actions, and allow a reasoned no-change proposal. **Done when:** a funded edit and an underfunded edit show the right effect and funding warning before approval; figures agree with review and the issued PDF; a reasoned no-change proposal can be approved and issued.

## What exists today (main at 757e88f)

- The editor's live preview (`previewRecommendation`, issue #33) already runs the complete proposal engine on the edited recommendation. It shows:
  - current value, proposed value, change and change %;
  - the cash lines that move, as one sentence;
  - a shortfall warning.
- **It doesn't name the account supplying the cash.** A funded purchase and an underfunded one look alike, apart from a warning at the bottom.
- The saved cards show the same engine's text, but no funding.
- The PDF's Recommendations section shows the rationale and the amount, but not the effect.
- **A no-change proposal:**
  - Stratovell AI's "maintain the current mix" is a portfolio-wide `hold` that can be approved and issued today (test in `tests/allocationProposal.test.ts`).
  - An advisor who writes one has no reason required, and nothing stops it from being approved alongside changes, which contradict it.
  - The PDF shows it as just another card, with a "hold" pill.

## This PR (first slice)

1. **Effect and funding while editing.** Beside the action, the live preview shows four figures from the one engine:
   - current value;
   - proposed value;
   - net change, with its percentage;
   - funding: the account that supplies the cash for a purchase or a debt paydown, or receives the proceeds of a sale, with its cash before and after.
   - **Underfunded:** an edit the account can't fund names the account and its shortfall, and says it blocks the final PDF, before anything is approved.
   - The same funding line appears on the saved card.
2. **A reasoned Keep current proposal.**
   - **Keep current holdings** on Recommendations starts an advisor-written, portfolio-wide `hold`. It can't be approved until the advisor gives the reason.
   - Readiness adds a check, present only when a Keep current is approved. It fails when:
     - the reason is blank;
     - other approved recommendations would change holdings, because a proposal can't both keep the holdings and change them.
   - When the approved proposal is a Keep current with no changes, the PDF says so first: "No changes are recommended", with the reason.
3. **The PDF agrees with the editor.** Each approved recommendation linked to a holding shows the same four figures, from the same engine call and the same text functions.

**Later in this slice (separate PRs):** comparing **Keep current** with **Move toward my model** on the same scope and funding rules, and missing tax facts beside the affected actions. Proposal delivery stays queued.

## Definitions

- **Funding** comes from the engine's own result, never estimated:
  - **funded:** the cash lines this recommendation alone decreases;
  - **proceeds:** the cash lines it increases;
  - **underfunded:** the shortfalls it creates or deepens in the combined approved proposal (`cashShortfallsOf` with it, compared with the same proposal without it). A shortage that only other recommendations cause is never this recommendation's;
  - **none:** no cash moves (net-flat actions, a cash position itself, or no change yet).
- **A Keep current** is a portfolio-wide hold: `type: "hold"` with no linked holding, account, replacement or destination. This is the shape Stratovell AI's maintain outcome already has. There's no new field.
- **A change that contradicts it** is any other approved recommendation the engine applies with an effect. It's either a linked replacement or new-investment leg, or one whose standalone application moves a holding's value by half a cent or more. Advisory-only recommendations don't contradict it.

## Contract impact note (before editing)

Per [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md). There's no new persisted field, no store version change and no backup format change.

| Area | Impact |
|---|---|
| **Engine and ordering** | **Affected (additive):** `src/engines/recommendationPreview.ts`.<br>- `RecommendationPreview` gains `funding`, derived from the standalone and combined scenarios it already computes. The engine calls, order and results are unchanged.<br>- New `src/engines/keepCurrent.ts`: `isKeepCurrent` and `keepCurrentProblems` (blank reason, contradicting approved changes), using `applyRecommendationsToProposed`.<br>**Evidence:** unit tests for funded, underfunded alone, underfunded with others, proceeds and none, plus the Keep current cases. |
| **Desk and previews** | **Affected (display):** the editor's preview and the saved cards show the funding line. The Allocation desk is unchanged. |
| **Store paths** | **Affected (UI only):** **Keep current holdings** creates a recommendation through the existing `addRecommendation`, with the existing fields. Approval of a Keep current with a blank reason is refused in the editor and on the card. No store action changes. |
| **Readiness** | **Affected:** `evaluateWorkspaceReadiness` adds a `keep_current` check ("Keep current holdings has a reason and no approved changes beside it"), only when a Keep current is approved.<br>- It runs wherever readiness runs: the browser hooks, version approval and the final-PDF route.<br>- `ReadinessChecklist` maps it to Recommendations.<br>- **Existing workspaces:** one with an approved portfolio-wide hold and approved changes now fails this check. That contradiction was previously issued silently. A version approved before is not re-checked.<br>**Evidence:** readiness tests, plus the final-PDF route refusing a contradicting version. |
| **PDF** | **Affected:**<br>- The Recommendations section prints each linked, approved recommendation's figures and funding, from `previewRecommendation` with the document's own holdings, rates and approved set.<br>- A Keep current with no changes opens the section with "No changes are recommended" and its reason.<br>- A version approved under an earlier evaluator rule (`evaluator` set) prints no figures, so the document never shows a different rule's result.<br>**Evidence:** template tests on the same fictional workspace as the editor test; the figures are equal strings. |
| **Copilot and connector** | **N/A (no schema change):** `tools.ts` reads only the preview's `state`. Readiness checks reach Claude as they already do. |
| **Backups** | **N/A:** nothing new is stored. |
| **Transitions, alternatives** | **N/A:** no references are added, and alternatives are unchanged. |
| **Money semantics** | **Affected (display):** funding figures are the engine's cash lines in the reporting currency, at full cent precision, never a negated position change. An underfunded edit is never shown as funded. |
| **Privacy and authority** | **N/A:** fictional data only, no AI call, no new service. The advisor still approves each recommendation and the version. |

## Checks

- Unit and template tests with the fictional one-account fixture (`tests/support/allocationFixture.ts`): USD 500,000, of which USD 25,000 is cash.
  - A USD 20,000 bond purchase is funded from the account's cash: USD 25,000 → USD 5,000.
  - A USD 40,000 purchase is short USD 15,000.
  - A reasoned Keep current reaches an approved version and a final PDF.
- Browser evidence on an isolated `*.localhost` origin, with the same fictional workspace:
  - the funded edit;
  - the underfunded edit;
  - a Keep current approved and issued as a final PDF.
- Required: `npm run typecheck`, `TZ=UTC npx vitest run`, `TZ=UTC npm run eval`, `npm run build`.

## Review of 0102b10: funding is decided by the combined approved proposal

Codex found two errors in the first slice, and the owner asked for both to be fixed (7 December):
1. **A standalone shortage was printed as a blocker.** With USD 25,000 cash, an approved USD 20,000 sale and a USD 40,000 purchase leave USD 5,000 cash, and readiness passes. But the purchase's card and its issued PDF said "Underfunded … Blocks the final PDF", because funding was decided from the purchase alone.
2. **An unrelated shortage was assigned to the wrong action.** With a sale and a purchase in Account A and an underfunded purchase in Account B, A's sale was reported as "Underfunded: Account B short $9,000.00". The combined shortfalls were compared with the current holdings, not with the proposal without this recommendation.

**The rule now.** With other approved recommendations, a recommendation's funding is its own effect on the combined approved proposal: the proposal with it, compared with the same proposal without it, both from `applyRecommendationsToProposed` in saved order.
- **Account:** the cash lines that comparison moves name the account supplying the cash (funded) or receiving it (proceeds).
- **Shortage:** only a shortfall that comparison creates or deepens is the recommendation's. That is the only funding state that says "Blocks the final PDF", and it's the same condition readiness's `trades_funded` check applies to the whole approved proposal.
- **Said separately:** when the other approved recommendations change the result, the text says "with the other approved recommendations". A shortage the recommendation would have alone, which the others fund, is shown as information ("on its own … short"), never as a blocker.
- **No other approved recommendations:** unchanged. The comparison is with the current holdings, as before.
- **Kept blocked:** a purchase the combined proposal can't fund still shows its account and shortfall, still fails `trades_funded`, and still can't be issued.

### Contract impact note (before editing)

| Area | Impact |
|---|---|
| **Engine and ordering** | **Affected (display contract):** `previewRecommendation`'s `funding` and its shortfall warnings.<br>- Funding comes from the with/without comparison above. `funding.shortfalls` carries each account's shortfall without this recommendation (`before`).<br>- New `funding.fundedByOthers`: the shortfalls it would have alone that the other approved recommendations fund.<br>- `combined.shortfalls` is measured against the proposal without this recommendation, so the combined line also names only shortages it creates or deepens. Its cash lines are limited to the position's account and the cash this recommendation moves: another account's cash, moved only by other recommendations, isn't listed.<br>- Engine calls, order and the proposal's results are unchanged; `standalone` is unchanged.<br>**Evidence:** regression tests for both of Codex's cases, plus the existing funded, underfunded and proceeds cases. |
| **Desk and previews** | **Affected (display):** the editor's funding cell and warnings, the saved card. The Allocation desk is unchanged. |
| **Store paths** | **N/A:** nothing new is stored. |
| **Readiness** | **Unchanged:** `trades_funded` already checks the whole approved proposal. The tests show the editor, card, readiness and issued PDF agree in both cases. |
| **PDF** | **Affected (text):** `describeFunding` prints the corrected funding. An issued proposal no longer says one of its actions blocks it. |
| **Copilot and connector** | **N/A:** `tools.ts` reports the standalone simulation (`standalone.shortfalls`), unchanged. |
| **Backups, transitions, alternatives** | **N/A.** |
| **Money semantics** | **Affected (display):** funding lines are the engine's cash lines in the reporting currency, before and after this recommendation within the approved proposal. |
| **Privacy and authority** | **N/A:** fictional data, no AI call. |

## Review of 8c9aaec: a cash line the proposal removes still counts

Codex found that when an account holds no cash line, an approved USD 20,000 sale and an approved USD 20,000 purchase each showed "Funding: no cash moves." on the card and in the PDF.
- **Why:** the engine creates a synthetic cash line for the account in the proposal without one of them, and omits it when the two net to zero. The with/without comparison only walked the cash lines in the proposal *with* the recommendation, so a line present only without it was never compared.

**The rule now.** The comparison walks the cash lines of both results. A line present only without the recommendation counts as zero with it, so its whole balance is the recommendation's movement.
- **The sale:** proceeds to the account, cash −$20,000.00 → $0.00 with the other approved recommendations. It ends the purchase's shortfall, which is never attributed to it.
- **The purchase:** funded from the account, cash $20,000.00 → $0.00 with the other approved recommendations.

**Impact (before editing):** `compare()` in `src/engines/recommendationPreview.ts` only. It's used for the standalone, combined and funding comparisons. Each now also lists a non-liability cash line that exists only in its starting holdings. No engine call, order, result or persisted field changes. The card, editor and PDF read the same funding, and readiness is unchanged. **Evidence:** a regression test for both actions on a fictional account with no cash line, checked across the editor, card, readiness and issued PDF.

