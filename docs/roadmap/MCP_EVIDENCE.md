# MCP evidence and sharing modes (PR 5 of the evidence-based proposals plan)

Spec: [EVIDENCE_BASED_PROPOSALS.md](EVIDENCE_BASED_PROPOSALS.md), section 5. Stacked on PR 4 (`claude/exposure`).

## What this PR delivers
1. **5a. What a share carries.**
   - Reviewed extended discovery answers, with identifying details removed.
   - Masked classification records.
   - Two sharing modes, recorded with the share and re-applied by the server: private (the default) and security-specific.
   - The consent page shows the mode, the securities named and every piece of free text.
2. **5b. Evidence references and read tools.**
   - `src/copilot/evidenceRegister.ts` builds stable references (`client.liquidity`, `holding.H3.class`, `exposure.industry.<bucket>`, …), each with a content hash, from the shared inputs only.
   - New tools: `get_client_evidence` and `get_exposures`.
   - `get_scope_overview` gains holding refs and classification status.
   - `TOOLS_VERSION` changes. Every evidence result carries `evidence_schema: "stratovell-evidence-v1"`.
3. **5c. Citations by reference.**
   - `propose_allocation` takes `client_basis` items by `ref`. Question ids stay accepted.
   - Each group takes `evidence`, `assumptions`, `judgement`, `trade_offs` and `unresolved`. The decision takes `uncertainties`.
   - Stratovell refuses a citation that is withheld, unknown, unreviewed or changed.
   - A returned draft marks a citation whose fact changed after the share as "changed since Claude saw it".

## Impact note (written before the first code change)

| Area | Impact |
|---|---|
| Engine and ordering | **N/A (readers only).** Evidence and `get_exposures` call the existing `evaluateDesk` and `evaluateExposure` on the share's inputs, through `CopilotContext.desk()`. No new calculation. |
| Desk and previews | **N/A.** |
| Store paths | **N/A for 5a and 5b.** The sharing mode and the named securities are chosen on the consent page and travel with the share. They are not workspace state. 5c adds no store action: the citations arrive inside the returned draft. |
| Readiness | **N/A.** The connector's own refusals are unchanged. They are extended to refs. |
| Copilot and connector | **Affected (the main change).**<br>• `ConnectorInputs` gains three things, built from allowlists:<br>  – `client.discovery` extended answers, reviewed only, minimised (table below);<br>  – `classifications` (masked, private-mode safe);<br>  – `share: { mode, named }`.<br>• The server re-applies `connectorInputs` with the recorded `share`. A private share therefore never carries a security name, whatever was uploaded.<br>• Older shares have no `share` field and read as private. Their tools answer as before, and `get_exposures` says classifications were not shared. |
| Recorded calls and replay | **Affected.**<br>• A share replays its recorded calls on every call.<br>• New fields are additive and optional in the schemas. A recorded call made before this PR therefore parses and replays the same.<br>• The new citation rules (a group needs a `client.*` or `risk.*` ref) apply only to calls recorded with `v: 2`, which every new call carries. Calls without `v` replay under the earlier rules. |
| Backups | **Affected (5c only).**<br>• `allocationStrategy` may carry `citations` (refs with their hash at decision time) and the group texts, under the v13 schema (unreleased).<br>• Older strategies validate unchanged. |
| Transitions | **N/A.** |
| Alternatives | **N/A.** Approved versions already freeze the strategy record they carry. |
| Money semantics | **Affected (rules, each a test).**<br>• Every figure in an evidence result comes from a Stratovell result.<br>• Unknown and Declined answers are given as their state, never as a value.<br>• Exposure buckets keep their basis and "Not available". |
| Privacy and authority | **Affected (tests on the browser projection and on an over-full server upload).**<br>• Never shared: client and household names, account numbers, addresses, dates of birth, original statements, private advisor notes. Also never shared: employer and business names, outside institutions, external-profile document names, the reserve's account, and concentration labels that name a security in a private share.<br>• Free text is shared only word for word as listed on the consent page: rationales, the client's words on a past decline, values preferences, concentration constraints. |

## What extended answers carry (reviewed answers only)

| Answer | Shared | Never shared |
|---|---|---|
| Household | Relationship, age, dependant, employment type | Names, dates of birth (none are stored) |
| Cash flow | Income source type, amount, currency, frequency, stability, end date, low year; spending amounts | Employer or business names (none are stored) |
| Reserve | Amount, currency, months, whether it is held in Stratovell or elsewhere | The account it is held in |
| Other liabilities | Type, balance, currency, payment, rate, dates | Lender (none is stored) |
| Outside assets | Type, value, currency, date, source kind | `description` (can name an institution or account) |
| Retirement | Earners by relationship, target years, spending goal, benefits | — |
| Behaviour | The structured answers; the client's words on when (free text, listed) | — |
| Experience | Years, products, decisions | — |
| External profiles | Provider, date, result, scale, as given | `documentRef` |
| Risk assessment | Level, rationale and reconciliation (free text, listed) | — |
| Tax | Filing status, marginal rate, gains, carry-forward, charitable intent, gifting | — |
| Concentrations | Intent and reasons per position; a position that is a holding in scope is keyed and labelled as that holding is shared (its ticker and name only when named); constraints (free text, listed) | A position that isn't a holding in scope: its name and identifier ("Position N" instead, in either mode) |
| Preferences and restricted categories | The structured values; values preferences (free text, listed) | — |

- Unknown and Declined travel as their state with no value.
- An answer recorded but unreviewed, or changed since review, is withheld whole and listed, as today.

## Sharing modes
- **Private (default).**
  - Holdings stay "Holding N".
  - Classifications travel without `issuerName`, `identifiers`, `issuerLocationCode` or fund `topHoldings`. They are keyed by the holding's share-scoped id.
  - Fund look-through by country and currency travels; through-fund concentration by name does not.
- **Security-specific.**
  - The advisor ticks holdings on the consent page.
  - Only those keep their name, their ticker (when the identifier is a ticker) and their classification's issuer name and top holdings.
  - Changing the mode or the ticks is a new share revision with its own consent.

## Rulings
- **R1.** The mode is recorded in the share's inputs (`share`), not a new database column. The server reads it from what it re-projects. No migration is needed. Cost if wrong: one more field in the sealed inputs.
- **R2.** A security-specific name is kept only for a holding in scope that the advisor ticked. A ticked holding outside scope is dropped. Cost if wrong: none (scope already governs).
- **R3.** Rules that make a citation mandatory apply only to calls marked `v: 2`, so an existing share's replay never starts failing. Cost if wrong: an old share's draft keeps its old, looser basis.
- **R4 (5a).** An over-full upload whose reviewed answer carries a field the browser never sends no longer matches its review, so the server withholds that answer whole (and drops the field). An honest upload re-applies unchanged. Cost if wrong: a tampered share loses an answer, never gains one.
- **R5 (5a).** The advisor's choice lives in the engagement's browser state (`shareSettings`, absent = private), so it follows the engagement when it is parked and resumed. A new client starts private. It is not in backups: a restored engagement shares privately until the advisor chooses again. No store version change. Cost if wrong: an advisor re-ticks after a restore.
- **R6 (5a).** A concentrated position that isn't a holding in scope is always "Position N", even in a security-specific share: only ticked holdings are named. Its key travels as `position:N`. Cost if wrong: Claude can't research an unheld position by name.
- **R7 (5a).** A concentrated position that is a holding is keyed as `concentratedPositions` keys it on the shared copy (the shared ticker, else the shared name), so readiness computed on the shared inputs still finds every position addressed. Cost if wrong: none found (the screens use the same key).
- **R8 (5a).** Security-specific with nothing named in scope is shared, and recorded, as private. Cost if wrong: none.
- **R9 (5a).** A classification travels with its source kind, dates, status and correction history (field, from, to), never its source detail, methodology text, correction reasons or an AI suggestion. Advisor categories (an industry or a restricted category) are listed as free text on the consent page. Cost if wrong: Claude doesn't see why a field was corrected. A holding's record is found under the one key rule (EXPOSURE_ANALYSIS R9), as exposure finds it.

## Progress
- [x] 5a: share projection, modes, consent preview, never-shared tests (`tests/mcpShare.test.ts`, 11; consent page on desktop and phone, `docs/evidence/mcp-share-2026-12-14/`). Not yet read by any tool: that is 5b.
- [ ] 5b: evidence register, `get_client_evidence`, `get_exposures`, refs in scope overview
- [ ] 5c: citations by ref, refusals, "changed since Claude saw it", connector suites on real PostgreSQL
- [ ] Checks, browser evidence (consent page, desktop and phone), draft PR, review, CI
