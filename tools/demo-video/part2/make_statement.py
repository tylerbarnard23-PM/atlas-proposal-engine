"""A fictional one-page brokerage statement in the layout Stratovell's PDF reader is tested with (Courier, one Tj per line).
Fictional institution, client and prices; synthetic data for a software demonstration."""
import sys
rows = [  # name, symbol, qty, price
    ("Apple Inc.", "AAPL", 3800, 231.40),
    ("NVIDIA Corporation", "NVDA", 5200, 142.65),
    ("Microsoft Corporation", "MSFT", 1400, 468.20),
    ("Vanguard Total Stock Market ETF", "VTI", 1900, 298.75),
    ("Vanguard Total Intl Stock ETF", "VXUS", 2600, 64.30),
    ("iShares Core U.S. Aggregate Bond ETF", "AGG", 1500, 99.10),
]
bond = ("NY State General Obligation 3.5% 2032", "649791QJ2", 200000, 98.85)
cash = 96400.00
fmt = lambda v: f"USD {v:,.2f}"
lines = [
    "*** FICTIONAL SAMPLE STATEMENT - NOT A REAL ACCOUNT ***",
    "Harborview Sample Custody (fictional institution)",
    "Brokerage Account Statement - synthetic data for a software demonstration",
    "Client: Daniel & Priya Okafor (fictional)",
    "Account: Okafor Joint Brokerage (fictional)",
    "Statement Date: November 30, 2026",
    "Amounts shown in USD. Not a real client statement.",
    "",
    "Holding                                Symbol      Qty       Price       Market Value",
]
total = 0
for n, s, q, p in rows:
    v = round(q * p, 2); total += v
    lines.append(f"{n:<39}{s:<12}{q:<10}{('USD %.2f' % p):<12}{fmt(v)}")
n, s, q, p = bond; v = round(q * p / 100, 2); total += v
lines.append(f"{n:<39}{s:<12}{q:<10}{('USD %.2f' % p):<12}{fmt(v)}")
lines.append(f"{'Cash & Money Market':<39}{'CASH':<12}{int(cash):<10}{'USD 1.00':<12}{fmt(cash)}"); total += cash
lines += [f"{'Total Account Value':<75}{fmt(total)}", "", "Bond quantity is face value; bond price is per 100 of face value.",
          "*** FICTIONAL - SYNTHETIC DATA ONLY - NOT A REAL STATEMENT ***"]
esc = lambda t: t.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
ops = ["BT /F1 9 Tf 36 744 Td"] + [("0 -18 Td " if i else "") + (f"({esc(l)}) Tj" if l else "") for i, l in enumerate(lines)] + ["ET"]
content = "\n".join(ops)
objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>",
        f"<< /Length {len(content)} >>\nstream\n{content}\nendstream"]
pdf, offs = "%PDF-1.4\n", []
for i, b in enumerate(objs):
    offs.append(len(pdf)); pdf += f"{i+1} 0 obj\n{b}\nendobj\n"
x = len(pdf)
pdf += f"xref\n0 {len(objs)+1}\n0000000000 65535 f \n" + "".join(f"{o:010d} 00000 n \n" for o in offs)
pdf += f"trailer\n<< /Size {len(objs)+1} /Root 1 0 R >>\nstartxref\n{x}\n%%EOF\n"
open(sys.argv[1], "w", encoding="latin-1").write(pdf)
print("\n".join(lines)); print("total", total)
