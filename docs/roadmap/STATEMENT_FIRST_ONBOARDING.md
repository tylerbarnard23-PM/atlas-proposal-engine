# Statement-first onboarding

The owner's request of 8 December 2026: a new advisor starts by uploading client statements, and is guided from the statements to the client's goals and then to Prepare proposal with Claude. Fictional data only. This note comes before the first code change ([CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md)).

## The journey

1. **Landing page.**
   - New advisor: **Upload client statements** is the primary action. **Enter holdings manually** and **Try a fictional sample** are secondary.
   - Returning advisor (this browser holds a saved engagement): **Resume [household]** is primary. Upload client statements and the sample are secondary.
   - In the sample: **Return to [household]** stays primary when there is one.
   - The sample keeps its own key (`src/engines/sampleSession.ts`). Leaving it for the upload or for manual entry clears only the sample flag.
2. **A blank engagement.**
   - Upload and manual entry from the landing page go through `/sample/start-own`, which now accepts a `next` path.
   - A first-time visitor gets a blank client (`startOwnEngagement`). A saved engagement is never replaced; that page already says so and links to it.
3. **Upload client statements (`/onboarding`).**
   - **Destination:** the page names the household the statements go to, with a household name field for a blank client.
   - **Reading:** the existing PDF reader runs in the browser (`readPdfInBrowser`, `parseStatementPdf`), with the existing review and reconciliation screen (`ImportResult`). That screen's own load buttons are replaced here by the commit panel below.
   - **Commit panel:** before anything is saved, it lists each account the statement will add, or update, with its holdings and statement total, plus the household's current accounts.
4. **Overlap.**
   - **Detection:** a statement account overlaps an existing account when its masked account number matches, when its institution and name match, or when most of its positions are already in that account with the same quantity.
   - **Explicit choice:** an overlap is never merged by name alone and never added silently. Until the advisor chooses, the commit button stays disabled. The choices are:
     - *Update [account] with this statement*: the account's holdings are replaced by the statement's.
     - *Add as a separate account*: labelled as counting both.
   - **Cancel** discards the statement read on screen and writes nothing.
5. **After a statement.**
   - The page shows the household's accounts and the household total, from the same `normalizeHoldings` → `valuationSummary` as the dashboard.
   - It then offers **Add another statement** and **Continue to client goals**.
   - Everything is saved in the workspace, so a reload shows the same accounts and total.
6. **Client goals (`/onboarding/goals`).**
   - **Carried forward:** the accounts, holdings and values from the statements, read-only.
   - **Questions:** the existing discovery questionnaire and brief review ask what statements cannot supply: objectives, horizon, liquidity needs, income, attitude to losses, tax sensitivity, securities to keep, restrictions and other constraints.
   - **Next action:** Prepare proposal with Claude, a link to Stratovell AI (`/copilot`). Sharing reviewed facts with Claude still needs the advisor's explicit consent there; this page shares nothing.

Statement headers: the generic PDF statement reader now records the labelled header lines it was ignoring. These are "Account:" or "Account Name:" (the account name, else the file name as before), "Account Number:" (kept masked, last four digits only), and "Client:" (`clientNameDetected`). The account type is taken from the account name with the existing `detectAccountType`. Nothing else is inferred, and holdings, totals and reconciliation are unchanged.

## Impact

| Area | Note |
|---|---|
| Engine and ordering | N/A: no calculation. Totals use `normalizeHoldings` and `valuationSummary` as the dashboard does. The overlap check (`src/engines/importOverlap.ts`) compares records and calculates nothing. |
| Desk and previews | N/A: no desk or preview change. |
| Store paths | **Affected.** `applyStatementImport(imported, decisions)` writes one statement in a single `set`: new accounts are added; an account the advisor chose to update has its holdings replaced by the statement's, keeping the account record; the source document is recorded. Without a decision for each overlapping account, it refuses and writes nothing. Cancelling writes nothing. `addImportedToEngagement` and `loadImportedEngagement` are unchanged. Evidence: store tests. They cover two statements preserving each other, an overlap refused without a choice, an update replacing without double counting, and cancel leaving the workspace unchanged. |
| Readiness | N/A: unchanged. Imported values arrive unconfirmed, as now. |
| Copilot | N/A: unchanged. Prepare proposal with Claude only navigates to Stratovell AI; its consent before sharing is unchanged. |
| Backups | N/A: no field is added. `Account.accountNumberMasked`, `ExtractionResult.clientNameDetected` and `ExtractedAccount.accountNumberMasked` already exist and are already in the schema. |
| Transitions | **Affected.** Holdings removed by an update are handled as a deleted holding is today (`markRemovedLinks`): a recommendation that referenced one keeps the reference, marked unresolved, and readiness is blocked until the advisor resolves it. Nothing is redirected to the new holdings. Evidence: a store test. |
| Alternatives | N/A. |
| Money semantics | Evidence: two fictional Okafor statements (joint brokerage USD 3,454,135 and rollover IRA USD 565,000) give a household total of USD 4,019,135 after reload. An updated brokerage statement chosen as an update gives the IRA plus the new brokerage, never both brokerage statements. Values keep their statement currency and date. |
| Privacy and authority | Fictional data only. Statements are read in the browser and not uploaded. No new service, key or provider. The masked account number keeps only its last four digits. |

## Out of scope

- Matching positions across statements to keep holding identities (R09 later scope).
- CSV, Excel and other formats in the guided flow: the Import Center keeps every format.
- Undoing a committed import.

## Review of 95a80e2: consolidated statements, protected updates, confirmed saves

Written before the change, as its own commit.

1. **Consolidated statements.** One PDF can hold several accounts, each under its own header ("Account:", "Account Number:") with its own "Total Account Value", and may close with a household total. The generic reader splits such a document at each new account header and reads each section as it reads a single statement. It imports separate accounts **only when every row can be attributed**:
   - at least two sections, each with an account name and a masked number, and no two numbers alike;
   - no holding row before the first account header;
   - each section states exactly one account total;
   - a stated household total, if any, equals the sum of the section totals.

   Each account then carries its own reconciliation (`ExtractedAccount.reconciliation`), and the document's reconciliation is matched only when every account's is. Otherwise the document is read as before, as one account, and is marked `accountAttribution: { status: "unreliable", problem }`. The onboarding page then stops before commit and asks for one account statement at a time. The Import Center shows the same warning.
2. **Protected updates.** Update (replacing an existing account's holdings) is allowed only when the incoming account is complete and reconciled: its rows match its own stated total, and no row is unreadable or unresolved. The check reuses `completenessOf`, applied to that account. Otherwise the Update choice is disabled, the reasons are shown, and the saved positions stay as they are through Cancel and reload. Add as a separate account is unchanged: it never touches the saved positions.
3. **Confirmed saves.** The page reports success only after the save lands. It uses the existing save-result handling (`tabSync.mark()` and `settled()`, as Start your own engagement does):
   - **Refused write** (storage full or refused): this tab goes back to the saved copy (`revert`).
   - **Another tab saved first:** this tab now shows that save.

   Either way the statement stays on screen for review with an explanation, and the advisor can add it again against the household as now saved.

| Area | Note |
|---|---|
| Engine and ordering | N/A: no calculation. Section totals are compared with the reader's existing rule; household totals use `normalizeHoldings` and `valuationSummary`. |
| Desk and previews | N/A. |
| Store paths | **Affected.** `saveStatementImport` (new, async) calls `applyStatementImport`, then waits for the save. `applyStatementImport` also refuses an update whose incoming account is incomplete or unreconciled, and refuses an import whose accounts can't be attributed. In both cases it writes nothing. Evidence: store tests, listed under Money semantics. |
| Import Center | **Affected (display and load only).** The shared PDF review and the Import Center's preview show only the stop for a document whose rows can't be attributed: no rows to edit and no Load or Save action. Other documents are unchanged. Evidence: the browser run (Import Center check). |
| Readiness | N/A: unchanged. A consolidated import's completeness is recorded on its source document as now: complete only when every account reconciles. |
| Copilot | N/A. |
| Backups | N/A: the export keeps only the extraction summary and the frozen completeness. Extracted accounts, the new optional `ExtractedAccount.reconciliation` and `accountAttribution` are not exported. Evidence: export, restore and reload of a consolidated import. |
| Transitions | Unchanged: an allowed update still marks references to removed holdings unresolved. |
| Alternatives | N/A. |
| Money semantics | **Evidence**, all with fictional data. Each item is its own test. <ul><li>The consolidated Okafor document (brokerage and IRA pages, one household total) imports two accounts: •••• 4417 with 8 holdings and •••• 8823 with 4. The total is USD 4,019,135, after reload too.</li><li>A consolidated document whose rows can't be attributed is stopped, with nothing written.</li><li>A Beta row that is unreadable cannot erase the saved Beta holding, and neither can a missing Beta row. Both are kept through Cancel and reload.</li><li>A complete, reconciled replacement still works.</li><li>A refused save shows no success and keeps the household and the statement.</li><li>A retry that succeeds persists after reload.</li></ul> |
| Privacy and authority | Fictional data only; no new service, key or provider; advisor authority unchanged. |

## Review of bad7482: exact replacement, declared accounts, currency subtotals

Written before the change, as its own commit. Three import issues were reproduced on `bad7482` with fictional statements.

1. **Exact replacement.** A statement's row total is accepted as matching its printed total within a rounding tolerance of `max(1, total × 0.000001)`. On a USD 3.5 million account that is about USD 3.50, so a statement missing a USD 2.00 cash sweep still reads as complete, and Update replaced the saved holdings, erasing the saved sweep.
   - **Rule:** for a statement whose total is printed in cents, Update is allowed only when the reviewed rows equal the printed total **to the cent**. The reader records that the total was printed in cents (`Reconciliation.statedInCents`, on the account's own reconciliation for a consolidated statement). `planStatementImport` checks the incoming account's reviewed totals (`accountCompleteness` stated vs extracted) against it.
   - **Scope:** the stricter check is specific to replacement. Adding the statement as a new or separate account, import completeness, readiness and the import review status are unchanged. The import review only shows the difference alongside "accounted for".
   - **What the advisor sees:** the Update choice is disabled with the difference ("a USD 2.00 difference: an update must match its total to the cent"). The saved sweep stays through Cancel and reload.
   - **Control:** a fully reconciled statement still updates.
2. **Declared accounts.** A document that declares two accounts ("Consolidated statement: 2 accounts"), states two equal account totals and is missing the second account's header has only one account section and one *distinct* total. It is therefore not flagged, and is saved as one merged account, through onboarding and the Import Center alike.
   - **Rule:** the reader also stops attribution when either of these holds:
     - the document declares more accounts than it has account headers;
     - its single section states several account totals whose sum, not any one of them, equals the rows' sum. That means each total closes a different group of rows.
   - **Result:** `accountAttribution: { status: "unreliable" }`, so both paths stop before saving and ask for separate account statements, as they already do.
   - **Controls:**
     - A single-account statement that repeats its own account header on a second page is still one account, reconciled.
     - Two accounts that are clearly identified, each with its own header, number and an equal balance, are still imported separately.
3. **Currency subtotals.** When a consolidated statement's accounts are in different currencies (for example USD and CAD), the document-level total currently adds the USD and CAD amounts as one number. That number is meaningless, and it reaches the import review and the saved completeness.
   - **Rule:** when the accounts don't share one currency, the document reconciliation and the saved completeness carry **verified subtotals by currency**: `byCurrency: [{ currency, stated, extracted }]`. They carry no cross-currency `stated` or `extracted` sum.
     - **Complete import:** the saved completeness has no single stated/extracted pair or currency.
     - **Incomplete import:** it keeps the failing account's own figures, in that account's currency.
   - **Household total that can't be compared:** a total in one currency over accounts in several is not used as a check and doesn't stop attribution. A warning says so. Each account is still checked against its own total.
   - **Where the subtotals show:** the import review, the onboarding commit panel and Accounts & Assets' import line ("USD 3,454,135.00 and CAD 565,000.00, each matching its account's total").
   - **Reporting-currency household value:** it uses the existing conversion (`normalizeHoldings` → `valuationSummary`, with the workspace's FX rates). It is labelled with its currency, and a CAD account shows its own currency amount beside the converted value.

| Area | Note |
|---|---|
| Engine and ordering | N/A: no new calculation path. The household value is the existing `normalizeHoldings` → `valuationSummary`. Subtotals are sums within one currency of values the reader already extracted. |
| Desk and previews | N/A. |
| Store paths | **Affected (refusal only).** `applyStatementImport` and `saveStatementImport` refuse an Update that isn't exact to the cent, through `decisionProblem`, writing nothing. They also refuse a document whose declared accounts can't be attributed, through `attributionProblem`. Evidence: store tests with storage compared byte for byte. |
| Readiness | N/A: completeness status rules are unchanged. A mixed-currency import's saved completeness carries `byCurrency` in place of a cross-currency sum. |
| Copilot | N/A: the Copilot snapshot doesn't read the import totals. |
| Backups | **Affected (additive).** `ImportCompleteness.byCurrency` is persisted on the source document and added to the v11 backup schema as optional, so it survives export and restore. The extraction summary's reconciliation gains optional `byCurrency` and `statedInCents`. Older backups restore unchanged. A backup containing `byCurrency` is rejected by a build without this change, as with earlier additive v11 fields. No store version change and no migration: older saved documents simply lack the field. Evidence: export, restore and reload of a USD/CAD import. |
| Transitions | Unchanged. |
| Alternatives | N/A. |
| Money semantics | **Evidence**, fictional data, each its own test and failing on `bad7482` where it is a regression. <ul><li>Missing USD 2.00 sweep: Update refused with the USD 2.00 difference. The saved sweep survives Cancel and reload. An exact statement updates.</li><li>Declared two accounts with equal totals and a missing header: stopped in onboarding and the Import Center. A repeated page header stays one account. Two identified accounts with equal balances stay separate.</li><li>USD and CAD accounts with no comparable household total: subtotals by currency in the review and in saved completeness, through a reload and a backup. The household value is labelled and converted with the saved rates.</li></ul> |
| Privacy and authority | Fictional data only; no new service, key or provider; advisor authority unchanged. |

## Review of 46fa4f4: printed precision, uncompared household totals, explicit declarations

Written before the change, as its own commit. Three cases were reproduced on `46fa4f4` with fictional statements.

1. **Printed precision.** Whether a total is printed in cents is read from the end of its table cell. `USD 3,454,137.00` is recognized, but `3,454,137.00 USD` is not, because the cell ends in a currency code. That statement keeps the reader's rounding tolerance, so an Update with the rows USD 2.00 short (a missing sweep) is allowed and erases the saved sweep.
   - **Rule:** precision comes from the printed number itself: the cell's last numeric token, with two decimal digits after its separator. A currency code or symbol on either side, or a trailing mark, doesn't matter.
   - **Then:** `3,454,137.00 USD` and `USD 3,454,137.00` both set `statedInCents`, and Update is refused unless the rows match to the cent.
   - **Control:** `USD 3,454,137` and `3,454,137 USD` (whole dollars) keep the tolerance, so Update stays allowed.
2. **A household total in another currency.** Accounts all in USD with a printed household total in CAD: the document reconciliation stores the CAD figure as `netWorthStated` with `currency: "USD"`. The review then says the rows add up to "the total the statement states" in USD, and the saved completeness carries a CAD amount labelled USD.
   - **Rule:** a household total that can't be compared (its currency differs from the accounts', or the accounts are in several currencies) is never stored as the stated total. The document reconciliation and the saved completeness keep each figure in its own currency:
     - `stated`/`extracted` (and `currency`) are the **verified sum of the account totals**, in the accounts' one currency (or `byCurrency` when the accounts are in several);
     - `uncomparedHouseholdTotal: { amount, currency }` is the **printed household total**, in its own currency, marked as not compared.
   - **Display:** the import review, Accounts & Assets' import line and the saved record state both figures and say they couldn't be compared without the statement's exchange rate. The household valuation is unchanged: the existing conversion, labelled with its currency.
3. **Declared accounts.** Any phrase "N accounts" anywhere in the document counts as a declaration, so a valid single-account statement whose footer says "See our guide to consolidating two accounts" is stopped as unattributable.
   - **Rule:** only an explicit statement-level declaration counts, as a whole line:
     - "Consolidated statement: 2 accounts" (also "Statement: …", with "two");
     - "This statement covers/includes/holds/contains 2 accounts";
     - "Number of accounts: 2" / "Accounts in this statement: 2".
     A phrase inside a sentence does not count.
   - **Controls kept:**
     - a declared document with a missing header still stops, in onboarding and the Import Center;
     - an undeclared document whose totals each close a different group of rows still stops;
     - a repeated page header stays one account;
     - two identified accounts with equal balances stay separate.

| Area | Note |
|---|---|
| Engine and ordering | N/A: no new calculation path; the household value is still `normalizeHoldings` → `valuationSummary`. |
| Desk and previews | N/A. |
| Store paths | Unchanged rules. A suffix-currency cents statement is now refused by `decisionProblem` like a prefix one. A footer-only single-account statement now saves. Evidence: store tests with storage compared byte for byte. |
| Readiness | N/A: completeness status rules are unchanged. A document with an uncompared household total stores the verified account sum, not the household figure, as its stated total. |
| Copilot | N/A: the snapshot doesn't read import totals. |
| Backups | **Affected (additive).** `uncomparedHouseholdTotal` is optional on the extraction summary's reconciliation and on `ImportCompleteness` in the v11 schema; older backups restore unchanged; a build without the field rejects a backup carrying it, as with earlier additive v11 fields. No store version change. Evidence: export, restore and reload of a USD-accounts/CAD-household import. |
| Transitions | Unchanged. |
| Alternatives | N/A. |
| Money semantics | **Evidence**, fictional data, failing on `46fa4f4` where it is a regression: <ul><li>`3,454,137.00 USD` with rows USD 2.00 short: Update refused, saved sweep kept through the refusal and a reload. `USD 3,454,137.00` refused too. The whole-dollar forms still allow Update.</li><li>USD accounts with a CAD household total: USD account sum and CAD household total kept apart in the review and the saved record, through a reload and a backup restore.</li><li>A single-account statement with a "consolidating two accounts" footer saves through onboarding and the Import Center. The declared and ambiguous documents still stop.</li></ul> |
| Privacy and authority | Fictional data only; no new service, key or provider; advisor authority unchanged. |

## Review of ed50b74: a repeated total's printed precision

Written before the change, as its own commit. Reproduced on `ed50b74` with a fictional statement: the December sweep statement (rows USD 2.00 short) whose account total appears twice, once as `USD 3,454,137` and once as `USD 3,454,137.00`. `reconcileRows` takes precision only from the **last** occurrence. With the cents total last, `statedInCents` is set and Update is refused. With the pages reversed (cents first, whole dollars last), it isn't, so the reader's tolerance (USD 3.45) lets Update erase the saved USD 2.00 sweep. Same document content, opposite decision.

- **Rule:** when the same account total appears more than once **in the same currency and amount**, the total counts as printed in cents if **any** of those occurrences prints cents. Update then requires the rows to match it to the cent. The decision doesn't depend on page order.
- **Unchanged:**
  - totals of different amounts are still conflicting: the single-account reader still stops the document as unattributable ("states 2 different account totals"), and `reconcileRows` still reports a conflict;
  - a statement whose every occurrence is printed in whole dollars keeps the tolerance, and Update stays available;
  - a consolidated statement still requires exactly one total per account section, so it is not affected;
  - which occurrence supplies the stated amount and currency (the last), and every other reconciliation rule.
- **Not in this change:** occurrences of the same amount in different currencies, or with no currency printed, are not treated as the same currency. Their handling is as before.

| Area | Note |
|---|---|
| Engine and ordering | N/A: no new calculation path. Only how `statedInCents` is derived in `reconcileRows` changes. |
| Desk and previews | N/A. |
| Store paths | Unchanged rules. A repeated same-currency, same-amount total with any cents occurrence is now refused by `decisionProblem` in either page order. Evidence: `saveStatementImport` refuses, store and storage compared byte for byte, the saved sweep survives a reload. |
| Readiness | N/A: completeness rules unchanged. |
| Copilot | N/A. |
| Backups | N/A: `statedInCents` already exists; no schema or store version change. |
| Transitions | Unchanged. |
| Alternatives | N/A. |
| Money semantics | **Evidence**, fictional data, failing on `ed50b74` where it is a regression: the $2-short sweep statement with its total printed twice, whole dollars and cents, in both page orders: Update refused, sweep kept through the refusal and a reload. Controls: the fully reconciled statement with its total printed both ways updates in both orders; whole dollars only, in both orders, keeps the tolerance; the existing single-total controls are unchanged. |
| Privacy and authority | Fictional data only; no new service, key or provider; advisor authority unchanged. |

## Review of c692215: one order-independent rule for repeated account totals

Written before the change, as its own commit. Reproduced on `c692215` with the fictional $2-short sweep statement (rows USD 3,454,135.00), its account total printed twice, once per page:
- **`USD 3,454,137` and `CAD 3,454,137.00`.** The last total decides the currency. With CAD last, the total is "in a different currency from its holdings" and Update is refused with a generic reason ("states no total"). With USD last, the CAD copy is ignored, the reader's USD 3.45 tolerance applies, and Update can erase the saved USD 2.00 sweep.
- **`USD 3,454,137` and an unlabelled `3,454,137.00`.** A labelled account-total line whose amount carries no currency code or symbol isn't read as a total at all (`moneyAmounts` needs one). The cents copy is lost in **both** page orders, and Update can erase the sweep either way.

**Rule** (`parseStatementPdf.statedTotals` and `reconcileRows`; one decision, whatever the page order):
1. **Reading.** On a labelled account-total line (`ACCOUNT_TOTAL`), an amount printed without a currency (`3,454,137.00`, `3,454,137`) is read as a total with no currency. It keeps its printed precision. It counts only if it has a thousands separator or two decimals, so a bare count isn't mistaken for a total.
2. **Conflicting currencies.** If the account's totals explicitly name more than one currency, the total can't be checked. The reconciliation is `unavailable`, with `currencyProblem: { kind: "conflict", currencies }` (sorted). The review warns, naming the currencies and amounts. Update is refused: "its account total is printed in different currencies (CAD and USD), so its rows can't be checked against it".
3. **Unlabelled totals.** The account's currency is established from the explicitly named total currency and the holdings' currencies together, and must be exactly one. Then every total, labelled or not, is in that currency, and the total counts as printed in cents if any occurrence prints cents. So the $2-short statement is refused to the cent, in both orders.
4. **Currency not established.** If every total is unlabelled and the holdings don't establish one currency (several, or none), the total can't be checked. The reconciliation is `unavailable` with `currencyProblem: { kind: "unknown", holdingCurrencies }`, and Update is refused: "its account total doesn't state a currency and its holdings are in several currencies (CAD, USD), so its rows can't be checked against it".
5. **Unchanged:**
   - totals of different amounts still conflict, and the document stops before saving;
   - one explicitly named total currency that differs from the holdings' is still "in a different currency from its holdings" (unavailable), now whichever page it is on;
   - a statement printed entirely in whole dollars keeps the tolerance;
   - household totals (`HOUSEHOLD_TOTAL`, the consolidated path) and holdings-report portfolio totals keep their existing path;
   - consolidated statements still require exactly one account total per section.
6. **Also changed:** a statement whose only account total is unlabelled was previously "no stated total". It is now checked against that total, in the currency its holdings establish.

**Saved record.** The saved completeness of an `unavailable` total keeps its existing wording ("no stated total to check the import against"); the import review and the Update refusal name the currency problem. Changing the completeness reason would change the persisted `ImportCompleteness` contract and is left out of this change.

| Area | Note |
|---|---|
| Engine and ordering | N/A: no new calculation path; reading and reconciling the statement's own totals only. |
| Desk and previews | N/A. |
| Store paths | `decisionProblem` (through `planStatementImport` → `replacementBlockers`) refuses Update for both currency problems, in either page order. Evidence: `saveStatementImport` refused, store and storage byte for byte, the sweep after a reload. |
| Readiness | Completeness rules unchanged; an `unavailable` total is still "unknown" (no stated total). |
| Copilot | N/A. |
| Backups | **Affected (additive).** `currencyProblem` is optional on the extraction summary's reconciliation in the v11 schema; older backups restore unchanged; a build without the field rejects a backup carrying it, as with earlier additive v11 fields. No store version change. |
| Transitions | Unchanged. |
| Alternatives | N/A. |
| Money semantics | **Evidence**, fictional data, failing on `c692215` where it is a regression. In both page orders: <ul><li>USD/CAD totals: Update refused, naming CAD and USD.</li><li>USD/unlabelled cents totals: Update refused to the cent (USD 2.00 difference).</li><li>Unlabelled totals over USD and CAD holdings: Update refused, currency not established.</li></ul> For each refusal: saved workspace unchanged byte for byte and the sweep kept through a reload. Controls: the fully reconciled statement with a USD and an unlabelled total updates in both orders; whole dollars only, in both orders, keeps the tolerance; the earlier single- and repeated-total controls are unchanged. |
| Privacy and authority | Fictional data only; no new service, key or provider; advisor authority unchanged. |

## #140: explaining the total decisions (wording only)

Written before the change, as its own commit, from released `main` (`d9ec091`). The scope is how Stratovell explains decisions it already makes:
- what Add and Update allow;
- the cents rule for Update;
- what readiness requires;
- what is shared with Claude.

None of these change.

**At import review.** Reproduced on production with the fictional $2-short sweep statement (rows USD 3,509,998.00, statement total USD 3,510,000.00, printed in cents) over the saved November statement:
- the badge says **"Matches the statement's total."** in green, because the reader's per-row tolerance (USD 3.51) covers the USD 2.00;
- the account row says "accounted for within rounding (difference $2.00)", also in green;
- the Update option is disabled under a red box titled "this statement wasn't read completely", although every row was read;
- the commit line asks the advisor to "Choose whether to update it or add a separate account", although Update isn't available.

Change:
1. **One rule for "Matches the statement's total"**: only for an exact match, to the cent. When the rows are within the reader's rounding but not exact (`ReconciliationBadge`), the badge is neutral: "Within rounding of the statement's total", with the rows' total, the currency, the amount short or over, and the statement total.
   - Whole-dollar statements get the same neutral wording when they aren't exact. Their Update stays available, as now.
   - The account row says the same in the same words ("within rounding: USD 2.00 short"), not in green.
2. **Update blocked only by the cents rule** (`planStatementImport` → `replacementBlockers`, unchanged decision): the Update option carries one warning instead of the red "wasn't read completely" box. That warning gives:
   - the currency;
   - the amount short or over;
   - why: an update replaces saved positions, so it must match its statement total to the cent, and the saved positions are kept.

   The refusal text the store returns gives the same figures in the same words (`replacementBlockers`, shared).
3. **When every Update is unavailable and nothing is chosen**, the commit line no longer prompts "update it or add a separate account". It says Update isn't available for this statement and that Cancel keeps the saved account as it is.
   - The Add as a separate account option stays where it is, unchanged.
   - Other blockers (unreadable rows, a total mismatch, no total) keep their existing box.
   - A currency problem gets its own title ("its total can't be checked") instead of "wasn't read completely".

**After saving.** A saved statement whose account total couldn't be checked because of its currency (`Reconciliation.currencyProblem`, from #139) is recorded as completeness `unknown`, reason `no_stated_total`. Every consumer of `describeImportIssue` then says "no stated total to check the import against", which is untrue: the statement states a total.

Change:
- `completenessOf` copies the reconciliation's `currencyProblem` onto the stored `ImportCompleteness` (optional, additive).
- `importIssues` carries it on the `no_stated_total` issue.
- `describeImportIssue` explains it once, in words shared with the Update refusal (one helper):
  - `<file>: its account total is printed in different currencies (CAD and USD), so the import can't be checked against it`;
  - `<file>: its account total doesn't state a currency and its holdings are in several currencies (CAD, USD), so the import can't be checked against it`.
- The issue kind, the `unknown` status and readiness are unchanged: it still blocks "Imported documents fully accounted for".
- **Older records** (no `currencyProblem` on the stored completeness, including statements saved by #139 since its release this morning) keep the existing line. Nothing is re-derived from the extraction at read time. So `forReadiness`, approved versions' frozen inputs, their fingerprints and the Copilot input revision are unchanged for every record already saved.

| Area | Note |
|---|---|
| Engine and ordering | N/A: no calculation changes. `replacementBlockers` keeps its decision; only its sentence for the cents rule is reworded. |
| Desk and previews | **Affected (wording):** `recommendationPreview` quotes `describeImportIssue`, so it names the currencies. Evidence: unit test. |
| Store paths | **Affected (wording):** `saveStatementImport` refuses as before. Its refusal (`decisionProblem` → `replacementBlockers`) uses the new sentence, with the same figures. Evidence: the round-5/6 save-path regressions are updated to the new sentence. Still refused, storage byte for byte, the sweep kept through a reload. |
| Readiness | **Affected (wording):** `complianceEngine` details, the PDF preview, the builder and the final-PDF route all describe issues through `describeImportIssue` on the `forReadiness` projection, which carries the stored `currencyProblem`. Pass or fail is unchanged. Evidence: the readiness detail names the currencies for a saved conflict and for an unknown currency, and a record without the field keeps the existing line. |
| Copilot | **Affected (additive):** `import_issues` and the paused-sizing message use the shared description. The connector's allow-list (`DOC_COMPLETENESS_KEYS`) adds `currencyProblem`, which holds currency codes only, like the `otherCurrencies` it already shares. The file name stays replaced by "Statement N", and no amounts are added. Demo mode needs no key. Evidence: connector test. |
| Backups | **Affected (additive):** v11 `importCompleteness` accepts optional `currencyProblem`. Older backups restore unchanged, and the store version is unchanged. As with earlier additive v11 fields, a build without the field rejects a backup carrying it. Evidence: export → restore → reload keeps both explanations. |
| Transitions | N/A: no references change. |
| Alternatives | N/A. |
| Money semantics | **Evidence**, fictional data (existing fixtures):<ul><li>The USD 2.00 shortfall: the same figures and words in the badge, the account row, the Update warning and the store refusal, in both page orders. Update is still blocked.</li><li>An exact match: "Matches the statement's total", and Update succeeds.</li><li>Whole dollars only: Update stays available, as now.</li></ul> |
| Privacy and authority | Fictional data only; no new service, key or provider. The Claude projection keeps its allow-list and masking; advisor authority is unchanged. |

Browser evidence (preview, desktop and phone) covers the two advisor-facing screens: the import review of the $2-short statement, and a saved currency explanation in "Still open" and readiness before and after a reload.

### #141 review: statements saved by #139, and the within-tolerance badge

Written before the change, from `6e4985e`.

**1. Statements already saved by released #139.** Their stored completeness is `unknown` / `no_stated_total` without `currencyProblem`. The previous note left them on the generic "no stated total" line, which is untrue: the statement states a total. The reason is already saved with them: #139 stores the extraction's `reconciliation.currencyProblem` in the workspace and in v11 backups.

Change:
- `recordedCompleteness` reads it at read time. When the stored completeness is `unknown` / `no_stated_total` and has no `currencyProblem`, it takes the reason from the applicable saved reconciliation:
  - a single-account statement: the document's reconciliation;
  - a consolidated statement whose accounts are still saved with it: the first account whose total was unavailable (the account `completenessOf` reported as unknown);
  - only when that reconciliation's status is `unavailable`.
- Only the explanation is added. The stored record is never rewritten. Its status, reason and figures, including what the advisor's import review entered or left out, come from storage unchanged. Pass or fail is unchanged.
- When neither the stored completeness nor the saved reconciliation has a currency reason (a genuine no-total statement, or a consolidated statement restored from a backup, which keeps only the document's reconciliation), the existing generic line stays.
- Consumers: `importIssues` and `forReadiness` both go through `recordedCompleteness`. So the explanation reaches:
  - readiness, in the browser and on the projection the final-PDF route receives;
  - Accounts & Assets;
  - the Copilot snapshot;
  - the privacy-filtered connector share, which now reads `recordedCompleteness` itself rather than the raw stored field. The allow-list and masking are unchanged: currency codes only, file names stay "Statement N".
- **Approved versions** froze `forReadiness` without the field. `snapshotStatus` compares a frozen document without `currencyProblem` without it, as it already does for markers added after approval (`clientBrief`, `accountWording`, …). So a version approved under #139 doesn't report "imports changed". Final issuance still evaluates its frozen inputs.
- **Copilot input revision:** for a workspace holding such a record, the revision changes once, because the snapshot now carries the explanation. An earlier Stratovell AI answer, or a Claude share made from it, reads as made before a change and is asked again or re-shared. This is accepted: what Claude sees has changed.
- The test that expected the reason to disappear for an older record is replaced. A record in #139's shape (no `currencyProblem` on the completeness, the reason on its reconciliation) is explained through readiness, the Copilot snapshot and the connector share, after a reload and after a backup restore without reimporting. A record with neither keeps the generic line.

**2. The within-tolerance badge.** For an account total, the reader's tolerance is relative (the larger of USD 1 and one millionth of the total: USD 3.51 on USD 3,510,000). It isn't per-row rounding, so the badge's "within per-row rounding (USD 3.51 for 2 rows rounded to the cent)" was wrong.

Change:
- The badge says only what is observed: "**Not an exact match.** 2 rows add up to USD 3,509,998.00, USD 2.00 short of the statement total of USD 3,510,000.00."
- The account row says "USD 2.00 short of the statement total".
- The Update warning no longer says "within rounding". Adding is allowed, but an update replaces saved positions, so it must match to the cent.
- Unchanged: the exact-match control ("Matches the statement's total"), the whole-dollar control (Update available) and `replacementBlockers`' decision.
- **Readiness advice** (`imports_complete` hint) is made accurate for every reason the gate can fail:
  - the rows don't reach the total;
  - rows couldn't be read;
  - entered values can't be added to it;
  - the total itself can't be used (none was found, or its currency is conflicting or not stated).

| Area | Note |
|---|---|
| Engine and ordering | N/A: no calculation or tolerance changes. |
| Desk and previews | **Affected (wording):** `recommendationPreview` quotes the explanation for #139 records too. |
| Store paths | N/A: nothing written. The read-time explanation never changes stored completeness. The Update refusal keeps its decision; the wording is shared. |
| Readiness | **Affected (wording):** detail and hint. Pass or fail is unchanged. Approved versions are compared without the new field when they froze none. |
| Copilot | **Affected (additive):** the snapshot and connector share carry the explanation for #139 records. The input revision changes once for those workspaces (see above). No key, provider or model change. |
| Backups | N/A: the schema is unchanged. Restore keeps the stored completeness and the reconciliation; the explanation is read from them. |
| Transitions | N/A. |
| Alternatives | N/A. |
| Money semantics | **Evidence:** the $2 shortfall still blocks Update with the corrected badge; exact and whole-dollar controls unchanged. |
| Privacy and authority | Fictional data only. A fictional backup in #139's shape is restored in the browser; no reimport. |
