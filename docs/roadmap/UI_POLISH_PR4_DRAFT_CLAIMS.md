# UI polish PR 4: Claude's draft presentation and numerical claims

Plan: `docs/roadmap/FINAL_UI_UX_POLISH_PLAN.md`, PR 4 (8e, 8q, the claims part of 8g, O2). Branch
`feat/ui-pr4-draft-claims`, from PR 3 (`feat/ui-pr3-client-pdf-language`, its wording rules), with PR 2 merged in
because PR 2 contains PR 1, whose status vocabulary this PR uses. The merge had no conflicts. It stays until PR 1
and PR 2 land on `feat/final-ui-ux-polish`. This PR adds one optional field to a stored recommendation, so the contract
impact note below comes first.

## What the advisor saw before

From the 23 Dec production acceptance (plugin 0.1.2, genuine Claude.ai, fictional Okafor household):

- **False warnings.** The draft card said "28 of 37 figures matched … Figures not supported by Stratovell's engine
  results: USD 7,567, USD 325,000, USD 274,904, USD 267,337." USD 325,000, 274,904 and 267,337 are the decision's own
  trade amounts: Stratovell built and checked those trades and lists them on the same card. USD 7,567 is the cash one
  group keeps (USD 274,904 sold, USD 267,337 bought). The checker's support set held engine tool results only, never the
  trades Stratovell built from the decision.
- **A warning far from the claim.** The warning was one list at the top of the card. It didn't show which sentence a
  figure was in, or what to do about it.
- **Nothing stopped an unmatched figure reaching the client.** Once the drafts were added, the client PDF printed
  Claude's sentences with every figure as written. The check result wasn't kept with the records.
- **An empty agent trace.** A connector result has no steps (the decision came from Claude's conversation, not a
  Stratovell run). Its Details still said "what the agent did (0 steps)" over an empty list.
- **Status words.** PR 1 gave Claude's work four words (Draft returned, Revised, Out of date, Update shared), used on the
  draft card, Recommendations and the share status. The draft card's own phase line still used separate wording.

## Decisions

1. **The decision's own trades support a figure (O2).** `tradeEvidence(drafts, fx)` in `src/copilot/evidence.ts` returns,
   from the drafts Stratovell built and evaluated for the decision (never Claude's raw legs):
   - each trade's amount, in its own currency;
   - per linked group and currency, the total sold, the total bought, and the difference when it isn't zero;
   - with the run's FX context (Codex review of #188): a trade saved in a currency other than the reporting one
     also supports its amount in the reporting currency, at the recorded rate. Example: a purchase paid from EUR
     cash, which the decision asked for in USD. A group with such a trade also has its totals in the reporting
     currency, provided every trade in the group has a rate. Without a rate, nothing is converted.
   They are a separate source, `"trade"`. A figure that only they support counts as supported, and is reported
   separately from engine results. It isn't flagged: the card says "4 restate this draft's own trades". Only a figure
   that matches neither the engine results nor the trades is flagged. Only the support set changes; the engine doesn't.
   An infeasible group has no drafts, so its amounts stay flagged.
2. **The flag sits beside the claim (8q).** On the draft card, each unmatched figure is highlighted where it appears:
   the strategy title and paragraph, a group's reason, and the client basis. Below that text, one line says what to do:
   "Stratovell can't match USD 9,999 to its results or to this draft's trades. Edit the sentence, or check the figure's
   source. Until the sentence is edited, it prints in the advisor record only."
3. **Unmatched figures never reach the client PDF unedited (8g).** When the server returns a result, each draft records
   the sentences of its own text that hold an unmatched figure: `heldSentences` (Claude's words, exactly as written).
   The texts checked are the title, the rationale and the strategy's client-basis reasons.
   - The client document (with PR 3's wording marker) leaves out a sentence that is still identical to a held one.
   - An edited sentence is the advisor's own wording and prints as edited.
   - A strategy title that is held prints Stratovell's own heading, "Proposed strategy", instead.
   - The advisor record prints every sentence. It lists the held ones under the record: "Not in the client
     proposal (a figure Stratovell couldn't match): …".
   - The Recommendations card says the same for a record that still holds a sentence, with an Edit link.
4. **Empty traces are hidden (8e).** Details shows the steps list and its count only when there are steps. A connector
   result shows only how the draft was checked and its context.
5. **One status vocabulary (8e).** While PR 1's Claude-work status applies, the draft card's phase line uses its word.
   "Preview only — nothing added" becomes "Draft returned — nothing added yet", or "Revised — …" for a revision. "Added
   to working draft — awaiting approval" is unchanged: it is the proposal's state, not Claude's.
6. **A group keeps one reason (found in the acceptance run).** The legs of a trade group carry the same reason. The
   group card and its held-sentence note read it from the first leg that has one, and Edit opens that leg. The client
   proposal prints a group's reason once only while its legs' reasons agree. Before this PR, editing one leg's reason
   already made the group print two reasons, and PR 4's note invites that edit. So when the advisor saves an edited
   reason, the group's other legs that still had the same reason get the same edit (`groupReasonEdits` in
   `src/engines/clientWording.ts`). A leg the advisor had already worded differently keeps its own words. Approval and
   every other field are untouched.
7. **Unchanged:**
   - every readiness, approval, consent and funding gate;
   - every engine figure and table;
   - the figure checker's rules for engine results, client-stated amounts, Claude's own proposal and requested sizes;
   - versions approved before this PR. Their records have no `heldSentences`, so they reprint exactly as approved.

## Contract impact note (CONTRACT_IMPACT_CHECKLIST.md)

| Area | Impact |
|---|---|
| Engine and ordering | **N/A.** No calculation changes. The support set is read from drafts the existing evaluator already built. |
| Desk and previews | **N/A.** The preview figures are unchanged. Only the card's figure note and highlighting change. |
| Store paths | **Affected:** `acceptAgentDrafts` keeps the server's `heldSentences` (spread, unchanged); `upsertRecommendation` keeps it (an edited sentence then no longer matches). Saving an edited reason on a group leg also writes that reason to the group's other legs that had the same one, through the same `upsertRecommendation` path. **Evidence:** tests that add through `acceptAgentDrafts`, edit through `upsertRecommendation` and print, and a backup round trip; a unit test of `groupReasonEdits`; the acceptance run counts the group's reason in the client PDF before and after the edit. |
| Readiness | **N/A.** Holding a sentence back blocks nothing and gates nothing. The final-PDF route receives the same snapshot and applies the same template rule. |
| Copilot | **Affected:** `src/copilot/evidence.ts` gains the `"trade"` source and `FigureCheck.trades`, an optional field absent from older results. The connector, web and demo results stamp `heldSentences` on drafts. The share projection and tool outputs pick fields explicitly, so neither carries the new field. **Evidence:** a test that the projection doesn't. |
| Backups | **Affected:** `recommendationV13` accepts `heldSentences: string[]` (optional, additive, still v13, STORE_VERSION 13, no migration). Older backups have none and restore unchanged. A backup that has the field can't be restored on code from before this PR (strict schema); see Rollback. **Evidence:** a backup round trip with the field. |
| Transitions | **N/A.** No references between records change. |
| Alternatives | **N/A.** |
| Money semantics | **Affected (presentation only):** a trade amount supports only a money figure in the same currency. A sold total supports neither sign by itself, as before. **Evidence:** unit tests (currency mismatch, infeasible group, invented figure, a purchase from cash in another currency with and without a rate). |
| Privacy and authority | **N/A.** Synthetic data only. There is no new service, key, provider or model call. Held sentences are Claude's own words and are already in the record. |
| Frozen versions | **Affected (new versions only):** the field is captured with the records at approval, like any record field. The snapshot fingerprint of a version approved after this PR covers it. Older versions have no field, and their fingerprints and print are unchanged. **Evidence:** the PR 3 legacy byte-identical reprint tests stay green. |

**Rollback.** If this PR were reverted after advisors had added drafts that hold sentences, those records would carry
an unknown field. The app would still read them: Zustand rehydration doesn't validate fields strictly. A backup
exported with the field, however, would be refused by the strict schema of the older code. The rollback note says to
export any backup before rolling back, and to restore it only on this code or later.

## Acceptance

- The Okafor v2 decision: USD 325,000, 274,904, 267,337 and 7,567 are no longer flagged. The card reports them as the
  draft's own trades.
- A deliberately invented figure in the rationale (USD 9,999) is still flagged. It is highlighted in its sentence, and
  the line says what to do.
- That sentence is missing from the client PDF and listed in the advisor record. After the advisor edits the sentence,
  the client PDF prints it as edited.
- A connector result's Details shows no empty steps list.
- Desktop and phone runs of the Okafor journey (scripted test client, isolated origin and database).

## Results

- **Tests:** `tests/uiPolish/draftClaims.test.ts`, 14 tests. Three older tests were updated deliberately for the new
  wording and the `trades` field: `agentLoop`, `allocationProposalReview` and `shareReferences`. In `shareReferences`,
  the group's sentence holds Claude's own "95%", which no engine result supports, so the client PDF now leaves it out.
- **Full suite (local, this container):** 2978 passed, 44 skipped, 4 failed (after the Codex fix).
  - The 4 failures are `tests/pdfPageNotice.test.ts`'s real-Chromium page checks, which fail only in this container
    and pass in CI.
  - The 44 skipped include the two private-PDF tests.
- **Other checks:** typecheck, `npm run eval` and `npm run build` pass.
- **Acceptance:** desktop 25 of 25 and mobile 27 of 27, with the Okafor decision plus two invented figures.
  - Only the invented figures are marked and held. The trades are reported as the draft's own.
  - The client PDF leaves the held sentences out until edited; the advisor record lists them.
  - The first desktop run found that editing one leg of a group made the group's reason print twice. Decision 6
    fixed it.
  - Evidence: `docs/evidence/ui-polish-pr4-2026-12-24/`.
