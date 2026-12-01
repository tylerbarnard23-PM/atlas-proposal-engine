# Cloud evidence: "Prepare allocation proposal" on the hosted web app (#119)

Recorded on 1 December 2026 in a Claude Code cloud container: no Electron, no installer, no Windows, nothing on the owner's computer. Fictional data only. The server ran the isolated test provider, so no Anthropic request was made and no key existed.

## Set-up

- **The app:** `npm run build`, then `next start` on the isolated origin `http://hosted.localhost:3975`.
- **Server settings:**
  - `COPILOT_MODE=hosted`, `COPILOT_LIVE_PROVIDER=fake` (the test provider; accepted only on a local `*.localhost` origin);
  - `STRATOVELL_DEV_SIGNIN=1` (local test sign-in only);
  - `DATABASE_URL=pglite:<temporary folder>` (migrated beforehand);
  - a random throwaway `STRATOVELL_CREDENTIAL_KEYS`;
  - `CHROME_PATH` set to the container's Chromium, for main's web PDF renderer.
- **No Anthropic settings:** every `ANTHROPIC_*` variable was removed from the server's environment. The container sets `ANTHROPIC_BASE_URL`, which hosted mode correctly refuses.
- **The browser:** a fresh, in-memory Playwright profile, seeded once with the fictional workspace from `tests/support/allocationFixture.ts` (`cash_and_caution`):
  - holdings: one USD 500,000 account (equity fund 350,000, core bond fund 125,000, cash 25,000);
  - a reviewed brief with a USD 50,000 withdrawal planned within a year.
- **The run:** [`evidence-run.cjs`](evidence-run.cjs) drove the real pages and the page's own requests. Run it as `node evidence-run.cjs <folder holding workspace.json> <repository>`.

## Results: 27 of 27 checks passed ([`results.json`](results.json))

| Step | What was shown | Capture |
|---|---|---|
| Signed out | The labelled scripted demonstration. **Prepare allocation proposal** is disabled, with the reason ("…The scripted example doesn't prepare one.") | [01](01-signed-out-scripted-demo.png) |
| Dev sign-in and session | Started with the page's own controls and a confirmed allowance. The badge names the test provider, not Claude. | [02](02-allocation-preview.png) |
| Preview | A proposed mix: raise cash to 10%, lower equities to 60%, with two funded groups. Nothing is in the workspace. The run counted once in the user's own session (USD 0 for the test provider). | [02](02-allocation-preview.png) |
| Explicit Add | 4 records added, all unapproved. | [03](03-after-add.png) |
| Approval | "Approve all eligible" stays disabled, because test-provider drafts are examples (main's #113 rule). Each record was approved individually. | — |
| Saved version | Version 1, with its fingerprint. | [04](04-review-version.png) |
| Final PDF | Issued by main's web PDF route: 21 pages, carrying the saved version's fingerprint, with no blocked status and the approved proposed mix. | [PDF](05-final-proposal.pdf), [cover](05-final-proposal-cover.png) |
| Meeting view | The same fingerprint. | [06](06-meeting-view.png) |
| Original holdings | Byte-identical in the saved workspace before the run, after the preview, Add, approval, the version and the PDF. | — |
| Below-zero sale | A USD −400,000 "rebalance" of the USD 350,000 equity fund funding a bond purchase: **HTTP 422** ("Approved actions can be carried out as entered"). An archived version approved under the earlier rule: **HTTP 422**. | [JSON](07-below-zero-refusals.json) |
| Stop | After Stop, the allocation action is disabled again and the session reports `stopped`, with runs used 1. | [08](08-stopped.png) |
| Signed out again | The scripted demonstration is back. | — |

## Notes

- **Digits in the PDF's text.** Main's PDF styles use tabular figures (`font-feature-settings: "tnum"`). With this container's Inter font, Chromium writes those digit glyphs with Private Use Area text codes (U+E071–U+E07A for 0–9). They render as ordinary digits, as the cover render shows. The evidence script maps them back before comparing the fingerprint. Copying or searching figures in such a PDF may give odd characters; this predates this branch and isn't changed by it.
- Screenshots are scaled to half size to keep the folder small.
