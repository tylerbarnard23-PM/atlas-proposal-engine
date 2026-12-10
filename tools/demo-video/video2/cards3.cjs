// Video 2 cards: title, the test-client note, two PDF close-ups (from the issued final PDF) and the close.
// Usage: node cards3.cjs <cardsDir>  (expects pdf1.png, pdf2.png, pdf4.png and pdf9.png rendered with pdftoppm -r 120)
const { chromium } = require("playwright");
const fs = require("fs");
const OUT = process.argv[2];
const img = (n) => "data:image/png;base64," + fs.readFileSync(`${OUT}/pdf${n}.png`).toString("base64");
const base = (body) => `<!doctype html><html><head><style>
*{box-sizing:border-box;margin:0}
body{width:1920px;height:1080px;font-family:Inter,sans-serif;color:#e8ecf4;
 background:radial-gradient(1200px 800px at 75% 10%,rgba(255,255,255,.07),transparent 60%),linear-gradient(135deg,#0b1629 0%,#13284a 55%,#1e3f6e 100%);
 display:flex;flex-direction:column;justify-content:center;padding:0 180px}
.eyebrow{font-size:26px;letter-spacing:.22em;color:#c9a24a;font-weight:600;text-transform:uppercase}
h1{font-family:"DejaVu Serif",Georgia,serif;font-weight:400;font-size:100px;margin:28px 0 18px;color:#fff}
h2{font-family:"DejaVu Serif",Georgia,serif;font-weight:400;font-size:48px;color:#dfe6f2;margin-bottom:40px}
p,li{font-size:34px;line-height:1.5;color:#c3cde0}
ol{padding-left:44px;margin:10px 0 0} li{margin:6px 0}
.rule{width:220px;height:2px;background:#c9a24a;margin:36px 0}
.pages{display:flex;gap:56px;justify-content:center;align-items:center;margin:0 -120px}
.paper{background:#fff;border-radius:4px;box-shadow:0 30px 80px rgba(0,0,0,.45)}
.paper img{display:block;height:900px}
</style></head><body>${body}</body></html>`;
const cards = {
  intro: `<div class="eyebrow">A demonstration · Part 2</div><h1>Stratovell</h1><h2>From client statements to an approved proposal, with Claude</h2><div class="rule"></div>
    <ol><li>Read two brokerage statement PDFs and check them against their totals</li><li>Record the client's goals and risk tolerance</li><li>Share with Claude, review its draft and approve the actions</li><li>Approve a version and issue the final PDF</li></ol>
    <p style="margin-top:30px;font-size:28px;color:#9fb0cc">Fictional household, fictional advisor, fictional data. Nothing here is investment, tax or legal advice.</p>`,
  testclient: `<div class="eyebrow">About this recording</div><h1 style="font-size:76px">A labelled test client stands in for Claude</h1><div class="rule"></div>
    <p>It connects through the same consent and connector, and returns a fixed example draft.<br>Stratovell labels it as a test example, not Claude's analysis, wherever it appears.</p>
    <p style="margin-top:30px;font-size:28px;color:#9fb0cc">With a real connection, the advisor asks for the proposal in their own Claude conversation.</p>`,
  pdfA: `<div class="pages"><div class="paper"><img src="${img(1)}"></div><div class="paper"><img src="${img(2)}"></div></div>`,
  pdfB: `<div class="pages"><div class="paper"><img src="${img(4)}"></div><div class="paper"><img src="${img(9)}"></div></div>`,
  close: `<div class="eyebrow">Stratovell</div><h1 style="font-size:80px">The advisor decides</h1><div class="rule"></div>
    <ol><li>Statements are checked against their own totals</li><li>Only reviewed answers and labelled holdings are shared with Claude</li><li>Nothing reaches a proposal until the advisor approves it</li></ol>
    <p style="margin-top:30px;font-size:28px;color:#9fb0cc">A demonstration with fictional data. Not a registered adviser; nothing here is investment, tax or legal advice.</p>`,
};
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  for (const [k, v] of Object.entries(cards)) { await p.setContent(base(v)); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/${k}.png` }); }
  await b.close();
})();
