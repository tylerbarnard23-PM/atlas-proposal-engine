# Final polish: Okafor acceptance in the cloud (22 December 2026)

Fictional Okafor household only. Two production builds ran side by side in the cloud, each with its own throwaway PGlite database (migrations 0001–0003), the real connector (`STRATOVELL_CONNECTOR=1`), the test Copilot provider and recorded security data. No real Claude call, no Gateway, no production data.

- **Before:** `main` at `d8a54ee`, origin `before.localhost`.
- **After:** PR B (`claude/polish-workflow-status`, which includes PR A), origin `after.localhost`.

A scripted MCP client stands in for Claude. It registers through OAuth, gets the advisor's consent, reads the five tools, and returns decision 1 (which includes the Microsoft sale). After Microsoft is changed to Keep, it returns decision 2 (no Microsoft trades). The harness is [`journey.cjs`](journey.cjs). Statement import and discovery ran first, through Confirm & next.

## Results

| Run | Checks | Failed |
|---|---|---|
| After, desktop (1440×900) | 22 | 0 |
| After, phone (iPhone 13) | 22 | 0 |
| Before, desktop | 19 (earlier harness) | 1: the next step asks to approve before any recommendation exists |
| Before, phone | 21 | 2: the same, plus Stop sharing's confirm is pushed off-screen (see below) |

Statement import and discovery were the same on both builds and on both viewports:
- both statements reconcile;
- all 12 required questions are complete in 12 Confirm & next steps (32 clicks);
- no question was visited twice.

## Clicks after discovery

| Phase | Before | After |
|---|---|---|
| Prepare (targets 60/35/5, funding, cost basis, tax) | 10 | 10 |
| Share with Claude | 1 | 1 |
| Microsoft → Keep | 6 | 6 |
| Re-share | 2 | 2 |
| **Add, include and approve version 1** | **12** | **6** |
| Download both PDFs | 2 | 2 |
| Stop sharing | 2 | 2 |
| **Total** | **35** | **29** |

The counts are the same on phone and desktop.
- **Before:** the advisor ticks "Show in client proposal" on each of the 7 records, then approves.
- **After:** Include all eligible (one list, one confirmation), then Approve version 1, whose dialog approves the trades together with the version.

## Acceptance criteria (after, desktop and phone)

1. Both statements reconcile.
2. All 12 required discovery questions complete with no repeat visits.
3. Preparation shows the 60/35/5 targets and confirmed funding (`after-desktop-03-targets.png`).
4. Claude receives the 60/35/5 targets and the reviewed evidence (objectives, risk, withdrawal, concentrations), with names masked.
5. Keep on Microsoft marks the old draft out of date. A resend of decision 1 is refused: "This decision is for update 1, but the advisor's latest update is 2".
6. The revised working proposal has no Microsoft sale.
7. Include all eligible, then one Approve version 1 dialog (`after-desktop-09-include-all-dialog.png`, `after-desktop-09b-approve-dialog.png`).
8. Status at each of 12 points: Not started → Awaiting Claude ("saved in Stratovell; Claude hasn't retrieved it yet") → Awaiting Claude ("Claude retrieved the latest update") → Draft ready → Draft out of date → … → Awaiting advisor approval → Ready to deliver → Delivered. No approval instruction appears after approval.
9. Both PDFs issue.
10. Stop sharing makes the connector token return 401. Version 1 is unchanged (status ISSUED, same fingerprint), and the strip keeps "Claude (done)" (`after-desktop-11-stopped.png`).

## Defects the run found, fixed in PR B

- **Wrong discovery count on Deliver.** It showed "9 of 10 answered, 9 reviewed" for a version approved with 12 of 12 required questions complete. It now reads: "Client discovery frozen in this version: all 12 required discovery questions complete."
- **Wrong Claude step after Stop sharing.** The strip said Claude was "not used". It now stays done when the proposal holds Claude's drafts.
- **Page overflow on phone.** After a PDF download, the file name in the confirmation (one 66-character word) widened Deliver to 438 px on a 390 px screen, so the Stop sharing dialog ran off the right edge (`before-phone-10b-stop-dialog.png`, on main). The message now wraps (`after-phone-10b-stop-dialog.png`). The phone page stays 390 px wide, and Stop sharing takes a normal tap.

`before-desktop-01-proposal-start.png` shows main's first next step: "Approve a recommendation and include it in the PDF" before any recommendation exists.
