# Task 8: Stop sharing, explained (impact note, written before code)

Plan: Task 8 of [the redesign plan](../superpowers/plans/2026-12-10-stratovell-redesign-plan.md), refined by the owner's requirements of 13 December 2026. It stacks on Task 7b (`claude/deliver-versions`).

## Today (at Task 7b's head)
- "Stop sharing" ends the share at once. It is a single click, from the share's row under Claude connection or from the Proposal screen's "Stop sharing with Claude" step. Nothing says what happens next.
- The server side is already strict, and it stays as it is:
  - `revoke` deletes the grant with its tokens and draft.
  - A later or retried update is refused as ended (`tests/connectorRevision.test.ts`, "revocation: …"; `tests/connector.test.ts`, "Stop sharing, revoking the refresh token, or the 24-hour expiry each end the share …").
  - `stopSharing` clears the share's waiting copies from this browser's outbox once the server answers.
- Deliver doesn't say that Claude can still read the engagement.

## What changes
1. **One confirmation, `StopSharingDialog`, used by every Stop sharing control.** That covers the share row, the Proposal screen's step, and Deliver (below). Its title is "Stop sharing with Claude?", followed by four lines:
   - "Claude loses access to this engagement right away."
   - "The Claude conversation has to sign in to Stratovell again before it can reconnect."
   - "Recommendations you added and versions you approved stay in Stratovell."
   - "An update still waiting to be shared can't restore it."

   It has two buttons. "Keep sharing" has the focus when the dialog opens, and Escape does the same. "Stop sharing" calls the existing `stopSharing`. Focus stays in the dialog and returns to the control that opened it.
2. **After stopping:** a status line names the time and repeats what stays:
   - "Sharing stopped at <time>. Claude can't read this engagement. Your recommendations and approved versions are unchanged."
   - Sharing again is the usual Proposal step. Nothing is restored automatically.
3. **Deliver:** while this engagement is shared, a short card reads "Claude can still read this engagement". It offers Stop sharing through the same dialog.
4. **A failed stop changes nothing.** The dialog stays open with "Stratovell couldn't stop sharing. Nothing changed; try again."

## Unchanged
- The server's revoke and its protections. The outbox clean-up is done by `stopSharing`.
- No new server call. No change to Claude's tools: Claude can't stop, approve or issue.
- Recommendations, drafts, approved versions and PDF history aren't touched by stopping. The Proposal screen already clears only the returned proposal it was showing.

## Contract impact checklist
| Area | Impact |
|---|---|
| Engine and ordering, desk, readiness, money | N/A. |
| Store paths | N/A: no store write. |
| Copilot and connector | **Evidence:** the existing revocation tests still pass, and the PostgreSQL release gate runs them. |
| Backups, transitions, alternatives | N/A. |
| Privacy and authority | **Evidence:** the dialog sends nothing until it is confirmed. Revocation is server-side; no copy kept in this browser can bring the share back. |

## Tests (`tests/stopSharing.test.ts`)
- The dialog lists the four consequences, exactly, and offers Keep sharing and Stop sharing.
- Confirming calls `stopSharing` once and reports the time. Cancelling calls nothing.
- A failed stop keeps the dialog open with the error and reports nothing stopped.
- Stopping leaves recommendations, approved versions and PDF history unchanged (store before and after).
- The browser run covers Deliver, the share row, Escape and focus.
