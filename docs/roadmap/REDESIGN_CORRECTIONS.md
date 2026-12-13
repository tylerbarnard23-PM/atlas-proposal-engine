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
