# Proposal delivery: the client story and the advisor record

The third slice of [Next up: build before recording](ADVISOR_UX_PHASES.md#next-up-build-before-recording) (#128).

**Done when:**
- the client PDF agrees with the frozen approved version;
- the advisor can reconstruct the decision without exposing internal notes to the client.

## What changes

One approved version, two documents. Both are rendered by the same template from the same frozen inputs, through the same route. There is no second calculation path.

### 1. The client PDF leads with the decision

The issued PDF opens, right after the cover, with **Your Proposal** (section 00). It has three parts:

| Part | Content | Source |
|---|---|---|
| **Your goal** | The client's recorded objectives, with any clarification, and the time horizon when recorded. When nothing was recorded, it says so ("Your goals weren't recorded for this proposal"). It never invents a goal. | The version's frozen client brief (`inputs.clientBrief`). A version approved before the brief existed shows the earlier profile objective, labelled as such. |
| **What changes** (or **What stays the same**) | Every holding the approved actions change, with its effect in words: "Fictional Equity Fund in Fictional Taxable Account: from $350,000.00 to $330,000.00". A holding counts as changed when the evaluator's resolved reporting value moves. The statement amount isn't enough: a sale from a locked approved value on a zero statement row leaves that row at zero. The list includes the effect of an approved action that is left out of the document. Then the holdings no action touches: "Your other holding stays as it is" or "Your other N holdings stay as they are." For a **Keep current** proposal it says "Nothing changes: we recommend keeping your current holdings" and gives the current total of the investment scope. | The shared evaluator's result for the version (`applyRecommendationsToProposed` and `previewRecommendation`), the same figures as the recommendation pages. |
| **Why** | For each approved action in the client PDF, its title and client benefit, or its rationale when there is no benefit text. For a Keep current, the advisor's reason. An action marked `includeInPdf: false` is counted, never named: "One other approved action is part of this proposal; its effect is included in the figures throughout this document." None of its advisor-written text (title, benefit, rationale) appears anywhere in the client PDF. | The approved recommendations as frozen. |

**Moved out of the client PDF into the advisor record** (they are the advisor's working record, not the client's story):
- the **Reviewed Package** page (version identity, scope and basis, approved actions table, funding and reserves, readiness rerun);
- the **Compliance Checklist** appendix;
- the version's **approval note**.

**Kept in the client PDF:**
- the cover's version line: "Issued … from approved version N … Fingerprint …", which ties the client's copy to the exact version;
- the per-recommendation pages;
- before and after, exposure, risk, tax, data sources, assumptions, disclosures and appendices.

Per-recommendation internal fields (compliance note, implementation step, origin) were never printed for the client, and still aren't.

A workspace draft (no version) gets the same **Your Proposal** page from its current data. Nothing else changes for it.

**Older versions reprint as approved.** A version approved before this change has no layout marker. Its client PDF stays byte-identical to what was approved: the Reviewed Package and approval note are still in it, and there is no Your Proposal page. This is the existing contract for historical versions, the same one the client brief and accounts wording markers follow. Its advisor record is still available.

### 2. The advisor record

**Download advisor record** on Review & present renders a separate PDF from the same approved version. It goes to the same route, `POST /api/proposals/[id]/generate-pdf?variant=final&document=advisor_record`, with `{ snapshot }`. It is labelled **"Advisor record: internal, not for the client"** on the cover and on every page.

**Contents:**
1. **Decision trace (R1).**
   - The version: number, approved at and by, the approval note, the fingerprint, and that the route verified the fingerprint against the version's contents.
   - The client's goal, with the evidence: every brief answer with its review status and date, what wasn't discussed, possible conflicts, and missing details.
   - The decision: "Change: N approved actions" or "Keep current". For each action:
     - its type, amount, effect in words and funding in words;
     - who prepared it (origin);
     - rationale, client benefit, risk, and tax and compliance notes;
     - implementation step;
     - whether its prose is in the client PDF.
   - The evidence for each linked holding: what its value is based on (source, document and date), its review status, its cost basis status, its account's tax treatment, and any exchange rate used.
   - For a Keep current: the reason, and the check that no other approved action changes a holding.
2. **Unresolved items (R2).**
   - Readiness rerun on the frozen inputs, with each check and whether it passes;
   - unvalued holdings;
   - each import's completeness as frozen in the version (a version freezes only that, not the import audit notes, which stay in the workspace);
   - the brief's open items.
3. **What the client PDF shows and withholds (R2):** a description of the client PDF the frozen version actually issues.
   - **For a version with the delivery layout:** Your Proposal first. It withholds the approval note, compliance notes, implementation steps, origins, the readiness detail, the Reviewed Package and the Compliance Checklist, and doesn't name actions left out of the client PDF.
   - **For a version approved before the layout:** that version's own earlier layout. It has no Your Proposal page and includes the approval note (when one was recorded), the Reviewed Package and the Compliance Checklist (when that section is on). It withholds compliance notes, implementation steps and origins.
4. The **Reviewed Package**, **Data Sources & Quality**, **Assumptions** and **Compliance Checklist** pages as they were.

The advisor record is internal, so readiness doesn't block it: it reports readiness. It still requires a well-formed version whose fingerprint and results match its contents (`checkSnapshot`), exactly as issuance does. It isn't added to the PDF history, which lists the client documents produced.

## Contract impact note (before editing; revised before the code commit)

Per [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md).

**Revision.** The first draft of this note said "no persisted change". While implementing, the historical-version test showed the gap: a version approved before the brief must reprint byte-identically (recorded hashes). Changing every version's client PDF would break that contract. The layout therefore follows the established marker pattern. A new version freezes `inputs.deliveryLayout: "client-story-v1"` (`src/domain/deliveryLayout.ts`), and only a version with the marker gets the new layout. There is no store version change and no migration: the field is optional, and an older version simply lacks it.

| Area | Impact |
|---|---|
| **Engine and ordering** | **N/A:** no calculation changes. The new page reads `applyRecommendationsToProposed`, `previewRecommendation`, `keepCurrentProblems` and the desk evaluation the template already runs. |
| **Desk and previews** | **N/A.** |
| **Approved version (persisted, fingerprinted)** | **Affected (additive, optional):** `SnapshotInputs.deliveryLayout?: "client-story-v1"`. It is set by `buildSnapshot`, accepted by the strict version schema (`workspaceBackup`, with the brief fields) and covered by the fingerprint like every input. `snapshotStatus` ignores it on an older version that lacks it, as it does the brief and accounts wording. Backups and restores carry it. A tampered marker fails the fingerprint. |
| **Store paths** | **N/A:** no store field. The advisor record isn't recorded in `pdfHistory` (its job shape is unchanged). The template gains an optional, non-persisted `sourceDocuments` prop: a version's frozen completeness records. |
| **Readiness** | **N/A:** gates unchanged. Final issuance still runs `finalIssuanceBlockers`. The advisor record runs the same `checkSnapshot` and reports `snapshotReadiness`. |
| **PDF** | **Affected (layout):**<br>- The client PDF gains **Your Proposal** (00) first.<br>- For a version, the client PDF drops the Reviewed Package, the Compliance Checklist appendix and the approval note.<br>- A new `document: "advisor_record"` rendering of the same template.<br>- `SnapshotPresentation` gains `"advisor_record"`.<br>Figures are unchanged and come from the same evaluator.<br>**Evidence:** template tests for both documents, and actual PDFs from the Vercel preview for a funded change and a reasoned Keep current. |
| **Approved-version fingerprint** | **Affected for new versions only, and tested:** a new version's fingerprint covers the marker. Existing versions keep their fingerprints and markup, as the recorded-hash test checks. Both documents of a version print the same fingerprint. |
| **Route** | **Affected (additive):** the optional query `document=advisor_record`, accepted only with a `snapshot` body. The default document is unchanged. |
| **Meeting view** | **Affected (layout, new versions):** it presents the client document, so a new version's view shows **Your Proposal** and no longer shows the Reviewed Package. The blocked-issuance banner on its cover is unchanged. Review & present lists the version details, and the advisor record holds them in full. |
| **Copilot and connector** | **N/A.** |
| **Backups, transitions, alternatives** | **N/A.** |
| **Money semantics** | **N/A:** the same amounts in the reporting currency. Directions are in words, as in #135's rule for the PDF. |
| **Privacy and authority** | **Improved:** internal notes stay in the advisor record. Fictional data only. |

## Review fixes (Codex on `82203d1`, and the owner)

Impact, checked against the table above. The fixes change no figure, no persisted field and no gate.
1. **Changed holdings.** The story compares the evaluator's resolved reporting values, with the amounts as the fallback for an unvalued holding.
   - **Regression:** a USD 30,000 sale from a USD 350,000 approved value on a zero statement row shows the holding from $350,000.00 to $320,000.00 and the cash from $25,000.00 to $55,000.00.
   - **Impact:** the story only; no engine change.
2. **Advisor record, historical versions.** R2 describes the frozen version's own client PDF, conditioned on its layout marker.
   - **Regression:** for an older version, the record says it includes the approval note and the Reviewed Package, and that matches its client PDF.
   - **Impact:** advisor record text only.
3. **Actions left out of the client PDF.** Under the new layout, the advisor-written title and prose of an `includeInPdf: false` action are left out of the client PDF; its effect stays in every figure.
   - **Regression:** a distinctive fictional internal title and rationale are absent from the whole issued client PDF (template and route) and present in the advisor record.
   - **Impact:** the client PDF's Your Proposal page for versions with the marker. That marker isn't released yet, so no issued PDF changes. Older versions are unaffected.

## Review fixes, round 3 (Codex on `f622542`, and the owner)

Impact note, written before the code change. Neither fix changes a figure, a persisted field, a fingerprint input or a readiness gate. Every amount shown comes from the version's own evaluator result: the current and proposed holdings that the template already computes.

1. **Debt paydown.**
   - **Change:** an approved `pay_down_debt` moves cash and reduces the debt.
     - Your Proposal now lists the changed liability next to the cash line: "Amount owed on {loan} in {account}: from $50,000.00 to $40,000.00". The amount owed is the liability's value without its sign.
     - Liabilities stay out of the unchanged-holdings count.
     - The household-context sentence names each balance: "amount owed: $50,000.00 currently, $40,000.00 proposed", or "currently, unchanged in this proposal". It uses full amounts rather than compact ones.
   - **Engine:** the desk result (`evaluateDesk`) adds a `proposed` value to each liability line and each context account, read from the same evaluator run as its `current`. This is an additive field. Its other consumers (the Allocation desk page and the Copilot desk tool) ignore it.
   - **Regression:** a $10,000 paydown with `includeInPdf: false`, next to an included tax-loss harvest.
     - The client sees cash fall from $25,000.00 to $15,000.00 and the amount owed fall from $50,000.00 to $40,000.00.
     - The paydown's internal title and rationale stay absent.
     - The advisor record counts the amount owed.
2. **Approved actions with unchanged modeled values.**
   - **Change:** an included action that the evaluator applies without changing any value is named with its own reason. Examples are a tax-loss harvest, a fee-fund replacement and an asset-location move.
     - When no holding changes, the outcome is "no modeled change" instead of "No approved recommendation changes your holdings". Its text: "The approved action(s) don't change the modeled allocation: your holdings stay at {scope total} in the investment scope, in the same mix." The Why list follows.
     - In a change outcome, each such action says: "This action doesn't change the modeled allocation."
   - **Source:** the evaluator's own action record (`applyWithActionRecord`, the same rules), from the version's frozen inputs. A version under an earlier evaluator rule prints no such note.
   - **Unchanged behavior:**
     - The reasoned Keep current outcome stays as it is.
     - Actions left out of the client PDF stay unnamed.
   - **Advisor record:** the decision line says "No modeled change: N approved action(s), and none changes a holding's modeled value".
   - **Regression:** an included tax-loss harvest and a left-out fee-fund replacement. The client PDF shows the unchanged-allocation sentence and the harvest's reason. It has no Keep current wording and no internal canary.
- **Consumers:**
  - `proposalStory` and its client PDF page.
  - The advisor record's decision line.
  - The desk result's two additive fields.
- **Issued documents:** versions issued under this layout marker, which isn't released yet. Older versions keep the Reviewed Package layout and are unaffected. The historical reprint is rechecked on the preview.

## Review fixes, round 4 (the owner, on `4f86c1e`): exchange-rate evidence in the advisor record

Impact note, written before the code change.

- **Finding:**
  - The advisor record's evidence line looked up a rate from the holding's statement currency in the rates passed to the template. That is not the rate the version's value was calculated with.
  - A USD holding approved in EUR printed no rate.
  - A CAD holding approved in EUR printed CAD/USD.
  - A CAD holding approved in USD printed CAD/USD, though no conversion was used.
  - The figures themselves were right.
- **Change:** the evidence line prints the frozen version's own valuation, the one every figure uses. It comes from the shared normalization (`normalizeHoldings` on the version's frozen holdings and rates):
  - the resolved valuation currency, next to the statement currency;
  - the approved amount;
  - the pair, the rate, its source and date, with a note for an inverse or cross rate;
  - the resulting reporting value.
  - When the value is already in the reporting currency, the line says there is no conversion.
- **Scope:**
  - The advisor record's explanation only.
  - No figure, client PDF text, persisted field, fingerprint input or readiness gate changes.
  - The version's documents already use its frozen `inputs.fxRates`, so a rate changed in the workspace after approval doesn't reach a reissued record.
- **Regressions:**
  - A USD holding approved in EUR shows EUR/USD.
  - A CAD holding approved in EUR shows EUR/USD while a CAD/USD rate is stored.
  - A CAD holding approved in USD shows no conversion.
  - After approval, the workspace's EUR/USD rate changes. The reissued record, rendered and through the final-PDF route, still cites the frozen 1.0800 and the same reporting value and fingerprint.

## Checks

- Template tests, using fictional workspaces:
  - For a funded change, the client PDF opens with the goal, what changes (from and to), what stays and why. The advisor record traces each action to its evidence and to the version and fingerprint.
  - For a reasoned Keep current, the client PDF says nothing changes and why. The advisor record carries the reason and the no-other-changes check.
  - The client PDF contains no approval note, compliance note, implementation step, origin label, Reviewed Package or compliance checklist.
  - Both documents print the same version and fingerprint.
  - The route refuses `document=advisor_record` without a snapshot.
- On the Vercel preview, in a fresh cloud browser with fictional data, issue both documents for one funded change and one reasoned Keep current. Check the rendered pages and the extracted text.
- Required: `npm run typecheck`, `TZ=UTC npx vitest run`, `TZ=UTC npm run eval`, `npm run build`.
