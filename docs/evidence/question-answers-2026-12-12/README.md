# Task 6 acceptance: Claude's questions answered on the proposal screen

The fictional Okafor household (the synthetic joint brokerage statement from `statement-first-onboarding-2026-12-08`), from onboarding through three questions and a returned proposal, on one share in one conversation.

- **Build:** a local production build (`next build` and `next start`) of `claude/question-answers`, on an isolated origin (`connector.localhost:3976`). It was not run on the owner's Gateway.
- **Connector:** the real connector, its OAuth consent and MCP routes, with `COPILOT_LIVE_PROVIDER=fake`. The labelled MCP test client ("Fictional MCP test client") stands in for Claude. Its questions and its proposal are scripted. No model, real Claude call or paid call is involved.
- **Database:** a disposable PostgreSQL 16 database for each device (`stratovell_accept_t6_desktop`, `stratovell_accept_t6_mobile`), migrated with `../sharing-experience-2026-12-12/migrate.mts` (0001 to 0003). Each ends with one share at update 5. Not production.
- **Devices:** desktop 1440×900, and mobile using Playwright's iPhone 13 profile.
- **Result:** 31 of 31 checks pass on desktop and 31 of 31 on mobile (`desktop/d-results.json`, `mobile/m-results.json`, logs beside them).

## The journey and the nine scenarios

| Step | Scenario | Screens |
|---|---|---|
| Question 1, about update 1: will the Okafors withdraw money, how much, in which currency, when? (`fields: ["liquidity"]`) | **A.** The advisor enters 150,000 and Within 1 year; the missing currency is required beside the answer and Share stays off until USD is chosen in place. | `01-q1-asked`, `02-a-currency-required` |
| | **E.** The first share never reaches the server: "Not shared yet" with Retry, nothing saved. Retry saves update 2 once. The card then reads Answer shared, and Claude retrieved update 2, with Continue in Claude. | `03-e-share-failed`, `04-q1-answer-retrieved` |
| Question 2, about update 2, in the same conversation (`fields: ["securitiesToRetain", "account_tax_treatment"]`) | **G.** It replaces the answered question on the same page. | `05-q2-asked` |
| | **B.** A known fact: "On record now: None", Reviewed, nothing to re-enter (sharing it is the confirmation). An unreviewed answer shows Confirm (below). | `05-q2-asked` |
| | **C.** The account's tax treatment is recorded as Unknown, explicitly. | `06-bc-confirmed-and-unknown` |
| | **F.** While update 3 is sending, another tab changes the positions to keep to Apple Inc. Update 3 holds the authorized answer (None). The card reads Changed since sharing: "Claude received: None", "Changed since, not shared: Apple Inc.", with Confirm for the unreviewed change and one action, Share the change with Claude, which saves update 4. Claude's copy names the position by its share label ("Holding 1"), never by name. | `07-f-sending`, `08-f-changed-since-sharing`, `09-f-change-shared` |
| The test client proposes for update 4 | **H.** The returned proposal replaces the answered question: no question card, "Returned for update 4." | `10-h-proposal-replaces-question` |
| A later change shared as update 5 from the share control, then question 3 (`fields: ["cost_basis"]`) about "Holdings 2 and 99" | **I.** The first draft lookup fails (503): the page keeps what it shows and offers Check again, with no "Sharing stopped". Check again loads the question. | `11-i-draft-lookup-failed` |
| | **D.** Holding 99 isn't in the share, so the card offers nothing to edit or share and asks the advisor to ask Claude which it means. | `12-d-unclear-holding` |

Screens are prefixed `d-` (desktop) and `m-` (mobile); `13-final-full` is the full page at the end.

The browser run does not cover a stale response replacing a newer one, previously added actions, or historical approved versions. `tests/questionJourney.test.ts` covers them, on PGlite and on PostgreSQL. In that test, the same share returns a question at revision 1, receives the answer at revision 2 and returns a proposal at revision 2. The revision-1 body, arriving late, is ignored; recommendations and approved snapshots are unchanged.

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

These are listed as follow-ups in `docs/roadmap/QUESTION_ANSWERS.md`:

- While the draft can't be loaded (`11-i-draft-lookup-failed`), the share control reads "Proposal returned for update 5" although a question came back. The owner list doesn't say which kind of decision it was.
- After a reload, a changed answer no longer lists what Claude received.
