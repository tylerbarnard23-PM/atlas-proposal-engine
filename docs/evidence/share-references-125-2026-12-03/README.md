# List references in a returned draft, mapped back to the investments (#125)

Recorded on 3 December 2026, and updated the same day after Codex's re-review of `a95512b`. Fictional data only. Production is unchanged and the production connector stays off.

## The problem from the owner's live Claude web test of `663a60d`

Claude names holdings by the share's labels. In free text it also used **lists**: "Holdings 18 and 9" and "Holdings 1, 2 and 4". The browser's mapping back (`src/copilot/connectorMask.ts`) replaced "Holding 18" on its own, but not these lists. They reached the advisor's review, the approved actions and the client PDF's text as share labels. No Stratovell data was exposed, but the client document was unclear.

## The fix

`src/copilot/shareReferences.ts` translates holding and account references through **that share's own map**. The map is rebuilt in the browser from the share's salt and this workspace, as before.

- **Lists:**
  - "Holdings 18 and 9" becomes "Bitcoin and Maritime Active Growth Fund — Class A".
  - "Holdings 1, 2 and 4" becomes "Apple Inc., Microsoft Corporation and Berkshire Hathaway Class B".
  - Names come in the order written. Every separator is kept: commas, a serial comma, "and", "or", "&".
- **Kept as written:** surrounding punctuation and unrelated numbers, such as "$350,000", "2027", "25%" and "USD 10,000".
- **Single references:** "Holding 18" alone works as before. "Account 2" and "Accounts 2 and 10" work the same way.
- **Each reference phrase is read as one unit** (since Codex's re-review of `a95512b`). The phrase is the family word plus everything that could still belong to it: numbers, including decimals, thousands groups and percentages, joined by any separator ("," "/" "&" "-" "–", "and", "or", "to", "through").
  - It is translated **only when the whole phrase is clear**: a label number after "Holding", or after "Holdings" a list in the form "N", "N, M", "N and M" or "N, M and K".
  - Otherwise it's never guessed and never part-translated. The **whole phrase** is kept exactly as written and reported.
- **Ambiguous phrases include:**
  - **A number the share doesn't hold:** "Holdings 2 and 99".
  - **Codex's examples:** "Holdings 1/2", "Holdings 1 and 2 and 4", "Holdings 1,002".
  - **A range, decimal, thousands group or percentage:** "Holdings 1–3", "Holdings 1 to 3", "Holding 1.5", "Holdings 18 and 9,000", "Holding 4%".
  - **A singular word followed by more numbers:** "Holding 18, 25%", "Holding 1, 2 and 4".
  - **A comma list without spaces:** "Holdings 1,2 and 4".
  - **Casing other than the labels':** "holdings 5 years ago".
- **Where an ambiguous reference is reported:** the same complete warning (`referenceWarning`), word for word, quoting each complete phrase:
  - **Review on Stratovell AI:** above the draft.
  - **Recommendations:** on an action returned through Use in Claude (or its labelled test client) that still holds such a phrase. This is read at display time; the stored action is unchanged.

**Unchanged:**

- **What leaves the browser:** shares still carry share labels and masked IDs only. Approved actions go out as "Recorded action", with no rationale.
- **Stored data and approved versions:** the store stays at v11, and a saved version is never rewritten.
- **The report list** (`unresolvedReferences` on the in-memory result) is browser-only and never persisted.

Impact note: [#125 comment](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/125#issuecomment-7384754871).

## Browser checks: 8 of 8 on desktop, 8 of 8 on phone ([`results.json`](results.json))

### Set-up

The set-up is the same as [live-claude-fixes-125-2026-12-03](../live-claude-fixes-125-2026-12-03/README.md):

- **The app:** the built app on `http://connector.localhost:3976`, with PGlite and a throwaway key ring.
- **Claude's side:** a labelled loopback MCP test client stands in for Claude, and Claude's pages are intercepted.
- **Devices:** desktop (1360 × 900) and phone (iPhone 13 emulation).
- **Script:** [`evidence-run.cjs`](evidence-run.cjs), run as `node evidence-run.cjs <folder> desktop|phone`.

### What the test client writes

The test client writes the live test's two phrases itself:

- **The decision's rationale:** "Holdings 18 and 9 have no recorded cost basis, so they are left for a review in 2027."
- **The group's rationale:** "Holdings 1, 2 and 4 are the largest positions; the USD 10,000 comes from …".

### The expected names

The expected names are worked out independently from the browser's own workspace: the scope's accounts, then their holdings in order. On the fictional Blackwell sample, they are the same holdings the live test's Claude described.

| Label | Investment |
|---|---|
| 1 | Apple Inc. |
| 2 | Microsoft Corporation |
| 4 | Berkshire Hathaway Class B |
| 9 | Maritime Active Growth Fund — Class A |
| 18 | Bitcoin |

### Results

| # | What was checked | Desktop | Phone |
|---|---|---|---|
| J1 | **The share is anonymized.** The client's tools see Holding 1 … Holding 24 for the scope's 24 holdings, and none of their names. | | |
| J2 | **Review.** Both phrases read as the investments, in the order written, with punctuation and numbers kept. Nothing is flagged. | [d-j01](d-j01-review-names-in-order.png) | [p-j01](p-j01-review-names-in-order.png) |
| J3 | **Explicit Add**, unapproved, then approval. Recommendations shows the names in order, with no reference to check. | [d-j02](d-j02-approved-names.png) | [p-j02](p-j02-approved-names.png) |
| J4 | **Readiness, approved version 1, Issue final PDF.** The PDF's text, extracted with `pdftotext`, holds both sentences intact with the names in order, plus the version fingerprint, and no share label. | [d-excerpts](d-j-final-pdf-excerpts.txt) | [p-excerpts](p-j-final-pdf-excerpts.txt) |
| J5 | **A second share** sends the approved actions without their names or rationale. | | |
| J6 | **Its draft has the ambiguous phrases** "Holdings 2 and 99", "Holdings 1 and 2 and 4", "Holdings 1/2", "Holdings 1,002" and "Holdings 1 to 3". Review keeps each whole and quotes each in full in the warning. It still translates "Holdings 18 and 9" in the same text, and nothing is part-translated. | [d-j03](d-j03-ambiguous-flagged.png) | [p-j03](p-j03-ambiguous-flagged.png) |
| J7 | **After Add**, Recommendations shows **the same warning, word for word**, before approval. Nothing is part-translated. | [d-j04](d-j04-check-before-approving.png) | [p-j04](p-j04-check-before-approving.png) |
| J8 | **Approved version 1 is unchanged**, byte for byte, and no new version was made. | | |

### The extracted PDF text (desktop, approved version 1)

> … Bitcoin and Maritime Active Growth Fund — Class A have no recorded cost basis, so they are left for a review in 2027. …
>
> … Apple Inc., Microsoft Corporation and Berkshire Hathaway Class B are the largest positions; the USD 10,000 comes from the largest freely saleable equity, and stays as cash in the same account.

## Unit regressions (`tests/shareReferences.test.ts`, 6 tests)

- **Pure tests:**
  - both phrases;
  - the order written;
  - punctuation, the serial comma, "&", "or", line breaks and unrelated numbers;
  - accounts;
  - a longer label never cut short ("Holding 12");
  - fifteen ambiguous forms, including Codex's three examples. Each is left exactly as written and reported as the complete phrase, identically by review's translator and by the Recommendations helper;
  - the shared warning's text, and the Recommendations helper returning "Holdings 1 to 3" whole (it used to return "Holdings 1");
  - which actions are checked on Recommendations (Use in Claude and its test client only).
- **End to end**, through the real consent, token and MCP handlers (PGlite), with 20 distinct fictional holdings:
  - Claude's draft names "Holdings 18 and 9" and "Holdings 1, 2 and 4". Outbound holds no name or real ID.
  - The review card shows the names in order, with nothing flagged.
  - Explicit Add, approval and a saved version follow.
  - The real final-PDF route (Chromium faked) prints both sentences with the names in order, and no label.
  - A second share sends no names or rationale. Its draft holds Codex's examples:
    - review reports each complete phrase, with the shared warning;
    - after Add, Recommendations reports the same phrases;
    - nothing is part-translated.
  - The approved version and its PDF are unchanged.
- **Against `a95512b`:** 3 of the 6 tests fail: Codex's examples, the warning, and the end-to-end check.
- **Against `9c1c370`:** the end-to-end test fails, with "Holdings 18 and 9" and "Holdings 1, 2 and 4" still in the review card. The browser journey wasn't rerun on the old build.
