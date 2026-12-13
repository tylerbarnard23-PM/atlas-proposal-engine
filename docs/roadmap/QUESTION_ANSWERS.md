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
- **Share status for a returned question.** Resolved by the corrections below (the decided event records its type). The owner list doesn't say whether Claude's decision was a question or a proposal, so while a draft can't be loaded the share control reads "Proposal returned for update N" even when a question came back. Fix: the list exposes the decision's outcome and the status says "Question returned". This is a server contract change, so it needs its own impact note.
- **What Claude received, after a reload.** Resolved by the corrections below (per-revision receipts). The card remembers the copy it authorized in memory only, so after a reload a changed answer shows "Claude still has the earlier version" without listing the earlier values. Fix: keep the authorized summary with the saved copy.

## Corrections after the review of 47512c3 (impact note, written before code)

### Findings, as reproduced on 47512c3
1. **An unreviewed answer counted as ready.** The card treated any recorded answer as answered (`allRecorded`). The share itself withholds unreviewed answers from Claude (`connectorShare` keeps reviewed answers only). An answer recorded but not reviewed therefore enabled Share, though Claude would not receive it. A material question also gets a required review check; a non-material one gets none.
2. **A newer revision was taken as the answer.** `questionCardState` read any saved revision after the one Claude asked about as "Answer shared". An unrelated update, or one that withheld the answer, did the same.
3. **The shared answer was read from the wrong place.** "Your answer" and "Claude received" came from the workspace now, or from a summary captured in memory when Share was clicked. Neither is the copy the server saved. After a reload, the current values were shown as what Claude received.
4. **"Proposal returned" for a question.** The owner list doesn't say what kind of decision Claude returned, so a returned question reads as a proposal.

### What changes
- **Answers are read from the payload.** A new pure module, `src/components/engagement/payloadAnswers.ts`, reads the answer to each field the question needs from a `ConnectorInputs` payload, in that payload's own terms:
  - a brief answer only when the payload carries it as reviewed;
  - tax treatment and cost basis from the payload's account and holding (found by their share-scoped IDs);
  - share labels ("Holding 1") turned back into names through those IDs.
  A field the payload lacks reads as not shared.
- **Ready means "in the copy Claude would receive".** The card is ready only when the copy built now (`useShareAction().build.inputs`, the copy the advisor would authorize) carries every answer. An unreviewed answer keeps Share and the tick disabled, with Confirm beside it and the line "Confirm the answer so Claude receives it." The rule that unreviewed information is withheld is unchanged.
- **The receipt of each saved update.** When the server acknowledges an update (a first save, or a duplicate after a lost acknowledgement), the sending tab keeps the authorized payload's answer-bearing parts:
  - the masked brief, and the accounts' and holdings' tax facts, under their share-scoped IDs and labels;
  - the share salt, the revision and the server's `contentHash` from the acknowledgement.
  It is kept in `localStorage` under `stratovell-share-receipt:<share>`. `outcomeOf` passes `contentHash` through.
  - **Only a matching receipt counts.** It counts for a revision only when its hash equals the hash the server lists for that revision (`ShareView.contentHash`).
  - **Other tabs.** Another tab reads the same storage, so an answer shared in one tab shows in the other.
  - **Removal.** It is removed with the share's waiting copies when sharing stops or expires (`endShare`, `pruneOutbox`).
  - **Size.** At most the last five revisions are kept per share.
- **"Answer shared" only from a receipt.** For the share's confirmed revision (after the one Claude asked about), the card shows:
  - **Answer shared:** the receipt matches and carries every answer. It shows the answer from the receipt, then saved or retrieved, as the status says.
  - **Changed since sharing:** the copy built now carries a different answer. It shows "Claude received" from the receipt and "Changed since, not shared" from the copy built now.
  - **Open:** the receipt matches but lacks the answer (an unrelated update, or one sent before the answer was reviewed). It says "Update N didn't include this answer."
  - **Can't confirm:** there is no matching receipt (another device or browser, or cleared storage). It says "Update N was saved after Claude asked, but this browser has no record of what it contained, so Stratovell can't show whether it included your answer." It offers the fields and Share. Sharing again is safe: it is a new update.
  Current values are never shown as what Claude received.
- **What kind of decision came back.** The server records it on the decided event (`detail`: `question` or `proposal`, from the result's allocation outcome). `ShareView.decision` gains `kind`. Status and history then read:
  - a question: "Question returned for update N", with the action "Answer the question";
  - a proposal: "Proposal returned for update N", as before;
  - unknown (a decision recorded before this change, by the released code, or a draft from before update tracking): "Claude responded to update N", "Claude responded" or "Response returned before update tracking", with the action "Open Claude's response".

### Contract impact
| Area | Impact |
|---|---|
| Server | **Affected, additive.** Decided events get a `detail` (`question` or `proposal`) in the existing column. `ShareView.decision.kind` is optional. No migration. Decided events written earlier, or by the released code running beside this one, have no detail and read neutrally. |
| Persisted client state | **Affected, additive.** A new `localStorage` key per share, holding masked payload parts only. It is never sent anywhere, and is removed when sharing stops or expires. The workspace store, its version and its migrations are unchanged. |
| Share protocol and consent | **Unchanged.** The same authorized copy, consent over the exact copy and base revision, outbox, idempotency key and strict revision contract. A receipt is written only after the server acknowledges an update. |
| Privacy | **Unchanged.** Unreviewed answers stay withheld. A receipt holds what was already sent (masked). |
| Approval, versions and readiness gates | **Unchanged.** Nothing here adds, approves or reprints anything. |
| Copilot and tools | **Unchanged**, apart from reading the result's allocation outcome to label the decided event. |

### Tests (red on 47512c3 first)
- **Unreviewed answer.** A recorded but unreviewed answer leaves the tick and Share disabled.
- **Revision alone.** A newer revision without a receipt doesn't read "Answer shared"; nor does one whose receipt lacks the answer (an unrelated update).
- **Shared answer.** It is shown from the receipt, not the workspace. With no receipt (a reload, for example), the card explains it can't confirm.
- **Lost acknowledgement, retry after reload, another tab.**
  - A duplicate acknowledgement writes the receipt.
  - A receipt with another hash doesn't count.
  - A receipt written in one tab's storage is read in another.
- **Decision kind.** On PGlite and PostgreSQL, the list's decision kind and the history line say "Question returned for update N" after `ask_question`, and "Proposal returned" after a proposal.
- **Browser.** The Okafor journey is rerun on desktop and mobile. It adds an unrelated update before the answer, a reload before Retry, and a reload after sharing.

### As built (differences from the note above, decided while implementing)
- **Receipts are one key per revision** (`stratovell-share-receipt:<share>@<revision>`), not one list per share, so two tabs never overwrite each other's. `send()` writes the receipt for every acknowledged copy, including a duplicate after a lost acknowledgement, before the copy leaves the outbox. The consent page also writes update 1's receipt from its acknowledgement.
- **A carried answer is not always an answer to the question.** An unrelated update can carry the answer Claude already had when it asked (Q1 in the Okafor run starts with "No planned withdrawals" on record). The card calls a question answered only when a revision since the question carries what the confirmed revision carries and either
  - was shared from the question card (the copy and its receipt record `answers: <asked revision>`; sharing there confirms an unchanged answer, the prototype's rule), or
  - differs from what Claude had when it asked (that revision's receipt).
  Otherwise the card stays open and says "Update N didn't answer this question: it has the same answer Claude had when it asked." When this browser has no receipt for the asked revision either, it says it can't show that the update answers the question. Both offer the fields and Share.
- **An answer with a part not recorded** ("[currency not recorded]") isn't an answer.
- **A draft returned for an earlier update** than the current one no longer reads "Proposal returned": the status is the current update's (saved or retrieved). The draft stays on the page with its own "Returned for update N."
- **Refusals are named neutrally** ("Claude's response was for an older update…"): a refused event records its reason, not whether Claude asked or proposed.
- **The share control's button** takes its label from the status ("Answer the question", "Review the proposal", "Open Claude's response").
- **A reload after the answer is shared doesn't bring the question back.** Saving an update clears the returned draft on the server (unchanged since Task 4), so after a reload the page shows the share's status and the standard next step, "ask Claude to prepare again", not an answered question. The receipts serve the card while it is open, in any tab of this browser.
- **An update from another browser** (or one this browser has lost the receipt for) reads "Can't confirm it was shared": "Update N was saved after Claude asked, but this browser has no record of what it contained…", with Share. The acceptance run shows it with a second browser context holding the same workspace and sign-in but none of the receipts. Inside one browser, while a question is open, the card is the only place to share from, so an unrelated update there comes from the share control only after the question's draft is replaced; the unit tests cover that case ("didn't answer this question").

## Out of scope
- Production migration or deploy, and merging.
- Real Claude calls, the trade limit, Windows and Video 2.
- The four-stage Proposal page (Task 3); the card moves there later.
- Server changes beyond the optional tool field.
