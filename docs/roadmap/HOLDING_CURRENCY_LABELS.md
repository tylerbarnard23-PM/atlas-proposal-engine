# Holding currency labels (#137)

A holding can carry up to three amounts, each in its own currency:

| Amount | Field | Currency |
|---|---|---|
| Value in original currency | `Holding.nativeMarketValue` | `Holding.currency`: from a statement, a manual entry or an advisor correction |
| Approved value | `Holding.proposalApprovedValue.amount` | `proposalApprovedValue.currency` (the value the proposal uses when present) |
| Reporting value | `NormalizedHolding.reportingMarketValue` | the reporting currency, converted from the valuation currency (`valuation.currency`) |

Two places print these with the wrong or missing currency:

- **Accounts & Assets, Confirm holding values (#137):** a CAD statement amount of 25 prints as "$25.00" in a USD report, because `formatCurrency` uses the narrow symbol. The price, the advisor-correction note and the holding detail (price, native value, cost basis) do the same.
- **The client PDF's holdings appendix (found on the #136 preview):** columns Currency, Native value and the reporting value. A USD holding approved at EUR 300,000 reads "USD · $350.0K · $324.0K": the approved value and its currency are missing, so the reporting value looks wrong.

## Change

Display only. No amount, rate, calculation, readiness rule or saved value changes.

1. **One labelling rule** (`src/engines/holdingCurrencyLabels.ts`): an amount in a currency other than the reporting currency prints its code ("CAD 25.00"); a converted reporting value is labelled as converted, with the currency it was converted from; a holding without a rate says so ("Not converted: no CAD/USD rate"). It reads the amounts `normalizeHoldings` already produced and calculates nothing.
2. **Accounts & Assets:** the review row's value cell shows the value in original currency with its code, the approved value when there is one, and the converted reporting value; the price, the correction note written from now on and the holding detail use the same rule.
3. **Client PDF holdings appendix:** columns Value in original currency, Approved value and Reporting value (USD), each with its currency code, and a short legend. A new version freezes `inputs.holdingCurrencyLabels = "original-approved-reporting-v1"` (`src/domain/holdingCurrencyLabels.ts`); a version approved before it has none and reprints its appendix exactly as approved, as with the brief, accounts wording and delivery layout markers.

## Impact (docs/CONTRACT_IMPACT_CHECKLIST.md)

| Area | Note |
|---|---|
| Engine and ordering | N/A: no calculation changes. The labels read `nativeMarketValue`, `proposalApprovedValue` and `reportingMarketValue`/`valuation` as `normalizeHoldings` returns them. |
| Desk and previews | N/A: no desk or preview figures change. |
| Store paths | Affected only in text: the note a value correction writes ("Corrected by advisor from CAD 25.00") names the currency code when it isn't the reporting currency. Existing notes are not rewritten. No field added. |
| Readiness | N/A: no check changes; the final-PDF route still re-gates every version. |
| Copilot | N/A: the share and tools are unchanged. |
| Backups | Affected: the approved-version schema (`workspaceBackup.ts`) accepts the new literal marker, optional, like `deliveryLayout`. No store version change and no migration: older versions have no marker. Evidence: a backup with a marked version restores; an unknown marker is refused. |
| Approved versions | Affected: `buildSnapshot` freezes the marker; `checkSnapshot` ignores its absence on an older version; `snapshotTemplateProps` passes it only when frozen. Covered by the fingerprint: removing or altering it fails the integrity check (422 in the final-PDF route). Evidence: an older version's appendix is unchanged; a new version's appendix shows the three currencies. |
| Final-PDF route and meeting view | Affected: workspace drafts (route and `/proposal-pdf/[id]`) pass the marker, so drafts use the new labels. |
| Transitions | N/A: no reference handling changes. |
| Alternatives | N/A. |
| Money semantics | Evidence: the fictional mixed-currency holding (statement CAD 170,000, approved EUR 100,000, EUR/USD 1.0800, reporting USD 108,000) prints each amount with its own currency on Accounts & Assets and in the appendix; no conversion by relabelling. |
| Privacy and authority | Fictional data only; no new service, key or provider. |

## Review on 00d3f0a: "Value in original currency"

The amount in a holding's own currency doesn't always come from a statement: it can be a manual entry (Add holding, `valuationSource.kind = "advisor_entered"`, no source document) or an advisor correction. The holding detail and the new appendix call it **Value in original currency**; Approved value and Reporting value (USD) stay separate columns. The legend says where it can come from. The marker was renamed with it (`original-approved-reporting-v1`); it was never released, so no stored version carries the earlier name. Versions approved before #137 still reprint their historical appendix (Currency, Native value).

Regression: a manually entered CAD 40,000 holding with no source document, issued through the final-PDF route: "Value in original currency … CAD 40.0K — USD 29.2K converted from CAD", never "Statement amount".
