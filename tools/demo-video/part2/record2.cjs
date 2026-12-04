// Video 2, Stratovell side: a new fictional engagement, the statement PDF import, values confirmed, the objectives and
// risk questionnaire with the advisor review, then Stratovell AI. Then (not recorded) a workspace backup for the owner.
// Usage: node record2.cjs <site origin> <outDir> <durations.json> <statement.pdf>
//   local: the built app on connector.localhost with PGlite; a labelled MCP test client stands in for Claude's draft
// Usage: node record.cjs <live|local> <outDir> <durations.json>
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const SITE = process.argv[2];
const OUT = process.argv[3];
const DUR = JSON.parse(fs.readFileSync(process.argv[4], "utf8"));
const PDF = process.argv[5];
const GAP = 0.7; // seconds of quiet after each line

const CURSOR = `(() => {
  if (window.__cur) return; window.__cur = 1;
  const add = () => {
    const c = document.createElement("div");
    c.id = "__cursor";
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M3 2l7 19 2.6-7.6L20 11z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    Object.assign(c.style, { position: "fixed", left: "-40px", top: "-40px", zIndex: 2147483647, pointerEvents: "none", transition: "transform .12s" });
    const r = document.createElement("div");
    Object.assign(r.style, { position: "fixed", width: "34px", height: "34px", marginLeft: "-17px", marginTop: "-17px", borderRadius: "50%", border: "3px solid rgba(201,148,34,.9)", zIndex: 2147483646, pointerEvents: "none", opacity: 0, transition: "opacity .25s, transform .25s", transform: "scale(.4)" });
    document.documentElement.append(c, r);
    const pos = sessionStorage.getItem("__cursor_pos");
    if (pos) { const [x, y] = JSON.parse(pos); c.style.left = x + "px"; c.style.top = y + "px"; }
    addEventListener("mousemove", (e) => { c.style.left = e.clientX - 3 + "px"; c.style.top = e.clientY - 2 + "px"; r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px"; sessionStorage.setItem("__cursor_pos", JSON.stringify([e.clientX - 3, e.clientY - 2])); }, true);
    addEventListener("mousedown", () => { r.style.opacity = 1; r.style.transform = "scale(1)"; c.style.transform = "scale(.85)"; }, true);
    addEventListener("mouseup", () => { setTimeout(() => { r.style.opacity = 0; r.style.transform = "scale(.4)"; }, 180); c.style.transform = ""; }, true);
  };
  if (document.documentElement) add(); else addEventListener("DOMContentLoaded", add);
})();`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Date.now() / 1000;

(async () => {
  fs.mkdirSync(path.join(OUT, "frames"), { recursive: true });
  const browser = await chromium.launch({ args: ["--force-device-scale-factor=1.5", "--window-size=1280,720"] });
  const ctx = await browser.newContext({ viewport: null, acceptDownloads: true });
  await ctx.addInitScript(CURSOR);
  await ctx.route("https://claude.ai/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>Claude</title><p>Claude (intercepted)</p>" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => console.error("PAGEERROR", e.message.slice(0, 300)));

  // --- the cursor and motion helpers ---
  let mx = 640, my = 400;
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  async function glide(x, y, ms = 650) {
    const sx = mx, sy = my, n = Math.max(8, Math.round(ms / 16));
    for (let i = 1; i <= n; i++) {
      const k = ease(i / n);
      await page.mouse.move(sx + (x - sx) * k, sy + (y - sy) * k);
      await sleep(ms / n);
    }
    mx = x; my = y;
  }
  async function center(loc) {
    await loc.waitFor({ state: "visible" });
    const b = await loc.boundingBox();
    return [b.x + Math.min(b.width / 2, 140), b.y + b.height / 2];
  }
  async function moveTo(loc, ms) { const [x, y] = await center(loc); await glide(x, y, ms); }
  async function click(loc) {
    await scrollTo(loc, "nearest");
    await moveTo(loc);
    await sleep(220);
    await page.mouse.down(); await sleep(90); await page.mouse.up();
    await sleep(250);
  }
  async function scrollTo(loc, block = "center") {
    await loc.waitFor();
    await loc.evaluate((el, block) => el.scrollIntoView({ behavior: "smooth", block }), block);
    await sleep(900);
  }
  async function go(url) {
    await page.goto(url);
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.mouse.move(mx, my);
    await sleep(300);
  }

  // --- screencast ---
  const frames = [];
  let n = 0, capturing = false;
  const cdp = await ctx.newCDPSession(page);
  cdp.on("Page.screencastFrame", async (f) => {
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
    if (!capturing) return;
    const file = `f${String(++n).padStart(6, "0")}.jpg`;
    fs.writeFileSync(path.join(OUT, "frames", file), Buffer.from(f.data, "base64"));
    frames.push({ file, t: f.metadata.timestamp });
  });
  const startCast = () => cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });

  // --- the narration timeline ---
  const marks = {};
  async function line(id, action) {
    const t0 = now();
    marks[id] = t0;
    await action(t0);
    const until = t0 + DUR[id] + GAP;
    while (now() < until) await sleep(50);
    console.log(id, "held", (now() - t0).toFixed(1), "s for", DUR[id], "s of speech");
  }
  const at = async (t0, frac) => { const until = t0 + DUR_LINE * frac; while (now() < until) await sleep(40); };
  let DUR_LINE = 0;
  const L2 = (id, fn) => line(id, async (t0) => { DUR_LINE = DUR[id]; await fn(t0); });

  const sidebar = (name) => page.getByRole("link", { name: new RegExp("^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first();
  const pick = (q, label) => page.locator(`[aria-labelledby="dq-${q}"]`).getByRole("button", { name: label, exact: true });
  async function typeInto(loc, text) { await click(loc); await page.keyboard.type(text, { delay: 40 }); await sleep(150); }

  // Set-up, not recorded: a fresh visitor's blank engagement.
  await page.goto(`${SITE}/sample/start-own`);
  await page.waitForURL(/client-profile/);
  await page.waitForLoadState("networkidle").catch(() => {});
  await sleep(800);
  await startCast(); await sleep(400); capturing = true; await sleep(300);
  marks.begin = now();

  await L2("a02", async (t0) => {
    await sleep(700);
    const inputs = page.locator("main input");
    await typeInto(inputs.nth(0), "Daniel & Priya Okafor");
    await typeInto(inputs.nth(1), "Daniel & Priya");
    await typeInto(inputs.nth(2), "Okafor Household");
  });
  await L2("a03", async (t0) => {
    await click(sidebar("Accounts & Assets"));
    await page.waitForURL(/accounts-assets/);
    await sleep(500);
    await click(page.getByRole("button", { name: "Add your first account" }));
    await typeInto(page.getByPlaceholder("e.g. Smith Family — Joint Brokerage"), "Okafor Joint Brokerage");
    const sel = page.locator('.fixed.inset-0 select').first();
    await moveTo(sel, 500); await sel.selectOption("brokerage"); await sleep(300);
    const inst = page.locator('.fixed.inset-0 input').nth(1);
    await typeInto(inst, "Harborview Sample Custody");
    await click(page.getByRole("button", { name: /^(Add account|Save|Create account)$/ }).last());
    await sleep(600);
  });
  marks.a04_cut = now();
  const ws = JSON.parse(await page.evaluate(() => localStorage.getItem("atlas-proposal-engine"))).state;
  const accountId = ws.accounts.find((a) => a.name === "Okafor Joint Brokerage").id;
  await L2("a05", async (t0) => {
    await moveTo(sidebar("Import Center"), 600);
    await go(`${SITE}/import-center?account=${encodeURIComponent(accountId)}`);
    await click(page.getByText("PDF statement", { exact: true }).first());
    await moveTo(page.getByRole("button", { name: "Choose PDF" }), 600);
    await at(t0, 0.45);
    const [fc] = await Promise.all([page.waitForEvent("filechooser"), click(page.getByRole("button", { name: "Choose PDF" }))]);
    await fc.setFiles(PDF);
    await page.getByText(/Matches the statement/).waitFor();
    await moveTo(page.getByText(/Read in your browser/).first(), 800);
  });
  await L2("a06", async (t0) => {
    const table = page.getByText("Asset class", { exact: true }).first();
    await scrollTo(table, "start");
    await page.evaluate(() => window.scrollBy({ top: -160, behavior: "smooth" })); await sleep(500);
    await moveTo(page.getByText("Equity", { exact: true }).first(), 700);
    await sleep(600);
    await moveTo(page.getByText("Fixed Income", { exact: true }).last(), 700);
    await sleep(600);
    await moveTo(page.getByText("Nov 30, 2026").first(), 700);
    await at(t0, 0.72);
    await moveTo(page.getByText(/Matches the statement/).first(), 800);
  });
  await L2("a07", async (t0) => {
    await click(page.getByRole("button", { name: "Add to Okafor Joint Brokerage" }));
    await page.waitForURL(/accounts-assets/);
    await sleep(900);
    const all = page.getByRole("button", { name: /Confirm all without flags/ });
    await scrollTo(all, "center");
    await moveTo(page.getByText(/Document line/).first(), 700);
    await at(t0, 0.6);
    await click(all);
    await sleep(800);
  });
  await L2("a08", async (t0) => {
    await click(sidebar("Client objectives"));
    await page.waitForURL(/client-objectives/);
    await sleep(700);
    await scrollTo(pick("objectives", "Reduce concentration"), "center");
    await moveTo(page.getByText("Not discussed yet").first(), 700);
  });
  await L2("a09", async (t0) => {
    await click(pick("objectives", "Reduce concentration"));
    await typeInto(page.locator("#dq-timeHorizon-years"), "15");
    await click(pick("liquidity", "Planned withdrawal"));
    await typeInto(page.locator("#dq-liquidity-amount"), "250000");
    const cur = page.locator("#dq-liquidity-currency"); await moveTo(cur, 400); await cur.selectOption("USD"); await sleep(200);
    await click(page.locator('[aria-labelledby="dq-liquidity-period"]').getByRole("button", { name: "1–3 years" }));
  });
  await L2("a10", async (t0) => {
    await click(pick("income", "No income needed"));
    await click(pick("lossWillingness", "Moderate"));
    await click(pick("lossAbility", "Moderate"));
    await click(pick("taxSensitivity", "High"));
  });
  await L2("a11", async (t0) => {
    await click(pick("securitiesToRetain", "None"));
    await click(pick("restrictedInvestments", "None"));
    await typeInto(page.locator("#dq-otherConstraints-text"), "Prefers low-cost index funds for new money.");
  });
  await L2("a12", async (t0) => {
    await click(page.getByTestId("record-review"));
    await sleep(700);
    await moveTo(page.getByTestId("discovery-summary"), 700);
  });
  await L2("a13", async (t0) => {
    await click(sidebar("Stratovell AI"));
    await page.waitForURL(/copilot/);
    await sleep(900);
    await moveTo(page.getByText(/objectives reviewed/).first(), 800);
    await at(t0, 0.65);
    await moveTo(page.getByRole("button", { name: "Connect Claude" }).first(), 800);
  });
  marks.end = now();
  await sleep(300);
  capturing = false;
  await cdp.send("Page.stopScreencast").catch(() => {});
  fs.writeFileSync(path.join(OUT, "timeline.json"), JSON.stringify({ frames, marks }, null, 1));
  console.log(`${frames.length} frames, ${(marks.end - marks.begin).toFixed(1)} s`);

  // Not recorded: the engagement as a workspace backup, for the owner to restore in their own browser.
  await page.goto(`${SITE}/settings`);
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export workspace backup" }).click();
  const d = await dl;
  await d.saveAs(path.join(OUT, d.suggestedFilename()));
  console.log("backup", d.suggestedFilename());
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
