# Final Usability Implementation Plan (real-Claude Okafor run, 16 Dec)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Claude-assisted proposal journey (statement → client discovery → Claude's proposal → advisor review → approval → delivery) convincing for the final demonstration, without relaxing any safeguard.

**Architecture:** Small, separate changes to existing screens, engines and connector text. No new calculation path, no rebalancing engine, no store migration. Every figure still comes from the shared engines in `src/engines/`.

**Tech Stack:** Next.js, TypeScript, Zustand, Vitest, Playwright (cloud only), `@react-pdf`.

**Spec:** The owner's 16 Dec instruction (eight areas, demo blockers vs commercial enhancements, smallest convincing scope) plus the evidence below. Status: **approved by the owner on 16 Dec subject to the binding corrections in each task's "Owner corrections" block. Where a correction and the plan text differ, the correction wins.**

---

## 1. What the real-Claude run showed, compared with the manual walkthrough

Production f4e6851, fictional "Okafor Household (Claude run, fictional)", desk targets Equity 60 / Fixed Income 35 / Cash 5. Claude used the owner's Use in Claude connector. The owner reviewed, approved and issued version 1.

| # | Finding | Manual walk | Real-Claude run | Effect on the intended experience |
|---|---|---|---|---|
| R1 | **Claude and the app disagree on concentrated positions.** The app flags only Apple, NVIDIA and Microsoft. Claude's evidence also flagged "Holding 4" (the VTI fund) as a blocking gap the advisor cannot see or answer. Cause: `concentrationKind` (src/engines/insightEngine.ts:347) recognises a fund only by its name (`FUND_NAME`) because no security type is recorded. The share replaces the name with "Holding 4", so the server treats the fund as a single company. | Not visible | Blocking gap, unanswerable | **Demo blocker.** Claude asked a question the advisor could not answer. |
| R2 | **Claude's question card cannot open "Concentrated positions".** `QUESTION_FIELDS` (src/copilot/tools.ts:996) lists only the core brief questions, so Claude fell back to "Securities to retain". The owner found the card unclear. Retain answers recorded as tickers (AAPL, NVDA, MSFT) don't light the matching chips. | Not visible | Owner: "unclear how to do that on the screen" | **Demo blocker** |
| R3 | **The approval screen is too complex.** The owner was slowed down on it. Each recommendation has an approval checkbox, a status dropdown that repeats it, a separate prose toggle that refers to a "math toggle" that doesn't exist, 31 lowercase types and a long form. | Same friction | Owner was slowed down | **Demo blocker** |
| R4 | **Claude can follow the advisor's targets but is told not to.** It read 60/35/5 and returned two funded groups with 6 trades, using only holdings already owned. Engine result: 60.1 / 35.0 / 4.9, both groups feasible. The connector text says "your weights are separate from the advisor's own targets". | Desk targets create no trades | Works, but only because I chose to follow the targets | **Demo blocker** (one-line instruction and review display) |
| R5 | Proposal page leads with Claude only. The manual path is hidden. | Yes | — | Blocker for item 1 |
| R6 | Firm and advisor details block approval late. The Firm page has unlabelled inputs and no way back to the proposal. They are re-entered for each client. | Yes | Same | Blocker for item 3 |
| R7 | Readiness pill shows "5 to resolve" before any statement. The same list appears three times (pill, Deliver, PDF tab). | Yes | Same | Blocker for item 4 |
| R8 | Client PDF is 23 pages of mostly boilerplate that doesn't apply to this household: cross-border tax, manually valued holdings, a tax-loss harvesting calendar. | Yes | Same (v1 issued) | Blocker for item 6 |
| R9 | Tax treatment shows "Not recorded" even for "IRA — Traditional". Eligible cash shows "No eligible cash chosen" on every account. Statement values must be confirmed again. | Yes | Claude's trades still verified | Blocker for item 2 (suggestions only) |
| R10 | On mobile, the pill and next-step text are cut off. Firm inputs have no labels. Accounts page has 59 small tap targets. Allocation desk is 9 screens long. | Yes | — | First two are blockers (item 7). Rest are enhancements. |
| R11 | Landing page has two Claude paths, one mentioning API keys. Allocation desk has its own "Stratovell AI" button. The built-in sample is also called "Okafor household". | Yes | Confused the run's naming | Blocker for item 8 |
| R12 | Industry exposure has 0% coverage. Profile records one person, not joint owners. Allocation desk on mobile. | Yes | Not needed by Claude | **Enhancement** |

**Can Claude use the advisor's targets and existing evidence to return complete, executable changes through the current connector? Yes. The run proved it.** `get_scope_overview` already shares `target_pct` and `drift_pts`. `propose_allocation` accepted 2 groups and 6 trades, within the 12-group, 6-per-group and 40-trade limits. The engines verified funding, and no new trade or rebalancing code was needed. Only two things need to change:
- the connector instructions, so Claude follows recorded targets (Task 2)
- the review screen, so the advisor can see that Claude followed them (Task 3)

Claude still picks the trades, the engines still check them, and the advisor still approves.

## Global Constraints

- Do not relax reconciliation, valuation, funding, tax, privacy, approval or historical-version safeguards. A suggested value is never recorded until the advisor confirms it.
- No separate rebalancing engine. No second calculation path in a page, hook, route or Copilot (CLAUDE.md).
- No store version change (STORE_VERSION stays 13). Any change to a persisted or shared contract gets an impact note first (docs/CONTRACT_IMPACT_CHECKLIST.md).
- Shares never carry client names, account numbers, addresses, dates of birth, statements or private notes. A derived flag such as "is a fund" is allowed. A security name is not.
- No GICS data, no paid data, no unverified OpenFIGI supplementary fields, no live AI key, no provider or model change, no metered call without the owner's instruction.
- Deferred: full CRM, cloud client storage, team permissions, proprietary risk scoring, new market data.
- All work and browser checks in the cloud on `*.localhost` origins or a preview deployment. Nothing runs on the owner's Gateway.
- Copy is plain English and sentence case. One name per action across the flow: "Approve version", "Issue to client", "Client proposal", "Advisor record".
- Required before review: `npm run typecheck`, `TZ=UTC npx vitest run`, `TZ=UTC npm run eval`, `npm run build`, plus a desktop and phone browser run of the Okafor journey. Report local and CI results, and passed and skipped tests, separately.

- Owner execution requirements (16 Dec, binding): focused draft PRs in dependency order (each task its own branch stacked on the previous); impact note committed before any shared-contract change; every discovered defect reproduced by a failing test before implementation; green CI and an independent Codex review per slice; one integrated, reviewed release package against current main; no merge or deploy until the owner approves the reviewed release SHA; no real Claude calls without owner approval; no roadmap expansion (commercial enhancements stay deferred).
- Do not build a proprietary rebalancing engine.

## Review Focus

- A fund whose type isn't recorded and whose name doesn't say "ETF" or "Fund" (for example "Vanguard 500 Index Admiral") must be classified the same way in the browser and in the share.
- A suggested tax treatment for an ambiguous account type ("Custom", "Joint", "Trust") must stay "Not recorded", with no suggestion.
- Old shares and drafts made before Task 2 must still open. Claude's earlier drafts stay readable and are not re-labelled.
- The one-step "Approve version" must refuse when any recommendation is ineligible, with the same reasons `bulkApproval.ts` gives today. It must not approve part of the set.
- A firm copied from another engagement must never copy client data. Only `advisor` and firm-branding fields are copied.

---

## 2. Priority order

**Smallest scope for a convincing final demo: Tasks 1 to 8.** Each is its own draft PR from `main`, in this order. Tasks 1 to 3 come first because the real-Claude run depends on them.

| Task | Owner area | Why it is in the demo |
|---|---|---|
| 1 Claude and the app agree on concentration; the question card can open it | 8 / connector | Claude asked an unanswerable question |
| 2 Claude follows the advisor's targets | connector | Makes "Claude prepares the trades" the default |
| 3 One-screen review and approval | 5 | Owner was slowed down here |
| 4 Two equal first choices on Proposal | 1 | Manual path hidden |
| 5 Suggestions from the statement, confirmed by the advisor | 2 | Saves about 10 clicks on Okafor |
| 6 Firm setup once, with a way back | 3 | Late blocker on every client |
| 7 Readiness that fits the step | 4 | Premature and repeated warnings |
| 8 Concise client proposal, mobile and accessibility fixes, one Claude entry point, distinct sample | 6, 7, 8 | Visible in the demo |

**Later commercial enhancements (not in this plan):** full recommendation form redesign; terminology pass on every screen; industry classification from a licensed source; joint owners; allocation desk and accounts page on mobile; firm-level PDF templates; saving a firm profile server-side; CRM, cloud storage, team permissions, risk scoring and market data (deferred by the owner).

---

### Task 1: One concentration rule on both sides; question card can open it

**Owner corrections (binding):** Establish identical concentration evaluation in Stratovell and in Claude's authorized evidence. Respect verified classifications (an advisor-verified or recorded classification wins over the name heuristic), preserve unknowns (an unknown type is never assumed to be a fund) and privacy (no names or identifiers beyond what the sharing mode already allows), and support stable holding references. Every question Claude is permitted to ask (every value in `QUESTION_FIELDS`) must be answerable through the interface: either the card opens a working editor for it, or it is removed from the permitted list. Tests must cover old shares (made before this change), both sharing modes, ambiguous identifiers (same ticker or name on different securities, missing identifiers) and multi-account holdings (the same security in two accounts).

**Files:**
- Modify: `src/copilot/connectorInputs.ts` (add a derived `fund: boolean` to each shared holding, computed in the browser)
- Modify: `src/engines/insightEngine.ts` (`concentrationKind` reads `fund` when present)
- Modify: `src/copilot/tools.ts:993-996` (`QUESTION_FIELDS` adds `"concentrations"`)
- Modify: `src/copilot/questionFields.ts`, `src/components/engagement/questionCardState.ts` (open `ConcentrationsField` on the card)
- Modify: `src/components/profile/DiscoveryExtendedFields.tsx` (retain chips match by ticker or name)
- Impact note: `docs/` per CONTRACT_IMPACT_CHECKLIST (shared holding shape; TOOLS_VERSION bump)
- Test: `tests/connector/concentrationParity.test.ts`, `tests/copilot/questionFields.test.ts`, `tests/profile/retainChips.test.tsx`

**Interfaces:**
- Produces: `concentrationKind(h: Pick<Holding,"assetClass"|"assetType"|"subAssetClass"|"assetName"> & { fund?: boolean })`. `fund === true` returns `undefined`.
- Produces: `isFundLike(h: Holding): boolean`, exported from insightEngine.ts. It is the existing fund test (assetType, subAssetClass `reit`, `FUND_NAME`) used by both sides.

- [ ] **Step 1: Write failing tests**
```ts
test("shared Okafor copy flags the same concentrated positions as the browser", () => {
  const ws = okaforFixture(); // 14 holdings, VTI 13.9%, no assetType recorded
  const browser = concentratedPositions(normalize(ws)).map((p) => p.holdingId);
  const shared = concentratedPositions(normalize(serverViewOf(buildShare(ws, "private")))).map((p) => originalIdOf(p.holdingId));
  expect(shared).toEqual(browser); // AAPL, NVDA, MSFT only
});
test("evidence lists no blocking concentration gap once AAPL, NVDA, MSFT intents are recorded", () => {
  expect(clientEvidence(serverViewOf(buildShare(okaforWithIntents(), "private"))).gaps.filter((g) => g.blocking)).toEqual([]);
});
test("question card fields accept concentrations", () => {
  expect(questionFields({ text: "Intent for Apple?", fields: ["concentrations"] })).toEqual(["concentrations"]);
});
test("retain chips light for answers recorded as tickers", () => { /* securitiesToRetain ["AAPL","NVDA","MSFT"] → 3 chips aria-pressed=true, VTI false */ });
```
- [ ] **Step 2:** Run `TZ=UTC npx vitest run tests/connector/concentrationParity.test.ts tests/copilot/questionFields.test.ts tests/profile/retainChips.test.tsx`. Expected: 4 FAIL. Parity lists Holding 4 extra.
- [ ] **Step 3:** Implement as listed. The share adds only the boolean, never the name. Bump `TOOLS_VERSION`.
- [ ] **Step 4:** Run the same tests. Expected: PASS. Then run the full suite.
- [ ] **Step 5:** Commit the impact note first, then the code.

### Task 2: Claude follows the advisor's recorded targets

**Owner corrections (binding):** Claude follows valid recorded advisor targets unless reviewed client evidence conflicts. Show target versus calculated proposed allocation using the existing engine (no new calculation path). Only describe a proposal as aligned when it meets an explicit, documented tolerance (document the tolerance value and where it is defined, in code and in the impact note). Explain any remaining deviation and any conflicting client constraint (for example a retained security or a restriction that prevents reaching the target). Invalid targets (not totalling 100, unvalued scope, classes not in scope) are not "valid recorded targets".

**Files:**
- Modify: `src/server/connector/connector.ts` (CONNECTOR_INSTRUCTIONS step 3), `src/copilot/agent.ts:32`, `src/copilot/tools.ts:1566` (propose_allocation description)
- Modify: `src/engines/allocationProposal.ts` (add `followsTargets` to the decision result)
- Test: `tests/connector/instructions.test.ts`, `tests/engines/allocationProposal.followsTargets.test.ts`

**Interfaces:**
- Produces: `followsTargets: { targets: Record<string, number>; proposed: Record<string, number>; maxDiffPts: number } | null` on the decision result. It is `null` when no targets are recorded. Task 3 displays it.

New instruction text for step 3, used word for word in all three places:
> "3. If the scope overview shows the advisor's target mix, use it as proposed_weights unless the reviewed brief contradicts it; if you depart from it, say which answer requires that in client_basis. With no recorded target, the weights are your judgment. The engines calculate what the actions achieve and any gap. Never invent a security, price, fee or tax result."

- [ ] **Step 1: Write failing tests:** the three texts contain "use it as proposed_weights" and do not contain "separate from the advisor"; `followsTargets` for Okafor 60/35/5 with the run's 6 legs gives `maxDiffPts <= 0.2`; with no targets it is `null`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Text only plus one derived field. Limits stay 12, 6 and 40. No trade generation.
- [ ] **Step 4:** Run. Expected: PASS. Run `TZ=UTC npm run eval`. Expected: unchanged scores.
- [ ] **Step 5:** Commit.

### Task 3: One-screen review and approval of Claude's proposal

**Owner corrections (binding):** Simplify both the Claude draft card and the Recommendations page. Do NOT automatically include previously excluded prose in the client PDF: the advisor's existing include/exclude control over client-facing versus internal information is preserved (it may be relabelled in plain English, e.g. "Show in client proposal", but never removed or defaulted on for existing records). Group recommendation types without removing any type or functionality. Use expandable details and one clear review-and-approval action. Batch approval and version creation must be atomic (all or nothing), revalidated at confirmation time against the current workspace (not the state when the dialog opened), and unable to bypass any existing safeguard (every per-recommendation and version gate still applies).

**Assumption to confirm in review:** I think the screen that slowed the owner down was Recommendations, where each recommendation has its own approval checkbox, status, prose toggle and form. If it was Claude's draft card on Stratovell AI, the same task applies with the card as the starting point.

**Files:**
- Modify: `src/components/copilot/AllocationProposal.tsx`. The top of the card shows a plain summary: "Follows your targets: 60 / 35 / 5 → 60.1 / 35.0 / 4.9". Below it, one line per group in plain English ("Account 1: sell $567,625 of Holding 4 and $41,250 of Holding 5; buy $608,875 of AGG"). Evidence and working paper move behind "Show working". One primary action: "Add to proposal".
- Modify: `src/app/recommendations/page.tsx`. Remove the status dropdown; the approval checkbox is the one state. Remove the prose toggle and its "math toggle" text; the client-facing control is kept (see Owner corrections). Replace the 31 lowercase types with 6 sentence-case groups. Default view is a short list, one row per recommendation, with Edit on demand. One "Approve version" button runs the existing `bulkApproval` eligibility and the version approval together, behind one confirmation.
- Modify: `src/engines/bulkApproval.ts` (add `approveVersionPlan` combining eligibility and version checks; no rule changes)
- Test: `tests/engines/bulkApproval.version.test.ts`, `tests/recommendations/simplePage.test.tsx`

**Interfaces:**
- Consumes: `followsTargets` (Task 2)
- Produces: `approveVersionPlan(ws): { ok: true; ids: string[] } | { ok: false; reasons: string[] }`. It returns `ok: false` with every reason when any recommendation is ineligible.

- [ ] **Step 1: Write failing tests:** for the Okafor fixture after "Add to proposal", `approveVersionPlan` returns `ok: true` and 6 ids. With one recommendation missing a funding source it returns `ok: false` with that reason and approves nothing. The page renders no `select[name=status]` and no text "math toggle".
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Use the frontend-design skill and keep the navy and gold identity.
- [ ] **Step 4:** Run. Expected: PASS, full suite green. Browser check: from Claude's draft to approved version 1 takes no more than 4 clicks on desktop. The owner's run took many more.
- [ ] **Step 5:** Commit.

### Task 4: AI-assisted and manual creation as equal first choices

**Owner corrections (binding):** Present "Prepare with Claude" and "Build it myself" as prominent first choices. Preserve every working connection route (Use in Claude connector, hosted/API path, sample, review links) and all existing functionality.

**Files:** Modify `src/components/copilot/ProposalStart.tsx`, `src/components/proposal/ProposalStage.tsx`. Test: `tests/proposal/startChoices.test.tsx`.
- [ ] Test first: with no recommendations, the Proposal stage shows two equal buttons, "Prepare with Claude" and "Build it myself". "Build it myself" opens Recommendations › Add. Run, expect FAIL, implement, expect PASS, then commit.

### Task 5: Suggestions from the statement, confirmed by the advisor

**Owner corrections (binding):** Suggest account tax treatment only when the available evidence supports it (an unambiguous recorded account type). Ambiguous account labels ("Custom", "Joint", "Trust", free text, unknown) must not imply any tax treatment. Cash suggestions stay account-specific, currency-correct (the cash's own currency, with existing FX rules) and subject to advisor confirmation and all existing funding rules. Move confirmation of eligible, reconciled statement values into import review without weakening validation: values that fail reconciliation or validation are not eligible and still need the existing confirmation.

**Files:**
- Modify: `src/engines/taxFacts.ts`. Add `suggestedTaxTreatment(accountType): AccountTaxTreatment | null`, with ira_traditional, 401k and 403b → tax-deferred, roth_ira and roth_401k → tax-free, brokerage → taxable. "custom", "joint", "trust" and unknown types → `null`.
- Modify the accounts screen component that renders "Not recorded": show "Suggested: Tax-deferred · Confirm". Nothing is saved until Confirm.
- Eligible cash: where an account holds a cash line, suggest "Use this account's cash ($962)" with Confirm. Nothing is saved until Confirm.
- Statement values: one "Confirm statement values as of <date>" action at the end of import review, recorded with the advisor confirmation the current bulk confirm already uses. Same record and same gate, one step earlier.
- Test: `tests/engines/suggestedTaxTreatment.test.ts`, `tests/accounts/suggestions.test.tsx`

- [ ] Tests first: the type mapping table, including the null cases; a suggestion never changes readiness until confirmed; Confirm writes the same record as a manual choice. Then FAIL → implement → PASS → commit. Impact note first, because tax and funding readiness consumers read these records.

### Task 6: Firm and advisor details once, with a way back

**Owner corrections (binding):** Reuse the existing firm-copy functionality (the Firm page already says firm details "stay in place when you start a new client"; find that mechanism and extend it) rather than creating a duplicate mechanism. Provide early, reusable firm setup, accessible input labels and a safe return to the correct engagement (the return target is bound to the engagement it came from and is a same-origin path; switching engagements must not return into a different client).

**Files:**
- Modify: `src/engines/engagements.ts`. A new engagement copies `advisor` and firm-branding fields from the most recently saved engagement. Workspace shape does not change.
- Modify: `src/app/firm-branding/page.tsx`. Visible labels on every input. A "Back to <step>" bar driven by `?return=`.
- Modify: the readiness task link for firm details so it passes `?return=`.
- Test: `tests/engines/engagements.firmCarry.test.ts`, `tests/firm/returnLink.test.tsx`

- [ ] Tests first: a new engagement after Okafor has the same firm and advisor fields and no client, holdings or notes. Every Firm input has an accessible name. A `return` URL that isn't a same-origin path is ignored. Then FAIL → implement → PASS → commit.

### Task 7: Readiness messages that fit the step

**Owner corrections (binding):** Make readiness guidance contextual. Preserve manual-entry workflows, existing engagements, Keep current, historical versions and Claude questions. No change to the underlying readiness or issuance gates (same blockers, same final-PDF route refusals).

**Files:** Modify `src/components/proposal/readinessNudge.ts`, `src/components/proposal/ReadinessPanel.tsx`, `src/engines/nextAction.ts`, `src/app/pdf-preview/page.tsx`. Test: `tests/proposal/readinessContext.test.ts`.
- [ ] Tests first:
  - With no statement imported, the pill reads "Start by adding a statement" and shows no count.
  - The full readiness list renders only on Deliver. The PDF tab shows one line linking to it.
  - Every gate in `complianceEngine` is unchanged: same blockers and same refusal in the final-PDF route.

  Then FAIL → implement → PASS → commit.

### Task 8: Concise client proposal; mobile and accessibility; one Claude entry point; distinct sample

**Owner corrections (binding):** Produce a more concise, relevant client PDF while preserving all necessary disclosures and the full advisor record. Never treat missing evidence as proof of inapplicability: a section is omitted only when recorded evidence shows it does not apply (e.g. every holding's currency and country are known and in the base; no holding is manually valued; cost basis is recorded for every taxable lot and no unrealised loss exists); unknowns keep the section. Previously approved versions must reprint exactly as approved (the omission rules apply only to versions approved after this change; frozen versions keep their section set). Fix the proposed mobile and accessibility issues, consolidate redundant Claude entry points without breaking deep links (old URLs and anchors keep working or redirect), and adopt "Harrow household" as the clearly fictional sample. Do NOT add client or household names to backup filenames (keep or generalise the existing name, e.g. `stratovell-backup-<date>.json`).

**Files:**
- Modify: `src/engines/pdfDocuments.ts`, `src/engines/proposalStory.ts`, `src/pdf/templates/ProposalPdfTemplate.tsx`. Leave out sections that don't apply: cross-border tax only with non-base currency or country holdings; manually valued holdings only when some exist; tax-loss harvesting only with a taxable unrealised loss. Required disclosures are always kept. The Advisor record is unchanged.
- Modify: the readiness pill and next-step bar components, so text wraps on phones and no longer truncates.
- Modify: `src/app/page.tsx`, so one Claude path leads and the API-key option moves under "Other ways to connect". Modify `src/app/allocation-desk/page.tsx` to remove its separate "Stratovell AI" button.
- Modify: `src/engines/sampleSession.ts`. Rename the sample to a different fictional household, "Harrow household" (clearly marked fictional), per the owner.
- Modify: `src/engines/workspaceBackup.ts`. Change the backup filename to `stratovell-backup-<date>.json` (no client names).
- Test: `tests/pdf/conciseClientPdf.test.ts`, `tests/landing/oneClaudePath.test.tsx`, `tests/engines/sampleSession.test.ts`

- [ ] Tests first:
  - For Okafor (USD only, no manual values, no taxable losses), the client PDF has no "Cross-border", "manually valued" or "harvest" sections and keeps every disclosure heading.
  - The page count drops from 23 to 12 or fewer. Recorded, not asserted, because fonts vary.
  - The Advisor record bytes are the same apart from the date.
  - The landing page has one primary Claude call to action.
  - The sample household name differs from "Okafor".

  Then FAIL → implement → PASS → commit.

---

## 3. Final demo acceptance (after Tasks 1 to 8, on a preview deployment)

1. On a phone and a desktop: start a new fictional engagement → import the Okafor statement → confirm statement values once → confirm the suggested tax treatments and eligible cash → finish discovery.
2. Prepare with Claude, after the owner authorizes the share and any metered call. The scope overview shows 60/35/5. Claude returns changes with **no** blocking gap. Any question Claude asks opens the right field.
3. Review on one screen ("Follows your targets"), Add to proposal, Approve version (one confirmation). Firm details are already filled from setup.
4. Issue the client proposal (concise) and download the Advisor record (complete).
5. Video recording stays paused until the owner confirms this run.

## Plan self-review

- **Coverage:** owner areas 1→T4, 2→T5, 3→T6, 4→T7, 5→T3, 6→T8, 7→T6 and T8, 8→T1 and T8. Target-allocation assessment → §1 and T2.
- **Safeguards:** each task that touches tax, funding, valuation, approval or the share keeps the existing record and gate and adds a test that the gate is unchanged.
- **Deferrals:** all are respected. Enhancements are listed in §2 and not planned here.
