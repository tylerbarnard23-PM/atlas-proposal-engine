# Handoff history (moved 24 December 2026)

## 22 December 2026 (latest): Codex correction round, before release approval

- **Owner's request:** fix Codex's P1 and P2s on #180 and its P2 on #181, test-first; keep plugin 0.1.1 on #179 as reviewed; rerun the integrated acceptance; stop for release approval.
- **#180, trade-group integrity** (`claude/polish-proposal-approval`): one rule in `src/engines/tradeGroupIntegrity.ts` decides when a group can be approved or included, and every path uses it: the store guard, group approval, Approve all eligible, Include all eligible, Approve version, the `trade_groups_whole` readiness check and the final-PDF route.
  - A group is approved or included whole or not at all, judged on the complete set and against the proposal it belongs to (`owningProposalIds`). A group that no proposal holds is refused until it is added back.
  - A rejected trade is approved only after an explicit Reopen.
- **#181, approved-version status** (`claude/polish-workflow-status`, contains #180):
  - `useLatestVersion` is the one definition of the latest version's status;
  - Deliver names pending approvals and links to Approve version in Proposal, with no approval logic of its own.
- **#179:** plugin 0.1.1 unchanged; `stratovell-plugin-0.1.1.zip` sha256 `ea0b882a…96e9` rebuilds byte-identically.
- **Acceptance:** the Okafor journey on desktop and phone (scripted connector, fictional data): 28 of 28 checks each, 47 clicks. Covers Microsoft Keep, rejected and incomplete groups, the Deliver route, versions, both PDFs and Stop sharing.
- **Impact note:** [FINAL_POLISH.md](roadmap/FINAL_POLISH.md), Codex sections. No persisted, store-version or calculation change.
- **Release order, once approved:** #180, then #181, then the plugin 0.1.1 upload. Nothing is merged or deployed.

## 22 December 2026: final polish, three draft PRs

- **Owner's request:** final product polish after the real-Claude Okafor run, with no new scope.
- **Draft PRs:**
  - [#180](https://github.com/tylerbarnard23-PM/stratovell/pull/180) (PR A, `claude/polish-proposal-approval`) covers proposal preparation and approval: Include all eligible, trade groups with evidence, targets and funding on Prepare, cost basis set to Unknown in bulk, and tax-treatment suggestions.
  - [#181](https://github.com/tylerbarnard23-PM/stratovell/pull/181) (PR B, `claude/polish-workflow-status`, contains #180) covers guidance and status: retrieval confirmed by the server, refresh on return, one questionnaire count, no stale approval instructions, and draft warnings split from the working proposal.
  - [#179](https://github.com/tylerbarnard23-PM/stratovell/pull/179) carries plugin 0.1.1 skill rules.
- **Impact note:** [FINAL_POLISH.md](roadmap/FINAL_POLISH.md). The muni quantity and price warning is a description gap, not a valuation defect.
- **Cloud acceptance:** [evidence](evidence/final-polish-2026-12-22/README.md).
  - Okafor on desktop and phone, with the scripted connector client: 22 of 22 checks.
  - Clicks after discovery went from 35 to 29 (approve: 12 to 6).
  - Three defects found there are fixed on #181: the frozen discovery count, the Claude step after Stop sharing, and the phone filename overflow.
- **Release order, once approved:** #180, then #181, then the plugin 0.1.1 upload from #179.
- **Not done:** no merge, deploy, real Claude call or Video 2. Codex review was requested on all three PRs.

## 20 December 2026: discovery Confirm & next

- **Released since:** #178 (Confirm & next) merged at `d8a54ee`. Plugin 0.1.0 completed the owner's real-Claude Okafor run.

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
