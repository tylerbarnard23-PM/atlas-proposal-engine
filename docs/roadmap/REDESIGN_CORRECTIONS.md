# Redesign corrections after the independent review of #149, #150 and #151

Branch `claude/redesign-corrections`, stacked on #151 at `b701302fcdb7472ccd96b3c4d19c13eec175eeeb`. Written before any
code, per [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md).

## Findings, as reproduced on `b701302`

1. **Unpinned stop target.** Deliver's Stop sharing passes the live `current.id` into the button; the button reads the
   prop when the advisor confirms. A share-list refresh while the dialog is open (the window regains focus, or another
   tab creates a newer share for the same proposal) changes `current`, and the confirmation revokes a share the advisor
   never saw. The Proposal screen's fix in `b701302` captured the id at render, which still changes on the next render.
2. **Lost revocation acknowledgment.** `confirmStop` treats any non-`stopped: true` answer as "Nothing changed; try
   again." When the server deleted the share but the response was lost, the page says nothing changed while Claude has
   in fact lost access. A retry then gets `stopped: false` (nothing left to delete) and repeats the false message.
3. **One connection against all access.** The dialog says "Claude loses access to this engagement right away." With
   two or more live shares for the client (another proposal, or a second Claude conversation), stopping one leaves
   Claude able to read the engagement, so the sentence is false. There is no way to stop every share for the engagement.
4. **Status surfaces disagree.**
   - Approved and pending recommendations together: status "Awaiting advisor approval"; next action and pill
     "Approve version 1" / "Ready to approve version 1".
   - An issued version that still matches, with new work under way (a pending recommendation, Claude's open question,
     or a returned draft): status "Delivered", next action "Present version N", pill "Version N issued", both stage
     markers done, while the Proposal screen shows work to approve or a question to answer. An approved version freezes
     only approved recommendations, so new pending work never makes it stale.
   - A returned Claude draft prepared before the advisor's latest changes: status "Draft ready for review" and next
     action "Review Claude's draft" while the share control asks to share the update; the pill ignores it.
   - The Proposal screen's own primary (copilot `proposalStep`) reads AI-prepared work only, so a manual pending
     recommendation doesn't stop it offering "Approve the version and issue the PDF" or "Stop sharing with Claude".
5. **Issued version against working proposal.** Because of (4), an issued version and newer work in the working
   proposal read as one state ("Delivered").

## Decisions

- **Pin at open.** `StopSharingButton` copies the share id (or ids) into its own state when the dialog opens. Confirming
  revokes exactly that, and `onStopped` reports it. The dialog names the connection it stops.
- **Verify before claiming.** `confirmStop` revokes, and unless the server answers `stopped: true` it lists this
  browser's shares:
  - share absent → stopped (confirmed by the server); the waiting copies are cleared as for a normal stop;
  - share present → "Claude can still read this engagement. Try again." (the only case that may say nothing changed);
  - list fails → "Stratovell couldn't confirm whether sharing stopped. Check again before you rely on it." The dialog
    stays open with **Check again**, which repeats the same idempotent revoke-then-verify.
  Revocation itself is unchanged on the server (`delete … where id and owner_hash`), so its protections stay.
- **One or all.** A new `engagementShares` lists the live shares for the client open here (every proposal, same sample
  mode, unexpired), with the same matching as `currentShare`. With more than one:
  - stopping one connection says "Claude loses access through this connection" and "N other connections to this
    engagement stay open";
  - Deliver offers **Stop all sharing for this engagement**, whose dialog says Claude loses all access; it stops each
    share with the verified stop and reports any it couldn't confirm.
- **One status, work in hand first.** `proposalStatus` precedence becomes: changed since approval → Claude's open question
  → **Draft out of date** (new: a returned draft while the workspace has unshared changes) → draft ready for review →
  awaiting advisor approval → ready to deliver / delivered (a matching version) → approved → awaiting Claude → not
  started. A matching version no longer hides newer work.
- **Next action** follows the same order: the stale draft asks to share the update; pending recommendations ask to
  approve them (`/engagement/proposal#review`, focusing Approve all eligible) before any version step.
- **Pill.** While readiness items remain it keeps "Final PDF: N to resolve". Once ready, work in hand turns it amber and
  names that work ("1 to approve", "Claude's question to answer", "Claude's draft to review", "Claude's draft out of
  date"), prefixed "Version N issued · " when an issued version still matches, so the issued version and the working
  proposal stay distinct. It never shows green while the status is a work state.
- **Markers.** Proposal is done only at Approved, Ready to deliver or Delivered (unchanged rule, new precedence). Deliver
  is done only when the status is Delivered.
- **Deliver** shows, under an issued version that still matches, "New work in Proposal: … Version N stays as issued until
  you approve version N+1."
- **Proposal primary.** The copilot step's work facts come from the same proposal facts (all pending recommendations in
  the open alternative, the engine's version state), so it can't offer to issue or stop sharing while work is pending.

## Consumers checked

`proposalStatus`/`proposalStrip` (ProposalStage header, Home, StageRail), `nextAction` (NextStep, Home), `readinessPillState`
(Topbar), `StageRail` markers, Deliver page, `CopilotWorkspace`/`ProposalStart`, `ClaudeConnection` rows, the `/copilot`
page (outside the share context the facts fall back to the workspace alone, as today).

## Not changed

No persisted field, store version, backup schema, snapshot fingerprint, server table or connector contract changes.
Calculation engines, consent checks, revision controls and approval gates are untouched; Claude still can't approve or
issue anything.

## Found while verifying (fixed here)

- **Masked IDs in the connection list.** Each share masks the client with its own salt, so the connection list's count of
  "other connections to this engagement" compared raw IDs that never match and always said 0 (the dialog then told the
  advisor Claude loses all access when another connection stayed open). `connectionsLeftOpen` matches shares through this
  workspace with `engagementShares`, the rule Deliver uses. Unit test with salted shares; browser check 8.
- The router-dependent amber pill is its own component, so a static render of the pill (the readiness render test) needs
  no router.

## Results

Browser regression `docs/evidence/redesign-corrections-2026-12-13/run.cjs` (fictional Okafor household, real connector,
isolated `proposal.localhost` origin and database, the labelled MCP test client standing in for Claude):

| Check | b701302 (before) | after, desktop | after, mobile |
| --- | --- | --- | --- |
| 1. stale draft: Draft out of date | FAIL: "Draft ready for review / Review Claude's draft" | PASS | PASS |
| 2. issued + new pending recommendation | FAIL: "Delivered / Present version 1", Deliver marked done | PASS | PASS |
| 3. Deliver names the new work, version 1 still issued | FAIL: nothing named | PASS | PASS |
| 4. pinned stop while another tab connects | FAIL (no stop confirmed) | PASS | PASS |
| 5. lost acknowledgement | FAIL: the share was stopped, the page said "Nothing changed" | PASS | PASS |
| 6. no answer at all | FAIL: "Nothing changed; try again" | PASS: "couldn't confirm", Check again | PASS |
| 7. two connections: Stop all | FAIL (no Stop all) | PASS | PASS |
| 8. one of two from the connection list | FAIL: "loses access to this engagement" | PASS | PASS |

## Seen during verification, left for Task 9

- A recommendation written from the Proposal stage (for example a reasoned Keep current) is saved outside the working
  draft; it isn't part of the proposal until the advisor ticks In draft on the allocation desk. The page says so, but the
  Proposal stage should add it to the working proposal or offer that inline.
- After issuance the Proposal stage's primary becomes Stop sharing and the share control isn't shown, so an update can't
  be shared from Proposal once a version is issued.
- On a phone the client name in the top bar truncates to two letters.
