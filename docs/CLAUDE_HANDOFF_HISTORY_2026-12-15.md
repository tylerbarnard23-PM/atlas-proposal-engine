# Handoff history: 15 December 2026

Superseded by the release candidate and the launch configuration. Kept for reference.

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
