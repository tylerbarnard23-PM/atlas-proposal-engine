# Handoff

## 8 December 2026: advisor workflow (#128) released; #137 next

- **Released (all three #128 slices), each merged pinned to its reviewed head and checked on production:**
  1. Import review: #129 at `6f68a72` (merge `8224006`).
  2. Recommendation builder: #130 at `fe325e7` (`b3432c7`); missing tax facts #132 at `e326bf7` (`c83617d`); Keep current or Move toward my model #133 at `e867a33` (`ef6a375`). PDF direction wording and import note: #135 at `549d1f7` (`4567de0`).
  3. Proposal delivery ([PROPOSAL_DELIVERY.md](roadmap/PROPOSAL_DELIVERY.md)): #136 at `da68d83` (merge `2a7f983`). The client PDF leads with Your Proposal; a separate advisor record traces the decision and prints the frozen FX evidence (currency pair, rate, source, date). Both carry the version fingerprint. Versions approved before it reprint as approved.
  - Release records and production smoke results: on each PR and on the [#128 thread](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/128).
- **Next: #137** (Accounts & Assets shows a CAD value as "$25.00"; the client holdings appendix doesn't say which currency the statement amount, approved value and reporting value are in). A separate draft PR from `fix/holding-currency-labels`, impact note first.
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
