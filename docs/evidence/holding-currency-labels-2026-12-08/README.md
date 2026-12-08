# Holding currency labels (#137): before and after, 8 December 2026

This run was on `61c2691`, where the column was named "Statement amount". It is now **Value in original currency**; the run on the renamed wording is under [Review on 00d3f0a](#review-on-00d3f0a) below.

Fictional workspace reported in USD, seeded into an isolated browser profile (no saved workspace touched):

| Holding | Statement amount | Approved value | Reporting value |
|---|---|---|---|
| Fictional Equity Fund | USD 350,000 | — | USD 350,000 |
| Fictional Core Bond Fund | CAD 170,000 | EUR 100,000 | USD 108,000 (EUR/USD 1.0800; a CAD/USD 0.73 rate is also stored and not used) |
| Fictional Maple Bond Fund (the #137 repro) | CAD 25 | — | USD 18.25 (CAD/USD 0.73) |
| Cash | USD 25,000 | — | USD 25,000 |

Steps ([prev-137.cjs](prev-137.cjs)): Accounts & Assets → Confirm holding values; the bond's Details; confirm Maple; approve version 1 in Review & present; issue the client PDF; read its holdings appendix. The after run also reprints the version approved on production (earlier code) and compares it with the PDF production issued.

- **Before:** production `https://atlas-proposal-engine.vercel.app` (main `2a7f983`). [results-before.txt](results-before.txt)
- **After:** the branch preview at `61c2691` (Vercel renderer, as production). [results-after.txt](results-after.txt): 15 of 15.

| | Before (production) | After (preview) |
|---|---|---|
| Maple row | "$25.00" | "CAD 25.00", "$18.25 converted from CAD" |
| Bond row | "$170,000.00" (no approved value) | "CAD 170,000.00", "Approved EUR 100,000.00", "$108,000.00 converted from EUR" |
| Bond detail | Native value $170,000.00; Reporting value $108,000.00 | Statement amount CAD 170,000.00; Approved value EUR 100,000.00; Reporting value (USD) $108,000.00 converted from EUR |
| Client PDF appendix | Currency / Native value / USD: "CAD $170.0K $108.0K" | Statement amount / Approved value / Reporting value (USD): "CAD 170.0K EUR 100.0K USD 108.0K, converted from EUR", with a legend |
| Version approved before the change, reprinted | | same 20 pages of client text, page for page (clock times aside), same fingerprint `ebe5ec630cdb4521`, appendix still Currency / Native value |

Screenshots: [before-row-maple](before-row-maple.png) / [after-row-maple](after-row-maple.png), [before-row-bond](before-row-bond.png) / [after-row-bond](after-row-bond.png), [before-detail-bond](before-detail-bond.png) / [after-detail-bond](after-detail-bond.png), [before-appendix](before-appendix.png) / [after-appendix](after-appendix.png).

Note: the PDF table form is compact, as before ("CAD 25.0" where the old column read "$25.0").
