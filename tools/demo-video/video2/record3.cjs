// Video 2: records the statement-first journey on the local connector build (connector.localhost) as timestamped 1920x1080
// frames plus a marker per narration line. A labelled MCP test client stands in for Claude. Fictional data only.
// Usage: PDFS=<dir with the Okafor statements> node record3.cjs v2 <outDir> <durations.json>
//   (helpers below are shared with ../record.cjs)
//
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
    // Already comfortably in view (below the sticky header): no scroll and no pause.
    const moved = await loc.evaluate((el, block) => {
      const r = el.getBoundingClientRect();
      if (block === "nearest" && r.top >= 96 && r.bottom <= innerHeight - 16) return false;
      el.scrollIntoView({ behavior: "smooth", block });
      return true;
    }, block);
    if (moved) await sleep(900);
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
  // ===== Video 2: statements → goals → Claude (labelled test client) → approval → final PDF. Fictional data only. =====
  const L = require("../lib.cjs");
  const D = require("./draft.cjs");
  const O = L.ORIGIN;
  const PDFS = process.env.PDFS;
  const q = (id) => page.locator(`section[data-question="${id}"]`);
  const foldConnect = () => page.evaluate(() => document.querySelectorAll("details[open]").forEach((d) => { if (/How to connect Claude/.test(d.querySelector("summary")?.textContent ?? "")) d.open = false; }));
  async function typeInto(loc, text) { await click(loc); await page.keyboard.type(text, { delay: 55 }); await sleep(200); }
  async function choose(question, name) { await click(q(question).getByRole("button", { name, exact: true })); await sleep(250); }
  async function wheel(px, steps = 8) { for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, px / steps); await sleep(70); } await sleep(250); }

  await go(`${O}/`);
  await startCast(); await sleep(400); capturing = true; await sleep(300);
  marks.begin = now();
  await L2("b02", async (t0) => {
    await sleep(1500);
    await moveTo(page.getByTestId("upload-statements"), 900);
    await at(t0, 0.62);
    await click(page.getByTestId("upload-statements"));
    await page.waitForURL((u) => u.pathname === "/onboarding");
    await page.mouse.move(mx, my);
  });
  await L2("b03", async (t0) => {
    await typeInto(page.getByTestId("household-name"), "Okafor Household");
    await typeInto(page.getByTestId("client-name"), "Daniel & Priya Okafor (fictional)");
    const file = page.getByTestId("statement-file");
    const target = (await file.isVisible()) ? file : page.getByText(/Choose|Upload|statement PDF/i).first();
    await moveTo(target, 700).catch(() => {});
    await at(t0, 0.85);
    await file.setInputFiles(path.join(PDFS, "okafor-joint-brokerage-2026-11-30.pdf"));
  });
  await L2("b04", async (t0) => {
    await page.getByTestId("statement-commit").waitFor();
    await sleep(500);
    const badge = page.getByText(/Matches the statement's total/).first();
    await scrollTo(badge, "start");
    await wheel(-140, 4);
    await moveTo(badge, 800);
    await at(t0, 0.35);
    await moveTo(page.getByText("Apple Inc.").first(), 800);
    await sleep(500);
    await moveTo(page.getByText("Cash & Money Market").first(), 1400);
    await at(t0, 0.75);
    await moveTo(page.getByText(/recognized \$3,454,135\.00/).first(), 900).catch(() => {});
  });
  await L2("b05", async (t0) => {
    const open = page.getByText("Still open after this review").first();
    await scrollTo(open, "center");
    await moveTo(page.getByText(/Cost basis not recorded/).first(), 800);
    await at(t0, 0.6);
    await moveTo(page.getByText("Not stated").first(), 900).catch(() => {});
  });
  await L2("b06", async (t0) => {
    const add = page.getByTestId("commit-statement");
    await scrollTo(add, "center");
    await moveTo(page.getByText(/Nothing is saved until you add it/).first(), 700);
    await at(t0, 0.35);
    await click(add);
    await page.getByTestId("statement-added").waitFor();
    await sleep(400);
    await scrollTo(page.getByTestId("statement-added"), "center");
    await moveTo(page.getByTestId("statement-added"), 700);
  });
  await L2("b07", async (t0) => {
    const another = page.getByTestId("add-another-statement");
    await scrollTo(another, "center");
    await moveTo(another, 700);
    await sleep(200);
    await page.mouse.down(); await sleep(90);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.mouse.up()]);
    await chooser.setFiles(path.join(PDFS, "okafor-rollover-ira-2026-11-30.pdf"));
    const commit = page.getByTestId("commit-statement");
    await commit.waitFor();
    await sleep(1200);
    await click(commit);
    await page.getByTestId("statement-added").waitFor();
    await sleep(300);
    const total = page.getByTestId("household-total");
    await scrollTo(total, "center");
    await moveTo(total, 800);
  });
  await L2("b08", async (t0) => {
    await click(page.getByTestId("continue-to-goals"));
    await page.waitForURL(/\/onboarding\/goals$/);
    await sleep(900);
    await moveTo(page.getByTestId("carried-forward"), 800).catch(() => {});
    await at(t0, 0.55);
    await scrollTo(q("objectives"), "start");
    await wheel(-120, 3);
    await moveTo(q("objectives").getByText("Not discussed yet").first(), 700).catch(() => {});
  });
  await L2("b09", async (t0) => {
    await choose("objectives", "Reduce concentration");
    await scrollTo(q("timeHorizon"), "center");
    await typeInto(page.locator("#dq-timeHorizon-years"), "15");
    await page.locator("#dq-timeHorizon-years").blur();
    await scrollTo(q("liquidity"), "center");
    await choose("liquidity", "Planned withdrawal");
    await typeInto(page.locator("#dq-liquidity-amount"), "150000");
    await page.locator("#dq-liquidity-amount").blur();
    await moveTo(page.locator("#dq-liquidity-currency"), 500);
    await page.locator("#dq-liquidity-currency").selectOption("USD");
    await choose("liquidity", "Within 1 year");
    await scrollTo(q("income"), "center");
    await choose("income", "No income needed");
  });
  await L2("b10", async (t0) => {
    await scrollTo(q("lossWillingness"), "center");
    await moveTo(q("lossWillingness").getByText("Willingness to accept losses").first(), 700);
    await at(t0, 0.2);
    await choose("lossWillingness", "Moderate");
    await at(t0, 0.32);
    await scrollTo(q("lossAbility"), "center");
    await moveTo(q("lossAbility").getByText("Ability to absorb losses").first(), 700);
    await at(t0, 0.55);
    await choose("lossAbility", "Moderate");
    await at(t0, 0.72);
    await scrollTo(q("taxSensitivity"), "center");
    await choose("taxSensitivity", "High");
  });
  await L2("b11", async (t0) => {
    await scrollTo(q("securitiesToRetain"), "center");
    await choose("securitiesToRetain", "None");
    await scrollTo(q("restrictedInvestments"), "center");
    await choose("restrictedInvestments", "None");
    await choose("otherConstraints", "None");
    const review = page.getByTestId("record-review");
    await scrollTo(review, "center");
    await click(review);
    await sleep(500);
    await moveTo(page.getByTestId("goals-status"), 700);
  });
  await L2("b12", async (t0) => {
    const prep = page.getByTestId("prepare-with-claude").first();
    await scrollTo(prep, "center");
    await click(prep);
    await page.waitForURL(/\/copilot$/);
    await page.waitForLoadState("networkidle").catch(() => {});
    await foldConnect();
    await page.mouse.move(mx, my);
    await sleep(900);
    await moveTo(page.getByText(/10 of 10 objectives reviewed/).first(), 900);
    await at(t0, 0.75);
    await moveTo(page.getByText(/USE IN CLAUDE|Not shared yet/i).first(), 800).catch(() => {});
  });
  // The test client registers (server side) and opens Stratovell's consent page in this browser, as Claude would.
  const reg = await L.api("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Fictional MCP test client", redirect_uris: ["http://127.0.0.1:47999/callback"] }) });
  const crypto = require("node:crypto");
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const authorize = `${O}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: reg.body.client_id, redirect_uri: "http://127.0.0.1:47999/callback", state: "fictional-state", code_challenge: challenge, code_challenge_method: "S256", resource: `${O}/api/mcp` })}`;
  await L2("b13", async (t0) => {
    await foldConnect();
    await moveTo(page.getByText("Connect Claude", { exact: true }).first(), 800).catch(() => {});
    await at(t0, 0.45);
    await go(authorize);
    await page.getByTestId("connector-share").waitFor();
    await sleep(600);
    await moveTo(page.getByText(/Engagement/).first(), 800).catch(() => {});
  });
  await L2("b14", async (t0) => {
    await moveTo(page.getByText(/The reviewed client brief/).first(), 800);
    await at(t0, 0.3);
    await moveTo(page.getByText(/holdings in them/).first(), 800);
    await at(t0, 0.55);
    const never = page.getByText(/Never shared|stays here|stay here/).first();
    if (await never.count()) { await scrollTo(never, "center"); await moveTo(never, 800); }
    await at(t0, 0.85);
    const share = page.getByTestId("connector-share");
    await scrollTo(share, "center");
    await moveTo(share, 700);
  });
  marks.cut1 = now();
  capturing = false;
  // Not recorded: the consent click, the token exchange and the test client's fixed draft.
  let landed = null;
  await page.route("http://127.0.0.1:47999/**", (route) => { landed = route.request().url(); return route.fulfill({ status: 200, contentType: "text/html", body: "<p>Test client callback</p>" }); });
  await page.getByTestId("connector-share").click();
  await page.waitForURL((u) => u.host === "127.0.0.1:47999");
  const tok = await L.api("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(landed).searchParams.get("code"), code_verifier: verifier, client_id: reg.body.client_id, redirect_uri: "http://127.0.0.1:47999/callback" }).toString() });
  const { link } = await D.propose(tok.body.access_token);
  if (!link) throw new Error("no draft link");
  await go(link);
  await page.getByTestId("allocation-headline").first().waitFor();
  await foldConnect();
  const head = page.getByTestId("allocation-headline").first();
  await head.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await page.evaluate(() => window.scrollBy(0, -150));
  await sleep(800);
  capturing = true;
  await sleep(200);
  await L2("b16", async (t0) => {
    await moveTo(head, 800);
    await at(t0, 0.4);
    await scrollTo(page.getByText("HOW COULD IT BE IMPLEMENTED?", { exact: false }).first(), "start").catch(() => {});
    await moveTo(page.getByText(/1\. Set aside the planned withdrawal/).first(), 800).catch(() => {});
    await at(t0, 0.7);
    await moveTo(page.getByText(/2\. Move part of a single stock/).first(), 800).catch(() => {});
  });
  await L2("b17", async (t0) => {
    const quote = page.getByText(/Objectives: “Primary: Reduce concentration”/).first();
    await scrollTo(quote, "center");
    await moveTo(quote, 800);
    await at(t0, 0.4);
    const sel = page.getByText("WHAT YOUR SELECTION PRODUCES", { exact: false }).first();
    await scrollTo(sel, "center").catch(() => {});
    await moveTo(sel, 800).catch(() => {});
  });
  await L2("b18", async (t0) => {
    const prev = page.getByText(/Preview only/).first();
    await scrollTo(prev, "center");
    await moveTo(prev, 800);
    await at(t0, 0.5);
    await click(page.getByTestId("allocation-add").first());
    await sleep(900);
  });
  await L2("b19", async (t0) => {
    await go(`${O}/recommendations`);
    const approve = page.getByRole("button", { name: "Approve", exact: true });
    await approve.first().waitFor();
    const first = page.getByText(/Fund the planned withdrawal and reduce single-stock concentration/).first();
    await scrollTo(first, "center");
    await sleep(400);
    await moveTo(page.getByText(/test client example \(not claude\)/i).first(), 700).catch(() => {});
    while ((await approve.count()) > 0) {
      await click(approve.first());
      await sleep(600);
    }
    const apple = page.getByText(/Reduce Apple Inc\. by/).first();
    await scrollTo(apple, "center").catch(() => {});
    await moveTo(apple, 700).catch(() => {});
  });
  await L2("b20", async (t0) => {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
    await sleep(500);
    await moveTo(page.getByText(/Final PDF: \d+ to resolve/).first(), 700).catch(() => {});
    await at(t0, 0.3);
    await go(`${O}/accounts-assets?review=1`);
    await sleep(700);
    const all = page.getByRole("button", { name: /Confirm all without flags/ }).first();
    await scrollTo(all, "center");
    await click(all);
    await sleep(900);
  });
  await L2("b21", async (t0) => {
    await go(`${O}/review`);
    await sleep(500);
    await moveTo(page.getByText(/All 23 readiness checks pass/).first(), 800);
    await at(t0, 0.35);
    const note = page.locator("#version-note");
    await scrollTo(note, "center");
    await typeInto(note, "Reviewed with the household.");
    await click(page.getByRole("button", { name: /^Approve version/ }));
    await page.getByRole("button", { name: "Issue final PDF" }).first().waitFor();
    await sleep(500);
    await moveTo(page.getByText(/fingerprint/i).first(), 800).catch(() => {});
  });
  marks.cut2 = now();
  {
    const issue = page.getByRole("button", { name: "Issue final PDF" }).first();
    await scrollTo(issue, "center");
    const dl = page.waitForEvent("download");
    await click(issue);
    pdfPath = path.join(OUT, "final.pdf");
    await (await dl).saveAs(pdfPath);
  }
  marks.end = now();
  await sleep(300);
  capturing = false;
  await cdp.send("Page.stopScreencast").catch(() => {});
  fs.writeFileSync(path.join(OUT, "timeline.json"), JSON.stringify({ frames, marks, pdf: pdfPath }, null, 1));
  console.log(`${frames.length} frames, ${(marks.end - marks.begin).toFixed(1)} s`);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
