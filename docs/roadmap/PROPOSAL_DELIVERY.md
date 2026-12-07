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
| **What changes** (or **What stays the same**) | Every approved action that changes a holding, in saved order, with its effect in words: "Fictional Equity Fund in Fictional Taxable Account: from $350,000.00 to $330,000.00". This includes an approved action whose prose is left out of the document. Then the holdings no action touches: "Your other holding stays as it is" or "Your other N holdings stay as they are." For a **Keep current** proposal it says "Nothing changes: we recommend keeping your current holdings" and gives the current total of the investment scope. | The shared evaluator's result for the version (`applyRecommendationsToProposed` and `previewRecommendation`), the same figures as the recommendation pages. |
| **Why** | For each change, its client benefit, or its rationale when there is no benefit text. For a Keep current, the advisor's reason. An action whose prose the advisor left out shows its effect only. | The approved recommendations as frozen. |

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
3. **What the client PDF withholds (R2):** the approval note, compliance notes, implementation steps, origins and the readiness detail.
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

## Checks

- Template tests, using fictional workspaces:
  - For a funded change, the client PDF opens with the goal, what changes (from and to), what stays and why. The advisor record traces each action to its evidence and to the version and fingerprint.
  - For a reasoned Keep current, the client PDF says nothing changes and why. The advisor record carries the reason and the no-other-changes check.
  - The client PDF contains no approval note, compliance note, implementation step, origin label, Reviewed Package or compliance checklist.
  - Both documents print the same version and fingerprint.
  - The route refuses `document=advisor_record` without a snapshot.
- On the Vercel preview, in a fresh cloud browser with fictional data, issue both documents for one funded change and one reasoned Keep current. Check the rendered pages and the extracted text.
- Required: `npm run typecheck`, `TZ=UTC npx vitest run`, `TZ=UTC npm run eval`, `npm run build`.
