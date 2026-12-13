# Evidence-based proposals implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** structured, reviewed investment discovery; an evidence-referenced MCP interface; a classification layer with current-versus-proposed exposure; and a recommendation view that shows what supports each change. None of it adds a risk score or a second calculation path.

**Architecture:** discovery stays in `src/engines/clientDiscovery.ts`, which gains new questions, states and conditions. It keeps the answer-hash review. A new evidence register (`src/copilot/evidenceRegister.ts`) turns the authorized share into referenced facts for the existing tool set. A new exposure engine (`src/engines/exposureEngine.ts`) reads classifications and the shared evaluator's current and proposed holdings. Everything Claude sees still leaves through the revision-aware share.

**Tech stack:** Next.js, TypeScript, Zustand (persisted), Vitest, the existing connector on PostgreSQL.

**Spec:** [docs/roadmap/EVIDENCE_BASED_PROPOSALS.md](../../roadmap/EVIDENCE_BASED_PROPOSALS.md). Each slice starts only once the decisions it depends on (spec section 10) are approved.

## Global constraints

- Fictional households only. No real Claude call, no paid data, no production migration or deploy. Every PR is a draft, stacked on the previous one.
- One shared evaluator (`evaluateDesk`), one valuation and FX path, one exposure engine. No calculation in pages, hooks, routes or the Copilot.
- Every existing `answerHash` is byte-identical after each migration. Each slice that touches discovery adds or extends the hash-invariant test.
- Unknown is never zero, never "Other", and never a default level.
- Nothing leaves the browser except through the revision-aware share's allowlists. The server re-projection applies the same allowlists.
- Contract impact note committed before code in each slice ([CONTRACT_IMPACT_CHECKLIST.md](../../CONTRACT_IMPACT_CHECKLIST.md)).
- CRLF files are edited with line endings preserved.
- Required before review: typecheck, full tests, eval and build. Browser checks (desktop and phone, isolated `*.localhost` origins) apply where a slice changes something visible.

## Review focus

1. **An older backup restored after the store migration.** The answers keep their hashes and the new questions read "Not discussed". Tested in slice 1.
2. **A share made before the tools change, retrieved after it.** It still works, and its draft's question-id citations are still recognised. Tested in slice 5.
3. **A holding's classification edited between Claude's read and the draft's return.** The citation shows "changed since Claude saw it". Tested in slice 6.
4. **A fund with partial look-through weights, in a proposal that sells part of it.** Proposed exposure scales the weights, never adds a holding, and keeps "not available" proportional. Tested in slice 8.
5. **A category restriction against an AI-suggested sector.** The check reads "Can't check", never "no conflict". Tested in slice 9.

---

## Slice 0: done or in review

- [x] F0 (Client › Goals "Not assessed") and the aggregate tool-limit count: draft [#156](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/156).
- [x] Multiple-client management: draft [#155](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/155).

## Slice 1: answer states and the hash invariant (E3)

**Files:**
- Modify: `src/domain/types.ts`, `src/engines/clientDiscovery.ts`, `src/store/useStore.ts` (store version and migration), `src/engines/workspaceBackup.ts`
- Test: `tests/discoveryStates.test.ts` (new), `tests/clientDiscovery*.test.ts`, backup tests

**Interfaces:**
- Produces: `markUnknown(c, q, note, now)`, `markDeclined(c, q, note, now)`; `QuestionStatus` gains `"unknown" | "declined"`; `answerHash(c, q)` includes `state` only for those two states.

**Steps:**
- [ ] Write `existing answers keep their hash`: fixtures for all ten questions captured at base, hashed before and after migration, and expected to be equal.
- [ ] Write `unknown and declined are reviewable and go stale on edit`, and `Claude's brief lists them as unknown or declined, never as a value`.
- [ ] Run, and watch them fail.
- [ ] Implement the states, the migration (additive, no rewrite) and the backup schema range.
- [ ] Run the focused tests, then the full suite.
- [ ] Commit.

## Slice 2: discovery sections and new questions (E5, E6 for fields)

**Files:**
- Modify: `src/engines/clientDiscovery.ts` (questions, sections, conditions table, required tiers), `src/engines/allocationProposal.ts` (`MATERIAL_QUESTIONS`), `src/engines/readinessTasks.ts`
- Create: `src/components/discovery/` (section pages, follow-ups)
- Test: `tests/discoveryConditions.test.ts`, `tests/discoveryRequired.test.ts`, `tests/discoveryNoDuplicates.test.ts`

**Interfaces:**
- Produces: `SECTIONS: { id; label; questions: DiscoveryQuestionId[] }[]`; `visibleQuestions(c, holdingsInScope): DiscoveryQuestionId[]`; `requirement(q, c): "required" | "recommended" | "conditional_required" | "optional"`.

**Steps:**
- [ ] Write the condition tests, one per row of the spec's conditions:
  - Retirement appears with a retired member or an earner aged 50 or over.
  - Concentrations appear at the review level.
- [ ] Write `hiding a question keeps its answer`.
- [ ] Write `keep on a concentrated position adds it to Securities to retain once`.
- [ ] Write `read-only facts are never stored twice`, for tax residency, account tax treatment, cost basis and imported liabilities.
- [ ] Write the required-set readiness tests: what blocks, and that recommended items never block.
- [ ] Implement, then build the section UI.
- [ ] Browser check on desktop and phone: a fictional household completes the required pass.
- [ ] Commit.

## Slice 3: risk assessment (E1, E2, R1)

**Files:**
- Modify: `src/engines/clientDiscovery.ts` (rationale rules, `riskAssessment`, external profiles, `conflictsOf` for willingness versus capacity), `src/pdf/templates/ProposalPdfTemplate.tsx` (risk row), `src/engines/approvedSnapshot.ts` (freezing)
- Create: `src/engines/capacityFacts.ts`
- Test: `tests/riskAssessment.test.ts`, `tests/capacityFacts.test.ts`, `tests/pdfRiskRow.test.ts`

**Interfaces:**
- Produces: `capacityFacts(c, scopeTotal, fx): { id; label; value: number | null; unit: "pct" | "months" | "years"; inputs: EvidenceRef[]; missing?: string }[]`.

**Steps:**
- [ ] Write `no level is ever proposed`, `rationale required`, and `reconciliation required when willingness differs from capacity`.
- [ ] Write `capacity fact with a missing input is null with a reason`.
- [ ] Write `amounts in other currencies use the FX engine, or read can't calculate`.
- [ ] Write `external profile stored as given`.
- [ ] Write the PDF tests: `reviewed assessment printed`, `otherwise Not assessed`, `earlier versions reprint unchanged`.
- [ ] Implement.
- [ ] Browser check, plus a scratch PDF render.
- [ ] Commit.

## Slice 4: evidence register (E7)

**Files:**
- Create: `src/copilot/evidenceRegister.ts`
- Modify: `src/copilot/connectorInputs.ts` (allowlists for the new facts), `src/copilot/connectorMask.ts`, consent-page copy, `CONNECTOR_NEVER_SHARED`
- Test: `tests/evidenceRegister.test.ts`, `tests/connectorInputs*.test.ts`

**Interfaces:**
- Produces: `type EvidenceRef = string` (for example `client.liquidity`); `evidenceRegister(snapshot): { ref; hash8; kind; value; state; reviewedAt? }[]`; `refStatus(register, "ref@hash8"): "current" | "changed" | "unknown" | "withheld"`.

**Steps:**
- [ ] Write `refs are stable while the fact is unchanged, and the hash changes on edit`.
- [ ] Write `masked labels only`.
- [ ] Write `never shared: names, birth dates, employer, addresses, outside institutions, outside account numbers, document names`, for both the browser projection and the server re-projection of an over-full upload.
- [ ] Write `ages in whole years as of the share date`.
- [ ] Implement.
- [ ] Commit.

## Slice 5: evidence tools and ref citations (E7)

**Files:**
- Modify: `src/copilot/tools.ts` (`get_client_evidence`; refs in `get_scope_overview`; `client_basis` and group `evidence`, `objective`, `trade_offs`, `unresolved`, `uncertainties` in `propose_allocation`; `TOOLS_VERSION`), `src/engines/allocationProposal.ts` (stored citations), `src/copilot/demo.ts` and `testProvider.ts` (scripted runs)
- Test: `tests/allocationProposalReview.test.ts`, `tests/evidenceCitations.test.ts`, connector PostgreSQL suites

**Steps:**
- [ ] Write the refusal tests: a citation that is unreviewed, withheld, unknown or changed is refused, with guidance.
- [ ] Write `a group without a client or risk ref is refused`.
- [ ] Write `a share made before the tools change still works, and its question-id citations still resolve`.
- [ ] Write `with a required fact missing, the scripted decision asks, and the card opens that question`.
- [ ] Implement.
- [ ] Run the connector suites on PostgreSQL.
- [ ] Run the eval (scripted only).
- [ ] Commit.

## Slice 6: returned-draft citation status

**Files:**
- Modify: the Proposal-stage draft review components and the share result handling (`payloadAnswers.ts`, `shareReceipts.ts` as needed)
- Test: `tests/citationStaleness.test.ts`

**Steps:**
- [ ] Write `a fact edited after the share shows changed since Claude saw it, and the draft isn't re-based`.
- [ ] Implement.
- [ ] Browser check.
- [ ] Commit.

## Slice 7: classification layer (L1, M1, M2)

**Files:**
- Modify: `src/domain/types.ts` (`SecurityClassification`, `SectorPath`, `FundExposure`, `Provenance`), the store (classifications per engagement, migration), backup
- Create: `src/engines/classification.ts` (validation, corrections, precedence), the classification review UI, `tests/fixtures/classifications/` (fictional and labelled)
- Test: `tests/classification.test.ts`

**Steps:**
- [ ] Write `a fund, ETF, bond or cash holding can't hold a sector path`.
- [ ] Write `an AI suggestion is stored unverified, and becomes advisor-entered only through a correction with a reason`.
- [ ] Write `a correction keeps its history and wins until the source changes, then the conflict is shown`.
- [ ] Write `every fixture is labelled synthetic_fixture`, and `no real ticker has a sector in fixtures`.
- [ ] Implement.
- [ ] Commit.

## Slice 8: exposure engine, `get_exposures` and the Exposure screen (M3)

**Files:**
- Create: `src/engines/exposureEngine.ts`, Portfolio › Exposure, the Proposal-stage comparison card
- Modify: `src/copilot/tools.ts` (`get_exposures`, the simulation exposure block)
- Test: `tests/exposureEngine.test.ts`

**Interfaces:**
- Produces: `exposures(input: { holdings; classifications; valuation; proposed?: DeskResult }): Record<Dimension, { buckets: { key; label; current; proposed?; delta?; basis: Tier }[]; coverage: { current; proposed? } }>`.

**Steps:**
- [ ] Write the following tests:
  - partial look-through scales, and keeps "not available" proportional;
  - denomination versus underlying currency labels;
  - an unvalued holding is "not valued", never zero;
  - estimates never add to net worth;
  - AI-suggested is its own tier;
  - `get_exposures` equals the screen's numbers;
  - look-through concentration shows direct and through-fund parts separately.
- [ ] Implement.
- [ ] Browser check on desktop and phone.
- [ ] Commit.

## Slice 9: recommendation evidence view and restriction categories (E4)

**Files:**
- Create: the group evidence panel (spec section 6)
- Modify: `src/engines/recommendationLinks.ts` or a new `restrictionCheck.ts` (category conflicts), the advisor record template (frozen citations and uncertainties)
- Test: `tests/restrictionCheck.test.ts`, `tests/recommendationEvidence.test.ts`

**Steps:**
- [ ] Write `a named and a category restriction conflict are flagged before accept`.
- [ ] Write `an unclassified or AI-suggested security reads Can't check`.
- [ ] Write `every figure in the panel comes from Stratovell`.
- [ ] Write `approval controls are unchanged`.
- [ ] Implement.
- [ ] Browser check, plus the advisor-record PDF.
- [ ] Commit.

## Slice 10: trade-limit policy (T1, only after the decision)

**Files:**
- Modify: `src/engines/allocationProposal.ts` (constants), `src/copilot/tools.ts` (`incomplete`, follow-up on the same revision), the connector session (same-revision follow-up), the review grouping by account
- Test: boundary tests for each limit; `incomplete` lists what was left out; a follow-up on another revision is refused (PostgreSQL)

## Later, in roadmap order

- Investment policy statement.
- Client acknowledgment and implementation handoff.

Each gets its own spec and plan, built on slices 1–9.

## Execution handoff

The plan is saved. Execution starts slice by slice, after the owner approves the decisions each slice depends on (spec section 10). The recommended method is subagent-driven: the slices share interfaces (refs, register, exposure types) that benefit from a review gate.
