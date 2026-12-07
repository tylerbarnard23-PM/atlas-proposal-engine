# Keep current or Move toward my model: browser evidence (7 December 2026)

This is the evidence for [RECOMMENDATION_KEEP_OR_MOVE.md](../../roadmap/RECOMMENDATION_KEEP_OR_MOVE.md).

**Setup:**
- **Build:** a local `next start` of this branch.
- **Browser:** fresh in-memory Playwright profiles on isolated `*.localhost` origins.
- **Data:** fictional only. [workspace.json](workspace.json) is the "growth" workspace from `tests/support/allocationFixture.ts` (70 / 25 / 5). The script seeds it with the model 60 / 30 / 10 and the working draft's actions.
- No AI, connector or network call.

**Script:** [walkthrough.cjs](walkthrough.cjs), run as `node walkthrough.cjs <outDir> workspace.json [port]`.

## Results: 9 of 9 checks passed ([results.json](results.json))

| Scenario | What the advisor sees | Evidence |
|---|---|---|
| **Funded draft** (trim USD 50,000 of equity, add USD 25,000 to bonds) | One scope for both sides (Fictional Taxable Account), with the model from the working draft.<br>- **Keep current:** 70 / 25 / 5, 10.0 percentage points off the model, cash $25,000.00, nothing to fund.<br>- **Move toward my model:** 60 / 30 / 10, 0.0 points off, cash $25,000.00 → $50,000.00, funded. | [01](01-funded-draft.png) |
| **Keep current holdings** from the panel | #130's reasoned Keep current editor opens. It can't be approved until the reason is written, and nothing is saved yet. | [02](02-keep-current-from-panel.png) |
| **Underfunded draft** (add USD 40,000 to bonds) | **Move:** cash $25,000.00 → −$15,000.00, "Fictional Taxable Account short $15,000.00", with cash at −3.0%, 13.0 points off the model. **Keep current** stays funded. No page errors. | [03](03-underfunded-draft.png) |
| **Phone (390 px)** | The two sides stack, with no horizontal page scroll. | [04](04-phone.png) |
