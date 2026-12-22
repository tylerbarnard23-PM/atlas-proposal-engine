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
