// PR 5 scouting: the fictional Okafor household imported through onboarding; screenshots and counts of the
// Prepare actions and progress indicators on Client goals, Client objectives and Proposal. Reads only.
const { chromium, devices } = require("playwright");
const path = require("node:path");
const VP = process.argv[2] === "phone" ? "phone" : "desktop";
const PORT = process.argv[3] || "3995";
const TAG = process.argv[4] || "base";
const ORIGIN = `http://pr5-${TAG}-${VP}.localhost:${PORT}`;
const ST = process.argv[5];
const SHOTS = path.join(__dirname, "shots");
const ctxOpts = VP === "phone" ? { ...devices["iPhone 13"] } : { viewport: { width: 1440, height: 900 } };
(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext(ctxOpts)).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(ORIGIN + "/clients", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await page.click("[data-testid=clients-upload]");
  await page.waitForURL(/onboarding/);
  await page.waitForTimeout(800);
  await page.fill("[data-testid=household-name]", "Okafor Household (fictional)");
  await page.fill("[data-testid=client-name]", "Daniel & Priya Okafor (fictional)");
  for (const [i, f] of ["okafor-brokerage.pdf", "okafor-ira.pdf"].entries()) {
    if (i > 0) await page.click("[data-testid=add-another-statement]");
    await page.setInputFiles("[data-testid=statement-file]", path.join(ST, f));
    await page.waitForSelector("[data-testid=commit-statement]", { timeout: 20000 });
    await page.click("[data-testid=confirm-statement-values]");
    await page.click("[data-testid=commit-statement]");
    await page.waitForTimeout(1200);
  }
  await page.click("[data-testid=continue-to-goals]");
  await page.waitForURL(/onboarding\/goals/);
  await page.waitForTimeout(1200);
  const report = async (where) => {
    const r = await page.evaluate(() => {
      const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
      const acts = [...document.querySelectorAll("a,button")].filter(vis).map((e) => e.innerText.trim()).filter((t) => /prepare|continue to proposal|draft a preliminary|finish required/i.test(t));
      const progress = [...document.querySelectorAll("[data-testid*=progress],[role=progressbar],[data-testid*=count]")].filter(vis).map((e) => `${e.getAttribute("data-testid") ?? e.getAttribute("role")}: ${e.innerText.trim().replace(/\s+/g, " ").slice(0, 120)}`);
      const fractions = [...document.querySelectorAll("main *")].filter((e) => vis(e) && e.children.length === 0 && /\b\d+\s*(of|\/)\s*\d+\b/.test(e.textContent ?? "")).map((e) => e.textContent.trim().slice(0, 100));
      return { url: location.pathname + location.search, acts, progress, fractions: [...new Set(fractions)] };
    });
    console.log(`== ${where}`, JSON.stringify(r, null, 1));
  };
  await report("goals (as loaded)");
  await page.screenshot({ path: path.join(SHOTS, `${TAG}-${VP}-goals.png`), fullPage: true });
  await page.goto(ORIGIN + "/client-objectives", { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  await report("client-objectives");
  await page.screenshot({ path: path.join(SHOTS, `${TAG}-${VP}-objectives.png`), fullPage: true });
  await page.goto(ORIGIN + "/engagement/proposal", { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  await report("proposal");
  await page.screenshot({ path: path.join(SHOTS, `${TAG}-${VP}-proposal.png`), fullPage: true });
  console.log("errors", errors);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
