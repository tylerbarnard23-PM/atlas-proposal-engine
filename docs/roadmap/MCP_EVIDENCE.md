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

- **R10 (5b).** A conditional question this portfolio doesn't call for is left out of `get_client_evidence`, unless the advisor shared a reviewed answer to it: then it is listed as optional. Cost if wrong: Claude sees an answer whose question the screens hide.
- **R11 (5b).** Gaps and details are read from the shared copy, with a placeholder for what the share leaves out by design (the reserve's account), so an omission by design is never reported as a gap. The placeholder is never returned. Cost if wrong: a real missing reserve account is reported in Stratovell's readiness, not to Claude.
- **R12 (5b).** `share_revision` travels in the connector's note after each evidence read, as it does after the two reads; the JSON carries `input_revision` (the content hash both paths share). The evidence reads are not required before a decision (5c decides whether citations make them so). Cost if wrong: none for existing shares.
- **R13 (5b).** `get_exposures` reads the active alternative, current and proposed. Hypothetical groups or weights, and the exposure block on the two simulation tools, are not in 5b (open, below). Cost if wrong: Claude tests an exposure change by simulating, then reading the scope.
- **R14 (5b).** Optional questions produce no gap; a recommended question's gap never blocks. A conflict or detail ref carries the first six hex characters of its text's hash, not a hand-written code, so a reworded rule gives a new ref. Cost if wrong: refs are less readable than `conflict.preserve_and_grow`.
- **R15 (5b).** The in-app path builds the register from the same minimised copy (`connectorInputs` without the salt), so no tool reads an unshared field on either path, and refs match for the same workspace. The system prompt is unchanged; the contract (cite refs, unknown stays unknown, never state suitability) is in the tool descriptions and results. Cost if wrong: the in-app run sees "Holding 1" rather than a holding's name in the two evidence reads.
- **R16 (5b).** Capacity facts (spec 4.2) come from one engine, `src/engines/capacityFacts.ts`, read by both `get_client_evidence` (as `capacity.<id>` refs with their input cites) and the panel beside "Ability to absorb losses" on Client › Goals. Seven facts, each with its formula, its input answers and any FX rate used; no band, colour, score or suggested level. A fact whose input is Unknown, Declined, not recorded or unvalued says "Can't calculate" and names the missing answer, never zero; a recorded "no need" is a real 0. Years to first need takes the earliest year a recorded liquidity timing allows and the retirement target year (retired = 0). Secure income counts only the pension, government-benefit and stable-employment incomes in Income and expenses. Liabilities come from the Liabilities answer only, never from portfolio holdings. Cost if wrong: an advisor weighs a ratio whose definition differs from their own; the formula is printed beside every figure.

### 5c impact note and rulings (written before the 5c code)

| Area | Impact |
|---|---|
| Engine and ordering | **N/A.** Citations are checked against the evidence register (5b) built from the same shared inputs. No new calculation. |
| Copilot and connector | **Affected.** `propose_allocation` accepts `client_basis[].ref`, and per group `evidence`, `objective`, `assumptions`, `judgement`, `trade_offs` and `unresolved`; the decision accepts `uncertainties`. Each cited ref is checked against the register at decision time and recorded with its hash. The new texts are figure-checked like the rationale. |
| Recorded calls and replay | **Affected.** `RecordedCall` gains `v?: 2`. New connector calls are recorded with `v: 2`; the mandatory-citation rule (R18) applies only to them and to the in-app path. A recorded call without `v` replays under the earlier rules. |
| Persisted strategy | **Affected.** `AllocationStrategy.citations?` (`schema`, `basis`, `groups`, `uncertainties`): refs with their hash at decision time and Claude's texts. Optional, so stored workspaces and versions need no migration and no store version change. Never sent back to Claude (the share's strategy allowlist is unchanged). |
| Backups | **Affected.** Accepted only in a v13 backup (unreleased); a v11 or v12 backup carrying `citations` is refused, as older envelopes are strict. A v13 backup without them restores unchanged. |
| Browser | **Affected.** The allocation card shows, per group, what it rests on (quoted by Stratovell), Claude's assumptions, judgement and trade-offs, the open gaps, and the decision's uncertainties, kept apart; a cited fact whose hash no longer matches the workspace reads "Changed since Claude saw it". The full working-paper view is PR 7. |
| Money semantics, readiness, transitions, PDF | **N/A.** Approval is unchanged; nothing Claude cites becomes a figure. The advisor record's citations are PR 7. |

- **R17 (5c).** What may be cited where. `client_basis`: a `client.*`, `risk.*` or `capacity.*` ref (or a question id, as before). Group `evidence`: any register ref except `gap.*` and `conflict.*`. `objective`: a `client.*` ref. `unresolved`: `gap.*` or `conflict.*` only. A ref may carry `@hash`; it must then equal the register's. Refused, with the reason: a ref the share doesn't name (including a hidden question), a client answer or risk record that is withheld, not discussed, Unknown or Declined, a list item of such an answer, a capacity fact that can't be calculated, and a hash that no longer matches. The evidence reads are not required first: the citations are checked against the revision the decision is made on (closes R12's open point). Cost if wrong: Claude must read `get_client_evidence` to cite a non-question fact, which it does to learn the ref anyway.
- **R18 (5c).** Under `v: 2`, every group of a proposed mix cites at least one `client.*` or `risk.*` ref in `evidence` or `objective`, so no trade rests on portfolio facts alone. Cost if wrong: Claude restates a group with a client ref it already relies on.
- **R19 (5c).** Holding and account refs hash their shared record without share-scoped IDs (the account's and holding's label stands in), so the browser, which never holds the share's masked IDs, can recompute every hash and tell what changed. Cost if wrong: none; 5b is unreleased.
- **R20 (5c).** The browser recomputes hashes from the workspace under the engagement's current sharing mode. A ref whose hash differs, or that the workspace no longer names, reads "Changed since Claude saw it"; the draft is never re-based. A version freezes the strategy with its citations; its view compares them against the version's own frozen inputs. Cost if wrong: changing the sharing mode after a draft marks named holdings as changed, which is true of what Claude saw.
- **R21 (5c).** Citations are stored for the feasible groups the strategy keeps (`groupIds`); a group Stratovell refused keeps its reason, as today, and its citations are not stored. Cost if wrong: none (a refused group can't be added).
- **R22 (5c, found while building the card).** A holding or account label (`H2`, `A1`) is a place in the share and moves when a record before it is removed, so the card could have named the cited bond fund as the cash now in its place. Three rules: a name the share gave by position ("Holding 2") is hashed as no name; a sub-fact (`.cost_basis`, `.class`, `.tax`) hashes its holding's or account's own hash with it; and a cited holding or account fact whose hash is found at another place of the same kind is the same fact, moved, so it reads as current under its real name. A holding or account fact that changed and isn't found is never named: the card says "a holding Claude cited", "Changed or removed since Claude saw it". Cost if wrong: a sub-fact reads as changed when only its holding's value changed, which is conservative.
- **R25 (Codex review of 102afed, #162).** Two corrections to R24, each with a regression test in `tests/allocationCitationsCard.test.ts`. (1) A concentration item's hash carries the referenced holding's own base hash, so the same intent and reasons about another security no longer match a cited answer, while a holding that only moved still relocates. (2) A holding names its statement by the statement's own shared fields (source type, extraction status, completeness), never by its `doc_N` label or its `Statement N` file name, which the share assigns by place: removing the last holding of an earlier statement no longer changes a surviving holding's hash, its sub-facts or an account funded through it. Cost if wrong: two statements with identical shared fields are indistinguishable in a hash, which only matters if the holding's own fields are also identical.
- **R24 (Codex review of eca2bde, #162).** Three corrections, each with a regression test. (1) A classification correction's `from` and `to` are projected field by field before they are shared: a code for a code field (asset class, security type, two-letter country, three-letter currency), the listed string fields of an industry (scheme, code, label, division, major group) or of a fixed-income description (kind, issuer country); any other shape (nested object, free text, array) is shared as null. A v13 backup accepts any value there, so this is the never-shared boundary, re-applied by the server to an upload (`tests/mcpShare.test.ts`). (2) The card recomputes cited facts through the engagement's own sharing mode first, then through a private view: a connector decision is made under the recorded mode (a named holding's name is part of its hash), an in-app one under a private view, and neither reads as changed merely for the mode it was made under (`tests/allocationCitationsCard.test.ts`). (3) No ordinal position inside a hash (completes R22): a holding names its account, and an account's funding names its cash line, by the related record's own base hash (its fields without IDs, place-given names or the relationship), never by `A2` or a holding index; a concentration item hashes a place-given key or label ("Holding 2") as no name, and `client.concentrations.H<n>` relocates like `holding.H<n>`. Removing an unrelated earlier record no longer changes a cited fact's hash. Hashes recorded before this are not carried over; 5c is unreleased. Cost if wrong: two records with identical own fields in one share relocate to the first, as two unnamed holdings already did under R22.
- **R23 (closes R13's open point).** `simulate_scope_change` returns an `exposure` block: the active alternative's proposed exposures before and after the simulated change (the alternative's actions, the drafts already included in the run and this change), from the same share view and engine as `get_exposures`, listing only the buckets that move, with coverage after. `simulate_recommendation` previews one position on its own, not the alternative, so it stays position-only. Hypothetical weights without a position change are not simulated. Cost if wrong: Claude reads `get_exposures` for the full picture, which it can.
## Progress
- [x] 5a: share projection, modes, consent preview, never-shared tests (`tests/mcpShare.test.ts`, 11; consent page on desktop and phone, `docs/evidence/mcp-share-2026-12-14/`). Not yet read by any tool: that is 5b.
- [x] 5b: evidence register (`src/copilot/evidenceRegister.ts`), `get_client_evidence`, `get_exposures`, refs and classification status in `get_scope_overview`, revision note on the evidence reads, `TOOLS_VERSION` `claude-led-2026-12-14-evidence-refs` (`tests/evidenceRegister.test.ts`, 17; connector on real PostgreSQL, 1). Capacity facts (R16): engine, evidence refs and the panel beside the capacity assessment (`tests/capacityFacts.test.ts`, 7; `tests/capacityFactsPanel.test.ts`, 2; evidence register, 18; restored Okafor v11 backup on desktop and phone, 8/8, `docs/evidence/mcp-share-2026-12-14/`). The exposure block on `simulate_scope_change` followed in 5c (R23).
- [x] 5c: citations by ref (R17 to R22), refusals with the reason, `v: 2` recorded calls (older calls replay leniently), v13 backups, and the allocation card: per group what it rests on by its recorded name, what it serves, Claude's assumptions, judgement and trade-offs kept apart, what is still open, the decision's uncertainties, and "Changed since Claude saw it" from the live workspace; connector suites passed on real PostgreSQL (115). `simulate_scope_change` reports how the change moves the alternative's exposures (R23). Open for PR 7: the working-paper view and a version's comparison against its frozen inputs (R20).
- [ ] Checks, browser evidence (consent page, desktop and phone), draft PR, review, CI
