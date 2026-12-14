# Handoff

## 14 December 2026 (latest): approved direction, implementation under way

**Direction (owner, 14 December):** an AI-native investment proposal platform. Stratovell owns client facts, portfolio calculations, approvals and documents; Claude reasons over structured, reviewed evidence. Approved roadmap: [ROADMAP.md](../ROADMAP.md#approved-product-roadmap--14-december-2026). The decisions and their changes are in [EVIDENCE_BASED_PROPOSALS.md section 0](roadmap/EVIDENCE_BASED_PROPOSALS.md#0-owner-decisions-of-14-december-2026); the slices are PR 1 to PR 8 in [the plan](superpowers/plans/2026-12-13-evidence-based-proposals-plan.md).

**Key rulings:** no GICS (SEC SIC as published, advisor categories, a licensed-vendor slot for later); no risk score, automatic level or default; private Claude sharing by default, security names only when authorised; 12 groups, 6 legs per group, 40 legs, validated atomically, one decision per share revision; one client per engagement, engagement #1 included.

**Draft stack:** #154 ← [#155](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/155) (multiple clients) ← [#156](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/156) (safe fixes) ← [#157](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/157) (approved roadmap) ← implementation PRs. Codex review is requested by an `@codex review` PR comment.

**L3 and L4 (owner, 14 December):** OpenFIGI identifiers first; supplementary descriptions are not retained, redistributed or transmitted until their rights are verified. The SEC User-Agent contact stays configurable (`STRATOVELL_SEC_USER_AGENT`); no contact is invented or published, and development uses recorded responses and deterministic fixtures. Still open for the owner: the production SEC contact. The cloud environment allows `www.sec.gov`, `data.sec.gov`, `www.openfigi.com` and `api.openfigi.com` (approved 14 December).

Nothing is merged, migrated or deployed. Video 2 stays paused until the Okafor end-to-end acceptance (section 11.7) passes.

**Progress:** PR 1, the discovery engine ([#158](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/158), `claude/discovery-engine`): CI green, Codex cleared after the readiness correction. PR 2, the discovery screens (`claude/discovery-screens`, stacked on #158): five sections, readiness links, the PDF risk row and the Okafor desktop and phone acceptance ([evidence](evidence/discovery-screens-2026-12-14/README.md)); [#159](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/159), CI green, Codex found no major issues.

PR 3, security intelligence ([#160](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/160), `claude/security-intel`, stacked on PR 2; CI green, Codex cleared): the classification store (store and backup v13), the SEC EDGAR, N-PORT and OpenFIGI adapters and `POST /api/security-data` (identifiers only, off unless `STRATOVELL_SECURITY_DATA=live`, SEC only with `STRATOVELL_SEC_USER_AGENT`), on fictional fixtures; `SecEdgarProvider` no longer sends an invented contact. See [SECURITY_INTELLIGENCE.md](roadmap/SECURITY_INTELLIGENCE.md).

PR 4, exposure ([#161](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/161), `claude/exposure`, stacked on PR 3; CI green, Codex found no major issues at `dcf5eb4`): the engine over the shared desk evaluator, Portfolio › Exposure with the classification review, and versions freezing classifications ([note](roadmap/EXPOSURE_ANALYSIS.md), [evidence](evidence/exposure-2026-12-14/README.md)). The Proposal-stage card, PDF table and version view are pending (PRs 7 and 8).

PR 5, MCP evidence ([#162](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/162), `claude/mcp-evidence`, stacked on PR 4): sharing modes, the evidence register and read tools, capacity facts, citations by reference with refusals and "Changed since Claude saw it", and the exposure change on `simulate_scope_change`. Rulings R1 to R23 are in [MCP_EVIDENCE.md](roadmap/MCP_EVIDENCE.md). Draft; Codex review requested.

**Next:** PR 6, complete multi-account proposals: the 12, 6 and 40 limits validated atomically, reviewed new investment candidates, and exploratory versus executable proposals.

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
