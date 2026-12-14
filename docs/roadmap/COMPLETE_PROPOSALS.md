# PR 6: complete multi-account investment proposals

Implements EVIDENCE_BASED_PROPOSALS.md section 8 (the owner's 14 December decisions: trade limits, exploratory proposals, advisor-directed and research-assisted selection). Stacked on [#162](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/162). Fictional data only; no real Claude call, no paid data, no live SEC or OpenFIGI call (recorded fixtures).

Three reviewable slices:

- **6a** Limits: 12 groups, 6 legs per group, 40 legs per decision, validated atomically; one-off drafts counted separately; one decision per share revision, an identical retry returning the first.
- **6b** Exploratory versus executable proposals: Claude can mark a decision incomplete, Stratovell marks one it can't evaluate, and neither can be approved as a complete executable proposal.
- **6c** The approved universe and research-assisted candidates: identifiers resolved from recorded fixtures or refused; a candidate is executable only once identified, valued, in a currency, classified, funded and restriction-checked.

## 6a impact note (written before the 6a code)

| Area | Impact |
|---|---|
| Engine and ordering | **N/A.** Groups and legs are checked and sized by the existing desk (`checkGroup`, `groupLegs`, `evaluateSelection`). Only the counts change. |
| Limits | **Affected.** One module of constants (`src/engines/allocationProposal.ts`): `MAX_GROUPS` 4 → 12, `MAX_LEGS_PER_GROUP` 6 (was 4 in the schema), `MAX_DECISION_LEGS` 40 (was the shared 5-record count less the strategy), `MAX_ONE_OFF_DRAFTS` 5 (`draft_recommendation`, now counted on its own; `MAX_DRAFTS_PER_RUN` is retired). A decision over any limit is refused whole, with the limit named, and nothing is saved. Tool descriptions and the agent prompt read the constants. |
| Copilot and connector | **Affected.** `propose_allocation` no longer counts one-off drafts, and `draft_recommendation` no longer counts the decision's records. A second, different decision in the same request (in-app) or on the same share revision (connector) is refused as before; an **identical** retry (same arguments, compared by content hash) returns the first decision's result and saves nothing new. A share whose draft came from an earlier revision still refuses every decision until the advisor shares an update. |
| Request limits | **Affected.** The MCP endpoint's body limit rises from 200,000 bytes to `COPILOT_MAX_BODY_BYTES` (1,000,000), so the largest valid 40-leg decision (every text at its maximum length, three-byte characters) fits; tested. Every other limit is unchanged. |
| Recorded calls and replay | **N/A.** Calls are recorded and replayed as before; a recorded decision from before this change replays unchanged (its counts were lower). An identical retry records no call and no event. |
| Persisted strategy, backups, versions | **N/A.** `groupIds` has no count limit in the backup schema, the snapshot route or the strategy record checks (`strategyRecordProblems`); 41 records stay within the snapshot's 200 recommendations. No store version change. |
| Browser | **Affected (display only).** The allocation card lists up to 12 groups; checked on desktop and phone in 6b's run. |
| Money semantics, readiness, transitions, PDF | **N/A.** Approval is unchanged in 6a. |
| `TOOLS_VERSION` | **Affected.** `claude-led-2026-12-14-limits`: the tool descriptions change. |

Tests: boundary tests at 12 groups, 6 legs per group and 40 legs, each passing; one over each refused whole with nothing saved; one-off drafts at 5 beside a full decision; identical retry versus a different second decision, in-app and through the connector on real PostgreSQL; payload (the worst-case valid input within the MCP body limit) and timing (a 40-leg decision evaluated within a bound) at 40 legs.

## 6b impact note (written before the 6b code)

A decision is **exploratory** when Claude marks it incomplete or when Stratovell can't evaluate one of its groups. It is shown and can be added for review, but it is never approved, so it can't become, or be part of, a complete executable proposal. Every other decision is executable as before.

| Area | Impact |
|---|---|
| Tool input | **Affected.** `propose_allocation` accepts an optional `incomplete: { reason }` (at most 600 characters) with `propose_changes` or `maintain_current_mix`. A question can't carry it (it proposes nothing). The zod schema, the JSON `input_schema` and the description agree. |
| Engine | **Affected.** `legUnevaluable` (in `src/engines/allocationProposal.ts`) names what Stratovell can't evaluate for a leg: no such holding (unidentified), no usable value in the reporting currency (unvalued, or a missing exchange rate), or a holding whose value the advisor hasn't confirmed (`advisorVerification` `unverified`, unreviewed). A group with such a leg is reported as not feasible, as today, and makes the decision exploratory. Eligibility problems (retain, restricted, lock-up, funding, unreviewed restrictions) are evaluated results, not exploratory: they keep today's behaviour. |
| Persisted records | **Affected, additive.** `AllocationStrategy.exploratory?: { claude: string \| null; stratovell: string[] }` on the strategy record, and `allocationLeg.exploratory?: true` on each of its legs, so every guard is local to the record. Absent means executable: every existing record, approved version and backup reads exactly as before. No store version or migration. The v13 backup schema (unreleased in this stack) accepts both fields as optional, and a backup with them still restores. |
| Approval | **Affected.** `guardApproval` (single approve) and `approveAllRecommendations` never approve an exploratory record. The Proposal screen shows why in place of Approve. |
| Readiness and the final PDF | **Affected.** New check `allocation_executable`: it fails while an approved or in-PDF record is exploratory (for example one restored from an older backup). The browser and the final-PDF route use the same evaluator, so neither can deliver one. Historical approved versions and PDFs are frozen and unchanged. |
| Copilot card and connector | **Affected.** The allocation view carries `exploratory`. The card labels the decision "Exploratory" with who marked it and the reasons. The tool result tells Claude it was saved as exploratory and why. The connector draft carries the same view. |
| Sharing (MCP inputs, mask) | **N/A.** No new field is shared with Claude. A recorded strategy's projection is unchanged. |
| Money semantics, versions, PDF content | **N/A.** An exploratory record is never approved, so it never enters a version or a PDF. |
| `TOOLS_VERSION` | **Affected.** `claude-led-2026-12-14-exploratory`. |

Ruling (6b): "unvalued" in this engine means a missing exchange rate, and a missing rate already pauses every sizing decision before any group is evaluated: the decision is refused whole and nothing is saved, which is stricter than exploratory. `legUnevaluable` still names it as a defence, but the exploratory path is reached for unidentified and unreviewed securities and for Claude's flag. Cost if wrong: a decision with an unvalued security gives no exploratory preview, only the refusal that names the rate to add.

Tests: Claude's `incomplete` flag makes the strategy and legs exploratory. An unvalued, missing-FX, unknown or unverified leg makes the decision exploratory. An eligibility refusal doesn't. Neither approve path approves an exploratory record. Readiness fails for an approved exploratory record restored from a backup. A v13 backup with the fields restores, and one without them is unchanged. The card shows the label and reasons. The connector tool result names it.

## 6c impact note (written before the 6c code)

Implements EVIDENCE_BASED_PROPOSALS.md 8.3 and the candidate row of the 5.4 sharing-mode table. Claude can propose a security the client doesn't hold. It can never invent one: a named candidate must resolve from public identifiers. A candidate stays exploratory (6b) until the advisor has reviewed it. There are three sub-slices, each reviewable on its own:

- **6c-1, engine and tools:** research-assisted and described candidates, identifier resolution recorded with the call, candidate gaps, the restriction check, approval and readiness gates, and the store action that records the advisor's review.
- **6c-2, advisor review:** the candidate review panel on Proposal › Review and compare, on desktop and phone.
- **6c-3, approved list:** the advisor-maintained approved list (store and editor), its projection into a share with the consent page showing it, and legs that buy from it.

| Area | Impact |
|---|---|
| Tool input (6c-1) | **Affected.** New allocation-task tool `resolve_security { identifier: { type: ticker \| isin \| cusip \| figi, value } }`. A decision leg may be a buy of a candidate instead of a holding: `{ candidate: "candidate.C<n>" \| { description, asset_class }, account_id, change: "increase", amount }`. A candidate can only be bought. Its account must be in scope. The zod schema, the JSON `input_schema` and the description agree. The 12/6/40 limits count candidate legs like any other. |
| Resolution (6c-1) | **Affected, new.** A resolver behind `STRATOVELL_SECURITY_DATA`: `live` uses the PR 3 adapters (OpenFIGI identifiers only; SEC EDGAR only with the configured contact); `recorded` uses committed synthetic recorded responses (`src/securityData/recorded/`, fictional tickers); anything else is off, so a lookup is "couldn't be checked". Only the identifier Claude gave is sent, never client data. A candidate resolves when OpenFIGI returns exactly one composite FIGI or SEC EDGAR lists the ticker. Not found and ambiguous are refused, so the candidate can't be used. OpenFIGI descriptive fields are still dropped at the parse boundary (L3). The issuer name and SIC come from SEC EDGAR only. |
| Determinism and the connector (6c-1) | **Affected.** The async loops resolve before `executeTool` runs (web agent, demo, connector). The result is put on the context (`ctx.resolutions`), never in the model's arguments, so it can't be forged. The connector records it with the call (`RecordedCall.resolution`, inside the sealed calls blob, so no database migration), and replay uses the recorded result. A share therefore never re-asks a source or changes its answer. |
| Sharing modes (6c-1) | **Affected.** In a private share (and in the in-app run, whose snapshot is private unless the advisor named securities), `resolve_security` is refused. Claude may only describe a candidate, which the advisor identifies (5.4 table). In a security-specific share, Claude may name one by identifier. No new client field is shared. The 6c-3 approved list is projected masked in private mode and named in security-specific mode, and the consent page shows it. |
| Persisted records (6c-1) | **Affected, additive.** `ProposedDestination.candidate?: { origin: "research" \| "described"; identifier?; resolution?; description?; suggested: { assetClass; securityType? }; review? }`. The review is `{ identifiedAt; valuation: { price, currency, asOf, source }; classification: { source: "sec_edgar" \| "advisor"; assetClass; securityType; industry? }; reviewedAt }`. Absent means an ordinary D2 destination, so every existing record, version and backup reads exactly as before. The v13 backup schema (unreleased in this stack) accepts it as optional. No store version change. |
| Engine (6c-1) | **Affected.** `candidateGaps(rec, client)` lists what keeps a candidate leg from being executable: identification not confirmed (a described candidate also needs an identifier), no valuation input (price, currency, date, source), no classification from SEC EDGAR or the advisor (Claude's suggested class never counts), and the restriction check. The restriction check covers: the restricted-securities list (by identifier, ticker or issuer name); restricted categories (asset class, security type, SEC SIC industry), where "can't check" while a needed classification is missing counts as a gap; and "restricted investments not reviewed". Funding stays with the shared evaluator (`destinationProblem`, `candidateProblems`) on the reviewed destination. `isExploratory(r, recs)` is exploratory when a stored 6b marker is set, or when the decision has a candidate leg with a gap. It is computed, so a reviewed candidate becomes executable without rewriting the record. |
| Approval, readiness, final PDF (6c-1) | **Affected.** The single guard, Approve all, bulk approval and `allocation_executable` use the computed `isExploratory`, so the browser and the final-PDF route refuse an unreviewed candidate. Store action `reviewCandidate(recId, review)` validates the review (a positive price, an ISO date, a known currency, a classification source of SEC EDGAR or advisor), sets the destination's currency and asset class from the review, and never approves anything. |
| Money semantics | **Affected, as D2.** A reviewed candidate is a D2 destination purchase sized by its amount and funded from the account's eligible cash. The price is a recorded valuation input for the advisor's record. Units aren't computed, and Stratovell supplies no price, fee, performance or tax figure. |
| Copilot card and connector draft (6c-1/6c-2) | **Affected.** The card lists candidate legs as "New candidate" with the identifier, what resolved it and the gaps. 6c-2 adds the review panel. |
| PDF and versions | **N/A until approved.** An unreviewed candidate is never approved. A reviewed one enters a version as a D2 destination with its review frozen in the record. Historical versions and PDFs are unchanged. |
| `TOOLS_VERSION` | **Affected.** `claude-led-2026-12-15-candidates`. |

Rulings (6c):
- **The universe.** The advisor's models carry asset-class weights or strategy sleeves, not securities, so the advisor-directed universe is the holdings plus the approved list (6c-3). Strategy sleeves stay in the advisor's builder (D2a). Cost if wrong: Claude can't propose a model's sleeve directly.
- **FIGI input.** `figi` maps to OpenFIGI's `ID_BB_GLOBAL`. The public route keeps ticker, ISIN and CUSIP.
- **Unavailable versus unresolved.** A source that is off or can't be reached is refused with "couldn't be checked", not "doesn't exist". Claude can still describe the candidate. Cost if wrong: with data off, no named candidate is possible, only described ones.

## Progress

- [x] 6a: limits, separate one-off count, identical retry (in the app and through the connector), MCP body limit. Tests: `tests/proposalLimits.test.ts`, the identical-retry case in `tests/connectorRevision.test.ts`. Advisor-facing: the 12-group card on desktop and phone is checked in PR 7.
- [x] 6b: exploratory versus executable. Claude's `incomplete.reason` and Stratovell's own checks (an unidentified holding, an unconfirmed value) save the decision as exploratory. Approval (single and bulk) is refused, and readiness `allocation_executable` blocks the final PDF. Advisor-facing: the Proposal review note and the Copilot card, checked on desktop and phone (`docs/evidence/complete-proposals-2026-12-14/`). Tests: `tests/exploratoryProposals.test.ts` and the 6b case in `tests/connectorRevision.test.ts`.
- [ ] 6c-1: research-assisted and described candidates, recorded resolution, candidate gaps, gates, review action.
- [ ] 6c-2: advisor candidate review on Proposal › Review and compare (desktop and phone).
- [ ] 6c-3: the approved list (store, editor, share projection with consent display, legs from the list).
