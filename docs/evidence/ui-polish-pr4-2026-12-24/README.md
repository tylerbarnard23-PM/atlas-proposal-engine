# PR 4 acceptance: Claude's draft and its numerical claims (8e, 8g, 8q, O2)

FINAL_UI_UX_POLISH_PLAN.md, PR 4; design note `docs/roadmap/UI_POLISH_PR4_DRAFT_CLAIMS.md`. Desktop (1360x900) and
mobile (iPhone 13) runs on the built branch, 24 December 2026.

## How it ran

- **Origin and database:** `http://pr4.localhost:3994`, with a new PGlite database for each run (`prepare-db.mjs`
  applies the migrations). Nothing on the run left this container.
- **Data:** the fictional Okafor backup from PR 2 (`docs/evidence/ui-polish-pr2-2026-12-24/okafor-repeat.json`,
  identical). Version 1 is approved in it.
- **Claude:** the scripted connector client (`mcp.cjs`, run by `claude-gate.sh`) stands in for Claude, under
  `COPILOT_MODE=test`. No model calls were made. It reads the share, and `gen.py` builds one decision from that read
  (`decision.json`). The decision is PR 2's, which restates its own trades (USD 325,000, 274,904, 267,337 and 7,567). Two
  invented figures were added: "The household also saves USD 12,345 a year in fees." in the strategy, and "This keeps
  USD 9,999 more in bonds than the model needs." in the Apple group's reason.
- **Journey (`accept.cjs`, started by `run.sh`):**
  1. Restore the backup, issue version 1, then Prepare the next proposal.
  2. Share through the consent page (OAuth with PKCE; the token is kept in a 0600 file and never printed).
  3. Read Claude's draft card, then Add and approve version 2.
  4. Read the held-sentence notes on Recommendations.
  5. Download version 2's client proposal and advisor record.
  6. Edit both sentences from their notes, approve version 3, and download its client proposal.

  The PDFs' text was extracted with `pdftotext` (`text/`).

## Results

- **Desktop:** 25 of 25 checks passed (`result-desktop.json`, `run-desktop.txt`).
- **Mobile:** 27 of 27 passed (`result-mobile.json`, `run-mobile.txt`). The two extra checks are phone-width checks.
- **The card (`screens/*-1`, `*-2`):**
  - It marks exactly `USD 12,345` and `USD 9,999` where they are written.
  - None of the four trade amounts is marked. The figure note reads "4 restate this draft's own trades."
  - The warning names both figures and says what to do.
  - The phase line reads "Draft returned — nothing added yet."
  - Details shows no step count and no empty list.
- **Recommendations (`screens/*-3`, `*-4`):** the strategy card and the Apple group card each say which sentence is
  not in the client proposal, with Edit.
- **Version 2:**
  - Its records carry the held sentences, frozen with the version.
  - The client PDF prints neither invented figure, and still prints the rest of each reason, trade amounts included.
  - The advisor record lists both sentences under "Not in the client proposal (a figure Stratovell couldn't match)".
- **The edits:**
  - Edit opens the record holding the sentence. On the group card, it opens the leg the card's reason comes from.
  - After the edits, no note remains.
- **Version 3:**
  - The client PDF prints both edited sentences and neither invented figure.
  - The Apple group's reason prints as often as in version 2 (twice: once in Why, once under the recommendations).
    The first desktop run found 4. That is the defect the group-reason rule fixes; see the design note, decision 6.
  - Version 2's snapshot was unchanged at the end, and no page errors occurred.

## Codex review of 64f1410 (P2): one-off draft titles are Claude's

A one-off draft's title comes from Claude (`draft_recommendation`), so it is treated like a strategy's headline.

- **The check reads it.** The figure check now reads each one-off draft's title with the draft's reason, on the
  web and connector paths (`draftClaimTexts`, `src/copilot/evidence.ts`). The demo's titles are Stratovell's own.
- **It is held.** A title holding an unmatched figure joins the draft's held sentences (`claudeTitle`). A leg's title
  comes from Stratovell's allocation engine and is still never held.
- **The client PDF prints Stratovell's heading.** In place of that title, it prints the action's type, such as
  "Replace a high-fee fund". A strategy still prints "Proposed strategy". The advisor record prints the title as
  Claude wrote it.

The new test failed before the fix:
`tests/uiPolish/draftClaims.test.ts`, "a one-off draft's title is Claude's…". It runs a scripted one-off draft through
the real agent loop twice: once with the figure in the title and the reason, once in the title only. Each time it
approves version 1 and renders the client and advisor documents from the frozen snapshot.

The browser journeys were not rerun. They don't create a one-off draft, and the test renders the same PDF template
the PDF route uses.

**Checks:**

- typecheck: 0.
- Full suite: 2981 passed and 44 skipped. 4 failed, all in `tests/pdfPageNotice.test.ts`; those 4 fail only in this
  container and pass in CI.
- eval: 0.
- build: 0.

## Codex review of 51a56f7 (P2): every client-visible field Claude writes

Before this fix, an unmatched figure could reach the client through a one-off draft's client benefit, risk or tradeoff,
or tax note. Those fields were neither checked nor held. The client benefit also feeds the client PDF's Why section.

- **One list of fields.** `claudeWords` (`src/engines/clientWording.ts`) lists every client-visible text Claude writes
  on a draft:
  - the title, except on a leg (a leg's title comes from Stratovell's allocation engine);
  - the reason;
  - the client benefit;
  - the risk or tradeoff;
  - the tax note;
  - a strategy's client basis.

  The implementation step prints only in the advisor record, labelled internal.
- **Used everywhere.** The figure check (`draftClaimTexts`), the held-sentence collection, the note on Recommendations
  and the advisor record's "Not in the client proposal" list all read that one list.

The new test failed before the fix. It is in `tests/uiPolish/draftClaims.test.ts`: "a one-off draft's benefit,
tradeoff and tax note are checked and held like its reason". It writes a different invented figure into each field.
It then checks that each figure is unsupported and held, that the client PDF prints none of them, and that the advisor
record lists each sentence.

**Checks:**

- typecheck: 0.
- Full suite: 2982 passed and 44 skipped. 4 failed, all in `tests/pdfPageNotice.test.ts`; those 4 fail only in this
  container and pass in CI.
- eval: 0.
- build: 0.
