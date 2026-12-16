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
| Copilot / connector contract | **Affected.** `connectorShare` adds `concentrationFacts`: for each flagged position its `pct` (of household investible assets, two decimals), its `kind` (`issuer` or `asset`), a `key` and a `label`. A position whose security is a holding in scope is keyed and labelled as the share already keys that holding's concentration answer (its ticker in a security-specific share where the advisor named it, else "Holding N"), and carries `holdingId`, the holding's share-scoped ID (`maskId`, stable for the share's salt). Any other position is `position:N` / "Position N", numbered as the shared concentration answer numbers it (the reviewed answer's own position, else after the answer's positions): no name or identifier. The server's schema accepts the list (at most 1,000 entries); when the server re-applies the allowlist it keeps only entries that are a "Position N" or name an in-scope holding by its shared key, re-labels them itself, and drops any other. When the list is absent (an upload from a browser before this change) the re-application computes it from the copy, which is today's recomputation. The `fund` flag stays for every other server-side use (`list_insights`, exposure). |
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
| Copilot / connector contract | **Affected.** (1) A position outside the scope now carries only `key` "position:N", `label` "Position N" and `kind`: **no `pct`**. Claude needs only to know that an intent is required for it. (2) The same security held both in the scope and outside it takes the in-scope holding's key (not "Position N"), so one recorded intent closes both; its label says it is held outside the scope, and it carries no `pct` or `holdingId`. (3) With ambiguous identifiers (two in-scope holdings on one ticker or one name), the `label`, `pct` and `holdingId` follow the flagged holding itself; the `key` stays the one the shared concentration answer uses, so a recorded intent still closes the gap. (4) The facts are built only when the browser builds a share from its workspace (a source without a recorded sharing mode). A shared copy, which always records its mode, keeps only the valid entries it received, as before. A copy with no facts gets none, so every reader recomputes from its holdings as today. The schema's `pct` becomes optional, and it is shared unrounded (not to two decimals as in the addendum above), so `list_insights` prints and grades the same figure as the browser (a two-decimal value printed to one decimal could round the other way: 17.7% in the browser, 17.8% for Claude). |
| Readiness and evidence | **Affected, server side.** `list_insights` builds its concentration entries from the shared facts when present: an in-scope position as in the browser (its household percentage, severity at the browser's 12% critical level), an out-of-scope one as a warning with no percentage. Without facts (an older share) it evaluates the copy's holdings as before. `get_client_evidence` and `check_proposal_readiness` are as in the addendum above. |
| Privacy | **Changed; shown on the consent page.** Claude is told that a position outside the scope is concentrated (at or above 8%), with its kind, but not its name, identifier, account, amount or percentage. For a concentrated holding in the scope, Claude receives its percentage of the household's investible assets; with the holding's own amount, that lets the household's investible total be worked out. The consent preview lists the facts, and the "never shared" copy says what is and isn't shared about positions outside the scope. |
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
