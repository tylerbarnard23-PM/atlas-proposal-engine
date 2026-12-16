# Discovery guidance: acceptance evidence (15 Dec 2026)

Fictional Okafor household only. Local production build on an isolated `proposal.localhost` origin, desktop
(1440×900) and mobile (iPhone 13 emulation). Design and impact note: [DISCOVERY_GUIDANCE.md](../../roadmap/DISCOVERY_GUIDANCE.md).

| Folder or file | What it shows |
|---|---|
| `before/` | Released main d979b4c: "Complete 3 required discovery questions" with a generic "Show me" that ringed the whole card. |
| `after/d-*.png`, `after/m-*.png` | The same household on this branch: outstanding list, exact-field navigation, Outstanding only, guided mode, completion and Proposal. |
| `after/questionnaire-desktop.webm`, `after/questionnaire-mobile.webm` | Screen recordings (about 23 seconds each, rerecorded on the corrected build) of the list, guided completion and Continue to Proposal. |
| `after/d-results.json`, `after/m-results.json` | 36 checks per device, all passing (rerun on the corrected build); `d-log.txt`, `m-log.txt` hold the step log. |
| `evidence/compare.json` | Point 9: what Claude receives. |
| `p2-red/` | Codex review of a2b2028 (16 Dec), `codex-p2.cjs` on the a2b2028 build: 11 of 13 checks fail (reset control focused, rationale focused and typeable before a level, early rationale lost). |
| `p2-green/` | The same 13 checks on the corrected build, desktop and mobile, all passing; each names the exact focused control. |
| `approvals/` | `approvals.cjs`: a workspace with version 1 approved and issued on released main d979b4c (launch walk, `SAVE_STATE`) opened on the corrected build. Version 1 still issued with fingerprint 2e3c203c3bedea7a, saved risk level and rationale open as recorded, snapshot, recommendations, proposal and discovery unchanged in storage (only the engagement-opened marker differs); 6 checks per device. |

Scripts: `after.cjs` (acceptance), `codex-p2.cjs` (Codex findings), `approvals.cjs` (historical approvals), `okafor.cjs` (shared Okafor steps), `brief.cjs` (full-questionnaire completion on any
build), `compare.mts` (share projection comparison). Run with
`docs/evidence/launch-walk-2026-12-15/launch-run.sh <worktree> <db> <script> <outDir> <desktop|mobile>`.

## Acceptance points

1. Every outstanding required question is listed at the top (behaviour, overall risk assessment, concentrations), each
   with what is missing and a specific action; the next-step button names the action instead of "Show me"; one count.
2. Each row's action opens the section, scrolls to the exact field, rings it and focuses its input (checked per row).
3. Guided mode reaches every outstanding question in order (behaviour, tax sensitivity, concentrations, securities to
   retain, overall risk assessment) and ends with required discovery complete. Mark reviewed is always the advisor's
   click; Save & next never reviews.
4. The count drops as questions are answered and reviewed, and rises when a reviewed answer changes.
5. A changed answer returns as Review; a concentration intent for one of three positions still names the two that
   remain; keeping a position changes "securities to retain", which returns for review. In guided mode Save & next is
   the only primary action.
6. A reload keeps answers, reviews and the guided question; switching to the full view shows the same count.
7. An unreviewed recommended answer (experience) reads Needs review, and the outstanding list stays empty.
8. With discovery complete, Continue to Proposal is the primary action and opens the Proposal stage; the next step moves
   on to holdings.
9. `buildShare` on the saved workspace gives identical share inputs (12,082 bytes), preview and saved discovery for:
   released main completing the full questionnaire, this branch completing the full questionnaire, and this branch
   completing guided mode on desktop and on mobile (timestamps and generated ids normalised).
10. No store, schema, engine evaluator, Copilot, connector, PDF or API change (`src/engines` changes are limited to
    readiness wording and links); the store version is unchanged and the approved-version and backup suites pass.
