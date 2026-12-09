// Deterministic one-page text PDF for statement-extraction tests (issue #29).
// Letter size, Courier at a given size, one text line per row starting at
// x=36 / y=744 with 18pt spacing, the layout of the synthetic statement the
// production bug was found with. Synthetic data only.

export const ISSUE_29_LINES = [
  "Atlas QA Custodian - Synthetic Holdings Statement",
  "Account: Atlas QA Brokerage - SYNTHETIC DATA ONLY",
  "Statement Date: October 21, 2026",
  "Amounts shown in USD. No real client data.",
  "",
  "Holding                         Symbol      Qty       Price       Market Value",
  "NVIDIA Corp QA Import           NVDA        10000     USD 800.00  USD 8,000,000.00",
  "Vanguard Bond QA Import         BND         1000      USD 100.00  USD 100,000.00",
  "QA Settlement Cash              CASH        200000    USD 1.00    USD 200,000.00",
  "Total Account Value                                           USD 8,300,000.00",
];

// Issues #104/#105: the fictional one-page statement used to rehearse the demo
// video's import chapter. Its six positions are the sample workspace's Taxable
// Brokerage as of April 30, 2026 (total USD 3,667,555.50). Fictional
// institution and client; synthetic data only.
export const FICTIONAL_STATEMENT_LINES = [
  "*** FICTIONAL SAMPLE STATEMENT - NOT A REAL ACCOUNT ***",
  "Northbridge Sample Custody (fictional institution)",
  "Brokerage Account Statement - synthetic data for a software demonstration",
  "Client: Jonathan & Helena Blackwell (fictional)",
  "Account: Blackwell Family - Taxable Brokerage (fictional)",
  "Statement Date: April 30, 2026",
  "Amounts shown in USD. Not a real client statement.",
  "",
  "Holding                                Symbol      Qty       Price       Market Value",
  "Apple Inc.                             AAPL        4200      USD 224.18  USD 941,556.00",
  "Microsoft Corporation                  MSFT        1850      USD 462.73  USD 856,050.50",
  "Vanguard Total Stock Market ETF        VTI         3200      USD 286.42  USD 916,544.00",
  "Berkshire Hathaway Class B             BRK.B       1100      USD 471.05  USD 518,155.00",
  "MA State General Obligation 4.0% 2031  574208ZK4   250000    USD 100.42  USD 251,050.00",
  "Cash & Money Market                    CASH        184200    USD 1.00    USD 184,200.00",
  "Total Account Value                                                  USD 3,667,555.50",
  "",
  "Bond quantity is face value; bond price is per 100 of face value.",
  "*** FICTIONAL - SYNTHETIC DATA ONLY - NOT A REAL STATEMENT ***",
];

// Import review (7 December 2026): a fictional outside statement whose
// income fund row has no readable market value (an unmatched row) and which,
// like most statements, gives no cost basis. The stated total includes the
// unmatched row: 348,000 + 147,000 + 25,000 + 40,000 = 560,000. Fictional
// institution and client; synthetic data only.
export const IMPORT_REVIEW_LINES = [
  "*** FICTIONAL SAMPLE STATEMENT - NOT A REAL ACCOUNT ***",
  "Harbor Point Custody (fictional institution)",
  "Client: Fictional Rivera Household",
  "Account: Rivera Joint Brokerage (fictional)",
  "Statement Date: November 28, 2026",
  "Amounts shown in USD. Not a real client statement.",
  "",
  "Holding                                Symbol      Qty       Price       Market Value",
  "Vanguard Total Stock Market ETF        VTI         1200      USD 290.00  USD 348,000.00",
  "iShares Core US Aggregate Bond ETF     AGG         1500      USD 98.00   USD 147,000.00",
  "Harbor Point Income Fund               HPIFX       2000      USD 12.50",
  "Cash & Money Market                    CASH        40000     USD 1.00    USD 40,000.00",
  "Total Account Value                                                  USD 560,000.00",
  "",
  "*** FICTIONAL - SYNTHETIC DATA ONLY - NOT A REAL STATEMENT ***",
];

// The review of c2de17a: a statement whose USD rows match its USD 100.00 total, plus an unreadable row in CAD. An
// advisor-entered CAD value can't be added to the USD total, so the import can't be verified. Fictional; synthetic.
export const CAD_ROW_LINES = [
  "*** FICTIONAL SAMPLE STATEMENT - NOT A REAL ACCOUNT ***",
  "Northwind Sample Custody (fictional institution)",
  "Statement Date: November 28, 2026",
  "",
  "Holding                                Symbol      Qty       Price       Market Value",
  "Fictional US Index Fund                FUSX        10        USD 10.00   USD 100.00",
  "Fictional Maple Bond Fund              MAPL        5         CAD 5.00",
  "Total Account Value                                                  USD 100.00",
  "*** FICTIONAL - SYNTHETIC DATA ONLY - NOT A REAL STATEMENT ***",
];

const escape = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

// Statement-first onboarding (8 December 2026): the fictional Okafor household's two statements, a joint brokerage
// (USD 3,454,135.00, the eight positions of tests/support/okaforFixture.ts) and a rollover IRA (USD 565,000.00): USD
// 4,019,135.00 together. The third is the brokerage's later statement (same account number, USD 3,488,650.00): an
// overlap, never a third account. Fictional institution, client and numbers; synthetic data only.
const OKAFOR_HEAD = ["*** FICTIONAL SAMPLE STATEMENT - NOT A REAL ACCOUNT ***", "Harborview Sample Custody (fictional institution)", "Client: Daniel & Priya Okafor (fictional)"];
const OKAFOR_COLUMNS = "Holding                                Symbol      Qty       Price       Market Value";
const OKAFOR_FOOT = "*** FICTIONAL - SYNTHETIC DATA ONLY - NOT A REAL STATEMENT ***";

export const OKAFOR_BROKERAGE_LINES = [
  ...OKAFOR_HEAD,
  "Account: Okafor Joint Brokerage (fictional)",
  "Account Number: XXXX-4417",
  "Statement Date: November 30, 2026",
  "Amounts shown in USD. Not a real client statement.",
  "",
  OKAFOR_COLUMNS,
  "Apple Inc.                             AAPL        3800      USD 231.40  USD 879,320.00",
  "NVIDIA Corporation                     NVDA        6000      USD 123.63  USD 741,780.00",
  "Microsoft Corporation                  MSFT        1400      USD 468.20  USD 655,480.00",
  "Vanguard Total Stock Market ETF        VTI         2500      USD 227.05  USD 567,625.00",
  "Vanguard Total Intl Stock ETF          VXUS        2600      USD 64.30   USD 167,180.00",
  "iShares Core US Aggregate Bond ETF     AGG         1500      USD 99.10   USD 148,650.00",
  "NY State General Obligation 3.5% 2032  64990FAB1   200000    USD 98.85   USD 197,700.00",
  "Cash & Money Market                    CASH        96400     USD 1.00    USD 96,400.00",
  "Total Account Value                                                  USD 3,454,135.00",
  "",
  "Bond quantity is face value; bond price is per 100 of face value.",
  OKAFOR_FOOT,
];

export const OKAFOR_IRA_LINES = [
  ...OKAFOR_HEAD,
  "Account: Daniel Okafor Rollover IRA (fictional)",
  "Account Number: XXXX-8823",
  "Statement Date: November 30, 2026",
  "Amounts shown in USD. Not a real client statement.",
  "",
  OKAFOR_COLUMNS,
  "Vanguard Total Stock Market ETF        VTI         1200      USD 227.05  USD 272,460.00",
  "Vanguard Total Intl Stock ETF          VXUS        1500      USD 64.30   USD 96,450.00",
  "iShares Core US Aggregate Bond ETF     AGG         1000      USD 99.10   USD 99,100.00",
  "Cash & Money Market                    CASH        96990     USD 1.00    USD 96,990.00",
  "Total Account Value                                                  USD 565,000.00",
  "",
  OKAFOR_FOOT,
];

export const OKAFOR_BROKERAGE_LATER_LINES = [
  ...OKAFOR_HEAD,
  "Account: Okafor Joint Brokerage (fictional)",
  "Account Number: XXXX-4417",
  "Statement Date: December 5, 2026",
  "Amounts shown in USD. Not a real client statement.",
  "",
  OKAFOR_COLUMNS,
  "Apple Inc.                             AAPL        3800      USD 235.00  USD 893,000.00",
  "NVIDIA Corporation                     NVDA        6000      USD 125.00  USD 750,000.00",
  "Microsoft Corporation                  MSFT        1400      USD 470.00  USD 658,000.00",
  "Vanguard Total Stock Market ETF        VTI         2500      USD 230.00  USD 575,000.00",
  "Vanguard Total Intl Stock ETF          VXUS        2600      USD 65.00   USD 169,000.00",
  "iShares Core US Aggregate Bond ETF     AGG         1500      USD 99.50   USD 149,250.00",
  "NY State General Obligation 3.5% 2032  64990FAB1   200000    USD 99.00   USD 198,000.00",
  "Cash & Money Market                    CASH        96400     USD 1.00    USD 96,400.00",
  "Total Account Value                                                  USD 3,488,650.00",
  "",
  "Bond quantity is face value; bond price is per 100 of face value.",
  OKAFOR_FOOT,
];

// The review of 95a80e2: one consolidated document with the brokerage and IRA pages, each under its own account
// header and total, and one household total. Fictional data only.
const okaforPage = (lines: string[]) => lines.filter((l) => l !== OKAFOR_FOOT && !OKAFOR_HEAD.includes(l));
export const OKAFOR_CONSOLIDATED_PAGES = [
  [...OKAFOR_HEAD, "Consolidated statement: 2 accounts", "", ...okaforPage(OKAFOR_BROKERAGE_LINES)],
  [...okaforPage(OKAFOR_IRA_LINES), "Total Household Value                                                USD 4,019,135.00", "", OKAFOR_FOOT],
];
/** The same pages with the second account header missing: the IRA's rows can't be attributed. */
export const OKAFOR_CONSOLIDATED_UNATTRIBUTED_PAGES = [
  OKAFOR_CONSOLIDATED_PAGES[0],
  OKAFOR_CONSOLIDATED_PAGES[1].filter((l) => !l.startsWith("Account")),
];

// The review of bad7482 (#139). Fictional data only.
const fictionalStatement = (account: string, number: string, date: string, rows: string[], total: string | null, extra: string[] = []) => [
  ...OKAFOR_HEAD,
  `Account: ${account}`,
  `Account Number: ${number}`,
  `Statement Date: ${date}`,
  "Amounts shown in USD. Not a real client statement.",
  "",
  OKAFOR_COLUMNS,
  ...rows,
  ...(total ? [`Total Account Value                                                  USD ${total}`] : []),
  ...extra,
  "",
  OKAFOR_FOOT,
];
const SWEEP_ACCOUNT = "Okafor Sweep Brokerage (fictional)";
/** 1. A USD 3.5 million account with a USD 2.00 cash sweep, saved first. */
export const SWEEP_SAVED_LINES = fictionalStatement(SWEEP_ACCOUNT, "XXXX-6060", "November 30, 2026", [
  "Alpha Growth Fund (fictional)          ALPHX       10000     USD 200.00  USD 2,000,000.00",
  "Beta Income Fund (fictional)           BETAX       14999.98  USD 100.00  USD 1,499,998.00",
  "Cash Sweep (fictional)                 SWEEP       2         USD 1.00    USD 2.00",
], "3,500,000.00");
/** The next statement with its USD 2.00 sweep row missing: its rows are USD 2.00 short of its printed total. */
export const SWEEP_MISSING_LINES = fictionalStatement(SWEEP_ACCOUNT, "XXXX-6060", "December 5, 2026", [
  "Alpha Growth Fund (fictional)          ALPHX       10000     USD 201.00  USD 2,010,000.00",
  "Beta Income Fund (fictional)           BETAX       14999.98  USD 100.00  USD 1,499,998.00",
], "3,510,000.00");
/** The control: the same statement with its sweep row, exact to the cent. */
export const SWEEP_COMPLETE_LINES = fictionalStatement(SWEEP_ACCOUNT, "XXXX-6060", "December 5, 2026", [
  "Alpha Growth Fund (fictional)          ALPHX       10000     USD 201.00  USD 2,010,000.00",
  "Beta Income Fund (fictional)           BETAX       14999.98  USD 100.00  USD 1,499,998.00",
  "Cash Sweep (fictional)                 SWEEP       2         USD 1.00    USD 2.00",
], "3,510,000.00");

/** 2. A document declaring two accounts, with two equal totals, whose second account header is missing. */
export const DECLARED_TWO_EQUAL_PAGES = [
  [
    ...OKAFOR_HEAD,
    "Consolidated statement: 2 accounts",
    "Statement Date: November 30, 2026",
    "",
    "Account: Okafor Joint Brokerage (fictional)",
    "Account Number: XXXX-4417",
    OKAFOR_COLUMNS,
    "Alpha Growth Fund (fictional)          ALPHX       1000      USD 300.00  USD 300,000.00",
    "Beta Income Fund (fictional)           BETAX       2000      USD 100.00  USD 200,000.00",
    "Total Account Value                                                  USD 500,000.00",
  ],
  [
    OKAFOR_COLUMNS,
    "Vanguard Total Stock Market ETF        VTI         1000      USD 250.00  USD 250,000.00",
    "Cash & Money Market                    CASH        250000    USD 1.00    USD 250,000.00",
    "Total Account Value                                                  USD 500,000.00",
    "",
    OKAFOR_FOOT,
  ],
];
/** The same two equal totals, no declaration: each total closes a different group of rows. */
export const UNDECLARED_TWO_EQUAL_PAGES = [DECLARED_TWO_EQUAL_PAGES[0].filter((l) => !l.startsWith("Consolidated statement")), DECLARED_TWO_EQUAL_PAGES[1]];
/** Control: one account over two pages, its own header repeated on the second page, one total. */
export const REPEATED_HEADER_PAGES = [
  [
    ...OKAFOR_HEAD,
    "Account: Okafor Joint Brokerage (fictional)",
    "Account Number: XXXX-4417",
    "Statement Date: November 30, 2026",
    OKAFOR_COLUMNS,
    "Alpha Growth Fund (fictional)          ALPHX       1000      USD 300.00  USD 300,000.00",
    "Beta Income Fund (fictional)           BETAX       2000      USD 100.00  USD 200,000.00",
  ],
  [
    "Account: Okafor Joint Brokerage (fictional)",
    "Account Number: XXXX-4417",
    OKAFOR_COLUMNS,
    "Vanguard Total Stock Market ETF        VTI         1000      USD 250.00  USD 250,000.00",
    "Cash & Money Market                    CASH        250000    USD 1.00    USD 250,000.00",
    "Total Account Value                                                  USD 1,000,000.00",
    "",
    OKAFOR_FOOT,
  ],
];
/** Control: two clearly identified accounts with equal balances, declared, with a household total. */
export const EQUAL_BALANCES_PAGES = [
  DECLARED_TWO_EQUAL_PAGES[0],
  [
    "Account: Daniel Okafor Rollover IRA (fictional)",
    "Account Number: XXXX-8823",
    ...DECLARED_TWO_EQUAL_PAGES[1].slice(0, 4),
    "Total Household Value                                                USD 1,000,000.00",
    "",
    OKAFOR_FOOT,
  ],
];

/** 3. A USD brokerage and a CAD account, each reconciled with its own total, and no household total. */
export const USD_CAD_PAGES = [
  [...OKAFOR_HEAD, "Consolidated statement: 2 accounts", "", ...OKAFOR_BROKERAGE_LINES.filter((l) => l !== OKAFOR_FOOT && !OKAFOR_HEAD.includes(l))],
  [
    "Account: Okafor Canadian Account (fictional)",
    "Account Number: XXXX-3131",
    "Statement Date: November 30, 2026",
    "Amounts shown in CAD. Not a real client statement.",
    "",
    OKAFOR_COLUMNS,
    "Fictional Maple Bond Fund              MAPL        4000      CAD 25.00   CAD 100,000.00",
    "Fictional Canadian Equity Fund         CANEQ       2000      CAD 25.00   CAD 50,000.00",
    "Total Account Value                                                  CAD 150,000.00",
    "",
    OKAFOR_FOOT,
  ],
];
/** The same with a household total in USD only, which can't be compared with a CAD account without its rate. */
export const USD_CAD_USD_HOUSEHOLD_PAGES = [USD_CAD_PAGES[0], [...USD_CAD_PAGES[1].slice(0, -2), "Total Household Value                                                USD 3,564,000.00", "", OKAFOR_FOOT]];

// The review of 46fa4f4 (#139). Fictional data only.
const totalLine = (printed: string) => `Total Account Value                                                  ${printed}`;
/** 1. The sweep account's next statement, its USD 2.00 sweep missing, its total printed as given (rows: USD 3,454,135.00). */
export const sweepShortLines = (printedTotal: string) =>
  fictionalStatement(SWEEP_ACCOUNT, "XXXX-6060", "December 5, 2026", [
    "Alpha Growth Fund (fictional)          ALPHX       10000     USD 195.41  USD 1,954,137.00",
    "Beta Income Fund (fictional)           BETAX       14999.98  USD 100.00  USD 1,499,998.00",
  ], null, [totalLine(printedTotal)]);
/** The control: the same statement with its sweep, its total printed with the currency code after it. */
export const SWEEP_FULL_SUFFIX_LINES = fictionalStatement(SWEEP_ACCOUNT, "XXXX-6060", "December 5, 2026", [
  "Alpha Growth Fund (fictional)          ALPHX       10000     USD 195.41  USD 1,954,137.00",
  "Beta Income Fund (fictional)           BETAX       14999.98  USD 100.00  USD 1,499,998.00",
  "Cash Sweep (fictional)                 SWEEP       2         USD 1.00    USD 2.00",
], null, [totalLine("3,454,137.00 USD")]);
/** 2. The consolidated Okafor statement (USD accounts) with its household total printed in CAD. */
export const OKAFOR_CAD_HOUSEHOLD_PAGES = [
  OKAFOR_CONSOLIDATED_PAGES[0],
  OKAFOR_CONSOLIDATED_PAGES[1].map((l) => (l.startsWith("Total Household Value") ? "Total Household Value                                                CAD 5,490,621.58" : l)),
];
/** 3. A valid single-account statement whose footer mentions consolidating two accounts. */
export const OKAFOR_BROKERAGE_FOOTER_GUIDE_LINES = [
  ...OKAFOR_BROKERAGE_LINES.slice(0, -1),
  "See our guide to consolidating two accounts at example.invalid (fictional).",
  OKAFOR_BROKERAGE_LINES[OKAFOR_BROKERAGE_LINES.length - 1],
];
/** Explicit declarations in other words still count: "This statement covers two accounts". */
export const DECLARED_COVERS_TWO_PAGES = [
  DECLARED_TWO_EQUAL_PAGES[0].map((l) => (l.startsWith("Consolidated statement") ? "This statement covers two accounts." : l)),
  DECLARED_TWO_EQUAL_PAGES[1],
];

// The review of ed50b74 (#139). Fictional data only.
/** The sweep account's December statement with every row (USD 3,454,137.00), its total printed as given. */
export const sweepFullLines = (printedTotal: string) =>
  fictionalStatement(SWEEP_ACCOUNT, "XXXX-6060", "December 5, 2026", [
    "Alpha Growth Fund (fictional)          ALPHX       10000     USD 195.41  USD 1,954,137.00",
    "Beta Income Fund (fictional)           BETAX       14999.98  USD 100.00  USD 1,499,998.00",
    "Cash Sweep (fictional)                 SWEEP       2         USD 1.00    USD 2.00",
  ], null, [totalLine(printedTotal)]);
/** A summary page for the same account: its header again and its account total, printed as given, with no rows. */
export const sweepSummaryPage = (printedTotal: string) =>
  fictionalStatement(SWEEP_ACCOUNT, "XXXX-6060", "December 5, 2026", [], null, [totalLine(printedTotal)]).filter((l) => l !== OKAFOR_COLUMNS);

// The review of c692215 (#139). Fictional data only.
/** The sweep account's December statement with one holding in USD and one in CAD, its total printed as given. */
export const sweepMixedCurrencyLines = (printedTotal: string) =>
  fictionalStatement(SWEEP_ACCOUNT, "XXXX-6060", "December 5, 2026", [
    "Alpha Growth Fund (fictional)          ALPHX       10000     USD 195.41  USD 1,954,137.00",
    "Beta Income Fund (fictional)           BETAX       14999.98  CAD 100.00  CAD 1,499,998.00",
  ], null, [totalLine(printedTotal)]);
/** A summary page for the same account with a household reporting total under its account total. */
export const sweepSummaryWithHouseholdPage = (printedTotal: string, household: string) => {
  const page = sweepSummaryPage(printedTotal);
  const at = page.indexOf(totalLine(printedTotal)) + 1;
  return [...page.slice(0, at), `Total Household Value                                                ${household}`, ...page.slice(at)];
};

export interface PlacedText {
  text: string;
  /** Display coordinates: x from the left edge, y from the top, as the page is seen. */
  x: number;
  y: number;
  size?: number;
  bold?: boolean;
  /** Right-align at x instead of starting at x (numeric columns). */
  align?: "left" | "right";
}

/**
 * Multi-page PDF with individually placed text, optionally on landscape pages
 * stored as portrait with /Rotate 90 and rotated text matrices, the way some
 * report generators write them. Courier throughout (Courier-Bold for bold), so
 * every character is 0.6 em wide and right alignment is exact.
 */
export function placedTextPdf(pages: { rotate?: 0 | 90; items: PlacedText[] }[]): Uint8Array {
  const W = 612;
  const H = 792;
  const objects: string[] = ["<< /Type /Catalog /Pages 2 0 R >>", ""];
  const pageIds: number[] = [];
  const fontRegular = 3;
  const fontBold = 4;
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>");
  for (const page of pages) {
    const rotated = page.rotate === 90;
    const ops: string[] = [];
    for (const it of page.items) {
      const size = it.size ?? 8;
      // Courier's space is exactly 0.6 em, pdf.js's upper bound for a space
      // inside a run; rounding then splits long phrases into words. A slightly
      // narrower space (word spacing) keeps each phrase one item, as a
      // proportional font's would be.
      const tw = -0.02 * size;
      const width = it.text.length * 0.6 * size + (it.text.split(" ").length - 1) * tw;
      const dx = it.align === "right" ? it.x - width : it.x;
      // /Rotate 90 maps display (x, yTop) to user space (yTop, x), with the
      // text direction along user +y: Tm = [0 1 -1 0 yTop x], size set by Tf.
      const tm = rotated ? `0 1 -1 0 ${it.y} ${dx}` : `1 0 0 1 ${dx} ${H - it.y}`;
      ops.push(`BT /${it.bold ? "F2" : "F1"} ${size} Tf ${tw} Tw ${tm} Tm (${escape(it.text)}) Tj ET`);
    }
    const content = ops.join("\n");
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const contentId = objects.length;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}]${rotated ? " /Rotate 90" : ""} /Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(objects.length);
  }
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map((i) => `${i} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) pdf += `${String(o).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

/** Builds the PDF bytes: each line drawn with one Tj, as common PDF libraries do. */
export function textPdf(lines: string[], opts: { fontSize?: number; x?: number; y?: number; leading?: number } = {}): Uint8Array {
  return textPdfPages([lines], opts);
}

/** The same, one page per list of lines (a consolidated statement: one account per page). */
export function textPdfPages(pages: string[][], opts: { fontSize?: number; x?: number; y?: number; leading?: number } = {}): Uint8Array {
  const { fontSize = 9, x = 36, y = 744, leading = 18 } = opts;
  const contents = pages.map((lines) => {
    const ops = [`BT /F1 ${fontSize} Tf ${x} ${y} Td`];
    lines.forEach((line, i) => {
      if (i > 0) ops.push(`0 -${leading} Td`);
      if (line) ops.push(`(${escape(line)}) Tj`);
    });
    ops.push("ET");
    return ops.join("\n");
  });
  // Objects: 1 catalog, 2 pages, 3 font, then a page and its content stream per page.
  const pageId = (i: number) => 4 + i * 2;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>",
    ...contents.flatMap((content, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageId(i) + 1} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ]),
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) pdf += `${String(o).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}
