# Cloud evidence: Codex's December 2 re-review of #125 (`fe16490`): one visitor, sample to final PDF

Recorded on 2 December 2026 in a Claude Code cloud container, nothing on the owner's computer. Fictional data only. No Anthropic request and no real Claude conversation.

## Set-up

- **The app:** the built app (`next start`) on the isolated origin `http://connector.localhost:3976`.
- **Server settings:**
  - Use in Claude switched on **for this local check only**: `STRATOVELL_CONNECTOR=1`, PGlite migrated to `0002_connector`, and a throwaway key ring;
  - hosted mode with the isolated test provider;
  - Chromium for the PDF route;
  - no `ANTHROPIC_*` variables.
- **Claude's side:** Claude can't reach this container, so a scripted MCP **test client** stands in for it.
  - It registers a loopback return address, accepted only on a local check, and is labelled a test client throughout.
  - Its two decisions are fixed rules, not analysis: first a clarifying question, then raising USD 10,000 of cash from the largest freely saleable equity position.
  - Claude's Connectors page is intercepted.
- **One browser context, desktop size, one fictional visitor:** the sample household, from first visit to the downloaded final PDF.
- **Script:** [`evidence-run.cjs`](evidence-run.cjs).

## Results: 20 of 20 checks passed ([`results.json`](results.json))

| # | What was checked | Capture |
|---|---|---|
| 1 | **Try a sample proposal** opens the fictional proposal. | [e01](e01-sample-proposal.png) |
| 2 | A question **typed** on Stratovell AI reaches the setup page's prompt through **Continue in Claude**. It never appears in the URL, the referrer or the history entry (finding 1). | [e02](e02-use-in-claude.png) |
| 3–4 | Setup names **Register automatically** for Claude's OAuth client choice. One action opens Claude's Connectors page and copies the address. | [e02](e02-use-in-claude.png) |
| 5–6 | **Consent's exact data, and everything the test client reads, have no client or account IDs and no names** (`cli_blackwell`, `acc_ira_jonathan`, "Blackwell Biotech Advisors LLC", the household's names). They carry share-only IDs and labels such as "Holding 1" (finding 2). | [e03](e03-consent.png) |
| 7–8 | The first analysis asks a clarifying question. The reply carries this share's own review link, which opens **Answer the question**; the note says to share the engagement with Claude again afterwards. | [e04](e04-question.png) |
| 9–10 | In Client objectives the visitor records and reviews the material answers and the securities to retain. The continue link offers **Share the updated brief with Claude** (finding 3). | [e05](e05-answered.png) |
| 11–12 | **Fresh consent** on `/use-in-claude/share` shows the reviewed brief that will be shared, with nothing withheld. **Share the update with Claude** returns to the same link, which waits with the prompt to continue. | [e06](e06-share-update.png), [e07](e07-waiting.png) |
| 13–14 | **With the same token**, so the connector already added keeps working, the test client reads the updated, reviewed brief. It decides again through the same share; the change is feasible. | — |
| 15 | Use in Claude's own **Review proposal** link (an in-app link) opens that proposal. Its leg names the real holding again: "Reduce Apple Inc. by $10,000.00 (Blackwell Family — Taxable Brokerage)". | [e08](e08-review.png) |
| 16 | **Add** puts the strategy and its leg in the sample's working draft, unapproved, against the sample's real holding ID. | — |
| 17 | After approving the actions and confirming the sample's own values and rates, the advisor **approves version 1**. | [e09](e09-approved.png), [e10](e10-version.png) |
| 18 | **Issue final PDF downloads** a real PDF ([`e11-final-proposal.pdf`](e11-final-proposal.pdf); text in [`e11-final-proposal.txt`](e11-final-proposal.txt)). It carries the version's fingerprint and the approved "Reduce Apple Inc. by USD 10,000", with no "Holding N", "Account N" or "Active proposal" label. | — |
| 19 | The visitor's own workspace key was never created; everything stayed in the sample. | — |

## Found and fixed while recording

- **In-app links to `/use-in-claude/share`, `/copilot?share=` and `/use-in-claude?q=` lost their parameters.** These pages read `window.location` while rendering, before an in-app navigation had updated the address. They now read Next's `useSearchParams`. Check 15 exercises an in-app link.
- **The analysis's brief check called a withheld answer "not discussed".** It now says "recorded in Stratovell but not reviewed (or changed since review), so withheld from this share" (`tests/connectorConsent.test.ts`).

## Covered by tests, not this run

`tests/connectorConsent.test.ts` (6):
- a withdrawal edited after review is withheld whole and reported as unknown;
- a security to retain is enforced identically through the connector and on the web path;
- the seeded sample's IDs and names never appear in the upload or in any tool output;
- returned actions apply to the right positions;
- a returned strategy is recognised for an unchanged engagement (even with a withheld clarification), and a material edit asks for review;
- the update action, end to end, including its refusals.

Also: `tests/connectorReview.test.ts` (12) and `tests/connector.test.ts` (22), now sharing exactly as the browser does.

## Still outstanding

One real Claude web conversation on an approved, isolated HTTPS preview with fictional data. It needs the owner's approval. Production is unchanged.

Screenshots are scaled down to half size.
