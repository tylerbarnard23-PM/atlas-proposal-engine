# Recommendation builder: browser and PDF evidence (7 December 2026)

This is the evidence for the first slice of the Recommendation builder ([design and impact note](../../roadmap/RECOMMENDATION_BUILDER.md)).

**Setup:**
- **Build:** a local `next start` of this branch, with `CHROME_PATH` set to the container's Chromium for the final-PDF route.
- **Browser:** fresh in-memory Playwright profiles on isolated `*.localhost` origins.
- **Data:** fictional only. Each profile is seeded once with [workspace.json](workspace.json), the "growth" workspace from `tests/support/allocationFixture.ts`: one USD 500,000 taxable account holding an equity fund (350,000), a core bond fund (125,000) and cash (25,000).
- No AI, connector or network call.

**Script:** [walkthrough.cjs](walkthrough.cjs). Run it as `node walkthrough.cjs <outDir> workspace.json [port]`. PDF text is read with poppler's `pdftotext`.

## Results: 26 of 26 checks passed ([results.json](results.json))

Re-run on the funding fix (Codex's review of 0102b10): scenarios A to D unchanged, plus E and F below.

| Scenario | What the advisor sees | Evidence |
|---|---|---|
| **Funded edit** (add USD 20,000 to the bond fund) | Beside the action: current value $125,000.00, proposed value $145,000.00, net change +$20,000.00 (+16.00%). Funding account: Fictional Taxable Account, cash $25,000.00 → $5,000.00. | [01](01-funded-edit.png) |
| **Underfunded edit** (USD 40,000) | Before approval: net change +$40,000.00 (+32.00%). Funding account (underfunded): Fictional Taxable Account, short $15,000.00, "Blocks the final PDF until it's funded." Nothing is saved or approved while editing. | [02](02-underfunded-edit.png) |
| **Saved card** | The same sentence: "Underfunded: Fictional Taxable Account short $15,000.00…" | [03](03-underfunded-card.png) |
| **Funded, approved and issued** | The card reads "Funded from Fictional Taxable Account: Cash $25,000.00 → $5,000.00". The final PDF from approved version 1 prints the same figures and the same sentence. | [04 page](04-funded-final-recommendations.png), [04 PDF](04-funded-final.pdf) |
| **Keep current** | It can't be approved until the reason is written; once written, it can. It's saved as an approved, portfolio-wide hold, and readiness lists "Keep current holdings has a reason and no approved changes beside it" as passed. | [05](05-keep-current-editor.png) |
| **Keep current issued** | The final PDF from approved version 1 opens its recommendations with "No changes are recommended" and the advisor's reason. Holdings are unchanged. | [06 page](06-keep-current-final-recommendations.png), [06 PDF](06-keep-current-final.pdf) |
| **Keep current beside an approved change** | The final PDF is blocked: "“Keep current holdings” keeps the current holdings, but 1 other approved recommendation changes them: “Add to the core bond fund”…" | [07](07-keep-current-contradicted.png) |
| **E. A sale funds the purchase** (Codex 1: USD 25,000 cash, an approved USD 20,000 sale, then a USD 40,000 purchase) | Before approval, the editor shows "Funding account: Fictional Taxable Account, Cash $45,000.00 → $5,000.00 with the other approved recommendations". The standalone shortage is shown as information only: "On its own, this would leave Fictional Taxable Account short $15,000.00 of cash; the other approved recommendations fund it, so it doesn't block the final PDF." There's no "Blocks final PDF" badge. The approved card prints the same sentence, readiness passes "Proposed trades are funded", and the issued final PDF prints the same sentence, with no "Underfunded" and no blocker. | [09](09-combined-funded-edit.png), [10 page](10-combined-final-recommendations.png), [10 PDF](10-combined-final.pdf) |
| **F. Two accounts** (Codex 2: approved purchase and sale in Account A, approved USD 10,000 purchase in Account B with USD 1,000 cash) | A's sale card and editor: "Proceeds to Fictional Taxable Account: Cash $15,000.00 → $45,000.00 with the other approved recommendations". B is never mentioned, including in the combined line. Only B's purchase reads "Underfunded: Fictional Second Account short $9,000.00. Blocks the final PDF until it's funded." Readiness fails on "Fictional Second Account short 9,000", and version 1 can't be approved. | [11](11-two-accounts-cards.png), [12](12-two-accounts-sale-editor.png) |
| **Phone (390 px)** | The preview fits with no horizontal page scroll. | [08](08-phone-underfunded.png) |
