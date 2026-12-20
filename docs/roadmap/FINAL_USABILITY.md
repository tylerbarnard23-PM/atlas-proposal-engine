# Final usability (real-Claude Okafor run, 16 Dec 2026)

Plan: [docs/superpowers/plans/2026-12-16-final-usability-plan.md](../superpowers/plans/2026-12-16-final-usability-plan.md). One
section per task, each with its contract impact note written before the code it covers.

## Task 1: one concentration rule on both sides; the question card can open it

Owner finding R1: in the real-Claude run the app flagged Apple, NVIDIA and Microsoft as concentrated positions, but
Claude's `get_client_evidence` also flagged "Holding 4" (the Vanguard Total Stock Market ETF, VTI) as a blocking gap the
advisor could neither see nor answer. `concentrationKind` (src/engines/insightEngine.ts) recognises a fund by its
recorded type or sub-class, or by its name (`FUND_NAME`). Okafor's statement records no security type, and the share
replaces the name with "Holding 4", so the server's copy of the same rule treated the fund as a single issuer.
Finding R2: `QUESTION_FIELDS` (src/copilot/tools.ts) lists only the core brief questions, so Claude could not open
"Concentrated positions" on the question card and fell back to "Securities to retain"; and the retain chips on the card
stayed dark for an answer recorded as tickers (a concentration's "Keep" records the position's key, its ticker).

### Contract impact note (written before the first code change)

Per [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md).

| Area | Impact |
|---|---|
| Engine and ordering | **Affected.** `src/engines/insightEngine.ts`: the existing fund test becomes the exported `isFundLike(h, record?)`: a security type the advisor entered or corrected, or a source verified, on the holding's classification record wins (an ETF or mutual fund is a fund, and a REIT counts as the REIT sub-class does today; any other recorded type is not, whatever the name says); otherwise the holding's own type (`etf`, `mutual_fund`), sub-class `reit` or `FUND_NAME`, exactly as today. A Claude suggestion never counts (the rule `legRestriction` already uses: `trustedField`, moved from `allocationProposal.ts` to `securityClassification.ts` unchanged, and imported by both). `concentrationKind` reads a shared `fund` flag when present (`fund === true`: not a concentration question; `false`: the name is not consulted again). `concentratedPositions(holdings, classifications = [])` finds each holding's record with the one key rule (identifier, else `holding:<id>`) and evaluates per holding, as today; it does not aggregate a security across accounts. An unknown type with no fund signal in the name stays a single issuer (never assumed to be a fund). Evidence: the existing `reviewPolish` cases unchanged; new parity tests. |
| Desk and previews | **N/A.** The desk, previews and group papers don't read concentration. |
| Store paths | **N/A.** No store field, action or migration; `STORE_VERSION` stays 13. The card's concentration editor is the existing `ConcentrationsField`, saving through the existing `answerReviewed` (Keep still adds the key to Securities to retain, `recordAnswer`). Current holdings never change. |
| Readiness | **Affected, same evaluation everywhere.** The `client_discovery` check requires a concentration intent for each flagged position (`requiredDiscovery` with `discoveryFactsOfNormalized`). Every caller now passes the engagement's classifications: `evaluateWorkspaceReadiness` (from `ws.classifications`, which the readiness hook, the **final-PDF route**, `engagementSummary`, `approvedSnapshot.workspaceReadiness` and `check_proposal_readiness` already supply), `briefFactsOf` (readiness hook, clients list), Client › Goals (`useDiscoveryOverview`), the Insights screen (`useNormalizedHoldings`), `list_insights` and the evidence register. Effect: only a holding whose trusted record contradicts the name heuristic changes; that is the intended fix. An approved version's readiness (`frozenVersion`) doesn't evaluate discovery and is unchanged. `shareChecks` reads only valuation codes from readiness: N/A. |
| Copilot | **Affected.** (1) The shared holding (`connectorShare`, src/copilot/connectorInputs.ts) gains a derived `fund: boolean`, computed in the browser by `isFundLike` with the holding's record; when the server re-applies the allowlist it keeps a boolean it received and computes one only when absent (same function, so an old browser's upload reads as today). No tool output adds it; Claude sees only the consequence (no concentration gap for a fund). (2) Evidence hashes: a holding's own record is hashed without `fund` (it is derived from fields already hashed: the holding's and its classification record's), so citations Claude made from a share before this change stay current. (3) `QUESTION_FIELDS` adds `"concentrations"`: a schema change Claude sees, so `TOOLS_VERSION` moves to `claude-led-2026-12-16-concentrations`; the two pinning tests are updated as intended. Every value of `QUESTION_FIELDS` must open a working editor on the card (a test iterates them). Demo mode needs no key. |
| Old shares | **Read without error.** A share stored before this change has no `fund`. The server then evaluates each holding as today: its shared type and sub-class and its shared name ("Holding N" in a private share), plus a classification record that share already carried (shared since PR 5a) when the advisor entered or a source verified its type, which is the same rule the browser now applies. Tested by stripping the flag from a new share. |
| Question card | **Affected (UI).** `src/copilot/questionFields.ts` orders `concentrations` before Securities to retain and recognises it by wording; the card renders `ConcentrationsField`, which takes its flagged positions from Client › Goals' overview when inside the questionnaire and otherwise from the same `discoveryFactsOf` evaluation (no second rule). What is on record, and what a shared copy carries, read each position's intent by name (`answerSummary`, `payloadAnswers`). The retain chips light for an entry naming the holding or its identifier, case-insensitively: the rule the engines use to match retained and restricted securities (`namedIn`). |
| Backups | **N/A.** No persisted shape changes; `fund` exists only in shared copies. Receipts keep only `payloadParts` fields, which don't include it. |
| Transitions | **N/A.** No holding, account or recommendation reference changes. Shared IDs stay `maskId(salt, "h", id)`: stable for a share's salt. |
| Alternatives | **N/A.** |
| Money semantics | **N/A.** No amounts, currencies, FX or denominators change; the 8% and 12% review levels are unchanged. |
| Privacy and authority | **Unchanged in kind.** A derived "is a fund" boolean is allowed by the plan's constraints; no name, identifier or classification detail is added to either sharing mode. Synthetic data only; no new service, key, provider or model; the advisor still records and reviews every answer. |

Tests: `tests/connector/concentrationParity.test.ts` (the Okafor share in private and security-specific modes, old shares
without the flag, verified and suggested classifications, the same security in two accounts, the same ticker or name on
different securities, missing identifiers, stable references, citations unchanged, `get_client_evidence` through the
real connector), `tests/copilot/questionFields.test.ts` (every permitted field opens an editor; concentrations on the
card), `tests/profile/retainChips.test.ts` (chips for answers recorded as tickers).

### Addendum: the share carries the browser's concentration facts (controller ruling, written before the code)

Two differences remained after the `fund` flag. (1) The browser evaluates concentration household-wide, but the server
recomputed it over the proposal's scope only, so an 8% position in an account outside the scope was required in the
browser and unknown to Claude, and the percentages differed. (2) The own-home test reads the name, which a private
share replaces with "Holding N", so the client's own home in a scoped account was a single-asset concentration on the
server only. The fix sends the result instead of recomputing it.

| Area | Impact |
|---|---|
| Engine and ordering | **N/A for the rule.** No change to `concentratedPositions`; it runs once, in the browser, household-wide (every holding, with the engagement's classifications), exactly as Client › Goals and readiness run it. |
| Copilot / connector contract | **Affected.** *(Partly superseded: the struck-out `pct` is replaced by a `band` in [addendum 3](#addendum-3-a-band-instead-of-a-percentage-controller-ruling-written-before-the-code); no fact carries a percentage.)* `connectorShare` adds `concentrationFacts`: for each flagged position ~~its `pct` (of household investible assets, two decimals),~~ its `kind` (`issuer` or `asset`), a `key` and a `label`. A position whose security is a holding in scope is keyed and labelled as the share already keys that holding's concentration answer (its ticker in a security-specific share where the advisor named it, else "Holding N"), and carries `holdingId`, the holding's share-scoped ID (`maskId`, stable for the share's salt). Any other position is `position:N` / "Position N", numbered as the shared concentration answer numbers it (the reviewed answer's own position, else after the answer's positions): no name or identifier. The server's schema accepts the list (at most 1,000 entries); when the server re-applies the allowlist it keeps only entries that are a "Position N" or name an in-scope holding by its shared key, re-labels them itself, and drops any other. When the list is absent (an upload from a browser before this change) the re-application computes it from the copy, which is today's recomputation. The `fund` flag stays for every other server-side use (`list_insights`, exposure). |
| Readiness and evidence | **Affected, server side.** `get_client_evidence` (the evidence register: each question's requirement and the "no intent recorded for X" gaps) and `check_proposal_readiness` (`evaluateWorkspaceReadiness` gains an optional `discoveryFacts`, passed only from a shared copy) read the shared facts when present, so they list the browser's positions. A share stored before this change has no facts: both fall back to recomputing from the copy's holdings, as today. The browser, the final-PDF route and an approved version's readiness are unchanged. |
| Privacy | **Unchanged in kind.** A position outside the scope becomes known to Claude as "Position N" with its percentage and kind; its name, identifier and account are not shared. Within the scope nothing is shared that the holding's own record doesn't already carry. |
| Store, backups, transitions, money | **N/A.** No persisted shape; no amount changes; the percentages are the browser's own. |

Tests (`tests/connector/concentrationParity.test.ts`): a scope that leaves out an account holding an 8%-plus position;
a primary home in scope; an old share without the facts; both sharing modes; intents recorded in the browser for every
flagged position leave no blocking concentration gap on the server (real connector).

### Addendum 2: review fixes to the shared concentration facts (written before the code)

The task review found that the shared facts still left three differences and that the privacy row above was wrong.
This addendum supersedes the "Privacy" row and the "absent list" sentence of the addendum above.

| Area | Impact |
|---|---|
| Copilot / connector contract | **Affected.** (1) A position outside the scope now carries only `key` "position:N", `label` "Position N" and `kind`: **no `pct`**. Claude needs only to know that an intent is required for it. (2) The same security held both in the scope and outside it takes the in-scope holding's key (not "Position N"), so one recorded intent closes both; its label says it is held outside the scope, and it carries no `pct` or `holdingId`. (3) With ambiguous identifiers (two in-scope holdings on one ticker or one name), the `label`, `pct` and `holdingId` follow the flagged holding itself; the `key` stays the one the shared concentration answer uses, so a recorded intent still closes the gap. (4) The facts are built only when the browser builds a share from its workspace (a source without a recorded sharing mode). A shared copy, which always records its mode, keeps only the valid entries it received, as before. A copy with no facts gets none, so every reader recomputes from its holdings as today. ~~The schema's `pct` becomes optional, and it is shared unrounded (not to two decimals as in the addendum above), so `list_insights` prints and grades the same figure as the browser (a two-decimal value printed to one decimal could round the other way: 17.7% in the browser, 17.8% for Claude).~~ *(Superseded by [addendum 3](#addendum-3-a-band-instead-of-a-percentage-controller-ruling-written-before-the-code): no fact carries a `pct`; each carries a `band`.)* |
| Readiness and evidence | **Affected, server side.** *(Partly superseded by [addendum 3](#addendum-3-a-band-instead-of-a-percentage-controller-ruling-written-before-the-code): `list_insights` grades every shared fact, in scope or not, from its `band` and words it as "at or above 12% (or 8%)", with no household percentage.)* `list_insights` builds its concentration entries from the shared facts when present: ~~an in-scope position as in the browser (its household percentage, severity at the browser's 12% critical level), an out-of-scope one as a warning with no percentage.~~ Without facts (an older share) it evaluates the copy's holdings as before. `get_client_evidence` and `check_proposal_readiness` are as in the addendum above. |
| Privacy | **Changed; shown on the consent page.** *(Partly superseded by [addendum 3](#addendum-3-a-band-instead-of-a-percentage-controller-ruling-written-before-the-code): Claude receives no percentage for any position, so the household's total can't be worked out.)* Claude is told that a position outside the scope is concentrated (at or above 8%), with its kind, but not its name, identifier, account, amount or percentage. ~~For a concentrated holding in the scope, Claude receives its percentage of the household's investible assets; with the holding's own amount, that lets the household's investible total be worked out.~~ The consent preview lists the facts, and the "never shared" copy says what is and isn't shared about positions outside the scope. |
| Browser, PDF, store, money | **N/A.** The browser's own facts, the final-PDF route and persisted state are unchanged. |

Tests (`tests/connector/concentrationParity.test.ts`):
- the reviewer's `list_insights` probe (a primary residence in scope);
- duplicate tickers and duplicate names in both sharing modes;
- no `pct` on an out-of-scope fact in both modes;
- one security in and out of the scope, closed by one intent;
- the consent preview lists the facts;
- the real connector (upload through the consent handler, then the MCP tools) carries the facts end to end where recomputation would differ.

### Addendum 3: a band instead of a percentage (controller ruling, written before the code)

With an in-scope holding's household percentage and its own amount, Claude could work out the household's investible
total, which the share never otherwise contains. This addendum supersedes every `pct` in addenda 1 and 2, including
the unrounded-percentage sentence.

| Area | Impact |
|---|---|
| Copilot / connector contract | **Affected.** No concentration fact carries a percentage, whether in scope or out of scope. Instead every fact carries a `band`. The band is `"critical"` at or above the existing critical level (`CONCENTRATION_CRITICAL_PCT`, 12%) and `"review"` at or above the existing review level (`CONCENTRATION_PCT`, 8%). Both levels are the existing constants; no new numbers are introduced. The schema requires the band, and it must be one of those two values. When the server re-applies a share, it drops any entry whose band is missing or different, as it does for `kind`, and never copies a `pct`. A share made before this PR has no facts and keeps the recomputation fallback. Facts that carried a `pct` existed only on this unreleased branch and need no support. |
| Readiness and evidence | **Affected, wording only.** Parity now means two things: the same positions are flagged, with the same grade. `list_insights` grades every shared fact from its band, including a fact outside the scope ("critical" or "warning"). It words the fact as "at or above 12% (or 8%) of the household's investible assets", with no figure derived from the household. `get_client_evidence` and `check_proposal_readiness` never printed the percentage, so they are unchanged. |
| Privacy | **Changed; shown on the consent page.** Claude learns which positions are concentrated and whether each is at or above 8% or 12%. A position in scope is named by its shared label; a position outside the scope travels as "Position N". Claude never receives an exact percentage of the household, so it cannot work out the household's total. The consent preview and the "never shared" copy say this. |

Tests:
- a fact never has a `pct`, in both modes, in scope and out of scope;
- bands for a 9% position ("review") and a 21.6% position ("critical");
- `list_insights` grades an out-of-scope position from its band;
- an unknown band is dropped;
- the real-connector test still passes.

## Task 2: Claude follows the advisor's recorded targets

Owner finding R4: in the real-Claude run Claude read the desk targets (Equity 60 / Fixed Income 35 / Cash 5) from
`get_scope_overview`, returned two funded groups with six trades on holdings already owned, and the engines calculated
60.1 / 35.0 / 4.9. It did so only by choice: step 3 of the allocation task, and the `propose_allocation` description,
told Claude its weights were "separate from the advisor's own targets". The owner's correction: Claude follows valid
recorded targets unless reviewed client evidence conflicts; the review shows target against the calculated result from
the existing engine; "aligned" only within an explicit, documented tolerance; any remaining deviation is explained.

### Contract impact note (written before the first code change)

Per [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md).

**The tolerance.** No "on target" band exists in `src/engines` (the desk, `keepOrMove`, `proposalStory`) or the PDF:
`evaluateSelection` hides a gap under 0.05 points, which is display rounding, not a band. So one constant is defined:
`TARGET_ALIGNMENT_TOLERANCE_PTS = 1.0` in `src/engines/allocationProposal.ts`, in percentage points of the scope,
applied to every asset class: a class is within tolerance when |calculated proposed % − target %| ≤ 1.0. A proposal is
described as aligned only when every class is within it.

**Valid recorded targets.** Targets are valid only when all of these hold, else there is no target comparison and the
reason is given: the active alternative records at least one target; they total 100 within the desk's own complete-model
rounding (`modelKind(targetSum) === "complete"`, 99.95 to 100.05, as `keepOrMove` and the desk read it); every class held
in scope has a target (0 allowed); no target is set on a class that isn't an investment class (liability); and the scope
is fully valued (no unvalued holding in scope, a positive valued total).

| Area | Impact |
|---|---|
| Engine and ordering | **Affected (read only, no new calculation).** `src/engines/allocationProposal.ts` adds `TARGET_ALIGNMENT_TOLERANCE_PTS`, `recordedTargetProblem` (the validity rule above) and `followsTargets(inputs, decision, legs)`. The calculated proposed allocation is the shared evaluator's own result for the alternative with the decision's feasible legs added (`deskWith`, i.e. `evaluateDesk` draft view; each row's `proposedPct`, `targetPct` and `driftPts`), the same run `evaluateSelection` makes. A deviation's reasons come only from facts the engines already compute: `legProblem` for the class's holdings in the needed direction (retained, restricted, locked-up, not reviewed), no eligible buyer (`eligibleBuyers`), the groups the engines refused (`checkGroup`'s problem), `candidateProblems` (funding, shortfall, reserve, blocked unit), and Claude's own departure from the targets with its client_basis (or, without one, an unexplained departure the advisor sees; the decision is not refused). Nothing generates a trade; the limits stay 12, 6 and 40. |
| Desk and previews | **N/A in behaviour.** The desk, contextual preview and Recommendations preview are unchanged; `followsTargets` reads the same evaluator run the card's `evaluateSelection` makes. |
| Store paths | **N/A.** No store field, action or migration; `STORE_VERSION` stays 13. Targets are read, never written; current holdings never change. |
| Readiness | **N/A.** No readiness check reads the target comparison; the final-PDF route is unchanged. |
| Copilot | **Affected.** (1) Step 3 of `ALLOCATION_TASK_TEXT` (`src/copilot/agent.ts`, the hosted and web allocation task, and through it `CONNECTOR_INSTRUCTIONS` in `src/server/connector/connector.ts`) and the `proposed_weights` sentence of the `propose_allocation` description (`src/copilot/tools.ts`) carry the owner's text word for word: "If the scope overview shows the advisor's target mix, use it as proposed_weights unless the reviewed brief contradicts it; if you depart from it, say which answer requires that in client_basis. With no recorded target, the weights are your judgment. The engines calculate what the actions achieve and any gap. Never invent a security, price, fee or tax result." `ALLOCATION_TASK_VERSION` moves to `allocation-task-2026-12-16` and `TOOLS_VERSION` to `claude-led-2026-12-16-targets`; their pinning tests are updated as intended. (2) `get_scope_overview`'s `targets_note` says, from `recordedTargetProblem`, whether the recorded targets are a valid target mix and, if not, why, so "with no recorded target, the weights are your judgment" applies to invalid targets too; it no longer calls a target "not a recommendation" (that contradicted step 3), and still says a target never creates a trade and is not the client's stated policy. (3) `propose_allocation`'s result adds `follows_targets`: for a mix or a hold, the per-class target, the engines' result and the difference (one decimal), the tolerance, whether it is aligned and whether Claude's weights differ from the targets; or the reason there are no valid targets. Claude's own words are never echoed in it (review finding 3). `diff_pts` and `tolerance_pts` are percentage keys for the figure check (`diff_pts` a signed change). Demo mode and the test provider need no key; the scripted decisions are unchanged. |
| Old shares and drafts | **Unchanged.** No field is added to the stored decision (`AllocationRunView`, the connector's sealed draft) or to any record: the comparison is derived at read time from the stored decision (weights, client_basis, citations, groups) and the engines, so a draft made before this change opens exactly as before. A draft's prompt version (`provider.promptVersion`, `…+allocation-task-2026-12-16` from now on) tells a decision made under this instruction from an earlier one, so the review (Task 3) can avoid re-labelling earlier drafts. |
| Backups | **N/A.** No persisted shape changes. |
| Transitions | **N/A.** No holding, account or recommendation reference changes. |
| Alternatives | **Affected (read only).** Targets are the active alternative's own (`draft.targets`); another alternative's are never read. |
| Money semantics | **N/A.** No amount, currency, FX or denominator changes; percentages are of the evaluator's in-scope proposed total. |
| Privacy and authority | **Unchanged.** Targets were already shared (`target_pct`); nothing new is shared. Claude still chooses the trades, the engines check them, and the advisor reviews and approves. Synthetic data only; no new service, key, provider or model. |

### Addendum: review fix round 1 (controller ruling, written before the code)

The independent review of 2c84f5d found that an exploratory decision, or one with a refused group, could be reported as
aligned, and that deviation reasons were attached too widely. The documented contract changes as follows.

- **Aligned requires a complete, executable decision.** `aligned` is true only when every class is within the tolerance
  **and** the decision isn't exploratory **and** no group was refused **and** the feasible actions apply together (no
  `candidateProblems`). `allClassesWithinTolerance` keeps the measured answer on its own. A decision is exploratory when
  the stored decision says so (`TargetDecision.exploratory`, the same `AllocationExploratory` an `AllocationRunView`
  carries: Claude's `incomplete.reason`, or a group Stratovell couldn't evaluate), when a leg is marked exploratory, or
  when a candidate leg still has gaps for the advisor (`candidateGaps`; listed by name in `pendingCandidates` and
  reported as such, not as exploratory, since an approved-list purchase is reviewed when the advisor adds it). Its reason reads "Exploratory: it can't be
  described as aligned until …". `refusedGroups` lists every refused group (its 1-based number, title and the engines'
  problem) even when every class is within the tolerance; `combinedProblems` lists what keeps the actions from applying
  together. The tool result's `follows_targets.status` is `exploratory`, `not_aligned` or `aligned`, with
  `all_classes_within_tolerance`, `refused_groups` (group numbers only, never Claude's titles or the problem text, which
  restates its amounts) and `not_aligned_because` (codes: exploratory, candidates_need_review, refused_groups,
  combined_problems, outside_tolerance).
- **A refused group's reason goes only to the classes its legs touch** (a holding leg's class from the holding; a
  candidate leg's class when the decision gives it, `TargetDecision.groups[].legs[].assetClass`). A refused group whose
  classes can't all be told (a candidate leg with no class, as in a stored `AllocationRunView`) is attached to every
  deviating class, and says so. Combined problems are listed once at the top, not per class.
- **A partial block reads as a contributing factor.** When some holdings of a class can still move in the needed
  direction, a blocked holding's `legProblem` is worded as limiting the change, not blocking it ("… Other Equity
  holdings in scope can still be sold, so this limits the change but doesn't block it."). Only when no holding of the
  class can move are the problems listed as they are, after "No Equity holding in scope can be sold: …" (or bought).
- **The unexplained-departure check is global.** `claudeWeightsDifferFromTargets` looks at every class, and
  `unexplainedDeparture` is true only when the decision carries no client_basis or cited-basis text at all; any such
  text counts as the explanation (Stratovell can't judge whether it addresses the departure; the advisor reads it).

Tests: `tests/connector/instructions.test.ts` (the three texts carry the owner's sentence and no longer say "separate
from the advisor"), `tests/engines/allocationProposal.followsTargets.test.ts` (the fictional Okafor brokerage and IRA
from the synthetic statements, targets 60/35/5 and the run's six legs: aligned within the tolerance; no targets, targets
not totalling 100, a held class without a target, an unvalued holding; a retained security and a refused group explained;
Claude's departure with and without client_basis; through the real agent loop, the tool result's `follows_targets`).

## Task 3: one-screen review and approval of Claude's proposal

Owner finding R3: the owner approved version 1 of the fictional Okafor proposal after the real-Claude run and was slowed
down by the review. Each recommendation had an "Advisor approved" checkbox and a status dropdown that repeated it, a
prose toggle whose help text named a "math toggle" that doesn't exist, 26 lowercase types in one list (the plan counted
31), and a long always-open card; approving the recommendations ("Approve all eligible") and approving the version (on
Deliver) were two separate acts on two screens. Claude's draft card led with its inputs and evidence, not its decision.
Owner corrections (binding): keep the advisor's client-facing control and never default it on; group the types without
removing any; one review-and-approval action that is all or nothing, revalidated when it is confirmed, and that can't
bypass any safeguard.

### What the code holds today (read before the change)

- **Status.** `RecommendationStatus` is `draft | needs_review | approved | excluded | implemented`. `excluded` is a
  rejection, set and cleared by Reject and Reopen with its reason and date; `approved` is set beside `approvedByAdvisor`
  by every approve path; `needs_review` marks drafts from Claude or the connector and approvals cleared by an edit;
  `draft` is the default. `implemented` is set only by the dropdown; the dashboard shows the status as a label. The
  dropdown could also set `approved` without the approval or `excluded` without the Reject flow, so it duplicated, and
  could contradict, the checkbox and Reject.
- **`includeInPdf`.** New recommendations are created with `false` (`newRecommendation`, desk drafts, Claude and
  connector drafts); a Keep current draft with `true`. The card's Approve button and `approveAllRecommendations` set it
  to `true` when they approve; the editor's checkbox sets it either way. It decides whether the recommendation's prose is
  printed in the client proposal (`proposalStory`, the PDF template); an approved action left out still moves the
  figures. Readiness requires at least one approved recommendation with it on (`approved_recs`).
- **Version approval.** `approveVersion(note)` in the store (`buildSnapshot`, the shared readiness via
  `workspaceReadiness`) appends a version and changes nothing else; it is called from Deliver (`src/app/review/page.tsx`).

### Contract impact note (written before the first code change)

Per [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md).

| Area | Impact |
|---|---|
| Engine and ordering | **Affected (composition only, no new rule).** `src/engines/bulkApproval.ts` adds `approveVersionPlan(ws, now)`: the active alternative's non-example recommendations are judged by `bulkApproval` (pending, known Claude, connector or advisor origin, explicitly sized, a Keep current with its reason, not exploratory, not restricted); if any pending one isn't eligible the plan is refused with one reason per record, worded as the card already words it. Otherwise the eligible records are marked approved (`approvedByAdvisor: true`, `status: "approved"`; `includeInPdf` untouched) on a copy of the workspace and the shared readiness (`workspaceReadiness`, the gate `buildSnapshot` applies) is run on that copy; every failing check is a reason. A version that already matches the workspace with nothing new to approve is refused (`snapshotStatus`). It returns `{ ok: true, ids, recommendations }` or `{ ok: false, reasons }` and changes nothing. No calculation, eligibility rule or readiness check changes. |
| Desk and previews | **N/A in behaviour.** Previews, the desk and the card's `evaluateSelection` are unchanged; the card's summary reads `followsTargets` (Task 2) and `groupPaper`/`evaluateSelection` figures it already showed. |
| Store paths | **Affected.** A new action `approveRecommendationsAndVersion(note?, shown?)` re-reads the workspace when it is confirmed (every action freshens from storage first), runs `approveVersionPlan` and then `buildSnapshot` on the approved copy (the same gate again), and only when both pass writes the approvals and the new version in **one** `set()` (one persisted write). Fix round 1: `shown` is the pending records the dialog listed; if the set to approve differs when confirmed, it refuses and writes nothing. A refusal or an error writes nothing: no approval without its version, no version without its approvals. The existing paths stay: `approveVersion` (Deliver, unchanged), the card's per-record approval (now the row's Approved checkbox, the same linked-group rule and store guard), the editor checkbox, Reject and Reopen. **No approve path in the interface sets `includeInPdf` any more** (owner correction: previously excluded prose is never included automatically); the row's and editor's "Show in client proposal" control is the only thing that changes it, and the default for new records stays `false` (Keep current `true`). `approveAllRecommendations` is no longer called by the page, and (fix round 1) no longer sets `includeInPdf` either: it approves only. Test suites that relied on the old implicit include tick it explicitly (`approveAndShow` in `tests/support/allocationFixture.ts`). `STORE_VERSION` stays 13; no field, migration or default changes; existing records' values are never rewritten. |
| Readiness | **Unchanged.** The plan and the store run the one shared readiness on the would-be workspace; the browser, Deliver and the final-PDF route keep the same evaluation. |
| Copilot | **N/A.** No snapshot, tool or instruction change. The draft card is reorganised only: the decision and a plain summary first, every piece of evidence, the working paper and citations kept behind "Show working", the same add semantics and guards behind one "Add to proposal" button. |
| Old shares and drafts | **Unchanged.** Nothing is stored about the summary; it is derived when read. Earlier drafts open with their stored wording; "Follows your targets" appears only when `followsTargets(...).aligned` is true, never for no valid targets. |
| Backups | **N/A.** No persisted shape changes; `status`, `includeInPdf` and the types keep their stored values. |
| Transitions | **N/A.** No holding, account or recommendation reference changes. |
| Alternatives | **Affected (read only).** Approve version covers the active alternative's records; approvals outside it stay subject to readiness's one-alternative rule, as before. |
| Money semantics | **N/A.** No amount, currency or FX change. |
| Privacy and authority | **Unchanged.** Only the advisor approves, through one confirmation; nothing is shared; synthetic data only. |

Interface changes: the status dropdown leaves the editor; "Approved" (checkbox) is the one approval state, Reject keeps
rejection, and the remaining progress values (draft, needs review, implemented) stay reachable under the editor's
"More options" without changing the stored field. The 26 types are grouped into six sentence-case groups
(`src/domain/recommendationTypes.ts`); every stored value stays selectable and is stored unchanged.

Tests: `tests/engines/bulkApproval.version.test.ts` (Okafor after Add to proposal: ok with the run's ids; one
recommendation that can't be funded or sized refuses with its reason and approves nothing; excluded prose stays excluded;
revalidation at confirmation; a failing gate or an error mid-way leaves no approval and no version; earlier versions and a
Keep current untouched), `tests/recommendations/simplePage.test.tsx` (no status select, no "math toggle", every type
selectable, the client-facing control kept, one Approve version action).

Addendum (Codex round 1; supersedes the Copilot row's "no tool change"): `propose_allocation`'s `follows_targets` adds the
code `restricted_purchases` to `not_aligned_because` when the approval guard's own restriction check
(`approvalRestriction`, run by `followsTargets` on each measured action) refuses a purchase now. Only the code is returned,
with no restriction text echoed. It is derived when read and nothing is persisted. `TOOLS_VERSION` stays
`claude-led-2026-12-16-targets`: Task 2 introduced it and it is still unreleased, and an additive result code in the same
unreleased change keeps the version (precedent: COMPLETE_PROPOSALS.md, the approved-list field; RELEASE_READINESS.md,
additive field).

## Task 5: suggestions from the statement, confirmed by the advisor

Owner finding R9: after the Okafor import every account showed tax treatment "Not recorded", even "IRA — Traditional";
the desk's funding showed "No eligible cash chosen" on every account; and every statement value had to be confirmed
again on Accounts & Assets after the import review. Owner corrections (binding): suggest a tax treatment only from an
unambiguous recorded account type, never from a name; a cash suggestion is the account's own cash line, in that line's
currency, under every funding rule; statement values that passed reconciliation and validation can be confirmed at the
end of import review with the same record and gate as today's bulk confirm, and anything else keeps today's check.

### What the code holds today (read before the change)

- **Tax treatment.** `Account.taxTreatment` (`{ value, reviewedAt }`) is the advisor's reviewed record. It is written
  only by `withTaxTreatment` through the store's `recordAccountTaxTreatment` (Accounts & Assets' select, Add account, the
  question card). Every reader goes through `taxTreatmentStatus(a)`: `shareChecks`, `allocationBasis` (the basis
  fingerprint), `actionTaxFacts`, the connector share (`connectorInputs`), the evidence register, `questionFacts`, the
  question card and payload answers, `accountTypeAndTax` (the proposal's accounts table and PDF) and backups.
- **Eligible cash.** `Account.funding` (`{ cashHoldingId, reserve, reserveCurrency }`) is written only by the store's
  `setAccountFunding`, which refuses a line that isn't a cash line of that account or a reserve not stated in the line's
  `cashBasisCurrency`. The desk's `FundingRow` writes it with the reserve the advisor typed (starting at 0). Readers:
  `fundingProblem`, `reserveStatus`, `destinationProblem` and the unit drop rule (`proposalEngine`), the desk,
  readiness (`complianceEngine`), `allocationProposal`, `strategyProposals`, `allocationBasis`, the connector share,
  the evidence register, Recommendations' preview and the PDF.
- **Statement values.** An imported holding arrives `advisorVerification: "unverified"`. Accounts & Assets'
  `ValueReviewTable` confirms one row or, in bulk, the pending rows with no blocking flag, after a browser confirm,
  through `setHoldingsVerification(ids, "advisor_approved")`. Readiness ("All holding values confirmed",
  `holdingsNeedingReview`), `allocationProposal`'s funded-leg check, `valuationProvenance` and the PDF read the field.
  Import completeness (`importCompleteness` on the source document) is a separate gate and isn't changed by confirming.

### Contract impact note (written before the first code change)

Per [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md).

| Area | Impact |
|---|---|
| Engine and ordering | **Affected (new pure functions, no new rule for any recorded value).** `src/engines/taxFacts.ts`: `suggestedTaxTreatment(type)` maps the recorded `AccountType` only: `ira_traditional` → tax-deferred, `ira_roth` → tax-exempt (the enum's "tax-free"); every other type → `null` (see the controller ruling below). `taxTreatmentSuggestion(account)` is `null` whenever the account already has a record (an answer, Unknown included, is never second-guessed) and never reads the account's name. `src/engines/statementSuggestions.ts`: `suggestedEligibleCash(account, holdings)` (normalized holdings) names the account's own cash line only when the account has no funding rule, isn't a liability account, has exactly one cash line, and that line is valued (`valuation.status === "valued"`, a positive amount, in its own `cashBasisCurrency`); otherwise `null`. `statementConfirmation(holdings, document, fx)` lists the values eligible for confirmation at import: the document's recorded completeness is `complete` (reconciled), it states a date, and each holding is unconfirmed, read from the statement (not entered by the advisor), dated the statement date, with no data-quality issue and none of the value check's flags (no FX rate, stale or placeholder price, no value, quantity × price mismatch, statement total mismatch, balance only, no date, class not stated). The flags move unchanged from `ValueReviewTable` into `src/engines/valueReview.ts` (`valueFlags`), read by both. No calculation, valuation, FX or funding rule changes. |
| Desk and previews | **Unaffected until Confirm.** The desk's funding row shows "Use this account's cash (USD …)" with Confirm only where `suggestedEligibleCash` names a line; nothing is written until Confirm, and Confirm calls the same `setAccountFunding` the chooser calls, with the chooser's starting reserve of 0 in the line's currency (the store's own guard still decides). Previews read `account.funding` as before. |
| Store paths | **Affected (one action, no field).** `confirmStatementValues(documentId)` re-reads the workspace, runs `statementConfirmation` on that document's holdings and calls the existing `setHoldingsVerification(ids, "advisor_approved")`: the same record and the same `updatedAt` stamp as the bulk confirm. The import review's "Confirm statement values as of <date>" only marks the choice on screen; the action runs after the import has been saved (Import Center load, onboarding's commit), so a refused or unsaved import confirms nothing. Tax Confirm calls `recordAccountTaxTreatment` with the suggested value; cash Confirm calls `setAccountFunding`. `STORE_VERSION` stays 13; no persisted field, default or migration. |
| Readiness | **Unaffected until Confirm.** Readiness, the readiness hook, Deliver and the **final-PDF route** read only `taxTreatment`, `funding`, `advisorVerification` and `importCompleteness`. A suggestion is computed in the screen and passed nowhere else, so every check (tax facts in `shareChecks`, funding and reserves, "All holding values confirmed", "Imported documents fully accounted for") gives the same result with or without it; after Confirm it gives exactly the result of the manual choice. Values left out of the import-time confirmation keep the existing check on Accounts & Assets. |
| Copilot | **Unaffected until Confirm.** The connector share, `questionFacts`, the evidence register and Stratovell AI's snapshot read the records, never a suggestion. A suggestion isn't shared, cited or hashed; Claude sees "not recorded" until the advisor confirms, then the same record a manual choice gives. No tool, schema or `TOOLS_VERSION` change. |
| Backups | **N/A.** No persisted shape changes; suggestions aren't stored. |
| Transitions | **N/A.** No reference is created except by the existing actions on Confirm. |
| Alternatives | **N/A.** Funding and tax treatment are account records shared by every alternative, as today. |
| Money semantics | **Unaffected.** The cash suggestion is shown in the line's own currency, from the valuation the funding rules already use; a line with no rate to the reporting currency, or no value, gets no suggestion. Nothing is converted or relabelled; the reserve is stated in the line's `cashBasisCurrency`, as the store requires. |
| Privacy and authority | **Unchanged.** Every record is still the advisor's choice by an explicit Confirm; nothing is inferred from names; synthetic data only; no new service, key or provider. |

Tests: `tests/engines/suggestedTaxTreatment.test.ts` (every `AccountType`, unknown values, an existing record or
Unknown, the name never read), `tests/accounts/suggestions.test.ts` (readiness, share checks and the connector share
unchanged by a suggestion; Confirm writes the same record as the manual choice; the cash suggestion's currency and every
no-suggestion case; statement confirmation excludes mismatched, unverified, other-currency, entered, flagged and
undated values and records the bulk confirm's record), plus server-rendered markup of the suggestion rows.

### Addendum: controller ruling on the tax mapping (written before the code)

The owner's correction (suggest only when the evidence supports it; an ambiguous type implies no treatment) overrides
the plan's table, and agrees with the earlier ruling that "brokerage alone says nothing about tax". A suggestion is kept
only where the type alone settles the treatment:

| `AccountType` | Suggestion | Why |
|---|---|---|
| `ira_traditional` | Tax-deferred | A traditional IRA is tax-deferred by definition. |
| `ira_roth` | Tax-exempt | A Roth IRA is tax-free by definition (the enum's value is `tax_exempt`). |
| `brokerage` | none | May be individual, joint, trust, entity or custodial; the type doesn't settle how it is taxed. |
| `401k` | none | May hold Roth money beside pre-tax money. |
| `pension`, `trust`, `joint`, `individual`, `custodial`, `corporate`, `foundation`, `endowment` | none | Ownership or plan form, not a tax treatment. |
| `bank_checking`, `bank_savings`, `insurance_policy_account`, `annuity_account` | none | Treatment depends on the owner or the contract. |
| `crypto_wallet`, `real_estate_portfolio`, `private_equity_account`, `private_credit_account`, `hedge_fund_account`, `business_ownership`, `liability_account`, `custom` | none | Not a tax wrapper. |

The enum has no Roth 401(k), 403(b), SEP or SIMPLE IRA type, so none is added; any value outside the enum gives none.
Consumers are unchanged by this narrowing: fewer accounts show a suggestion, and Confirm still records exactly what
choosing the value records.

### Addendum: review fix round 1 (written before the code)

- **The confirmation covers exactly what was shown.** The import review counts eligible values against the engagement
  open when it is shown. "Load as new client" then starts a blank engagement with its own reporting currency and rates,
  so a recount on saved state could differ. The review now keeps the rows it showed as eligible, identified by their
  source rows: their position in the import's conversion and their name, amount, currency, date, page and statement
  line. After the save, those rows are matched to the saved holdings (`matchShownRows`), and
  `confirmStatementValues(documentId, shownIds)` records only the ones that are both shown and still eligible on saved
  state (`statementConfirmation`). It never records a value that wasn't shown. If fewer are recorded than were shown,
  the advisor is told how many still need their own check. Both the Import Center, on Accounts & Assets after the load,
  and onboarding report the result in one sentence (`statementConfirmedNotice`). The Import Center passes the counts in
  the address it already opens (`?review=1`); no state is persisted. Same record and gate as before.
- **Statements only.** The step and the eligibility rule apply only to statement documents (a holdings table or
  positioned report). A financial plan's balance-sheet lines are never confirmed here.
- **"Stale" flag.** The value check's "Price out of date" flag reads `priceFreshness === "stale"`, which an import never
  sets (imported values are `manual`). It is kept in the shared rule, as in the existing bulk confirm, so a value marked
  stale later by a refresh is still excluded. Statement age itself isn't a flag here; readiness's valuation checks are
  unchanged.

## Task 6: firm and advisor details once, with a way back

Owner finding R6: firm and advisor details block approval late; the Firm page's inputs have no associated labels and no
way back to the proposal; the details are re-entered for each client. Owner corrections (binding): reuse the existing
firm-copy mechanism (no second one); copy only advisor and firm-branding fields, by an explicit allow-list; the fictional
sample never overwrites the advisor's firm and never receives it; early, reusable setup from the clients home; a visible,
associated label on every Firm input; a "Back to" bar driven by `?return=`, a same-origin path bound to the engagement
it came from; no persisted field and no store version change; approval gates unchanged.

### What the code holds today (read before the change)

Firm settings live in each workspace (MULTI_CLIENT_MANAGEMENT.md, decision D2): `advisor` (an `AdvisorProfile`: id,
name, email, firm name, phone, logo, accent colour, licence numbers, jurisdictions) holds both the advisor of record
and the firm branding. The mechanism that keeps them "in place when you start a new client" is:

| Path that starts a client for real use | How it starts | Firm kept today? |
|---|---|---|
| Clients › Upload a statement / Enter manually | `newEngagementText(firmSourceText(...))`: a new engagement key | Yes: `advisor` and the reference library (`strategies`, `models`, `approvedList`) of the source engagement |
| Clients › Restore a backup, as a new client | `ClientDialogs` builds `restoredState` with the source engagement's `advisor` | Yes: `advisor` (the backup's firm only if the advisor ticks it; the default when no engagement is left) |
| Import Center › Load as new client | store `loadImportedEngagement`, in place | Yes: the same workspace's `advisor` and library |
| Start your own engagement (`/sample/start-own`) | store `startNewClient`, in place, only when this tab's key held nothing at load | Yes, but there is nothing of the advisor's to keep: the tab is bound to an empty key only when no live engagement exists |
| Try the fictional sample | its own key (`stratovell-sample-workspace`), never in the registry | Not a real-use engagement: nothing copied in or out |

`firmSourceText` picks the engagement opened last in this browser, else the newest. Gaps: (1) every path copies the
whole `advisor` object as saved, whatever keys it holds; (2) when the engagement opened last still carries the
fictional sample firm (a first visit seeds it into the advisor's own key, adopted as engagement #1), a new client gets
the sample firm even though the advisor set their own firm in another client; (3) the Firm page is reachable only from
inside an engagement, and its readiness link (`advisor_profile` → `/firm-branding`) has no way back.

### Contract impact note (written before the first code change)

Per [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md).

| Area | Impact |
|---|---|
| Engine and ordering | **Affected (copy rule only; no calculation).** `src/engines/engagements.ts` gains the allow-list and the source choice, used by every path above: `FIRM_ADVISOR_FIELDS` = `id`, `name`, `email`, `firmName`, `phone`, `logoDataUrl`, `accentColor`, `licenseNumbers`, `jurisdictions`; `carriedAdvisor(value)` builds a fresh `AdvisorProfile` from those keys only (strings and string arrays only; a logo that fails `checkLogoDataUrl` and an accent that fails `isValidAccentColor` are dropped; no `id` → nothing is carried). `firmSource(reg, read, lastOpened)` keeps today's order (opened last, then newest) but prefers the first readable engagement in that order whose firm is the advisor's own (`isCustomFirm`), so the fictional sample firm never replaces the advisor's firm; with no such engagement it is exactly today's choice. The sample's key is never a candidate (it is not in the registry). Workspace-level keys copied stay exactly today's: `advisor` (now allow-listed) plus the advisor's reference library `strategies`, `models`, `approvedList` on the paths that copy it today (Clients create, Load as new client, Start your own); restore keeps the backup's own library, as today. Nothing else is copied: no `client`, `accounts`, `holdings`, `sourceDocuments`, `recommendations`, discovery answers or notes, `insights`, `workingDraft`, `alternatives`, `classifications`, `snapshots`, `pdfHistory`, `shareSettings`, `fxConfirmation` or proposal content. |
| Desk and previews | **N/A.** No desk or preview input changes; a new engagement starts blank as today. |
| Store paths | **Affected (no field).** `startNewClient` and `loadImportedEngagement` keep `carriedAdvisor(s.advisor)` instead of the object as saved: same values for any advisor written by the app. No new action, no persisted field, `STORE_VERSION` stays 13. |
| Readiness | **Unchanged.** `advisor_profile` still requires an advisor name and firm name, in the browser and in the final-PDF route. The readiness link for it gains `?return=<path>&for=<binding>` in the screens that render it (the readiness pill, the Deliver panel, the Proposal screen's "Still to resolve", the next-step bar and the top bar's Firm links); the rule, its count and every gate are untouched. |
| Copilot | **N/A.** Shares never carry the advisor or firm; no tool or schema change. |
| Backups | **N/A.** Export, the strict schema, upgrades and restore are unchanged. Restore as a new client keeps today's choice (the source engagement's firm unless the advisor ticks the backup's) and passes that firm through `carriedAdvisor`; a replace restore keeps today's behaviour. |
| Transitions | **N/A.** Nothing is deleted, redirected or re-approved. |
| Alternatives | **N/A.** |
| Money semantics | **N/A.** No amount, currency or date is copied or changed. |
| Privacy and authority | **Unchanged, tightened.** Only the allow-listed advisor fields cross from one workspace to a new one. Approved versions and PDFs are unaffected: a snapshot keeps the advisor it was approved with inside the source engagement, a new engagement starts with `snapshots: []` and `pdfHistory: []`, and an existing engagement's workspace is never written by a carry. The sample's saved workspace and its frozen data are never read as a source and never written. |

**Return contract (UI only, nothing persisted).** A link into the Firm page from an engagement screen carries
`return` (the screen's path) and `for` (the tab's binding: the engagement ID, or `sample` / `legacy` for the sample and
a browser with no engagements). `safeReturnPath(return, for, active)` (`src/lib/returnLink.ts`, pure) accepts only a
same-origin relative path: it must start with a single `/`, contain no `//` at the start, no backslash, no whitespace or
control character and only URL path and query characters (so no `javascript:` or absolute URL), and must not be the Firm
page itself. A path inside an engagement is honoured only when `for` equals the binding of the tab showing the Firm page;
otherwise (another client is open in this tab now, or the link was opened elsewhere) the bar offers "Back to clients"
instead. `/clients` needs no binding. The Firm page reads the parameters on the client only.

**Early setup.** The clients home gains "Firm details", opening the Firm page of the engagement new clients copy from
(`firmSource`, through `?e=`) with `return=/clients`. With no engagement yet, "Set up your firm first" starts the first
client's engagement through the existing New engagement path and opens its Firm page with a return to the statement
upload, so the details entered there are the ones every later client copies.

**Labels.** Every Firm input gets a visible `<label htmlFor>` tied to its `id` (firm name, advisor name, email, phone,
accent hex), the colour picker and the hidden logo file input an accessible name.

Tests: `tests/engines/engagements.firmCarry.test.ts` (each creation path keeps exactly the allow-listed advisor fields
and none of the client's data; the sample firm never wins over the advisor's own; the sample's key is untouched),
`tests/firm/returnLink.test.ts` (rejected forms, the binding, labels) and `tests/firm/firmLabels.test.ts` (server-rendered
markup: every Firm input has a label or accessible name).

### Addendum: review fix round 1

- **Back lands on the same step.** `return` now keeps the screen's view keys, `RETURN_VIEW_KEYS` = `discovery` (the
  guided questionnaire; nextStepTarget's `VIEW_KEYS`), `step`, `view`, `review` and `share`, and no other key (`e`,
  `q`, `update`, notices, `return`, `for` are dropped where the link is made and again where it is read).
  `safeReturnPath` still checks the whole value first, then resolves it on a placeholder origin (so `%2e%2e` segments
  are normalised and must stay on that origin), refuses a path that resolves to the Firm page, and keeps only the view
  keys. The binding rules are unchanged; `/clients` is returned without a query.
- **One read for the source, the copy and the header.** `firmSource` now judges each engagement by the copy's own read
  (`firmOfWorkspace`: versions 11 to 13, allow-listed), so a pre-v11 or unreadable workspace never outranks a readable
  one. Order: the first with the advisor's own firm, else the first whose firm can be copied, else the old choice. The
  clients home names the firm with the same read (`clientsFirmName`), so it names exactly what a new client gets.
- `FIRM_ADVISOR_FIELDS` is checked against `keyof AdvisorProfile` (`satisfies`), and `carriedAdvisor` copies by iterating
  it with one check per field. The clients home builds its Firm links with `withReturn`.

No persisted field, store version, readiness rule or backup changes.

## Task 7: readiness messages that fit the step

Owner finding R7: the readiness pill reads "Final PDF: 5 to resolve" before any statement, and the same list appears
three times (the pill's menu, Deliver and the PDF tab). Owner corrections (binding): make the guidance contextual;
preserve manual-entry workflows, existing engagements, Keep current, historical versions and Claude questions; no
change to the readiness or issuance gates (same blockers, same final-PDF route refusals). Controller ruling: "no
statement yet" means no portfolio evidence at all, that is no accounts and no holdings, never "no statement document",
so an advisor who entered accounts or holdings by hand gets the normal guidance.

### What the code holds today (read before the change)

| Surface | Reads | Shows |
|---|---|---|
| Top bar pill (`ReadinessPill`) | `useNextAction` → `readinessPillState(view, latest, proposal)` | "Final PDF: N to resolve" whenever a check fails, with a menu listing every item by stage (Task 6 return links on its Firm items) |
| Clients home row | `summarizeEngagement` → the same `readinessPillState` | The same text |
| Next-step bar | `nextAction({ holdings, view, latest, proposal })` | "Upload the client's statements" while there are no holdings, even when accounts were entered by hand |
| Deliver › Approve & present, Deliver › PDF, Deliver › Contents, the engagement overview (`/dashboard`) | `ReadinessPanel` | The full list, four times (Approve & present only while not ready) |

### Contract impact note (written before the first code change)

Per [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md).

| Area | Impact |
|---|---|
| Engine and ordering | **Affected (presentation order only; no calculation).** `src/engines/nextAction.ts` gains `hasPortfolioEvidence({ accounts, holdings })` (true when either is non-zero) and an optional `accounts` count on `NextActionInput`. The statement-first action ("Upload the client's statements", `/onboarding`) now needs no accounts and no holdings; an engagement with accounts entered by hand and no holdings yet gets the first readiness item in stage order, as every other engagement does. A caller that omits `accounts` gets today's behaviour exactly. Every later step keeps its order and precedence: Client and Portfolio items, then the share's work (a pending Claude question first), then the remaining items, recommendations waiting for approval, and the version steps. |
| Desk and previews | **N/A.** No desk or preview input or result changes. |
| Store paths | **N/A.** No store action, no persisted field; `STORE_VERSION` stays 13. |
| Readiness | **Unchanged gates; presentation affected.** `complianceEngine`, `readinessTasks` (its blocker set, items, count and links), `bulkApproval`, `approveVersion`, `finalIssuanceBlockers` and the final-PDF route are not edited. `readinessPillState` (`src/engines/deliverState.ts`) takes an optional `evidence` flag (default true, today's text): with no evidence it returns tone `start` and "Start by adding a statement", with no count; the pill and the clients home both pass it. The pill no longer opens a menu: while checks fail it opens the one full list, on Deliver › Approve & present (`/engagement/deliver/review#readiness`, a new anchor on the existing panel); before any evidence it opens the statement step (`/onboarding`, which keeps "Enter holdings manually"). The full `ReadinessPanel` renders only on Approve & present; the PDF tab, Contents and the engagement overview show one line (`ReadinessLine`: the same count from the same view, and a link to that list). `readinessNudge` keeps the time of the last nudge in memory, so a nudge sent just before moving to the list still lights it when it opens. Pinned by `tests/proposal/readinessContext.test.ts`: the same fixtures (empty, manual entry, manual entry with a Keep current, the seeded sample) give the same failing checks, labels and details, and the final-PDF route the same refusals, as at 1502d73; an archived version still refuses or issues as before. |
| Copilot | **N/A.** The share and the Copilot snapshot carry no pill text, next action or readiness view; nothing in `src/copilot/` changes. A pending Claude question keeps its place in the next action. |
| Backups | **N/A.** Nothing persisted changes. |
| Transitions | **N/A.** No route or address is removed: the readiness items' own links are unchanged and still carry Task 6's return to the Firm page from Deliver's list, the Proposal screen's "Still to resolve" and the next-step bar. Nothing links to the pill's menu or into the removed panels (checked by search). |
| Alternatives | **N/A.** |
| Money semantics | **N/A.** No amount, currency or date changes. |
| Privacy and authority | **Unchanged.** No new service, key or provider; the advisor still approves and issues; approved versions reprint exactly as approved. |

### As built (differences from the note above)

- `readinessNudge` keeps no memory of the last nudge: the PDF tab's locked "Final PDF: approve a version first" is now a
  link to `#readiness`, which the Deliver stage focuses and outlines when it opens (`StageSection`'s anchor focus); the
  nudge still lights the stages that hold work. Only the module's comment changed.
- The engagement overview's line stays quiet before any evidence, because its start card ("Start with the client's
  statements", with "Enter holdings manually") already says where to start, on the same evidence rule.
- `EngagementRow.pill` takes the same `PillTone` (`start`, `warning`, `positive`); the clients home shows `start` in its
  plain text colour.
- On a 390px phone the pill and the next-step text no longer cut their words (R10's first two items, owned by Task 8, for
  these two texts only): the pill wraps to two lines within 9rem without its icon and the household name beside it gives
  way; the next-step label wraps. Nothing else in the top bar or the bar changes.

### Addendum: review fix round 1 (controller ruling, written before the code)

- **The next step is restored exactly.** The evidence rule (any account or holding) decides only the pill's and the
  line's "Start by adding a statement" wording. `nextAction` goes back to its 1502d73 contract: `NextActionInput` has no
  `accounts`, and while there are no holdings the next step is "Upload the client's statements" (`/onboarding`, which
  keeps "Enter holdings manually"), in the top bar's next-step bar and the clients home's Next column alike. An
  engagement with accounts entered by hand and no holdings therefore keeps that step, as before; the contract row
  "Engine and ordering" above no longer applies.
- **A version keeps the count.** When the engagement has an approved version (issued or not), the pill and the line
  never say "Start by adding a statement", even if its accounts and holdings were later deleted: they show the count,
  as before this task. `readinessPillState` starts only with no evidence and no latest version; `ReadinessLine` counts
  an approved version as evidence.
- `docs/roadmap/UNIFIED_READINESS.md` no longer describes the pill's menu.

No persisted field, store version, readiness rule, gate or Copilot field changes.

## Task 8, part A: a concise client proposal

Owner finding R8: the client PDF of a USD-only household runs to about 23 pages, much of it about things that don't
apply to the household (cross-border tax, manually valued holdings, a tax-loss harvesting calendar). Owner corrections
(binding): a more concise, relevant client PDF that keeps every necessary disclosure and leaves the Advisor record
complete; never treat missing evidence as proof that something doesn't apply (a section is left out only when recorded
evidence shows it doesn't apply; unknowns keep it); approved versions reprint exactly as approved, so the rule applies
only to versions approved after this change. Part B (phone fixes, one Claude entry point, the Harrow sample, the
backup filename) is a separate slice.

### What the code holds today (read before the change)

Every client-PDF section is one page (`pdf-page`); a section the advisor turned off in Contents is not printed. The
three topics the owner named are not pages of their own: they are lines inside other sections.

| Topic | Where it is printed in the client PDF | Advisor record |
|---|---|---|
| Cross-border | Currency Exposure page (07) and Country Exposure page (08), whose notes say how each is computed and, on Country Exposure, "Cross-border tax, reporting, and succession considerations may apply"; Proposed Portfolio's "Confirm cross-border tax and reporting implications for non-US holdings"; the Tax page's caveat ("... and cross-border tax considerations for non-US holdings") and its plan step "Cross-border items reviewed with the household's tax counsel prior to execution"; the "Cross-Border Considerations" disclosure when the advisor includes it | Not printed |
| Manually valued holdings | Risk page row "Manually valued holdings: N"; Data Sources stat "Manually Valued: N"; the Tax page's plan step "Manually valued holdings are refreshed in coordination with sponsors and counsel"; the Assumptions line "Manually valued or sponsor-reported values are advisor estimates ..." | Data Sources and Assumptions pages are shared with the client PDF |
| Tax-loss harvesting | Proposed Portfolio's "Where applicable, sequence taxable events to align with the household's tax-loss harvesting calendar" | Not printed |

How a version reprints: an approved version freezes its inputs, including optional layout markers that say which
rendering it was approved under (`deliveryLayout`, `holdingCurrencyLabels`, `recordLayout`, all literal strings,
covered by the fingerprint, kept by backups). `snapshotTemplateProps` passes a marker to the template only when the
version holds it, so a version without it reprints as it was approved. The final-PDF route renders a version only through
`snapshotTemplateProps`, and a workspace draft (the route's `state` path and the in-browser preview at `/proposal-pdf`)
passes the current constants. No existing marker can carry this change: every version approved since PR 7 holds all
three, and those must keep their full section set.

### Contract impact note (written before the first code change)

Per [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md).

**The marker.** One optional, additive literal in a version's inputs: `clientSections?: "applicable-v1"`
(`src/domain/clientSections.ts`, `CLIENT_SECTIONS`). `buildSnapshot` writes it on every version approved from this
change on; absence means the full section set (every version approved before it). It is covered by the fingerprint (a
version can't be switched between layouts without failing its integrity check), an unknown value is refused by
`checkSnapshot`, and backups keep it. Nothing reads it except the client PDF's section choice; `snapshotStatus` only
leaves it out of the comparison for a version that doesn't hold it, as it does for the other markers. No
`STORE_VERSION` change and no migration.

**The rule** (`src/engines/pdfDocuments.ts`, pure, over the shared engines' outputs; `true` means the topic applies and
is printed):
- `crossBorderApplies`: false only when the client's tax residency and country of residence are the reporting country,
  every account's currency is the reporting currency and its country, where recorded, the reporting country, and every
  current and proposed holding (liabilities and cash included) has a recorded currency equal to the reporting currency
  and a recorded country equal to the reporting country. Any unknown or any other value keeps it.
- `manualValuesApply`: false only when no holding's value is a manual valuation and every holding's value source is a
  known kind (statement, advisor-entered, advisor override or recorded market data), both for the value used
  (`resolveValuation`) and the holding's own source. A mock or placeholder source counts as unknown.
- `taxLossHarvestApplies`: false only when no approved action is a tax-loss harvest and, for every holding with a cost
  basis question (`hasCostBasisQuestion`), its account's tax treatment is recorded (`taxTreatmentStatus`) and, when that
  is taxable, its cost basis is recorded (`costBasisStatus`), its value used is in its own currency and not below the
  cost basis, and any recorded unrealized gain or loss isn't negative. An account whose tax treatment is not recorded
  or Unknown, or a missing or Unknown cost basis, keeps it.

**What a concise client PDF leaves out** (only with the marker, only in the client document, only when the rule says
the topic doesn't apply):
- Cross-border: the Currency Exposure and Country Exposure pages, when Current Portfolio is printed: their two notes
  move there word for word, with one line saying every holding is in the reporting currency and country. Proposed
  Portfolio's cross-border line and the Tax page's cross-border plan step.
- Manually valued: the Risk page's "Manually valued holdings" row, the Data Sources "Manually Valued" stat and the Tax
  page's plan step about refreshing manual values.
- Tax-loss harvesting: Proposed Portfolio's harvesting-calendar line.

**What always stays.** Every disclosure the version froze (its Disclosures page, the required ones and any the advisor
included, among them "Cross-Border Considerations"), the cover's sample disclaimer and every page's sample notice, the
Tax page's caveat paragraph word for word (cross-border mention included), the Assumptions page word for word (the
manual-values line included) and the two exposure notes (moved, not dropped). The Advisor record is not changed at all:
the rule is never applied to it.

| Area | Impact |
|---|---|
| Engine and ordering | **Affected (presentation only; no calculation).** New pure predicates in `pdfDocuments.ts` over `resolveValuation`, `valueProvenance`'s source kinds, `taxTreatmentStatus`, `costBasisStatus` and the evaluator's proposed holdings the template already computes. The loss test compares the value used with the recorded cost basis, in the holding's own currency; a value in another currency keeps the topic. No figure changes. |
| Desk and previews | **Affected (the client document only).** The in-browser preview (`/proposal-pdf`) passes `CLIENT_SECTIONS` with the other current markers, so it shows what a version approved now will print. The template applies the rule only when the prop is present and the document is the client's. |
| Store paths | **Affected (one optional field written on approval).** `buildSnapshot`'s capture adds `clientSections`; no action, no store field, `STORE_VERSION` stays 13. |
| Readiness | **Unchanged.** No readiness check, approval, issuance or final-PDF route refusal changes; the route renders a version only through `snapshotTemplateProps`, as before. |
| Copilot | **N/A.** The share and the Copilot snapshot carry no approved version's inputs or PDF sections; nothing in `src/copilot/` changes. |
| Backups | **Affected (additive).** The v13 version schema gains `clientSections: z.literal(CLIENT_SECTIONS).optional()`; export and restore round-trip it byte-identical. A version without it restores as before; older envelopes (v6 to v12) are unchanged. |
| Transitions | **N/A.** No holding, account or reference changes. |
| Alternatives | **N/A.** |
| Money semantics | **N/A.** No amount, currency, rate or date changes; the rule only reads recorded currencies, countries, value sources and cost bases. |
| Privacy and authority | **Unchanged.** No new service, key or provider. Approved versions reprint exactly as approved: a version without the marker prints its full section set, and one with it prints the same concise set every time. |

Tests: `tests/pdf/conciseClientPdf.test.ts` (each predicate's proven-absent and unknown cases; the concise Okafor-style
PDF without the three topics and with every disclosure heading; a household that needs each topic keeps it; a legacy
version reprints byte-identical to the code before this change; a new version reprints identically; the Advisor record
is byte-identical to the code before this change apart from the version fingerprint; the marker's fingerprint, schema,
backup and status; the final-PDF route issues the same document and keeps its refusals). Existing golden tests that
build a historical version by removing markers also remove this one (an intended update).

### As built (differences from the note above)

- When the two exposure pages are folded, the pages after them keep consecutive numbers (Risk becomes 07 rather than
  09); a version without the marker, and the advisor record, keep today's numbers.
- `src/engines/proposalStory.ts` needed no change: Your Proposal reads no section, and the advisor record's sentence
  about what the client PDF contains stays true of the concise set.
- Page counts (fictional households, Chromium print, recorded rather than asserted): the Okafor-style household goes from
  19 to 17 pages; with a second, tax-deferred account, 20 to 18. A household that needs every topic keeps its 19. The
  advisor record is unchanged (11 and 12 pages). The owner's 23-page run had two accounts and six trades; within the
  binding rule the two exposure pages are the only whole pages the three topics account for, so 12 pages is out of
  reach without leaving out sections the owner didn't name.

### Addendum: controller rulings round (written before the code)

Four rulings on the first round. None changes a readiness check, an approval, issuance or a final-PDF route refusal;
`STORE_VERSION` stays 13, no store field, persisted field or migration is added, and a version without the marker still
reprints byte-identical to `bb8310b`.

**1. A default is not evidence (cross-border).** The import writes `country: opts.country` (the client's reporting
country) on every holding and `currency: eh.currency ?? opts.reportingCurrency`, and the manual-entry forms prefill both
from the account or the client. A holding's own `currency` and `country` therefore never show where the value came from.
What the code already records, checked before this change:

- `ExtractedHolding` has no country field, so no statement line ever states one; the holding's `sourceTrace` points at
  the document and page, not at an extracted line, and a version's frozen documents have their extraction stripped
  (`forReadiness`), so a version could never show a line's currency anyway.
- A `MISSING_CURRENCY` warning marks a defaulted currency, but its absence proves nothing: the advisor-entered-value path
  replaces the warnings, and a holding entered by hand or seeded has none.
- A security classification record is the only stored trace. Its `issuerCountry` is stated by a source: the record is
  verified (SEC EDGAR or the recorded fixture), advisor-entered (the advisor typed it), or the field was corrected by
  the advisor (a correction, including an accepted suggestion). This is the exposure engine's own basis rule
  (`fieldBasis`), now exported and shared. Its `currency` is different: the lookup copies the holding's own currency
  into a verified record and `advisorRecord` writes none, so only an advisor correction of `currency` states it.

The rule: cross-border is left out only when the client's residence and tax residency are the reporting country, every
account is in the reporting currency and (where recorded) country, and every holding passed (current and proposed, cash
and liabilities included) is in the reporting currency and country **and** has a classification record whose
`issuerCountry` is stated under `fieldBasis` and whose `currency` is set by an advisor correction, both equal to the
reporting country and currency. A record with Claude as its source counts for nothing. Anything else is unknown and the
section is kept. The template reads the version's frozen classifications (every marker version has them, since the
marker is written with `recordLayout`), the route's workspace state (shape-checked as the readiness gate does) and, in
the preview, the store's. **In practice cross-border is kept for every imported client today, and for every client
entered by hand:** the app offers no currency correction in its review panel, and cash and liability lines have no
record. It can be left out only for a household whose every holding carries such a record (a restored backup, or a
future currency review).

**2. Concise through layout (marker versions only).** Every remaining section keeps its content and its page in the
client PDF. A short section may now share a section box with the one before it instead of forcing a page break:
Manager and Strategy Sleeves and Advisor Recommendations continue after Proposed Portfolio; Country Exposure after
Currency Exposure; Tax Considerations after Risk; the Market Data Sources appendix and the Compliance Checklist appendix
after the Accounts appendix. Joined sections keep their own heading line (eyebrow, title, household) with a page break
avoided right after it, so their numbering and titles are unchanged; the box's footer and page number are the box's, as
for any multi-page section today. Order is never changed (Tax with Assumptions isn't adjacent, so it isn't joined). The
join is applied only when the document is the client's and carries `clientSections`; no stylesheet changes, so a legacy
reprint's markup and printable HTML are byte-identical. Page counts are recorded in the evidence, not asserted.

**3. Contents shows what a concise version prints.** A pure `contentsInclusion(sections, findings)` in
`pdfDocuments.ts` says, for each section and for the three line-level topics, whether a version approved now prints it,
with a one-line reason ("Not included: …" or "Kept: …"). Deliver › Contents shows it under each section's label and
lists the three topics, from the same findings the template uses (`clientTopicFindings`), over the store's holdings,
accounts, classifications and the evaluator's proposed holdings (`applyRecommendationsToProposed`). A section the advisor
turned off shows as not included with no reason.

**4. One gain-or-loss figure.** The client PDF's tax section prints no gain or loss figure (it says it calculates none),
and nothing else in `src/` computes one. A pure `unrealizedGainLoss(h)` in `taxFacts.ts` is the one figure: the value
used (`resolveValuation`) less the recorded cost basis, in the holding's own currency, rounded to cents; unknown when
the basis isn't recorded or is Unknown, when the value is in another currency or not finite, or when a figure recorded
on the holding disagrees with it in sign. The harvest predicate reads only this figure. No figure is added to the PDF
(that would be a content change).

| Area | Impact |
|---|---|
| Engine and ordering | **Affected (presentation only).** `pdfDocuments.ts` gains the three findings and `contentsInclusion`; `taxFacts.ts` gains `unrealizedGainLoss`; `exposureEngine.ts` exports `fieldBasis` unchanged. No figure changes. |
| Desk and previews | **Affected.** The preview page passes the store's classifications; Deliver › Contents shows the inclusion lines. |
| Store paths | **N/A.** Nothing new is written. |
| Readiness | **Unchanged.** |
| Copilot | **N/A.** |
| Backups | **N/A.** No schema change beyond the first round's marker. |
| Transitions, Alternatives | **N/A.** |
| Money semantics | **Unchanged.** The gain figure is read only by the predicate; no amount, rate or date changes. |
| Privacy and authority | **Unchanged.** No new data source, service, key or paid call. |

Tests: `tests/pdf/conciseClientPdf.test.ts` (an imported holding whose country came from the default keeps
cross-border; a record that is unverified, Claude's, without an advisor currency correction, or stating another value
keeps it; evidence-grade records let it go; the concise document has fewer section boxes than headings, every heading
once, consecutive numbers; the legacy golden is unchanged), `tests/pdf/contentsInclusion.test.ts` and
`tests/taxFacts.unrealizedGainLoss.test.ts`.

### Addendum: review fix round 1

`applicable-v1` has not been released, so the marker value is unchanged; from this round it is frozen (below).

- **Footers.** A concise document's sections share boxes, so the box's positioned footer printed once per box, mid-page,
  numbered by box. In a concise document the box footer is now hidden in print, and the page's own margin boxes carry
  the same text on every physical page: firm, preparation date and version at the bottom left, `"Page " counter(page)`
  at the bottom right, beside the sample notice in its centre box. The cover shows none of them. The styles are in
  `conciseClientPrintCss` (pdfStyles.ts), printed in the document's own `<style>`; `PDF_BASE_CSS` is unchanged, so
  older reprints and the advisor record are byte-identical.
- **Contents.** Each line-level topic names exactly what a concise version leaves out (the cross-border review steps,
  the manually valued count and refresh step, the harvesting line) and says what still prints (the country exposure
  note, the Tax caveat, the Assumptions line, any Cross-Border Considerations disclosure). The unknown wording is now
  "isn't confirmed on a security record".
- **Scope sentence.** Folded onto Current Portfolio, the two exposure notes print the investment-scope sentence once.
- **v1 is frozen.** The topic rules, the joins and the concise print styles are what an `applicable-v1` version
  reprints with; a change to any of them needs `applicable-v2`. The issuer-country basis is a frozen copy in
  `pdfDocuments.ts`, so the exposure engine's `fieldBasis` (unexported again, unchanged from bb8310b) can evolve on its
  own. Two golden hashes pin v1: one with cross-border kept, one folded.

Readiness, approval, issuance, the final-PDF route's refusals, the store and backups are unchanged.

## Task 8, part B: phone and accessibility fixes, one Claude entry point, the Harrow sample, the backup filename

Owner findings R10 and R11: on a phone the readiness pill and the next-step text are cut off; the landing page offers
two Claude paths, one about API keys; the allocation desk has its own "Stratovell AI" button; the built-in sample is
labelled "Okafor household" on the clients home, although its people are the Blackwells, so it is easily confused with
the fictional Okafor household of the real-Claude run. Owner corrections (binding): consolidate redundant Claude entry
points without breaking deep links (old URLs and anchors keep working or redirect); adopt "Harrow household" as the
clearly fictional sample; never put client or household names in backup filenames (`stratovell-backup-<date>.json`).
Controller ruling: the Harrow rename changes display text only; the sample's keys and record IDs stay as they are, so a
saved sample still opens; the fictional Okafor household used elsewhere (statement fixtures, acceptance scripts) is
untouched.

### What the code holds today (read before the change)

| Surface | Today |
|---|---|
| Landing, "Work with Claude" (`#claude`) | Two cards side by side where hosted analysis is offered: "In Stratovell, with your Claude Console API key" and "Use in Claude, with your Claude plan" (only the second without hosted analysis). Neither has a button. |
| Allocation desk (`/engagement/proposal/allocation`, old `/allocation-desk`) | A "Stratovell AI" button in the header opens `CopilotPanel` beside the desk. Nothing links to the panel itself: no query, anchor or route opens it. `?focus=id1,id2` (from "Show it on the allocation desk" on the Proposal screen) highlights and focuses actions; `?draft=` passes through. |
| Old Claude addresses | `/copilot`, `/use-in-claude`, `/use-in-claude/share` and `/engagement/proposal/claude` redirect to the Proposal screen with their query (`src/lib/legacyRoutes.ts`). `/#claude` is linked from the Proposal screen. |
| Sample | `SEED_CLIENT` (`cli_blackwell`, "Jonathan & Helena Blackwell", household "Blackwell Family Office"), its accounts, one business holding and one prewritten recommendation carry the Blackwell name; the sample brief keys that holding's concentration by its name. The clients home's sample row says "Okafor household". |
| Backup filename | `atlas-workspace-backup-<local date>.json` (no client name). Restore reads the file's text only; the name is shown, never parsed. |
| Phone top bar | One 56px row: wordmark, household name (cut with an ellipsis, about 118px at 390px and about 50px at 320px), the pill (up to 9rem), Firm (32px target). |

### Contract impact note (written before the first code change)

Per [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md).

| Area | Impact |
|---|---|
| Engine and ordering | **N/A.** No calculation changes. The sample's figures, dates, currencies and IDs are unchanged; only names change, and the one name the brief uses as a key (the business holding's) changes with the holding, so the brief still matches its facts. Pinned by `tests/valuationFx.test.ts` (the sample's baseline, read through the rename) and `tests/engines/sampleSession.test.ts`. |
| Desk and previews | **Presentation only.** The desk loses its "Stratovell AI" button and side panel; its evaluation, scope, targets, alternatives and `?focus=`/`?draft=` behaviour are unchanged. Claude is reached from the Proposal screen, the one entry point. `CopilotPanel` stays as a component (tested), unused by the desk. |
| Store paths | **N/A.** No store action or persisted field; `STORE_VERSION` stays 13, no migration. The seed's display text changes; a saved sample keeps what it saved (its old names) and opens as before, because the sample's keys (`stratovell-sample-workspace`, `stratovell-sample-session`) and its record IDs (`cli_blackwell`, `hh_blackwell`, every account, holding and recommendation ID) are unchanged. |
| Readiness | **Unchanged.** No gate, check, count or link changes; the pill and the next-step bar change layout only (they wrap on a phone; the pill moves to its own row under the top bar's first row on screens narrower than 640px). |
| Copilot | **Display text only.** The share and the Copilot snapshot carry no client or household name, and no account or security name in a private share, so nothing Claude sees by default changes; in a share that includes names, the sample's account and business-holding names read "Harrow" instead of "Blackwell". Demo mode's scripted answer opens with the client's name from the advisor's own workspace (never from model-bound data), so a new sample's demo answer names "Rowan & Elise Harrow" where it named the Blackwells; a saved sample keeps its saved name. No tool, schema or `TOOLS_VERSION` change. |
| Backups | **Filename only.** A new export is named `stratovell-backup-<local date>.json` (same date format, still no client or household name). The format value `atlas-workspace-backup`, the schema and every supported version are unchanged; restore never reads the filename, so a file named `atlas-workspace-backup-<date>.json`, or renamed by the advisor, restores exactly as before. |
| Transitions | **No address removed.** Every old URL and anchor keeps working: `/copilot` (with `?share=`, `?view=`, `?q=`), `/use-in-claude`, `/use-in-claude/share`, `/engagement/proposal/claude` (redirects, unchanged), `/allocation-desk` and `/engagement/proposal/allocation` with `?focus=` and `?draft=` (same screen), `/#claude` and `/#how-it-works` (same anchors). The landing's API-key description keeps its `claude-in-site` card, shown under "Other ways to connect" exactly where it was shown before (hosted analysis available). |
| Alternatives | **N/A.** |
| Money semantics | **N/A.** |
| Privacy and authority | **Unchanged.** Fictional names only (no real person's name, not "Okafor"); no new service, key, provider or model; the connector flow, sharing and Stop sharing are unchanged. |

### As built (differences from the note above)

- **The one Claude call to action** is "Choose a client to prepare with Claude" (`data-claude-cta="lead"`), under the
  Use in Claude card, and opens the client list (`/clients`): Claude works on a client chosen in Stratovell, and a new
  visitor there gets a statement, manual entry or the sample, never an engagement screen that would start on the seeded
  workspace. It is styled as a secondary button, so the hero's "Upload client statements" stays the page's one primary
  action. Review fix round 1: it is shown only while Use in Claude is available, on the badge's own condition
  (`connectorOn`), so it never sits beside "Not available yet"; while the status is being checked, and on a site without
  the connector, the card and its badge stand alone. "Other ways to connect" is a collapsed disclosure under it, on its
  own condition as before.
- **Touch targets.** On screens under 640px the shared `Button` primitive's `sm` and `md` sizes are 44px tall, as are the
  top bar's Home and Firm, the pill, the next-step button, the landing header's links and the clients home's search,
  filters, stage menu, row menu and sample button. Larger screens are unchanged.
- **Focus.** A base `:focus-visible` outline (2px, navy) for links, buttons, form controls, `summary` and focusable
  elements, in `globals.css`; components with their own focus ring keep it. The landing header's links use gold on navy.
- **Phone top bar.** Review fix round 1: the tab-sync alerts (a refused change, a newer version, a deleted engagement)
  stay in view under the top bar at every width. The top bar publishes its measured height as `--topbar-h` (it is two
  rows, or more when the name wraps, on a phone) and the alert sticks at that offset (3.5rem until measured); a routine
  update still scrolls with the page. At 320px the landing's example goals no longer push the page sideways.
- **A sample saved before the rename** (review fix round 1). The clients home's sample row names the saved sample by its
  own saved household (`savedSampleName`, the same untrusting reader as the advisor's workspace, on the sample's key,
  read only), so a browser that ran the sample before this change sees its Blackwell-era name there, matching what the
  sample opens on; a browser with no saved sample sees "Harrow household". "Fictional" appears once, in the row's chip.
  Nothing is migrated or rewritten. The app has no action that resets the saved sample (Restore sample data and Reset
  everything were removed with multiple-client management), so a fresh Harrow sample needs a browser profile that has
  not saved one.
- The sample's statements used by the extraction eval and the demo script (`scripts/testPdf.mjs`) carry the Harrow
  names; their figures are unchanged. Historical evidence and earlier run reports keep the names they recorded.

## Final review fixes (release branch)

Contract notes for the whole-branch review fixes on `claude/usability-release`:

- **Earlier Claude drafts:** the targets verdict ("Reaches your targets" or "Doesn't reach your targets", and the
  missing client-basis lines) shows only for a decision whose recorded `provider.promptVersion` names an allocation
  task dated 2026-12-16 or later. Any other decision, including one with no version, shows main's neutral wording.
  No stored, shared or Copilot-visible field is added. The Copilot-visible text changes only for those earlier
  decisions, and it changes back to main's wording.
- **Classification records at the server boundary:** the final-PDF route, the Copilot request parser and the
  connector's share upload now all filter classification records through the one `usableRecords` predicate
  (`securityClassification.ts`). It requires a key, a provenance and a corrections array. A record that fails it
  is ignored, as other unusable records already were, instead of causing a server error.
  - This narrows what the share upload accepts. It drops only records that could never be evaluated. No valid
    share changes, and no field is added or renamed.
- **Harvesting topic:** with no holdings recorded, the `applicable-v1` harvesting predicate returns unknown, so the
  topic is kept. No version was approved under `applicable-v1` before this change, and the v1 goldens are
  unchanged.
