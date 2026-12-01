# Cloud evidence: fixes for Codex's review of #125 (`c4a4964`)

Recorded on 1 December 2026 in a Claude Code cloud container, nothing on the owner's computer. Fictional data only. No Anthropic request and no real Claude conversation.

## Set-up

- **The app:** the built app (`next start`) on the isolated origin `http://connector.localhost:3976`.
- **Server settings:**
  - Use in Claude switched on **for this local check only**: `STRATOVELL_CONNECTOR=1`, PGlite migrated to `0002_connector`, and a throwaway key ring;
  - hosted mode with the isolated test provider and local test sign-in;
  - no `ANTHROPIC_*` variables.
- **Claude's side:** Claude can't reach this container, so a scripted MCP **test client** stands in for it.
  - It registers a loopback return address, accepted only on a local check, and is labelled a test client throughout.
  - It decides with the test provider's fixed rules, ported into the script; they are not analysis.
  - Claude's Connectors page (`https://claude.ai/customize/connectors`) is intercepted.
- **Browsers:** fresh Playwright profiles at desktop (1360×900) and phone (iPhone 13) sizes.
- **The returning advisor's browser** holds "Fictional Allocation Client": one USD account and a reviewed brief.
- **Script:** [`evidence-run.cjs`](evidence-run.cjs).

## Results: 32 of 32 checks passed ([`results.json`](results.json))

| What was checked | Captures |
|---|---|
| **A new visitor, desktop and phone: sample proposal → Claude setup → back to the proposal they chose.** <br>• **Try a sample proposal** opens the fictional proposal, and its banner offers **Try it in Claude**. <br>• On the setup page, **Copy the address and open Claude** (in the first screen) opens Claude's Connectors page in a new tab and copies Stratovell's address. The page says to leave the advanced OAuth fields empty, because Stratovell registers Claude itself. <br>• Consent names the fictional sample and lists only the accounts in the proposal's scope. <br>• The test client's tool result carries **this share's own link**, `/copilot?share=<id>`, which opens that proposal, labelled "Test client example (not Claude)". <br>• The fresh sample has no recorded client objectives, so the honest outcome is a clarifying question: **Answer the question** leads, in the first screen, and opens Client objectives at that question. <br>• The visitor's own workspace key is never created. | [d1 desktop](d1-sample-proposal-desktop.png), [d1 phone](d1-sample-proposal-phone.png), [d2 desktop](d2-use-in-claude-desktop.png), [d2 phone](d2-use-in-claude-phone.png), [d3 desktop](d3-consent-sample-desktop.png), [d3 phone](d3-consent-sample-phone.png), [d4 desktop](d4-returned-proposal-desktop.png), [d4 phone](d4-returned-proposal-phone.png) |
| **A returning advisor's own engagement.** <br>• Consent names it and lists only its one in-scope account. <br>• Its link opens that proposal: **Review proposal**, then **Add**. The drafts are unapproved and labelled test client examples, and **Review and approve** leads on. | [d5](d5-consent-own.png), [d6](d6-own-added.png) |
| **A share made from the sample, opened outside it.** <br>• The link says the proposal was prepared from the fictional sample and loads nothing. <br>• **Open the sample to review it** returns to that exact proposal. <br>• The advisor's engagement stays byte for byte the same through the sample, read on pages that don't load the workspace store. | [d7](d7-link-outside-sample.png) |
| **Several shares.** <br>• Use in Claude lists each share with its own **Review proposal** link. <br>• A stopped share's link says it was stopped or expired and loads nothing; its token stops working. <br>• The other share's link still opens its own proposal. <br>• After a change to the engagement, the link shows the proposal as stale: share again to continue. | [d8](d8-shares.png), [d9](d9-stopped-link.png) |
| **The question, and a browser that blocks copying.** <br>• `/copilot?q=…` → **Continue in Claude** carries the question into the prompt to copy into Claude. <br>• With copying blocked, Claude still opens and the address is selected for copying by hand. | [d10](d10-copy-fallback.png) |

## Covered by tests, not by this browser run

`tests/connectorReview.test.ts` (12) covers one finding per block:

1. **Scope.** Two distinct accounts with one in scope, a liability account excluded by default, and two alternatives with one active. An over-full upload is cut down to the same set on the server. An empty scope is refused.
2. **Nested text and metadata.** Valuation providers and notes, who approved a value, strategy and sleeve review notes, earlier AI rationale, unreviewed brief free text and private notes are all removed. The engagement metadata is sealed, and the alternative's name never leaves the browser.
3. **Import completeness.** A total mismatch, an unreadable row and a reconciled import give the same `imports_complete` through both portfolio overviews, without the statement's name.
4. **Review links.** Two returned proposals for the same client and different alternatives, plus revoked, waiting, other-engagement and sample states. A clarifying question leads to answering it, not to starting over.
6. **Continue in Claude.** The Connectors URL, the prompt, the copy fallback and the share links.

`tests/connector.test.ts` (22) covers finding 5:
- `client_id` and `redirect_uri` are required at code exchange, without using the code up when missing.
- Only the originating client may refresh.
- "Returned via connector · model unverified" origins go through review → Add → approve → version → final PDF, and the saved version lists them separately.

## Still outstanding

A real Claude web conversation on an approved, publicly reachable HTTPS preview with an isolated database and fictional data, through to an advisor-approved PDF and Stop sharing. It needs the owner's approval. The production connector stays off.

Screenshots are scaled down to half size.
