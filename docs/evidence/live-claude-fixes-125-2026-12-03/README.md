# The owner's live Claude web test, and the fixes it led to (#125)

Recorded on 3 December 2026. Fictional data only throughout. Production is unchanged and nothing ran on the owner's computer except their own browser.

## 1. The live Claude web test of `663a60d`: passed

The owner authorized one real Claude web test with the fictional Blackwell sample. It ran end to end in the owner's browser and Claude account.

### Set-up

- **The preview:** an isolated, connector-enabled preview of `663a60d` on a Vercel Sandbox, at a public HTTPS address. It stopped by itself at its 45-minute limit (15:25 UTC), and its database went with it.
- **Its server:** its own Postgres (migrated to `0002_connector`), a throwaway credential key, and `STRATOVELL_CONNECTOR=1`.
- **What was absent:** no Anthropic key and no model call from Stratovell.
- **Claude's side:** claude.ai, on the owner's own plan, with the custom connector added under Connectors.

### Results

| Step | Result |
|---|---|
| Try with a sample | Stratovell AI opened on the fictional Blackwell household: 10 of 10 objectives reviewed, one primary action (Connect Claude). |
| Connect Claude | Claude registered itself (dynamic registration). The server recorded client name "Claude", with one return address, `https://claude.ai/api/mcp/auth_callback`. |
| Consent | The owner checked what would be shared and approved it. The server held one grant (created 14:58:37 UTC, 24-hour expiry) with its access and refresh tokens. No authorization code was left unused. |
| Claude's proposal | Claude read the brief and the scope, then returned one decision through `propose_allocation` (summarised below). |
| Review | Claude's review link opened this share's page in the same browser, marked **Currently viewing** with "Draft returned". |
| Add and approve | Add put the actions in the working draft, unapproved. The owner approved them on Recommendations. |
| Readiness | The owner confirmed holding values (one flagged value individually) and the exchange rates. All 23 readiness checks then passed. |
| Final PDF | Issued from **approved version 2**, fingerprint **`2f2bab23ecf75149`**: 27 pages, "Figures are as approved; nothing was refreshed." Claude's actions appear on the real holdings, each Applied and Included. The PDF stays with the owner and isn't committed. |
| Stop sharing | Grants went from 1 to **0** and tokens from 2 to **0**; codes stayed at 0. Claude's client registration remained, which gives no access. A request to `/api/mcp` without a valid token was refused (401). |
| Claude afterwards | In the same conversation, Claude reported that it **could no longer reach Stratovell**. Checked after that attempt, the server still held 0 grants and 0 tokens. |

Claude's decision, as returned:

- **Trades:**
  - Trim Vanguard Total Stock Market ETF by USD 460,000 and add the same amount to MA State General Obligation 4.0% 2031;
  - reduce Bitcoin by USD 385,000;
  - exit Maritime Active Growth Fund — Class A (USD 181,760).
- **Alternative it chose not to recommend:** a deeper option that would have realized large gains.
- **Points it flagged for review:** unknown cost basis, out-of-date prices and exchange rates, and an unreviewed holding.

### Problems the test found

1. **Copying.** "Copy the address and open Claude" opened Claude's tab first, so Chrome refused the clipboard write. The owner copied the address by hand.
2. **The review link.** Claude's review link landed on a **Review proposal** button above the draft, not on the draft.
3. **Percentages.** Recommendations showed a stored weight as `28.018392997732865%`.
4. **Not fixed here, recorded for a follow-up:** Claude's free-text rationale names holdings with share labels in list form, "Holdings 1, 2 and 4" and "Holdings 18 and 9". The mapping back (`src/copilot/connectorMask.ts`) handles "Holding 18" but not these lists, so they reached the client PDF's text. Stratovell's own data isn't exposed; the client document reads less clearly. Fixed afterwards: [share-references-125-2026-12-03](../share-references-125-2026-12-03/README.md).

## 2. The fixes, with Codex's timing case from the re-review of `663a60d`

- **Copying works under Chrome's rule.** The address is copied first, while the page has focus, and then Claude's tab opens (`openClaudeConnectors`).
  - The tab is opened without `noopener` so that a blocked tab can be detected; its link back is cut at once.
  - `copyText` falls back to the older copy command where the Clipboard API refuses.
  - **Manual fallback:** when copying isn't allowed at all, the address is selected in its box for Ctrl+C (Cmd+C), and the page says so as an alert. When the tab is blocked, a plain "Open Claude's Connectors page" link is offered.
- **A review link opens on the draft itself.**
  - The first time a share's draft is shown, the page moves to it and gives it focus. A refresh of the same share doesn't move the page.
  - Add and approval stay the advisor's explicit actions: nothing is added or approved by opening the link.
- **Percentages are rounded for display** to one decimal (`weightsText`) on Recommendations and for the alternative considered on Stratovell AI. A hold's mismatch message shows two decimals.
  - The stored weights, their checks and every calculation keep full precision. The PDF already rounded.
- **Codex's timing case.** A share lookup that answers after Stop sharing, or after a discard, is ignored on both its success and error paths (`shareResponseIgnored`). The stopped draft can't come back.

No financial or persisted contract changes: display, timing and clipboard only. Store v11 is unchanged.

## 3. Browser checks: 11 of 11 on desktop, 11 of 11 on phone ([`results.json`](results.json))

The set-up is the same as [codex-fixes-125-2026-12-03](../codex-fixes-125-2026-12-03/README.md):

- **The app:** the built app on `http://connector.localhost:3976`, with PGlite and a throwaway key ring.
- **Claude's side:** a labelled loopback MCP test client stands in for Claude, and Claude's pages are intercepted.
- **Devices:** desktop (1360 × 900) and phone (iPhone 13 emulation).
- **Script:** [`evidence-run.cjs`](evidence-run.cjs), run as `node evidence-run.cjs <folder> desktop|phone`. `ONLY=G|H|I` runs a single journey.

| # | What was checked | Desktop | Phone |
|---|---|---|---|
| G1 | **Under Chrome's focus rule** (a clipboard write is refused once another tab has opened), Connect Claude copies the address, then opens Claude's Connectors page with no link back. | [d-g01](d-g01-copied.png) | [p-g01](p-g01-copied.png) |
| G2 | The same for Copy the address and open Claude in the connection steps. | | |
| G3 | **Copying refused everywhere:** the address is selected in its box and the page says to press Ctrl+C (Cmd+C on a Mac), as an alert. | [d-g02](d-g02-manual-fallback.png) | [p-g02](p-g02-manual-fallback.png) |
| G4 | **Tab blocked:** the address is still copied, and a plain link opens Claude's Connectors page. | | |
| H1 | **The review link opens on the draft:** it's at the top of the view with focus and its headline is visible. No button press is needed. | [d-h01](d-h01-review-link-lands-on-draft.png) | [p-h01](p-h01-review-link-lands-on-draft.png) |
| H2 | Opening the link adds and approves nothing. | | |
| H3 | A later focus check doesn't move the page again. | | |
| H4 | Add puts the draft in the working draft, unapproved. | | |
| H5 | **Recommendations shows every weight to one decimal** (for example "Equity 28.0%"), while the stored weights keep full precision (28.01839299732865). | [d-h02](d-h02-rounded-weights.png) | [p-h02](p-h02-rounded-weights.png) |
| I1 | **Codex's case:** a share lookup is read from the server before Stop sharing, holding the draft, and delivered after Stop. The draft doesn't come back; the page still says stopped. | [d-i01](d-i01-late-refresh-ignored.png) | [p-i01](p-i01-late-refresh-ignored.png) |
| I2 | The same lookup failing after Stop leaves the page saying stopped, not "gone", with no draft. | | |

**Regression:** the 46 checks of [codex-fixes-125-2026-12-03](../codex-fixes-125-2026-12-03/README.md) (journeys A–F) were rerun on this build: 46 of 46 on desktop and 46 of 46 on phone. They're not re-recorded here.

**Against `663a60d` (desktop):**

- **Copying:** G1–G3 fail (the address isn't copied, or isn't selected for Ctrl+C), and G4 never offers the link.
- **Review link:** H1 fails; the draft sits 1,572 px down, without focus.
- **Rounding:** H5 fails.
- **Timing:** I1 and I2 fail.
- **Unchanged:** H2–H4 pass on both versions, as expected.

## Unit regressions (`tests/liveClaudeFixes.test.ts`, 10 tests; 9 fail on `663a60d`)

- **Copying:**
  - the copy happens before the tab opens, under a Chrome-like focus rule, and the old order fails under the same rule;
  - the address is selected when copying fails;
  - a blocked tab is reported, and the link is offered;
  - the older copy command is used when the Clipboard API refuses.
- **Timing:** `shareResponseIgnored`, and the success and error paths of the share lookup both check it when the answer arrives.
- **Review link:** only the first display of a share's draft moves the page, and nothing is added or approved.
- **Rounding:** `weightsText` shows one decimal without changing the stored values; every display of a strategy's weights uses it.

`tests/connectorReview.test.ts` now expects the new order (copy, then open) and the new fallback text.
