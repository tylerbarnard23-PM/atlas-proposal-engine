// #127, the review of d18b736: Start your own engagement opens Client Profile only after the blank client is saved.
// Each scenario runs in a fresh browser context on an isolated *.localhost origin, served by a local build. A second
// page on the origin holds the workspace's real Web Lock, as another Stratovell tab saving at that moment would.
// Fictional data only: the Blackwell seed and typed "Fictional Okafor" names. No AI, connector or network call.
// Usage: node walkthrough.cjs <outDir> <origin> <prev|after> [nolocks]   ("nolocks": only scenario 5)
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const [OUT, ORIGIN, RUN, ONLY] = process.argv.slice(2);
const NOLOCKS_ONLY = ONLY === "nolocks";
const KEY = "atlas-proposal-engine";
const LOCK = `stratovell-workspace:${KEY}`;
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push({ run: RUN, name, pass: !!pass, detail: d });
  console.log(`${pass ? "PASS" : "FAIL"}  [${RUN}] ${name}${d ? `: ${d}` : ""}`);
};
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${RUN}-${name}.png`) });
const savedName = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null")?.state?.client?.fullName ?? null, KEY);
const pathOf = (page) => new URL(page.url()).pathname;

async function holder(ctx) {
  const H = await ctx.newPage();
  await H.goto(`${ORIGIN}/sample/return`);
  await H.waitForTimeout(800);
  return {
    H,
    hold: () => H.evaluate((n) => new Promise((ok) => navigator.locks.request(n, () => { ok(); return new Promise((r) => (window.__release = r)); })), LOCK),
    release: () => H.evaluate(() => window.__release && window.__release()),
  };
}
const fresh = async (ctx) => {
  const h = await holder(ctx);
  await h.H.evaluate(() => localStorage.clear());
  return h;
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const newCtx = () => browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 });

  if (!NOLOCKS_ONLY) {
  // 1. A first visit while another tab holds the lock: the page must wait, then open Client Profile with the blank client.
  {
    const ctx = await newCtx();
    const h = await fresh(ctx);
    await h.hold();
    const P = await ctx.newPage();
    await P.goto(`${ORIGIN}/sample/start-own`);
    await P.waitForTimeout(2500);
    const waited = pathOf(P) === "/sample/start-own";
    const text = waited ? await P.locator('[data-testid="sample-start-own-page"]').innerText() : "";
    if (waited) await shot(P, "01-waiting-for-the-save");
    check("with the lock held, the page waits on Start your own engagement until the blank client is saved", waited && /Saving the blank client/.test(text), { path: pathOf(P), text: text.replace(/\s+/g, " ").slice(0, 120) });
    await h.release();
    await P.waitForURL(/client-profile/, { timeout: 15000 }).catch(() => {});
    await P.waitForTimeout(1500);
    const name = await savedName(P);
    check("after the lock is released, Client Profile opens with the blank client saved", pathOf(P) === "/client-profile" && name === "", { path: pathOf(P), saved: name });
    await P.reload();
    await P.waitForTimeout(1500);
    const afterReload = await savedName(P);
    const showsSeed = (await P.locator("body").innerText()).includes("Blackwell");
    check("the blank client survives reload (the fictional seed isn't shown)", afterReload === "" && !showsSeed, { saved: afterReload, showsSeed });
    await shot(P, "02-client-profile-after-reload");
    await ctx.close();
  }

  // 2. A returning advisor's saved engagement is never replaced.
  {
    const ctx = await newCtx();
    const A = await ctx.newPage();
    await A.goto(`${ORIGIN}/accounts-assets`);
    await A.waitForTimeout(1500);
    await A.evaluate((k) => {
      const v = JSON.parse(localStorage.getItem(k));
      v.state.client.fullName = "Fictional Okafor Household";
      localStorage.setItem(k, JSON.stringify(v));
    }, KEY);
    await A.close();
    const P = await ctx.newPage();
    await P.goto(`${ORIGIN}/sample/start-own`);
    await P.waitForTimeout(2000);
    const state = await P.locator('[data-testid="sample-start-own-page"]').getAttribute("data-state");
    check("an advisor with a saved engagement keeps it, unchanged", pathOf(P) === "/sample/start-own" && state === "saved" && (await savedName(P)) === "Fictional Okafor Household", { state, saved: await savedName(P) });
    await shot(P, "03-saved-engagement-kept");
    await ctx.close();
  }

  // 3. While the page waits, another tab (on a build without the lock) saves an engagement: it is kept and explained.
  {
    const ctx = await newCtx();
    const h = await fresh(ctx);
    await h.hold();
    const P = await ctx.newPage();
    await P.goto(`${ORIGIN}/sample/start-own`);
    await P.waitForTimeout(2000);
    await h.H.evaluate((k) => {
      const seed = JSON.parse(localStorage.getItem(k) || "null");
      if (seed) { seed.state.client.fullName = "Fictional Okafor Household"; localStorage.setItem(k, JSON.stringify(seed)); }
      else localStorage.setItem(k, JSON.stringify({ state: { client: { fullName: "Fictional Okafor Household" } }, version: 11 }));
    }, KEY);
    await P.waitForTimeout(800);
    await h.release();
    await P.waitForTimeout(2500);
    const problem = (await P.locator('[data-testid="sample-start-own-problem"]').count()) ? await P.locator('[data-testid="sample-start-own-problem"]').innerText() : "";
    check("an engagement another tab saves while the page waits is kept; the advisor stays and is told why", pathOf(P) === "/sample/start-own" && /Another Stratovell tab saved an engagement/.test(problem) && (await savedName(P)) === "Fictional Okafor Household", { path: pathOf(P), saved: await savedName(P), problem: problem.slice(0, 90) });
    await shot(P, "04-competing-save-kept");
    await ctx.close();
  }

  // 4. The browser refuses the blank client's write: the saved engagement is as it was, and the advisor is told.
  {
    const ctx = await newCtx();
    const h = await fresh(ctx);
    const P = await ctx.newPage();
    await P.addInitScript((k) => {
      const orig = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === k && this === window.localStorage && value.includes('"fullName":""')) throw new DOMException("Fictional quota exceeded", "QuotaExceededError");
        return orig.call(this, key, value);
      };
    }, KEY);
    await P.goto(`${ORIGIN}/sample/start-own`);
    await P.waitForTimeout(3000);
    const problem = (await P.locator('[data-testid="sample-start-own-problem"]').count()) ? await P.locator('[data-testid="sample-start-own-problem"]').innerText() : "";
    check("a refused write keeps the advisor on the page with an explanation, and nothing blank is saved", pathOf(P) === "/sample/start-own" && /couldn't save the blank client/.test(problem) && (await savedName(P)) !== "", { path: pathOf(P), saved: await savedName(P), problem: problem.slice(0, 90) });
    await shot(P, "05-write-refused");
    await ctx.close();
    void h;
  }

  }

  // 5. Codex's review of 5f31828: no Web Locks in this browser, and the browser refuses the blank client's write. The
  // save then runs, and fails, inside startNewClient; the page must leave "Saving…", explain, link to the saved
  // engagement, and keep it.
  {
    const ctx = await newCtx();
    const h = await fresh(ctx);
    const P = await ctx.newPage();
    await P.addInitScript((k) => {
      Object.defineProperty(Navigator.prototype, "locks", { get: () => undefined, configurable: true });
      const orig = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === k && this === window.localStorage && value.includes('"fullName":""')) throw new DOMException("Fictional quota exceeded", "QuotaExceededError");
        return orig.call(this, key, value);
      };
    }, KEY);
    await P.goto(`${ORIGIN}/sample/start-own`);
    await P.waitForTimeout(3000);
    const noLocks = await P.evaluate(() => navigator.locks === undefined);
    const state = await P.locator('[data-testid="sample-start-own-page"]').getAttribute("data-state");
    const text = (await P.locator('[data-testid="sample-start-own-page"]').innerText()).replace(/\s+/g, " ");
    const problem = (await P.locator('[data-testid="sample-start-own-problem"]').count()) ? await P.locator('[data-testid="sample-start-own-problem"]').innerText() : "";
    const link = await P.locator('[data-testid="sample-start-own-problem"] a[href="/dashboard"]').count();
    const savedBefore = await savedName(P);
    check(
      "without Web Locks, a refused write leaves the saving state and explains, with the recovery link",
      noLocks && state === "failed" && !/Saving the blank client/.test(text) && /couldn't save the blank client \(Fictional quota exceeded\)/.test(problem) && link === 1,
      { noLocks, state, text: text.slice(0, 140) }
    );
    await shot(P, "06-no-locks-write-refused");
    // The recovery link opens the saved engagement, unchanged (the blank client was never saved).
    await P.locator('[data-testid="sample-start-own-problem"] a[href="/dashboard"]').click().catch(() => {});
    await P.waitForTimeout(2500);
    const shown = await P.evaluate(() => document.body.innerText.includes("Blackwell Family Office"));
    check("the saved engagement is kept and opens from the link", savedBefore === "Jonathan & Helena Blackwell" && (await savedName(P)) === "Jonathan & Helena Blackwell" && pathOf(P) === "/dashboard" && shown, { savedBefore, after: await savedName(P), path: pathOf(P), shown });
    await ctx.close();
    void h;
  }

  await browser.close();
  fs.writeFileSync(path.join(OUT, `results-${RUN}.json`), JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`${results.length - failed}/${results.length} passed`);
})().catch((e) => { console.error(e); process.exit(2); });
