# UI polish PR 5 evidence: questionnaire and proposal preparation (24 Dec 2026)

Design note: [UI_POLISH_PR5_PREPARATION.md](../../roadmap/UI_POLISH_PR5_PREPARATION.md). Items 8c, 8d and 8o.

All runs used the fictional Okafor household, imported through onboarding from its two synthetic statements
(`docs/evidence/discovery-confirm-next-2026-12-20/statements/`). They ran in the cloud against a local production build
(`next start`) of `feat/ui-pr5-preparation`, each on its own `*.localhost` origin, so no saved workspace was touched.
Desktop is 1440 × 900; phone is Playwright's iPhone 13. No Claude call, connector or database was used.

## Scripts

| Script | What it does |
| --- | --- |
| `scripts/scout.cjs <desktop\|phone> <port> <tag> <statementsDir>` | Imports Okafor, then lists the visible Prepare, Continue, Draft and Finish actions and every progress count on Client goals, Client objectives and Proposal, before any answer is recorded. |
| `scripts/complete.cjs <desktop\|phone> <port> <statementsDir> <outDir>` | Completes required discovery through Confirm & next (adapted from the Workstream A journey). It then checks that each screen has one Prepare or Continue action: Client goals (guided summary and full view), Client objectives (both views) and Proposal. |
| `scripts/keepsync.cjs <desktop\|phone> <port> <statementsDir> [shotsDir]` | 8o: edits Microsoft in Concentrated positions and in Securities to retain, and checks that the other place follows each time. |

## Results

**8c: one Prepare action per screen** (`complete-*.txt`, `scout-after-*.txt`). Results were the same on desktop and
phone.

| Screen and state | Before (d833ed4, as recorded in the design note) | After |
| --- | --- | --- |
| Client goals, discovery open | Prepare a preliminary draft with Claude ×2 | ×1 (status bar) |
| Client goals, discovery complete, guided summary | Prepare proposal with Claude ×3 | ×1 (summary) |
| Client goals, discovery complete, full view | ×2 | ×1 (status bar) |
| Client objectives, discovery open | Draft a preliminary proposal ×2 | ×1 |
| Client objectives, discovery complete (either view) | Continue to Proposal ×2 or ×3 | ×1 |
| Proposal | Prepare with Claude, plus a Still to resolve link back to it | Prepare with Claude ×1; the step is named as text |

**8d: one count, one line of guidance** (`shots/after-desktop-goals.png`, `shots/after-phone-goals.png`; compare
`shots/base-desktop-goals.png`).

- "0 of 12 required questions complete" in the card header is the questionnaire's only overall count. The outstanding
  list is headed **Still needed**, and the guided step names its section only.
- Each section opens with one line of guidance next to **Review section**.

**8o: Keep and Securities to retain** (`keep-*.txt`, `shots/keep-*.png`). PASS on desktop and phone.

| Step | Concentrated positions: Microsoft | Securities to retain |
| --- | --- | --- |
| 1. Record Microsoft as Reduce gradually | Reduce gradually | (empty) |
| 2. Add "Microsoft Corporation" to Securities to retain | **Keep** | Microsoft Corporation |
| 3. Set Microsoft back to Reduce gradually | Reduce gradually | **(empty)** |
| 4. Set Microsoft to Keep | Keep | **MSFT** (the position's key, as before this PR) |
| 5. Clear Securities to retain | **Undecided** | (empty) |

No page errors were raised in any run.
