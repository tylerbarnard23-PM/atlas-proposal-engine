# Task 2: one readiness experience (design note, written before code)

Plan: `docs/superpowers/plans/2026-12-10-stratovell-redesign-plan.md`, Task 2. Spec section 11. Stacked on #146 (`claude/question-answers` at `aa893ef`).

## Today (measured on aa893ef)
Readiness reaches the advisor through six surfaces, computed in four places:
- **Top bar pill:** "Final PDF: N to resolve", from `useWorkspaceReadiness`. Its menu groups items by page through `READINESS_FIX`.
- **Sidebar:** a number on each page that holds items, plus "Ready" on PDF Preview.
- **`ReadinessBanner`** on Dashboard, Proposal Builder, PDF Preview and Review: "N items left before the final PDF · each is done on another page: use the buttons here or the highlighted items in the left menu", with a link per page.
- **`ReadinessChecklist`** on the same four pages: every check, passed and failed. Dashboard also shows "Proposal Readiness" as checks passed out of all checks (for example 20/24), a different number.
- **PDF Preview and Review:** their own "N items to resolve" lines.
- **Computation:** Dashboard, Proposal Builder and PDF Preview each call `evaluateWorkspaceReadiness` themselves. The inputs are the same as the hook's.

Contradictions this produces:
- **Missing items in the lists.** Seven codes have no entry in `READINESS_FIX`: `recommendation_links`, `funding_reserves`, `approved_alternative`, `actions_executable`, `allocation_eligible`, `allocation_current` and `strategy_terms`. `readinessSteps` drops them, so with one of them open the pill says "N to resolve" while its menu, the banner steps and the sidebar numbers list fewer.
- **Two kinds of count.** Checks passed ("20/24") sits beside items to resolve ("4 to resolve").
- **The same message repeated.** The banner and the checklist sit on the same page and say the same thing twice.

## What changes
- **One engine, `src/engines/readinessTasks.ts`, groups the shared evaluator's checks.** It is pure and adds no rule. Every code `evaluateWorkspaceReadiness` can emit has an entry:
  - its stage: Client, Portfolio, Proposal or Deliver;
  - the thing to do, in 25 words or fewer;
  - why it matters, in 25 words or fewer;
  - a direct link to the page (and anchor) that resolves it.
  - An unknown code falls back to Proposal and Review & present, with the check's own detail, so nothing is ever dropped.
- **Three kinds of item, kept apart.**
  - **Required:** the failing readiness checks. These and only these gate the final PDF, unchanged. The count everywhere is the number of required items, which equals `checks.filter(c => !c.passed).length`.
  - **Optional:** discovery questions not yet discussed or not yet reviewed (`clientBrief` counts). They improve what Claude and the proposal can rely on; the final PDF doesn't require them today, and this task doesn't make it.
  - **For information:** possible conflicts in the client's answers (`clientBrief().conflicts`). The PDF already lists them for discussion with the client.
- **One component, `ReadinessPanel`,** replaces `ReadinessBanner` and `ReadinessChecklist` on Dashboard, Proposal Builder, PDF Preview and Review. It shows:
  - "N to resolve before the final PDF", or "Ready for the final PDF";
  - required items grouped under Client, Portfolio, Proposal and Deliver, one line each with a Fix link;
  - "Optional (n)" and "For information (n)", collapsed.
  - Why each item matters sits behind the item, on demand.
- **The pill keeps the one count.** Its menu lists the same grouped items with the same links.
- **The sidebar loses its per-page numbers and the "Ready" badge.** The "Show me" nudge still highlights the pages that hold required items. Dashboard's passed-out-of-all count goes.
- **Every page reads `useWorkspaceReadiness`.** The same inputs are no longer evaluated three more times.

## What doesn't change
- `evaluateWorkspaceReadiness`, `evaluateReadiness`, the checks, their labels and details, `readinessOk`.
- The final-PDF route's own gate, `finalIssuanceBlockers`, approved snapshots and their reprints, `approveVersion`, and the Copilot's readiness tool.
- The PDF's readiness appendix.
- Every disabled button and its condition: approving a version and issuing a final PDF still require 0 failing checks, read from the same hook.

## Consumers checked
- **Pill, sidebar, Dashboard, Proposal Builder, PDF Preview, Review:** rewritten to read the engine.
- **Accounts & Assets `?review=1`:** still the landing for holding items.
- **`src/copilot/tools.ts` and the PDF route:** call the evaluator directly; untouched.
- **`READINESS_FIX` and `readinessTodo`:** their text moves into the engine table. The old exports are removed with their last importers.

## Tests (written first)
`tests/readinessTasks.test.ts`:
- every code in `complianceEngine.ts` has an entry;
- why and the thing to do are each 25 words or fewer;
- the required count equals the failing checks, and no item is dropped, including the seven codes listed above;
- each stage holds only its own codes;
- optional and informational items never add to the count;
- a ready workspace has 0 required items whatever its optional items.

A render test shows the panel's groups, links and count.

## Evidence
- The fictional Okafor workspace before and after, on desktop and mobile, on an isolated `*.localhost` origin.
- The same count in the pill, the panel and the disabled final-PDF button.
