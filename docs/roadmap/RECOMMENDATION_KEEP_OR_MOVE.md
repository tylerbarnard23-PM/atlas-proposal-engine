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
