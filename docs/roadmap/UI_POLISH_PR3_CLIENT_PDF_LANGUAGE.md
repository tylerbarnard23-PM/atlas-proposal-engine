# UI polish PR 3: client-facing PDF language

Plan: `docs/roadmap/FINAL_UI_UX_POLISH_PLAN.md`, PR 3 (8f, the wording part of 8g; backlog 6 and 7). Branch
`feat/ui-pr3-client-pdf-language`, from `feat/final-ui-ux-polish` (no dependency on PR 1 or PR 2). This PR changes what
the client document prints. It changes no gate, no calculation and no figure. It adds one marker to what a version
freezes, so the contract impact note below comes first.

## What the client saw before

From the 21 Dec acceptance client PDF (scripted test client) and the 23 Dec genuine Claude.ai run, as recorded in
`POST_MIGRATION_BACKLOG.md`:

- **Workflow wording in client text.** The strategy title and paragraph, the "Why" list and Advisor Recommendations
  printed Claude's text word for word. That included "Claude suggests:", "Stratovell calculated:", "Revised after the
  advisor shared update 2…", a strategy title starting "Revised:", the test client's own "Scripted test client (not
  Claude)." and evidence references such as `holding.H1`.
- **One rationale per trade.** Every leg of a trade group carries the group's rationale (`groupLegs` copies it onto
  each leg). A three-group proposal printed each reason twice in "Why" and twice again under Advisor Recommendations.
- **Boilerplate.** A trade that moves no cash printed "Funding: no cash moves."
- **Trade funding beside the withdrawal.** Each trade's cash line ("Funded from …", "Proceeds to …") sat next to
  Claude's prose about the planned withdrawal, with nothing saying they are different things.

## Decisions as built

1. **A new marker, frozen with the version.** `clientWording: "plain-v1"` (`src/domain/clientWording.ts`) joins the
   layout markers a version freezes at approval (`approvedSnapshot.capture`), like `clientSections`. The client PDF
   applies the rules below only when the marker is present. A version approved before this PR has no marker and
   reprints exactly as approved. The working draft's client preview and the final-PDF route pass the current marker,
   so the advisor previews exactly what the client will get. The advisor record never reads it.
2. **One client-wording rule** (`src/engines/clientWording.ts`), used only by the client document:
   - Evidence references (`client.*`, `risk.*`, `capacity.*`, `account.*`, `holding.*`, `gap.*`, `conflict.*`,
     `exposure.*`, `restriction.*`, with or without `@hash`) are removed. So is any bracket left holding only them.
   - Attribution labels at the start of a sentence are removed and the sentence is kept: "Claude suggests:",
     "Claude recommends:", "Stratovell calculated:" and the like.
   - A leading revision clause is removed and the rest of the sentence is kept: "Revised after the advisor shared
     update 2, …", "Revised:" and similar.
   - A sentence that still refers to the workflow is dropped: one naming Claude, Stratovell, the test client or the
     scripted example, or a shared update or share revision.
   - Titles get the same label, clause and reference removal, but are never dropped. If nothing would remain, the
     original title is kept.
   - Nothing else is rewritten. Figures, names and the advisor's own words stay as approved.
   - If a reason has nothing left, it is left out. An item then shows its title alone, and the strategy keeps
     Stratovell's own "reach" sentence.
3. **A group's rationale once.** Legs of one allocation group (`allocationLegGroups`, the rule approval already uses)
   that share the same rationale are described together:
   - "Why" lists one item per group: the legs' titles joined, then the reason once.
   - Advisor Recommendations keeps one numbered entry per trade, with its own figures. The reason is printed on the
     group's first trade only. Every leg of a linked group says which recommendations it is carried out with.
   - A leg whose rationale the advisor changed is shown with its own text: different text is never hidden.
4. **Boilerplate left out.** In the client document, "Funding: no cash moves." is not printed. The "On its own it
   would leave … short" note is not printed either: it is an advisor consideration, and the figures shown are the
   combined result.
5. **Trade funding and the withdrawal kept apart.**
   - Each trade's cash line says what it is: "Paid for with cash in Okafor Joint Brokerage: …" or "Sale proceeds go to
     cash in …: …".
   - When the version's brief records a planned withdrawal and a trade moves cash, Your Proposal says once that the
     withdrawal is a separate need. It quotes the withdrawal as recorded ("USD 250,000, within 1 year") and says the
     cash shown with each recommendation is the trades' own funding and proceeds, not that withdrawal. No figure is
     calculated for it.
6. **Unchanged:**
   - every readiness, approval, funding and consent gate;
   - every figure, table and disclosure;
   - the advisor record's full wording, citations and fingerprint;
   - Stratovell's own provenance labels in the app.

## Rulings

- **Labels are removed but the sentence is kept**, because the text after "Claude suggests:" is the reason the advisor
  approved. Dropping it would leave the client without the why. Sentences that are only about the workflow are dropped.
- **"Once per group" means once per section.** Your Proposal is the summary and Advisor Recommendations the detail.
  Today both print every reason, and a single recommendation's reason appears in both. A group's reason now appears
  once in each, never under every trade. Printing it in only one section would make the detail page lose the reason
  for its first trade.
- **No persona rewriting.** "The client" and "the advisor" in Claude's prose are left as written. Rewriting to
  "you" and "your advisor" would need grammar changes (verb agreement) that a deterministic rule can't make safely.
- **Unsupported figures stay as written.** A figure in Claude's prose that Stratovell can't match is PR 4 (8q, O2).
  This PR removes workflow wording only.

## Contract impact note (CONTRACT_IMPACT_CHECKLIST)

| Area | Impact |
|---|---|
| Engine and ordering | **N/A.** No calculation, action order or atomic unit changes. Group membership comes from the existing `allocationLegGroups`. |
| Desk and previews | **N/A.** Desk, preview and Recommendations are untouched. The client PDF preview uses the same template as the final PDF. |
| Store paths | **Affected**, additively: `approveVersion` and `approveRecommendationsAndVersion` capture `clientWording` through `approvedSnapshot.capture`. No other path writes it. Evidence: a version approved now has the marker; reject, reopen and delete are unchanged. |
| Readiness | **N/A.** No check is added or changed. The final-PDF route passes the marker the way it passes `clientSections`. |
| Copilot | **N/A.** Nothing is shared with Claude and no tool changes. The marker is not in the share. |
| Backups | **Affected:** `workspaceBackup` accepts `clientWording: z.literal("plain-v1").optional()` on a snapshot's inputs, as it does for `clientSections`. Evidence: a version with the marker survives export, restore and reload unchanged, and an unknown value is refused. Older backups have no marker and restore as before. As with every earlier marker, a backup containing a version approved after this PR is refused by older code, which doesn't know the field. |
| Transitions | **N/A.** No reference is added. |
| Alternatives | **N/A.** |
| Money semantics | **N/A** for values. Funding lines are reworded in the client document only, from the same `RecommendationFunding` result. |
| Fingerprint and integrity | **Affected:** the marker is covered by the fingerprint, like the other markers. A version without it isn't reported as changed (`snapshotStatus` drops an absent marker before comparing). Evidence: removing the marker breaks integrity; an older version still matches. |
| Frozen versions | **Evidence:** a version without the marker renders byte for byte as on `d833ed4` (client and advisor record HTML hashed, with the generation time fixed). |
| Privacy and authority | **N/A.** Fictional data only. No new service, key or provider. The advisor still approves every word, and the advisor record keeps Claude's words in full. |

STORE_VERSION stays 13: the field is optional inside a snapshot, and no stored shape is migrated.

## Acceptance

- The client PDF of an Okafor version 2 prepared from Claude's revised draft contains none of: "Claude suggests",
  "Stratovell calculated", "Revised after the advisor shared", "update 2", "not Claude", `holding.H…` or any other
  evidence reference (text-extraction test).
- Each group's rationale appears once in "Why" and once under Advisor Recommendations.
- "Funding: no cash moves." is not printed. Trade cash lines are labelled, and the planned withdrawal is described
  separately.
- The advisor record of the same version keeps Claude's full wording, its citations and the fingerprint.
- A version approved before this PR reprints byte for byte as on the base commit, apart from the generation timestamp.

## Results

(Recorded after the checks run.)
