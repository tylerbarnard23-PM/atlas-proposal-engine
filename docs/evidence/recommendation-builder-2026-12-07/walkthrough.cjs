// Recommendation builder (7 December 2026): effect and funding while editing, and a reasoned Keep current issued
// as a final PDF. Fictional one-account workspace (tests/support/allocationFixture.ts, "growth" brief): USD 500,000,
// of which USD 25,000 is cash. Isolated *.localhost origins; in-memory browser profiles; no AI, connector or network call.
// Usage: node walkthrough.cjs <outDir> <workspace.json> [port]
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const [OUT, WS_FILE, PORT = "3979"] = process.argv.slice(2);
const WORKSPACE = fs.readFileSync(WS_FILE, "utf8");
const KEY = "atlas-proposal-engine";
const BONDS = "h_alloc_core_bond_fund";
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push({ name, pass: !!pass, detail: d });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${d ? `: ${d}` : ""}`);
};
const squash = (t) => String(t).replace(/\s+/g, " ").trim();

// Poppler's pdftotext: pdf.js drops punctuation from this container's PDF fonts. One entry per page, whitespace squashed.
function pdfText(file) {
  return execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" }).split("\f").map(squash);
}

async function open(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true });
  await ctx.addInitScript(([k, ws]) => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem(k, ws);
      sessionStorage.setItem("seeded", "1");
    }
  }, [KEY, WORKSPACE]);
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  page.setDefaultTimeout(30_000);
  const origin = `http://${name}.localhost:${PORT}`;
  await page.goto(`${origin}/recommendations`, { waitUntil: "networkidle" });
  return { ctx, page, origin };
}
const saved = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)).state, KEY);
const drawer = (page) => page.locator("div.fixed.inset-0.z-50");

async function draftPurchase(page, title, amount) {
  await page.getByRole("button", { name: "New recommendation" }).click();
  const d = drawer(page);
  await d.locator("input").first().fill(title);
  await d.locator("select").filter({ has: page.locator('option[value="increase"]') }).first().selectOption("increase");
  await d.locator("select").filter({ has: page.locator(`option[value="${BONDS}"]`) }).first().selectOption(BONDS);
  await d.getByLabel("Action amount", { exact: true }).fill(String(amount));
  await page.waitForTimeout(300);
}
const cell = async (page, id) => squash(await page.getByTestId(`preview-${id}`).innerText());

async function issueFinal(page, origin, file) {
  await page.goto(`${origin}/review`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Approve version 1/ }).click();
  await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).state.snapshots.length === 1, KEY);
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByRole("button", { name: "Issue final PDF" }).click()]);
  await download.saveAs(file);
  return pdfText(file);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  // A. A funded edit and an underfunded edit, before approval; then the funded one approved and issued.
  {
    const { ctx, page, origin } = await open(browser, "rb-funded");
    await draftPurchase(page, "Add to the core bond fund", 20000);
    const funded = { current: await cell(page, "current-value"), proposed: await cell(page, "proposed-value"), net: await cell(page, "net-change"), funding: await cell(page, "funding") };
    check(
      "funded edit: current, proposed and net change, and the account whose cash pays for it",
      // The labels are upper-cased by CSS, so they're compared without case; the figures exactly.
      funded.current.endsWith("$125,000.00") && funded.proposed.endsWith("$145,000.00") && /\+\$20,000\.00 \+16\.00%/.test(funded.net) && funded.funding.toLowerCase() === "funding account fictional taxable account cash $25,000.00 → $5,000.00",
      funded
    );
    await drawer(page).getByTestId("rec-preview").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "01-funded-edit.png") });

    await drawer(page).getByLabel("Action amount", { exact: true }).fill("40000");
    await page.waitForTimeout(300);
    const short = { net: await cell(page, "net-change"), funding: await cell(page, "funding"), status: await page.getByTestId("preview-funding").getAttribute("data-status") };
    check(
      "underfunded edit: the account and its shortfall, and that it blocks the final PDF, before approval",
      short.status === "underfunded" && /\+\$40,000\.00 \+32\.00%/.test(short.net) && short.funding.toLowerCase() === "funding account (underfunded) fictional taxable account short $15,000.00. blocks the final pdf until it's funded.",
      short
    );
    const approvedBox = await drawer(page).getByRole("checkbox").first().isChecked();
    check("nothing is approved or saved while editing", !approvedBox && (await saved(page)).recommendations.length === 0);
    await drawer(page).getByTestId("rec-preview").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "02-underfunded-edit.png") });

    // Saved as a draft: the card says the same.
    await drawer(page).getByRole("button", { name: "Save" }).click();
    await page.waitForTimeout(500);
    const cardShort = squash(await page.getByTestId("rec-card-funding").first().innerText());
    check("the saved card shows the same funding warning", cardShort === "Underfunded: Fictional Taxable Account short $15,000.00. Blocks the final PDF until it's funded.", cardShort);
    await page.getByTestId("rec-card-funding").first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "03-underfunded-card.png") });

    // Back to 20,000, approved, and issued.
    await page.getByRole("button", { name: "Edit", exact: true }).first().click();
    await drawer(page).getByLabel("Action amount", { exact: true }).fill("20000");
    await page.waitForTimeout(300);
    await drawer(page).getByRole("button", { name: "Save" }).click();
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: "Approve", exact: true }).first().click();
    await page.waitForTimeout(500);
    const cardFunded = squash(await page.getByTestId("rec-card-funding").first().innerText());
    check("approved: the card shows the funding account", cardFunded === "Funded from Fictional Taxable Account: Cash $25,000.00 → $5,000.00", cardFunded);
    const pages = await issueFinal(page, origin, path.join(OUT, "04-funded-final.pdf"));
    check("the final PDF is issued from approved version 1, with no blocked status", pages.join(" ").includes("Approved version 1") && !pages.join(" ").includes("can't be issued"));
    const all = pages.join(" ");
    check(
      "issued final PDF: the same figures and funding text as the editor and card",
      all.includes("Fictional Taxable Account $125,000.00 $145,000.00 +$20,000.00 (+16.00%) " + cardFunded),
      pages.find((p) => p.includes("Funded from"))?.match(/1\. Add to the core bond fund.{0,330}/)?.[0] ?? "no recommendations page found"
    );
    const n = pages.findIndex((p) => p.includes("Funded from")) + 1;
    if (n > 0) execFileSync("pdftoppm", ["-f", String(n), "-l", String(n), "-r", "110", "-png", "-singlefile", path.join(OUT, "04-funded-final.pdf"), path.join(OUT, "04-funded-final-recommendations")]);
    await ctx.close();
  }

  // B. A reasoned Keep current: needs its reason, then is approved and issued.
  {
    const { ctx, page, origin } = await open(browser, "rb-keep");
    await page.getByTestId("keep-current").click();
    const box = drawer(page).getByRole("checkbox").first();
    check("Keep current: can't be approved before the reason is written", await box.isDisabled());
    await drawer(page).locator("textarea").first().fill("The current 70/25/5 mix already fits the client's twenty-year growth objective and high loss ability; trading now would only add cost.");
    check("with the reason, it can be approved", !(await box.isDisabled()));
    await box.check();
    await page.screenshot({ path: path.join(OUT, "05-keep-current-editor.png") });
    await drawer(page).getByRole("button", { name: "Save" }).click();
    await page.waitForTimeout(500);
    const r = (await saved(page)).recommendations[0];
    check("saved as an approved, portfolio-wide hold with the reason", r.type === "hold" && r.approvedByAdvisor && !r.relatedHoldingId && r.rationale.length > 20, { type: r.type, approved: r.approvedByAdvisor });
    await page.goto(`${origin}/pdf-preview`, { waitUntil: "networkidle" });
    const ready = squash(await page.locator("body").innerText());
    check("readiness lists the Keep current check as passed", ready.includes("Keep current holdings has a reason and no approved changes beside it") && !ready.includes("Approve at least one recommendation"));
    const holdingsBefore = JSON.stringify((await saved(page)).holdings);
    const pages = await issueFinal(page, origin, path.join(OUT, "06-keep-current-final.pdf"));
    const all = pages.join(" ");
    check("issued final PDF: \"No changes are recommended\" first, with the reason", all.includes("No changes are recommended The advisor recommends keeping the current holdings: The current 70/25/5 mix already fits"));
    check("holdings unchanged", JSON.stringify((await saved(page)).holdings) === holdingsBefore);
    const n = pages.findIndex((p) => p.includes("No changes are recommended")) + 1;
    if (n > 0) execFileSync("pdftoppm", ["-f", String(n), "-l", String(n), "-r", "110", "-png", "-singlefile", path.join(OUT, "06-keep-current-final.pdf"), path.join(OUT, "06-keep-current-final-recommendations")]);

    // C. Then an approved change beside it: readiness refuses the contradiction and names the change.
    await page.goto(`${origin}/recommendations`, { waitUntil: "networkidle" });
    await draftPurchase(page, "Add to the core bond fund", 20000);
    await drawer(page).getByRole("checkbox").first().check();
    await drawer(page).getByRole("button", { name: "Save" }).click();
    await page.waitForTimeout(500);
    await page.goto(`${origin}/pdf-preview`, { waitUntil: "networkidle" });
    const t = squash(await page.locator("body").innerText());
    check(
      "Keep current beside an approved change: the final PDF is blocked, naming the change",
      t.includes("“Keep current holdings” keeps the current holdings, but 1 other approved recommendation changes them: “Add to the core bond fund”")
    );
    await page.getByText("Keep current holdings has a reason and no approved changes beside it").first().evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: path.join(OUT, "07-keep-current-contradicted.png") });
    await ctx.close();
  }

  // D. Phone width: the preview's figures fit.
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx.addInitScript(([k, ws]) => {
      if (!sessionStorage.getItem("seeded")) {
        localStorage.setItem(k, ws);
        sessionStorage.setItem("seeded", "1");
      }
    }, [KEY, WORKSPACE]);
    const page = await ctx.newPage();
    await page.goto(`http://rb-phone.localhost:${PORT}/recommendations`, { waitUntil: "networkidle" });
    await draftPurchase(page, "Add to the core bond fund", 40000);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check("phone: no horizontal page scroll with the preview open", overflow <= 0, { overflow });
    await drawer(page).getByTestId("rec-preview").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "08-phone-underfunded.png") });
    await ctx.close();
  }

  await browser.close();
  const passed = results.filter((r) => r.pass).length;
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 2));
  console.log(`${passed}/${results.length} passed`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
