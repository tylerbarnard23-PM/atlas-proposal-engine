# Safe fixes, 13 December 2026: impact note

Two defects the owner asked to correct now, separate from the multiple-client and discovery work. Neither changes a persisted shape, a store version, a calculation engine or a limit's value.

## 1. F0: no unsupported risk level for a new client

**Defect.** A blank client stores default levels nobody assessed (`riskTolerance: "moderate"`, `liquidityNeeds: "moderate"`, `incomeNeeds: "modest"`). The Client Goals page showed them under *Earlier profile fields* for every new client.

**Correction to the earlier finding.** The client PDF does not print them for a new client: the template prints the levels only for a version without a frozen client brief, which means versions approved before discovery (#109). `RISK_PROFILE_DESIGN.md` section 2 is corrected.

**Change.** The *Earlier profile fields* show the levels only when a stored version without a client brief exists (its PDF prints them). Otherwise each reads *Not assessed*.

| Consumer | Effect |
|---|---|
| `src/app/client-objectives/page.tsx` | Display only |
| Stored workspace, backups (`workspaceBackup.ts` schema) | Unchanged: the field and its values stay |
| `ProposalPdfTemplate.tsx`, approved snapshots, fingerprints | Unchanged; a regression test pins that a new client's draft PDF has no risk tolerance row |
| Copilot snapshot, connector, MCP payloads | Unchanged (they never carried these levels) |

**Not changed (for the discovery design's decision R1):** the blank workspace keeps its stored defaults; removing them changes the persisted type and the backup schema.

## 2. Aggregate record limit in `propose_allocation`

**Defect.** `MAX_DRAFTS_PER_RUN` (5) is a per-request limit. `draft_recommendation` counts every record already saved in the request, but `propose_allocation` counted only its own strategy and legs, so records saved earlier in the same request weren't counted against it.

**Reachability today.** In the allocation task `draft_recommendation` is refused, and a request carries one decision, so no released path saves a record before the decision. The fix closes the gap in the tool itself instead of relying on the task's tool list.

**Change.** The decision is refused whole when the records already saved, plus its strategy and legs, exceed the limit. The refusal names both counts. The limit's value, the tool descriptions and `TOOLS_VERSION` are unchanged.

| Consumer | Effect |
|---|---|
| `src/copilot/tools.ts` (`proposeAllocation`) | Counts `ctx.drafts.length`; error text names the request's records |
| Web agent loop, connector replay (`server/connector/session.ts`) | Same tool, same refusal; one decision per request as before |
| Eval baselines | Unchanged (no fixture saves a record before a decision) |

The trade-limit policy (how many groups and legs a complete multi-account proposal needs) is a separate proposal in the design PR and needs the owner's decision.
