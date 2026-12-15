# PR 8: integrated Okafor acceptance (impact note, before code)

Spec: [EVIDENCE_BASED_PROPOSALS.md](EVIDENCE_BASED_PROPOSALS.md) 11.7. The fictional Okafor household runs end to end through the scripted test client on the real connector, on desktop and phone, against an isolated `*.localhost` origin and a fresh PostgreSQL database. The full suite, eval, PostgreSQL suites and build are run on the result.

Two pieces of advisor-facing work are still missing for steps 3 and 9, so this PR adds them before the run:

- **automatic enrichment**: step 3, "enrich supported classifications automatically";
- **a version exposure view in the app**: the ROADMAP row 4 note "Pending: a version exposure view in the app (PR 8)".

## Ruling on automatic enrichment

The PR 3 note ([SECURITY_INTELLIGENCE.md](SECURITY_INTELLIGENCE.md)) says that results "are proposals that the advisor records; they are not applied automatically". The approved spec (11.7) asks for supported classifications to be enriched automatically.

- **Ruling:** the spec governs. Stratovell records what a public source states, as a verified classification with its source, method and date. It never overwrites the advisor's own work, and the advisor can still review, correct or remove each record.
- **Why:** spec 7.1 allows `verified` with source `sec_edgar`. Rule 4 requires a recorded source with a date, and rule 5 says the advisor's corrections win. Recording these facts is what the advisor would do by clicking through each holding, with nothing invented.
- **Cost if wrong:** a source-stated fact appears in exposure before the advisor opens it. It is labelled Verified source, with its source and date, and is one click from correction or removal.

## What enrichment does

1. **Which holdings.** Each holding with a ticker, ISIN or CUSIP on its statement, and no classification record or only a "not yet classified" one, is a target. Targets are deduplicated by classification key.
   - A holding with an advisor-entered record, any correction, or a Claude suggestion is never a target.
   - A cash line or a holding with no identifier is reported as "no identifier to look up", never guessed.
2. **What is sent.** Only identifiers (type and value, as on the statement), at most 25 per request, through the existing `POST /api/security-data` route. Its strict schema already refuses any other field.
3. **What is kept.**
   - The record comes from the existing `proposedClassification`: industry only for single-company equity, a fund look-through only for funds, and the holding's own type and class.
   - From OpenFIGI, only identifiers are kept, reduced at its parse boundary (L3). No security description is stored, shown or transmitted.
4. **What is written.** A store action, `enrichClassifications(results)`, records a result only if the key is still unrecorded or "not yet classified" when it writes. This guards against the advisor recording one in the meantime.
   - A result with no source is not recorded. The holding stays Not available, and the source's own note says why.
5. **When it runs.** Opening Portfolio › Exposure runs it once for the targets not yet tried in this browser tab. A status line says what was recorded, from which source and on which date, and what stayed Not available and why. **Look up again** retries the remaining targets. If the route is off, it says so and nothing is retried automatically.
6. **Environments.** `STRATOVELL_SECURITY_DATA` gains a `recorded` mode for the route, as `candidateResolverFor` already has. It answers from the committed synthetic responses, and no request leaves the server.
   - `live` is unchanged and still needs `STRATOVELL_SEC_USER_AGENT` for SEC EDGAR. No contact address is invented or committed (L4).
   - **Ruling (found in the Okafor run):** statements don't print a security type, so every imported Okafor holding has none, and the first version of the plan skipped them all. A holding with no type is now looked up like any other, and its record's type comes only from what SEC EDGAR states. A ticker on EDGAR's list of operating companies' tickers that the statement shows as equity is recorded as that company's stock, and the record's methodology says so. A fund (EDGAR doesn't say ETF or mutual fund), any other asset class, or a security only OpenFIGI found is not recorded: the status line names it, and the advisor records its type from Review. OpenFIGI's descriptive fields are never used for this (L3).
   - **Ruling (made while building):** in `recorded` mode every source the route returns is relabelled `synthetic_fixture`, with the detail "Synthetic recorded response (… shape, not real data)". A synthetic fixture shaped like an EDGAR response must never be recorded as if SEC EDGAR or OpenFIGI said it. The status line says "from synthetic recorded responses (not real data)". `live` keeps the real source names.

### Consumers

- **Route:** gains `recorded`. The same strict identifiers-only body and the same limit of 25.
- **Store and persistence:** classifications already persist, are frozen into approved versions and travel in backups (PR 4). No schema or version change. A record written this way is indistinguishable from one the advisor recorded from the review's lookup.
- **Exposure, the working paper, the evidence register, the share projection and the advisor record:** all read classifications through the one exposure engine. Nothing new is calculated.
- **Readiness:** unaffected. A classification is evidence, not a gate.
- **Existing versions and PDFs:** they keep their frozen classifications.

## Version exposure view

On Deliver, each approved version can show its exposure. It uses the same engine and frozen inputs as the advisor record's R4 page: the version's desk and its frozen classifications. It shows today against the approved actions by asset class, SEC SIC industry, issuer geography and currency, with basis and coverage, and missing data is never zero.

It is read-only and reads only the version's own frozen data. Changing the live workspace does not change it.

- **Ruling (made while building):** the view's gate is the advisor record's. A version with the evidence layout (`inputs.recordLayout`) froze the classifications it uses, and none frozen means none was used. A version without that layout never kept them. It says so ("approved before classifications were kept with each version") rather than showing them as Not available, and points to the Exposure section for today's workspace.
- **One desk and one wording.** `src/engines/versionExposure.ts` holds the version's desk (`snapshotDesk`) and the coverage, basis and percentage wording. The PDF template's R4 page and the Deliver view both use it. The record's bytes are unchanged, as the existing byte-for-byte test in `tests/recordLayout.test.ts` shows.

## Fixtures and the Okafor run

- **Real tickers.** The Okafor statement holds real tickers. In `recorded` mode they honestly come back Not available, because there is no recorded public response for them until a live recording run with an SEC contact (a release prerequisite).
- **Showing a real enrichment.** The run adds one fictional holding with a recorded identifier (ZZQT, Quartzline, a synthetic SEC fixture) to the household. Step 3 therefore records one verified SIC classification from the synthetic fixture, labelled as synthetic data for testing, and reports the rest as Not available. No real security is given data a source didn't return.

## Tests

- `tests/classificationEnrichment.test.ts`:
  - targets: identifier types, deduplication, never an advisor-entered, corrected or suggested record, at most 25 per batch;
  - records from `proposedClassification`;
  - no source means no record;
  - the store re-checks at write time;
  - only identifiers in the request body.
- `tests/classificationEnrichmentStore.test.ts`: the store keeps an advisor record made in the meantime, fills an open unknown record, and refuses an unverified result.
- `tests/securityDataRoute.test.ts` (extended): `recorded` mode answers from fixtures with no network, labelled synthetic; off by default; the schema and the limit of 25 still hold.
- `tests/recordLayout.test.ts` ("PR 8: each approved version's exposure in the app"): the in-app view shows the record's coverage, rows and basis for the same version, and an edit to the live workspace doesn't change it. A version approved before PR 7 says its exposure wasn't kept and never shows Not available.
- The 12-step Okafor run on desktop and phone: `docs/evidence/okafor-acceptance-2026-12-15/`.

## Progress

- [x] 8a: automatic enrichment (engine, store action, recorded route mode, Exposure status line and retry). Unit and store tests pass; the advisor-facing run is part of 8c.
- [x] 8b: version exposure view on Deliver (tests pass; desktop and phone screens in 8c).
- [ ] 8c: the 12-step Okafor run on desktop and phone, full checks and evidence.
