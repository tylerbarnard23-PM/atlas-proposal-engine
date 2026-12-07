# Import review: reconcile and fix in one place

First of the three advisor-workflow priorities queued on 7 December 2026 (draft PR #128, `ROADMAP.md` "Next up: advisor proposal workflow"; acceptance in `docs/roadmap/ADVISOR_UX_PHASES.md` on that branch). Order: 1. Import review (this), 2. Recommendation builder, 3. Proposal delivery. 2 and 3 stay queued.

> **Import review: reconcile and fix in one place.** Show statement totals, recognized holdings, unmatched rows, and missing facts by account. Let the advisor trace a material figure to its statement source and correct or explicitly mark unknown data inline. Explain what each unresolved item blocks; do not turn missing values into zeros or hide discrepancies behind a score. **Done when:** a fictional outside statement with a missing cost basis and an unmatched row can be reviewed and corrected without leaving the import flow, and any remaining blocker is explicit.

## What the advisor can do

After a PDF statement is read and before it is loaded, the import result becomes a review the advisor works through on the same screen:

1. **See the totals by account.** The statement's stated total, what the recognized rows add up to, and the difference, recalculated as the advisor fixes rows. With no stated total the screen says completeness can't be checked; it never shows a match it didn't find.
2. **Trace each figure.** Every row shows the page it was read from and, on request, the statement's own text for it. A value the advisor typed is labelled as theirs.
3. **Resolve an unmatched row** (a row whose value couldn't be read, today shown as "Needs review: not imported"):
   - **Enter its value** from the statement, in the row's currency, in whole cents. It is imported as an advisor-entered value traced to that page and row.
   - **Not a holding**: the row is a heading, subtotal or note, so it is left out. If it was a real position, the total still won't match, so this can't hide a missing row.
   - Leaving it unresolved keeps it out of the import and keeps the import incomplete. No zero or estimate is ever loaded.
   - Either choice can be undone before loading.
4. **Fill a missing cost basis** for a position the statement gave none for: an amount (the existing strict entry rule) or **Unknown** (the existing advisor-recorded unknown from #126). A cost basis the statement states is shown with its source and isn't overwritten here.
5. **See what is still open and what it blocks.** One list, each item in plain words:
   - unresolved unmatched row, total mismatch, or no stated total: the import stays incomplete, which blocks the final PDF (readiness check "Imported documents fully accounted for"), using the same `importIssues` text readiness shows;
   - cost basis not recorded: doesn't block the final PDF; Stratovell AI and Claude see it as not recorded and may ask for it;
   - every imported value still needs confirming on Accounts & Assets, which the final PDF requires ("All holding values confirmed");
   - an undated or unclassified row keeps its existing explanation.
6. **Load** as before (add to current client, load as new client, or add to the chosen account). The review's decisions are applied on load, in one step.

Out of scope: CSV, Excel, paste and image imports (their preview is a separate component); editing a recognized row's value before load (that stays on Accounts & Assets, where corrections are already recorded as overrides); marking a recognized row "not a holding".

## Contract impact note (before editing)

Per [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md). No new persisted field, no store version change, no backup format change.

| Area | Impact |
|---|---|
| Engine and ordering | **Affected:** `src/engines/importCompleteness.ts`. `completenessOf(doc, review?)` takes the advisor's review: an unreadable row with an entered value or marked "not a holding" no longer counts as unreadable; entered values (signed for liabilities, in the reconciliation's currency) are added to the extracted total, and the stated-total comparison is repeated with the same tolerance rule (half a cent per row for a positioned report). A document with conflicting stated totals (a critical extraction warning) never becomes complete through review. Without a review the result is unchanged, so every stored and legacy document reads as before. **Evidence:** unit tests on the fictional statement. |
| Desk and previews | **N/A:** the desk and recommendation previews read holdings, which are created by the one existing path. |
| Store paths | **Affected:** none of the store actions change. `src/ingestion/documents/toWorkspace.ts` `extractionToWorkspace(result, { review })` is still the one conversion: an entered row becomes a holding (value as entered, `valuationSource.kind: "advisor_entered"` with a note naming the page and file, the row's own `sourceTrace`, `advisorVerification: "unverified"`); a missing cost basis gets `costBasis` (validated by `validCostBasis`) or `costBasisUnknown`; "not a holding" rows are skipped. The observed `extraction` is stored unchanged; the review is summarized in the existing `SourceDocument.notes`. **Evidence:** tests through `extractionToWorkspace` and the store's `addImportedToEngagement` and `loadImportedEngagement`. |
| Readiness | **Affected (inputs only):** `imports_complete` reads the stored `importCompleteness`, now computed with the review. The check, its wording, the browser hooks and the final-PDF route (`forReadiness`) are unchanged. **Evidence:** `evaluateWorkspaceReadiness` passes `imports_complete` after a full review and fails with the remaining row when one is left. |
| Copilot | **N/A (no schema change):** the snapshot already carries `importCompleteness` and holdings with cost basis, Unknown and valuation source. |
| Backups | **N/A (no schema change):** `notes`, `importCompleteness`, `costBasisUnknown` and `valuationSource.kind: "advisor_entered"` are already in the strict schema, and backups already freeze `importCompleteness`. **Evidence:** export, restore and reload round-trip test of a reviewed import. |
| Transitions | **N/A:** no references to holdings or accounts are added. |
| Alternatives | **N/A.** |
| Money semantics | **Affected:** a missing value stays missing unless the advisor enters it; nothing becomes zero. An entered value is in the row's currency and whole cents. A discrepancy that remains stays a final-PDF blocker. **Also:** `ValueReviewTable`'s post-import banner reads the stored completeness instead of the raw extraction, so it can't contradict the review, and shows the document's currency instead of a fixed USD. |
| Privacy and authority | **N/A:** fictional data only, the PDF is still read in the browser, no new service, key or provider. The advisor's entries are labelled as theirs and still need confirming. |

## Review of c2de17a (impact note, before editing)

**Findings:**
1. **Owner: other-currency entries.** A statement states a total of USD 100.00, and its rows match it. One unreadable row, in CAD, is entered as CAD 25.00. The import is recorded `complete`: the CAD value is left out of the USD comparison, but nothing says the total no longer covers every row.
2. **Codex P2: stated cost basis.** **Still open** lists a position whose cost basis the statement states, zero included, as "not recorded".

**Decision.** An import with an entered value that can't be included in the stated-total comparison stays unresolved, with its own reason: the total can't be verified. This happens in two cases:
- the value is in a currency other than the total's;
- the document's totals aren't a single statement total, as in a plan's separate asset and liability totals.

The entered value is kept as entered (CAD 25.00 in CAD) and is never converted or added to the USD total. Subtotals are shown per currency. A cost basis the statement states, zero included, counts as recorded.

| Area | Impact |
|---|---|
| Engine and ordering | **Affected:** `src/engines/importCompleteness.ts`.<br>- `reviewedReconciliation` rechecks the stated total with the same-currency entries only.<br>- A new `uncomparedEntries` lists those that can't be compared.<br>- `completenessOf` returns `{ status: "incomplete", reason: "total_unverified", unverifiedRows, otherCurrencies }` when any exist. An observed mismatch still comes first.<br>- `importIssues` and `describeImportIssue` gain the `total_unverified` kind, for example "rivera.pdf: 1 entered value in CAD can't be added to the statement's USD total, so the import can't be checked against it".<br>**Evidence:** the CAD 25 reproduction, and the existing same-currency success case unchanged. |
| Store paths | **Affected (values only):** `extractionToWorkspace` stores the new completeness. It drops the per-row mismatch flag only when the reviewed total is matched and no entry is uncompared. **Evidence:** load and add through the store. |
| Readiness | **Affected (inputs):** `imports_complete` fails with the new issue text. The browser hooks, the final-PDF route (`forReadiness` carries the stored record) and the Copilot read the same `importIssues`. **Evidence:** readiness after load, after reload, and through `forReadiness` as the final-PDF route receives it. |
| Copilot | **Affected:** `connectorInputs` shares the two new optional fields (`DOC_COMPLETENESS_KEYS`), so Claude's tools describe the same issue. **Evidence:** a test through the connector inputs. |
| Backups | **Affected (additive, still v11):** in the v11 envelope and the source documents of versions approved from v11 on, `importCompleteness` accepts the reason `total_unverified`, `unverifiedRows` and `otherCurrencies`. Older envelopes stay strict without them. There's no store version change: the fields are optional, and stored workspaces read as before. **Evidence:** export, restore and reload of the CAD case. |
| Money semantics | **Affected:** amounts in different currencies are never added together. The review shows the recognized subtotal per currency ("USD 100.00 + CAD 25.00"), and the reconciliation badge explains why the total can't be verified. |
| Desk and previews, Transitions, Alternatives | **N/A:** they read holdings, which are unchanged in shape. |
| Privacy and authority | **N/A:** fictional data, no new service. |
| UI only (Codex P2) | **Affected:** `PdfImport.tsx` **Still open** counts a position as needing a cost basis only when the statement states none and the advisor hasn't answered. **Evidence:** separate tests for a stated basis (including zero), a missing one and one recorded as Unknown. |
