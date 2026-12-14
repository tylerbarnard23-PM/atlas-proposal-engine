# Portfolio › Exposure: desktop and phone acceptance (14 December 2026)

Branch `claude/exposure` (PR 4), local dev server on isolated `exp3-desktop.localhost` and `exp3-mobile.localhost` origins, the default fictional Blackwell household. Desktop 1440×900; phone iPhone 13 emulation. Public-data lookup off (no `STRATOVELL_SECURITY_DATA`), so no request left the machine.

Script: [exposure-accept.cjs](exposure-accept.cjs) (`node exposure-accept.cjs <out-dir>` with the dev server on port 3217). Result: **28 of 28 checks passed** (14 per device).

| Check | Desktop | Phone |
|---|---|---|
| One bar and one figure when the working draft changes nothing | pass | pass |
| Industry labelled SEC SIC, never GICS | pass | pass |
| Unclassified holdings shown as Not available, never zero | pass | pass |
| Funds read "Funds: industry not available"; bonds and cash "Not a single company" | pass | pass |
| Lookup request body carries the identifier only (`{"securities":[{"type":"ticker","value":"AAPL"}]}`) | pass | pass |
| Lookup off explains the way forward (enter it yourself) | pass | pass |
| A one-letter issuer country is refused | pass | pass |
| Manual entry saved as Advisor-entered, with its source shown | pass | pass |
| The advisor's category appears as its own bucket, hatched as advisor-entered | pass | pass |
| Geography uses the issuer country just entered | pass | pass |
| The classification survives a reload | pass | pass |
| #161: a fund with no recorded holdings makes listed securities read "Not reported" through funds, never "none" | pass | pass |
| #161: a home, a private business, an LP interest and Bitcoin read "—"/"none" (no registered fund holds them) | pass | pass |
| #161: the look-through note names the funds with no holdings recorded | pass | pass |
| #161: the draft through-fund column follows the direct draft column | pass | pass |
| Largest positions fit the screen (stacked list on the phone) | pass | pass |
| No horizontal page overflow | pass | pass |
| No page errors (the expected 503 from the disabled lookup excluded) | pass | pass |

Screens: asset class (`*-1`), industry before review (`desktop-2`), the review drawer (`*-3`), after saving (`desktop-4`), industry after (`*-5`), largest positions after the Codex round 1 fixes (`*-8`, rerun on the corrected head: 34 of 34 checks).

Not covered here (by design): current-versus-proposed bars with a changed working draft are covered by `tests/exposureBars.test.ts` and `tests/exposureEngine.test.ts`; the Okafor end-to-end with a changed draft is PR 8.
