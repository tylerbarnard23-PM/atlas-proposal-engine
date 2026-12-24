# Release-candidate journey: integrated PR 1–7 against production code (24 Dec 2026)

This is the complete fictional Okafor journey, on desktop (1440×900) and on phone (iPhone 13). It ran on the integrated
candidate (`feat/final-ui-ux-polish`) and on the baseline (`main` 17dc0ec, whose `src` is identical to production's
7809724).

How it ran:
- Every run had its own `*.localhost` origin and its own disposable PostgreSQL 16 database, migrated with
  `npm run hosted:migrate`.
- The connector was the scripted one (`COPILOT_MODE=test`). No real Claude call and no paid service was used.
- Keys were generated per run and never printed.

## What ran

| Step | Script | Covers |
|---|---|---|
| Discovery | `scripts/discovery.cjs` | Statement upload, reconciliation and value confirmation, then guided discovery through the summary |
| Journey | `scripts/journey-rc.cjs` | Everything else, listed below |
| Landing and fit | `../ui-polish-pr7-2026-12-24/scripts/pr7.cjs` | Landing taps before the scripts load, the statement table, list-name backups, phone fit |
| Domains | `scripts/domains.sh` with `scripts/domains-rehearse.cjs` | Both production-domain configurations of the connector |
| Real PostgreSQL | the CI job's 7 suites | Connector, revision, transition, sharing and recovery against a real database |

The journey script covers:
- Microsoft Keep and retained securities.
- Targets, funding and preparation.
- Consent, masking and the connector instructions.
- The initial and revised scripted Claude proposals.
- A supported claim, and two unsupported numerical claims (USD 12,345 and USD 9,999).
- Review, rejection, reopening and approval, then version 1 issued.
- An answer changed after version 1, then versions 2 and 3.
- Historical fingerprints and reprints.
- A backup with a custom list name, restored on a fresh origin.
- Stop sharing and token revocation.

## Results

| Run | Candidate | Baseline |
|---|---|---|
| Discovery, desktop | 3/3, 32 clicks, 12 required questions, 0 repeat visits, 0 errors | the same |
| Discovery, phone | 3/3, 32 clicks, 12 required questions, 0 repeat visits, 0 errors | the same |
| Journey, desktop | **54/54**, 81 clicks, 0 page errors | 42/42, 88 clicks, 0 page errors |
| Journey, phone | **54/54**, 81 clicks, 0 page errors | 42/42, 88 clicks, 0 page errors |
| Landing and fit, desktop | **11/11** | 6/11 |
| Landing and fit, phone | **11/11** | 4/11 |
| Both domain configurations | **27/27** | — |
| Real PostgreSQL | **154/154**, 0 skipped | — |

About the landing-and-fit console errors: every one is `net::ERR_FAILED`, from the script chunks the check blocks on
purpose to test taps before the page loads. There are 71 on the candidate and 36 on the baseline. The candidate has more
because its early taps reach further pages, whose scripts are blocked too. Neither journey recorded a page error.

Raw output is in `results/`:
- `j-*.txt` and `journey-*.json`: the journeys.
- `disc-*.txt`: discovery.
- `pr7-*`: landing and fit.
- `domains*.txt`: both domain configurations.
- `real-pg.txt`: the real-PostgreSQL suites.

## Before and after

Clicks by part of the journey (desktop and phone are identical):

| Part | Baseline | Candidate | What changed |
|---|---|---|---|
| Prepare, share, change, re-share, approve | 22 | 22 | — |
| Group integrity (reject, check refusal, reopen) | 21 | **9** | Reject is one click on the card, and Reopen restores it in place (PR 2) |
| Issue version 1 | 2 | 2 | — |
| Change an answer after version 1 | 5 | 5 | The pill and the next step now both say to share the update (Phase 2 item 3) |
| Prepare and approve version 2 | 16 | 16 | — |
| Prepare version 3 | 9 | 14 | Five more clicks for the new safeguard: a punctuation-only edit, a real correction, and Confirm source with its confirmation step |
| History, backup, Stop sharing | 13 | 13 | — |
| **Total** | **88** | **81** | |

What the advisor sees differently:

| Moment | Baseline (production) | Candidate |
|---|---|---|
| Landing, tapped before the page loads | The three start buttons do nothing on desktop; Try a sample does nothing on phone | Each opens its page |
| Answer changed after version 1 | Pill "Final PDF: 1 to resolve"; next step "Re-review strategies" | Pill "Update to share with Claude"; next step "Share the update" |
| Claude's draft with unmatched figures | No mark, no warning | Both figures marked on the card, with what to do |
| Version 2 client PDF | **Prints USD 12,345 and USD 9,999**, which nothing supports | Holds both sentences in the advisor record ("Not in the client proposal…") |
| Punctuation-only edit of a held sentence | — | Still held; the client PDF doesn't print it |
| Correction or Confirm source | — | The corrected sentence prints. The confirmed figure prints, and the advisor record lists it as confirmed by the advisor |
| Backup of a renamed client | List name lost on restore | The restored client keeps "Okafor household review 2027 (fictional)" |
| Phone: PDF preview and questionnaire switch | Preview shows 44% of the page width; the switch overflows its card | Full page width, scaled; the switch fits |

Unchanged on both builds:
- Version 1's frozen record and fingerprint stay identical through versions 2 and 3, the backup and the restore.
- The v1 reprints match the originals except their generation time. The fingerprint is the same: dc268bf15986bb83 on
  the desktop run.
- Stop sharing revokes the connector token (read and propose both answer 401), and the approved versions stay as they
  were.

## Screenshots and PDFs

- `desktop/` and `phone/` hold the candidate's screens, numbered in journey order. Among them:
  - `12-changed-after-v1`: the pill and the next step.
  - `15-held-notes`: the held figures.
  - `16-punctuation-edit-still-held`.
  - `17-confirm-source-dialog`.
  - `19-restored-list`.
- `landing/` holds the candidate's landing-and-fit screens.
- `pdfs/`, from the candidate's desktop run:
  - `rc-v1-client.pdf` and `rc-v1-record.pdf`: version 1. Their reprints are beside them.
  - `rc-v2-*`: version 2, with both figures held.
  - `rc-v3-*`: version 3, with the correction and the confirmed source.
  - `main-v2-client.pdf`: the baseline's version 2 client PDF, which prints the unsupported figures.
