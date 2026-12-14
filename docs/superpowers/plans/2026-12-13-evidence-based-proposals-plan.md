# Evidence-based proposals implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** structured, reviewed investment discovery; an evidence-referenced MCP interface; a classification layer with current-versus-proposed exposure; and a recommendation view that shows what supports each change. None of it adds a risk score or a second calculation path.

**Architecture:** discovery stays in `src/engines/clientDiscovery.ts`, which gains new questions, states and conditions. It keeps the answer-hash review. A new evidence register (`src/copilot/evidenceRegister.ts`) turns the authorized share into referenced facts for the existing tool set. A new exposure engine (`src/engines/exposureEngine.ts`) reads classifications and the shared evaluator's current and proposed holdings. Everything Claude sees still leaves through the revision-aware share.

**Tech stack:** Next.js, TypeScript, Zustand (persisted), Vitest, the existing connector on PostgreSQL.

**Spec:** [docs/roadmap/EVIDENCE_BASED_PROPOSALS.md](../../roadmap/EVIDENCE_BASED_PROPOSALS.md). The owner approved it on 14 December 2026 with the changes in its section 0, which win over anything below. Revised 14 December: slices regrouped into independently reviewable draft PRs, each stacked on the previous, toward the Okafor end-to-end acceptance.

## Global constraints

- Fictional households only. No real Claude call, no paid data, no production migration or deploy. Every PR is a draft, stacked on the previous one. Cloud only.
- No GICS name, code, hierarchy or dataset anywhere; industry is SEC SIC as published or the advisor's own category, labelled with its methodology.
- No proprietary risk score, automatic level or silent default.
- One shared evaluator (`evaluateDesk`), one valuation and FX path, one exposure engine. No calculation in pages, hooks, routes or the Copilot.
- Every existing `answerHash` is byte-identical after each migration. Each slice that touches discovery adds or extends the hash-invariant test.
- Unknown is never zero, never "Other", and never a default level.
- Nothing leaves the browser except through the revision-aware share's allowlists. The server re-projection applies the same allowlists.
- Contract impact note committed before code in each slice ([CONTRACT_IMPACT_CHECKLIST.md](../../CONTRACT_IMPACT_CHECKLIST.md)).
- CRLF files are edited with line endings preserved.
- Required before review: typecheck, full tests, eval and build. Browser checks (desktop and phone, isolated `*.localhost` origins) apply where a slice changes something visible.

## Review focus

1. **An older backup restored after the store migration.** The answers keep their hashes and the new questions read "Not discussed". Tested in slice 1.
2. **A share made before the tools change, retrieved after it.** It still works, and its draft's question-id citations are still recognised. Tested in slice 5.
3. **A holding's classification edited between Claude's read and the draft's return.** The citation shows "changed since Claude saw it". Tested in slice 6.
4. **A fund with partial look-through weights, in a proposal that sells part of it.** Proposed exposure scales the weights, never adds a holding, and keeps "not available" proportional. Tested in slice 8.
5. **A category restriction against an AI-suggested industry.** The check reads "Can't check", never "no conflict". Tested in slice 9.

---

## Slice 0: done or in review

- [x] F0 (Client › Goals "Not assessed") and the aggregate tool-limit count: draft [#156](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/156).
- [x] Multiple-client management: draft [#155](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/155).

## PR 1: discovery engine (slices 1 and 3 of the earlier plan)

- Answer states Unknown and Declined, with the hash invariant (every existing `answerHash` byte-identical; a test over all ten questions).
- New questions: the client's response to a market decline (behavioural, client's own answers), investment experience, overall risk assessment (level, rationale, reconciliation), external risk profiles (stored as given), and the household, cash-flow, reserve, outside assets and liabilities, retirement (conditional), tax circumstances, concentrated positions (conditional), restriction categories and preferences.
- Sections A–E, `requirement(q, c)`, the conditions table and the required set in brief readiness and unified readiness. No level is ever proposed.
- Store version, additive migration, backup schema range, model-bound brief (unknown and declined are never values).
- Tests: `tests/discoveryStates.test.ts`, `tests/discoveryConditions.test.ts`, `tests/discoveryRequired.test.ts`, `tests/riskAssessment.test.ts`, existing discovery and backup suites.

## PR 2: discovery screens and the PDF risk row

- Client › Discovery by section with per-section progress and review; follow-ups only when needed; read-only facts linked, never asked again.
- The PDF risk row: the reviewed overall assessment, "documented by your advisor" and its date, or "Not assessed". Approved versions reprint unchanged.
- Browser check on desktop and phone: the Okafor required pass in one sitting.

## PR 3: security intelligence (classification store and public sources)

- `SecurityClassification` with `IndustryClassification` (SEC SIC, advisor category, licensed vendor), `FundExposure`, `Provenance`; per engagement, frozen with versions; corrections with history; AI-suggested as its own unverified tier.
- Server adapters behind one interface: SEC EDGAR (ticker or fund ticker to CIK; SIC, issuer, business address country), OpenFIGI (FIGIs stored; descriptions only to match and suggest a type for the advisor to confirm), SEC N-PORT (latest public filing per fund: asset category, issuer country, currency, issuer type, top holdings, report date). Fair-access rate limit and a configured User-Agent; no SEC call without it.
- Tests run on **recorded responses** for representative US stocks, ETFs and bonds (public SEC data, cited); live calls only behind a flag. A coverage and accuracy report for the representative set before any expansion.
- Enrichment from the browser sends identifiers only (ticker, ISIN, CUSIP as on the statement), never client data.
- Tests: `tests/classification.test.ts`, `tests/securityData*.test.ts`.

## PR 4: exposure engine and Portfolio › Exposure

- `src/engines/exposureEngine.ts`, the one path for asset class, industry (SIC), issuer geography, fund holdings' country, currency denomination versus underlying, single-security concentration (direct and through funds, never double-counted), coverage, missing and freshness; current versus proposed from the shared evaluator.
- Portfolio › Exposure and the Proposal-stage comparison card.
- Tests as in the Review focus, plus `get_exposures` equals the screen.

## PR 5: MCP evidence and sharing modes

- Evidence register (`src/copilot/evidenceRegister.ts`): stable refs with content hashes from the shared revision; `get_client_evidence`, `get_exposures`, refs in scope and simulation results; `TOOLS_VERSION`.
- Two sharing modes on the consent page, recorded per revision and re-applied by the server: private (default) and security-specific (named securities only as ticked).
- Citations by ref, with `evidence`, `assumptions`, `judgement`, `trade_offs`, `unresolved`, `uncertainties`; refusal of withheld, unknown or changed refs; "changed since Claude saw it" on returned drafts. Targeted clarification through the existing answer card.
- Never shared (tested on the browser projection and an over-full server upload): client names, account numbers, addresses, dates of birth, original statements, private advisor notes.
- Connector suites on real PostgreSQL.

## PR 6: complete proposals and new candidates

- Limits 12 groups, 6 legs per group, 40 legs, validated atomically; payload and timing tests at the limit; one decision per share revision (an identical retry returns the first, a different one is refused).
- Exploratory versus executable: incomplete or unevaluable proposals are shown but can't be approved as complete.
- Advisor-approved universe (holdings, model securities, an approved list) and research-assisted candidates: identifier resolved or refused; identification, valuation input, currency, classification, funding and restriction checks before a candidate is executable. Claude supplies no price, fee, performance or tax figure.

## PR 7: recommendation experience and documents

- Per group: what, why, supporting answers and facts, current versus proposed, funding and tax, trade-offs, uncertainties, restriction conflicts (named and category; "can't check" when unclassified), the advisor's decision. Default view without refs, hashes or validation codes; evidence on demand.
- Client PDF: the strategy in plain language. Advisor record: evidence, sources, calculations, approvals and uncertainties, frozen with the version.

## PR 8: Okafor end-to-end acceptance

- The twelve steps of spec 11.7 through the scripted test client on the real connector, desktop and phone, on an isolated `*.localhost` origin with a fresh PostgreSQL database. Full suite, eval, PostgreSQL suites and build.

## Later, in roadmap order

- Investment policy statement.
- Client acknowledgment and implementation handoff.

Each gets its own spec and plan, built on slices 1–9.

## Execution handoff

Approved by the owner on 14 December 2026; execution proceeds PR by PR without further approval of these decisions. Each PR gets CI and a focused Codex review. Merges and deploys still need the owner's separate approval.
