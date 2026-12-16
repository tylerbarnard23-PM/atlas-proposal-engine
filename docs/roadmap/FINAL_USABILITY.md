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
