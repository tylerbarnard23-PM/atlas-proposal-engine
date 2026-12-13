# Task 9: redesign cleanup (impact note, written before code)

Stacked on the review corrections (#152, `claude/redesign-corrections` at `574f6e1`). This is its own draft PR. Nothing
here is merged, migrated or deployed without the owner's approval.

## Scope

The plan's Task 9 only removed the prototype. The prototype was never merged (#142 stays unmerged), so nothing in
`src/prototype`, `src/app/prototype`, `src/components/prototype` or `tests/prototype.test.ts` exists here. The owner's
13 Dec request widens the task. Ruling: the owner's scope applies (links, redundant code, status presentation, a review
of every screen, desktop and mobile). The plan's "no behaviour change" line yields to that request where a screen shows a
contradiction or an unnecessary step.

## Changes

1. **Internal links go straight to the four stages.**
   - About 70 links, Location headers and engine `href`s still point at replaced addresses (`/copilot`, `/review`,
     `/recommendations`, `/client-objectives` and others). Each costs a redirect.
   - They become the stage addresses through `stageHref`/`sectionHref`, the one map in `src/lib/legacyRoutes.ts`.
   - A guard test fails on any new literal legacy address in `src`, with one allowlist:
     - `reviewUrl` in `src/server/connector/connector.ts` (`/copilot?share=…`) is the link Claude conversations already
       hold, so it keeps its address;
     - OAuth and MCP endpoints aren't legacy addresses.
   - **Preserved.** Every redirect in `next.config.ts` stays, so bookmarks, old review links, `?share=` and `?update=1`
     links, and `#anchors` keep working. `/insights` joins the same map (Proposal, `?view=checks`) instead of a page that
     redirects twice.
2. **Redundant code removed.**
   - **`src/app/copilot/page.tsx`.** It's unreachable because `/copilot` redirects to the Proposal screen, which renders
     the same workspace through `ProposalStage`. Its two render tests move to `ProposalStage`.
   - **`src/app/insights/page.tsx`.** Replaced by the map entry.
   - **`aiWorkFacts`.** A second derivation of the proposal's work facts beside `workFactsOf(proposalFacts)`. Its tests
     move to the engine path.
   - **Unused exports:** `workUnderway` and `StatPill`.
   - Utility exports used only by tests are left alone (not redesign leftovers).
3. **Status presentation.** Status, next action, pill and markers already come from `proposalStatus`, `nextAction` and
   `deliverState` (#152). Screens that restate a status in their own words are checked against those engines in the
   screen review below, and corrected where they disagree.
4. **A recommendation written on the Proposal screen joins the working proposal.**
   - Today a recommendation saved from the editor (for example a reasoned Keep current) is outside the open working
     draft. It doesn't count in the proposal until the advisor finds the allocation desk and ticks In draft.
   - On the Proposal screen, a new recommendation joins the open working draft when it's saved, using the existing
     `setDraftMember`. Existing records keep their membership.
   - Records in another alternative are never moved.
   - Nothing is approved by this, and nothing new is stored.
5. **Sharing after a version is issued.**
   - Once a version is issued, the Proposal screen's primary becomes Stop sharing and the share control isn't shown.
   - An update made afterwards can't be shared from Proposal. While a share exists and the workspace has unshared
     changes, the share control stays available.
6. **Phone top bar.** The client name truncates to two letters at phone width. It gets the room the pill and menu leave.
7. **Claude's tool descriptions state the enforced limits.**
   - `propose_allocation` says "up to 4 funded implementation options". The engine allows at most
     `MAX_DRAFTS_PER_RUN` (5) records per decision: the strategy plus 4 trade legs in total, where a group with a sale
     and a purchase uses 2.
   - `draft_recommendation`'s limit counts the strategy and legs of an allocation decision already returned in the same
     request.
   - The descriptions and the agent prompt say exactly this, from the constant.
   - Run provenance records the text in use, so `TOOLS_VERSION` and the allocation task version get a new date.
     Saved records read the task by its prefix (`draftedInAllocationTask`), so no saved record is reinterpreted.
   - The limit itself is unchanged; raising it is the owner's separate decision.
   - Noted for that decision: the decision's own check counts only its own records, so drafts saved earlier in the same
     request aren't counted against it.
8. **Screen review.** Every stage and section is captured at two states, desktop and phone, on the fictional Okafor
   household:
   - the first visit after the statement upload;
   - version 1 issued, with new work underway.
   
   Findings are recorded below with what changed.

## Not changed

- No persisted field, store version, migration, backup schema or snapshot fingerprint.
- No server table, connector contract, consent rule, revision control or approval gate.
- No calculation engine.
- Historical approved versions and their PDFs are read as before.
- External URLs keep working through the redirects.
- Claude still can't approve, issue or present anything.

## Consumers checked

- Every file in the link inventory, and `next.config.ts` redirects.
- `StageSection`, `ProposalStage`, `CopilotWorkspace`/`ProposalStart` and the recommendations page (editor save).
- The allocation desk, `useNextAction` and the Deliver page.
- `ReadinessPill` and `Topbar`.
- `src/copilot/tools.ts`, `src/copilot/agent.ts` and the eval (prompt and tool text).
- Tests that import the removed pages.

## Screen review findings

(Filled in as the review runs.)
