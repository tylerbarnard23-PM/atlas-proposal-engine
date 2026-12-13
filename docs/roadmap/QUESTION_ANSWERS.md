# Claude's questions answered on the proposal screen (redesign Task 6)

Impact note, written before any code. Stacked on #145 at `91b9bd9` (Task 5 and the strict server contract, both accepted by Codex). It follows the approved revision 3 prototype (`QuestionCard`, `AnsweredCard` and `questionState` in #142).

## Why
When Claude needs one more fact, the advisor should see the question where they are working, and be able to answer or confirm it in the field Stratovell already uses for that fact. They should then review what Claude will receive, authorize the update and see its confirmed status, all in one place, entering nothing twice.

Today the answer card covers only tax treatment and cost basis. Withdrawal, retain and objectives questions send the advisor to Client objectives. Sharing the answer means going to a second control, and Codex found two integration faults:
- **A new proposal on the same share is ignored.** The page keeps whatever result came from a share for as long as the share ID matches (`shareResultStep`). A question returned at update 1 therefore stays on screen after Claude returns a proposal for update 2.
- **A failed draft request reads as "share ended".** `openShare` returns null both when the server says the share ended and when the request fails, and the page then clears the draft and shows "gone".

## What changes

**1. A returned draft is identified by its revision** (`src/components/connector/shareState.ts`)
- `draftKeyOf(shareId, opened)` gives `share:<id>@<revision>` for a draft tied to an update, or `share:<id>@historical` for one returned before tracking.
- `shareResultStep` compares the key of the result on the page with the incoming one, not the share ID.

| Incoming result | What the page does |
|---|---|
| Newer revision (or the first one seen) | **show**: it replaces the unadded result |
| Same key | **keep**: the advisor's add state stays |
| Lower revision than the one shown | **ignore**: a slow answer to an earlier lookup |
| No draft, after a question was shown | **keep as answered**: the card stays, showing the answer's status |
| No draft, after a proposal was shown | **clear**: as today, an unadded proposal for an older update isn't current |

- Each lookup carries a sequence number, and an answer to an older lookup is ignored (the same rule as `listingAfter`).
- Replacing the page's result never touches the workspace. Actions already added stay in the working draft, and approved versions and issued PDFs are unchanged. A test covers this.
- #126's reference safeguards (`unmaskShareResult`, share-scoped labels, ambiguous and unresolved references) apply to every new draft as before.

**2. A failed draft request is not an ended share** (`src/components/connector/useConnector.ts`)
- `openShare` now returns `{ kind: "ok", share } | { kind: "ended" } | { kind: "failed" }`. Only the server's `404 share_ended` is `ended`.
- On `failed`, the page keeps what it shows and reads "Unable to load the returned draft. That doesn't mean sharing stopped." with **Check again**. The next successful lookup recovers.

**3. The question card writes the canonical field** (`src/components/engagement/QuestionCard.tsx`, replacing `QuestionAnswers.tsx`)
- **Which fields a question asks about.** `questionFields(question)` returns the fields named in an optional `question.fields` on `propose_allocation`, when Claude names them.
  - The enum is the existing discovery question IDs, plus `account_tax_treatment` and `cost_basis`.
  - Otherwise it reads the text, with the existing `questionFactKinds` and a keyword map onto discovery questions (withdrawal → `liquidity`, keep or retain → `securitiesToRetain`, restrict or exclude → `restrictedInvestments`, objective or goal → `objectives`, and so on).
  - Unmatched questions fall back to a link to Client objectives, as today.
- **Fields on the card.** Each field the question needs gets the editor the rest of Stratovell uses. An answer on record that hasn't been reviewed shows "On record now" with **Confirm**. A reviewed answer is not summarized again above its own field, which already shows its value and review badge (as built: the summary line had repeated the editor and read "Reviewed" beside a missing currency). The investments-to-retain picker, which has no badge, always shows its summary. Sharing a reviewed answer is the confirmation, as in the prototype.

| Topic | Editor reused |
|---|---|
| Withdrawal amount, currency and timing | The questionnaire's `MoneyNeed`, exported |
| Account tax treatment, with Unknown | #126's tax treatment row |
| Holding cost basis, with Unknown | #126's cost basis row |
| Investments to retain | A picker over the in-scope holdings, writing `securitiesToRetain` |
| Objectives, restrictions and other constraints | The questionnaire's `Objectives`, `ListQuestion` and `OtherConstraints`, exported |

  Unknown is offered only where the field already permits it: tax treatment and cost basis.
- **Answering records the review too.** An answer typed on the card is the advisor's own reviewed answer: one new store action, `answerReviewed(question, value)`, calls `recordAnswer` then `recordReview([question])`, so the share carries it.
  - Confirming a recorded fact records the review only.
  - There is no separate store of answers, and nothing is inferred.
- **Inline validation.** The card shows the required pre-share checks (`shareChecks`) that touch its fields, beside them. Share stays disabled until they are resolved; for example, a missing withdrawal currency.
- **Ambiguous references.** If the question names an account or holding that can't be resolved, the card names it and offers nothing to edit or share. Claude must say which it means, as today.

**4. One answer-and-share workflow** (`src/components/connector/useShareAction.ts`, extracted from `ShareStatus.tsx`)
- `ShareStatus`'s consent, submit, retry and status logic moves into one hook, `useShareAction(view, …)`, used by both the share control and the question card.
- The card does not add a second sharing path:
  - it uses the same exact-copy consent, outbox, `submitShare` and `retryShare`;
  - it uses #145's mandatory `base_revision` and `idempotency_key`.
- The card's action, in order:
  1. Fields, then "What Claude will receive" on demand.
  2. The consent tick, "I've checked the answer and what Claude will receive".
  3. **Share answer with Claude**.
  Confirming an unchanged fact still shares an update, so Claude reads a new revision.

**Card states**, from `questionCardState()`, with one primary action each:

| State | When | What the card shows |
|---|---|---|
| `open` | The server's revision is not after the one Claude asked about | Additional information required |
| `sending` | This tab's authorized copy is being sent | Sending your answer as update N |
| `failed` | This tab's copy is waiting | Your answer is saved here, not yet shared, with **Retry** (sends that exact copy) |
| `saved` / `retrieved` | Shared at a later revision, and the workspace is unchanged since | Answer shared. Update N saved, or Claude retrieved update N, with **Continue in Claude** |
| `changed` | Shared, then edited | Changed since sharing. "Claude received: …" (held in memory from the authorized copy) and "Changed since, not shared: …", with **Share the change with Claude** |
| superseded | A newer draft arrives | The new question or proposal replaces the card (step 1) |

- While the card is on the page, the share control above it shows only its status line, so **Continue in Claude** and **Share** appear once on the screen.
- Nothing is sent without the tick and the click.

**5. The connector's question can name its fields** (`src/copilot/tools.ts`)
- `question.fields` is optional, validated and carried in the draft. The tool description says what it is for.
- Real Claude may omit it, so the text fallback stays.
- The scripted MCP test client sends it in the acceptance run. No model, provider or paid call is involved.

**6. Release gate.** The `postgres-connector` job adds `tests/shareRecovery.test.ts` and the new `tests/questionJourney.test.ts`, which follows this sequence through the real consent, owner and MCP handlers:
1. Question at update 1.
2. Answer shared as update 2.
3. Proposal returned at update 2.
4. A second question in the same conversation.
5. A stale lookup ignored.

It runs on PGlite always and on PostgreSQL 16 in CI.

## Contract impact (docs/CONTRACT_IMPACT_CHECKLIST.md)
| Area | Impact |
|---|---|
| Engine and ordering | **N/A.** No calculation changes. |
| Desk and previews | **N/A.** Untouched. |
| Store paths | **Affected: one new action**, `answerReviewed`, which composes the existing `recordAnswer` and `recordReview` for one question. The tax treatment and cost basis actions are unchanged. Evidence: answering on the card changes only that question's answer and review, and Client objectives shows the same value. Holdings are never mutated except the cost basis fields, through the existing action. |
| Readiness | **Consumer only.** `shareChecks` and `briefReadiness` are reused. No gate changes; the final-PDF route is untouched. |
| Copilot | **Affected.** `propose_allocation` accepts an optional `question.fields` (enum), carried in `allocation.question`. Older drafts without it read as before. Demo mode is unchanged. Evidence: a schema test, masking and unmasking round trip, and the text fallback. |
| Backups | **N/A.** No persisted shape changes: the answers live in the existing fields, and the outbox stays outside the workspace as in Task 5. |
| Transitions | **N/A.** No holding or account reference changes. The reference safeguards are reused. |
| Alternatives | **Consumer.** The share stays tied to its alternative. A draft for another alternative is still refused by `shareStateFor`. |
| Money semantics | **Affected (input only).** The withdrawal amount is read strictly by the existing `numberFieldEdit`, and the currency is never defaulted (a missing one stays a required check). Cost basis is in the holding's own currency, read strictly. |
| Privacy and authority | **Unchanged.** The same masked share and consent copy. Nothing is sent without the advisor's tick and click. No new service, key or call, no real Claude call, and the scripted MCP test client stands in for Claude. |

## As built (acceptance, 13 December)
- One primary action: while the card is on screen, the page's top step shows no button of its own (`afterResultStep` returns `key: "answer", label: null`). The card's Share is the action.
- The card replaces the old answers block and the "No mix is proposed" lines in `AllocationProposal`; brief issues stay on demand in a details list.
- `useShareAction` is the Task 5 share logic, extracted from `ShareStatus` so the card and the share control share one implementation.
- Evidence: `docs/evidence/question-answers-2026-12-12/` (desktop and mobile, 31 checks each, an isolated database each).

## Follow-ups (not in this change)
- **Share status for a returned question.** The owner list doesn't say whether Claude's decision was a question or a proposal, so while a draft can't be loaded the share control reads "Proposal returned for update N" even when a question came back. Fix: the list exposes the decision's outcome and the status says "Question returned". This is a server contract change, so it needs its own impact note.
- **What Claude received, after a reload.** The card remembers the copy it authorized in memory only, so after a reload a changed answer shows "Claude still has the earlier version" without listing the earlier values. Fix: keep the authorized summary with the saved copy.

## Out of scope
- Production migration or deploy, and merging.
- Real Claude calls, the trade limit, Windows and Video 2.
- The four-stage Proposal page (Task 3); the card moves there later.
- Server changes beyond the optional tool field.
