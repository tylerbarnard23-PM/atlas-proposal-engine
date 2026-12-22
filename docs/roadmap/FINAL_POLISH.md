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
