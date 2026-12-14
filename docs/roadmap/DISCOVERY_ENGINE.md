# Discovery engine (PR 1 of the evidence-based proposals plan)

Spec: [EVIDENCE_BASED_PROPOSALS.md](EVIDENCE_BASED_PROPOSALS.md) sections 3 and 4, approved by the owner on 14 December 2026 (section 0). Plan: PR 1 in [the plan](../superpowers/plans/2026-12-13-evidence-based-proposals-plan.md).

This PR is the engine only: answer states, the new questions and their values, sections, the conditions table, requirements, the required set, the store migration and the backup schema. The screens, the readiness gate and the PDF risk row follow in PR 2, so no PR leaves an advisor facing a required question they cannot answer.

## Impact note (written before the first code change)

Checklist: [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md).

| Area | Status | Detail |
|---|---|---|
| Engine and ordering | **N/A** | No calculation, action or valuation changes. The concentration condition reads position weights the caller passes in; it computes none. |
| Desk and previews | **N/A** | Not read by the desk. |
| Store paths | **Affected**: `src/store/useStore.ts`, `src/store/blankWorkspace.ts` | `STORE_VERSION` 11 → 12, an additive migration that rewrites nothing. New store action `setDiscoveryState(question, "unknown" \| "declined", note)`. `setDiscoveryAnswer` accepts the new questions. Evidence: a v11 workspace loads with every answer, note and review byte-identical. |
| Readiness | **Not yet** (PR 2) | `requiredDiscovery(c, facts)` is added and tested, but `briefReadiness`, unified readiness and the final-PDF gate keep `MATERIAL_QUESTIONS` until PR 2 adds the screens. Unknown with a note on income or planned withdrawals already satisfies the existing gate, as section 3.4 requires, because `questionStatus` reports it as reviewed. |
| Copilot | **Affected, narrowly**: `clientDiscovery.ts` brief, `connectorInputs.ts` projection | The brief, its model-bound form and the share projection stay on the original ten questions (`QUESTIONS`). The new questions are not shared until PR 5 adds the evidence register and sharing modes. Unknown and Declined on an original question are described as such ("Unknown", "Declined to share"), never as a value, and cannot be cited as client evidence in `client_basis`. `TOOLS_VERSION` and the tool schemas are unchanged. |
| Backups | **Affected**: `src/engines/workspaceBackup.ts` | `BACKUP_WORKSPACE_VERSION` 11 → 12; 11 joins the supported older versions and is validated strictly as v11 (so a v11 file can't carry the new fields), then upgraded unchanged. The strict v12 schema accepts the new states and fields; export keeps them through its allowlist. Evidence: export, restore and reload of a workspace with every new answer, and a v11 file restored with its reviews intact. |
| Transitions | **N/A** | No holding or account reference is added. The concentrations answer names securities as text, like Securities to retain. |
| Alternatives | **N/A** | Discovery is per engagement, not per alternative. |
| Money semantics | **Affected** | New amounts keep their own currency, period and as-of date. A missing currency is reported as missing, never defaulted. Nothing is converted. |
| Privacy and authority | **Affected** | Nothing new leaves the browser (see Copilot). Household members are recorded by relationship and age, never name or date of birth. No score, no level is proposed, no default is adopted. |

### Hash invariant

For every existing answer, `answerHash` is byte-identical after this change, so every existing review stays reviewed. New keys enter the hashed value only when present: `categories` in restrictions, and `state` for Unknown and Declined. Tested over all ten original questions with values, notes and reviews.

### Approved versions

Versions freeze the client brief, which stays on the original ten questions in this PR, so approved versions and their PDFs are unchanged. The allocation basis fingerprint (`allocationBasis.ts`) also stays on the original ten; PR 5 adds the new questions to it with a versioned format.

## Rulings

- **Readiness wiring moves to PR 2.** The plan listed it in PR 1. Wiring a required set before the screens exist would block every new client with questions the advisor cannot answer. Cost if wrong: one PR later than planned.
- **Willingness and capacity rationale is required for new entries in the screens (PR 2), not retroactively in the engine.** Existing reviewed answers have no rationale and must stay reviewed. The overall assessment is new, so its rationale is required by the engine.
- **The past decline is asked once,** in the behavioural questions. Investment experience records years, products and who decides, and does not repeat it ("never ask for information already recorded elsewhere").
- **Objective priority rank is deferred.** It is optional in the spec and nothing reads it yet.
- **Age, not date of birth.** A household member's age is recorded with the answer's date. A birth year is not stored, to keep one representation.

Made during implementation:

- **Claude's citations stay on the original ten questions in the types.** `CoreDiscoveryQuestionId` names them; a strategy's `objectiveRefs` and `clientBasis`, and the tool enum, use it. The persisted strategy schema already allowed only those ten, so the type now says what the schema enforces. PR 5 widens both together. Cost if wrong: a type to widen later.
- **The model-bound brief explains Unknown and Declined only when one is recorded.** The added sentence would otherwise change every existing share's payload and mark every live share as changed. Cost if wrong: none for existing shares; Claude sees the explanation only where it applies.
- **The client list reads a v11 workspace as current** (`STORE_READS_AS_IS_SINCE = 11`). v12 rewrites nothing, so without this every existing client would show *Open to update* and a new engagement couldn't copy the firm from a v11 one. A v10 workspace is still shown as older. Cost if wrong: a later version that does rewrite data must move the constant, or the list would summarise unmigrated data; the constant's comment says so.

Corrections after Codex's review of `6f9556d` and the owner's checks:

- **The legacy gate stays on the original ten questions (Codex P2).** `conflictsOf` and `missingDetailsOf` again report only the original questions. The brief gate, the share checks and the allocation-basis fingerprint all read them, so a new answer recorded without a screen to correct it (a restored reserve amount without a currency, say) can't block or change any of them. The new questions' diagnostics are `extendedDiagnostics(c)`, which PR 2's readiness reads, with the screens that resolve them. Recommended items never block.
- **The overall assessment is re-reviewed when what it rests on changes.** Its hash (and only its hash) includes the willingness and capacity answers and the client's decline answers. Changing any of them after review makes it stale, with a message saying why. The original ten questions' hashes are untouched (golden test).
- **A changed rationale counts too (Codex's review of `a398769`).** The assessment's basis includes each dependency's note: the willingness and capacity rationales, and the note explaining an Unknown or Declined decline answer. Changing only a rationale after review makes the assessment stale.
- **Every concentrated position found needs its own intent.** An empty answer, one that misses a position, or one reviewed before a new position was found doesn't satisfy the required item; the issue names the positions. Any recorded intent counts, including "undecided" (spec 3.2 D). Unknown with a note, reviewed, still satisfies it (spec 3.4).
- **Unknown and Declined** yield no value, description, stated amount, diagnostic or condition, for every question that allows them (tested over the whole catalogue).
- **A v11 file with an approved version** restores through the v11 path with the version byte-identical and its fingerprint and results verified.

## Questions and states

| Section | Question (id) | Requirement | States beyond Answered and Not discussed |
|---|---|---|---|
| A | Household (`household`) | recommended | Unknown, Declined |
| A | Income and expenses (`cashFlow`) | recommended | Unknown, Declined |
| A | Emergency reserve (`reserve`) | recommended | Unknown |
| A | Liabilities not imported (`otherLiabilities`) | recommended | Unknown, Declined |
| A | Outside assets (`outsideAssets`) | recommended | Unknown, Declined |
| B | Objectives, Time horizon | required | none |
| B | Retirement (`retirement`) | conditional | Unknown, Declined |
| B | Income from the portfolio, Planned withdrawals | required | Unknown |
| C | Willingness, Capacity | required | none |
| C | Response to a market decline (`behaviour`) | required | Unknown, Declined |
| C | Investment experience (`experience`) | recommended | Unknown, Declined |
| C | External risk profiles (`externalProfiles`) | optional | none |
| C | Overall risk assessment (`riskAssessment`) | required | none |
| D | Tax sensitivity | required | none |
| D | Tax circumstances (`taxCircumstances`) | recommended | Unknown, Declined |
| D | Concentrated positions (`concentrations`) | conditional (required when Stratovell finds one) | Unknown |
| D | Securities to retain, Investment restrictions | required | none |
| E | Investment preferences (`preferences`) | recommended | Unknown |
| E | Other constraints | optional | none |

Conditions (deterministic, in the engine's own table): Retirement appears for a retired household member, an employed or self-employed member aged 50 or over, or the objective Fund upcoming spending. Concentrated positions appear, as required, when a position in scope is at or above the 8% single-issuer review level; or, as recommended, when an outside business interest or property is recorded.
