

## As built
- **Engine:** `src/engines/readinessTasks.ts` exports `READINESS_TABLE` (all 24 codes), `readinessTasks(checks, brief)` and `READINESS_STAGES`. Today no code maps to Deliver: every failing check is resolved on a Client, Portfolio or Proposal page. The Deliver group appears when a future check needs it.
- **Hook:** `useWorkspaceReadiness()` returns `{ checks, failing, ready, view }`. The optional and informational counts come from `clientBrief(client)`.
- **Panel:** `src/components/proposal/ReadinessPanel.tsx` (`data-testid="readiness-panel"`, `data-count`). Each item's reason is in a closed `<details>`. When ready, the panel offers "Approve a version" (Review) or the page's own next step.
- **Pill:** "Final PDF: N to resolve". Its menu lists the same items by stage. When ready it reads "Ready for the final PDF" and opens Review, where a version is approved.
- **Final usability task 7 ([FINAL_USABILITY.md](FINAL_USABILITY.md)):** before any account or holding the pill reads "Start by adding a statement" (no count) and opens the statement step. The pill no longer has a menu: while checks fail it opens the one full list, the panel on Deliver › Approve & present (`#readiness`). The PDF tab, Contents and the engagement overview show one line (`ReadinessLine`) with the same count and a link to that list. The evaluator and every gate are unchanged.
- **Removed:** `ReadinessBanner`, `ReadinessChecklist`, the sidebar's per-page numbers and "Ready" badge, Dashboard's "17/20" card, and the "Readiness now" card on Review. The "Show me" nudge moved to `readinessNudge.ts`.
- **Unchanged:** the evaluator, every gate and the final-PDF route (`git diff` touches no file in `src/engines/complianceEngine.ts`, `src/app/api/` or `src/pdf/`).

