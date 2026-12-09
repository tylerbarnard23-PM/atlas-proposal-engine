# Statement-first onboarding: acceptance run, 8 December 2026

Design and impact note: [STATEMENT_FIRST_ONBOARDING.md](../../roadmap/STATEMENT_FIRST_ONBOARDING.md).

**Where:** the branch preview of `e974f04` (Vercel deployment `dpl_4aYyR9y7p44pLfRu7vLzHze57thN`, same renderer as production), rebased on released main (`b421c1b`, #138), in fresh Chromium profiles with no saved workspace. Both scripts also passed against a local `next start` build ([results-local.txt](results-local.txt), [results-safeguards-local.txt](results-safeguards-local.txt)).

**Results on the preview:**
- Journeys A–D: [results.txt](results.txt), 51 of 51 checks passed. Script: [onb-accept.cjs](onb-accept.cjs).
- Import safeguards E–H (the review of 95a80e2): [results-safeguards.txt](results-safeguards.txt), 37 of 37 checks passed. Script: [onb-safeguards.cjs](onb-safeguards.cjs).

Both scripts run as `node <script> <pdfDir> <outDir> <origin>`; `SHARE=<link>` first opens a Vercel share link.

**Statements (fictional, generated from `tests/fixtures/syntheticStatementPdf.ts`):** [statements/](statements/)

| File | Account | Number | As of | Total |
|---|---|---|---|---|
| okafor-joint-brokerage-2026-11-30.pdf | Okafor Joint Brokerage (fictional) | XXXX-4417 | Nov 30, 2026 | $3,454,135.00 |
| okafor-rollover-ira-2026-11-30.pdf | Daniel Okafor Rollover IRA (fictional) | XXXX-8823 | Nov 30, 2026 | $565,000.00 |
| okafor-joint-brokerage-2026-12-05.pdf (the overlap) | Okafor Joint Brokerage (fictional) | XXXX-4417 | Dec 5, 2026 | $3,488,650.00 |
| okafor-consolidated-2026-11-30.pdf (2 pages) | the brokerage (page 1) and the IRA (page 2), each with its own header and total | XXXX-4417, XXXX-8823 | Nov 30, 2026 | household $4,019,135.00 |
| okafor-consolidated-unattributed-2026-11-30.pdf | the same, without the IRA's account lines | XXXX-4417 only | Nov 30, 2026 | two account totals |
| okafor-two-fund-2026-11-30.pdf | Okafor Two-Fund Account (fictional): Alpha $300,000, Beta $200,000 | XXXX-5150 | Nov 30, 2026 | $500,000.00 |
| okafor-two-fund-beta-unreadable-2026-12-05.pdf | the same account; Beta's value can't be read | XXXX-5150 | Dec 5, 2026 | $515,000.00 |
| okafor-two-fund-2026-12-05.pdf | the same account, complete: Alpha $310,000, Beta $205,000 | XXXX-5150 | Dec 5, 2026 | $515,000.00 |

## Journey A: new advisor, desktop (1360×900) and phone (iPhone 13)

Only page actions are clicked; the sidebar is never used.

1. Landing page: **Upload client statements** (primary), Enter holdings manually, Try a fictional sample. [01](01-landing-new.png) · [phone](phone-01-landing-new.png)
2. Upload opens a blank engagement on `/onboarding`. The household is named Okafor Household. The brokerage statement is reconciled against its own total in the existing import review. Before anything is saved, the page shows the destination household and "Will be added as a new account". [02](02-brokerage-review.png) · [phone](phone-02-brokerage-review.png)
3. After Add: **Add another statement** and **Continue to client goals**. [03](03-after-first.png) · [phone](phone-03-after-first.png)
4. The IRA statement (a different account number) is added. The brokerage is kept: 2 accounts, 12 holdings, **$4,019,135.00**. After a reload the total is unchanged. [04](04-after-reload.png) · [phone](phone-04-after-reload.png)
5. The Dec 5 brokerage statement overlaps. The page shows the overlap and its reasons (same account number, same name, 8 of 8 positions) and says that adding both would count them twice. **Add is disabled until a choice is made.** Cancel leaves 2 accounts, 12 holdings and $4,019,135.00. Update replaces the brokerage's holdings: 2 accounts, 12 holdings, **$4,053,650.00**, never $7,507,785.00, and the same after a reload. [05](05-overlap.png) · [06](06-after-update.png) · [phone](phone-05-overlap.png) · [phone](phone-06-after-update.png)
6. Client goals: the accounts and values are carried forward. A goal, a liquidity need ($150,000) and a restriction are recorded, then all 10 answers are reviewed. **Prepare proposal with Claude** is the next action. [07](07-goals.png) · [phone](phone-07-goals.png)
7. Stratovell AI opens with the Okafor household. No request other than a GET is sent on arrival. **This reaches the Claude page; it does not exercise live consent.** The preview runs the public scripted demo ("Claude isn't connected here"), so there is nothing to consent to and nothing can be shared. A live consent run needs hosted Claude, which needs the owner's approval. The consent step itself is unchanged by this PR. [08](08-stratovell-ai.png) · [phone](phone-08-stratovell-ai.png)

## Journeys B–D

- **Returning advisor:** the landing page offers **Resume Okafor Household** (primary), then Upload client statements and Try a fictional sample. Resume opens the engagement. [09](09-landing-returning.png)
- **Sample isolation:** the sample opens under its own key, and the landing page then offers Return to Okafor Household. After leaving the sample the household is intact: $4,053,650.00, 2 accounts. [10](10-sample.png)
- **Manual entry:** from a fresh profile, Enter holdings manually opens Accounts & Assets on a blank engagement (not the sample). The blank dashboard shows Upload client statements as the primary action, then manual entry and the sample. [11](11-manual-entry.png) · [12](12-blank-engagement-dashboard.png)

## Import safeguards E–H, desktop and phone

- **E. Consolidated statement.** Each account is reconciled against its own statement total: $3,454,135.00 and $565,000.00, "accounted for". Before anything is saved, the page shows two new accounts, •••• 4417 (8 holdings) and •••• 8823 (4 holdings). After Add, and again after a reload, there are two accounts with their own IDs, 8 and 4 holdings, and **$4,019,135.00**. [21](21-consolidated-review.png) · [22](22-consolidated-added.png) · [phone](phone-21-consolidated-review.png)
- **F. Rows that can't be attributed.** The review shows only the stop: "…can't be attributed to them reliably (it states 2 different account totals but names only one account). Nothing was added: supply one account statement at a time." There are no rows to edit and no Add action, and nothing is saved. The Import Center stops the same document the same way. [23](23-unattributed-stopped.png) · [27](27-import-center-unattributed.png) · [phone](phone-23-unattributed-stopped.png)
- **G. Protecting a saved Beta holding.** With Beta unreadable, Update is disabled and the page lists what needs attention: the rows add up to USD 310,000.00 against a USD 515,000.00 total, and one row (Beta) couldn't be read. Saved positions are kept. After Cancel the saved workspace is byte-for-byte unchanged. After a reload Beta is still $200,000.00. A complete, reconciled statement then updates the account: Beta $205,000.00, total $515,000.00. [24](24-update-blocked.png) · [phone](phone-24-update-blocked.png)
- **H. A refused save.** The browser refuses the write (a quota error injected in the page). The page explains, shows no success, and keeps the statement on screen with Add enabled. The saved workspace is unchanged. Add again saves; after a reload there are two accounts and $4,019,135.00. [25](25-save-refused.png) · [26](26-retry-saved.png) · [phone](phone-25-save-refused.png)
- The other-tab case (another tab's save wins) is covered by `tests/statementImportSafeguards.test.ts`, not by the browser run.

Screenshots were reduced to 256-colour PNGs to keep the repository small.
