// PR 6c-3: the advisor's approved list on desktop and iPhone 13. The editor on the Allocation desk, the consent page's
// approved-list line and ticks, and the review panel for purchases Claude took from the list (one entry unchanged, one
// changed after Claude saw it). Fictional workspace only (approved-workspace.json: the cash-and-caution household from
// tests/support/allocationFixture.ts with two approved entries and one accepted decision buying both). Isolated *.localhost
// origin; a local connector on a throwaway database in the cloud container; no Claude call.
// Usage: node approved-accept.cjs <outDir> <origin>
//   e.g. node docs/evidence/complete-proposals-2026-12-14/approved-accept.cjs ./out http://approved.localhost:3219
const { chromium, devices } = require("playwright");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const [OUT, ORIGIN] = process.argv.slice(2);
const RAW = ORIGIN.replace(/\/\/[^/:]+/, "//127.0.0.1");
const BACKUP = path.join(__dirname, "approved-workspace.json");
const LOOPBACK_CB = "http://127.0.0.1:47999/callback";
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push(`${pass ? "PASS" : "FAIL"}  ${name}${d ? `: ${d}` : ""}`);
  console.log(results.at(-1));
};
const squash = (t) => String(t).replace(/\s+/g, " ").trim();
const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const PRICES = /52\.17|100\.0[35]|41\.25/;

async function run(browser, phone) {
  const tag = phone ? " (phone)" : "";
  const shot = (name) => path.join(OUT, `${phone ? "phone" : "desktop"}-${name}.png`);
  const snap = async (el, name) => {
    if (!phone) return el.screenshot({ path: shot(name) });
    await el.evaluate((e) => e.scrollIntoView({ block: "start" }));
    await page.evaluate(() => window.scrollBy(0, -70));
    await page.waitForTimeout(200);
    return page.screenshot({ path: shot(name) });
  };
  const ctx = await browser.newContext({ ...(phone ? devices["iPhone 13"] : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 }) });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).split("\n")[0]));
  page.on("dialog", (d) => d.accept());
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.goto(`${ORIGIN}/clients`, { waitUntil: "networkidle" });
  await page.getByTestId("clients-restore-file").setInputFiles(BACKUP);
  await page.getByTestId("restore-confirm").click();
  await page.waitForURL((u) => u.pathname === "/dashboard");

  // 1. The editor on the Allocation desk.
  await page.goto(`${ORIGIN}/allocation-desk`, { waitUntil: "networkidle" });
  const card = page.getByTestId("approved-list");
  await card.waitFor();
  const t = squash(await card.innerText());
  check(
    `editor${tag}: each entry shows its identifier, valuation input and the advisor's classification`,
    (await card.locator('[data-testid^="approved-row-"]').count()) === 2 && /2 of 100/.test(t) && /Ticker ZZHD/.test(t) && /52\.17 USD as of 2026-11-20/.test(t) && /SEC SIC 6189 \(your entry\)/.test(t) && /Source: Custodian quote \(fictional\)/.test(t),
    t.slice(0, 400)
  );
  check(`editor${tag}: it says what Claude sees, and never calls SEC SIC GICS`, /never the price or where it comes from/.test(t) && !/GICS/.test(t.replace(/not GICS/g, "")), t.slice(0, 300));
  await card.getByTestId("approved-add").click();
  const form = card.getByTestId("approved-form");
  const blank = await form.locator("select, input").evaluateAll((els) => els.map((e) => e.value));
  check(`editor${tag}: a new entry starts empty`, blank.length >= 10 && blank.every((v) => v === ""), blank);
  await form.getByTestId("approved-save").click();
  check(`editor${tag}: an empty entry is refused with what to do`, /Give the security's name/.test(squash(await form.getByTestId("approved-error").innerText())));
  await form.getByTestId("approved-name").fill("Fictional Quartz Equity");
  await form.getByTestId("approved-id-type").selectOption("isin");
  await form.getByTestId("approved-id-value").fill("xs0000zzqt01");
  await form.getByTestId("approved-price").fill("41.25");
  await form.getByTestId("approved-currency").selectOption("USD");
  await form.getByTestId("approved-asof").fill(daysAgo(2));
  await form.getByTestId("approved-source").fill("Custodian quote (fictional)");
  await form.getByTestId("approved-class").selectOption("equity");
  await form.getByTestId("approved-type").selectOption("stock");
  await form.getByTestId("approved-category").fill("Hardware (fictional)");
  await form.getByTestId("approved-save").click();
  await form.waitFor({ state: "detached" });
  const t3 = squash(await card.innerText());
  check(`editor${tag}: a reviewed entry is added, its identifier upper-cased`, (await card.locator('[data-testid^="approved-row-"]').count()) === 3 && /3 of 100/.test(t3) && /ISIN XS0000ZZQT01/.test(t3) && /your category: Hardware \(fictional\)/.test(t3), t3.slice(0, 500));
  await card.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await snap(card, "approved-list");
  check(`editor${tag}: no horizontal overflow`, (await overflow()) <= 0, `overflow ${await overflow()}`);

  // 2. The consent page: what Claude receives of the list, and the ticks to name an entry.
  const reg = await (await fetch(`${RAW}/api/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Fictional MCP test client", redirect_uris: [LOOPBACK_CB] }) })).json();
  const challenge = crypto.createHash("sha256").update(crypto.randomBytes(32).toString("base64url")).digest("base64url");
  await page.goto(`${ORIGIN}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: LOOPBACK_CB, state: "fictional", code_challenge: challenge, code_challenge_method: "S256", resource: `${ORIGIN}/api/mcp` })}`, { waitUntil: "networkidle" });
  const li = page.getByTestId("connector-preview-approved");
  await li.waitFor();
  const p1 = squash(await li.innerText());
  check(`consent${tag}: the approved list is listed, unnamed, without its prices`, /3 securities from your approved list/.test(p1) && /never the price or where it comes from/.test(p1) && /Names and identifiers stay here/.test(p1) && !PRICES.test(p1) && !/Harbor|Quartz|Treasury/.test(p1), p1);
  check(`consent${tag}: no entry can be named in a private share`, (await page.getByTestId("share-mode-approved").count()) === 0);
  await page.getByTestId("share-mode-security_specific").check();
  const chooser = page.getByTestId("share-mode-approved");
  await chooser.waitFor();
  check(`consent${tag}: security-specific offers each entry to name, unnamed until ticked`, (await chooser.locator("input[type=checkbox]").count()) === 3 && /otherwise shared as Approved security 3/.test(squash(await chooser.innerText())));
  await page.getByTestId("share-name-approved-security-3").check();
  const p2 = squash(await li.innerText());
  check(`consent${tag}: a ticked entry is named with its identifier; the others and every price stay here`, /Approved security 3 as Fictional Quartz Equity/.test(p2) && !/Harbor|Treasury/.test(p2) && !PRICES.test(p2) && /1 of 3 approved securities named/.test(squash(await chooser.innerText())), p2);
  await snap(chooser, "approved-consent-choose");
  await snap(li, "approved-consent");
  check(`consent${tag}: no horizontal overflow`, (await overflow()) <= 0, `overflow ${await overflow()}`);
  // Leave the share as it was: nothing named.
  await page.getByTestId("share-mode-private").check();

  // 3. Proposal › Review and compare: the purchases Claude took from the list.
  await page.goto(`${ORIGIN}/engagement/proposal?step=review`, { waitUntil: "networkidle" });
  const panels = page.getByTestId("candidate-review");
  await panels.first().waitFor();
  const dividend = panels.filter({ hasText: "Fictional Harbor Dividend Fund" });
  const treasury = panels.filter({ hasText: "Fictional Short Treasury Fund" });
  const d = squash(await dividend.innerText());
  check(`review${tag}: an unchanged entry is the purchase's review, dated, and Claude's class isn't called a suggestion`, (await dividend.getByTestId("candidate-reviewed").count()) === 1 && /From your approved list/.test(d) && /Your entry of 2026-11-27/.test(d) && /52\.17 USD as of 2026-11-20/.test(d) && !/Claude suggested/.test(d), d.slice(0, 400));
  const tr = squash(await treasury.innerText());
  check(`review${tag}: an entry changed after Claude proposed it is reviewed here instead`, (await treasury.getByTestId("candidate-approved-changed").count()) === 1 && /changed or was removed after Claude proposed it/.test(tr) && /isn't the review/.test(tr) && !/Your list entry is the review/.test(tr) && (await treasury.getByTestId("candidate-review-record").count()) === 1, tr.slice(0, 300));
  const approveDisabled = await page.getByRole("button", { name: /^Approve$/ }).evaluateAll((els) => els.map((e) => e.disabled));
  check(`review${tag}: while one purchase is unreviewed, the decision stays unapprovable`, approveDisabled.length >= 3 && approveDisabled.every(Boolean), approveDisabled);
  await dividend.scrollIntoViewIfNeeded();
  await snap(dividend, "approved-reviewed");
  await treasury.scrollIntoViewIfNeeded();
  await snap(treasury, "approved-changed");
  check(`review${tag}: no horizontal overflow`, (await overflow()) <= 0, `overflow ${await overflow()}`);

  // 4. Removing an entry asks first, and leaves what is already in a proposal alone.
  await page.goto(`${ORIGIN}/allocation-desk`, { waitUntil: "networkidle" });
  const row = card.locator('[data-testid^="approved-row-"]').filter({ hasText: "Fictional Quartz Equity" });
  await row.getByRole("button", { name: "Remove Fictional Quartz Equity" }).click();
  const ask = squash(await row.innerText());
  await row.getByRole("button", { name: "Remove", exact: true }).click();
  check(`editor${tag}: removing asks first, then removes`, /Remove it\? Proposals keep the review they have/.test(ask) && (await card.locator('[data-testid^="approved-row-"]').count()) === 2, ask);
  check(`all${tag}: no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    await run(browser, false);
    await run(browser, true);
  } finally {
    await browser.close();
  }
  fs.writeFileSync(path.join(OUT, "approved-results.txt"), results.join("\n") + "\n");
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`${results.length - failed} of ${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
