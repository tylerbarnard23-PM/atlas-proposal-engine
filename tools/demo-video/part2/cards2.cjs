const { chromium } = require("playwright");
const fs = require("fs");
const OUT = process.argv[2];
const img = "data:image/png;base64," + fs.readFileSync(`${OUT}/stmt-crop.png`).toString("base64");
const base = (body) => `<!doctype html><html><head><style>
*{box-sizing:border-box;margin:0}
body{width:1920px;height:1080px;font-family:Inter,sans-serif;color:#e8ecf4;
 background:radial-gradient(1200px 800px at 75% 10%,rgba(255,255,255,.07),transparent 60%),linear-gradient(135deg,#0b1629 0%,#13284a 55%,#1e3f6e 100%);
 display:flex;flex-direction:column;justify-content:center;padding:0 180px}
.eyebrow{font-size:26px;letter-spacing:.22em;color:#c9a24a;font-weight:600;text-transform:uppercase}
h1{font-family:"DejaVu Serif",Georgia,serif;font-weight:400;font-size:104px;margin:28px 0 18px;color:#fff}
h2{font-family:"DejaVu Serif",Georgia,serif;font-weight:400;font-size:50px;color:#dfe6f2;margin-bottom:40px}
p,li{font-size:34px;line-height:1.5;color:#c3cde0}
ol{padding-left:44px;margin:10px 0 0} li{margin:6px 0}
.rule{width:220px;height:2px;background:#c9a24a;margin:36px 0}
.row{display:flex;align-items:center;gap:70px}
.paper{background:#fff;border-radius:6px;box-shadow:0 30px 80px rgba(0,0,0,.45);padding:18px}
.paper img{display:block;height:820px}
</style></head><body>${body}</body></html>`;
const cards = {
  intro: `<div class="eyebrow">A demonstration · Part 2</div><h1>Stratovell</h1><h2>From a client statement to a proposal with Claude</h2><div class="rule"></div>
    <ol><li>Read a brokerage statement PDF into the client's account</li><li>Record the client's objectives and risk profile</li><li>Ask Claude for an allocation proposal, and review it</li></ol>
    <p style="margin-top:30px;font-size:28px;color:#9fb0cc">Fictional household, fictional advisor, fictional data. Nothing here is investment, tax or legal advice.</p>`,
  statement: `<div class="row" style="margin-left:-80px"><div style="width:520px;flex:none"><div class="eyebrow">The source</div>
    <h1 style="font-size:68px;line-height:1.15">The client's statement</h1><div class="rule"></div>
    <p>One page, eight positions:<br>stocks, ETFs, a municipal bond and cash.</p><p style="margin-top:24px;font-size:26px;color:#9fb0cc">A fictional statement from a fictional custodian.</p></div>
    <div class="paper"><img src="${img}"></div></div>`,
};
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  for (const [k, v] of Object.entries(cards)) { await p.setContent(base(v)); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/${k}.png` }); }
  await b.close();
})();
