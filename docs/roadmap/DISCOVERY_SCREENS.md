# Discovery screens, readiness and the PDF risk row (PR 2 of the evidence-based proposals plan)

Spec: [EVIDENCE_BASED_PROPOSALS.md](EVIDENCE_BASED_PROPOSALS.md) sections 3.1 to 3.5, 4.1 and 4.4, approved by the owner on 14 December 2026. Plan: PR 2 in [the plan](../superpowers/plans/2026-12-13-evidence-based-proposals-plan.md). Engine: [DISCOVERY_ENGINE.md](DISCOVERY_ENGINE.md) (PR 1).

PR 1 added the engine and deliberately left every gate on the original ten questions. This PR adds the screens and, with them, the required set. Every blocker it introduces can be resolved on a screen it also adds.

## Impact note (written before the first code change)

Checklist: [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md).

| Area | Status | Detail |
|---|---|---|
| Engine and ordering | **Affected, narrowly**: `src/engines/insightEngine.ts` | The single-issuer concentration rule is extracted as `concentratedPositions(holdings)` and used by both the insight and the discovery facts (`discoveryFacts`). Nothing else changes: the insights it produces are unchanged (existing insight tests). No action, valuation or ordering change. |
| Desk and previews | **N/A** | Not read by the desk. |
| Readiness | **Affected**: `complianceEngine.ts`, `readinessTasks.ts`, `useWorkspaceReadiness.ts`, the final-PDF route | New check `client_discovery` ("Required discovery reviewed"), computed from `requiredDiscovery(client, discoveryFacts(holdings))` in the shared evaluator. It applies to the live workspace everywhere that gates on it: the screens, version approval (`buildSnapshot`) and the final-PDF route (decision E5). It is **not** applied to an approved version's frozen inputs (`frozenVersion`): a version approved after this PR passed it at approval and discovery doesn't age; a version approved before it was never subject to it and must reissue as approved. Unified readiness shows it under Client with a direct link to each unresolved question; recommended omissions are listed as optional with their links and never count; the new questions' conflicts and missing details (`extendedDiagnostics`) are information. The count still equals the failing checks. Draft PDFs are never blocked. |
| Legacy brief gate | **Unchanged** | `briefReadiness`, the share checks and Claude's `propose_allocation` stay on the original ten questions until PR 5 gives Claude the new facts (see rulings). |
| Store paths | **Affected**: `src/store/useStore.ts` | No version change. `recordDiscoveryReview(questions?)` takes an optional list, so a section is reviewed on its own; with no list it reviews every answer, as today. |
| Persisted contract | **Affected, additively**: `SnapshotInputs.riskAssessment`, `workspaceBackup.ts` v12 snapshot schema | A version approved from now on freezes the presented overall risk assessment (the reviewed level and its review date, or "not assessed"). Optional and covered by the fingerprint; absent on older versions, which render and fingerprint exactly as before. The v12 backup schema is not yet released, so it gains the optional field without a version change; the v11 schema is untouched. |
| PDF | **Affected**: `ProposalPdfTemplate.tsx`, `approvedSnapshot.ts`, the final-PDF route | The client page's Client card prints "Overall risk assessment": the reviewed level with "documented by your advisor" and the review date, or "Not assessed". Workspace drafts compute it from the current client; a version prints what it froze; a version without the field prints exactly as before (tested byte-for-byte on the rendered HTML). |
| Fixtures | **Affected**: `src/data/sampleBrief.ts` | A newly opened sample records the new required answers (the client's decline answers, rationale on willingness and capacity, the overall assessment, an intent for each concentrated position) through the engine and reviews them. A sample or workspace already saved is untouched: it is the existing-client case, shown as Client blockers with links. |
| Copilot and connector | **N/A** | The brief, its model-bound form, the share and the tools are unchanged (PR 5). |
| Transitions, alternatives | **N/A** | Discovery is per engagement. A concentration answer names securities as text, as before. |
| Money semantics | **N/A** | No amount is computed or converted. New answers keep their own currency and period; a missing currency is shown as missing. |
| Privacy and authority | **Affected, UI only** | Nothing new leaves the browser. Household members are entered by relationship and age only. No level is proposed, preselected or defaulted; Unknown and Declined are separate choices with a required note, never values. |

### Readiness wording

| Situation | Unified readiness (Client) | Gates final PDF |
|---|---|---|
| A required question not discussed, not reviewed, changed since review, Unknown/Declined without a note, or missing a required detail | "Complete required discovery" with a link per question | Yes |
| The overall assessment's basis changed after review | The same item; the question explains that willingness, capacity or the decline answers changed | Yes |
| A concentrated position without a recorded intent | The same item, naming the positions | Yes |
| A recommended question not discussed | "Optional: discuss N recommended questions", linked | No |
| A conflict or missing detail in a new question | Information, listed with the brief's conflicts | No |

## Rulings

- **The legacy brief gate stays on the original ten questions until PR 5.** Claude does not receive the new questions until the evidence register exists; gating its draft on facts it cannot see would make it ask questions the answer card cannot record. Required items still block approval of a version and the final PDF, so a personal proposal is never issued without them. Cost if wrong: Claude can return a draft before the new required items are reviewed; the advisor cannot approve or issue it until they are.
- **Rationale for willingness and capacity is enforced at review, not on entry.** A new or changed willingness or capacity answer can't be reviewed without a rationale (its note); an answer reviewed before this PR stays reviewed (PR 1 ruling). The overall assessment's rationale is required by the engine. Cost if wrong: an advisor sees "add a rationale" when reviewing, not when clicking the level.
- **Capacity facts (spec 4.2) move to PR 4.** They divide recorded amounts by values from the valuation and FX engines; PR 4 is the deterministic analysis slice and owns that calculation. This PR shows the recorded answers they depend on beside the capacity question, with links, and computes nothing. Not marked complete in the roadmap until PR 4 lands. Cost if wrong: the capacity question shows evidence without ratios for one more PR.
- **Concentration facts are per holding, using the insight engine's rule.** One rule decides what is concentrated, so the Insights screen and discovery never disagree. Positions are keyed by ticker (or the holding name without one), compared without case. Cost if wrong: the same security held in two accounts, each under 8%, is not flagged (as on the Insights screen today).

## Progress

**Slice 2a (engine wiring), done:**
- `client_discovery` in the shared evaluator.
- Per-question links and optional items in unified readiness: `briefFactsOf` is used by the readiness panel and the clients list.
- Concentration facts from the Insights rule (`concentratedPositions`).
- `presentedRiskAssessment` and `reviewBlockers`.
- The section overview.
- `recordDiscoveryReview(questions?)`. A click event passed as the argument reviews every answer, never none.
- The PDF risk row:
  - frozen as `SnapshotInputs.riskAssessment` on new versions;
  - computed from the current client on workspace drafts;
  - absent on older versions, which keep their fingerprint and render hashes.

**Existing clients:** a workspace or backup from before this PR shows `client_discovery` failing, with a link to each open question. Its approved versions are unaffected: they still verify, render and issue as approved.

**Tests:**
- Fixtures written before the required set now record it through `tests/support/requiredDiscovery.ts`.
- The historical golden (fingerprint `fd732c266b66aa94` and the three recorded render hashes) reconstructs a pre-PR 2 version from the client before those answers, and is unchanged.
- One scenario can no longer produce a version: a cited objective cleared before approval. That test now asserts the refusal, and keeps the document label covered on a version approved before the gate.

**Slice 2b (screens), done:**
- Client objectives shows the questionnaire in the five approved sections, with a section rail (horizontal chips on a phone), required progress, and a "Review section" for each section.
- Each question is labelled Required, Recommended or Optional, from the engine's requirement for this client. Retirement and Concentrated positions appear only when the conditions table applies, with the reason shown.
- Concentrated positions lists each position Stratovell found at 8% or more, and marks those with no intent recorded.
- Unknown and Declined sit behind "Client can't or won't answer", only where the question allows them, and need a note. The editor gives way to the state, which records no value; "Record an answer instead" returns to it.
- Facts already on file are shown read-only, with where to edit them: imported liabilities, tax residency and account tax treatment. They are not asked for again.
- Willingness and capacity each take a rationale, needed before review.
- The overall assessment shows what it rests on, preselects no level, and asks for a reconciliation only when willingness and capacity differ.
- A section's review dates only its ready answers and lists the rest with links. The footer's "Review all ready answers" does the same for every section.
- Unified readiness lists each open required item with a direct link to its question. Recommended items are listed under Optional, with their own links.
- Primitives are in `discoveryPrimitives.tsx`, and the thirteen new editors in `DiscoveryExtendedFields.tsx`. Claude's question card keeps the plain editor.
- Tests: `tests/discoveryScreens.test.ts` (13 tests).

**Slice 2c (Okafor acceptance), done:** [evidence](../evidence/discovery-screens-2026-12-14/README.md), 48 checks on desktop and iPhone 13 covering the incomplete, existing-client migration (a v11 backup), declined and unknown, conflicting, complete and changed-after-review scenarios.

**Not done yet (later PRs):** Claude's brief and the MCP evidence register carry only the ten core answers; the new questions reach Claude in PR 5. The advisor record's field-by-field presentation of the new answers is PR 7.
