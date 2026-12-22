# Final polish (22 Dec) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the friction the real-Claude Okafor acceptance run found, in three focused draft PRs: proposal preparation and approval (A), workflow guidance and status (B), and the Claude plugin (C, on PR #179).

**Architecture:** Every change reuses an existing engine. Proposal changes go through `bulkApproval`, `groupPaper`, `taxFacts` and the store's own actions. Status changes use `shareStatus()` and `proposalFactsOf()`. No new calculation path, no store version change (STORE_VERSION stays 13), and no server, migration or tool-schema change in A or B.

**Tech Stack:** Next.js 16, TypeScript, Zustand, Vitest, Playwright (local acceptance), pglite (isolated rehearsal database).

**Spec:** the owner's 22 Dec request (quoted in the PR bodies) and [docs/roadmap/FINAL_POLISH.md](../../roadmap/FINAL_POLISH.md) (design and contract impact note).

## Global Constraints

- No proprietary risk scoring, market-data infrastructure, GICS, paid data, trade execution, CRM or statement-import hardening.
- Do not weaken calculation, funding, tax, valuation, readiness, privacy or historical-approval safeguards.
- STORE_VERSION stays 13. Any persisted-shape change is a stop-and-ask.
- Cloud only: no Gateway, no real Claude calls, no merge, no production deploy, no Video 2.
- Fictional households only. Browser mutation tests use `*.localhost` origins.
- Never overwrite a recorded cost basis. A tax-treatment suggestion is never a record until the advisor confirms it.
- The advisor approves. "Include all eligible" never approves anything by itself.
- Copy rules: sentence case, plain verbs, no "Holding 1 and 2" style references in Stratovell's own copy.

## Review Focus

1. A trade group with one blocked leg (restricted purchase, or needs an amount): "Include all eligible" must skip the whole group, not include half of it.
2. A recommendation the advisor rejected or excluded must stay out after "Include all eligible", and an approved version must never change.
3. A share whose server record has `retrieved` for an earlier revision than the one saved: the status must say "saved", never "Claude retrieved".
4. A household outside the US with a brokerage account: no "Taxable" suggestion.
5. An approved version that still matches the workspace: no "Approve version", "Share the update" or "Approve a recommendation" instruction anywhere.

---

## PR A: Proposal preparation and approval (`claude/polish-proposal-approval`, from main)

### Task A0: Design and impact note
**Files:** Create `docs/roadmap/FINAL_POLISH.md`.
- [ ] Write the design, approaches and impact note (consumers: Recommendations, ApproveVersion, store, readiness, PDF, share payload). Commit it before any code.

### Task A1: Include all eligible recommendations
**Files:** Modify `src/engines/bulkApproval.ts`, `src/store/useStore.ts`, `src/components/recommendations/ApproveVersion.tsx`, `src/app/recommendations/page.tsx`. Test: `tests/includeAllEligible.test.ts`.

**Interfaces:**
- Produces: `includeAllPlan(ws: SnapshotSource): { ids: string[]; skipped: { id: string; reason: string }[] }` in `bulkApproval.ts`. It covers the working draft's records that are not examples, not rejected and not excluded, whose explanation is not yet shown, and which are approved or eligible under `bulkApproval`. A linked group is all or nothing: one ineligible leg skips the group with its reason.
- Produces: store action `includeAllEligible(shown: string[]): { ok: true; included: string[] } | { ok: false; reasons: string[] }`. It re-plans at that moment, refuses if the set differs from `shown`, and sets only `includeInPdf: true` and `updatedAt`.

- [ ] RED tests: (1) Okafor-like draft with 7 legs in 3 groups, all included; (2) a rejected record stays false; (3) a group with a restricted buy leg is skipped as a whole, with its reason; (4) an example record is never included; (5) a stale `shown` is refused and changes nothing; (6) `approveVersionPlan` passes after include-all, where before it failed on "Approve a recommendation and include it in the PDF".
- [ ] Implement. UI: an "Include all eligible in the client proposal" button beside Approve version, with a confirm listing what it includes and skips. When a version refusal is caused only by the include check, the dialog offers the same action in place.
- [ ] GREEN, then commit.

### Task A2: Trade groups as one decision
**Files:** Create `src/components/recommendations/TradeGroupCard.tsx`; extract `WorkingPaper` from `src/components/copilot/AllocationProposal.tsx` to `src/components/recommendations/WorkingPaper.tsx`. Modify `src/app/recommendations/page.tsx`. Test: `tests/tradeGroups.test.ts`.

**Interfaces:**
- Produces: `tradeGroups(recs: Recommendation[]): { groupId: string; legs: Recommendation[]; strategy: AllocationStrategy | null }[]` in `src/engines/recommendationGroups.ts`, built from `allocationLegGroups`. Records with no group are not returned.
- Consumes: `groupPaper(full, legs, ctx)` for before/after, funding and tax.

- [ ] RED: grouping keeps leg order and puts each group once; ungrouped records stay as single cards; a group whose legs were deleted down to one is still shown as a group.
- [ ] Implement the card: title, Claude's judgment (labelled as Claude's), the cited client evidence, a before/after mix, funding lines, tax facts. One Approve control drives the existing atomic `setApproved`. Per-leg cards stay available under "Edit trade details".
- [ ] GREEN, then commit.

### Task A3: Targets and funding on Proposal preparation
**Files:** Create `src/components/proposal/PrepareInputs.tsx`. Modify `src/components/proposal/ProposalStage.tsx`. Test: `tests/prepareInputs.test.ts`.

**Interfaces:**
- Produces: `prepareInputs(state): { targets: { assetClass: string; pct: number }[] | null; targetsValid: boolean; funding: { accountId: string; name: string; suggestion: EligibleCashSuggestion | null; confirmed: boolean }[] }`. It reads `workingDraft.targets` and the eligible-cash funding from `allocationDesk` and `statementSuggestions` (the same helpers the desk uses).

- [ ] RED: Okafor targets 60/35/5 are reported; an account with one cash line and no saved funding is listed as needing confirmation; confirming records exactly what the desk's Confirm records.
- [ ] Implement a compact panel in section 1: the target mix (or "No target set") with "Edit targets", and one Confirm per unconfirmed account.
- [ ] GREEN, then commit.

### Task A4: Record missing cost basis as Unknown, in bulk
**Files:** Modify `src/components/connector/shareFix.ts` (move `costBasisMissing` to `src/engines/taxFacts.ts` as `costBasisMissingIds(state)`), the Accounts & Assets page and PrepareInputs. Test: `tests/costBasisBulk.test.ts`.
- [ ] RED: only taxable holdings with no basis and no Unknown are listed; a recorded amount is never touched; an existing Unknown keeps its date.
- [ ] Implement the "Record N missing cost bases as Unknown" button, with a confirm, through `recordHoldingCostBasis(id, "unknown")`.
- [ ] GREEN, then commit.

### Task A5: Tax-treatment suggestions from account type
**Files:** Modify `src/engines/taxFacts.ts`. Test: `tests/taxFacts.test.ts` (extend).
- [ ] RED: US `brokerage`, `joint`, `individual` and `custodial` accounts suggest Taxable; the same types outside the US suggest nothing; `401k`, `trust` and `pension` suggest nothing; a recorded answer (Unknown included) suppresses the suggestion.
- [ ] Implement `suggestedTaxTreatment(type, country)`, with the country being the account's or else the client's residence. The suggestion is still confirmed through `withTaxTreatment`. Add a "Confirm all suggestions" control on Accounts & Assets that confirms only the suggestions shown.
- [ ] GREEN, then commit.

## PR B: Guidance and status (`claude/polish-workflow-status`, stacked on A)

### Task B1: Status line from what the server confirmed
**Files:** `src/components/proposal/ProposalStage.tsx`, `src/engines/proposalStatus.ts`. Test: `tests/proposalStatus.test.ts` (extend).
- [ ] RED: saved but not retrieved gives "Update N saved. Claude hasn't read it yet."; retrieved gives "Claude read update N at …"; returned gives "Claude returned a proposal for update N"; `retrieved.revision < revision` is never called retrieved.
- [ ] Implement by feeding `shareStatus(current)` state into the Awaiting Claude line. Commit.

### Task B2: Refresh when the advisor comes back
**Files:** Create `src/components/connector/onReturn.ts`; modify `useShares` in `useConnector.ts`. Test: `tests/onReturn.test.ts`.
- [ ] RED: `visibilitychange` to visible, `pageshow` (persisted) and `focus` each call refresh once within 1 s; hidden calls nothing; there is no timer when idle.
- [ ] Implement and commit. The outbox and storage listeners stay as they are.

### Task B3: Next step and readiness wording
**Files:** `src/engines/readinessTasks.ts`, `src/engines/nextAction.ts`, `src/app/review/page.tsx`, `src/components/proposal/ProposalStage.tsx`. Test: `tests/nextAction.test.ts` (extend).
- [ ] RED: with no recommendation, the approved-recs todo reads "Prepare the proposal (with Claude or yourself)"; with recommendations but none in the client proposal, "Include recommendations in the client proposal"; after approvals, no "Share the update with Claude"; with a current approved version, no approval instruction anywhere.
- [ ] Implement and commit.

### Task B4: One questionnaire count
**Files:** `src/app/review/page.tsx`, `src/components/copilot/CopilotWorkspace.tsx`, `src/pdf/templates/ProposalPdfTemplate.tsx`. Test: `tests/briefCount.test.ts`.
- [ ] RED: Okafor with all 12 required questions complete shows "All 12 required discovery questions reviewed", never "9 of 10".
- [ ] Implement from the discovery evaluator, keeping frozen versions' own counts as recorded. Commit.

### Task B5: Original draft warnings against the working proposal
**Files:** `src/components/copilot/AllocationProposal.tsx`. Test: `tests/draftWarnings.test.ts`.
- [ ] RED: a figure flag on the returned draft stays labelled "In Claude's draft"; once the working proposal no longer has the issue it reads "Resolved in your working proposal".
- [ ] Implement and commit.

### Task B6: Bond quantity and price shown with its convention
**Files:** `src/components/review/ValueReviewTable.tsx`. Test: `tests/quantityPrice.test.ts` (extend).
- [ ] RED: the Okafor NY GO bond (200,000 face at 98.85) shows "200,000 face × 98.85 per 100" with no flag; a share row is unchanged.
- [ ] Implement as display only, with valuation unchanged. Commit.

## PR C: Plugin (`claude/stratovell-plugin-poc`, PR #179)

### Task C1: Skill rules and package 0.1.1
**Files:** `integrations/claude-plugin/stratovell/skills/stratovell-proposal/SKILL.md`, `plugin.json`, the zip and `tests/claudePlugin.test.ts`.
- [ ] RED tests asserting the skill says:
  - readiness is quoted from `check_proposal_readiness`, never Claude's own;
  - each holding is named individually with its account ("Holding 4 in Account 1"), never "Holding 1 and 2";
  - the same security in two accounts is told apart by account;
  - Claude's suggestions, alternatives and judgments are labelled apart from Stratovell's results;
  - a fund type not recorded is reported as not recorded, and single-company concentration is quoted from Stratovell;
  - planned withdrawals, shortfalls and unresolved funding are listed for the advisor.
- [ ] Edit, bump the version to 0.1.1, rebuild the zip, GREEN, then commit.

### Task C2: Municipal bond investigation note
- [ ] Record the finding in `docs/roadmap/FINAL_POLISH.md` and the PR. No valuation change unless a defect is shown.

## Closing checks
- [ ] `npm run typecheck`, `TZ=UTC npx vitest run`, `TZ=UTC npm run eval` and `npm run build` on each branch; real-PostgreSQL CI on push.
- [ ] Okafor acceptance on desktop and mobile with the local connector and scripted test client, recording criteria 1–10, before (main) and after click counts and screenshots.
- [ ] Draft PRs, `@codex review`, handoff update, final report.
