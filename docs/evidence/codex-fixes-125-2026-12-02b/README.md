# Cloud evidence: fixes for Codex's review of `8136cd5` (#125)

Recorded on 2 December 2026 in a Claude Code cloud container, nothing on the owner's computer. Fictional data only. No Anthropic request and no real Claude conversation.

Impact note: [PR #125 comment](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/125#issuecomment-7359396696).

## Set-up

The set-up is the same as [stratovell-ai-fold-2026-12-02](../stratovell-ai-fold-2026-12-02/README.md):

- **The app:** the built app on `http://connector.localhost:3976`.
- **Server settings:** Use in Claude switched on for this local check only, with PGlite and a throwaway key ring; no `ANTHROPIC_*` variables.
- **Claude's side:** a labelled loopback MCP test client stands in for Claude.
- **Devices:** desktop (1360 × 900) and phone (iPhone 13 emulation), in fresh browser contexts.
- **Script:** [`evidence-run.cjs`](evidence-run.cjs), run as `node evidence-run.cjs <this folder> desktop|phone`. `ONLY=A|B|C` runs a single journey.

## Results: 34 of 34 on desktop, 34 of 34 on phone ([`results.json`](results.json))

- **Journeys A and B (27 checks):** rerun unchanged from the earlier recording as a regression check. A goes from the first visit to the final PDF and Stop sharing. B covers a clarifying question, an update shared in place, and the return to the same proposal. Only journey C's screenshots are kept here.
- **Journey C, finding 1 (7 checks):** switching review links in the same tab.

| # | What was checked | Desktop | Phone |
|---|---|---|---|
| C1 | Two separately consented shares of the same proposal. Each test client returns a differently titled proposal, "Proposal A (first share)" and "Proposal B (second share)". | | |
| C2 | A's review link shows A's proposal. | [d-c01](d-c01-share-a.png) | [p-c01](p-c01-share-a.png) |
| C3 | **B's Review link under Claude connection, in the same tab:** the address, headline and groups are B's, with nothing of A's left. A marker set on `window` survives, so the page was not reloaded. | [d-c02](d-c02-switched-to-b.png) | [p-c02](p-c02-switched-to-b.png) |
| C4 | **Back to A's Review link, in the same tab:** A's proposal again, with nothing of B's, and no reload. | | |
| C5 | After switching from A, **Add on B adds only B's action** to the workspace. | [d-c03](d-c03-added-b.png) | [p-c03](p-c03-added-b.png) |
| C6–C7 | Stop sharing is visible for both active shares. Stopping both from the same page leaves nothing shared. | | |

**Against the code before the fix:** with the old behaviour (the page kept whatever result it already showed), journey C failed after the switch to B. B's proposal never appeared because A's stayed on the page. This is the failure Codex reported.

## Unit and store regressions

- `tests/stratovellAiProgress.test.ts`, through the real store:
  - **Reprinting an older PDF:** version 1 is issued, then an action is changed and approved again, then version 1 is reprinted. The step stays **Approve the version and issue the PDF**, not Stop sharing. Issuing version 2 leads to Stop sharing.
  - **Switching alternatives:** alternative B's pending connector actions don't change A's step. On B, the approval link focuses B's actions. After approval, B still has to issue its own PDF: A's version 1 PDF doesn't count for B.
  - **Work just added:** it joins the open alternative and still needs approval after Add changes the inputs.
- `tests/stratovellAiFold.test.ts`:
  - `aiWorkFacts` with an old-version reprint, another alternative's PDF, a PDF with no version, failed and draft PDFs, an action edited after its version, and the correct current version.
  - `shareResultStep` for A → B → A, refreshing the same share, an unavailable share, and an analysis run here.
  - The page clears the previous grant's result, selection, Add state, note and source when the link changes.
