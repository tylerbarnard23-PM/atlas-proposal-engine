# Handoff

## 24 December 2026 (latest): migration complete, final UI/UX polish next

- **Released:**
  - #182: dual-domain connector and plugin 0.1.2, with database migration 0004 (Neon backup branch `pre-0004-2026-12-23`).
  - #183: repeat proposals. Start a new proposal; one scope for preview, readiness and approval; final client PDFs only from an approved snapshot. Merge commit `7809724`, production GitHub deployment 8804884199. The rollback point is the b0059e0 deployment (`dpl_8rY656QCEikYJdAn5Btf5t6auaJG`).
- **Production acceptance of #183:** fictional Okafor household, scripted connector client, no model calls.
  - Results: 21 of 21 checks on desktop, 7 of 7 on the legacy address, 8 of 8 on mobile. Recorded on [#183](https://github.com/tylerbarnard23-PM/stratovell/pull/183).
- **Renames (24 Dec):**
  - The GitHub repository is now `tylerbarnard23-PM/stratovell` (same repository ID; the old name redirects).
  - The Vercel project is now `stratovell` (same project ID).
  - Both production addresses stay assigned with no redirect: https://stratovell.vercel.app and https://atlas-proposal-engine.vercel.app. Each names itself as OAuth issuer and resource.
  - Plugin 0.1.1 keeps the original address and plugin 0.1.2 the Stratovell address. The 0.1.2 source is unchanged, so its committed zip stays byte-identical.
- **Never renamed** (pinned by `tests/productIdentity.test.ts`): the browser-storage keys (`atlas-proposal-engine`, `stratovell-*`), `atlas-workspace-backup`, legacy cookies, credential and keychain identifiers, the CSRF header, `package.json` `name`, `PRODUCTION_ORIGIN` and the original connector address.
- **Next:**
  - `feat/final-ui-ux-polish` and its plan, `docs/roadmap/FINAL_UI_UX_POLISH_PLAN.md`: seven focused PRs, implemented in order.
  - No UI/UX deployment or demo recording until the owner reviews the integrated results.
  - ChatGPT conducts the next genuine Claude.ai test independently.

## Working agreements

- One active implementation branch/coherent task. Preserve other files, the stash and existing work; do not reset or clean. If the previous command already created work, reconcile/reuse it.
- Current holdings are observed data. Draft actions, action approval, prose inclusion and version approval are distinct. Use one shared evaluator; preserve source/currency/date, FX, funding, incomplete-import, missing-value, link/currency-review and approval gates.
- Trace the minimum contract before changing it (impact note first: [checklist](CONTRACT_IMPACT_CHECKLIST.md)); test financial/state examples first. Iterate with focused checks, self-review and fix blockers together, then run the required final typecheck/full tests/eval/build and relevant browser/PDF checks. Keep baseline assertions; no recapture to hide regressions. CI remains enabled.
- Include plan/checkpoint docs in the feature PR. Stop for Codex review; merge/deploy only when owner-authorized and pinned to the reviewed head. Record releases on the PR/issue, not a new release-only docs PR.
- Public mode stays scripted/synthetic, with no live API key or real client information. Follow [PII_PROTECTION.md](roadmap/PII_PROTECTION.md) / #59 and [AGENT_EVALUATION.md](roadmap/AGENT_EVALUATION.md). Paid live evaluations need an explicit budget. No provider/model/spend/name decision is implied by routine coding authority.
- Preserve browser data before opening Stratovell for mutation tests; restore exactly, keep test data synthetic/private and stop task-owned servers. Third-party PDFs stay out of git; the private UBS fixture remains ignored and its two tests may skip in CI.
- Development models: Sonnet 5.5 for routine work; Opus 5.5 at High effort for financial/domain, migration and security decisions. Development guidance only, never Stratovell's runtime model or API settings.

## Context budget and history

Keep this file to the latest checkpoint, rules and next command (roughly 100 lines or fewer). Move superseded notes to a same-directory history file when needed rather than appending every release forever. Earlier checkpoints are preserved in [CLAUDE_HANDOFF_HISTORY_2026-10-24.md](CLAUDE_HANDOFF_HISTORY_2026-10-24.md), [CLAUDE_HANDOFF_HISTORY_2026-10-28.md](CLAUDE_HANDOFF_HISTORY_2026-10-28.md), [CLAUDE_HANDOFF_HISTORY_2026-11-16.md](CLAUDE_HANDOFF_HISTORY_2026-11-16.md), [CLAUDE_HANDOFF_HISTORY_2026-11-17.md](CLAUDE_HANDOFF_HISTORY_2026-11-17.md) and [CLAUDE_HANDOFF_HISTORY_2026-11-20.md](CLAUDE_HANDOFF_HISTORY_2026-11-20.md), [CLAUDE_HANDOFF_HISTORY_2026-11-23.md](CLAUDE_HANDOFF_HISTORY_2026-11-23.md), [CLAUDE_HANDOFF_HISTORY_2026-12-08.md](CLAUDE_HANDOFF_HISTORY_2026-12-08.md), [CLAUDE_HANDOFF_HISTORY_2026-12-14.md](CLAUDE_HANDOFF_HISTORY_2026-12-14.md), [CLAUDE_HANDOFF_HISTORY_2026-12-15.md](CLAUDE_HANDOFF_HISTORY_2026-12-15.md), [CLAUDE_HANDOFF_HISTORY_2026-12-22.md](CLAUDE_HANDOFF_HISTORY_2026-12-22.md), [CLAUDE_HANDOFF_HISTORY_2026-12-24.md](CLAUDE_HANDOFF_HISTORY_2026-12-24.md); the D2 release record is on [PR #75](https://github.com/tylerbarnard23-PM/stratovell/pull/75) and the licensing correction in [LICENSING.md](../LICENSING.md). Do not load them automatically.

For the next package read [the delivery plan](roadmap/DEMO_DELIVERY_PLAN.md), [the command playbook](roadmap/CLAUDE_COMMANDS.md), the shared implementation rules and only the needed plan/code contracts. Start from [CLAUDE.md](../CLAUDE.md); for financial or persisted-state changes use the [contract impact checklist](CONTRACT_IMPACT_CHECKLIST.md). All 25 plans remain linked from [ROADMAP.md](../ROADMAP.md), not prerequisites to read in full each session.
