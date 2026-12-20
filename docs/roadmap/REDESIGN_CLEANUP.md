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

The run (`docs/evidence/redesign-cleanup-2026-12-13/run.cjs`) captures all 11 screens (Home and the ten stage
sections) at two states: after the portfolio review, before any proposal; and with version 1 issued while a further
recommendation waits for approval. Desktop is 1440 wide; the phone is an iPhone 13. Every finding below was fixed with
a test that failed first (`tests/redesignCleanup.test.ts`, "screen review", and `tests/firstVisit.test.ts`).

| # | Screen | Finding | Fix |
|---|---|---|---|
| S1 | Proposal | With version 1 issued and the Claude draft already added, a gold notice said "this proposal can't be added" and asked to share the update. The draft card below it said the draft was added. | The notice follows the draft card's own phase (`staleShareNotice`, from `previewPhase`). A draft already in the workspace is never called stale. |
| S2 | Proposal, allocation desk, warnings | Text sent the advisor to "Recommendations" and "Review", which are now steps of Proposal and Deliver. | "Review and approve" links, "under Review and compare", "on the Proposal screen", "In Deliver". A test scans `src` for the old phrases. |
| S3 | Proposal | "Try with a sample (no sign-in)" showed while Claude was connected to the advisor's own engagement. It starts nothing there. | Hidden while this engagement has a current share. |
| S4 | Home, Approve & present, PDF, Contents | The readiness panel offered "Approve a version" while a recommendation waited, or after the version was issued. That contradicted the next step shown above it. Home also had two "Open proposal" buttons. | The panel states the checks only; the next-step bar carries the action. Home's header button is removed; its status chip already links to Proposal. |
| S5 | Client goals, onboarding, sample banner | Buttons said "Continue to Stratovell AI", but the navigation calls that screen Proposal. | "Continue to Proposal". The model-facing name "Stratovell AI" is unchanged, because it is recorded provenance. |
| S6 | Statements, Statement check, PDF | Page titles ("Import Center", "Source review & field mapping", "PDF Preview & Generation") differed from their tab names. | Each title is now its tab's name. |
| S7 | Readiness items | Their "Fix in …" labels named old pages ("Import Center", "Client Profile", "Review & present"). | Stage and section names, e.g. "Portfolio › Statements". |
| S8 | Top bar, phone | The client's name was cut to two letters. | On a phone the name keeps its width (up to 55% of the screen); the pill truncates, with its full text as its title. |
| S9 | Top bar, Home, Statements | "1 accounts" in the top bar; "flag(s)", "holding(s)" and "account(s)" on Home and the statement summary. | Counts read as words: "1 account", "2 holdings", "15 flags across the portfolio". |

Checked on every screen at both states, desktop and phone:
- no link to a replaced address;
- no sideways scrolling;
- the client's name shown whole;
- one pill and one next action.

Results are in `after/*-results.json`.

Seen and left as they are:
- The proposal PDF still writes "holding(s)" and "recommendation(s)" in its key findings. It is the client document, pinned by the valuation baselines, so its wording is left to a separate PDF wording pass rather than changed in a screen review.
- ~~The allocation desk's "Stratovell AI" button opens the in-page assistant panel, which keeps its name.~~ Superseded by final usability task 8b: the desk no longer has that button or panel; chat with Claude now lives in the Proposal stage's Claude workspace (`/engagement/proposal`).
- Deliver shows "Open Proposal" both in the next-step bar and in the "New work in Proposal" note. The note explains why version 1 stays issued, so the link there is in context.
- Client Profile carries "Start a new client" and "Restore sample data". They belong to multiple-client management, the next phase, which replaces them with the client list.
