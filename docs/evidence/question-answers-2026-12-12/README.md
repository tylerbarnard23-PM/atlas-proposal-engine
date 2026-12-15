# Task 6 acceptance: Claude's questions answered on the proposal screen

The fictional Okafor household (the synthetic joint brokerage statement from `statement-first-onboarding-2026-12-08`), from onboarding through three questions and a returned proposal, on one share in one conversation. Rerun after the corrections to the review of 47512c3.

- **Build:** a local production build (`next build` and `next start`) of `claude/question-answers`, on an isolated origin (`connector.localhost:3976`). It was not run on the owner's Gateway.
- **Connector:** the real connector, its OAuth consent and MCP routes, with `COPILOT_LIVE_PROVIDER=fake`. The labelled MCP test client ("Fictional MCP test client") stands in for Claude. Its questions and its proposal are scripted. No model, real Claude call or paid call is involved.
- **Database:** a fresh disposable PostgreSQL 16 database for each device (`stratovell_accept_t6_desktop`, `stratovell_accept_t6_mobile`), migrated with `../sharing-experience-2026-12-12/migrate.mts` (0001 to 0003). Each ends with one share at update 6. Not production.
- **Devices:** desktop 1440×900, and mobile using Playwright's iPhone 13 profile.
- **Result:** 36 of 36 checks pass on desktop and 36 of 36 on mobile (`desktop/d-results.json`, `mobile/m-results.json`, logs beside them).
- **Before:** the run on 47512c3 (31 of 31 on each device, under its own checks) is kept in `before-47512c3-desktop/` and `before-47512c3-mobile/`.

## The journey

| Step | Scenario | Screens |
|---|---|---|
| Question 1, about update 1: will the Okafors withdraw money, how much, in which currency, when? (`fields: ["liquidity"]`) | The question is on the proposal screen with what it decides. | `01-q1-asked` |
| | **K.** In another tab, the share control reads "Question returned for update 1" with "Answer the question", never "Proposal returned". | `02-k-question-returned` |
| | **A.** The advisor enters 150,000 and Within 1 year; the missing currency is required beside the answer and Share stays off until USD is chosen in place. | `03-a-currency-required` |
| | **E.** The first share never reaches the server: "Not shared yet" with Retry, nothing saved. After a reload the waiting copy is still there with Retry. Retry saves update 2 once. The card reads Answer shared, with "Your answer: USD 150,000" read from update 2's receipt, then Claude retrieved update 2, with Continue in Claude. | `04-e-share-failed`, `05-e-after-reload-retry`, `06-q1-answer-retrieved` |
| | After a reload, the answered question isn't shown again (saving the update replaced it on the server): the share control and the standard next step, ask Claude to continue. | `07-e-after-share-reload` |
| Question 2, about update 2 (`fields: ["securitiesToRetain", "account_tax_treatment"]`) | **G.** It replaces the answered question. **B.** A known fact: "On record now: None", Reviewed, nothing to re-enter. **C.** The account's tax treatment is recorded as Unknown, explicitly. | `08-q2-asked`, `09-bc-confirmed-and-unknown` |
| | **F.** While update 3 is sending, another tab changes the positions to keep to Apple Inc. Update 3 holds the authorized answer (None). The card reads Changed since sharing: "Claude received: None" from update 3's receipt, the change "Not included yet" (it isn't reviewed, so Claude wouldn't receive it), with Confirm and one action, Share the change with Claude, which saves update 4. Claude's copy names the position by its share label ("Holding 1"); the card maps it back to Apple Inc. through the masked holding ID. | `10-f-sending`, `11-f-changed-since-sharing`, `12-f-change-shared` |
| | **J.** The advisor's second browser (same workspace and sign-in, none of this browser's receipts) changes the time horizon and shares update 5. This browser can't know what update 5 contained, so the card reads "Can't confirm it was shared" and offers Share; it doesn't show Answer shared. | `13-j-update-from-another-browser` |
| The test client proposes for update 5 | **H.** The returned proposal replaces the question: "Returned for update 5." | `14-h-proposal-replaces-question` |
| A later change shared as update 6 from the share control, then question 3 (`fields: ["cost_basis"]`) about "Holdings 2 and 99" | **I.** The first draft lookup fails (503): the page keeps what it shows and offers Check again, with no "Sharing stopped". Check again loads the question. **D.** Holding 99 isn't in the share, so the card offers nothing to edit or share. | `15-i-draft-lookup-failed`, `16-d-unclear-holding` |

Screens are prefixed `d-` (desktop) and `m-` (mobile); `17-final-full` is the full page at the end.

`tests/questionJourney.test.ts` and `tests/questionReceipt.test.ts` cover what the browser run doesn't: an unreviewed non-material answer (Share stays off), an unrelated update in the same browser ("Update N didn't answer this question"), a lost acknowledgement and its retry (the duplicate's receipt carries the saved hash), another tab's update, a stale response replacing a newer one, previously added actions and historical approved versions, on PGlite and on PostgreSQL.

## Reproduce

```bash
npx tsx docs/evidence/sharing-experience-2026-12-12/migrate.mts postgres://USER@127.0.0.1:PORT/DBNAME
```

```bash
COPILOT_MODE=hosted COPILOT_LIVE_PROVIDER=fake STRATOVELL_DEV_SIGNIN=1 STRATOVELL_CONNECTOR=1 STRATOVELL_PUBLIC_ORIGIN=http://connector.localhost:3976 DATABASE_URL=postgres://USER@127.0.0.1:PORT/DBNAME STRATOVELL_CREDENTIAL_KEYS=k1:$(openssl rand -base64 32) npx next start -p 3976
```

```bash
node docs/evidence/question-answers-2026-12-12/run.cjs docs/evidence/question-answers-2026-12-12/desktop desktop
```

Run one device per server and database. Stop the server before starting the next one.

## Known gaps

- After a reload, an answered question isn't shown again: saving an update clears Claude's returned draft on the server (unchanged since Task 4). The page shows the share's status and the next step instead.
- Receipts live in this browser's storage (the last 5 per share). Another browser, or cleared storage, reads "Can't confirm it was shared" rather than guessing.
