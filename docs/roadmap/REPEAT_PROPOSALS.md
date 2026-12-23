# Repeat proposals: one proposal scope from preview to final PDF

## Why

In the owner's real Claude.ai acceptance on 23 December 2026, the test used the fictional Okafor workspace restored on the new address, and plugin 0.1.2. That workspace already held an issued version 1 with 13 approved recommendations.

1. Claude proposed four groups from the current holdings. Stratovell added them to version 1's actions, which were still in the working proposal, and previewed 42.6 / 52.2 / 5.2 instead of 60 / 35 / 5.
2. The tester then took version 1's 13 recommendations off the working proposal and left version 1 itself untouched. Claude's next update then previewed exactly 60 / 35 / 5.
3. Approve version 2 still failed. The final validation kept counting the 13 trades, which were still approved but no longer in any proposal. Each trade group gave the same message, and the message said to reopen a rejected trade that didn't exist.

## Root cause (reproduced on main b0059e0 with fictional data)

Approval is one flag per recommendation (`approvedByAdvisor`). Two definitions of "the proposal" exist:

| Consumer | Which actions it applies |
|---|---|
| Desk preview, Claude's share and tools (`deskActions` "draft", `connectorInputs`, `CopilotContext.desk`) | The working proposal's members |
| Readiness, Approve version, the version snapshot, the workspace final PDF (`evaluateWorkspaceReadiness`, `capture`, `ProposalPdfTemplate`) | Every approved recommendation in the workspace |

Issuing version 1 freezes copies of its actions in the snapshot. The live records stay approved and stay in the working proposal, and nothing marks that version as finished. A new proposal is therefore built on top of the old one (step 1).

Taking the actions off the proposal leaves them approved. The preview no longer applies them, but approval and the PDF still do (steps 2 and 3).

`issuedGroupProblems` reports each orphaned group separately with the same text, and its suffix always mentions a rejected trade.

The probe on main showed the same thing. After version 1, the identical decision was evaluated on top of version 1's actions: both groups had no trades left and the preview showed 59.8 / 35.4 / 4.8. After those actions were removed, Approve version failed with "Its trade group isn't in any proposal" twice, plus the rejected-trade suffix.

## Decision

**One scope.** The proposal being approved is the one alternative holding the approved actions (`reviewedAlternative`, unchanged). An approved version's own actions belong to that version: they join the next one only if they are in the working proposal.

- A new readiness check, `approved_in_proposal`, fails when an action frozen in an approved version is still approved but is in no alternative. It is listed only when it fails. Every other check then judges the workspace without those actions, so the reason appears once.
- With it, the preview, Claude's share, funding, Approve version and the snapshot apply the same set.
- Implementation ruling: the check needs to know which actions a version froze. The browser hooks, Approve version, the snapshot gate and the engagement summary pass the versions. The Copilot tool is sent no versions, so it skips the check. The final-PDF route reads the versions' membership (version number and recommendation ids only) from `state.versions` when a caller sends it, and then refuses for the same reason as the browser. Codex P2 on 487fa18 showed this is needed: an ungrouped version action left out of the proposal fails no group check. Without `versions` the route skips the check, as it skips the alternatives check without drafts.

- Final-release ruling (owner review of 8999e47): a final client document is issued only from an approved version. No supported caller needs a workspace final: PDF preview sends drafts only, and Deliver sends the version's snapshot for the client proposal, the advisor record and the draft copy. A workspace final that passes readiness is now refused with 400 ("issued from an approved version"), so omitting `versions` can't produce a final that includes an action outside the version being issued. The readiness gate still runs first, so a direct caller learns what blocks the workspace (422). Workspace drafts, version finals, advisor records and historical reprints are unchanged. `scripts/testPdf.mjs` (a manual developer script, not in CI) gets the same 400 with `VARIANT=final`.
- An approval outside every draft that no version froze (a legacy workspace, or a record approved on its row without joining the desk) keeps its existing treatment: the desk's Approved view, the trade-group check and the alternative check. Blocking those too would change every such workspace, which this focused fix does not attempt.
- Frozen versions are unaffected. `snapshotDraft` makes every frozen action a member, so historical reprints pass as before.

**Start a new proposal.** This is a new store action, `startNewProposal()`, offered once at least one version exists.

- It sets aside every live recommendation whose ID is in an approved version: approval and client-proposal inclusion are withdrawn, `approved` status returns to `draft` (as Unapprove does), and the record leaves the working proposal.
- Everything else in the working proposal stays, such as Claude's new groups.
- Scope, targets, model pin and funding rules are kept. Holdings are never changed, and no earlier trade is assumed to have been executed.
- Snapshots, their fingerprints and the PDF history are not touched.
- After it, the working proposal starts from the current recorded holdings, and so does Claude's next share.

**Messages.**

- The new check gives one sentence: how many approved actions are outside the proposal and which version they come from. It names the recovery: start a new proposal, add them back, or unapprove them.
- The version's groups are not reported again by `issuedGroupProblems`: readiness judges the trade groups without them. A group no proposal holds that no version froze is still reported, as before.
- Group messages are deduplicated (one line per cause, with how many groups), and the rejected-trade advice appears only when a trade was actually rejected.
- The Approve version dialog offers Start a new proposal in place when that is the fix.

**Claude.**

- The scope overview tells Claude when the working proposal already holds actions, and from which version. It states that the proposed figures include them and that Claude's groups are added after them.
- A share check (optional level) suggests starting a new proposal first when the working proposal still holds a version's actions.
- No tool input, limit or skill changes.

## Contract impact

| Area | Impact |
|---|---|
| Engine and ordering | N/A for calculations: the evaluator, action order and atomic units are unchanged. The engines are only given a consistent set. |
| Desk and previews | Evidence: after Start a new proposal the desk previews only the working proposal's actions (60 / 35 / 5 in the Okafor case). The "approved outside this draft" banner now says this blocks approval instead of "the final PDF still includes them". |
| Store paths | Affected: `src/store/useStore.ts` gains `startNewProposal`. Evidence: one write; snapshots byte-identical; holdings unchanged; a second call changes nothing. Approve, reject, reopen and Unapprove are unchanged. |
| Readiness | Affected: `src/engines/complianceEngine.ts` (`approved_in_proposal`, with a new optional `versions` input) and `src/engines/tradeGroupIntegrity.ts` (deduplication; the rejected-trade advice only for a rejection). The browser hooks, Approve version, the snapshot gate and the engagement summary pass the versions. The final-PDF route passes `state.versions` when sent. Without drafts or versions (the Copilot tool, an older caller) the check is skipped and the trade-group check still refuses orphaned groups. `src/engines/readinessTasks.ts` routes the new code to Recommendations. |
| Copilot | Affected: the scope overview gains `proposal_baseline` (text). Share checks gain one optional item. Snapshot schema, tool inputs and TOOLS_VERSION are unchanged. Demo mode needs no key. |
| Backups | N/A: no persisted field is added or changed; STORE_VERSION stays 13. A restored workspace with an issued version (the production case) is tested through the real restore path. |
| Transitions | N/A: no reference is deleted, redirected or re-approved. Set-aside records stay as unapproved drafts, still linked. |
| Alternatives | Evidence: approvals in one other alternative still pass (`approved_alternative` unchanged); approvals in no alternative fail the new check; mixed approvals still fail as before. |
| Money semantics | N/A: currency, dates, funding and reserves are unchanged; funding is now checked on the same set that is previewed and approved. |
| Privacy and authority | No new service, key, provider, model or paid call. Synthetic data only. The advisor still approves; Start a new proposal approves nothing. |

## Behaviour change to note in the PR

Until now, an approved action outside every alternative was still issued: the banner said "the final PDF still includes them". This change stops that for an approved version's own actions. Such a workspace (version 1's actions taken off the proposal without unapproving them, as in the production acceptance) must start a new proposal, add the actions back, or unapprove them before the next version. Approvals that no version froze are treated as before. Approved versions already issued are not affected.

## Tests

- **Fresh proposal:** version 1 from Claude's two groups, unchanged behaviour.
- **Repeat proposal:** after version 1, Start a new proposal, Claude's second decision, preview 60 / 35 / 5, Approve version 2. Version 2 holds only the new actions, and version 1's record and fingerprint are byte-identical.
- **Manual removal (the production state):** one consolidated reason naming the version and the recovery; Start a new proposal then clears it.
- **Imported backup:** the issued-version workspace through export and restore, then the repeat flow.
- **Genuinely incomplete group:** a rejected leg still blocks, with the rejected-trade advice.
- **Multiple alternatives:** approvals in another alternative still pass, and mixed approvals still fail.
- **Stale share:** a decision for an older revision is still refused after Start a new proposal.
- **Historical reprint:** version 1's snapshot readiness and final-PDF route still pass after the new proposal and version 2.
