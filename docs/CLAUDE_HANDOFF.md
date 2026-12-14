# Handoff

## 14 December 2026 (latest): approved direction, implementation under way

**Direction (owner, 14 December):** an AI-native investment proposal platform. Stratovell owns client facts, portfolio calculations, approvals and documents; Claude reasons over structured, reviewed evidence. Approved roadmap: [ROADMAP.md](../ROADMAP.md#approved-product-roadmap--14-december-2026). The decisions and their changes are in [EVIDENCE_BASED_PROPOSALS.md section 0](roadmap/EVIDENCE_BASED_PROPOSALS.md#0-owner-decisions-of-14-december-2026); the slices are PR 1 to PR 8 in [the plan](superpowers/plans/2026-12-13-evidence-based-proposals-plan.md).

**Key rulings:** no GICS (SEC SIC as published, advisor categories, a licensed-vendor slot for later); no risk score, automatic level or default; private Claude sharing by default, security names only when authorised; 12 groups, 6 legs per group, 40 legs, validated atomically, one decision per share revision; one client per engagement, engagement #1 included.

**Draft stack:** #154 ← [#155](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/155) (multiple clients) ← [#156](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/156) (safe fixes) ← [#157](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/157) (approved roadmap) ← implementation PRs. Codex review is requested by an `@codex review` PR comment.

**Open for the owner:** L3, whether OpenFIGI security descriptions may be used transiently for matching (as designed) or not at all; L4, the contact named in the SEC User-Agent for production (`STRATOVELL_SEC_USER_AGENT`, never the owner's email by default). The cloud environment allows `www.sec.gov`, `data.sec.gov`, `www.openfigi.com` and `api.openfigi.com` (approved 14 December).

Nothing is merged, migrated or deployed. Video 2 stays paused until the Okafor end-to-end acceptance (section 11.7) passes.

**Next:** PR 1, the discovery engine (impact note first), stacked on `claude/evidence-design`.

## Working agreements

- One active implementation branch/coherent task. Preserve other files, the stash and existing work; do not reset or clean. If the previous command already created work, reconcile/reuse it.
- Current holdings are observed data. Draft actions, action approval, prose inclusion and version approval are distinct. Use one shared evaluator; preserve source/currency/date, FX, funding, incomplete-import, missing-value, link/currency-review and approval gates.
- Trace the minimum contract before changing it (impact note first: [checklist](CONTRACT_IMPACT_CHECKLIST.md)); test financial/state examples first. Iterate with focused checks, self-review and fix blockers together, then run the required final typecheck/full tests/eval/build and relevant browser/PDF checks. Keep baseline assertions; no recapture to hide regressions. CI remains enabled.
- Include plan/checkpoint docs in the feature PR. Stop for Codex review; merge/deploy only when owner-authorized and pinned to the reviewed head. Record releases on the PR/issue, not a new release-only docs PR.
- Public mode stays scripted/synthetic, with no live API key or real client information. Follow [PII_PROTECTION.md](roadmap/PII_PROTECTION.md) / #59 and [AGENT_EVALUATION.md](roadmap/AGENT_EVALUATION.md). Paid live evaluations need an explicit budget. No provider/model/spend/name decision is implied by routine coding authority.
- Preserve browser data before opening Atlas for mutation tests; restore exactly, keep test data synthetic/private and stop task-owned servers. Third-party PDFs stay out of git; the private UBS fixture remains ignored and its two tests may skip in CI.
- Development models: Sonnet 5.5 for routine work; Opus 5.5 at High effort for financial/domain, migration and security decisions. Development guidance only, never Atlas's runtime model or API settings.

## Context budget and history

Keep this file to the latest checkpoint, rules and next command (roughly 100 lines or fewer). Move superseded notes to a same-directory history file when needed rather than appending every release forever. Earlier checkpoints are preserved in [CLAUDE_HANDOFF_HISTORY_2026-10-24.md](CLAUDE_HANDOFF_HISTORY_2026-10-24.md), [CLAUDE_HANDOFF_HISTORY_2026-10-28.md](CLAUDE_HANDOFF_HISTORY_2026-10-28.md), [CLAUDE_HANDOFF_HISTORY_2026-11-16.md](CLAUDE_HANDOFF_HISTORY_2026-11-16.md), [CLAUDE_HANDOFF_HISTORY_2026-11-17.md](CLAUDE_HANDOFF_HISTORY_2026-11-17.md) and [CLAUDE_HANDOFF_HISTORY_2026-11-20.md](CLAUDE_HANDOFF_HISTORY_2026-11-20.md), [CLAUDE_HANDOFF_HISTORY_2026-11-23.md](CLAUDE_HANDOFF_HISTORY_2026-11-23.md), [CLAUDE_HANDOFF_HISTORY_2026-12-08.md](CLAUDE_HANDOFF_HISTORY_2026-12-08.md), [CLAUDE_HANDOFF_HISTORY_2026-12-14.md](CLAUDE_HANDOFF_HISTORY_2026-12-14.md); the D2 release record is on [PR #75](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/75) and the licensing correction in [LICENSING.md](../LICENSING.md). Do not load them automatically.

For the next package read [the delivery plan](roadmap/DEMO_DELIVERY_PLAN.md), [the command playbook](roadmap/CLAUDE_COMMANDS.md), the shared implementation rules and only the needed plan/code contracts. Start from [CLAUDE.md](../CLAUDE.md); for financial or persisted-state changes use the [contract impact checklist](CONTRACT_IMPACT_CHECKLIST.md). All 25 plans remain linked from [ROADMAP.md](../ROADMAP.md), not prerequisites to read in full each session.
