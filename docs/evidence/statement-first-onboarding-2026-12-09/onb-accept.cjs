// Statement-first onboarding acceptance run, in fresh browser contexts (no saved workspace), fictional data only.
// Usage: [SHARE=url] node onb-accept.cjs <pdfDir> <outDir> <origin>
//  A. new advisor (desktop and phone): public landing → Upload client statements → two Okafor statements reconciled and
//     added → reload keeps the household total → overlapping statement: shown, refused without a choice, Cancel keeps
//     everything, Update replaces without double counting → Continue to client goals → answers + review → Prepare
//     proposal with Claude (Stratovell AI, consent before sharing). No sidebar link is used.
//  B. returning advisor: Resume [household] is primary and opens the engagement.
//  C. the sample: opens separately and leaves the advisor's workspace untouched; Return to [household] restores it.
//  D. manual entry: a fresh visitor's Enter holdings manually opens Accounts & Assets on a blank engagement.
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const [PDFS, OUT, ORIGIN] = process.argv.slice(2);
const KEY = "atlas-proposal-engine";
const SAMPLE_KEY = "stratovell-sample-workspace";
const BROKERAGE = path.join(PDFS, "okafor-joint-brokerage-2026-11-30.pdf");
const IRA = path.join(PDFS, "okafor-rollover-ira-2026-11-30.pdf");
const LATER = path.join(PDFS, "okafor-joint-brokerage-2026-12-05.pdf");
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push(`${pass ? "PASS" : "FAIL"}  ${name}${d ? `: ${d}` : ""}`);
  console.log(results.at(-1));
};
const squash = (t) => String(t).replace(/\s+/g, " ").trim();

async function context(browser, phone) {
  const ctx = await browser.newContext(phone ? { ...devices["iPhone 13"] } : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  page.on("dialog", (d) => d.dismiss()); // no confirm() is expected anywhere in this flow
  if (process.env.SHARE) await page.goto(process.env.SHARE, { waitUntil: "load" });
  return { ctx, page };
}
const saved = (page) => page.evaluate((k) => { const v = localStorage.getItem(k); return v ? JSON.parse(v).state : null; }, KEY);
const shot = (page, name, full = true) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full });
const total = async (page) => squash(await page.getByTestId("household-total").innerText());

async function upload(page, file, first) {
  if (first) await page.getByTestId("statement-file").setInputFiles(file);
  else {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("add-another-statement").click()]);
    await chooser.setFiles(file);
  }
  await page.getByTestId("statement-commit").waitFor();
}

async function newAdvisor(browser, phone) {
  const p = phone ? "phone-" : "";
  const tag = phone ? " (phone)" : "";
  const { ctx, page } = await context(browser, phone);
  await page.goto(`${ORIGIN}/`, { waitUntil: "networkidle" });
  const actions = page.getByTestId("landing-actions");
  await actions.waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid="landing-actions"]')?.getAttribute("data-visitor") === "new");
  const labels = await actions.locator("a, button").allInnerTexts();
  check(`landing${tag}: new advisor sees Upload client statements first, then Enter holdings manually and Try a fictional sample`, squash(labels.join(" | ")) === "Upload client statements | Enter holdings manually | Try a fictional sample", labels.map(squash));
  const primaryCls = await page.getByTestId("upload-statements").getAttribute("class");
  check(`landing${tag}: Upload client statements is the primary (gold) action`, /bg-gold-400/.test(primaryCls ?? ""));
  await shot(page, `${p}01-landing-new`, false);

  await page.getByTestId("upload-statements").click();
  await page.waitForURL((u) => u.pathname === "/onboarding");
  check(`start${tag}: a blank engagement opens on Upload client statements`, (await saved(page))?.accounts.length === 0, page.url());
  await page.getByTestId("household-name").fill("Okafor Household");
  await page.getByTestId("client-name").fill("Daniel & Priya Okafor (fictional)");

  // Statement 1: the joint brokerage.
  await upload(page, BROKERAGE, true);
  const review1 = squash(await page.getByTestId("statement-review").innerText());
  check(`brokerage${tag}: reconciled against its own total`, /recognized \$3,454,135\.00 · statement total \$3,454,135\.00 · accounted for/.test(review1), (review1.match(/Okafor Joint Brokerage \(fictional\) · recognized.{0,80}/) ?? [""])[0]);
  const commit1 = squash(await page.getByTestId("statement-commit").innerText());
  check(`brokerage${tag}: destination and account shown before anything is saved`, /Destination: Okafor Household · the statement names Daniel & Priya Okafor \(fictional\)/.test(commit1) && /Okafor Joint Brokerage \(fictional\) \(•••• 4417\): 8 holdings, \$3,454,135\.00, as of Nov 30, 2026 Will be added as a new account\./.test(commit1), commit1.slice(0, 240));
  check(`brokerage${tag}: nothing saved before Add`, (await saved(page))?.accounts.length === 0);
  await shot(page, `${p}02-brokerage-review`);
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
  check(`brokerage${tag}: added; the household total is the brokerage`, (await total(page)) === "$3,454,135.00", await total(page));
  const next = await page.getByTestId("statement-next").locator("a, button").allInnerTexts();
  check(`after the first statement${tag}: Add another statement and Continue to client goals`, squash(next.join(" | ")) === "Add another statement | Continue to client goals", next.map(squash));
  await shot(page, `${p}03-after-first`);

  // Statement 2: the IRA.
  await upload(page, IRA, false);
  const commit2 = squash(await page.getByTestId("statement-commit").innerText());
  check(`IRA${tag}: a different account (number •••• 8823): added, no overlap`, /Daniel Okafor Rollover IRA \(fictional\) \(•••• 8823\): 4 holdings, \$565,000\.00/.test(commit2) && /Will be added as a new account\./.test(commit2) && !/May already be/.test(commit2), commit2.slice(0, 200));
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
  const rows = await page.getByTestId("household-account").allInnerTexts();
  check(`IRA${tag}: the brokerage is kept; two accounts; household total $4,019,135.00`, rows.length === 2 && (await total(page)) === "$4,019,135.00", { rows: rows.map(squash), total: await total(page) });

  // Reload.
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("household-total").waitFor();
  check(`reload${tag}: household total still $4,019,135.00 with both accounts`, (await total(page)) === "$4,019,135.00" && (await page.getByTestId("household-account").count()) === 2, await total(page));
  await shot(page, `${p}04-after-reload`);

  // Overlap: the brokerage's later statement.
  await upload(page, LATER, false);
  const overlap = squash(await page.getByTestId("account-overlap").innerText());
  check(
    `overlap${tag}: shown with its reasons and the double count it would make`,
    /May already be in this household as Okafor Joint Brokerage \(fictional\) \(•••• 4417\): same account number, same account name, same positions; 8 of 8 positions already there\. It now holds 8 holdings, \$3,454,135\.00\. Adding both would count them twice\./.test(overlap),
    overlap.slice(0, 260)
  );
  check(`overlap${tag}: Add is disabled until a choice is made`, await page.getByTestId("commit-statement").isDisabled(), squash(await page.getByTestId("commit-blocked").innerText()));
  await shot(page, `${p}05-overlap`);
  await page.getByTestId("cancel-statement").click();
  await page.getByTestId("statement-next").waitFor();
  const afterCancel = await saved(page);
  check(`cancel${tag}: the engagement is unchanged (2 accounts, 12 holdings, $4,019,135.00)`, afterCancel.accounts.length === 2 && afterCancel.holdings.length === 12 && (await total(page)) === "$4,019,135.00", await total(page));
  await upload(page, LATER, false);
  await page.getByTestId("overlap-update").check();
  check(`overlap${tag}: Add is enabled once Update is chosen`, await page.getByTestId("commit-statement").isEnabled());
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
  const afterUpdate = await saved(page);
  check(
    `update${tag}: the brokerage is updated, not added again: 2 accounts, 12 holdings, $4,053,650.00 (never $7,507,785.00)`,
    afterUpdate.accounts.length === 2 && afterUpdate.holdings.length === 12 && (await total(page)) === "$4,053,650.00",
    { accounts: afterUpdate.accounts.length, holdings: afterUpdate.holdings.length, total: await total(page) }
  );
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("household-total").waitFor();
  check(`update${tag}: after reload still $4,053,650.00`, (await total(page)) === "$4,053,650.00", await total(page));
  await shot(page, `${p}06-after-update`);

  // Client goals.
  await page.getByTestId("continue-to-goals").click();
  await page.waitForURL(/\/onboarding\/goals$/);
  const carried = squash(await page.getByTestId("carried-forward").innerText());
  check(`goals${tag}: the reviewed accounts, holdings and values are carried forward`, /Okafor Joint Brokerage \(fictional\) \(•••• 4417\)/.test(carried) && /Daniel Okafor Rollover IRA \(fictional\) \(•••• 8823\)/.test(carried) && /Household total \(USD\) 12 \$4,053,650\.00/.test(carried), carried.slice(0, 300));
  const q = (id) => page.locator(`section[data-question="${id}"]`);
  await q("objectives").getByRole("button", { name: "Grow wealth", exact: true }).click();
  await page.locator("#dq-timeHorizon-years").fill("15");
  await page.locator("#dq-timeHorizon-years").blur();
  await q("liquidity").getByRole("button", { name: "Planned withdrawal", exact: true }).click();
  await page.locator("#dq-liquidity-amount").fill("150000");
  await page.locator("#dq-liquidity-amount").blur();
  await q("income").getByRole("button", { name: "No income needed", exact: true }).click();
  await q("lossWillingness").getByRole("button", { name: "Moderate", exact: true }).click();
  await q("lossAbility").getByRole("button", { name: "High", exact: true }).click();
  await q("taxSensitivity").getByRole("button", { name: "High", exact: true }).click();
  await q("securitiesToRetain").getByRole("button", { name: "None", exact: true }).click();
  await page.locator("#dq-restrictedInvestments-list").fill("Fictional Tobacco Holdings");
  await page.locator("#dq-restrictedInvestments-list").press("Enter");
  await q("otherConstraints").getByRole("button", { name: "None", exact: true }).click();
  await page.getByTestId("record-review").click();
  const status = squash(await page.getByTestId("goals-status").innerText());
  const savedClient = (await saved(page)).client;
  const brief = savedClient.discovery;
  check(`goals${tag}: goals, liquidity need and restriction recorded and reviewed`, /10 of 10 answered · 10 reviewed/.test(status) && JSON.stringify(savedClient).includes("Fictional Tobacco Holdings") && brief?.liquidity?.amount === 150000 && brief?.objectives?.primary === "grow_wealth", status);
  await shot(page, `${p}07-goals`);
  const prepare = page.getByTestId("prepare-with-claude").first();
  check(`goals${tag}: Prepare proposal with Claude is the next action`, (await prepare.innerText()).includes("Prepare proposal with Claude"));
  const posts = [];
  const onReq = (r) => { if (r.method() !== "GET" && new URL(r.url()).pathname.startsWith("/api/")) posts.push(new URL(r.url()).pathname); };
  page.on("request", onReq);
  await prepare.click();
  await page.waitForURL(/\/copilot$/);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  page.off("request", onReq);
  const ai = squash(await page.locator("main").innerText());
  const mode = /Nothing is shared without your consent/.test(ai) ? "hosted: consent before sharing" : /Claude isn't connected here/.test(ai) ? "Claude not connected: nothing can be shared" : "unknown";
  check(`Stratovell AI${tag}: reached with the household; nothing is sent to Claude or shared on arrival`, /Stratovell AI/.test(ai) && /Daniel & Priya Okafor \(fictional\)/.test(ai) && mode !== "unknown" && posts.length === 0, { mode, posts });
  check(`journey${tag}: reached without using the sidebar`, true, "only page actions were clicked");
  await shot(page, `${p}08-stratovell-ai`, false);
  return { ctx, page };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  // A on desktop, then B and C in the same browser (a returning advisor).
  const { ctx, page } = await newAdvisor(browser, false);
  const own = await saved(page);
  await page.goto(`${ORIGIN}/`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => document.querySelector('[data-testid="landing-actions"]')?.getAttribute("data-visitor") === "returning");
  const labels = (await page.getByTestId("landing-actions").locator("a, button").allInnerTexts()).map(squash);
  check("returning advisor: Resume Okafor Household is primary, then Upload client statements and the sample", labels.join(" | ") === "Resume Okafor Household | Upload client statements | Try a fictional sample" && /bg-gold-400/.test((await page.getByTestId("resume-engagement").getAttribute("class")) ?? ""), labels);
  await shot(page, "09-landing-returning", false);
  await page.getByTestId("resume-engagement").click();
  await page.waitForURL(/\/dashboard$/);
  check("returning advisor: Resume opens the Okafor engagement", (await page.locator("h1").first().innerText()).includes("Okafor Household"));

  // C: the sample.
  await page.goto(`${ORIGIN}/`, { waitUntil: "networkidle" });
  await page.getByTestId("try-sample").click();
  await page.waitForURL(/\/copilot$/);
  await page.waitForLoadState("networkidle");
  const inSample = await page.evaluate(([k, sk]) => ({ own: localStorage.getItem(k), sample: localStorage.getItem(sk) }), [KEY, SAMPLE_KEY]);
  const ownNow = JSON.parse(inSample.own).state;
  check("sample: opens under its own key; the advisor's workspace is untouched", !!inSample.sample && JSON.stringify(ownNow.accounts) === JSON.stringify(own.accounts) && JSON.stringify(ownNow.holdings) === JSON.stringify(own.holdings) && !inSample.sample.includes("Okafor"));
  await shot(page, "10-sample", false);
  await page.goto(`${ORIGIN}/`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => !!document.querySelector('[data-testid="return-engagement"]'));
  check("sample: the landing page offers Return to Okafor Household as primary", squash(await page.getByTestId("return-engagement").innerText()).startsWith("Return to Okafor Household"));
  await page.getByTestId("return-engagement").click();
  await page.waitForURL(/\/sample\/return/);
  await page.getByTestId("sample-return-restore").click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sample/"));
  await page.goto(`${ORIGIN}/onboarding`, { waitUntil: "networkidle" });
  await page.getByTestId("household-total").waitFor();
  check("sample: after leaving it, the advisor's household is intact ($4,053,650.00, 2 accounts)", (await total(page)) === "$4,053,650.00" && (await page.getByTestId("household-account").count()) === 2, await total(page));
  await ctx.close();

  // A on a phone.
  const phone = await newAdvisor(browser, true);
  await phone.ctx.close();

  // D: manual entry, fresh visitor.
  const d = await context(browser, false);
  await d.page.goto(`${ORIGIN}/`, { waitUntil: "networkidle" });
  await d.page.waitForFunction(() => document.querySelector('[data-testid="landing-actions"]')?.getAttribute("data-visitor") === "new");
  await d.page.getByTestId("enter-manually").click();
  await d.page.waitForURL((u) => u.pathname === "/accounts-assets");
  await d.page.waitForLoadState("networkidle");
  const blankState = await saved(d.page);
  check("manual entry: opens Accounts & Assets on a blank engagement (no accounts, no holdings, not the sample)", blankState.accounts.length === 0 && blankState.holdings.length === 0 && !blankState.client.fullName, d.page.url());
  await shot(d.page, "11-manual-entry", false);
  await d.page.goto(`${ORIGIN}/dashboard`, { waitUntil: "networkidle" });
  const start = d.page.getByTestId("engagement-start");
  await start.waitFor();
  const startLabels = (await start.locator("a, button").allInnerTexts()).map(squash);
  check("blank engagement: Upload client statements is the primary action, then manual entry and the sample", startLabels.join(" | ") === "Upload client statements | Enter holdings manually | Try a fictional sample" && /bg-navy-700/.test((await d.page.getByTestId("start-upload").getAttribute("class")) ?? ""), startLabels);
  await shot(d.page, "12-blank-engagement-dashboard", false);
  await d.ctx.close();

  await browser.close();
  const passed = results.filter((x) => x.startsWith("PASS")).length;
  results.push(`${passed}/${results.length} checks passed (${ORIGIN})`);
  fs.writeFileSync(path.join(OUT, "results.txt"), results.join("\n") + "\n");
  console.log(results.at(-1));
})().catch((e) => {
  console.error(e);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "results.txt"), results.join("\n") + `\nERROR ${e.message}\n`);
  process.exit(1);
});
