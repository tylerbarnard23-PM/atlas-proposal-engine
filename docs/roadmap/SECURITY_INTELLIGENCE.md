# Security intelligence: classification store and public sources (PR 3 of the evidence-based proposals plan)

Spec: [EVIDENCE_BASED_PROPOSALS.md](EVIDENCE_BASED_PROPOSALS.md) sections 0, 2.1, 7.1 and 7.2, approved by the owner on 14 December 2026. Plan: PR 3 in [the plan](../superpowers/plans/2026-12-13-evidence-based-proposals-plan.md). Stacked on PR 2 (`claude/discovery-screens`).

## Owner constraints for this PR (14 December 2026)

- **No GICS.** Industry is SEC SIC as published by EDGAR, or the advisor's own category. Each value carries its scheme, and the words "GICS" and "sector" are never applied to it. GICS, other paid data and comprehensive market-data infrastructure stay deferred.
- **L3, OpenFIGI identifiers first.** Permission to use FIGI identifiers is not permission to retain, redistribute or transmit the supplementary security descriptions. The adapter therefore keeps only the FIGI, composite FIGI and share-class FIGI, and discards every other field at the parse boundary. The spec's transient "suggest a security type from the description" step is **suspended** until the rights to those fields are verified. Nothing in this PR reads them.
- **L4, SEC contact.** The User-Agent contact is configurable (`STRATOVELL_SEC_USER_AGENT`). No contact address is invented or published, and no SEC request is made without one. Development and tests use deterministic fixtures in the SEC's published response shapes, for **fictional** issuers. Recording real SEC responses, and the coverage and accuracy report for the representative set, wait for a contact. This does not block the offline work.
- Cloud only, fictional households, no paid data, no real Claude call, no production migration or deploy.

## Impact note (written before the first code change)

| Area | Impact |
|---|---|
| Engine and ordering | **N/A.** No calculation reads classifications in this PR. The exposure engine (PR 4) is their first consumer. Valuation, FX, the desk and readiness are unchanged. |
| Desk and previews | **N/A.** Nothing visible reads classifications yet. |
| Store paths | **Affected.** In `src/store/useStore.ts` and `src/store/blankWorkspace.ts`:<br>• a new per-engagement list `classifications: SecurityClassification[]`, one record per security key;<br>• store version 12 → 13, whose migration adds an empty list and rewrites nothing else;<br>• actions to record a sourced classification, correct a field (with history and reason), record an AI suggestion in its own unverified tier, accept a suggestion (as a correction with a reason), and remove a record;<br>• current holdings never change.<br>Evidence: store tests through the real actions; v12 state migrates to v13 with every other field byte-identical. |
| Readiness | **N/A.** No readiness check reads classifications. |
| Copilot | **N/A in this PR.** Classifications are not in the Copilot snapshot or the share. They reach Claude in PR 5, through the sharing modes' allowlists. Evidence: a test that the share projection carries no `classifications` key. |
| Backups | **Affected.** In `src/engines/workspaceBackup.ts`:<br>• backup workspace version 13 adds `engagement.classifications`, with strict and allow-list schemas;<br>• v6 to v12 backups restore with an empty list and every other field unchanged;<br>• export refuses a record that restore would reject (for example an industry on a fund).<br>Evidence: export, restore and reload round trips, and the existing upgrade tests extended. |
| Transitions | **Affected, minimally.** A classification is keyed by the security (its identifier as on the statement, or the holding id when there is none), not by a holding. Deleting a holding leaves its classification in place, and the record is reused if the security comes back. Nothing is redirected. |
| Alternatives | **N/A.** Classifications describe securities, not drafts. Freezing them into approved versions comes with their first consumer, the exposure engine (PR 4). Until then no version uses them, so nothing needs freezing. |
| Money semantics | **Affected (rules).**<br>• Fund weights carry an as-of date and a coverage percentage, and the uncovered rest is "not available", never zero or "Other".<br>• A missing value stays missing: an issuer country is recorded only when the source states it, and a US state address is not turned into a country by default for a non-US code.<br>• Currency is the denomination, not economic exposure. |
| Privacy and authority | **Affected.**<br>• A new server route, `POST /api/security-data`, accepts **identifiers only**: ticker, ISIN or CUSIP as on the statement, at most 25 per request. Any other field refuses the request. No client, account, value or note leaves the browser.<br>• Live calls are off unless `STRATOVELL_SECURITY_DATA=live`, and SEC calls also need `STRATOVELL_SEC_USER_AGENT`.<br>• SEC requests are rate-limited well under 10 per second and cached. OpenFIGI uses the unauthenticated limits, with no key.<br>• No new paid service.<br>• Results are proposals that the advisor records; they are not applied automatically. |

**Existing code corrected:** `src/market-data/providers/SecEdgarProvider.ts` sent a hard-coded invented contact (`research-contact@atlas-advisors.example`) when `SEC_USER_AGENT` was unset, and defaulted a missing mailing country to `US`. It now makes no request without a configured contact (`STRATOVELL_SEC_USER_AGENT`, or the older `SEC_USER_AGENT`), and reports the country only when EDGAR states it. Its route has no caller in the browser (`tests/valuationSources.test.ts`).

## Data model (spec 7.1)

`src/domain/classification.ts` defines:
- `SecurityClassification`;
- `IndustryClassification`, with schemes `sec_sic`, `advisor_category` and `licensed_vendor`;
- `FundExposure`;
- `Provenance`;
- `ClassificationCorrection`.

`src/engines/securityClassification.ts` holds the rules. Each is a validation and a test:
1. An industry is allowed only on single-company equity (`stock`, `reit`). A fund, ETF, bond, cash or private holding with an industry is refused.
2. A SIC code is four digits. Its division comes from the SIC manual's published code ranges, and its major group is the first two digits, kept as a code (no hand-entered labels). The description is EDGAR's own `sicDescription`.
3. Fund weights:
   - need a source and an as-of date;
   - within each dimension they total no more than the coverage, which is between 0 and 100;
   - the rest is reported as "not available".
4. An AI suggestion is stored with status `ai_suggested` and source `claude`, apart from the sourced record. It never counts as verified, and it becomes the record only through an advisor correction with a reason.
5. An advisor correction keeps its history and wins over the source. When a later source value differs from the value the correction replaced, the conflict is reported and the correction is kept.
6. Labels say "Industry (SEC SIC)" or "Advisor category", never "GICS" or "sector".

## Public-source adapters (server only, `src/securityData/`)

Each adapter takes an injected `fetch` and clock, so tests run on fixtures.
- **SEC EDGAR**:
  - finds a ticker's CIK in `company_tickers.json`, or for a fund in `company_tickers_mf.json` (CIK, series and class);
  - reads the issuer name, SIC code and description, and the business address state or country from `submissions/CIK##########.json`.
- **N-PORT**:
  - reads the fund's latest `NPORT-P` filing, through the trust's submissions list and the filing's `primary_doc.xml`, matching the fund's series;
  - computes weights by asset category, issuer country, currency and issuer type, as the SEC codes them;
  - takes the top holdings and the report date;
  - computes coverage as the share of net assets the parsed long positions represent;
  - carries the SEC's accuracy caveat.
- **OpenFIGI**:
  - `POST /v3/mapping` with up to 10 jobs, at no more than 25 requests a minute;
  - keeps the FIGI, composite FIGI and share-class FIGI only.

## Fixtures

`tests/fixtures/securityData/` holds deterministic responses in each source's published shape:
- a fictional single-company issuer;
- a fictional ETF series in a fictional trust, with a `primary_doc.xml` covering 92% of net assets;
- a fictional bond fund;
- a ticker that EDGAR does not list.

Each is labelled synthetic. No real ticker is given hand-written data.

## Rulings

- The spec's transient description use for type suggestion (2.1, the OpenFIGI row) is suspended under the owner's 14 December L3 instruction until the rights are verified. The type stays the advisor's, as today. Cost if wrong: the advisor confirms types by hand, which is the current behaviour.
- Real SEC responses are not recorded without a contact address, so adapter tests use fictional-issuer fixtures in the SEC's published shapes. Cost if wrong: a schema drift in a real SEC response is caught only when the recording run happens. The recording run and the coverage report are listed as release prerequisites.
- The advisor-facing review of classifications (source, date, method, corrections, AI suggestions) ships with Portfolio › Exposure in PR 4, its first visible consumer. PR 3 is not counted complete in the roadmap until then.

## Progress

Done in PR 3 (each with tests that failed first):
- **3a, store and backups:** `src/domain/classification.ts`, `src/engines/securityClassification.ts` (rules 1 to 6), store v13 and backup v13. Older backups (v6 to v12) restore with an empty list and can't carry one. The share projection to Claude carries no classification (test in `tests/classificationStore.test.ts`).
- **3b, sources:** `src/securityData/` (`secEdgar`, `nport`, `openFigi`, `lookup`, `http`) and `POST /api/security-data`, tested on the fictional fixtures in `tests/fixtures/securityData/` (`tests/securityData.test.ts`, `tests/securityDataRoute.test.ts`). The covered cases are:
  - SEC requests are spaced at least 125 ms apart, and lists and submissions are cached;
  - OpenFIGI takes 10 jobs a request, at least 2.4 s apart, sends no key, and keeps only the three FIGIs;
  - N-PORT matches the fund's own series, scales within the rounding allowance and refuses leverage;
  - a non-US EDGAR location code stays a code;
  - with no SEC contact, no SEC request is made;
  - the route refuses any field but identifiers and is off by default.
- **`SecEdgarProvider` corrected**, as described above. `.env.example` documents both variables, blank.

Not done:
- **The advisor's review of classifications** (source, date, method, corrections, AI suggestions) and **the first browser caller of the route**: both ship with Portfolio › Exposure in PR 4. Until then nothing visible uses this data, and the roadmap does not count PR 3 as complete.
- **Real SEC responses:** recording, plus the coverage and accuracy report for the representative set, wait for the owner's SEC contact (L4).
- **OpenFIGI's descriptive fields** stay unused until their rights are verified (L3).
