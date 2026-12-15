# Launch configuration: SEC off, identifier-only OpenFIGI, product completeness

Owner decision of 15 December 2026: Stratovell launches as a complete product that needs no technical configuration from the advisor. This note is the contract impact note (docs/CONTRACT_IMPACT_CHECKLIST.md), written before the code.

## Decisions

1. **SEC EDGAR, SIC and N-PORT are kept, but off for launch.**
   - The adapters, recorded fixtures, data structures, tests and historical records stay.
   - No SEC request is made unless an environment explicitly sets `STRATOVELL_SECURITY_DATA=live`. Launch does not set it.
   - The SEC contact (`STRATOVELL_SEC_USER_AGENT`) is no longer a launch or rehearsal prerequisite.
   - Recorded provenance and approved versions are never rewritten. A record that says "SEC EDGAR" keeps saying so.
2. **Identifier-only OpenFIGI is the default.**
   - With `STRATOVELL_SECURITY_DATA` unset (or `identifiers`), a candidate Claude proposes outside the holdings is resolved by OpenFIGI's keyless public API.
   - Only the identifier Claude gave is sent. Only the FIGI, composite FIGI and share-class FIGI are kept (L3).
   - No account, key, email address, subscription or advisor setting is involved.
   - The live probe (docs/evidence/openfigi-live-2026-12-15/) found tickers fast and accurate. ISINs and CUSIPs are ambiguous without an exchange, so they are refused, as before.
3. **Holdings lookup (Portfolio › Exposure) is off for launch.**
   - OpenFIGI alone yields identifiers, not classifications. The enrichment rules already record nothing for "a security only OpenFIGI found", so turning it on would add a control that does nothing.
   - The route keeps answering `security_data_off` unless the mode is `live` or `recorded`. A new `GET /api/security-data` says whether holdings lookup is available, so the screen shows no lookup control, status line or setup message when it isn't.
4. **Every other mode keeps working.** `recorded` (synthetic fixtures, used by acceptance runs) and `live` (SEC + OpenFIGI) behave as before. `off` turns everything off. Any other value is treated as `off`.

## Contract impact note

| Area | Impact |
|---|---|
| Engine and ordering | **Not affected.** No calculation changes. Exposure, the working paper, restriction checks and the advisor record read classifications through the same engines. |
| Desk and previews | **Not affected.** |
| Store paths | **Not affected.** No new action. Enrichment is not run when the lookup is unavailable, so nothing is written. |
| Readiness | **Not affected.** A classification is evidence, not a gate. |
| Copilot | **Affected (resolution only).** `resolve_security` (connector) uses identifier-only resolution by default instead of "off". The tool's input and output shapes are unchanged: `resolved` now carries FIGI identifiers and source `openfigi`, with no issuer name or industry. Not found, ambiguous and unavailable are unchanged, and only `resolved` lets a candidate be used. The tool's description and refusals no longer promise a SEC lookup, ambiguous asks for the US ticker, and `TOOLS_VERSION` becomes `claude-led-2026-12-15-identifiers` (intended). The in-app agent is unchanged (it is given no resolver). |
| Backups | **Not affected.** No schema or version change. |
| Transitions | **Not affected.** |
| Alternatives | **Not affected.** |
| Money semantics | **Not affected.** No price, value or classification is invented. A candidate resolved only by OpenFIGI has no industry: the advisor chooses its classification, and an industry restriction stays "can't be checked" until the advisor records an industry code, as today. |
| Privacy and authority | **Affected.** A new outbound call at runtime: `api.openfigi.com`, identifiers only, keyless, free, at most 10 jobs a request and one request every 2.4 s per server process (OpenFIGI allows 25 a minute). No client, account, value or note is sent. No new paid service, key or provider. The advisor still reviews and approves every candidate (PR 6c). |

## OpenFIGI corrections (each with a failing test first)

| Probe finding | Correction |
|---|---|
| `BRK.B` was not found; OpenFIGI writes US share classes as `BRK/B` | A US ticker of the form `ABC.D` is sent as `ABC/D`. The identifier recorded is still the one Claude gave |
| `Invalid idValue format.` was reported as "couldn't be checked" | An answer that says the identifier is invalid means not found |
| A request had no time limit | Requests time out after 10 s, which is reported as "couldn't be checked" |
| Repeat lookups were sent again | Found, not-found and ambiguous answers are kept for 24 hours per server process. Unavailable answers are never kept |

## Advisor-facing wording (product completeness)

- No SEC, EDGAR, N-PORT, OpenFIGI or GICS setup message, inactive control or "in this environment" text where the feature is off.
- Industry restriction checks keep working from the advisor's own entry. The field is called "Industry code (SIC)", and it no longer says "SEC" or contrasts itself with GICS.
- Source attribution of recorded facts stays: a fact SEC EDGAR stated is still labelled with its source and date. That is provenance, not setup.
- Material missing information is still disclosed, for example "Not available", "can't be checked until …".

## Product-completeness walk

Every advisor screen was walked on desktop and phone in three states (first visit, Okafor after issue, new empty client).
Evidence and the full list: [launch-walk-2026-12-15](../evidence/launch-walk-2026-12-15/README.md). The corrections are
narrow and conditional; each has a test:

| Screen | Change | Condition |
|---|---|---|
| Introduction | The Console API key card | Shown only where hosted analysis is available; heading "Work with Claude" |
| Proposal | In-app ask box and suggestions | Only where an in-app analysis can run, or in the sample |
| Proposal | "Other connection options" | Only where one is offered and the advisor isn't signed in |
| Recommendations, empty | Hosted-demo wording and Open Stratovell AI button | Replaced by share-or-write guidance when Use in Claude is on |
| Settings | Deployment line, scripted-demo AI card, `localStorage` | Removed; AI connection only where an in-app Claude applies |
| Goals | "What a live analysis sends to Anthropic" | Only where an in-app analysis can run |
| Goals | "Earlier profile fields" | Only where a version approved before discovery prints them |
| Candidate review | Lone "My own classification" radio | The choice appears only when a public source classifies the candidate |
| Deliver and advisor record | Version exposure | Dimensions nothing in the version records are left out with one sentence; an SEC-sourced version keeps "SEC SIC" |

The version exposure change is presentation only. The frozen holdings, classifications and fingerprint of every version
are untouched, and the client proposal is unaffected. No issued production document carries this page: version
exposure is new in this release candidate.

## Not changed

- No new market-data provider, risk score or engine.
- Candidate identification rules, advisor review and the approved investment universe.
- Approved versions, their frozen data and fingerprints, and the client proposal template.
- Source provenance already recorded on holdings or candidates, including SEC EDGAR attributions.
