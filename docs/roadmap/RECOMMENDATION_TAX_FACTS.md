# Recommendation builder: missing tax facts beside each affected action

This is one of the two remaining acceptance items of the Recommendation builder ([RECOMMENDATION_BUILDER.md](RECOMMENDATION_BUILDER.md), #128's second priority). It's stacked on draft PR #130. The other item, comparing **Keep current** with **Move toward my model**, is a separate draft PR. Proposal delivery stays queued.

> Show missing tax facts alongside affected actions.

## What exists today

- Advisor UX phase 1 (#126) records two tax facts in `src/engines/taxFacts.ts`:
  - an account's reviewed tax treatment (`taxTreatmentStatus`: recorded, Unknown, or not recorded);
  - a holding's cost basis (`costBasisStatus`: recorded, Unknown, or not recorded).
- Both are shown on Accounts & Assets and in Claude's question card. **Nothing tells the advisor, while drafting a sale, that the facts it turns on are missing.**

## This PR

**Affected action.** An action is affected when it's linked to a non-cash, non-liability holding and sells some of it:
- the engine's standalone simulation lowers the holding's value;
- or it's an explicit sale type (`sell`, `raise_cash`, `reduce`, `reduce_concentration`), including a replacement's sale leg;
- or it's a same-exposure swap that still sells the lot (`tax_loss_harvest`, `replace_high_fee_fund`, `improve_asset_location`).

Purchases, cash and liability lines, and advisory-only recommendations are never affected.

**Facts, for each affected action:**
1. **The account's tax treatment.** It's missing when not recorded. When the advisor recorded Unknown, it's shown as "recorded as Unknown", which is the advisor's own answer and is kept apart from "not recorded".
2. **The holding's cost basis**, unless the account is recorded as tax-deferred or tax-exempt, where a sale inside the account realizes no taxable gain. The same two states apply.

Nothing is inferred: an account's type never stands in for its tax treatment, and a missing cost basis is never shown as zero.

**Where it's shown:**
- In the editor's live preview, beside the figures, before approval.
- On the saved card.
- Each fact links to Accounts & Assets, where it's recorded.

When every fact the action turns on is recorded, nothing is shown.

**Not a readiness gate.** Missing tax facts don't block the final PDF: an advisor may issue a proposal with a fact still unknown. This PR makes the gap visible beside the action; it adds no check, so no existing workspace changes state.

## Contract impact note (before editing)

Per [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md). There's no new persisted field, no store version change and no backup change.

| Area | Impact |
|---|---|
| **Engine and ordering** | **Affected (additive):** new `src/engines/actionTaxFacts.ts`, `actionTaxFacts(rec, { holdings, accounts, preview })`. It reads `taxTreatmentStatus`, `costBasisStatus` and the preview's standalone position change. It doesn't call the proposal engine again, and the engine's calls, order and results are unchanged.<br>**Evidence:** unit tests: a sale in a not-recorded account; a recorded taxable account with a missing basis; Unknown answers; tax-deferred and tax-exempt accounts; a purchase; cash; an advisory-only recommendation; a tax-loss harvest. |
| **Desk and previews** | **Affected (display):** the editor's preview and the saved card list the missing facts. The Allocation desk is unchanged. |
| **Store paths** | **N/A:** read-only. Recording a fact still happens on Accounts & Assets, through the existing actions. |
| **Readiness** | **N/A:** no check is added or changed. |
| **PDF** | **N/A:** the client PDF is unchanged. Missing facts are advisor-facing; Proposal delivery's advisor record is where unresolved items will be listed. |
| **Copilot and connector** | **N/A:** Claude's tools already report both facts' status. |
| **Backups, transitions, alternatives** | **N/A.** |
| **Money semantics** | **N/A:** no amount is computed. A missing basis is never shown as zero. |
| **Privacy and authority** | **N/A:** fictional data, no AI call. The advisor decides whether to record a fact or proceed. |

## Checks

- Unit tests above, on the fictional one-account fixture (`tests/support/allocationFixture.ts`).
- Browser evidence on an isolated `*.localhost` origin: a sale shows the missing facts in the editor and on the card; once they're recorded on Accounts & Assets, they disappear.
- Required: `npm run typecheck`, `TZ=UTC npx vitest run`, `TZ=UTC npm run eval`, `npm run build`.

## Owner review of 06a4de2: an explicit target decides the direction

**Finding.** An explicit sale type (`sell`, `raise_cash`, `reduce`, `reduce_concentration`) always counted as a sale, even when its explicit target (Proposed value) raised the holding or left it unchanged. In those cases the note asked for the facts of a sale that doesn't happen.

**Rule.** The engine's own simulation decides whether the action sells:

| Case | The engine applied the action | Shown |
|---|---|---|
| Its standalone result lowers the holding (by a cent or more) | yes | the facts, whatever the type label says |
| Its standalone result raises the holding, or leaves it unchanged (for example a `reduce` whose target is today's value or above) | yes | nothing |
| Same-exposure swap (`tax_loss_harvest`, `replace_high_fee_fund`, `improve_asset_location`) | yes or no | the facts: the value doesn't move, but the lot is sold |
| It couldn't be applied (missing rate, unfunded), so there's no result, and it has an explicit target | no | nothing yet: a target may point either way, so the direction waits for the engine, and the preview's blocker says why it can't be applied |
| It couldn't be applied, and an explicit sale type gives an amount without a target | no | the facts: an amount on a sale type sells, and the blocker is shown too |

The editor and the saved card use the same `actionTaxFacts`, each with the preview `previewRecommendation` returns for the same recommendation, so they agree.

### Contract impact note (before editing)

| Area | Impact |
|---|---|
| **Engine and ordering** | **Affected (display rule):** `sellsHolding` in `src/engines/actionTaxFacts.ts` reads the standalone position change whenever the engine applied the action (`standalone.applied`). It falls back to the type only when there's no result and no explicit target. No engine call, order or result changes.<br>**Evidence:** regression tests: a `reduce` with a target above today's value (an increase); a `reduce` whose target equals today's value (unchanged); a `reduce` with a lower target (a genuine reduction); a tax-loss harvest swap. Each is checked in the editor's preview and on the saved card, which must agree. |
| **Desk and previews** | **Affected (display):** the note disappears from an action that doesn't sell. |
| **Store paths, readiness, PDF, Copilot, backups** | **N/A:** unchanged. |
| **Money semantics** | **N/A:** the threshold is the engine's own cent tolerance (0.005 in the reporting currency). |
| **Privacy and authority** | **N/A:** fictional data. |
