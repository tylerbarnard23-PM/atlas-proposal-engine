# Handoff

## 20 December 2026 (latest): discovery Confirm & next

- **Released:** the final eight-task usability release, as #176, with #177 on top (main `d47b971`).
- **Owner's production test:** the questionnaire still looped.
- **Fix, on branch `claude/discovery-confirm-next` (one draft PR):**
  - one guided action, **Confirm & next**, which reviews the exact answer shown only when that completes the question;
  - one review rule (`reviewCompletes`), shared by individual, section and bulk review;
  - an explanation whenever a reviewed answer reopens;
  - a client summary before Proposal.
- **Where things are:**
  - [design](superpowers/specs/2026-12-20-discovery-confirm-next-design.md);
  - [impact note](roadmap/DISCOVERY_GUIDANCE.md);
  - [before/after evidence](evidence/discovery-confirm-next-2026-12-20/README.md): fresh completion went from 55 clicks to 32, and repeat visits from 12 to 0.
- **21 Dec, Codex P2 on #178 (displayed fingerprint):** every review control (Confirm & next, Mark reviewed, Review section, Review all ready answers) now sends the fingerprint of the answer as displayed when pressed, with the advisor's own pending list edit, and the store reviews only answers still as shown. Changed answers are reported by name. Regression: `tests/discoveryDisplayedFingerprint.test.ts`, plus a two-tab browser probe (`scripts/twotab.cjs` in the evidence folder).
- **Not done:**
  - nothing merged or deployed;
  - no real Claude calls;
  - Video 2 stays paused.
- **Also done:** the Claude for Financial Advisors plugin feasibility study (read-only), reported separately. No plugin was built.

## 15 December 2026: launch configuration on the release candidate

- **Owner's revised launch requirements:** no technical configuration for the advisor. On `claude/release-candidate` ([#166](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/166)), see [LAUNCH_CONFIGURATION.md](roadmap/LAUNCH_CONFIGURATION.md):
  - SEC EDGAR, SIC and N-PORT kept but never asked by default; no SEC contact needed for launch or rehearsal;
  - keyless OpenFIGI identifier mapping for new candidates, validated live ([evidence](evidence/openfigi-live-2026-12-15/README.md));
  - product-completeness walk on desktop and phone with narrow, conditional fixes ([evidence](evidence/launch-walk-2026-12-15/README.md)).
- **Next:** the isolated real-Claude rehearsal ([REAL_CLAUDE_REHEARSAL.md](roadmap/REAL_CLAUDE_REHEARSAL.md)): a separate Vercel project, an empty database and new keys; then the owner's Claude conversation with the fictional Okafor household.

## 15 December 2026: feature freeze, integrated release candidate

- **Feature freeze (owner, 15 December):** no new roadmap features. The stack [#143](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/143) to [#165](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/165) (23 PRs, linear, head `a04a5c9`) is integrated on `claude/release-candidate`, with three release corrections:
  - the industry coverage wording;
  - approved versions stay current when a classification is recorded;
  - years to first need needs a recorded retirement answer.
- **Where things are:**
  - corrections and review results: [RELEASE_READINESS.md](roadmap/RELEASE_READINESS.md);
  - migration, deployment and rollback: [RELEASE_RUNBOOK.md](roadmap/RELEASE_RUNBOOK.md), with the rehearsal in [evidence](evidence/release-rehearsal-2026-12-15/README.md);
  - the isolated real-Claude rehearsal, prepared but not run: [REAL_CLAUDE_REHEARSAL.md](roadmap/REAL_CLAUDE_REHEARSAL.md).
- **Not done:** nothing merged, closed, migrated or deployed. The existing PRs stay open.
- **Waiting on the owner:** approval of the release and the production migration.
- **Video 2:** stays paused.

## Working agreements

- One active implementation branch/coherent task. Preserve other files, the stash and existing work; do not reset or clean. If the previous command already created work, reconcile/reuse it.
- Current holdings are observed data. Draft actions, action approval, prose inclusion and version approval are distinct. Use one shared evaluator; preserve source/currency/date, FX, funding, incomplete-import, missing-value, link/currency-review and approval gates.
- Trace the minimum contract before changing it (impact note first: [checklist](CONTRACT_IMPACT_CHECKLIST.md)); test financial/state examples first. Iterate with focused checks, self-review and fix blockers together, then run the required final typecheck/full tests/eval/build and relevant browser/PDF checks. Keep baseline assertions; no recapture to hide regressions. CI remains enabled.
- Include plan/checkpoint docs in the feature PR. Stop for Codex review; merge/deploy only when owner-authorized and pinned to the reviewed head. Record releases on the PR/issue, not a new release-only docs PR.
- Public mode stays scripted/synthetic, with no live API key or real client information. Follow [PII_PROTECTION.md](roadmap/PII_PROTECTION.md) / #59 and [AGENT_EVALUATION.md](roadmap/AGENT_EVALUATION.md). Paid live evaluations need an explicit budget. No provider/model/spend/name decision is implied by routine coding authority.
- Preserve browser data before opening Atlas for mutation tests; restore exactly, keep test data synthetic/private and stop task-owned servers. Third-party PDFs stay out of git; the private UBS fixture remains ignored and its two tests may skip in CI.
- Development models: Sonnet 5.5 for routine work; Opus 5.5 at High effort for financial/domain, migration and security decisions. Development guidance only, never Atlas's runtime model or API settings.

## Context budget and history

Keep this file to the latest checkpoint, rules and next command (roughly 100 lines or fewer). Move superseded notes to a same-directory history file when needed rather than appending every release forever. Earlier checkpoints are preserved in [CLAUDE_HANDOFF_HISTORY_2026-10-24.md](CLAUDE_HANDOFF_HISTORY_2026-10-24.md), [CLAUDE_HANDOFF_HISTORY_2026-10-28.md](CLAUDE_HANDOFF_HISTORY_2026-10-28.md), [CLAUDE_HANDOFF_HISTORY_2026-11-16.md](CLAUDE_HANDOFF_HISTORY_2026-11-16.md), [CLAUDE_HANDOFF_HISTORY_2026-11-17.md](CLAUDE_HANDOFF_HISTORY_2026-11-17.md) and [CLAUDE_HANDOFF_HISTORY_2026-11-20.md](CLAUDE_HANDOFF_HISTORY_2026-11-20.md), [CLAUDE_HANDOFF_HISTORY_2026-11-23.md](CLAUDE_HANDOFF_HISTORY_2026-11-23.md), [CLAUDE_HANDOFF_HISTORY_2026-12-08.md](CLAUDE_HANDOFF_HISTORY_2026-12-08.md), [CLAUDE_HANDOFF_HISTORY_2026-12-14.md](CLAUDE_HANDOFF_HISTORY_2026-12-14.md), [CLAUDE_HANDOFF_HISTORY_2026-12-15.md](CLAUDE_HANDOFF_HISTORY_2026-12-15.md); the D2 release record is on [PR #75](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/75) and the licensing correction in [LICENSING.md](../LICENSING.md). Do not load them automatically.

For the next package read [the delivery plan](roadmap/DEMO_DELIVERY_PLAN.md), [the command playbook](roadmap/CLAUDE_COMMANDS.md), the shared implementation rules and only the needed plan/code contracts. Start from [CLAUDE.md](../CLAUDE.md); for financial or persisted-state changes use the [contract impact checklist](CONTRACT_IMPACT_CHECKLIST.md). All 25 plans remain linked from [ROADMAP.md](../ROADMAP.md), not prerequisites to read in full each session.
