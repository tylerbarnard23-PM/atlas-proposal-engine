# Handoff

## 15 December 2026 (latest): feature freeze, integrated release candidate

- **Feature freeze (owner, 15 December):** no new roadmap features. The stack [#143](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/143) to [#165](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/165) (23 PRs, linear, head `a04a5c9`) is integrated on `claude/release-candidate`, with three release corrections:
  - the industry coverage wording;
  - approved versions stay current when a classification is recorded;
  - years to first need needs a recorded retirement answer.
- **Where things are:**
  - corrections and review results: [RELEASE_READINESS.md](roadmap/RELEASE_READINESS.md);
  - migration, deployment and rollback: [RELEASE_RUNBOOK.md](roadmap/RELEASE_RUNBOOK.md), with the rehearsal in [evidence](evidence/release-rehearsal-2026-12-15/README.md);
  - the isolated real-Claude rehearsal, prepared but not run: [REAL_CLAUDE_REHEARSAL.md](roadmap/REAL_CLAUDE_REHEARSAL.md).
- **Not done:** nothing merged, closed, migrated or deployed. The existing PRs stay open.
- **Waiting on the owner:**
  - approval of the release and the production migration;
  - the SEC contact and approval for the real-Claude rehearsal.
- **Video 2:** stays paused.

## 15 December 2026: approved direction, PRs 1–8 in draft

**Direction (owner, 14 December):** an AI-native investment proposal platform. Stratovell owns client facts, portfolio calculations, approvals and documents; Claude reasons over structured, reviewed evidence. Approved roadmap: [ROADMAP.md](../ROADMAP.md#approved-product-roadmap--14-december-2026). The decisions and their changes are in [EVIDENCE_BASED_PROPOSALS.md section 0](roadmap/EVIDENCE_BASED_PROPOSALS.md#0-owner-decisions-of-14-december-2026); the slices are PR 1 to PR 8 in [the plan](superpowers/plans/2026-12-13-evidence-based-proposals-plan.md).

**Key rulings:** no GICS (SEC SIC as published, advisor categories, a licensed-vendor slot for later); no risk score, automatic level or default; private Claude sharing by default, security names only when authorised; 12 groups, 6 legs per group, 40 legs, validated atomically, one decision per share revision; one client per engagement, engagement #1 included.

**Draft stack:** #154 ← [#155](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/155) (multiple clients) ← [#156](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/156) (safe fixes) ← [#157](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/157) (approved roadmap) ← implementation PRs. Codex review is requested by an `@codex review` PR comment.

**L3 and L4 (owner, 14 December):** OpenFIGI identifiers first; supplementary descriptions are not retained, redistributed or transmitted until their rights are verified. The SEC User-Agent contact stays configurable (`STRATOVELL_SEC_USER_AGENT`); no contact is invented or published, and development uses recorded responses and deterministic fixtures. Still open for the owner: the production SEC contact. The cloud environment allows `www.sec.gov`, `data.sec.gov`, `www.openfigi.com` and `api.openfigi.com` (approved 14 December).

Nothing is merged, migrated or deployed. Video 2 stays paused until the Okafor end-to-end acceptance (section 11.7) passes.

**Progress (15 December):** one draft PR per slice, each stacked on the one before; CI green and Codex cleared unless noted. Base for the stack below is [#157](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/157).

| PR | Slice | Branch | State |
|---|---|---|---|
| [#158](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/158) | 1 Discovery engine | `claude/discovery-engine` | Cleared after the readiness correction |
| [#159](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/159) | 2 Discovery screens, readiness links, PDF risk row | `claude/discovery-screens` | Okafor desktop and phone ([evidence](evidence/discovery-screens-2026-12-14/README.md)) |
| [#160](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/160) | 3 Security intelligence (SEC SIC, OpenFIGI identifiers, N-PORT) | `claude/security-intel` | Fixtures only; real recording waits on the SEC contact ([note](roadmap/SECURITY_INTELLIGENCE.md)) |
| [#161](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/161) | 4 Exposure | `claude/exposure` | [note](roadmap/EXPOSURE_ANALYSIS.md) |
| [#162](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/162) | 5 MCP evidence and sharing modes | `claude/mcp-evidence` | [note](roadmap/MCP_EVIDENCE.md) |
| [#163](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/163) | 6 Complete proposals (12/6/40, exploratory, candidates, approved list) | `claude/complete-proposals` | Cleared at `a765f6d` ([note](roadmap/COMPLETE_PROPOSALS.md)) |
| [#164](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/164) | 7 Recommendation experience and documents | `claude/recommendation-experience` | Cleared at `fd36018` after the c8f860a round (group baseline, record sharing view) ([note](roadmap/RECOMMENDATION_EXPERIENCE.md), [evidence](evidence/recommendation-experience-2026-12-15/README.md)) |
| PR 8 (draft) | 8 Okafor end-to-end acceptance | `claude/okafor-acceptance` | Twelve steps pass on desktop and phone ([note](roadmap/OKAFOR_ACCEPTANCE.md), [evidence](evidence/okafor-acceptance-2026-12-15/README.md)) |

None of it has been exercised with a real Claude session (needs the owner's approval).

**Next:** review of PR 8, then the owner's decisions: merge order of the stack (#155 up to PR 8), the SEC contact for a live recording run, OpenFIGI supplementary-field rights, a real Claude session, and production migrations. A Codex finding on a lower PR is fixed there and merged up (`git merge`, never rebase). Video 2 can resume once the owner accepts the Okafor run.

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
