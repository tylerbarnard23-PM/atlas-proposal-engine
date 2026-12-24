# PR 3 acceptance: the client's words in the client PDF (8f, 8g wording)

FINAL_UI_UX_POLISH_PLAN.md, PR 3; design note `docs/roadmap/UI_POLISH_PR3_CLIENT_PDF_LANGUAGE.md`. Desktop (1360x900)
and mobile (iPhone 13) runs on the built branch, 24 December 2026.

## How it ran

- **Origin and database:** `http://pr3.localhost:3993`, with a new PGlite database for the final build. Nothing on
  the run left this container.
- **Data and Claude:** a fictional Okafor backup (`okafor-pr3.json`), written by the test suite's own fixture
  (`tests/pdf/clientWording.test.ts`, seeded and on a fixed date). It holds the following versions, listed in
  `versions.json`:
  - **Version 1** was approved before this PR. The marker was removed and the fingerprint recomputed, as for any
    version approved on the base commit.
  - **Version 2** was approved from Claude's scripted revised decision, after the planned USD 150,000 withdrawal was
    recorded. It carries `clientWording: "plain-v1"`.

  `COPILOT_MODE=test`; no model calls were made.
- **Journey (`accept.cjs`):**
  1. Restore the backup.
  2. Download version 2's client proposal, version 1's client proposal and version 2's advisor record from Deliver,
     through the final-PDF route.
  3. Read the client preview on `/pdf-preview`.

  The PDFs' text was extracted with `pdftotext` (`text/`). Pages were rendered with `pdftoppm` (`pages/`).

## Results

- **Desktop:** 18 of 18 checks passed (`result-desktop.json`, `run-desktop.txt`).
- **Mobile:** 20 of 20 passed (`result-mobile.json`, `run-mobile.txt`). The two extra checks are phone-width
  checks.
- **Page errors:** none on either device.
- **Same text on both devices:** the PDFs downloaded on the two devices have the same text.

| Check | What the run showed |
|---|---|
| No workflow wording | Version 2's client PDF contains none of "Claude suggests", "Stratovell calculated", "Revised after the advisor shared", "update 2", "not Claude", "Stratovell's evaluator" or "Revised:", and no evidence reference (`holding.H1`, `client.objectives@…`). |
| Strategy | Strategy title: "Reach a steadier mix without selling Microsoft". The saved headline was "Revised: reach a steadier mix…". |
| One reason per group | Each of the three groups' reasons appears twice in all: once in Why (one item per group, its trades' titles joined) and once under Advisor Recommendations, on the group's first trade. Each of the four linked trades says what it is carried out with ("Carried out together with recommendation 3."). |
| Funding | "Funding: no cash moves." is not printed. The single trade's line is the editor's own sentence: "Proceeds to Okafor Joint Brokerage: Cash & Money Market from $96,400.00 to $121,400.00". |
| Withdrawal | Stated once, above the trades: "Your planned withdrawal (USD 150,000, within 1 year) is a separate need recorded in your profile. The cash shown with each recommendation is the trades' own funding and proceeds, not that withdrawal." The section heading, this note and the first recommendation start page 7 together (see below). |
| Version 1 | Reprinted as approved, old wording included: "Claude suggests:", "(holding.H1)", no "Carried out together". |
| Advisor record | Version 2's record keeps "Claude suggests: the reviewed brief", "Revised after the advisor shared update 2", the fingerprint `1c6b6203b3a029bd` and the Claude's Reasoning and Evidence page. |
| Client preview | `/pdf-preview` shows the client's words, the same as the issued document. |

## Before and after

| Page | Version 1 (approved before PR 3) | Version 2 (with the marker) |
|---|---|---|
| Your Proposal | `pages/v1-client-02.png` | `pages/v2-client-02.png` |
| Advisor Recommendations | `pages/v1-client-07.png`, `pages/v1-client-08.png` | `pages/v2-client-07.png`, `pages/v2-client-08.png` |
| Advisor record, Claude's reasoning | — | `pages/v2-record-06.png` |

The full text of each document is in `text/`. Screens: `screens/{desktop,mobile}-1-deliver-versions.png`,
`-2-client-preview.png`, `-3-client-preview-recommendations.png`.

## Found and fixed during the run

**Problem:** on the first build, the Advisor Recommendations heading and the new withdrawal note ended page 6, and
the first recommendation began page 7. The heading's `break-after: avoid` now held it to the note, and nothing held
the note to the first item.

**Fix:** the note now has `break-inside: avoid` and `break-after: avoid`, and a test pins both. On the final build
the heading, note and first recommendation start page 7 together, as version 1's heading and first recommendation
do.

## Observed, not changed here

On the phone, the embedded preview on `/pdf-preview` shows the letter-width document clipped at the right edge of
its frame (`screens/mobile-3-client-preview-recommendations.png`). The page itself fits the width. PR 3 does not
touch that page. The clipping belongs to PR 7 (responsiveness) and is recorded there.

## Files

| File | What it is |
|---|---|
| `accept.cjs` | The run. |
| `okafor-pr3.json` | The fictional backup. |
| `versions.json` | Version ids, fingerprints and markers. |
| `result-*.json`, `run-*.txt` | Each check and its detail. |
| `pages/` | Page images. |
| `text/` | Text of the desktop downloads. |
| `screens/` | Browser screens. |
