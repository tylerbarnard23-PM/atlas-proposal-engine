// Records one part of the demo video as timestamped 1920x1080 frames (CDP screencast) plus a marker per narration
// line, so assembly can lay each line's audio at the moment its screen begins. Fictional sample data only.
//   live:  the permanent public site, a fresh visitor, up to Connect Claude (Claude's page intercepted, nothing shared)
//   local: the built app on connector.localhost with PGlite; a labelled MCP test client stands in for Claude's draft
// Usage: node record.cjs <live|local> <outDir> <durations.json>
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const PART = process.argv[2];
const OUT = process.argv[3];
const DUR = JSON.parse(fs.readFileSync(process.argv[4], "utf8"));
const LIVE = "https://atlas-proposal-engine.vercel.app";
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

  let pdfPath = null;
  if (PART === "live") {
    await go(`${LIVE}/`);
    await startCast(); await sleep(400); capturing = true; await sleep(300);
    marks.begin = now();
    await L2("s02", async (t0) => {
      await sleep(1400);
      await moveTo(page.getByTestId("try-sample"), 900);
      await at(t0, 0.62);
      await click(page.getByTestId("try-sample"));
      await page.locator('[data-testid="proposal-start"][data-step="claude"]').waitFor();
      await page.mouse.move(mx, my);
    });
    await L2("s03", async (t0) => {
      await sleep(600);
      await moveTo(page.getByText(/accounts included/).first(), 900);
      await at(t0, 0.7);
      await moveTo(page.getByTestId("proposal-primary"), 800);
    });
    await L2("s04", async (t0) => {
      const popup = ctx.waitForEvent("page", { timeout: 15_000 }).catch(() => null);
      await click(page.getByTestId("proposal-primary"));
      await popup;
      await page.bringToFront();
      await sleep(700);
      await scrollTo(page.locator("#use-in-claude-address"), "start");
      await page.evaluate(() => window.scrollBy({ top: -120, behavior: "smooth" }));
      await sleep(600);
      await moveTo(page.locator("#use-in-claude-address"), 800);
      await at(t0, 0.45);
      await moveTo(page.getByText("Add custom connector").first(), 900);
      await at(t0, 0.75);
      await moveTo(page.getByText("Share with Claude", { exact: true }).first(), 900);
    });
    await L2("s05", async (t0) => {
      const box = page.getByText("Shared only when you approve:").first();
      await scrollTo(box, "center");
      await moveTo(box, 800);
      await at(t0, 0.45);
      await moveTo(page.getByText("Never shared:").first(), 900);
    });
  } else {
    const L = require("./lib.cjs");
    // Set-up, not recorded: the sample, the test client's consent (in this browser) and its draft.
    await go(`${L.ORIGIN}/`);
    await page.getByTestId("try-sample").click();
    await L.waitStep(page, "claude");
    const token = await L.connect(page, async () => {});
    await L.call(token, "get_portfolio_overview");
    const link = L.linkIn((await L.proposeCash(token, null)).texts);
    await go(`${L.ORIGIN}/dashboard`);
    await startCast(); await sleep(400); capturing = true; await sleep(300);
    marks.begin = now();
    await L2("s07", async (t0) => {
      await sleep(300);
      await go(link);
      await page.getByTestId("allocation-headline").first().waitFor();
      await sleep(1500);
      await page.mouse.move(mx, my);
      await at(t0, 0.55);
      await moveTo(page.getByText("Test client (not Claude): a fixed rule").first(), 900);
    });
    await L2("s08", async (t0) => {
      const flag = page.getByText(/figure matched Stratovell/).first();
      await scrollTo(flag, "center");
      await moveTo(flag, 800);
      await at(t0, 0.5);
      const apple = page.getByText(/Reduce Apple Inc\./).first();
      await scrollTo(apple, "center");
      await moveTo(apple, 900);
    });
    await L2("s09", async (t0) => {
      const prev = page.getByText(/Preview only/).first();
      await scrollTo(prev, "center");
      await moveTo(prev, 800);
      await at(t0, 0.55);
      await click(page.getByTestId("allocation-add").first());
      await L.waitStep(page, "approve");
    });
    await L2("s10", async (t0) => {
      await go(`${L.ORIGIN}/recommendations`);
      const approve = page.getByRole("button", { name: "Approve", exact: true });
      await approve.first().waitFor();
      await sleep(900);
      while ((await approve.count()) > 0) {
        await click(approve.first());
        await sleep(700);
      }
      await scrollTo(page.getByText(/Reduce Apple Inc\. by USD 10,000/).first(), "center");
      await moveTo(page.getByText(/This recommendation alone/).first(), 900);
    });
    await L2("s11", async (t0) => {
      await scrollTo(page.locator("body"), "start");
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
      await sleep(700);
      await moveTo(page.getByText(/Final PDF: \d to resolve/).first(), 800);
      await sleep(900);
      await go(`${L.ORIGIN}/accounts-assets?review=1`);
      await sleep(900);
      for (let i = 0; i < 20; i++) {
        const btn = page.locator('button[aria-label^="Confirm "]');
        if ((await btn.count()) === 0) break;
        await click(btn.first());
        await sleep(350);
      }
    });
    await L2("s11b", async (t0) => {
      await go(`${L.ORIGIN}/market-data`);
      await sleep(500);
      const fx = page.getByRole("button", { name: /Confirm these rates for/ });
      if (await fx.count()) await click(fx.first());
      await sleep(700);
    });
    await L2("s12", async (t0) => {
      await go(`${L.ORIGIN}/review`);
      await sleep(600);
      await moveTo(page.getByText("Ready for final generation").first(), 800);
      await sleep(500);
      await moveTo(page.getByText(/^23\/23$/).first(), 800);
      await at(t0, 0.45);
      const note = page.locator("#version-note");
      await click(note);
      await page.keyboard.type("Reviewed with the household.", { delay: 35 });
      await click(page.getByRole("button", { name: /^Approve version/ }));
      await page.getByRole("button", { name: "Issue final PDF" }).first().waitFor();
      await sleep(500);
      await moveTo(page.getByText(/fingerprint/).first(), 800);
    });
    const meeting = await page.getByText("Open meeting view").first().evaluate((el) => el.closest("a")?.href);
    await L2("s13", async (t0) => {
      await moveTo(page.getByText("Open meeting view").first(), 700);
      await sleep(300);
      await go(meeting);
      await sleep(1800);
      await page.mouse.move(900, 400); mx = 900; my = 400;
      for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, 120); await sleep(120); }
    });
    await L2("s14", async (t0) => {
      await go(`${L.ORIGIN}/review`);
      const issue = page.getByRole("button", { name: "Issue final PDF" }).first();
      await scrollTo(issue, "center");
      const dl = page.waitForEvent("download");
      await click(issue);
      pdfPath = path.join(OUT, "final.pdf");
      await (await dl).saveAs(pdfPath);
    });
    marks.s14b_cut = now();
    await L2("s15", async (t0) => {
      await go(`${L.ORIGIN}/copilot`);
      await page.evaluate(() => document.querySelectorAll("details[open]").forEach((d) => { if (/How to connect Claude/.test(d.querySelector("summary")?.textContent ?? "")) d.open = false; }));
      const stop = page.getByRole("button", { name: "Stop sharing with Claude" }).first();
      await scrollTo(stop, "end");
      await page.evaluate(() => window.scrollBy({ top: 60, behavior: "smooth" }));
      await sleep(500);
      await moveTo(stop, 800);
      await at(t0, 0.3);
      await click(stop);
      // The local build's own address (connector.localhost) sits in the connection steps: keep that section folded.
      for (let i = 0; i < 25; i++) {
        await page.evaluate(() => document.querySelectorAll("details[open]").forEach((d) => { if (/How to connect Claude/.test(d.querySelector("summary")?.textContent ?? "")) d.open = false; }));
        await sleep(60);
      }
      await moveTo(page.getByText(/Claude connection/).first(), 900).catch(() => {});
    });
  }
  marks.end = now();
  await sleep(300);
  capturing = false;
  await cdp.send("Page.stopScreencast").catch(() => {});
  fs.writeFileSync(path.join(OUT, "timeline.json"), JSON.stringify({ frames, marks, pdf: pdfPath }, null, 1));
  console.log(`${frames.length} frames, ${(marks.end - marks.begin).toFixed(1)} s`);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
