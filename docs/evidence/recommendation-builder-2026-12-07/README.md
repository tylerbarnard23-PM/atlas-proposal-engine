# Recommendation builder: browser and PDF evidence (7 December 2026)

This is the evidence for the first slice of the Recommendation builder ([design and impact note](../../roadmap/RECOMMENDATION_BUILDER.md)).

**Setup:**
- **Build:** a local `next start` of this branch, with `CHROME_PATH` set to the container's Chromium for the final-PDF route.
- **Browser:** fresh in-memory Playwright profiles on isolated `*.localhost` origins.
- **Data:** fictional only. Each profile is seeded once with [workspace.json](workspace.json), the "growth" workspace from `tests/support/allocationFixture.ts`: one USD 500,000 taxable account holding an equity fund (350,000), a core bond fund (125,000) and cash (25,000).
- No AI, connector or network call.

**Script:** [walkthrough.cjs](walkthrough.cjs). Run it as `node walkthrough.cjs <outDir> workspace.json [port]`. PDF text is read with poppler's `pdftotext`.

## Results: 15 of 15 checks passed ([results.json](results.json))

| Scenario | What the advisor sees | Evidence |
|---|---|---|
| **Funded edit** (add USD 20,000 to the bond fund) | Beside the action: current value $125,000.00, proposed value $145,000.00, net change +$20,000.00 (+16.00%). Funding account: Fictional Taxable Account, cash $25,000.00 → $5,000.00. | [01](01-funded-edit.png) |
| **Underfunded edit** (USD 40,000) | Before approval: net change +$40,000.00 (+32.00%). Funding account (underfunded): Fictional Taxable Account, short $15,000.00, "Blocks the final PDF until it's funded." Nothing is saved or approved while editing. | [02](02-underfunded-edit.png) |
| **Saved card** | The same sentence: "Underfunded: Fictional Taxable Account short $15,000.00…" | [03](03-underfunded-card.png) |
| **Funded, approved and issued** | The card reads "Funded from Fictional Taxable Account: Cash $25,000.00 → $5,000.00". The final PDF from approved version 1 prints the same figures and the same sentence. | [04 page](04-funded-final-recommendations.png), [04 PDF](04-funded-final.pdf) |
| **Keep current** | It can't be approved until the reason is written; once written, it can. It's saved as an approved, portfolio-wide hold, and readiness lists "Keep current holdings has a reason and no approved changes beside it" as passed. | [05](05-keep-current-editor.png) |
| **Keep current issued** | The final PDF from approved version 1 opens its recommendations with "No changes are recommended" and the advisor's reason. Holdings are unchanged. | [06 page](06-keep-current-final-recommendations.png), [06 PDF](06-keep-current-final.pdf) |
| **Keep current beside an approved change** | The final PDF is blocked: "“Keep current holdings” keeps the current holdings, but 1 other approved recommendation changes them: “Add to the core bond fund”…" | [07](07-keep-current-contradicted.png) |
| **Phone (390 px)** | The preview fits with no horizontal page scroll. | [08](08-phone-underfunded.png) |
