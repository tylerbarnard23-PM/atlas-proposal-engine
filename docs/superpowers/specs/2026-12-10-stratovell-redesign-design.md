# Stratovell redesign: advisor engagement in four stages

Date: 10 December 2026. Status: prototype built for review. Production behaviour is unchanged.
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
| Additional information required | Claude asked a question that hasn't been answered and re-shared |
| Draft ready for review | Claude's proposal passed the engine checks |
| Awaiting advisor approval | The advisor changed the draft, or part of it is excluded |
| Approved | The advisor approved the trade groups |
| Ready to deliver | The advisor approved the delivery version, which is only possible with 0 open readiness items |
| Delivered | Documents generated |

"Recommendations added" from the brief is merged into "Draft ready for review": a draft is never added without review. An empty recommendations view is replaced by the current status and its next action.

## 6. Finding A: Share the update

### Root cause, with evidence
- **Reproduction.** The Okafor sequence from the recording was reproduced on a local connector build (`connector.localhost`), with a scripted MCP test client, fictional data and no Claude call. Four variants were run:
  - the recorded click;
  - a window `focus` event before the press;
  - a `focus` event between mouse-down and mouse-up;
  - a manual-style press.

  In all four:
  - exactly one `POST /api/connector {"action":"update"}` was sent;
  - the server replied `200 {"updated":true}`;
  - the MCP brief changed (`brief changed on MCP: true`);
  - the test client's next decision was accepted.

  The server and client code paths work.
- **The recording.** At 7:10 Claude was refused because Stratovell "already holds a decision for this request". A successful update clears the stored decision, so that refusal means the update didn't run. At 8:05 the old question card is still on screen.
- **Conclusion.** The 6:48 request never left the browser, either because the click didn't register on the intended button or because a different control was pressed. The recording can't show which. This is a hypothesis consistent with all the evidence, not a reproduced failure.

### Product defects that turned a missed click into a 3-minute dead end
1. No persistent "sent" or "not sent" state, and no revision number visible to the advisor or Claude.
2. Two identically labelled "Share the update" buttons, on Client objectives and on Stratovell AI.
3. The confirm button sits below long consent text, out of view.
4. Claude can't distinguish "no new update" from "update not received".
5. Nothing says that stopping a share ends the Claude chat's sign-in.

### Proposed design
The prototype's `ShareStatus` and the `share` state in `store.ts` implement it.
- **States:**

  | State | Meaning |
  |---|---|
  | Ready to share | Changes since the last share |
  | Sending update N | Button disabled, spinner, no duplicate submits |
  | Update N saved at 4:28 PM and available to Claude | The server confirmed |
  | Claude read update N at 4:29 PM | Claude's next tool call carried revision N |
  | Update failed | The reason, "Try again", and the answers kept |
  | Claude connection expired | "Reconnect", with answers and shared updates kept |

- **Available versus read.** "Available to Claude" and "Claude read it" are separate lines. Claude's `get_portfolio_overview` returns `share_revision`, so Claude can say "I'm reading update 2".
- **One button.** One share control per engagement, always in the Proposal stage, with consent as a checkbox next to it rather than a separate page.
- **Continue in Claude.** After sharing, one copyable message continues the same Claude conversation.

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

Each item has an inline "Fix" control: the same field the stage uses, not a link to another page. No new gate is added. Today the withdrawal currency already blocks Claude's decision on the server; the check moves that block to before consent.

## 8. Finding C: Answer Claude's questions directly

- The question card shows:
  - Claude's question;
  - what the answer decides;
  - what is on record now;
  - the canonical field itself: `RetainPicker`, `WithdrawalFields`, `CostBasisCell`, the tax `Seg`.
- "Save answer and share with Claude" writes the canonical record (`recordAnswer` + `recordReview`, `withCostBasis`, `withTaxTreatment`), then sends one update.
- The answer is never stored as a free-text reply to Claude, so it never needs entering a second time. The card shows status only while sending, after a failure, or when disconnected.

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
- A4. Failure keeps every answer, shows the reason, and offers "Try again". Retry sends the same revision.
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
