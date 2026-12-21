# Discovery: Confirm & next (20 Dec 2026)

Owner request of 20 Dec (Workstream A) is the approved brief. This note records what was found on main `d47b971` and
what changes. Contract impact note: `docs/roadmap/DISCOVERY_GUIDANCE.md`, section "Confirm & next (20 Dec)".

## Why

On production the guided questionnaire felt like a loop. Reproduced on main with the fictional Okafor household, from
statement import with no answers on file, through the advisor screens only (desktop and phone, same results):

| Finding | What happened on main |
| --- | --- |
| D1a | Save & next moved on from an unanswered required question. |
| D1b | Save & next moved on from an answered, unreviewed question. |
| D1c | On the last question the button still said Save & next and wrapped to the first open question. |
| D2 | Save & finish on the last open, unreviewed question stayed on that question. |
| D3 | Mark reviewed was enabled with 1 of 4 behaviour answers and stored a review; 3 details were still required. |
| D4 | Choosing Keep for a concentrated position reopened Securities to retain, with no reason given. |
| D5 | Editing the willingness rationale reopened the overall risk assessment, with no reason given. |
| D6 | Individual, section and bulk review all gated on reviewBlockers only, so all three accepted D3's review. |
| D7 | Reload kept the question in the address; focus landed on Mark reviewed. |

Root causes: the guided button only navigated (no review, no completeness check, wrap to earlier items); the finish
label was chosen when no *other* item was open; all three review controls asked only "is a note missing?", never "would
this review complete the question?". D4 and D5 are genuine fingerprint changes (kept) shown without an explanation. The
question order already puts each dependency before the question that rests on it.

Before (click counts, both viewports): an advisor pressing the primary button took 55 clicks with 24 primary presses,
12 Mark reviewed clicks and every one of the 12 questions visited twice; a diligent advisor who pressed Mark reviewed
first took 43 clicks.

## Goals

- One primary action in guided mode: **Confirm & next**. It is the advisor's explicit review, records the review of
  the exact answer on screen, checks completeness with the existing evaluator, and advances only when the question is
  satisfied.
- Missing information is named immediately and its field focused. No finish label while required work remains.
- Individual, section and bulk reviews share one rule.
- A question reopened by a change says why.
- A concise client summary before Proposal.

Non-goals: new questions, new requirements, risk scoring, schema or store-version change, changes to answer
fingerprints, sharing, readiness or approvals. Anti-goal: any path that records a review the advisor didn't make, or a
review of an answer that would still be incomplete.

## Approaches considered

1. **Guard in the button only** (UI checks, then calls the existing review action). Smallest, but the section and bulk
   controls and the store would keep their weaker rule (D6 stays).
2. **One engine predicate used by every review control and by a guarded store action** (chosen). `reviewCompletes`
   in `src/engines/clientDiscovery.ts` asks the evaluator what would remain open after the review, on a copy. The
   guided button, Mark reviewed, Review section and Review all ready answers use it; a new store action
   `confirmDiscoveryAnswer(question, answerHash)` re-checks it and the fingerprint against fresh state before writing.
3. **Auto-review on every edit in guided mode.** Rejected: removes the advisor's explicit review authority.

## Design

- **Predicate.** `reviewCompletes(c, q, facts)` returns `{ ok: true }` or `{ ok: false, reason }`. Not discussed or
  already reviewed: not ok. A review blocker (missing note or rationale): not ok with its reason. A required question:
  ok only when `requiredDiscovery` on `recordReview(copy, [q])` holds nothing open for it. A recommended, conditional or
  optional question keeps its existing rule (no blocker), since it never blocks.
- **Store.** `confirmDiscoveryAnswer(question, answerHash)` reads fresh state (after `freshBeforeActions` adopts
  another tab's save), refuses when the fingerprint differs ("changed in another tab") or the predicate fails, and
  otherwise records the review with the same `recordReview` (same review shape and hash). `recordDiscoveryReview` with
  an explicit list reviews only the listed answers the predicate accepts; without a list (Share the update's fix) it is
  unchanged.
- **Guided step.**
  - Primary button: Confirm & next. Pressing it blurs the field (a typed list commits), reads the fresh answer and its
    hash, then:
    - question already complete → advance;
    - review completes it → record it via the store action and advance;
    - otherwise → stay, show "Not confirmed yet" with what is missing, and focus that field.
  - The label reads Confirm & finish only when confirming this question leaves no required question open.
  - Advancing goes to the next open question after this one, and only then to an earlier one. The next one is named
    under the button ("Next: Tax sensitivity").
  - Per-question Mark reviewed is not shown in guided mode; full mode keeps it under the same rule.
  - Previous steps through the required questions, open or not. "Skip for now" is a quiet secondary link that moves on
    without reviewing.
- **Dependencies.** `DISCOVERY_DEPENDENCIES = { riskAssessment: [lossWillingness, lossAbility, behaviour],
  securitiesToRetain: [concentrations] }`, with a test that the question order puts each dependency first.
- **Why another review.** `staleReason(c, q)` (guidance, read-only):
  - for the risk assessment, the supporting answers changed after its review date ("Willingness to accept losses
    changed after your review");
  - for Securities to retain updated by Keep, the positions that were added ("Updated when you chose Keep for Apple
    Inc. in Concentrated positions");
  - otherwise, "Changed since your review on <date>".
  - It shows in guided and full mode.
- **Focus on reload.** For a question that only needs review, the guided step focuses Confirm & next (Mark reviewed
  isn't on screen).
- **Client summary.** When nothing required is open, the guided view shows every required answer in words
  (`describeAnswer`) with its review date and an Edit link back to that question, then Continue to Proposal and View
  full questionnaire.

## Left to the builder

Copy wording within these meanings; layout within the existing primitives (navy and gold identity, Button, OnFile).

## Acceptance

- Each of D1a–D7 has a failing test on main that passes here.
- Browser runs (desktop and phone) through the advisor screens cover:
  - fresh completion;
  - interrupted and resumed completion (reload mid-way, leave and return);
  - edits to reviewed answers (Keep on a position, a willingness change).
- After-metrics are measured with the same script.
