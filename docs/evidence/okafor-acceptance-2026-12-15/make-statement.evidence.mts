// PR 8: one more fictional Okafor statement for the acceptance run: a small individual account holding Quartzline
// Instruments (ZZQT), a fictional company with a committed synthetic SEC EDGAR fixture, so automatic enrichment has
// something it can record from the recorded responses. Fictional institution, client, security and numbers.
// Usage: npx tsx docs/evidence/okafor-acceptance-2026-12-15/make-statement.evidence.mts <out.pdf>
import { writeFileSync } from "node:fs";
import { textPdf } from "../../../tests/fixtures/syntheticStatementPdf";

const lines = [
  "*** FICTIONAL SAMPLE STATEMENT - NOT A REAL ACCOUNT ***",
  "Harborview Sample Custody (fictional institution)",
  "Client: Daniel & Priya Okafor (fictional)",
  "Account: Priya Okafor Individual (fictional)",
  "Account Number: XXXX-5530",
  "Statement Date: November 30, 2026",
  "Amounts shown in USD. Not a real client statement.",
  "",
  "Holding                                Symbol      Qty       Price       Market Value",
  "Quartzline Instruments (fictional)     ZZQT        1000      USD 41.25   USD 41,250.00",
  "Cash & Money Market                    CASH        8750      USD 1.00    USD 8,750.00",
  "Total Account Value                                                  USD 50,000.00",
  "",
  "*** FICTIONAL - SYNTHETIC DATA ONLY - NOT A REAL STATEMENT ***",
];
writeFileSync(process.argv[2], textPdf(lines));
