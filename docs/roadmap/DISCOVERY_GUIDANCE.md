# Discovery guidance: finish the required questions without training

Owner request, 15 Dec 2026, after the production walkthrough: the next step read "Complete 3 required discovery
questions" and its "Show me" button only ringed the whole questionnaire card. Nothing named the three questions, what
was missing from each, or where to type. This is a usability change to Client › Goals, not an architectural one.

Before (released main d979b4c, fictional Okafor household, three required questions open):
`docs/evidence/discovery-guidance-2026-12-15/before/` (desktop `d-*`, mobile `m-*`). The next-step button focused
`#client-discovery` (the whole card); the first section on screen was Household and finances, where nothing is required.

## Contract impact note (written before the first code change)

Per [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md). The change reads the discovery evaluator; it adds no
rule, writes nothing new and changes no gate.

| Area | Impact |
|---|---|
| Engine and ordering | **N/A.** `src/engines/clientDiscovery.ts` is not edited: question definitions, requirements, conditions (`CONDITIONS`), `SATISFIED_BY`, `requiredDiscovery`, `reviewBlockers`, `discoveryOverview`, risk methodology and wording are unchanged. |
| Readiness | **Affected, wording and links only.** `client_discovery` is still the same compliance check computed by `complianceEngine` from `requiredDiscovery`; the count is unchanged. `readinessTasks.ts` gains a button label per item (`action`) and the discovery item links to the guided view (`/engagement/client/goals?discovery=guided#discovery-guided`) instead of the whole card. Evidence: readiness tests still pass with the same codes and counts; a new test pins the outstanding list's length to the evaluator's open required items and to `discoveryTaskFacts().blocked`. |
| Outstanding list | **New view, derived only.** `src/components/profile/discoveryGuidance.ts` maps each required `OverviewQuestion` whose `issue` is not null (from `discoveryOverview`) and the evaluator's `reviewBlockers` into: what is missing (the evaluator's own sentence), the kind of work (answer, information, rationale, review), a plain status and the field to focus. It never decides whether an item is open; it only explains items the evaluator already lists. |
| Store paths | **N/A for the schema.** No new store, slice or persisted field; the store version is unchanged. Guided mode reuses `DiscoveryField` editors and the existing actions (`setDiscoveryAnswer`, `setDiscoveryState`, `setDiscoveryClarification`, `setDiscoveryNotDiscussed`, `recordDiscoveryReview`), which already save on every change. A per-question "Mark reviewed" calls the existing `recordDiscoveryReview([q])`, only on the advisor's click, and only where `reviewBlockers` allows it (same rule as "Review section"). Save & next never reviews, answers or assigns a level. The view's mode and current question live in the address (`?discovery=guided&q=…`), not in storage. |
| Copilot / Claude evidence | **N/A.** No change to `src/copilot/`, the connector, share projection, evidence refs or `TOOLS_VERSION`. The same stored answers and reviews produce the same brief. Evidence: existing share/evidence suites unchanged and green; the acceptance run completes discovery through guided mode and compares the brief Claude's test client receives. |
| Backups | **N/A.** No persisted shape change. |
| Transitions | **N/A.** No holding, account or recommendation reference changes. |
| Alternatives | **N/A.** |
| Money semantics | **N/A.** No amounts, currencies or FX touched. |
| Privacy and authority | **Unchanged.** Fictional Okafor data only; no new service, key or provider; the advisor still records every answer, Unknown/Declined note, rationale and review. Client isolation is untouched (the questionnaire reads the active engagement's client only). |
| Final-PDF route and approvals | **N/A.** Approved versions, PDF history and historical approvals are not read or written by this change. |

Consumers checked: `client-objectives/page.tsx` (Client › Goals), `onboarding/goals/page.tsx`, `QuestionCard` (reuses
`DiscoveryField`; keeps its own plain editor because it has no overview context), `ShareStatus` and readiness links to
`#dq-<question>` (still land on the question, now expanding its section first), `ClientBriefPanel`, `AnalysisInputs`,
`NextStep`/`ReadinessPill`, launch and acceptance scripts (testids kept: `discovery-progress`, `record-review`,
`review-section-*`, `continue-to-ai`, `continue-to-share`, `prepare-with-claude`, `objectives-status`, `goals-status`,
`section[data-question]` and its data attributes, `#dq-*` field ids).

## What changes for the advisor

1. **Outstanding questions, at the top.** One row per open required question, in questionnaire order: the question,
   its section, a plain status, what is missing (the evaluator's sentence without the question's name), and one
   specific action ("Answer", "Add the reason", "Add rationale", "Add details", "Review"). The action opens the section,
   scrolls to the exact field, rings the question and focuses the input that resolves it (the level buttons, the years
   field, the Unknown note, the rationale box, the missing behaviour answer or concentration intent, or "Mark reviewed").
2. **Two modes.**
   - *Finish required questions* (guided): one outstanding question at a time with "3 required questions left", the overall count,
     what is missing, related answers already on file (for example willingness and capacity beside the overall
     assessment), the question's normal editor, and a prominent **Save & next**. Answers save as they are typed, so a
     reload or switching modes loses nothing. Review stays an explicit "Mark reviewed" click.
   - *View full questionnaire*: every section, freely editable.
3. **Plain statuses** on every question in the questionnaire: **Required** (missing information), **Needs review**
   (answered, not reviewed, or changed since review), **Complete** (answered and reviewed), **Optional** (doesn't block).
   Unknown and Declined keep their current behaviour and notes; conditional questions (concentrations, retirement)
   appear and become required exactly as the evaluator says.
4. **Sections** collapse and expand. A section with open required questions starts expanded; a complete one starts
   collapsed with its completion shown on the header ("Complete", "2 of 4 required complete", "Nothing required").
   Inside a section, required questions come first and recommended or optional ones sit in their own group labelled as
   never blocking. An **Outstanding only** filter shows just the open required questions.
5. **One count and one primary action.** The questionnaire shows one count ("9 of 12 required questions complete").
   The redundant counts (the page status line, the side-nav ticks, the footer tally) go. While questions are open the
   page's primary action is **Finish required questions**; drafting stays available as a secondary "Draft a preliminary
   proposal" link, labelled as drafting, with approval still locked by readiness. When required discovery is complete,
   **Continue to Proposal** is the primary action. The next-step bar's generic "Show me" becomes the item's own action
   ("Finish required questions", "Confirm values", "Review rates", …). Routine guidance is one line; the longer
   explanation is behind "How this works".

## Settled during implementation

- **What remains after review.** For an answered but unreviewed question, the evaluator reports only "not reviewed",
  because it checks coverage after review (for example concentrations with an intent for one position of three). To
  say precisely what is still needed, `discoveryGuidance.afterReview` asks the same evaluator what it would report if
  that one question were reviewed: `requiredDiscovery(recordReview(client, epoch, [q]), facts)` on a copy. Nothing is
  written; the row then reads "Add details: No intent recorded for NVIDIA Corporation, Microsoft Corporation. Then
  review it." The outstanding list and its count are still the evaluator's open items.
- **Mark reviewed stays on the question.** Guided mode moves on only when the advisor chooses Save & next.
- **One count.** The full Client brief card no longer repeats "N of M answered"; the compact brief on Proposal keeps it.
- **One primary action in guided mode.** Once the guided view is open, the next-step bar keeps its label ("Complete 4
  required discovery questions") and drops its button, because Save & next is the primary action there
  (`viewAlreadyOpen` in `src/lib/nextStepTarget.ts`, only for the `discovery` view key; Accounts `?review=1` keeps its
  button). The bar now reads the address with `useSearchParams` inside its own Suspense boundary in `Workstation`.

## Codex review of a2b2028: two P2 corrections (16 Dec)

Reproduced in a real browser on the a2b2028 build (`codex-p2.cjs`, results in `docs/evidence/discovery-guidance-2026-12-15/p2-red/`) and in
unit tests before any fix.

1. **Reset controls were chosen as destinations.** For an answered but incomplete question (behaviour answered in part,
   concentrations with one intent of three) the first group without a pressed button was the "Not discussed yet" group,
   so the outstanding action and guided mode focused that reset control; Enter on it cleared the recorded answer. Fix:
   choice buttons mark reset choices (`notChoice`, including "Not assessed yet") and the "None" shortcut that replaces a
   list. Navigation picks, in order: the first missing single choice that is neither a reset nor a shortcut (a group
   whose reset choice is unpressed belongs to an answered question and is skipped whole); then an empty field; then any
   remaining choice except a reset. The selection rule is a pure function (`missingChoice`, `fallbackChoice`) tested
   for each question shape.
2. **Unassessed risk profile: rationale before level, and lost.** With "Not assessed yet" pressed the level group was
   skipped and the empty rationale took focus; text typed there lived only in the editor's local state and was lost on
   Save & next, navigation, a mode change or a reload. Fix: the level choice comes first (rule above), and the rationale
   (and the reconciliation note) is locked until a level is chosen, with "Choose a level first. The rationale is saved
   with it." Once a level exists, every keystroke is saved through the existing `setDiscoveryAnswer`, as before.

Verified on the corrected build: `codex-p2.cjs` 13/13 on desktop and mobile (11 failed on a2b2028); the acceptance
suite `after.cjs` 36/36 on each device; `compare.mts` gives identical share inputs, preview and saved discovery for
released main, this branch and guided completion on both devices (all captured the same day); and `approvals.cjs` opens a
workspace issued on released main with version 1 still issued under the same fingerprint and its approval data
unchanged.

No change to question definitions, requirements, the evaluator, risk methodology (the advisor still chooses the level
and writes the rationale; nothing is defaulted), the store schema, sharing or approvals.

## Not changed

Questionnaire definitions and required-answer policies; risk methodology; Claude evidence references and sharing
contracts; calculation engines; saved workspace schemas and historical approvals; readiness and approval safeguards;
client isolation and privacy protections. No roadmap expansion; Video 2 stays paused.

## Acceptance (fictional Okafor household, desktop and mobile)

Script `docs/evidence/discovery-guidance-2026-12-15/after.cjs`, screenshots and a short screen recording in the same
folder. It demonstrates: every outstanding required question is listed; each link lands on its exact field; all required
discovery can be completed in guided mode; counts follow answers and reviews; a conditional requirement and a changed
answer update the list; answers survive reloads and mode switches; optional questions never block; completed discovery
leads to Proposal; the brief Claude's test client receives matches the full-questionnaire path; existing workspaces and
approvals are untouched.

## Confirm & next (20 Dec): contract impact note (written before the first code change)

Design and findings: `docs/superpowers/specs/2026-12-20-discovery-confirm-next-design.md`.

**What changes.** One review rule, `reviewCompletes(client, question, facts)` in `src/engines/clientDiscovery.ts`:
a review is accepted only when it would leave the question complete in the existing evaluator (`requiredDiscovery` on a
reviewed copy), and never past a review blocker. Optional, recommended and conditional questions keep their existing
rule. New store action `confirmDiscoveryAnswer(question, answerHash)`: re-checks the rule and the answer fingerprint
against fresh state, then records the review with the existing `recordReview`. `recordDiscoveryReview(list)` reviews
only listed answers the rule accepts. The guided step's primary action becomes Confirm & next.

**Consumers checked.**
- Mark reviewed, Review section and Review all ready answers now share the rule.
- Share the update's fix (`shareFix.ts`) calls `recordDiscoveryReview()` with no list: unchanged.
- Claude's question card (`answerReviewed`) is unchanged.
- The Copilot and API routes don't record discovery reviews.
- Readiness, unified readiness, the client_discovery check, PDFs, sharing projections and the final-PDF route read the
  same evaluator: unchanged.

**Not changed.**
- `STORE_VERSION` (13), the saved review shape `{ reviewedAt, answerHash }`, `answerHash` and its risk-assessment basis.
- Question definitions, conditions, requirements and validation.
- Autosave, the full questionnaire, evidence references, sharing and approvals.
- No answer, level or review is ever made without the advisor's action. No risk scoring.

**Risk if wrong.** A review the old rule accepted (for an answer that was still incomplete) is now refused with its
reason. Such a review never completed the question, so readiness doesn't move. Existing stored reviews are untouched.

### Displayed fingerprint (21 Dec, Codex P2 on #178): impact note, written before the fix

**Finding.** Confirm & next blurred the focused list field and then hashed the store. The list's commit runs through
`freshBeforeActions`, which first adopts another tab's save, so the "expected" fingerprint included content the advisor
had not seen (for example another tab's clarification on Securities to retain), and the exact-fingerprint check passed.
Mark reviewed, Review section and Review all ready answers had the same gap: their list form reviewed whatever the store
held after adoption.

**What changes.**
- Every review control sends the fingerprint of what was displayed: the rendered answer and the advisor's own pending
  list edit (applied with the same `recordAnswer`), captured when the button is pressed, before any blur commit.
  The fingerprint includes the risk-assessment basis, as `answerHash` already does.
- `recordDiscoveryReview(shown)` takes `{ question: displayedAnswerHash }` in place of a list of questions. It reviews a
  question only when its fresh fingerprint equals the displayed one and the one review rule accepts it, and reports
  which questions changed. Called with nothing (Share the update's fix), it keeps its behaviour.
- `confirmDiscoveryAnswer(question, displayedHash)` is unchanged; the guided step now passes the displayed fingerprint.
- When a fingerprint differs, nothing is reviewed, the advisor's own edit stays saved, and the message names what changed
  (the answer, the clarification, its status, or the supporting answer) and asks them to check it and confirm again.

**Consumers checked.** The four review controls above; `shareFix.ts` (no argument, unchanged); tests that called the list
form. No route, PDF, share projection or the Copilot records discovery reviews.

**Not changed.** `STORE_VERSION` 13, the saved review shape, `answerHash`, the review rule, the question order, autosave,
historical approvals. A normal confirmation (including a pending list edit of the advisor's own) is still one press.

**Risk if wrong.** A confirmation refused when nothing else changed would ask for a second press; the journey tests count
repeat presses and visits to catch that.
