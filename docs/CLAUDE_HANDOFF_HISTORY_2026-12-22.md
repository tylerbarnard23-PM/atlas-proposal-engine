# Handoff history (moved 22 December 2026)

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
