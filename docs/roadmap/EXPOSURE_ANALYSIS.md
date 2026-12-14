# Portfolio exposure: one deterministic path (PR 4 of the evidence-based proposals plan)

Spec: [EVIDENCE_BASED_PROPOSALS.md](EVIDENCE_BASED_PROPOSALS.md), sections 7.3 and 7.4.

Stacked on PR 3 (`claude/security-intel`), which added the classification store and the public-source adapters.

## What this PR delivers
- **The exposure engine.** `src/engines/exposureEngine.ts` is a pure function of the shared desk evaluator's result (`evaluateDesk`), the holdings and the classifications.
  - It covers four dimensions (asset class, industry, geography and currency), with current versus proposed values, percentages, deltas, a basis tier for every amount, coverage and freshness.
  - It adds single-security concentration, with fund look-through shown separately.
  - It never revalues anything. Values, FX and scope come from `evaluateDesk`, so exposure totals equal the desk's to the cent.
- **Portfolio › Exposure.**
  - A dimension switcher.
  - Current versus proposed bars with coverage and the basis legend.
  - The largest positions with look-through.
  - An "Unclassified and not available" list, where each row opens the classification review.
- **Classification review.** For each security the advisor sees:
  - its source, date, method and status;
  - the advisor's corrections, each with a reason;
  - an AI suggestion in its own band, accepted only with a reason;
  - **Look up public data**, the first browser caller of `POST /api/security-data`. It sends identifiers only and says plainly when lookups are off in the environment.
- **Approved versions freeze the classifications they used.** Each new version stores the records for its own holdings' keys. Older versions carry none and say so; nothing is back-filled.

## Impact note (written before the first code change)

| Area | Impact |
|---|---|
| Engine and ordering | **Affected (new reader only).**<br>• `evaluateExposure` reads `DeskResult.positions`, `totals` and `unvalued` plus classifications.<br>• It calls `evaluateDesk` for nothing new. The page passes the result the desk already computed with the same inputs (one calculation path).<br>• No existing engine changes. |
| Desk and previews | **N/A.** The desk, previews and drafts are unchanged. Exposure is read-only. |
| Store paths | **Affected, minimally.** No new state. Classification actions from PR 3 are used as they are. The lookup result goes through the existing `recordClassification`, which already refuses an invalid record and reports source conflicts. |
| Readiness | **N/A.** No readiness check reads exposure or classifications. Unclassified holdings are shown, never blocking. |
| Copilot | **N/A in this PR.** `get_exposures` and Claude's view come in PR 5 through the sharing modes. Nothing new enters the share. The existing test that the share projection carries no classification stays. |
| Backups | **Affected.**<br>• Version-13 snapshots (v13 is unreleased) may carry `inputs.classifications`, under the same strict record schema as the engagement list.<br>• v10–v12 snapshots validate unchanged and restore byte-identical.<br>• No version number changes. |
| Transitions | **N/A.** Deleting a holding leaves its classification (PR 3 rule). The engine reads only classifications whose key matches a position. |
| Alternatives | **Affected.**<br>• `capture` freezes the classifications for the keys of the version's holdings and proposed destinations, sorted by key.<br>• The fingerprint covers them only when present, so every existing version's fingerprint is unchanged (test).<br>• A later correction does not change a version's frozen records (test). |
| Money semantics | **Affected (rules, each a test).**<br>• Missing is never zero. An unvalued position is listed as "not valued" and kept out of every weight. A holding with no classification is "Not available" with its whole value.<br>• No double counting. Direct and through-fund concentration are separate fields and never summed by the engine.<br>• Each dimension's buckets add up to the valued total.<br>• Fund weights cover only their stated coverage, and the rest of the fund is "Not available".<br>• N-PORT asset categories are shown as the SEC codes them, inside the fund's detail. They are not converted into Stratovell asset classes (ruling R1).<br>• A household's reporting country on a holding (`holding.country`, set from the client at import) is **not** an issuer country and is never used for geography (ruling R2).<br>• Currency is the denomination for direct holdings and the underlying for funds with currency weights. Without weights a fund reads "denomination only".<br>• AI suggestions are listed separately and never counted. |
| Privacy and authority | **Affected.**<br>• The review screen sends **identifiers only** (identifier type and value as on the statement) to our own route. The route is unchanged from PR 3: off unless `STRATOVELL_SECURITY_DATA=live`, identifiers only, no contact invented.<br>• No client, account or holding name, amount or note leaves the browser.<br>• A lookup result is recorded as the source returned it, with source and date. The advisor's corrections still win (PR 3 merge rule). |

## Basis tiers
Every amount in a bucket carries one tier:
- **Verified.** A classification whose status is `verified`: a recorded public source (SEC EDGAR, N-PORT) or a labelled synthetic fixture.
- **Advisor-entered.** A classification the advisor entered, or a field the advisor corrected (the correction wins).
- **Recorded.** The holding's own record (asset class and denomination as on the statement or as the advisor recorded it). This is the same basis the desk uses.
- **Not available.** No source states the field, a status of `unknown`, or a fund's uncovered share.
- **AI-suggested (unverified).** Never in a bucket. It is listed apart as "Claude suggests…", and its value stays in Not available until the advisor accepts it with a reason.

## Rulings
- **R1.** The asset-class dimension uses each holding's own asset class, with funds at fund level, so it agrees with the desk to the cent. N-PORT's asset categories (`EC`, `DBT`, …) are a different taxonomy. They are shown as published in the fund's detail, not mapped. Cost if wrong: an advisor wanting look-through asset classes gets the SEC categories one click deeper.
- **R2.** `holding.country` is not used for geography: importers set it to the household's reporting country. Only a classification's `issuerCountry` (single issuers) or a fund's country weights count. Cost if wrong: geography coverage reads lower until classifications are recorded.
- **R3.** The industry dimension covers single-company equity (stocks and REIT shares). Funds read "Funds: industry not available" (spec). Bonds, cash and other holdings read "Not a single company" and are outside industry coverage, which is stated as a share of single-company holdings. Cost if wrong: one coverage sentence reads differently.
- **R5.** When the working draft changes nothing, each bucket shows one bar and one figure, and the positions table drops its draft column. Repeating identical bars and "no change" on every row hid the information. Cost if wrong: an advisor who expects the two-bar view sees it once the draft changes something.
- **R6.** The shared `Drawer` gains `role="dialog"`, `aria-modal`, a labelled title, Escape to close and focus moved in and back. The Accounts and Recommendations drawers get the same behaviour; nothing else about them changes. Cost if wrong: Escape now closes those drawers too.
- **R4.** The Proposal stage's exposure card, the PDF exposure table and the exposure view of an approved version use this engine and the frozen records. They ship with the recommendation experience and documents (PRs 7 and 8). Until then the roadmap marks them pending.
- **R7 (Codex on 0867fe5).** A fund's holdings list names its largest holdings only (N-PORT keeps ten), and a fund may have no list at all. So a through-fund figure is a floor whenever a held fund doesn't name the security: each row carries, per side, the held funds that don't report it (`throughFunds.unreported`), the result lists every held fund and how far it is looked through (`lookThrough`), and the page reads "at least 2.0%" or "Not reported", never "none". A fund is not counted as holding itself, and what no registered fund can hold (a home, a private business, cash, a policy, crypto held directly) is never unreported. Cost if wrong: with any fund held, most rows read "Not reported" through funds, which is the honest reading.
- **R8 (Codex on 0867fe5).** When the draft changes something, the positions table shows through-fund exposure today and in the draft as two columns (phone: "2.0%, draft none"), still never added to direct exposure. Cost if wrong: one more column on desktop.
- **R9 (Codex on 0867fe5).** One key rule (`normalClassificationKey`): "cusip:999000101" and "CUSIP:999000101" are one security. Exposure, a version's frozen records, the store's record, correct, refresh and remove actions and the review panel all match with it, and where two records share a key the last one is used everywhere (`classificationFor`). Stored keys are not rewritten, so backups and v13 files are unchanged. Cost if wrong: a workspace holding two casings of one key keeps both records; only the last one counts.

## Progress
- [x] Engine with fixtures and tests (`tests/exposureEngine.test.ts`, 14)
- [x] Portfolio › Exposure and classification review, desktop and mobile ([evidence](../evidence/exposure-2026-12-14/README.md), 28 of 28 checks)
- [x] Versions freeze classifications (`tests/approvedSnapshot.test.ts`, backup v13 round trip)
- [x] Checks, draft PR [#161](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/161), review, CI (Codex round 1 on 0867fe5: three findings, fixed under R7 to R9; CI green and Codex found no major issues at dcf5eb4)
- [ ] Proposal-stage exposure card, PDF exposure table, approved-version exposure view (R4: PRs 7 and 8)
