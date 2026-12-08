# Statement-first onboarding: acceptance run, 8 December 2026

Design and impact note: [STATEMENT_FIRST_ONBOARDING.md](../../roadmap/STATEMENT_FIRST_ONBOARDING.md).

**Where:** the branch preview of `d224d67` (Vercel, same renderer as production), in a fresh Chromium profile with no saved workspace. The same script also passed against a local `next start` build ([results-local.txt](results-local.txt)).

**Result:** [results.txt](results.txt): 51 of 51 checks passed. Script: [onb-accept.cjs](onb-accept.cjs) (`node onb-accept.cjs <pdfDir> <outDir> <origin>`; `SHARE=<link>` first opens a Vercel share link).

**Statements (fictional, generated from `tests/fixtures/syntheticStatementPdf.ts`):** [statements/](statements/)

| File | Account | Number | As of | Total |
|---|---|---|---|---|
| okafor-joint-brokerage-2026-11-30.pdf | Okafor Joint Brokerage (fictional) | XXXX-4417 | Nov 30, 2026 | $3,454,135.00 |
| okafor-rollover-ira-2026-11-30.pdf | Daniel Okafor Rollover IRA (fictional) | XXXX-8823 | Nov 30, 2026 | $565,000.00 |
| okafor-joint-brokerage-2026-12-05.pdf (the overlap) | Okafor Joint Brokerage (fictional) | XXXX-4417 | Dec 5, 2026 | $3,488,650.00 |

## Journey A: new advisor, desktop (1360×900) and phone (iPhone 13)

Only page actions are clicked; the sidebar is never used.

1. Landing page: **Upload client statements** (primary), Enter holdings manually, Try a fictional sample. [01](01-landing-new.png) · [phone](phone-01-landing-new.png)
2. Upload opens a blank engagement on `/onboarding`. The household is named Okafor Household. The brokerage statement is reconciled against its own total in the existing import review. Before anything is saved, the page shows the destination household and "Will be added as a new account". [02](02-brokerage-review.png) · [phone](phone-02-brokerage-review.png)
3. After Add: **Add another statement** and **Continue to client goals**. [03](03-after-first.png) · [phone](phone-03-after-first.png)
4. The IRA statement (a different account number) is added. The brokerage is kept: 2 accounts, 12 holdings, **$4,019,135.00**. After a reload the total is unchanged. [04](04-after-reload.png) · [phone](phone-04-after-reload.png)
5. The Dec 5 brokerage statement overlaps. The page shows the overlap and its reasons (same account number, same name, 8 of 8 positions) and says that adding both would count them twice. **Add is disabled until a choice is made.** Cancel leaves 2 accounts, 12 holdings and $4,019,135.00. Update replaces the brokerage's holdings: 2 accounts, 12 holdings, **$4,053,650.00**, never $7,507,785.00, and the same after a reload. [05](05-overlap.png) · [06](06-after-update.png) · [phone](phone-05-overlap.png) · [phone](phone-06-after-update.png)
6. Client goals: the accounts and values are carried forward. A goal, a liquidity need ($150,000) and a restriction are recorded, then all 10 answers are reviewed. **Prepare proposal with Claude** is the next action. [07](07-goals.png) · [phone](phone-07-goals.png)
7. Stratovell AI opens with the Okafor household. No request other than a GET is sent on arrival. The preview runs the public scripted demo ("Claude isn't connected here"), so nothing can be shared. Sharing reviewed facts still needs the advisor's consent on this page; this change does not alter that step. [08](08-stratovell-ai.png) · [phone](phone-08-stratovell-ai.png)

## Journeys B–D

- **Returning advisor:** the landing page offers **Resume Okafor Household** (primary), then Upload client statements and Try a fictional sample. Resume opens the engagement. [09](09-landing-returning.png)
- **Sample isolation:** the sample opens under its own key, and the landing page then offers Return to Okafor Household. After leaving the sample the household is intact: $4,053,650.00, 2 accounts. [10](10-sample.png)
- **Manual entry:** from a fresh profile, Enter holdings manually opens Accounts & Assets on a blank engagement (not the sample). The blank dashboard shows Upload client statements as the primary action, then manual entry and the sample. [11](11-manual-entry.png) · [12](12-blank-engagement-dashboard.png)

Screenshots were reduced to 256-colour PNGs to keep the repository small.
