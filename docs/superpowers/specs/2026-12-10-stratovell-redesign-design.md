# Stratovell redesign: advisor engagement in four stages

Date: 10 December 2026. Status: prototype revised after the independent reviews of a5b4615 and 21a2787 (sections 5 to 8 and 18 to 20). Production behaviour is unchanged.
Prototype: `/prototype` on the branch preview of `claude/modest-johnson-1odyqg` (never served in production).
Evidence: `docs/evidence/redesign-prototype-2026-12-10/`.
Implementation plan: `docs/superpowers/plans/2026-12-10-stratovell-redesign-plan.md`.

## 1. Intent

An independent advisor who has never seen Stratovell should be able to take a prospect from outside statements to a delivered, explainable proposal without training:

1. upload statements and confirm holdings;
2. capture objectives, constraints and risk;
3. connect Claude and share the engagement;
4. answer Claude's questions, then review, change and approve its recommendations;
5. deliver the proposal.

The 11-minute owner recording from 9 December shows why this matters. Claude's analysis was sound throughout. The time went to:

- an incomplete brief that was shared anyway;
- two rounds of questions;
- a 90-second detour to record a currency;
- an update that never reached Claude;
- a draft the advisor never found.

### Goals
- One path through four stages (Client, Portfolio, Proposal, Deliver), with exactly one suggested next action at any time.
- Every consequential action shows what happened: sending, saved, failed and what to do next.
- One readiness count, from the existing engines, grouped by advisor task.
- Claude's limits and questions are handled where the advisor already is, with no second entry of the same fact.

### Non-goals
- New financial rules, calculations or readiness gates. The redesign rearranges and explains the existing ones.
- Statement-import hardening, which is paused unless a material defect is found.
- Live Claude calls, production deployment and Video 2 in this phase.

### Anti-goals (failure even if it works)
- A second calculation path in a page, hook or the Copilot.
- Silently trimming Claude's plan, or silently dropping an advisor's answer.
- Replacing explanations with nothing. Detail moves behind "why" and "how" disclosures; it isn't deleted.
- Hiding readiness gates to make the flow feel shorter.

## 2. Constraints

- Fictional data only. The prototype uses the Okafor household and the fictional firm "Northfield Wealth Partners".
- The prototype must not touch saved workspaces:
  - it never imports `@/store/useStore`;
  - it keeps its own persisted store (`stratovell-prototype-v1`);
  - `/prototype` returns 404 when `VERCEL_ENV=production`.
- The real engines are used unchanged:
  - `allocationProposal`: desk, legs, groups, funding, brief readiness
  - `evaluateWorkspaceReadiness`
  - `clientDiscovery`
  - `taxFacts`
  - the real `propose_allocation`, `get_portfolio_overview` and `get_scope_overview` tool handlers through `executeTool`
- Only Claude's side is scripted. It is labelled "Simulated Claude, prototype data" wherever it speaks.

## 3. Approaches considered

| Approach | What it is | Trade-off | Decision |
|---|---|---|---|
| **A. In-repo prototype at `/prototype`** on the real engines | New route group with its own isolated store, served on the branch preview | Reviewable as code, honest about what is feasible, and shows the implementation cost. It needs isolation work so it can't reach live workspaces. | **Chosen by the owner** |
| B. Standalone artifact page | A separate HTML prototype | Fastest to iterate, but it only imitates the engines and can't be reviewed as product code | Rejected |
| C. Redesign production pages directly behind a flag | Change the real pages | Risks production behaviour before the owner has evaluated the experience | Rejected for this phase |

## 4. Information architecture

### Today
- 16 sidebar entries in 7 groups.
- The Okafor journey touches about 11 of them: onboarding, objectives, client profile, Accounts & Assets, Statement Workbench, Allocation desk, Stratovell AI, Recommendations, Proposal Builder, PDF Preview, and Review & present.
- Claude's question and draft live under Stratovell AI. In the recording, the advisor looked for them under Recommendations twice.

### Proposed

```
Home (engagements, resume)          Firm (supporting navigation)
  └─ Engagement: Okafor Household     branding, disclosures, exchange rates,
       1 Client     goals, cash needs, risk, tax and constraints
       2 Portfolio  statements, discrepancies, accounts, holdings, tax facts
       3 Proposal   check, connect, share, Claude's questions, review, approve
       4 Deliver    readiness, approve version, documents, present, stop sharing
```

- **Stage rail.** It shows the household, then the four stages with done, current and upcoming states. The stages are not gates: an advisor can open any of them.
- **Next-step rail.** It shows:
  - one next action with a "Show me" button that scrolls to the item and focuses it;
  - the proposal status;
  - the Claude connection;
  - the shared revision and the revision Claude read;
  - "Before delivery N open".

  On a phone it collapses to a bottom bar.
- **Deep links.** Existing routes stay. During migration each one redirects to its stage and anchor, for example `/client-objectives` → `/engagements/:id/client#cash-needs` (see the plan).
- **Merging Stratovell AI and Recommendations.** The Proposal stage replaces both. Claude's question, conversation status and draft sit in one place, followed by review and approval. "Recommendations" survives only as the name of the reviewed list inside the Proposal stage.

## 5. Status vocabulary (finding E)

The proposal always has exactly one of the statuses below. The status is derived, never stored separately, so it can't go stale. Prototype: `proposalStatus()` in `src/prototype/store.ts`.

| Status | When |
|---|---|
| Not started | Nothing shared with Claude yet |
| Awaiting Claude | Shared; Claude hasn't returned a decision |
| Additional information required | Claude asked a question and the answer hasn't been shared yet. Once it is, the status is Awaiting Claude |
| Draft ready for review | Claude's proposal passed the engine checks |
| Awaiting advisor approval | The advisor changed the draft, or part of it is excluded |
| Approved | The advisor approved the trade groups, and nothing they rest on has changed |
| Changed since approval | The approved proposal's facts changed (the shared readiness check `allocation_current`); it needs Claude's revision or the advisor's re-review |
| Ready to deliver | The latest approved version still matches the workspace, which is only possible with 0 open readiness items |
| Delivered | That version's documents were generated, and it still matches the workspace |

An earlier version stays approved and delivered in the version history, but its status never describes the current proposal once the facts change.

"Recommendations added" from the brief is merged into "Draft ready for review": a draft is never added without review. An empty recommendations view is replaced by the current status and its next action.

## 6. Finding A: Share the update

### Classification: unreproduced
The failed "Share the update" at 6:48 in the owner's recording is **unreproduced**. Nothing in this document should be read as its cause.

- **What was tried.** The Okafor sequence was replayed on a local connector build (`connector.localhost`) with a scripted MCP test client, fictional data and no Claude call, in four variants: the recorded click; a window `focus` event before the press; a `focus` event between mouse-down and mouse-up; a manual-style press. In every run exactly one `POST /api/connector {"action":"update"}` was sent, the server replied `200 {"updated":true}`, the brief Claude reads changed, and the test client's next decision was accepted (`docs/evidence/redesign-prototype-2026-12-10/share-repro/`).
- **What the recording shows.** At 7:10 Claude's decision was refused because the request already held one, which is what happens when the update that clears the stored decision didn't run; at 8:05 the old question card is still on screen.
- **What it doesn't show.** Whether the browser sent the request, whether the server received or committed it, whether the response reached the page, or which control was pressed. None of these is recorded anywhere today, which is itself the defect to fix.

### Plausible failure points
Each is consistent with the recording; none is confirmed.

| Point | What would happen | How the implementation tells it apart |
|---|---|---|
| The click didn't reach the button (it moved, was covered, or a second "Share the update" was pressed) | No request | No "submitted" event for that revision |
| The request was sent but failed before the server (network, sign-in expired, proxy) | No server write | "Submitted", then "Not saved" with the reason |
| The server refused it (stale share, other engagement, validation) | No write, an error body | "Submitted", then "Not saved" with the server's message |
| The server saved it but the response was lost (tab closed, timeout) | Write committed, page unaware | "Submitted", "No confirmation"; the retry returns the same revision |
| The page showed success it hadn't confirmed | Nothing visible | Removed: success is shown only from the server's revision |
| Claude's connector read before the write committed, or read a cached brief | Claude answers from the old brief | Claude's read marker names the revision it read |
| Claude returned a decision against an older revision | Refused or confusing | The decision carries the revision it was made from |

### Four tracked stages
Every update moves through four stages, each recorded with its revision and time and shown in one sharing timeline (prototype: `timeline` in `src/prototype/store.ts`, `Timeline.tsx`):

1. **Submitted**: the browser sent update N (idempotency key and base revision attached).
2. **Saved**: the server committed revision N and returned it. Only this turns the share to "Update N saved".
3. **Read**: Claude's connector retrieved revision N (a `retrieved` event, recorded by `get_portfolio_overview`; both overview reads are recorded with their revision).
4. **Decision returned**: Claude's `propose_allocation` names the revision it analysed (`share_revision`). The server accepts it only for the current revision and only if the brief and the scope were read at that revision, and records a `decided` event marked verified. A stale or unverified submission is refused with how to read the latest update and retry. A decision from an older conversation that names no revision is kept and marked unverified (refined 12 Dec 2026, plan Task 4).

The status, next action, question card and timeline all derive from these records, so they can't disagree (review finding 1).

### Retry and duplicate protection
- **One submission at a time.** The share control is disabled while sending; a second click sends nothing.
- **Idempotency key.** Each update carries `idempotency_key = base_revision + content hash`. The server stores the last key per share; a retry with the same key returns the saved revision without writing again (prototype: "Update N confirmed; the retry wasn't saved twice").
- **Base revision.** An update built on an older revision than the server holds, with a different key, is refused (409) with the current revision, so two tabs can't silently overwrite each other.
- **The authorized copy is what is sent (review of 21a2787).** Pressing Share captures an immutable copy of the workspace. The checks, content hash, idempotency key, request and saved revision all come from that copy. Edits made while it is sending stay in the workspace as unshared changes and are shown as "Changed since sharing"; they are never included silently.
- **Conflicting reuse of a key.** The same key with different content is refused (409) and nothing is written; the server computes the content hash itself.
- **Nothing unchanged is resent, except an explicit confirmation.** An update identical to the last saved one isn't sent, unless it confirms an answer to Claude's open question: that update names the question it answers, so it has its own key and is saved once. A second click of the same confirmation is a duplicate and saves nothing.
- **Invalid briefs are never sent.** The brief is recalculated on what would be shared, and any required item (a missing detail or a conflict) blocks the share before it leaves the page (section 7).
- **No doomed resubmission.** Claude retries a smaller decision only after the trade-line limit refusal. Any other refusal is recorded against its revision, and Claude doesn't resubmit until the advisor shares a changed engagement.
- **Page closed mid-send.** On reload a "sending" share becomes "not confirmed": retrying is safe because of the key.

### Product defects that turned a missed share into a 3-minute dead end
1. No persistent "sent" or "not sent" state, and no revision number visible to the advisor or Claude.
2. Two identically labelled "Share the update" buttons, on Client objectives and on Stratovell AI.
3. The confirm button sits below long consent text, out of view.
4. Claude can't distinguish "no new update" from "update not received".
5. Nothing says that stopping a share ends the Claude chat's sign-in.

### Proposed design
- **States**, from the server's records only:

  | State | Meaning |
  |---|---|
  | Ready to share | Changes since the last saved update |
  | Sending update N | Control disabled, no duplicate submits |
  | Update N saved at 4:28 PM | The server committed revision N |
  | Claude read update N at 4:29 PM | Claude's connector retrieved revision N |
  | Not saved | The reason, "Share the update again", answers kept |
  | No confirmation | "Share the update again"; the retry can't save twice |
  | Claude connection expired | "Reconnect", answers and saved updates kept |

- **One button.** One share control per engagement, in the Proposal stage, with consent as a checkbox beside it.
- **Continue in Claude.** Once update N is saved and unread, the one primary action is "Continue in Claude" with a copyable message; when Claude's question has been answered and shared, the question card itself carries it.

## 7. Finding B: Check before sharing

`shareChecks()` in `src/prototype/engine.ts` derives the list only from existing validation:
- `missingDetailsOf`
- `briefReadiness` issues
- tax-treatment status
- cost-basis status
- reviewed securities to retain and restricted investments
- an open statement discrepancy

| Level | Examples | Effect |
|---|---|---|
| Required | Withdrawal currency, open discrepancy, brief issues | Share is disabled until it is fixed inline |
| Can be recorded unknown | Tax treatment, cost basis | "Mark unknown" counts as answered and is shared as unknown |
| Optional | Positions to keep, investments to avoid | Shown; Claude may ask about them |

**Recalculated on what would be sent (review finding 2).** The list is computed on the workspace as it would be shared, every time an answer changes, and again by the share action itself. A required item disables sharing and is explained where it appears. The engine's "reduce concentration but retain" conflict (`conflictsOf`) is shown in plain English with the engine's valuation of the retained positions, for example "Reducing concentration is one of the goals, but the clients want to keep Apple, NVIDIA and Microsoft, 57% of their investments", and two inline resolutions under today's rules: keep none of them, or keep them and stop reducing concentration. The advisor's other answers and picks stay as entered. Under today's rule any retained position conflicts with reducing concentration; a future rule letting the advisor confirm that a retained security isn't the concentrated one is a production rule change and needs separate approval.

Each item has an inline "Fix" control: the same field the stage uses, not a link to another page. No new gate is added. Today the withdrawal currency already blocks Claude's decision on the server; the check moves that block to before consent.

## 8. Finding C: Answer Claude's questions directly

- The question card shows Claude's question, what the answer decides and the canonical field itself (`RetainPicker`, `WithdrawalFields`, `CostBasisCell`). The field writes the client record as the advisor answers; there is no separate copy of the answer.
- The card recalculates the brief on every change and shows any conflict or gap inline (section 7). "Share answer with Claude" is enabled only when nothing required is open, and sends one update.
- **Answered (review finding 1).** Once the answer is saved as a later revision than the one Claude asked about, the card turns into "Answer shared, update N": the question, the answer as recorded, and one primary action, Continue in Claude. "Additional information required" disappears from the card and the status, and the next action, status and timeline say the same.
- **What Claude received versus what changed since (review of 21a2787).** The card reads "Answer shared" only when the current answer equals the one in the last saved update. Otherwise it reads "Changed since sharing" and shows both, "Claude received: …" from the saved copy and "Changed since, not shared: …" from the client record, with one action, "Share the change with Claude", or the inline fix when the change is incomplete.
- **A question about a change after approval** appears on the Proposal stage above the changed-facts card, which waits for the answer; Claude then revises the proposal.
- **Withdrawal currency after sharing (review finding 4).** The pre-share check still requires the currency. If Claude asks about the withdrawal after sharing, the card shows the same amount, currency and timing fields as Goals and risk, writes the one client record, and shares it once; confirming the recorded values counts as an answer.

## 9. Finding D: The four-trade-line limit

### Where it lives
- `MAX_DRAFTS_PER_RUN = 5` (`src/copilot/tools.ts:51`) was introduced with `draft_recommendation` (f9073cc, 20 October) to cap free-form drafts per request (`tools.ts:793`).
- #119 (a4bef74, 1 December) reused it as the cap for a whole allocation decision (`tools.ts:966`): one strategy record plus legs ≤ 5, which allows 4 trade legs across the entire proposal.
- This contradicts the other two limits:
  - the prompt ("up to four funded implementation groups", `agent.ts:25`);
  - the schema (`MAX_GROUPS = 4`, `allocationProposal.ts:54`; legs `.max(4)` per group, `tools.ts:884`), which allow 16 legs.
- Claude learns the real limit only by failing. In the recording it trimmed the plan itself at 10:10.

### Rationale, as far as the history shows
The cap limits how many unreviewed records one model turn can write into the advisor's workspace: review burden and runaway output. That remains valid. Counting trade legs as "drafts" does not: legs are one reviewed decision, approved together.

### Downstream consumers of the decision shape
- Tool and agent:
  - `copilot/tools.ts`: schema, limit and errors
  - `copilot/agent.ts`: prompt, `TOOLS_VERSION`, `ALLOCATION_TASK_VERSION`
  - `copilot/demo.ts`
  - `copilot/types.ts`
- Server: `server/connector/session.ts`, `connectorInputs.ts`, `connectorMask.ts`.
- Engines:
  - `engines/allocationProposal.ts`
  - `allocationDesk.ts`
  - `allocationBasis.ts`
  - `complianceEngine.ts`: readiness over drafts and groups
  - `workspaceBackup.ts`: backup validation of group records
- Store: `store/useStore.ts`, for persisted drafts and groups and their migration.
- UI: `ClaudeConnection.tsx`, `AllocationProposal.tsx`, `CopilotWorkspace.tsx`.
- Evaluation and tests:
  - `eval/grade.ts`, `eval/runner.ts`, eval baselines
  - `tests/copilot.test.ts:84`

### Quality impact of keeping it (Okafor, real engines)

| Plan | Legs | Equity after trades | Target 76% |
|---|---|---|---|
| Claude's full plan: joint group plus IRA group | 6 | 75.9% | 0.1 pts away |
| Cut to fit today's limit: joint group only | 4 | 79.6% | 3.6 pts away |

The trimmed plan leaves the household 3.6 points over its target equity weight. It also leaves the IRA, the tax-efficient place for bonds, untouched. A typical two- or three-account household can't be rebalanced inside 4 legs.

### Recommendation
1. Replace the record cap for decisions with explicit, published limits:
   - **8 groups;**
   - **4 legs per group;**
   - **24 legs in total.**

   Keep a separate `MAX_DRAFTS_PER_RUN` for `draft_recommendation` only.
2. Publish the limits in three places, so Claude plans within them:
   - the tool description;
   - the JSON schema (`maxItems`);
   - `get_scope_overview` (`limits: {groups, legs_per_group, legs}`).
3. Keep "refused whole, never trimmed". A decision over the limit returns one error that names the limit and the count. Stratovell never drops a group.
4. Approval stays per group. Ordering (sells fund buys within a group), funding checks and linked-trade integrity are unchanged, because they already work per group in `checkGroup` and `groupLegs`.
5. Bump `TOOLS_VERSION` and `ALLOCATION_TASK_VERSION`. Update the eval baselines and `tests/copilot.test.ts`.

**Prototype.** The controls panel switches between "Today: 4 trades" (the real tool refuses, and simulated Claude resubmits the trimmed plan with a visible "Plan cut to fit today's limit" note) and "Proposed: 8 groups" (the default).

## 10. Finding F: Stop sharing

- **Confirmation.** The dialog lists the consequences before it confirms:
  - Claude loses access immediately;
  - the Claude chat must sign in again;
  - approved recommendations and documents stay;
  - sharing can resume at any time.
- **Afterwards.** A stopped state with the time, plus next actions: "Back to engagements" and "Share again".

## 11. Unified readiness

- **The count.** One count comes from `evaluateWorkspaceReadiness` (23 checks), grouped by advisor task: Client, Portfolio, Proposal, Firm. The same number appears in the rail, the Deliver stage and Home.
- **Each item has:**
  - what is wrong;
  - why it matters, in 25 words or fewer;
  - how to fix it;
  - where: a "Show me" link to the stage and field.
- **No new checks.** The redesign adds no checks and hides none.

## 12. Visual design

- **Palette.**
  - Cool mist canvas `#eef2f6`, white panels, ink `#10233f`, Stratovell navy `#1d3d66`, gold `#b8973a` for the current stage only.
  - Pine, amber and brick for states.
  - Asset classes: equities navy, bonds `#6f9cc4`, cash `#c9ad62`.
- **Type.** Newsreader for display and key figures. Public Sans for the UI, with tabular numerals for money.
- **Signature visual.** Allocation ribbons: Today, After these trades, and Claude's target as three aligned stacked bars, with a "Still to move" column only where the gap is 0.5 points or more.
- **Text.** One-line page leads. Detail sits behind "Why, in the clients' words" and "How Stratovell checked this" disclosures.
- **Accessibility.**
  - Focus-visible rings.
  - Dialogs trap focus and close with Escape.
  - Reduced motion is respected.
  - Contrast is checked on the state colours.
  - Phone layout at 390 px with no horizontal page scroll.

## 13. Current versus proposed workflow

| Measure | Today: Okafor recording and the scripted scout | Prototype: `walk.cjs` |
|---|---|---|
| Navigation entries | 16 sidebar items | 4 stages, plus Home and Firm |
| Pages visited, statements to approved proposal | About 11 | 4 stage screens (7 transitions including Home) |
| Clicks and inputs | About 50 in the scripted happy path; the recording took 11 minutes and never opened the draft | **35** for all 18 steps, including generation and stop sharing |
| Re-entry of the same fact | Currency entered on Client objectives after Claude asked in Claude | None: the answer is saved through the question card into the canonical field |
| Shares needed | 3 (initial, answer card, failed update) | 2 (initial, one answer), each with a visible revision |

Per-step counts are in `docs/evidence/redesign-prototype-2026-12-10/walk.txt`.

## 14. Revised roadmap

1. **Navigation and unified readiness.** Four stages, next-step rail, one readiness count, deep-link redirects.
2. **Reliable guided Claude workflow.**
   - Share revisions, plus the available and read states.
   - Pre-share checks.
   - Question cards that write canonical fields.
   - Published limits.
   - Stop-sharing consequences.
3. **Multiple clients with isolated workspaces.** Home engagement list and resume.
4. **Transparent risk profiling.** A questionnaire with a visible score and how it maps to the mix.
5. **Expanded discovery.** Estate, insurance and outside assets.
6. **IPS generation** from approved decisions.
7. **Client sign-off**, e-signature on a frozen version.
8. **CRM and custodian integrations.**
9. **Implementation and trading handoff**, using the group order as the trade sequence.

Phases 1 and 2 are planned in detail in the implementation plan. Phases 3 to 9 keep their order, and each needs its own design.

## 15. Technical simplification (separate from functional changes)

Each item goes in its own PR and has no visible behaviour change:
- Retire the duplicate "Share the update" path on Client objectives once the Proposal stage owns sharing.
- Split `MAX_DRAFTS_PER_RUN` into draft and decision limits.
- Fold `/recommendations` and `/copilot` page shells into the Proposal stage. Keep the engines.
- Move readiness grouping (`TASK_OF` in the prototype) into `complianceEngine` as data, so pages stop regrouping.
- Remove pages that are only redirects after one release.
- Delete the prototype route once Phase 2 ships.

## 16. Acceptance criteria

**A. Share the update**
- A1. One click sends one request. Further clicks while sending are ignored, and the button shows "Sending update N".
- A2. Success shows "Update N saved at <time> and available to Claude" until the next change.
- A3. When Claude's next tool call reads revision N, "Claude read update N at <time>" appears.
- A4. Failure keeps every answer, shows the reason, and offers "Share the update again" (the same words as the next action). Retry sends the same revision.
- A5. An expired connection shows "Reconnect" and keeps answers and shared updates.
- A6. A reload during sending ends in "failed" with retry, never "sending" forever.
- A7. There is one share control per engagement.

**B. Check before sharing**
- B1. A planned withdrawal without a currency is listed as Required, and Share is disabled until the currency is set inline.
- B2. Tax treatment and cost basis can be marked unknown inline and are then not blocking.
- B3. Optional items never block.
- B4. The check uses only existing validation functions; there is no new rule.

**C. Answering Claude's questions**
- C1. The question card edits the canonical field.
- C2. After saving, the same value appears in the stage that owns it.
- C3. One action saves and shares.
- C4. The advisor never types the same fact twice.

**D. Trade limits**
- D1. Claude sees the limits in the description, the schema and the scope overview.
- D2. A 2-group, 6-leg Okafor decision is accepted.
- D3. A decision over any limit is refused whole, with the limit and the count.
- D4. Group order, funding and approval are unchanged.
- D5. Versions are bumped and the eval passes.

**E. Status and recommendations**
- E1. The proposal always shows one status from the table in section 5.
- E2. No empty "No recommendations" state while Claude is working or waiting.
- E3. Claude's question and draft appear in the Proposal stage.

**F. Stop sharing**
- F1. The confirmation lists all four consequences.
- F2. After confirming, the stopped state shows the time and two next actions.
- F3. Approved recommendations and documents are kept.

**Navigation and readiness**
- N1. Four stages and one next action on every engagement screen.
- N2. The readiness count is identical in the rail, Deliver and Home.
- N3. Every readiness item links to its field.
- N4. Old routes redirect to the right stage and anchor.
- N5. No horizontal scroll at 390 px.

## 17. Left to the builder

- Exact copy for errors that come from the server rather than the prototype's simulated failures.
- Whether "Claude read update N" needs a new connector field or can be derived from existing access logs. The plan proposes a field.
- Visual tuning of the ribbons for more than three asset classes.

## 18. Versions and changed facts (review finding 3)

The case: version 1 is approved and delivered with a $15,000 withdrawal, then the withdrawal becomes $150,000.

- **Version 1 is preserved.** It keeps its frozen copy and reprints exactly as approved. The reprint says so: "Version 1 exactly as approved on 10 Dec at 3:20 PM. It doesn't include later changes; those need a new version." Reprinting is a separate action from generating documents for changed information, under "Earlier versions".
- **The current proposal is never ready or delivered.** The shared readiness check (`allocation_current`, from `strategiesNeedingReview`) fails, so the status is "Changed since approval", the Deliver stage stops showing version 1's documents as the current delivery, "Approve version 2" stays disabled, and generation refuses a version that no longer matches the workspace.
- **Re-review and fresh approval.** The Proposal stage lists what changed (Planned withdrawal: 15,000 USD within a year to 150,000 USD within a year) and offers one primary action, Share the change with Claude, which leads to a revised proposal (the prototype's scripted revision keeps part of the trims in cash: 76 / 18 / 6), its review and a fresh approval. The alternative is the advisor's re-review with a note (production's `reviewAllocationStrategy`). Either way version 2 needs its own approval, and version 1 stays in the history.
- **One action at a time (review of 21a2787).** Once the change is shared, Continue in Claude appears once, on the changed-facts card. If the change is incomplete, the card names what is missing and shows its field; no button is offered that can't act.
- **Records are frozen with their version.** Each approved version stores the sharing history at approval (updates shared, the update its proposal was decided from, the events). An earlier version's advisor record never changes after later updates. On Deliver, Client proposal and Advisor record each open their own document directly.
- **A revision replaces the earlier proposal in the working workspace.** The earlier approval stays only in version 1, so nothing approved for the old facts reads as approved for the new ones, and Claude's revision is decided without the trades it replaces.

## 19. What the production redesign reuses

The redesign moves screens; it doesn't add a calculation path. The prototype's stand-ins map to production code as follows.

| Concern | Production code to reuse | Prototype stand-in |
|---|---|---|
| Figures, mixes, funding, trade checks | `allocationProposal` (`deskWith`, `evaluateSelection`, `legProblem`, `groupLegs`, `checkGroup`), `allocationDesk`, `normalizationEngine` | Calls the same functions through `src/prototype/engine.ts` |
| Brief completeness and conflicts | `clientDiscovery` (`missingDetailsOf`, `conflictsOf`, `recordAnswer`, `recordReview`), `briefReadiness` | `shareChecks` and `retainConflict` wrap them; move to `src/engines/shareChecks.ts` |
| Readiness count | `evaluateWorkspaceReadiness` in `complianceEngine`, including `allocation_current` | `readinessOf` groups the same checks by task |
| Approval of the proposal | The existing recommendation approval in `useStore` | `approveProposal` |
| Re-review after a change | `useStore.reviewAllocationStrategy(id, note)` and `allocationBasis.materialBasis` | `reReviewStrategy` records the same review shape |
| Saved versions and reprints | `useStore.approveVersion(note)`, `approvedSnapshot` (`buildSnapshot`, `snapshotStatus`, `snapshotReadiness`, `finalIssuanceBlockers`) and the final-PDF route's frozen reprint | `versions[]` with a frozen workspace and `deliveryKey`; production uses `snapshotStatus` instead of `deliveryKey` |
| Claude's decisions | `executeTool` with `get_portfolio_overview`, `get_scope_overview`, `propose_allocation`, unchanged limits | `runDecision` calls the real tools; the trade-limit change stays a proposal needing separate approval |
| Connector protections | Owner key (`owner_hash`), the consent-matching check on update (same client, alternative, sample status and masking salt), the `for update` row lock, sealed inputs, expiry, Stop sharing (`revoke`) | Simulated; the plan adds revision, read marker, decided revision and idempotency key inside the same locked transaction |

## 20. Implementation boundaries

- **The prototype stays isolated.** `/prototype` keeps its own browser key, never imports `useStore`, and returns 404 in production. It is the reference behaviour, not code to ship.
- **Implementation PRs branch from `main`.** They don't carry this branch's demo-video tooling (`tools/demo-video/`, the Video 2 commits) or the prototype. Each PR contains only its task's production change, tests and evidence.
- **Separate approvals remain** for the trade-line limit, any rule change such as an advisor acknowledgement of a retained security, live Claude calls, production deployment and Video 2.
- The prioritized implementation order is in the plan (`docs/superpowers/plans/2026-12-10-stratovell-redesign-plan.md`, "Revision 2").
