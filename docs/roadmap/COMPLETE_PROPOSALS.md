# PR 6: complete multi-account investment proposals

Implements EVIDENCE_BASED_PROPOSALS.md section 8 (the owner's 14 December decisions: trade limits, exploratory proposals, advisor-directed and research-assisted selection). Stacked on [#162](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/162). Fictional data only; no real Claude call, no paid data, no live SEC or OpenFIGI call (recorded fixtures).

Three reviewable slices:

- **6a** Limits: 12 groups, 6 legs per group, 40 legs per decision, validated atomically; one-off drafts counted separately; one decision per share revision, an identical retry returning the first.
- **6b** Exploratory versus executable proposals: Claude can mark a decision incomplete, Stratovell marks one it can't evaluate, and neither can be approved as a complete executable proposal.
- **6c** The approved universe and research-assisted candidates: identifiers resolved from recorded fixtures or refused; a candidate is executable only once identified, valued, in a currency, classified, funded and restriction-checked.

## 6a impact note (written before the 6a code)

| Area | Impact |
|---|---|
| Engine and ordering | **N/A.** Groups and legs are checked and sized by the existing desk (`checkGroup`, `groupLegs`, `evaluateSelection`). Only the counts change. |
| Limits | **Affected.** One module of constants (`src/engines/allocationProposal.ts`): `MAX_GROUPS` 4 → 12, `MAX_LEGS_PER_GROUP` 6 (was 4 in the schema), `MAX_DECISION_LEGS` 40 (was the shared 5-record count less the strategy), `MAX_ONE_OFF_DRAFTS` 5 (`draft_recommendation`, now counted on its own; `MAX_DRAFTS_PER_RUN` is retired). A decision over any limit is refused whole, with the limit named, and nothing is saved. Tool descriptions and the agent prompt read the constants. |
| Copilot and connector | **Affected.** `propose_allocation` no longer counts one-off drafts, and `draft_recommendation` no longer counts the decision's records. A second, different decision in the same request (in-app) or on the same share revision (connector) is refused as before; an **identical** retry (same arguments, compared by content hash) returns the first decision's result and saves nothing new. A share whose draft came from an earlier revision still refuses every decision until the advisor shares an update. |
| Request limits | **Affected.** The MCP endpoint's body limit rises from 200,000 bytes to `COPILOT_MAX_BODY_BYTES` (1,000,000), so the largest valid 40-leg decision (every text at its maximum length, three-byte characters) fits; tested. Every other limit is unchanged. |
| Recorded calls and replay | **N/A.** Calls are recorded and replayed as before; a recorded decision from before this change replays unchanged (its counts were lower). An identical retry records no call and no event. |
| Persisted strategy, backups, versions | **N/A.** `groupIds` has no count limit in the backup schema, the snapshot route or the strategy record checks (`strategyRecordProblems`); 41 records stay within the snapshot's 200 recommendations. No store version change. |
| Browser | **Affected (display only).** The allocation card lists up to 12 groups; checked on desktop and phone in 6b's run. |
| Money semantics, readiness, transitions, PDF | **N/A.** Approval is unchanged in 6a. |
| `TOOLS_VERSION` | **Affected.** `claude-led-2026-12-14-limits`: the tool descriptions change. |

Tests: boundary tests at 12 groups, 6 legs per group and 40 legs, each passing; one over each refused whole with nothing saved; one-off drafts at 5 beside a full decision; identical retry versus a different second decision, in-app and through the connector on real PostgreSQL; payload (the worst-case valid input within the MCP body limit) and timing (a 40-leg decision evaluated within a bound) at 40 legs.

## Progress

- [x] 6a: limits, separate one-off count, identical retry (in the app and through the connector), MCP body limit. Tests: `tests/proposalLimits.test.ts`, the identical-retry case in `tests/connectorRevision.test.ts`. Advisor-facing: the 12-group card on desktop and phone is checked in PR 7.
- [ ] 6b: exploratory versus executable.
- [ ] 6c: approved universe and research-assisted candidates.
