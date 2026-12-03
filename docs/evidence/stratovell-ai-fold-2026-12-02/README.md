# Cloud evidence: Claude connection folded into Stratovell AI, with a reviewed sample

Recorded on 2 December 2026 in a Claude Code cloud container, nothing on the owner's computer. Fictional data only. No Anthropic request and no real Claude conversation.

Impact note: [PR #125 comment](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/125#issuecomment-7358553214).

## Set-up

- **The app:** the built app (`next start`) on the isolated origin `http://connector.localhost:3976`.
- **Server settings:**
  - Use in Claude switched on **for this local check only**: `STRATOVELL_CONNECTOR=1`, PGlite migrated to `0002_connector`, and a throwaway key ring;
  - no `COPILOT_MODE`: Stratovell AI shows the guided page because the connector is available;
  - Chromium for the PDF route;
  - no `ANTHROPIC_*` variables.
- **Claude's side:** Claude can't reach this container, so a scripted MCP **test client** stands in for it.
  - It registers a loopback return address, accepted only on a local check, and is labelled a test client throughout.
  - Its decisions are fixed rules, not analysis: raise USD 10,000 of cash from the largest freely saleable equity position, or ask a clarifying question when a material answer is withheld.
  - Claude's Connectors page is intercepted.
- **Two devices, each in fresh browser contexts:** desktop (1360 × 900) and phone (iPhone 13 emulation). Screenshots are prefixed `d-` and `p-`. Phone captures are reduced to 2× and a 256-colour palette to keep the folder small.
- **Script:** [`evidence-run.cjs`](evidence-run.cjs), run as `node evidence-run.cjs <this folder> desktop|phone`.

## Results: 27 of 27 on desktop, 27 of 27 on phone ([`results.json`](results.json))

### Journey A: a new visitor, from Try with a sample to the final PDF and Stop sharing

| # | What was checked | Desktop | Phone |
|---|---|---|---|
| A1 | The landing page offers one action: **Try with a sample**. | [d-a01](d-a01-landing.png) | [p-a01](p-a01-landing.png) |
| A2 | It opens Stratovell AI on the fictional household, "10 of 10 objectives reviewed", with one primary action, **Connect Claude**. | [d-a02](d-a02-stratovell-ai.png) | [p-a02](p-a02-stratovell-ai.png) |
| A3 | One sidebar entry, Stratovell AI. Nothing links to the old Use in Claude page. | | |
| A4 | The API key sits under **Other connection options**, collapsed. | | |
| A5–A6 | With nothing shared, the connection steps are open with the connector's address. **Connect Claude** opens Claude's Connectors page and copies the address. | | |
| A7 | **Consent comes first.** It shows the reviewed brief with nothing withheld, and the exact data has no names or Stratovell IDs. | [d-a03](d-a03-consent.png) | [p-a03](p-a03-consent.png) |
| A8–A9 | Back on Stratovell AI, **Copy the prompt for Claude** leads. The share is listed with **Stop sharing** visible. | [d-a04](d-a04-shared.png) | [p-a04](p-a04-shared.png) |
| A10 | With the reviewed brief, the test client proposes a feasible change on the first visit, with no clarifying question. | | |
| A11–A13 | Stratovell AI notices the returned draft. **Review Claude's proposal** opens this share's own link, and the real holding is named again. **Add** puts it in the working draft, unapproved. | [d-a05](d-a05-review.png) | [p-a05](p-a05-review.png) |
| A14 | After approving the action, the next step is **Approve the version and issue the PDF**. | [d-a06](d-a06-issue.png) | [p-a06](p-a06-issue.png) |
| A15–A16 | The advisor approves a version with every readiness check passing. **Issue final PDF** downloads a real PDF of that version, with the approved action on the real holding. | [d-a07 PDF](d-a07-final-proposal.pdf) | [p-a07 PDF](p-a07-final-proposal.pdf) |
| A17 | After the PDF, **Stop sharing with Claude** leads. Once stopped, the share is gone and its token is refused (401). | [d-a08](d-a08-stop.png) | [p-a08](p-a08-stop.png) |
| A18 | The visitor's own workspace was never created; everything stayed in the sample. | | |

### Journey B: a client with a missing answer: question, answer, fresh consent, same proposal

| # | What was checked | Desktop | Phone |
|---|---|---|---|
| B1 | The old `/use-in-claude` address opens Stratovell AI. | | |
| B2 | One answer, *Ability to absorb losses*, is changed and not yet reviewed. Consent shows it withheld until reviewed. | | |
| B3 | The test client can't assume it, so it asks. The reply carries this share's review link. | [d-b01](d-b01-question.png) | [p-b01](p-b01-question.png) |
| B4 | Answered and reviewed in Client objectives. The continue link returns to Stratovell AI to share the update. | | |
| B5–B6 | **Fresh consent in place on Stratovell AI** shows the reviewed brief with nothing withheld. After sharing, the same proposal waits for Claude, with the prompt to continue. | [d-b02](d-b02-share-update.png) | [p-b02](p-b02-share-update.png) |
| B7–B8 | With the same token, the test client reads the reviewed brief and proposes through the same share. The advisor is back on that same proposal, with Claude's proposal to review. | [d-b03](d-b03-same-proposal.png) | [p-b03](p-b03-same-proposal.png) |
| B9 | Stop sharing works from the same page. | | |

## Notes

- The PDFs' extracted text is kept beside them (`*-a07-final-proposal.txt`). The two PDFs differ only in their version fingerprint and timestamps.
- This evidence uses a test client in place of Claude. The owner-authorized live Claude web test with the fictional sample has not been completed yet.
