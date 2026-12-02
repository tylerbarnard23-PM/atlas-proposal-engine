// Codex review of #124 (b1f1f45): cloud browser checks for the three findings. The built app on an isolated
// *.localhost origin, hosted mode with the isolated test provider and local test sign-in, PGlite. Fictional data only.
// Usage: node evidence-run.cjs <outDir>  (outDir holds own.json, edited-seed.json and question.json)
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const OUT = process.argv[2];
const ORIGIN = "http://hosted.localhost:3975";
const read = (f) => fs.readFileSync(path.join(OUT, f), "utf8");
const OWN = read("own.json");
const EDITED = read("edited-seed.json");
const QUESTION = read("question.json");
const nameOf = (ws) => JSON.parse(ws).state.client.fullName;
const KEY = "atlas-proposal-engine";
const SAMPLE_KEY = "stratovell-sample-workspace";
const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass: !!pass, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
};
const inFirstScreen = async (page, testId) => {
  const box = await page.getByTestId(testId).first().boundingBox();
  const vp = page.viewportSize();
  return !!box && box.y >= 0 && box.y + box.height <= vp.height;
};
const fullName = (page) => page.locator('div:has(> label:text-is("Full name")) input');
const preferred = (page) => page.locator('div:has(> label:text-is("Preferred name")) input');
const ls = (page, key) => page.evaluate((k) => localStorage.getItem(k), key);
const keys = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => !k.startsWith("stratovell-storage-probe")).sort());

let browser;
(async () => {
  browser = await chromium.launch();
  const desktop = { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 };
  const phone = devices["iPhone 13"];
  const newCtx = async (opts, seed) => {
    const ctx = await browser.newContext(opts);
    if (seed) await ctx.addInitScript((ws) => { if (!sessionStorage.getItem("seeded") && !localStorage.getItem("atlas-proposal-engine")) localStorage.setItem("atlas-proposal-engine", ws); sessionStorage.setItem("seeded", "1"); }, seed);
    const page = await ctx.newPage();
    page.setDefaultTimeout(30_000);
    return { ctx, page };
  };

  // Finding 3 (landing): Try a sample proposal opens the labelled fictional proposal, on desktop and phone.
  for (const [label, opts] of [["desktop", desktop], ["phone", phone]]) {
    const { ctx, page } = await newCtx(opts);
    await page.goto(`${ORIGIN}/`);
    await page.getByTestId("try-sample").click();
    await page.waitForURL(/\/pdf-preview$/);
    await page.getByTestId("sample-banner").waitFor();
    check(`${label}: Try a sample proposal opens the fictional proposal preview, labelled as the sample`, /Sample proposal: a fictional household/.test(await page.getByTestId("sample-banner").innerText()));
    const k = await keys(page);
    check(`${label}: a first visit saves only the sample (no workspace of the visitor's is created)`, !k.includes(KEY) && k.includes("stratovell-sample-session"), k);
    await page.screenshot({ path: path.join(OUT, `c1-sample-proposal-${label}.png`) });
    await ctx.close();
  }

  // Finding 1: an edited copy of the seeded household (same client ID) is the advisor's work.
  {
    const { ctx, page } = await newCtx(desktop, EDITED);
    await page.goto(`${ORIGIN}/`);
    await page.getByTestId("resume-engagement").waitFor();
    check("edited seeded household: the landing page offers to resume it by its own name", (await page.getByTestId("resume-engagement").innerText()).includes(nameOf(EDITED)));
    const before = await ls(page, KEY);
    await page.getByTestId("try-sample").click();
    await page.waitForURL(/\/pdf-preview$/);
    await page.getByTestId("sample-banner").waitFor();
    await page.waitForFunction(() => !!localStorage.getItem("stratovell-sample-workspace") || !!document.querySelector("header"));
    const topbar = await page.locator("header").first().innerText();
    check("the sample opens fresh, not the edited household; the banner offers the way back to it", !topbar.includes(nameOf(EDITED)) && /Blackwell/.test(topbar) && (await page.getByTestId("sample-leave").innerText()).includes(`Return to ${nameOf(EDITED)}`), topbar.split("\n").slice(0, 3).join(" · "));
    await page.goto(`${ORIGIN}/client-profile`);
    await preferred(page).fill("Fictional sample edit");
    await page.waitForTimeout(300);
    check("an edit in the sample is saved to the sample only; the edited household is byte for byte the same", (await ls(page, KEY)) === before && (await ls(page, SAMPLE_KEY)).includes("Fictional sample edit"));
    // Starting a new client while the sample is open leads out of the sample first.
    let dialog = null;
    page.once("dialog", (d) => { dialog = d.message(); d.dismiss(); });
    await page.getByRole("button", { name: /new client/i }).first().click();
    await page.waitForTimeout(300);
    check("Start a new client in the sample asks to leave the sample first, and does nothing when declined", /You're in the fictional sample\. Starting a new client is for your own work/.test(dialog ?? "") && (await ls(page, KEY)) === before && (await ls(page, SAMPLE_KEY)).includes("Fictional sample edit"), dialog);
    await page.getByTestId("sample-leave").click();
    await page.getByTestId("sample-return-restore").click();
    await page.waitForURL(/\/dashboard$/);
    await page.waitForTimeout(500);
    check("Return opens the edited household exactly as it was", (await ls(page, KEY)) === before && (await page.locator("body").innerText()).includes(nameOf(EDITED)));
    await page.screenshot({ path: path.join(OUT, "c2-returned-edited-household.png") });
    await ctx.close();
  }

  // Finding 2: a second sample tab left open can't overwrite the restored engagement; a reload opens the engagement.
  {
    const { ctx, page: a } = await newCtx(desktop, OWN);
    await a.goto(`${ORIGIN}/`);
    await a.getByTestId("try-sample").click();
    await a.waitForURL(/\/pdf-preview$/);
    const b = await ctx.newPage();
    await b.goto(`${ORIGIN}/client-profile`);
    await b.getByTestId("sample-banner").waitFor();
    const own = await ls(a, KEY);
    await a.goto(`${ORIGIN}/sample/return`);
    await a.getByTestId("sample-return-restore").click();
    await a.waitForURL(/\/dashboard$/);
    await b.bringToFront();
    await b.getByTestId("sample-left-elsewhere").waitFor();
    check("the open sample tab says the sample was left elsewhere and that it still saves only to the sample", /still saves only to the sample/.test(await b.getByTestId("sample-left-elsewhere").innerText()));
    await preferred(b).fill("Edited in the stale sample tab");
    await b.waitForTimeout(300);
    check("an edit in the stale sample tab leaves the restored engagement byte for byte the same", (await ls(b, KEY)) === own && (await ls(b, SAMPLE_KEY)).includes("Edited in the stale sample tab"));
    await b.screenshot({ path: path.join(OUT, "c3-stale-sample-tab.png") });
    await a.bringToFront();
    await a.goto(`${ORIGIN}/client-profile`);
    await preferred(a).fill("Fictional engagement edit");
    await a.waitForTimeout(300);
    const afterA = await ls(a, KEY);
    check("an edit in the engagement tab is saved to the engagement", afterA.includes("Fictional engagement edit"));
    await b.reload();
    await b.waitForTimeout(800);
    check("reloading the stale tab opens the engagement with its edit, outside the sample", (await b.getByTestId("sample-banner").count()) === 0 && (await preferred(b).inputValue()) === "Fictional engagement edit" && (await ls(b, KEY)) === afterA);
    await ctx.close();
  }

  // Finding 3: Prepare → Add → Review and approve, in the actual UI (test provider).
  async function connect(page) {
    await page.goto(`${ORIGIN}/copilot`);
    await page.getByTestId("proposal-primary").click();
    await page.getByTestId("hosted-dev-login").fill(`fictional-advisor-${Date.now().toString(36)}`);
    await page.getByTestId("hosted-dev-signin").click();
    await page.locator('[data-testid="proposal-start"][data-step="limit"]').waitFor();
    await page.getByTestId("hosted-allowance-confirm").check();
    await page.getByTestId("hosted-start-session").click();
    await page.locator('[data-testid="proposal-start"][data-step="prepare"]').waitFor();
  }
  for (const [label, opts] of [["desktop", desktop], ["phone", phone]]) {
    const { ctx, page } = await newCtx(opts, OWN);
    await connect(page);
    await page.getByTestId("proposal-primary").click();
    await page.locator('[data-testid="proposal-start"][data-step="review"]').waitFor({ timeout: 60_000 });
    check(`${label}: a draft back: Review proposal`, (await page.getByTestId("proposal-primary").innerText()).includes("Review proposal"));
    await page.getByTestId("allocation-add").first().click();
    await page.locator('[data-testid="proposal-start"][data-step="approve"]').waitFor();
    const added = JSON.parse(await ls(page, KEY)).state.recommendations;
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    check(`${label}: after Add, Review and approve is the primary action, in the first screen`, (await page.getByTestId("proposal-primary").innerText()).includes("Review and approve") && (await inFirstScreen(page, "proposal-primary")) && new RegExp(`^${added.length} actions are in the working draft, unapproved`).test(await page.getByTestId("proposal-step-note").innerText()), await page.getByTestId("proposal-step-note").innerText());
    await page.screenshot({ path: path.join(OUT, `c4-after-add-${label}.png`) });
    const href = await page.getByTestId("proposal-primary").getAttribute("href");
    check(`${label}: it links to those actions on Recommendations`, href === `/recommendations?view=draft&focus=${added.map((r) => encodeURIComponent(r.id)).join(",")}`, href);
    await page.getByTestId("proposal-primary").click();
    await page.waitForURL(/\/recommendations/);
    const approve = page.getByRole("button", { name: "Approve", exact: true });
    await approve.first().waitFor();
    while ((await approve.count()) > 0) {
      await approve.first().click();
      await page.waitForTimeout(150);
    }
    const now = JSON.parse(await ls(page, KEY)).state.recommendations;
    check(`${label}: the advisor approves them on Recommendations`, now.length === added.length && now.every((r) => r.approvedByAdvisor), now.map((r) => r.approvedByAdvisor));
    if (label === "desktop") await page.screenshot({ path: path.join(OUT, "c5-approved.png") });
    await ctx.close();
  }

  // Finding 3: a clarifying question shows where to answer it.
  {
    const { ctx, page } = await newCtx(desktop, QUESTION);
    await connect(page);
    await page.getByTestId("proposal-primary").click();
    await page.locator('[data-testid="proposal-start"][data-step="answer"]').waitFor({ timeout: 60_000 });
    const note = await page.getByTestId("proposal-step-note").innerText();
    check("a clarifying question: Answer the question is primary, quoting it", (await page.getByTestId("proposal-primary").innerText()).includes("Answer the question") && /Ability to absorb losses/.test(note), note);
    await page.screenshot({ path: path.join(OUT, "c6-question.png") });
    await page.getByTestId("proposal-primary").click();
    await page.waitForURL(/\/client-objectives#dq-lossAbility$/);
    await page.waitForTimeout(800);
    const box = await page.locator("#dq-lossAbility").boundingBox();
    const header = await page.locator("header").first().boundingBox();
    check("it opens Client objectives at that question, below the top bar", !!box && !!header && box.y >= header.y + header.height && box.y < 400, box && { y: Math.round(box.y), headerBottom: Math.round(header.y + header.height) });
    await page.screenshot({ path: path.join(OUT, "c7-question-in-objectives.png") });
    await ctx.close();
  }

  // Codex re-review of #124 (December 2): Start your own engagement, through the actual links, desktop and phone.
  for (const [label, opts] of [["desktop", desktop], ["phone", phone]]) {
    const { ctx, page } = await newCtx(opts);
    await page.goto(`${ORIGIN}/`);
    await page.getByTestId("try-sample").click();
    await page.waitForURL(/\/pdf-preview$/);
    await page.getByTestId("sample-leave").waitFor();
    check(`${label}, first visit: the sample banner offers Start your own engagement`, (await page.getByTestId("sample-leave").innerText()).includes("Start your own engagement"));
    await page.getByTestId("sample-leave").click();
    await page.getByTestId("sample-start-own").waitFor();
    const absent = (await ls(page, KEY)) === null;
    await page.getByTestId("sample-start-own").click();
    await page.waitForURL(/\/client-profile$/);
    await fullName(page).waitFor();
    const saved = JSON.parse((await ls(page, KEY)) ?? "{}").state ?? {};
    check(`${label}, first visit: it lands on a blank client profile, never the fictional household`, absent && (await fullName(page).inputValue()) === "" && saved.client?.id !== "cli_blackwell" && saved.client?.fullName === "" && (saved.holdings ?? []).length === 0 && (await page.getByTestId("sample-banner").count()) === 0, { absentBefore: absent, client: saved.client?.id, holdings: (saved.holdings ?? []).length });
    await page.screenshot({ path: path.join(OUT, `c8-start-own-blank-${label}.png`) });
    await ctx.close();
  }
  {
    const { ctx, page } = await newCtx(desktop, OWN);
    await page.goto(`${ORIGIN}/`);
    const own = await ls(page, KEY);
    await page.getByTestId("try-sample").click();
    await page.waitForURL(/\/pdf-preview$/);
    await page.getByTestId("sample-leave").click();
    await page.getByTestId("sample-return-restore").waitFor();
    check("returning advisor: leaving the sample offers their own engagement, not a new client", (await page.getByTestId("sample-start-own").count()) === 0 && (await page.getByTestId("sample-return-restore").innerText()).includes(nameOf(OWN)));
    await page.getByTestId("sample-return-restore").click();
    await page.waitForURL(/\/dashboard$/);
    check("returning advisor: Return opens their saved work, byte for byte", (await page.locator("header").first().innerText()).includes(nameOf(OWN)) && (await ls(page, KEY)) === own);
    // Even reached directly, the start page never replaces saved work.
    await page.goto(`${ORIGIN}/sample/start-own`);
    await page.locator('[data-testid="sample-start-own-page"][data-state="saved"]').waitFor();
    check("returning advisor: the start page reached directly keeps their saved work", JSON.parse(await ls(page, KEY)).state.client.fullName === nameOf(OWN));
    await ctx.close();
  }

  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 1));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed} of ${results.length} checks passed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch(async (e) => {
  console.error(e);
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 1));
  await browser?.close();
  process.exit(2);
});
