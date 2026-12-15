# Task 7: one Proposal stage (impact note, written before code)

Plan: Task 7 of [the redesign plan](../superpowers/plans/2026-12-10-stratovell-redesign-plan.md), refined by the owner's requirements of 13 December 2026. The prototype in #142 (`src/components/prototype/ProposalStage.tsx`, `ProposalReview.tsx`) is the visual reference. It stacks on #148, Task 3.

## Today (at 496e243)
- Proposal has three section tabs (Claude, Recommendations, Allocation). Each is a former page with its own header, explanation and actions. The advisor has to know that Claude's draft is added on one tab and approved on another.
- The next step reads readiness only. With Claude's question open it still says "Approve a recommendation and include it in the PDF".
- No status says where the proposal stands. The share control, the rail and the next step each describe part of it.
- **A returned proposal is shown only when the page is opened with `?share=<id>`.** It is shown after a reload of that address, but not after arriving from the rail.
- **After an answer is shared, a reload drops the question card.** Saving the update clears Claude's draft on the server. The page shows the share status but no longer says that Claude asked something.
- **A failed share is recoverable only on the Claude tab.** Nothing elsewhere says an update is waiting to be retried.
- **Next step on the same page:** when the next item is on the current page but needs another query or anchor (Accounts with `?review=1`), the button reads "Show me" and focuses the page heading. The review queue never opens.

## What changes
1. **One Proposal screen** at `/engagement/proposal`, with no section tabs. It reads top to bottom as the advisor works:
   - **Header:** the proposal status (below) and one sentence under 25 words. A four-step strip follows (Prepare, Claude, Review, Approve), each done, current or to do, derived from the same facts.
   - **Prepare with Claude (`#prepare`):** today's Claude workspace, unchanged inside. It covers:
     - the reviewed brief and the portfolio;
     - connecting Claude and the consent;
     - sharing, and the saved and retrieved status;
     - Claude's question card, with the answer and its sharing;
     - the returned draft, with Add to proposal.

     A line offers "Prepare it yourself" for advisors who don't use Claude.
   - **Review the proposal (`#review`):** the Recommendations module, unchanged inside. It covers:
     - Keep current or Move toward my model (current against proposed);
     - each recommendation with its funding, tax facts and unresolved links;
     - Approve, Approve all eligible, Keep current and New recommendation.

     Portfolio checks sit here, collapsed.
   - **Approve and continue (`#approve`):** what is approved now and what is left for the proposal (from readiness). Then one Continue to Deliver once nothing is left.
2. **Embedded pages lose their own header.** A new `Embedded` context makes `PageHeader` render only its actions. The step's heading replaces the page title and lead. The copilot page drops its two tabs when embedded.
3. **The allocation desk stays a detail page,** at `/engagement/proposal/allocation`. The review step links to it as "Adjust the allocation". It isn't a tab.
4. **Addresses.** Query and anchor are kept, as in Task 3:

   | From | To |
   |---|---|
   | `/copilot`, `/use-in-claude`, `/use-in-claude/share` (with `update=1`), `/engagement/proposal/claude` | `/engagement/proposal` |
   | `/recommendations`, `/engagement/proposal/recommendations` | `/engagement/proposal?step=review` |
   | `/allocation-desk` | `/engagement/proposal/allocation` |

   - `?step=review` and `?step=approve` move to their step on arrival.
   - `?view=checks` (from `/insights`) opens Portfolio checks.
5. **One proposal status,** `src/engines/proposalStatus.ts`, derived and never stored. It uses the plan's nine words exactly. Precedence, first match wins:
   1. **Delivered:** the latest approved version matches and its final PDF was issued.
   2. **Ready to deliver:** the latest approved version matches.
   3. **Changed since approval:** an approved strategy's facts changed (`allocation_current`, `strategiesNeedingReview`).
   4. **Additional information required:** Claude's question for the current update is open, answered here or not.
   5. **Draft ready for review:** Claude's draft for the current update is back and not yet added.
   6. **Awaiting advisor approval:** recommendations in the working draft are pending.
   7. **Approved:** recommendations, or a Keep current, are approved and none are pending.
   8. **Awaiting Claude:** the engagement is shared, with nothing back to review.
   9. **Not started.**

   **Ruling against the plan's precedence.** The prototype put a returned draft above an open question. The owner asked that an outstanding question take precedence over approval guidance, so a question now outranks drafts and approvals. It doesn't outrank a version that still matches, because that version is still deliverable.
6. **Share facts everywhere.** `useProposalFacts` reads three things:
   - the connector status;
   - this browser's shares, from the existing `list` call, once per page load and again when the window regains focus (as `useShares` does);
   - this browser's waiting share entries (`stratovell-share-outbox:` keys).

   No new server call, field or storage. The status and the next step take these facts, so the rail, Home, the Proposal header and the next step agree.
7. **Next step precedence:**
   1. upload statements;
   2. Client items, then Portfolio items;
   3. on the proposal, in order:
      - Retry the share that failed;
      - Answer Claude's question;
      - Share your answer with Claude;
      - Review Claude's draft;
      - Continue in Claude (while Claude has the latest update and nothing is back);
   4. the remaining Proposal readiness items;
   5. Deliver.

   Claude's question therefore outranks "Approve a recommendation".
8. **A returned proposal stays findable.** Opened without `?share=`, the Proposal screen looks up the engagement's current share, and if it has a draft the workspace opens it. This is the same lookup `?share=` triggers, and the same masking and revision checks apply. Navigating between stages and reloading both land on it.
9. **The question after a reload.** The share's server timeline already records "Question returned for update Q" (Task 6). When the current update R is later than Q, a short card says:
   - Claude asked a question about update Q, and update R has been shared since;
   - whether Claude has read update R yet;
   - Continue in Claude.

   It shows no question text or answer: neither is kept once the update is saved, and Stratovell doesn't reconstruct them. It never says the question was answered, because a later update doesn't prove that.
10. **Next step on the same page.** When the target is this page with a different query, the button updates the address in place. The page reacts to its own query: Accounts opens its review queue. The button then focuses the control that resolves the item: the queue's first action (`data-resolve`), else the anchor, else the heading. Readiness's Accounts link gains the `#holdings-review` anchor.

## What doesn't change
- **Engines, readiness and authority:** every engine, readiness check and gate, the evaluator, approval, the final-PDF route, approved versions and reprints.
- **Store and server:** the store and its version, the connector and its revision, consent and idempotency rules, and the masking.
- **Claude's authority:** Claude still can't approve. Connector decisions are added as `needs_review`, unapproved and out of the PDF, and only the advisor's actions approve recommendations or versions or issue documents. A test pins this.
- **Working without Claude:** the manual path works with no connector at all: Keep current, New recommendation and Approve.

## Contract impact (CONTRACT_IMPACT_CHECKLIST)
| Area | Impact |
|---|---|
| Engine and ordering | N/A: no calculation changes. Status and next step read existing engine output. |
| Desk and previews | N/A: the desk and the Recommendations preview are the same modules, moved. |
| Store paths | N/A: no store action changes. A test confirms connector drafts arrive unapproved. |
| Readiness | Affected (presentation only): `readinessTasks` hrefs. The Accounts link gains `#holdings-review`. Codes and counts are unchanged. |
| Copilot | N/A: snapshot and tools unchanged. |
| Backups, Transitions, Alternatives, Money semantics | N/A: nothing persisted or calculated changes. |
| Privacy and authority | Affected: no new storage of client information. The question card after a reload reads only the server's existing event timeline. Advisor authority is unchanged. |
| URL contract | Affected: `src/lib/legacyRoutes.ts` and `next.config.ts` redirects. Every old address is tested to land with its query. |

**Consumers checked:**
- Task 3's legacy map and its tests;
- `readinessTasks` hrefs and `stageHref`;
- the Copilot links: `reviewHref` (`/recommendations?view=draft&focus=`), `deskHref` (`/allocation-desk?...`), `questionHref` and `reviewUrl` (`/copilot?share=`);
- the GitHub sign-in return (`/copilot`);
- `/insights` (`?view=checks`);
- the Client objectives continue link (`/copilot?share=&update=1`);
- the meeting view and the PDF routes, which are unchanged.

## Tests, written first
- **`tests/proposalStatus.test.ts`:**
  - a table test, one row per status;
  - an open question outranks a returned draft and pending approvals;
  - Changed since approval outranks an earlier delivered version;
  - the header, the rail and Home show the same status for one state.
- **`tests/nextAction.test.ts` (extended):**
  - Claude's question outranks "Approve a recommendation";
  - a failed share leads with Retry;
  - Continue in Claude shows while waiting;
  - the manual path with no share.
- **`tests/nextStepTarget.test.ts`:** from `/engagement/portfolio/accounts` with a target of `/engagement/portfolio/accounts?review=1#holdings-review`, the step updates the query and focuses the review control, not the heading. The same path and query with no anchor focuses the heading.
- **`tests/legacyRoutes.test.ts` (updated):** the Proposal redirects, with query.
- **`tests/questionAfterReload.test.ts`:** the timeline (question at Q, update R) gives the card's lines. No question text, and no "answered".
- **`tests/claudeAuthority.test.ts`:** connector decisions arrive unapproved and out of the PDF; nothing in the connector path approves.
- **Browser (isolated origin):** Task 7b's end-to-end run, which reaches final delivery.
