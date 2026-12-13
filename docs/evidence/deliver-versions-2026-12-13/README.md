# Task 7b evidence: approved versions and delivery

Fictional Okafor household only. Real connector with the labelled MCP test client, the fake provider, an isolated
`proposal.localhost` origin and its own PostgreSQL database per run. No real Claude call.

## Before (Task 7's head, `78a1b9a`): `before.cjs`
Desktop and mobile both record the same three defects:
- **a.** With no version yet, the pill reads "Ready for the final PDF" while the next step is "Approve version 1".
- **b.** A failed final PDF is listed as "Issued … Simulated renderer failure".
- **c.** The advisor record is downloaded but isn't recorded in the version's documents. Documents are told apart only by file name.

After issuing, the pill still reads "Ready for the final PDF" while the next step says "Present version 1".

## After (this branch): `after.cjs`, 17/17 on desktop and 17/17 on mobile
1. **No version yet.** The pill reads "Ready to approve version 1" and the next step "Approve version 1". Deliver isn't done. Show me focuses the Approve button.
2. **Version 1 approved.** The pill reads "Ready to issue version 1", the next step "Download the client proposal for version 1", and the screen "Client proposal not issued yet". Show me focuses Download the client proposal.
3. **A renderer failure.** The screen reads "Not issued. The last attempt failed: …", and the history entry reads "Client proposal failed: …". Nothing reads "Issued".
4. **The server doesn't confirm the document type.** Nothing is downloaded, the attempt is recorded as failed, and the version stays not issued.
5. **The advisor record.** It is recorded as "Advisor record downloaded", carries the version's fingerprint, and doesn't count as issued.
6. **The client proposal.** The screen reads "Client proposal issued", the pill "Version 1 issued" and the next step "Present version 1". Deliver is done, and the PDF carries the fingerprint.
7. **Reload.** Every one of those statements holds.
8. **Present.** It opens the read-only meeting view of version 1, which links back to Deliver.
9. **The facts change after approval** (the time horizon). The screen reads "Changed after approval: client profile, client brief", and the approve card names version 2. Neither the pill nor the next step says issued, and Deliver isn't done. Version 1 keeps its fingerprint.
10. **A reprint of version 1 after the change** carries version 1's fingerprint.
11. **Resolving the re-review.**
    - The next step's Show me opens the re-review note itself. In this run it was the field "Re-review allocation strategies whose facts changed", where before it landed on the Review heading; this branch fixes that.
    - Version 2 is then approved, and version 1 moves to Previous approved versions. It keeps its fingerprint, its issued client proposal and its reprint buttons.

Screenshots: `after-desktop/`, `after-mobile/`, `before-desktop/` and `before-mobile/`. The PDFs are checked with `pdftotext` and then deleted.

Run: `bash p7-run.sh <worktree> <db> after.cjs <outDir> <desktop|mobile>` (the harness from Task 7), after `npm run build`.
