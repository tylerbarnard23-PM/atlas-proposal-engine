# End-to-end acceptance: the Okafor engagement on the four-stage application

This run uses the fictional Okafor household and the real connector. The labelled MCP test client stands in for Claude; it is scripted and calls no model, so there is no real Claude call. The app runs on an isolated `proposal.localhost` origin with its own PostgreSQL database per run, from a `next start` build of the Task 8 branch (stacked on Task 7b and Task 7).

`e2e.cjs` passed 23/23 on desktop (1440×900) and 23/23 on mobile (iPhone 13).

| # | Step | What is checked |
|---|---|---|
| 1 | Statement upload, client objectives | Onboarding with the fictional statement PDF. |
| 2 | Portfolio review | From Accounts, the next step's Show me adds `?review=1` and focuses "Confirm all without flags". |
| 3 | Claude connection | The test client signs in and the advisor authorizes the share. The page shows "Awaiting Claude", with "Continue in Claude" as the next step. |
| 4 | Clarification | Claude's question takes precedence: "Answer Claude's question" is the next step on every stage, and it is answered on the Proposal screen. |
| 5 | Share answer, continue in Claude | After a reload: "Awaiting Claude" and "Continue in Claude". The earlier question is never shown as answered. |
| 6 | Failed update | After a refused update, "Retry sharing the update" is the next step elsewhere. It leads back to the share control, and Retry shares the update. |
| 7 | Returned proposal | After the advisor returns from Claude, through rail navigation and after a reload, the page shows "Draft ready for review" with "Review Claude's draft" as the next step. |
| 8 | Recommendation approval | The advisor adds the proposal and approves it. The status reads "Approved" and the Proposal stage is done. Deliver then shows "Approve version 1" in both the next step and the pill. |
| 9 | Approved version | Version 1 approved; the pill reads "Ready to issue version 1". |
| 10 | Client PDF, advisor record | The client proposal carries the version's fingerprint. The pill reads "Version 1 issued", the next step "Present version 1", and Deliver is done. The advisor record is recorded as such. |
| 11 | Facts changed after approval, historical reprint | After the time horizon changes, the screen reads "Changed after approval". The pill stops saying issued and Deliver isn't done. A reprint of version 1 carries version 1's fingerprint. |
| 12 | Stale proposal resolved | The re-review note is opened from the next step. Version 2 is approved and issued; version 1 stays under Previous approved versions. |
| 13 | Stop sharing | See the details below. |
| 14 | After stopping, reload | Still true: "Version 2 issued", the version 2 fingerprint, and the approved recommendation. The proposal reads "Delivered", with "Present version 2" as the next step. No Claude access card remains. |

Step 13, Stop sharing, from Deliver:
- The dialog lists the four consequences, and Keep sharing has the focus.
- Escape keeps sharing and returns the focus to Stop sharing.
- A failed stop keeps the dialog open with "Nothing changed", and Claude can still read.
- Once stopped, the page shows the time and what stays. The test client's token is refused (401), so the conversation has to sign in again.

Screenshots: `desktop/` and `mobile/`. Before-screens for each task are in `../proposal-stage-2026-12-13/before-*` (Task 7) and `../deliver-versions-2026-12-13/before-*` (Task 7b).

Run: `bash p7-run.sh <worktree> <db> e2e.cjs <outDir> <desktop|mobile>` after `npm run build`.

Not covered here, and covered elsewhere:
- **A pending update that tries to restore a revoked share.** The server refuses it. This is tested on real PostgreSQL in `tests/connectorRevision.test.ts` ("revocation: … a later update or a retried one is refused as ended").
- **The sharing outbox being cleared on stop** (`stopSharing` → `endShare`). Tested in `tests/shareStatus.test.ts`.
