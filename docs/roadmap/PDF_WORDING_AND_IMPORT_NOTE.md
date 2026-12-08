# Production wording: the PDF's arrows, and the import audit note's currency

Two problems found in production on 7 December 2026, after #129 and #130 were released. Both are wording only.

## 1. The issued PDF shows a blank gap where "→" should be

**Found.** The final-PDF route runs serverless Chromium on Vercel. There, the PDF falls back to Open Sans, which has no U+2192 glyph. So "Net Proposed Cash −$20,000.00 → $0.00" printed as "−$20,000.00   $0.00". A local build embeds Inter and prints the arrow, which is why local evidence didn't catch it.

**Where the PDF depends on an arrow:**

| Where | Source | Before | After (PDF only) |
|---|---|---|---|
| Funding line under each recommendation | `describeFunding` → `fundingDetail` (`src/components/recommendations/recEffect.ts`) | `Net Proposed Cash −$20,000.00 → $0.00` | `Net Proposed Cash from −$20,000.00 to $0.00` |
| "With N other approved recommendations" line | `summarizePreview(...).combined` → `describeMovement`, `describeCash` | `Fictional Equity Fund: $350,000.00 → $330,000.00 (…)`; `Cash (…) $25,000.00 → $45,000.00 (…)` | `Fictional Equity Fund: from $350,000.00 to $330,000.00 (…)`; `Cash (…) from $25,000.00 to $45,000.00 (…)` |
| Exchange-rate notes | `ProposalPdfTemplate.tsx`, cross-rate sentence | `EUR → CAD is a cross rate through USD (…)` | `The EUR to CAD rate is a cross rate through USD (…)` |

The rest of the template already words direction explicitly. For example, the effect table has separate "Current value" and "Proposed value" columns.

**Rule.**
- The PDF says direction in words: "from X to Y".
- The app's own screens keep the arrow. Browsers there have the glyph, and the editor and cards are compact.
- The same functions build both forms, from the same figures. Only the joining words differ (an optional `style` argument, default `"arrow"`).

## 2. The import audit note labels a CAD entry as "$"

**Found.** The note kept with the source document read `entered $25.00 for "Fictional Maple Bond Fund"`, but the advisor entered CAD 25.00. There were two causes:
- `formatCurrency` uses narrow symbols, so CAD prints as "$".
- `reviewSummary` labelled the entry with the row's read currency, falling back to the statement total's currency. The holding falls back to the reporting currency.

**Rule.**
- The note names the currency the holding is actually recorded in: `eh.currency ?? reportingCurrency`, the same expression the holding uses.
- It prints the currency code with that currency's decimal places: `entered CAD 25.00` when the statement total is USD, and `entered USD 25,000.00` for a USD entry.
- Notes already saved keep their text. Nothing is migrated or rewritten.

## Contract impact note (before editing)

Per [CONTRACT_IMPACT_CHECKLIST.md](../CONTRACT_IMPACT_CHECKLIST.md). There's no new persisted field, no store version change and no backup change.

| Area | Impact |
|---|---|
| **Engine and ordering** | **N/A:** no calculation changes. `recEffect.ts` gains an optional `style` argument on `describeMovement`, `summarizePreview`, `fundingDetail` and `describeFunding`, with `"arrow"` as the default. `src/utils/formatting.ts` gains `formatCurrencyCode` (a code plus the currency's own decimals). |
| **Desk and previews** | **N/A:** the editor, cards and desk keep their arrows (default style). |
| **Store paths** | **Affected (text of a new import only):** `SourceDocument.notes` for an import reviewed after this change. The saved amounts, currencies, completeness and holdings are unchanged. Older notes aren't rewritten. |
| **Readiness** | **N/A.** |
| **PDF** | **Affected (wording):** the three sentence kinds above. Every figure and the order are unchanged. The template reads the same snapshot.<br>**Evidence:** tests on the issued final PDF: the $20,000 net-zero case (both funding lines, and the combined line in words); a cross-rate note; no U+2192 anywhere in the issued PDF's text. Plus an actual PDF from the Vercel preview, both its rendered page and its extracted text. |
| **Approved-version fingerprint** | **N/A, and tested:** the fingerprint hashes the snapshot's alternative and inputs, not the PDF prose. A test approves the same workspace and checks the fingerprint is unchanged. |
| **Copilot and connector** | **N/A.** |
| **Backups, transitions, alternatives** | **N/A:** a restored note is kept as saved. |
| **Money semantics** | **N/A:** the same amounts. The currency code removes an ambiguity; no amount is converted. |
| **Privacy and authority** | **N/A:** fictional data. |

## Checks

- Unit tests: the issued PDF for the net-zero case (wording; no arrow); the cross-rate note; the import note for the CAD fixture (`entered CAD 25.00`) and for a USD entry (`entered USD 25,000.00`), before and after a reload; the fingerprint is unchanged.
- On the Vercel preview of this PR, in a fresh cloud browser with fictional data:
  - issue the net-zero proposal, then check the PDF's rendered page and its extracted text;
  - import the fictional CAD statement and read the audit note after a reload.
- Required: `npm run typecheck`, `TZ=UTC npx vitest run`, `TZ=UTC npm run eval`, `npm run build`.
