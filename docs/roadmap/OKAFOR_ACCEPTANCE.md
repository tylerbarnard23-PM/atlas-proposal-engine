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

- **Real tickers.** The Okafor statement holds real tickers. In `recorded` mode they honestly come back Not available, because there is no recorded public response for them until a live recording run with an SEC contact. Since 15 Dec the launch runs without SEC ([LAUNCH_CONFIGURATION.md](LAUNCH_CONFIGURATION.md)), so this is no longer a launch or rehearsal prerequisite.
- **Showing a real enrichment.** The run adds one fictional holding with a recorded identifier (ZZQT, Quartzline, a synthetic SEC fixture) to the household. Step 3 therefore records one verified SIC classification from the synthetic fixture, labelled as synthetic data for testing, and reports the rest as Not available. No real security is given data a source didn't return.

## Findings from the Okafor run

The run found three product defects. Each was fixed with a failing test first.

- **Enrichment wrote for the wrong client (defect).** Opening Exposure right after the household was created could start a lookup before the client's workspace was bound. Its write was refused because the client didn't match, the stale result was shown ("1 kept as you recorded it"), and the guard against a second lookup dropped the real client's run. Quartzline was never recorded.
  - **Fix:** `enrichmentRunner` in `src/components/exposure/enrichment.ts` runs one lookup at a time and reads the client shown when each run starts. If the client changed while a lookup was in flight, the answer is not written, marked as tried or shown, and the lookup runs again for the client now shown. A request made during a run is queued, never dropped.
- **Show evidence named the wrong source (defect).** On the Proposal-stage card, the cited overall risk assessment read "calculated by Stratovell from the recorded holdings". A client answer cited in snake case (`client.loss_willingness`) found no review date.
  - **Fix:** `citedSource` in `src/copilot/citations.ts` names each cited fact's source from what it is. A client or risk answer reads "you reviewed it on <date>", or nothing when it was never reviewed. An exposure, a capacity fact, a restriction, an open item or a conflict each gets its own wording. It now reads "Overall risk assessment (you reviewed it on Dec 15, 2026)".

- **Industry coverage overstated (defect).** Exposure read "Industry data covers 100% of single-company holdings" while Apple, NVIDIA and Microsoft had no industry. Statements print no security type, and the engine left a holding with no recorded type out of the single-company base. Only Quartzline, whose type SEC EDGAR stated, was counted.
  - **Fix:** in `src/engines/exposureEngine.ts`, a holding with no recorded type counts in the industry coverage base, because it can't be ruled out as a single company. The same desk feeds Exposure, Deliver, the advisor record and `get_exposures`, so all four now read about 1%.
  - **Ruling:** the sentence still says "of single-company holdings". The base can include untyped holdings, which may be bonds or funds, so the figure can understate coverage but never overstate it. Each untyped holding is listed with "Security type not recorded". Cost if wrong: an advisor reads the base as known companies only; the listed gaps show which holdings are in it.

- **Review of 9c63461 (Codex P2): a remount started a second lookup.** Each Exposure mount built its own runner. Leaving Exposure while a lookup was pending and coming back sent the same identifiers again, and the old runner could later show a stale status.
  - **Fix:** `tabEnrichment` in `src/components/exposure/enrichment.ts` is the tab's one coordinator. Every Exposure mount subscribes to it, a remount joins the pending lookup, and only the mount still open shows the answer. The last outcome is kept per client.

The rest were prerequisites the product already enforces. The script was changed to meet them, and the product rule stands:

- **Willingness and capacity need a rationale before review.** This is the PR 2 rule (`RATIONALE_AT_REVIEW`).
- **A new candidate needs a source of cash.** It can't be bought in an account until the advisor chooses that account's eligible cash funding rule. Until then the proposal engine says "no eligible cash source chosen". The script sets the Joint Brokerage's rule before sharing.
- **Bulk approval skips test-client examples.** "Approve all" never includes a test client's examples, so the script approves each one by its own button.
- **The final PDF needs the advisor's name and firm.** The script records them, both fictional, on Firm branding.
- **Positions are shown to Claude by masked account.** Each position carries an account label ("Account 1", "Account 2", "Account 3"), never an account number or a client's name. The script finds positions by security name and that label. The privacy check over every connector response passed.
- **The client proposal reproduces the approved strategy word for word.** Whatever the advisor approves, the strategy text appears in the client document exactly as approved. The script's own prose had said "Test client (not Claude)", which put the word Claude into the client document. The script's prose was changed; the check that the client proposal never names Claude stands.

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
- `tests/classificationEnrichment.test.ts` ("enrichmentRunner"): a client change mid-lookup writes and shows nothing for the earlier client, then records and shows the client now open; a run requested during a run is not dropped.
- `tests/exposureEngine.test.ts` ("industry coverage counts a holding with no recorded type"): an untyped holding is in the coverage base and listed as a gap.
- `tests/classificationEnrichment.test.ts` ("tabEnrichment"): leaving Exposure during a lookup and coming back sends nothing twice, and only the mount still open hears the answer.
- `tests/citedSource.test.ts`: risk and snake-case client refs read as reviewed answers with their date; an unreviewed answer names no source; calculated facts say what calculated them.
- The 12-step Okafor run on desktop and phone: `docs/evidence/okafor-acceptance-2026-12-15/`.

## Progress

- [x] 8a: automatic enrichment (engine, store action, recorded route mode, Exposure status line and retry). Unit and store tests pass; the advisor-facing run is part of 8c.
- [x] 8b: version exposure view on Deliver (tests pass; desktop and phone screens in 8c).
- [x] 8c: the 12-step Okafor run passes on desktop and phone ([evidence](../evidence/okafor-acceptance-2026-12-15/README.md)). It found three defects, each fixed with a failing test first (see Findings). Full suite, eval, PostgreSQL suites and build pass; see the PR for counts.
