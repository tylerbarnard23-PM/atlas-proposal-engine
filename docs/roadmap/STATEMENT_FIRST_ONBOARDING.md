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
