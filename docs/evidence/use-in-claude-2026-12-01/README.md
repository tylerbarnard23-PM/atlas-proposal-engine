# Cloud evidence: Use in Claude (#123, part 2)

Recorded on 1 December 2026 in a Claude Code cloud container, nothing on the owner's computer. Fictional data only. No Anthropic request, no API key and no real Claude conversation.

## Set-up

- **The app:** the built app (`next start`) on the isolated origin `http://connector.localhost:3976`.
- **Server settings:**
  - `STRATOVELL_CONNECTOR=1`;
  - hosted mode with the isolated test provider (`COPILOT_LIVE_PROVIDER=fake`) and local test sign-in;
  - PGlite, migrated to `0002_connector`;
  - a random, throwaway credential key ring;
  - no `ANTHROPIC_*` variables.
- **Claude's side:** Claude can't reach this container, so a scripted MCP client stands in for it.
  - It registers a loopback return address, which is accepted only on a local `*.localhost` check.
  - It follows the test provider's fixed rules (not analysis), and is labelled a test client throughout.
  - Claude's own callback (`https://claude.ai/api/mcp/auth_callback`) is registered only to show Claude's consent page and a denial. That navigation was intercepted, so nothing reached claude.ai.
- **The advisor's browser** was seeded with a fictional engagement, "Fictional Allocation Client": one USD account, a reviewed brief and a private discovery note.
- **Script:** [`evidence-run.cjs`](evidence-run.cjs). MCP requests and responses, with tokens removed: [`mcp-transcript.json`](mcp-transcript.json).

## Results: 44 of 44 checks passed ([`results.json`](results.json))

| What was checked | Captures |
|---|---|
| **Discovery.** `/api/connector` reports Use in Claude as available, with its MCP address. OAuth metadata (RFC 8414) offers PKCE S256 only, public clients and dynamic registration. Protected-resource metadata (RFC 9728) names `/api/mcp`. Without a token, the MCP endpoint answers 401 with `WWW-Authenticate` pointing at that metadata. Registration refuses a return address that is neither Claude's nor a local loopback. | — |
| **Where an advisor finds it.** The landing card says **Available** and links to **Use in Claude**. That page gives the address to paste into Claude's custom connectors and says what is and isn't shared. In a fresh browser, nothing is shared. | [b1](b1-landing-connector.png), [b2](b2-use-in-claude.png) |
| **/copilot for a visitor who hasn't set up an API key.** **Continue in Claude** is the primary action, in the first screen at desktop and phone widths. Its note says "no GitHub account and no API key". **Connect with an API key** stays one click away. | [b3](b3-copilot-fresh.png), [b3 phone](b3-copilot-fresh-phone.png) |
| **Claude's consent page.** It names Claude (claude.ai) and warns the advisor to continue only after choosing Connect in their own Claude account. It shows the engagement held in this browser, offers the fictional sample instead, and lists what is never shared. **Show the exact data** has no private note, client name, account name or advisor details; accounts appear as "Account 1". Opening the page creates nothing. **Don't share** returns `access_denied` with the state and no code. | [b4](b4-consent-claude.png), [b10 phone](b10-consent-phone.png) |
| **Sharing and the connector's tool calls (scripted test client).** The test client's consent page says it isn't Claude. **Share** returns a code. The code and its PKCE verifier give a token pair. `initialize` returns the allocation task's instructions, and `tools/list` the web path's eight allocation tools. A decision before the brief and scope were read is refused; then one decision is accepted, and a second is refused. Nothing returned to the client names the client, account or advisor, or carries the private note. | [b5](b5-consent-test-client.png), [transcript](mcp-transcript.json) |
| **The draft back in Stratovell.** Use in Claude lists the share as the test client's, with "Draft returned". **Review proposal** opens Stratovell AI with the decision, labelled **Test provider example / Test example (not Claude)**, never Claude's. The Review note doesn't call it Claude's. Nothing is in the engagement until **Add**. Added drafts are unapproved and left out of the PDF, and Recommendations labels them as test examples. Observed holdings are unchanged. | [b6](b6-use-in-claude-share.png), [b7](b7-copilot-review.png), [b8](b8-copilot-added.png), [b9](b9-recommendations.png) |
| **Isolation and ending a share.** Another browser lists nothing, gets 404 for the draft, and can't stop the share. The owner endpoint refuses another site. An oversale through a second share isn't feasible. **Stop sharing** removes both shares, and both access tokens and the refresh token are then refused. | — |

## Not covered here

- **A real Claude conversation.** Adding the connector in claude.ai and chatting needs a public HTTPS deployment and the owner's approval. That is a separate milestone, together with any directory submission.
- **Approval, the saved version and the final PDF for a returned draft.** These are covered by `tests/connector.test.ts`, through the store's own actions and the final-PDF route: review → Add → approve → version → PDF with its fingerprint.
- **Expiry after 24 hours, code expiry, refresh rotation, the 30-call cap, sealed storage at rest, and schema readiness per feature.** Also covered by `tests/connector.test.ts`.

Screenshots are scaled down to half size to keep the folder small.
