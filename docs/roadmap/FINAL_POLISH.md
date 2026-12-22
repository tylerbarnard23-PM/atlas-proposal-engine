# Final polish (22 December 2026): design and contract impact note

The owner's independent real-Claude acceptance run of the fictional Okafor household succeeded end to end. The run also found friction, which this phase removes without widening the product. Plan: [docs/superpowers/plans/2026-12-22-final-polish.md](../superpowers/plans/2026-12-22-final-polish.md).

## What the run found

- Claude's recommendations arrive with "Show in client proposal" off. Approve version is then refused ("Approve a recommendation and include it in the PDF") until the advisor ticks every record, seven in the rehearsal.
- Recommendations lists each trade leg as its own card. The trade group Claude reasoned about is only visible in the Claude draft card.
- Targets and the eligible-cash confirmations live on the allocation desk, one screen away from Proposal preparation.
- Missing cost basis can be recorded as Unknown in bulk only from the share check. Tax treatment is suggested only for IRAs.
- Status and guidance:
  - "Claude has the latest update" appears as soon as the update is saved, before the server reports that Claude read it;
  - share status refreshes only on window focus;
  - the next step can ask for an approval before any recommendation exists;
  - Deliver shows the legacy "9 of 10 answered" count;
  - approval instructions remain after a version is approved.

## Approaches considered (Include all eligible)

1. **Default `includeInPdf` to true for Claude's records.** Rejected: it changes what a returned draft means, silently, for every past and future draft, and it is a persisted-default change.
2. **Approve version includes everything it approves.** Rejected: whether the client sees an explanation stays the advisor's separate choice (final usability task 3), and approving should never change it.
3. **An explicit "Include all eligible in the client proposal" action** with a confirmation that lists what it includes and skips. **Chosen.** One press plus a confirmation, the same rules as bulk approval, and nothing approved by it.

## Rules

- **Eligible to include:** in the working draft, not an example, not rejected or excluded, and either already approved or eligible for approval under `bulkApproval` (known origin, sized, not exploratory, not restricted, a Keep current with its reason).
- **Linked groups are all or nothing.** If any leg of a group is ineligible, no leg of that group is included, and the confirmation says why.
- **A record whose explanation is already shown is left as it is.** The action only turns explanations on, never off.
- **Stale confirmation:** the store re-plans when the advisor confirms and refuses if the set changed, as Approve version does.
- **Cost basis in bulk:** only taxable holdings (recorded Taxable, or an unanswered brokerage account, as the share check rules) with no amount and no Unknown. A recorded amount or an earlier Unknown is never touched.
- **Tax-treatment suggestions:** US brokerage, joint, individual and custodial accounts suggest Taxable. Traditional IRA suggests Tax-deferred and Roth IRA suggests Tax-exempt, as before. Other types, and any account outside the US (the account's own country, or else the client's residence), suggest nothing. A suggestion is recorded only when the advisor confirms it.

## Contract impact

| Contract | Change | Consumers checked |
|---|---|---|
| Persisted store (v13) | None. `includeInPdf`, `costBasisUnknown` and `taxTreatment` already exist; only existing actions write them. | store migrations, backup schema (`workspaceBackup`), restore |
| Recommendation fields | `includeInPdf: true` and `updatedAt` written by one new store action | PDF template, readiness `approved_recs`, share payload (`REC_KEYS` carries `includeInPdf`, so the share shows unshared changes as for any edit), Approve version, frozen snapshots (never edited) |
| Readiness | Unchanged checks; only todo wording (PR B) | complianceEngine, readinessTasks, final-PDF route |
| Tax facts | Suggestion table widened; recording unchanged | AccountTaxTreatment, shareChecks, connector tax facts (only recorded values are shared) |
| Calculation | None. Trade-group cards use `groupPaper` (the existing evaluator) | allocationDesk, groupPaper, recEffect |
| Server, MCP tools, migrations | None in PR A or B | n/a |

Historical versions are never rewritten. Approved snapshots keep their own frozen records and counts.

## Municipal bond warning (investigation, Priority 3)

The fictional statement prints the NY State General Obligation 3.5% 2032 bond (CUSIP 64990FAB1) as 200,000 face at 98.85, with a value of $197,700. It states: "Bond quantity is face value; bond price is per 100 of face value." 200,000 × 98.85 / 100 = 197,700, which matches exactly.

- The import records it as fixed income with a CUSIP. `quotedPer100` treats it as quoted per 100, and neither the holding quality check nor the value review flags it.
- The share gives Claude each holding's quantity and price, but not the per-100 convention. Claude's own product (about 19.8 million) then looks wrong against the $197,700 value. That is the warning Claude raised.
- In Stratovell, the value review row prints "200,000 × $98.85" beside $197,700 with no convention.

The finding is a description gap, not a valuation defect. Valuation logic is unchanged. PR B labels the row with its convention. Plugin 0.1.1 (PR #179) tells Claude that bond prices are quoted per 100 of face value, and that it must not recompute values from quantity and price. Sending the convention to Claude as a share field would change the connector payload, so it is left for the owner to decide.

## PR B: workflow guidance and status (impact note)

What was wrong in the acceptance run, and the rule each fix follows:

- **"Share the update with Claude" after approving.** Approving Claude's trades without showing them in the client proposal left the PDF count at zero, and approving changes the workspace fingerprint. So the step went back to Claude. `ProposalFacts` now counts `approvedHidden`: approved, not shown, not excluded. When it is above zero, the next step is the advisor's ("Show the approved recommendations in the client proposal"), and the status is "Awaiting advisor approval", never "Awaiting Claude".
- **"Approve…" before any recommendation exists.** The `approved_recs` check keeps its gate and label. It now carries a detail naming its case: no recommendations yet, none approved yet, or approved but none shown. The readiness item words each case: prepare them, approve one, or show them.
- **"Claude has the latest update" before Claude read it.** `ProposalFacts.retrieved` is true only when the share's server-recorded retrieval names the current revision. Until then, the status line says the update is saved in Stratovell and Claude hasn't retrieved it yet. The status line moved into `proposalStatus.ts` (`proposalStatusLine`) so it is tested beside the status.
- **Refresh on return from Claude.** The share list is read again on window focus, on a back-forward restore, and when the tab becomes visible (a phone returning from the Claude app). Reads within 1.5 s count as one. No timer or polling. The outbox and storage listeners that protect other tabs are unchanged.
- **Competing questionnaire counts.** Every live screen outside the questionnaire now shows the questionnaire's own required count ("All 12 required discovery questions complete"), from the same evaluator: the Proposal brief, the Claude start card, the desk's brief line, Analysis inputs and the client profile pointer. Frozen versions' own records and the PDF templates are unchanged.
- **Approval instructions after approval.** Once an approved version matches the workspace, the Recommendations description says so and gives no approval instruction. The Proposal status line already shows "Ready to deliver" first.
- **Draft warnings against the working proposal.** On Claude's draft card, what Claude flagged as open is split. Items unchanged since Claude saw them are "Still open in Claude's draft". Items the advisor has since changed or removed are "Updated in your working proposal since the draft", with a prompt to check that the change settles it. The draft is never rewritten. The live working paper (cash, tax) already reflects the working proposal.
- **Municipal bond display.** The value review shows "200,000 face × $98.85 per 100" when the existing pricing helper (`quotedPer100` and `quantityPriceBasis`, 2%) finds the per-100 convention. This is display only.

Contracts: no persisted field, store version, migration, server route or connector payload changes. `ProposalFacts` (in memory) gains two fields, and every consumer is updated: the next step, the stage rail, the pill, Home and the engagement summary. `ComplianceCheck.detail` for `approved_recs` is new text; the pass and fail result is unchanged, so the final-PDF route refuses and issues exactly as before.

### Found in the cloud acceptance run (22 December)

The scripted Okafor journey (desktop and phone, real connector, isolated database) found three more defects. Each is also on main.

- **Deliver showed "9 of 10 answered" for a version approved with all 12 required questions complete.** A version that froze the discovery questionnaire now states its required count from the profile it froze, through the same evaluator (`frozenDiscoveryCountText`): "Client discovery frozen in this version: all 12 required discovery questions complete." A version approved before the questionnaire keeps its old wording. This changes display only. The version, its fingerprint and its PDFs are unchanged.
- **After Stop sharing, the strip said Claude was "not used".** `ProposalFacts` gains `claudeDrafted`, which is true when the open proposal holds a recommendation drafted by Claude or through the connector. The Claude step is marked skipped only when there is no share and no such draft. The field is in memory only.
- **On a phone, Deliver widened past the screen after a download.** The confirmation message begins with the file's name, a single word of about 66 characters. That word widened the page to 438 px on a 390 px screen and pushed the Stop sharing dialog off the right edge. The message now wraps (`overflow-wrap: anywhere`).

## Codex review corrections (22 December): trade-group approval integrity

Codex found that a trade group could be approved or included in part:

- **P1, group approval.** In "All recommendations", the group's Approve wrote `approvedByAdvisor: true` to every leg, a rejected leg included. The rejected leg kept status `excluded`, but everything that selects approved records reads `approvedByAdvisor`, so the rejected trade could count again without being reopened. A filtered view had the opposite problem: Approve wrote only the legs in view.
- **P2, Include all eligible.** Rejected legs were filtered out before group completeness was judged, so the remaining legs of a group with a rejected leg could still be included.

**Rule (one place, `src/engines/tradeGroupIntegrity.ts`).** A trade group's members are judged on the complete recommendation set, never on a view. The membership rule is `linked.groupId`, or else the allocation group from `allocationLegGroups`. A group is incomplete when:

- a member was rejected or excluded;
- fewer members exist than its `linked.legs` count;
- or, where the working proposal is the context, a member isn't in it.

**Where the rule applies:**

- **Store guard (`guardApproval`).** It refuses to approve a rejected record: reopening it is an explicit advisor action. It also refuses to approve any member of an incomplete group.
- **New store action `setTradeGroupApproval(groupId, approved)`.** It approves or unapproves every member of the group, read from the complete set, in one write, or writes nothing and returns the reasons. The group card calls it instead of writing the legs one by one.
- **`includeAllPlan` and `approveVersionPlan`.** An incomplete group blocks the whole group.
- **Readiness.** A new check, `trade_groups_whole` ("Trade groups approved whole"), is listed only when an approved or shown record is rejected or belongs to an incomplete group. It reaches Approve version (`buildSnapshot`) and the final-PDF route through `workspaceReadiness`, the existing shared path.

**Contract impact:**

| Contract | Change | Consumers checked |
|---|---|---|
| Persisted store (v13) | None. No field is added. `setTradeGroupApproval` writes the existing `approvedByAdvisor`, `status` and `updatedAt`. | migrations, backup schema, restore |
| Approval | Stricter. A rejected record and any member of an incomplete group can't be approved. Before, a rejected record was approved only through the new group card, which isn't released. | store guard, group card, record card, Approve version, Include all eligible |
| Readiness | One conditional check. Normal workspaces list exactly the checks they listed before, so the readiness of existing versions is unchanged. A partly approved linked group already failed `funding_reserves` through the evaluator, so no existing approved version can carry the new failure. | complianceEngine, readinessTasks, final-PDF route, snapshotStatus |
| Calculation | None. The evaluator still selects records by `approvedByAdvisor`. The guard keeps a rejected record from ever being approved, and the readiness check blocks a version or final PDF if an older backup holds one. | proposalEngine, allocationDesk, approvedSnapshot |

Historical versions and their reprints are unchanged: they keep their own frozen records.

**Acceptance follow-up (22 December).** In the browser run, the advisor rejected one trade of a group, then reopened it. Rejecting takes a trade out of the working proposal, and reopening doesn't bring it back. In the Current draft view, the group then held 1 of its 2 trades but still offered Approve; Approve version refused it. The page now judges a group in that view against the working proposal too (`groupProblem` with the draft's ids). The card says "… isn't in the working proposal: add the whole group or none of it", and its Approve is disabled. The All recommendations view still judges the group on the complete set. No store, persisted or calculation change.

**Codex review of 0338a02 (P2): the shared gate judges a group against its proposal.** The page fix above covered only the Current draft view. In All recommendations, group approval still approved every trade of the group, including one outside the working proposal. Readiness didn't check membership either, so Approve version on Deliver (`buildSnapshot` freezes every approved trade) and the final-PDF route accepted it. A group is now judged against the proposal it belongs to everywhere: the first draft, working proposal first, that holds any of its trades (`owningProposalIds` in `tradeGroupIntegrity.ts`). The rule is used by group approval (`tradeGroupApprovalPlan`), the store guard for single approvals (`approvalIntegrityProblem`), Approve all eligible (`wholeGroupsOnly`), the readiness check `trade_groups_whole` (`issuedGroupProblems` with the drafts readiness already receives), and both views of the page. A workspace saved without proposal membership is judged on the complete set alone, as before. A version's frozen check passes the version's own draft, which holds all its trades, so historical versions and their reprints are unchanged. There is no persisted, store-version or calculation change; tests are in `tests/engines/tradeGroupIntegrity.test.ts` and `tests/recommendations/tradeGroupPage.test.ts`.

**Codex review of 74a9fed (P2): a group no proposal holds.** A group none of whose trades is in any proposal (taken off the desk whole, or every trade rejected and reopened) was judged like a workspace with no membership data, and passed. Taking a group off the desk doesn't unapprove it, so Approve version could freeze it. `owningProposalIds` now returns an empty set when the workspace's proposals are known but none holds the group, and `groupProblem` refuses that group: "Its trade group isn't in any proposal: add the whole group to the working proposal before approving it." Readiness applies membership only once a trade of the group is approved, since a version freezes approved trades only. A group merely shown in the PDF is judged as before. Membership data is absent only when no drafts are given (an older backup sent to the route), and the group is then judged on the complete set. A legacy workspace's working draft is built from its approved records, so its approved groups are inside it. No persisted, store-version or calculation change.

## Codex review correction (22 December): approved-version status on Recommendations (#181, P2)

**Finding.** The Recommendations description said "Version N is approved and matches these recommendations" from a memo that recomputed only when the snapshots, the recommendations or the FX clock changed. A change to another input the version froze, such as recording cost basis, could leave it saying "matches".

**What reached the screen.** The description is shown only when the page is rendered on its own. In the app, `/recommendations` opens the Proposal screen, which embeds the page and hides its description. The visible status there (the status line, the next action, Approve version) already followed `snapshotStatus` on every change. Checked in the browser on the fictional Okafor workspace: after version 2 was approved, recording the missing cost basis on Prepare, or in a second tab on Accounts & Assets, moved every visible status to "changed". So the defect was latent. It is fixed so that the contract doesn't depend on that.

**Fix.** A new hook, `useLatestVersion` (`src/hooks/useLatestVersion.ts`), is the one definition of the latest version's facts: `latestVersionFacts` over `snapshotStatus`, subscribed to the whole workspace. `useNextAction` (the next action, the pill, the stage strip) now reads it instead of its own copy, and so does the Recommendations description.

**Deliver.** Recommendations still waiting for approval are now named on Deliver's approval card, from the shared `ProposalFacts.pending` count. The card links to Approve version on Recommendations (`/engagement/proposal?step=approve`), which approves them together with the version. Deliver gains no approval logic.

**Contract impact.** No persisted, store, migration, route or connector change. No calculation or readiness change. Historical versions and their reprints are unchanged: a test checks that version 1 stays byte-identical and passes `snapshotIntegrity` after the cost-basis change.
