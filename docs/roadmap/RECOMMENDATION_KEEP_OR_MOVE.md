# Recommendation builder: Keep current or Move toward my model, compared on the same rules

This is one of the two remaining acceptance items of the Recommendation builder ([RECOMMENDATION_BUILDER.md](RECOMMENDATION_BUILDER.md), #128's second priority). It's stacked on draft PR #130. The other item, missing tax facts beside each action, is draft PR #132. Proposal delivery stays queued.

> Compare **Keep current** with **Move toward my model** using the same scope and funding rules.

## What exists today

- **The working draft** (Allocation desk) holds:
  - the advisor's model: target weights by asset class, in percent of the chosen scope;
  - the scope: the accounts whose holdings form the denominator;
  - the draft's actions (its members, approved or not).
- `evaluateDesk` applies those actions with the complete proposal engine and each account's funding rule (eligible cash and reserve). It returns weights against the targets, cash per account, shortfalls, and units it had to leave out.
- **Keep current** (#130) is a reasoned, portfolio-wide hold that can be approved and issued.
- **Nothing puts the two side by side.** To see whether moving is worth it, the advisor reads the desk's draft and imagines the alternative.

## This PR

**Compared on the Recommendations page.** When the working draft has a model (any target weight), a panel shows:

| | Keep current | Move toward my model |
|---|---|---|
| **Actions** | none | the working draft's actions, in saved order |
| **Scope** | the draft's scope | the same scope (one list of accounts, shown once) |
| **Weights** | each asset class's current weight, beside the target | each class's proposed weight, beside the target |
| **Off the model** | half the sum of the weight gaps to the targets, in percentage points | the same measure, after the actions |
| **Cash** | each scope account's cash, unchanged | each account's cash before → after |
| **Funding** | nothing to fund | funded; or each shortfall and every unit the funding rule left out, with the reason |

- **One engine and one set of rules.** Both columns come from `evaluateDesk`:
  - with the same holdings, accounts (and their funding rules), rates, scope and targets;
  - with no actions for Keep current, and with the draft's actions for Move.
- **What the advisor does next:**
  - **Keep current holdings** starts the reasoned Keep current from #130.
  - **Open the Allocation desk** shows the draft's actions.
- **What's approved now** is stated under the panel: a Keep current, changes (with their count), or nothing yet. Approval stays per recommendation and per version.

Nothing is approved, saved or applied by the panel.

## Contract impact note (before editing)

Per [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md). There's no new persisted field, no store version change and no backup change.

| Area | Impact |
|---|---|
| **Engine and ordering** | **Affected (additive):** new `src/engines/keepOrMove.ts`, `compareKeepAndMove(...)`. It calls `evaluateDesk` twice: with the working draft, and with the same draft with no members. Neither changes the engine's calls, order or results.<br>**Evidence:** unit tests: the same scope and targets on both sides; Keep current equals the current weights and cash; Move equals the desk's draft result; an underfunded draft names the account and shortfall; a unit the funding rule leaves out is listed; no model means no panel. |
| **Desk and previews** | **Affected (display):** a new panel on Recommendations. The Allocation desk is unchanged. |
| **Store paths** | **N/A:** read-only. **Keep current holdings** reuses #130's existing editor path. |
| **Readiness** | **N/A:** no check is added or changed. |
| **PDF** | **N/A:** unchanged. The approved proposal remains what the PDF prints. |
| **Copilot and connector** | **N/A.** |
| **Backups, transitions, alternatives** | **N/A:** the comparison isn't stored. Saved alternatives are unchanged. |
| **Money semantics** | **Affected (display):** weights are the desk's own, in percent of the same scope total. Cash and shortfalls are the desk's, in the reporting currency at full cent precision. Off the model is half the sum of the absolute gaps, so a draft that only moves money between two classes counts it once. |
| **Privacy and authority** | **N/A:** fictional data, no AI call. The advisor chooses, approves each recommendation and approves the version. |

## Checks

- Unit tests on the fictional one-account fixture (`tests/support/allocationFixture.ts`): model 60 / 30 / 10 against today's 70 / 25 / 5.
- Browser evidence on an isolated `*.localhost` origin:
  - a funded draft;
  - an underfunded draft, which shows its shortfall;
  - **Keep current holdings** from the panel.
- Required: `npm run typecheck`, `TZ=UTC npx vitest run`, `TZ=UTC npm run eval`, `npm run build`.

## Owner review of d172a45: what the evaluator couldn't apply, and a partial model

**Findings.**
1. **Actions the evaluator couldn't apply were dropped silently.** `evaluateDesk` returns `unresolved` (for example a purchase in another currency with no exchange rate), but the panel read only shortfalls, left-out units and reserves. So a Move side whose purchase never ran could say "funded within each account's cash".
2. **A complete model skipped held classes without a target.** With targets that total 100%, a held class with no target has an implied target of 0%. It was left out of "Off your model". A portfolio of 100% bonds against a 100% equity model read 50 points off, not 100.
3. **A partial model was summed as if complete.** With targets that total less than 100%, the distance covered only the targeted classes, and nothing said so.

**Rule.**
- **Not applied.** Each side lists every action the evaluator couldn't apply, by title, with the evaluator's own reason (`unresolved`). It also lists in-scope holdings with no usable value in the reporting currency (`unvalued`), which the weights leave out.
- **Funding status** on each side:

  | Status | When |
  |---|---|
  | Funded | no shortfall, nothing left out, no reserve breached, nothing unapplied, nothing unvalued |
  | Not funded | a shortfall, a left-out unit or a breached reserve, each with its account and amount |
  | Can't be verified | an action wasn't applied or a holding can't be valued. Each reason is named, because the cash it would move isn't in the result. |

  When both a shortfall and an unverifiable item apply, both are shown.
- **Model completeness.** Targets totalling 100% (±0.05, the desk's own tolerance) make a **complete** model:
  - every held class without a target is shown with an implied 0% target;
  - each class counts toward "Off your model".

  Below 100% is a **partial** model:
  - the panel says "Partial model: targets cover X% of the scope";
  - the overall distance is withheld (shown as "not shown for a partial model");
  - each targeted class still shows its weight beside its target.

  Above 100% is labelled the same way: "Targets total X%, more than the whole scope". The distance is withheld.

### Contract impact note (before editing)

| Area | Impact |
|---|---|
| **Engine and ordering** | **Affected (additive, read-only):** `compareKeepAndMove` adds the following to its result. It still calls `evaluateDesk` twice and doesn't change its calls, order or results.<br>Per side: `notApplied` (from `unresolved`), `unvalued`, `fundingStatus` (`funded`, `not_funded` or `unverified`) and `unverifiedReasons`. `funded` stays and means `fundingStatus === "funded"`.<br>Overall: `model: { kind: "complete" \| "partial" \| "over", targetSum }`. On each row: `impliedTarget`.<br>**Evidence:** regression tests: a purchase in EUR with no EUR/USD rate (Move isn't funded: it can't be verified, and the purchase is named with the evaluator's reason); 100% equity against a 100% bonds portfolio (100 points off, not 50); a partial 60% model (labelled; distance withheld). |
| **Desk and previews** | **Affected (display):** the panel shows the new lines. The Allocation desk is unchanged. |
| **Store paths, readiness, PDF, Copilot, backups** | **N/A:** read-only; nothing stored. |
| **Money semantics** | **Affected (display):** the implied 0% applies only with a complete model. The weights are still the desk's own. No amount is converted without a rate. |
| **Privacy and authority** | **N/A:** fictional data. |

## Owner review of 5e3fbb2: an unvalued holding in scope makes the distance unavailable

**Finding.** The scope's weights leave out a holding with no usable value in the reporting currency. "Off your model" was then measured on the rest as if it were the whole scope. With a 100% equity model, $100 of valued equity and an in-scope bond that can't be valued, both sides read 0.0 points off. Valued at $100, the bond makes it 50.0.

**Rule.**
- When any in-scope holding can't be valued on a side, that side's "Off your model" is unavailable. The panel says why, beside the line: "unavailable until Fictional Bond can be valued in USD". Each such holding is named.
- The per-class weights stay as the desk shows them. Funding is already "can't be verified" for the same reason.
- A holding outside the selected scope is context only: it never enters the weights, so it doesn't make the distance unavailable.

### Contract impact note (before editing)

| Area | Impact |
|---|---|
| **Engine and ordering** | **Affected (additive, read-only):** each side of `compareKeepAndMove` gains `offModelUnavailable: string \| null`. When it's set, `offModel` is null. `evaluateDesk` is unchanged.<br>**Evidence:** regression tests: a 100% equity model, $100 of valued equity and an in-scope EUR bond with no EUR/USD rate gives unavailable on both sides, with the reason. The same bond valued at USD 100 gives 50.0 points on both sides. Control: an unvalued holding in an account outside the selected scope leaves the distance available (0.0 points). |
| **Desk and previews** | **Affected (display):** the panel's "Off your model" line. |
| **Store paths, readiness, PDF, Copilot, backups** | **N/A.** |
| **Money semantics** | **Affected (display):** no distance is stated over a partial denominator. Nothing is converted without a rate. |
| **Privacy and authority** | **N/A:** fictional data. |

## Codex review of 38ae84f: funding the comparison can't verify

**Findings.**
1. **A deleted holding.** When a draft member's linked holding is deleted, the recommendation and its draft membership are kept, marked for review. The evaluator skips the missing holding without an unresolved entry, so Move listed the purchase and said "funded", although nothing was bought.
2. **A reserve that can't be checked.** When an account's designated cash is removed, or the saved reserve's currency no longer matches it, `reserveStatus` reports the reserve as breached with no known balance. The panel then dropped the reserve's own currency and printed it in the reporting currency's symbol: a saved EUR 20,000 reserve read "$20,000.00" in a USD report, unconverted. It was also described as a measured shortfall ("ends below").

**Rule.**
- **Unapplied actions.** A draft action whose linked holding, account or destination account no longer resolves (the shared `unresolvedRecommendationLinks`) is listed under that side's unapplied actions, with its reason: "its holding … was removed, so it isn't applied and moves no cash". Funding is then "can't be verified", never "funded". The evaluator's own unresolved entries are listed first and never duplicated.
- **Unverifiable reserves.** A reserve whose designated cash is missing, is no longer a cash line, can't be valued, or is valued in a currency other than the reserve's is **unverifiable**, not a measured shortfall. Each side lists it under `reserveUnverified`, with:
  - the reserve in its own saved currency, with the code (`EUR 20,000.00`), never converted or relabelled;
  - the reason, for example "its designated eligible cash is valued in USD, but the reserve was set in EUR".

  Funding is then "can't be verified". The evaluator also leaves out an action that would spend from an unresolved rule ("… so this action can't be funded"). That side is then "not funded" for that stated reason. It is still never shown as below the reserve.
- **Measured shortfalls.** "Ends below its … reserve" is kept for a reserve the eligible cash is known to fall below, in the reserve's own currency. That status stays "not funded".

### Contract impact note (before editing)

| Area | Impact |
|---|---|
| **Engine and ordering** | **Affected (additive, read-only):**<br>- Each side of `compareKeepAndMove` gains `reserveUnverified: { accountId, accountName, reserve, reserveCurrency, reason }[]`.<br>- `belowReserve` keeps only measured shortfalls.<br>- `notApplied` adds unresolved draft links.<br>`evaluateDesk`, `reserveStatus` and the proposal engine are unchanged. Unresolved links are read with the existing shared helper; there is no second calculation path.<br>**Evidence:** regression tests, failing before the change:<br>- a deleted bond holding makes the purchase unapplied and Move unverified, with today's cash;<br>- a saved EUR 20,000 reserve with removed cash keeps EUR and isn't "below";<br>- the same reserve on cash valued in USD names both currencies;<br>- control: a USD reserve that the cash falls below is still a measured shortfall ("not funded"). |
| **Desk and previews** | **Affected (display):** the comparison panel's funding line. |
| **Store paths, readiness, PDF, Copilot, backups** | **N/A:** readiness already blocks an unresolved link or funding rule. |
| **Money semantics** | **Affected (display):** a reserve is shown in its own currency, with its code when it can't be checked. Nothing is converted. |
| **Privacy and authority** | **N/A:** fictional data. |
