# Handoff

## 13 December 2026 (latest): evidence-based proposals

**Direction:** Claude analyses and proposes through MCP; Stratovell owns the evidence, the calculations, approvals and delivery. Priorities are in [ROADMAP.md](../ROADMAP.md#revised-product-roadmap--13-december-2026-evidence-based-proposals).

**Draft PRs:**
- [#155](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/155): multiple-client management, on `claude/multi-client`. CI green; 68/68 browser acceptance on desktop and phone. Implementation rulings for review are in MULTI_CLIENT_MANAGEMENT.md section 4.8.
- [#156](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/156): safe fixes, on `claude/safe-fixes`.
  - Client › Goals shows "Not assessed" instead of the blank-client defaults (F0, corrected: new-client PDFs were already right).
  - `propose_allocation` counts records already saved in the request.
- This docs PR, on `claude/evidence-design`:
  - [EVIDENCE_BASED_PROPOSALS.md](roadmap/EVIDENCE_BASED_PROPOSALS.md): discovery, risk assessment without a score, MCP evidence references, classification, exposure, recommendation evidence and trade-limit policy;
  - the slice plan;
  - screens in `docs/evidence/evidence-proposals-design-2026-12-13/`.

**Waiting for the owner:**
- decisions E1–E7, L1–L2, M1–M3, T1 and R1;
- the review of #155 and #156.

Nothing is merged, migrated or deployed.

**Next once approved:** slice 1 (answer states and the hash invariant), then the discovery sections.

## 13 December 2026 (later): product completion before Video 2

- **Owner direction:** don't record Video 2 until the product is functionally complete and has passed an integrated acceptance review. Priorities and stop points are in [ROADMAP.md](../ROADMAP.md#remaining-product-roadmap--13-december-2026).
- **Redesign stack, all draft:**
  - #149 (Task 7), #150 (Task 7b) and #151 (Task 8);
  - #152, the review corrections: pinned stop, lost acknowledgements, one connection or all access, one status, issued versus working;
  - #153, the Task 9 cleanup on `claude/redesign-cleanup` ([REDESIGN_CLEANUP.md](roadmap/REDESIGN_CLEANUP.md)).
- **Waiting for the owner, docs only** (PR from `claude/product-designs`):
  - [MULTI_CLIENT_MANAGEMENT.md](roadmap/MULTI_CLIENT_MANAGEMENT.md): design, impact note and migration design. Decisions D1–D4. **No persisted change until approved.**
  - [RISK_PROFILE_DESIGN.md](roadmap/RISK_PROFILE_DESIGN.md): methodology for independent review. Decisions R1–R5. **No scoring engine until reviewed.** Its F0 is an open defect: the PDF prints a default "Moderate" risk tolerance for a new client.
- **Next once approved:** multiple-client slice 1 (the registry and tab-binding engine, TDD), then the F0 fix.

## 13 December 2026: Claude sharing redesign (Tasks 4 to 6) in review

- **Task 4 accepted by Codex** at `711e7d0` (#143, draft, not merged): revision-aware share updates (`base_revision`, `idempotency_key`), migration `0003_share_revision`, required `share_revision` on `propose_allocation`.
- **Task 5 in review**, draft stacked on #143 from `claude/sharing-experience` ([SHARING_EXPERIENCE.md](roadmap/SHARING_EXPERIENCE.md)): one share control on Stratovell AI (`ShareStatus`), pre-share checks from the existing validators (`src/engines/shareChecks.ts`) with inline fixes, the authorized copy and outbox recovery (`shareStatus.ts`, `shareBuild.ts`), the same checks on the first share's consent page, and a CI job `postgres-connector` that runs the connector suites on PostgreSQL 16.
- **Task 5, Codex round 2 (review of 58c81df), in review:** consent covers the exact copy and the update it follows (another tab's change clears it); one outbox entry per authorization (`stratovell-share-outbox:<share>:<key>`, this tab's key in sessionStorage, per-share Web Lock), Retry sends exactly its own copy; status distinguishes saved in Stratovell, retrieved by Claude, returned, changes not yet shared, unable to check and stopped or expired, never moving backwards; confirmed stop or expiry clears a share's waiting copies and leaves a marker. Evidence: `docs/evidence/sharing-experience-2026-12-12/round-2/`.
- **Strict server follow-up, draft stacked on #144** from `claude/strict-share-revision`: every update must carry `base_revision` and `idempotency_key` (400 "This page is out of date. Reload Stratovell and share again."). Ships with #144 or straight after, never before.
- **Accepted by Codex:** #144 at `8d2b6b1` and #145 at `91b9bd9`.
- **Task 6 in review**, draft stacked on #145 from `claude/question-answers` ([QUESTION_ANSWERS.md](roadmap/QUESTION_ANSWERS.md)): Claude's question is answered on the proposal screen (`src/components/engagement/QuestionCard.tsx`) through the canonical fields, and shared from the same card (`useShareAction`, extracted from `ShareStatus`). A returned draft is recognised by share and revision (`draftKeyOf`, `shareResultStep`); a failed draft lookup reads "unchecked", never "share ended". `propose_allocation` takes an optional `question.fields`. The PostgreSQL CI job adds `shareRecovery` and `questionJourney`. Evidence: `docs/evidence/question-answers-2026-12-12/`. Follow-ups are listed in the note.
- **Task 6 corrections (review of 47512c3), in review on #146:** the card needs a reviewed answer that the authorized payload carries; "Answer shared" only when a confirmed revision's own receipt (`stratovell-share-receipt:<share>@<rev>`, written on every acknowledgement) carries the answer, shared from the card or changed since the question; answers read from that payload (`payloadAnswers.ts`, `shareReceipts.ts`); "Can't confirm it was shared" when this browser has no receipt; the decided event records "question" or "proposal" (no migration), and status reads "Question returned…", "Proposal returned…" or "Claude responded…". Impact note and as-built notes in QUESTION_ANSWERS.md; evidence before (`before-47512c3-*`) and after (`desktop/`, `mobile/`).
- **Task 2 (unified readiness), draft stacked on #146** from `claude/unified-readiness` ([UNIFIED_READINESS.md](roadmap/UNIFIED_READINESS.md)): one count everywhere (the failing checks of `evaluateWorkspaceReadiness`), grouped under Client, Portfolio, Proposal and Deliver with a Fix link each (`src/engines/readinessTasks.ts`, `ReadinessPanel`); optional discovery items and informational conflicts kept apart and uncounted. No gate changed. Evidence: `docs/evidence/unified-readiness-2026-12-13/`.
- **Task 3 (four-stage navigation), draft stacked on #147** from `claude/four-stage-navigation` ([FOUR_STAGE_NAVIGATION.md](roadmap/FOUR_STAGE_NAVIGATION.md)): the sidebar becomes a Client, Portfolio, Proposal, Deliver rail with section tabs (`/engagement/<stage>/<section>`, `src/lib/legacyRoutes.ts`); every old address redirects with query and anchor kept; Home and Firm sit in the top bar; one next step per screen (`src/engines/nextAction.ts`, from the readiness view). No gate, store or PDF change. Evidence: `docs/evidence/four-stage-navigation-2026-12-13/`.
- Nothing here is migrated or deployed to production.

## 8 December 2026: #128 and #137 released; statement-first onboarding (#139) in review

- **Released (all three #128 slices), each merged pinned to its reviewed head and checked on production:**
  1. Import review: #129 at `6f68a72` (merge `8224006`).
  2. Recommendation builder: #130 at `fe325e7` (`b3432c7`); missing tax facts #132 at `e326bf7` (`c83617d`); Keep current or Move toward my model #133 at `e867a33` (`ef6a375`). PDF direction wording and import note: #135 at `549d1f7` (`4567de0`).
  3. Proposal delivery ([PROPOSAL_DELIVERY.md](roadmap/PROPOSAL_DELIVERY.md)): #136 at `da68d83` (merge `2a7f983`). The client PDF leads with Your Proposal; a separate advisor record traces the decision and prints the frozen FX evidence (currency pair, rate, source, date). Both carry the version fingerprint. Versions approved before it reprint as approved.
  - Release records and production smoke results: on each PR and on the [#128 thread](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/128).
- **#137 released** by #138 at `9f4dbc7` (merge `b421c1b`): a holding's value in its original currency in Accounts & Assets, the drawer and the PDF appendix. Production checks and the pre-release reprint are recorded on #138 and #137.
- **In review: #139**, statement-first onboarding ([STATEMENT_FIRST_ONBOARDING.md](roadmap/STATEMENT_FIRST_ONBOARDING.md)), draft from `feat/statement-first-onboarding`. The review of 95a80e2 added: consolidated statements become separate accounts only when each section has its own header and total and they sum to the household total, otherwise the import stops and asks for one statement at a time (the Import Center too); an update can replace an account's holdings only from a complete, reconciled statement; and success is shown only once the save lands (`saveStatementImport`). The review of bad7482 added: an update must match a statement total printed in cents to the cent (`replacementBlockers`); a document that declares, or totals, more accounts than it names stops in onboarding and the Import Center (store actions included); and accounts in different currencies keep `byCurrency` subtotals instead of one sum. The review of 46fa4f4 added: cents precision is read from the printed number (`3,454,137.00 USD` too); a household total in another currency is kept apart as `uncomparedHouseholdTotal`, never as the stated total; and only an explicit whole-line declaration ("Consolidated statement: 2 accounts") declares accounts. The review of ed50b74 added: a total printed more than once in the same currency and amount counts as cents if any occurrence does, whatever the page order. The review of c692215 added one order-independent currency rule for repeated account totals: totals naming different currencies, or an account currency that can't be established, refuse Update (`currencyProblem`); an unlabelled account total keeps its precision in the established currency. Tests: `tests/statementImportSafeguards.test.ts`, `tests/statementImportReplacementAttribution.test.ts`. Merge needs the owner's approval; Video 2 stays paused.
- **Video 2 stays paused** (rehearsal and recording) until the owner resumes it. The live-Claude take and its USD 5 guard are unapproved.
- **Open owner decisions (unchanged):** counsel's clearance of Stratovell (#35); [#85](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/issues/85); [#87](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/issues/87); hosted connectivity setup ([HOSTED_CLAUDE.md](roadmap/HOSTED_CLAUDE.md)); the R25 study and the paid agent evaluation. Mobile work stays parked. Real-client use still requires #59.
- **Approvals:** merges, deploys and any real Anthropic call need the owner's separate approval. Testing stays in the cloud with fictional data, off the owner's Gateway.
- Earlier checkpoints (recommendation builder, import review, cross-tab, #126, #123, hosted allocation and the 23 November pickup list): [history to 8 December](CLAUDE_HANDOFF_HISTORY_2026-12-08.md).

## Working agreements

- One active implementation branch/coherent task. Preserve other files, the stash and existing work; do not reset or clean. If the previous command already created work, reconcile/reuse it.
- Current holdings are observed data. Draft actions, action approval, prose inclusion and version approval are distinct. Use one shared evaluator; preserve source/currency/date, FX, funding, incomplete-import, missing-value, link/currency-review and approval gates.
- Trace the minimum contract before changing it (impact note first: [checklist](CONTRACT_IMPACT_CHECKLIST.md)); test financial/state examples first. Iterate with focused checks, self-review and fix blockers together, then run the required final typecheck/full tests/eval/build and relevant browser/PDF checks. Keep baseline assertions; no recapture to hide regressions. CI remains enabled.
- Include plan/checkpoint docs in the feature PR. Stop for Codex review; merge/deploy only when owner-authorized and pinned to the reviewed head. Record releases on the PR/issue, not a new release-only docs PR.
- Public mode stays scripted/synthetic, with no live API key or real client information. Follow [PII_PROTECTION.md](roadmap/PII_PROTECTION.md) / #59 and [AGENT_EVALUATION.md](roadmap/AGENT_EVALUATION.md). Paid live evaluations need an explicit budget. No provider/model/spend/name decision is implied by routine coding authority.
- Preserve browser data before opening Atlas for mutation tests; restore exactly, keep test data synthetic/private and stop task-owned servers. Third-party PDFs stay out of git; the private UBS fixture remains ignored and its two tests may skip in CI.
- Development models: Sonnet 5.5 for routine work; Opus 5.5 at High effort for financial/domain, migration and security decisions. Development guidance only, never Atlas's runtime model or API settings.

## Context budget and history

Keep this file to the latest checkpoint, rules and next command (roughly 100 lines or fewer). Move superseded notes to a same-directory history file when needed rather than appending every release forever. Earlier checkpoints are preserved in [CLAUDE_HANDOFF_HISTORY_2026-10-24.md](CLAUDE_HANDOFF_HISTORY_2026-10-24.md), [CLAUDE_HANDOFF_HISTORY_2026-10-28.md](CLAUDE_HANDOFF_HISTORY_2026-10-28.md), [CLAUDE_HANDOFF_HISTORY_2026-11-16.md](CLAUDE_HANDOFF_HISTORY_2026-11-16.md), [CLAUDE_HANDOFF_HISTORY_2026-11-17.md](CLAUDE_HANDOFF_HISTORY_2026-11-17.md) and [CLAUDE_HANDOFF_HISTORY_2026-11-20.md](CLAUDE_HANDOFF_HISTORY_2026-11-20.md), [CLAUDE_HANDOFF_HISTORY_2026-11-23.md](CLAUDE_HANDOFF_HISTORY_2026-11-23.md), [CLAUDE_HANDOFF_HISTORY_2026-12-08.md](CLAUDE_HANDOFF_HISTORY_2026-12-08.md); the D2 release record is on [PR #75](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/75) and the licensing correction in [LICENSING.md](../LICENSING.md). Do not load them automatically.

For the next package read [the delivery plan](roadmap/DEMO_DELIVERY_PLAN.md), [the command playbook](roadmap/CLAUDE_COMMANDS.md), the shared implementation rules and only the needed plan/code contracts. Start from [CLAUDE.md](../CLAUDE.md); for financial or persisted-state changes use the [contract impact checklist](CONTRACT_IMPACT_CHECKLIST.md). All 25 plans remain linked from [ROADMAP.md](../ROADMAP.md), not prerequisites to read in full each session.
