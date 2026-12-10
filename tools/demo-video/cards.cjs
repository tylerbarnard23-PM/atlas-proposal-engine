const { chromium } = require("playwright");
const OUT = process.argv[2];
const base = (body) => `<!doctype html><html><head><style>
@font-face{font-family:Inter;src:local("Inter")}
*{box-sizing:border-box;margin:0}
body{width:1920px;height:1080px;font-family:Inter,sans-serif;color:#e8ecf4;
 background:radial-gradient(1200px 800px at 75% 10%,rgba(255,255,255,.07),transparent 60%),linear-gradient(135deg,#0b1629 0%,#13284a 55%,#1e3f6e 100%);
 display:flex;flex-direction:column;justify-content:center;padding:0 180px}
.eyebrow{font-size:26px;letter-spacing:.22em;color:#c9a24a;font-weight:600;text-transform:uppercase}
h1{font-family:"DejaVu Serif",Georgia,serif;font-weight:400;font-size:112px;margin:28px 0 18px;color:#fff}
h2{font-family:"DejaVu Serif",Georgia,serif;font-weight:400;font-size:52px;color:#dfe6f2;margin-bottom:40px}
p,li{font-size:34px;line-height:1.5;color:#c3cde0}
ol{padding-left:44px;margin:10px 0 0} li{margin:8px 0}
.rule{width:220px;height:2px;background:#c9a24a;margin:36px 0}
.tag{display:inline-block;margin-top:44px;border:2px solid #c9a24a;color:#e7c873;border-radius:999px;padding:10px 26px;font-size:26px;letter-spacing:.06em}
.small{font-size:26px;color:#9fb0cc}
</style></head><body>${body}</body></html>`;
const cards = {
  intro: `<div class="eyebrow">A demonstration</div><h1>Stratovell</h1><h2>Building a client proposal with Claude</h2><div class="rule"></div>
    <p>Fictional household, fictional advisor, fictional data.<br>Nothing here is investment, tax or legal advice.</p>`,
  claude: `<div class="eyebrow">Your recording goes here</div><h1 style="font-size:96px">In Claude</h1>
    <ol><li>Add Stratovell as a custom connector and choose Connect</li><li>Check what's shared, then Share with Claude in Stratovell</li>
    <li>Ask: “Prepare an allocation proposal with Stratovell for the engagement I shared.”</li><li>Claude reads the shared inputs and replies with a Review link</li></ol>
    <div><span class="tag">Placeholder in this first cut</span></div>`,
  outro: `<div class="eyebrow">Stratovell</div><h1 style="font-size:88px">A demonstration</h1><div class="rule"></div>
    <p>Fictional data throughout.<br>Not an investment adviser, and not investment, tax or legal advice.<br>Readiness is a checklist, not a compliance review.<br>The workspace lives in your browser.</p>
    <p class="small" style="margin-top:40px">atlas-proposal-engine.vercel.app</p>`,
};
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  for (const [k, v] of Object.entries(cards)) { await p.setContent(base(v)); await p.waitForTimeout(200); await p.screenshot({ path: `${OUT}/${k}.png` }); }
  await b.close();
})();
