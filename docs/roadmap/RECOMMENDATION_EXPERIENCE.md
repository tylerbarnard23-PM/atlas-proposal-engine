# PR 7: recommendation experience and documents

Design: [EVIDENCE_BASED_PROPOSALS.md section 6](EVIDENCE_BASED_PROPOSALS.md#6-recommendation-quality-what-the-advisor-sees) and 7.4; plan: [2026-12-13-evidence-based-proposals-plan.md, PR 7](../superpowers/plans/2026-12-13-evidence-based-proposals-plan.md). Stacked on PR 6 ([#163](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/163)). Fictional data only; no Claude call.

## What exists (mapped before code)

- **The allocation card** (`src/components/copilot/AllocationProposal.tsx`) is where the advisor reads Claude's decision and accepts groups into the working draft. It already shows the headline and rationale, the quoted client answers, the mix table (current, proposed, change), each group's legs, its citations (rests on, serves, reasoning, still open, by recorded name), the decision's uncertainties, "changed since Claude saw it", and what the selection produces. It does not show, per group: the before and after of that group alone, the exposure buckets it moves, funding and tax facts, or a restriction check by category. The citations are always open.
- **Restrictions.** `legProblem` blocks buying a holding the client named as restricted. It does not check **restricted categories** (asset class, security type, SEC SIC industry or advisor category) when buying more of a holding already owned; only candidates are checked by category (`candidateRestriction`, 6c-1).
- **The advisor record** (`ProposalPdfTemplate`, `document: "advisor_record"`) traces each approved action to its evidence (value, cost basis, tax treatment, FX) and lists open items. It doesn't print the strategy's citations, Claude's assumptions, judgement and trade-offs, the decision's uncertainties, or an exposure table.
- **The client PDF** (story layout) states the goal, what changes and why per approved action. An approved allocation strategy appears there only as one more reason.
- **Frozen versions.** `SnapshotInputs` already freezes the approved recommendations (with `allocationStrategy` and its `citations`) and the classifications the exposure reads (PR 4). Layout changes are gated by a marker frozen at approval (`deliveryLayout`, `holdingCurrencyLabels`) so an earlier version reprints exactly as approved.

## Impact

| Area | Impact |
|---|---|
| Engine (new, read-only) | **Added.** `groupPaper(inputs, groupLegs, context)` in `src/engines/groupPaper.ts`, using only the shared engines: the group's own before and after by asset class (`evaluateSelection` with that group's legs alone); the exposure buckets it moves in industry, geography and currency, and the largest position before and after (`evaluateExposure` on the desk without and with the group); per leg, the funding (`previewRecommendation`'s funding) and the tax facts (`actionTaxFacts`: tax treatment and cost basis, recorded or not); and the restriction check per leg. No new calculation path, nothing persisted. |
| Restriction check | **Added, advisor-facing.** `legRestriction(client, holding, classification)`: buying a holding the client named is "blocked" (as today); a restricted category is checked against the holding's **verified or advisor-entered** classification (asset class, security type, SEC SIC code or advisor category, each in its own scheme); an AI-suggested or missing classification reads "Can't check: not classified", never "no conflict". Candidates keep `candidateRestriction`. On the card a blocked group can't be selected; a "can't check" group can, with the warning shown. |
| Allocation card (UI) | **Affected.** Each group reads as a working paper: what, why, before and after, funding and tax, trade-offs, the restriction check, and the select box. "Show evidence" opens the cited answers and facts with their source and date (an answer's review date, a holding's value source and date, an account's tax treatment status). Refs, hashes, tool names and validation codes never appear. "Changed since Claude saw it" stays in words. Approval is unchanged; the 12-group card is checked on desktop and phone. |
| Documents, persisted marker | **Affected, additive.** `SnapshotInputs.recordLayout?: "evidence-v1"` (in `src/domain/recordLayout.ts`), set at approval like `deliveryLayout`, covered by the fingerprint, optional in the v13 backup. **Present:** the advisor record adds a "Claude's Reasoning and Evidence" page (per approved strategy: the cited client answers and facts by recorded name, what Claude assumed, judged and traded off, the gaps it named and the uncertainties, each labelled as Claude's and not a recorded fact) and an "Exposure" page (current and proposed by asset class, SEC SIC industry, geography and currency from the frozen holdings and classifications, with each bucket's basis and the coverage); the client PDF's Your Proposal adds "The strategy" in plain language (the approved headline and rationale, and in words whether the approved actions reach the proposed mix). **Absent** (a version approved before PR 7): both documents reprint exactly as approved. No store version change. |
| Final-PDF route | **Affected.** Passes the version's `recordLayout` to the template, as it does `deliveryLayout`. The readiness gates are unchanged. |
| Copilot, MCP, tools | **N/A.** `TOOLS_VERSION` unchanged; Claude sees nothing new. |
| Historical versions and PDFs | **Unchanged** (marker absent). Tested: an earlier version's advisor record and client PDF render the same markup as before. |

## Rulings

- **Restriction categories on the card, not in `legProblem`.** The tool's shared projection carries masked classifications, and a Claude decision is not refused for a category conflict; the card flags it and the advisor can't select that group. Cost if wrong: Claude can propose a category-conflicting purchase of a holding already owned, and the advisor sees it flagged instead of Claude being told.
- **No realised-gain estimate.** No shared engine computes the gain a sale realises; adding one is a financial contract change of its own. The card states the facts the engines give (sale proceeds, cash used, tax treatment and cost basis, recorded or not) and says a gain isn't estimated. Cost if wrong: the advisor works out the realised gain outside Stratovell.
- **The client PDF quotes the approved strategy's own words.** Its headline and rationale were approved by the advisor; no new prose is generated. Cost if wrong: Claude-drafted wording reaches the client, but only after the advisor approved it, as for any recommendation's rationale.

## Tests (planned)

- `groupPaper`: a group's before and after equals `evaluateSelection` of its legs alone; a missing value is "not available", never zero; exposure deltas from the same engine as `get_exposures`; funding and tax facts per leg.
- `legRestriction`: named; each category kind blocked by a verified or advisor-entered classification; AI-suggested and unclassified read "can't check"; the other scheme leaves an industry unchecked.
- Card render: no `@`-hash, ref or tool name in the default view; "Show evidence" lists sources and dates; a blocked group's box is disabled; "can't check" shown.
- Documents: with the marker, the advisor record prints the citations, uncertainties and exposure table and the client PDF prints the strategy; without it, an earlier version's output is unchanged; the fingerprint covers the marker; backup round trip.

## Rulings made during implementation

- **Funding is shown per group, not per leg.** The card shows the cash lines the evaluator moves for the group as a whole (the desk without and with the group), not each leg's standalone `previewRecommendation` funding: a purchase funded by its sibling sale would otherwise read as underfunded. Cost if wrong: an advisor who wants each leg's own funding reads it in the recommendation editor.
- **A restriction is checked on purchases only.** A sale is never blocked by a purchase restriction. Cost if wrong: none found; restrictions on file apply to new purchases.
- **Trade-off and Still open are in the default view**; rests-on, serves, assumptions and judgement are behind "Show evidence".
- **`groupPaper` lives in its own module** (`src/engines/groupPaper.ts`), so the card and tests import it without an import cycle through `allocationProposal`.
- **The record names cited facts from the version's own inputs** (`src/copilot/recordReasoning.ts`, through `citableFacts`, the register Claude's tools read). A fact whose hash no longer matches at approval is said to have changed ("changed after Claude cited it"; a holding or account place "changed before this version was approved"), never renamed. The record is read through the private view: a holding Claude saw by name under a security-specific share reads as "a holding Claude cited" if its private label differs. Cost if wrong: a less specific name in the record, never a wrong one.
- **The record's new pages follow R2** (R3 Claude's Reasoning and Evidence, R4 Exposure). The client PDF states an approved strategy once, under The strategy, and no longer repeats it under Why; a strategy left out of the client PDF (`includeInPdf: false`) isn't named there. Both only with the marker.
- **The exposure basis wording moved to the engine** (`EXPOSURE_BASIS_LABEL`), shared by the Exposure section and the advisor record.

## Progress

- [x] 7a: `groupPaper` and `legRestriction`, and the working-paper card with evidence on demand (desktop and phone, including 12 groups). Tests: `tests/groupPaper.test.ts`, `tests/groupPaperCard.test.ts`.
- [x] 7b: the advisor record's reasoning and exposure pages and the client PDF's strategy, behind `recordLayout`. Tests: `tests/recordLayout.test.ts`; the recorded golden hashes of a historical version still match (`tests/approvedSnapshot.test.ts`).
- Evidence: [docs/evidence/recommendation-experience-2026-12-15](../evidence/recommendation-experience-2026-12-15/README.md). Not done here: a real Claude session (needs the owner's approval) and the Okafor 12-step run (PR 8).
