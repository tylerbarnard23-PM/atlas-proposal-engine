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
