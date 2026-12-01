// #123 part 1 cloud evidence: the first visit, Try a sample proposal, a returning browser, and the hosted Stratovell AI
// page at desktop and phone widths. Fictional data, the isolated test provider, local dev sign-in, *.localhost origin.
// Usage: node evidence-a.cjs <outDir>  (outDir holds workspace.json: a returning browser's fictional engagement)
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const OUT = process.argv[2];
const ORIGIN = "http://hosted.localhost:3975";
const RAW = "http://127.0.0.1:3975";
const OWN = fs.readFileSync(path.join(OUT, "workspace.json"), "utf8");
const OWN_NAME = JSON.parse(OWN).state.client.fullName;
const Q = "Which holdings have the most concentration risk?";
const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass: !!pass, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
};
const raw = async (p) => {
  const r = await fetch(RAW + p, { headers: { host: "hosted.localhost:3975" } });
  return { status: r.status, text: await r.text() };
};
const inFirstScreen = async (page, testId) => {
  const box = await page.getByTestId(testId).first().boundingBox();
  const vp = page.viewportSize();
  return !!box && box.y >= 0 && box.y + box.height <= vp.height;
};
const ls = (page, key) => page.evaluate((k) => localStorage.getItem(k), key);

let browser;
(async () => {
  browser = await chromium.launch();
  const desktop = { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 };
  const phone = devices["iPhone 13"];
  const newCtx = async (opts, seed) => {
    const ctx = await browser.newContext(opts);
    if (seed) await ctx.addInitScript((ws) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("atlas-proposal-engine", ws); sessionStorage.setItem("seeded", "1"); } }, seed);
    const page = await ctx.newPage();
    page.setDefaultTimeout(30_000);
    page.on("dialog", (d) => d.accept());
    return { ctx, page };
  };

  // 1. What a crawler or a link preview reads: the server-rendered page, its metadata, robots and the sitemap.
  const home = await raw("/");
  check("/ is server-rendered with the product story", home.status === 200 && home.text.includes("From a client&#x27;s goals and holdings to a proposal you approve.") && home.text.includes("Try a sample proposal"), `${home.status}, ${home.text.length} bytes`);
  check("/ is indexable, with a canonical address", /<meta name="robots" content="index, follow"/.test(home.text) && /<link rel="canonical" href="https:\/\/atlas-proposal-engine\.vercel\.app"/.test(home.text));
  check("/ has Open Graph and Twitter previews with public text and an image", /property="og:title" content="Stratovell:/.test(home.text) && /property="og:image"/.test(home.text) && /name="twitter:card" content="summary_large_image"/.test(home.text));
  check("/ carries no workspace data (no sample client, advisor or engagement)", !/Blackwell|Whitfield|Fictional Allocation Client/.test(home.text));
  const dash = await raw("/dashboard");
  check("app pages are noindex", /<meta name="robots" content="noindex, nofollow"/.test(dash.text));
  const robots = await raw("/robots.txt");
  check("robots.txt allows the introduction and keeps crawlers off the API", /Allow: \/\n/.test(robots.text) && /Disallow: \/api\//.test(robots.text) && /Sitemap: https:\/\/atlas-proposal-engine\.vercel\.app\/sitemap\.xml/.test(robots.text), robots.text.replace(/\n/g, " | "));
  const sitemap = await raw("/sitemap.xml");
  check("the sitemap lists only the public page", (sitemap.text.match(/<loc>/g) || []).length === 1 && sitemap.text.includes("<loc>https://atlas-proposal-engine.vercel.app/</loc>"));
  const og = await raw("/opengraph-image");
  check("the preview image renders", og.status === 200);
  fs.writeFileSync(path.join(OUT, "a0-public-html-head.txt"), home.text.slice(0, home.text.indexOf("</head>") + 7));

  // 2. A clean first visit, desktop: Try a sample proposal → the sample → its proposal → start your own engagement.
  {
    const { ctx, page } = await newCtx(desktop);
    await page.goto(`${ORIGIN}/`);
    check("fresh desktop: Try a sample proposal is in the first screen", await inFirstScreen(page, "try-sample"));
    check("fresh desktop: no Resume offered", (await page.getByTestId("resume-engagement").count()) === 0);
    await page.screenshot({ path: path.join(OUT, "a1-landing-desktop.png") });
    await page.screenshot({ path: path.join(OUT, "a1-landing-desktop-full.png"), fullPage: true });
    await page.getByTestId("try-sample").click();
    await page.waitForURL(/\/dashboard$/);
    await page.getByTestId("sample-banner").waitFor();
    check("the sample opens on the dashboard with its banner", /Sample proposal: a fictional household/.test(await page.getByTestId("sample-banner").textContent()));
    check("fresh visit: nothing was parked", (await ls(page, "stratovell-parked-workspace")) === null);
    await page.screenshot({ path: path.join(OUT, "a2-sample-dashboard.png") });
    await page.goto(`${ORIGIN}/client-objectives`);
    await page.getByTestId("sample-banner").waitFor();
    await page.screenshot({ path: path.join(OUT, "a3-sample-goals.png") });
    await page.goto(`${ORIGIN}/pdf-preview`);
    await page.waitForTimeout(2500);
    check("the sample's proposal can be reviewed in PDF Preview, still marked as the sample", (await page.getByTestId("sample-banner").count()) === 1);
    await page.screenshot({ path: path.join(OUT, "a4-sample-proposal-preview.png") });
    await page.getByTestId("sample-leave").click();
    await page.getByTestId("sample-start-own").click();
    await page.waitForURL(/\/client-profile$/);
    const st = JSON.parse(await ls(page, "atlas-proposal-engine")).state;
    check("Start your own engagement: a blank client, the sample ended", st.client.id !== "cli_blackwell" && (await ls(page, "stratovell-sample-session")) === null, st.client.id);
    await ctx.close();
  }

  // 3. A clean first visit, phone.
  {
    const { ctx, page } = await newCtx(phone);
    await page.goto(`${ORIGIN}/`);
    check("fresh phone: Try a sample proposal is in the first screen", await inFirstScreen(page, "try-sample"));
    await page.screenshot({ path: path.join(OUT, "a5-landing-phone.png") });
    await ctx.close();
  }

  // 4. A returning browser: Resume, then the sample parks the engagement and Return brings it back exactly.
  {
    const { ctx, page } = await newCtx(desktop, OWN);
    await page.goto(`${ORIGIN}/`);
    await page.getByTestId("resume-engagement").waitFor();
    check("returning: Resume names the engagement", (await page.getByTestId("resume-engagement").textContent()).includes(`Resume ${OWN_NAME}`));
    await page.screenshot({ path: path.join(OUT, "a6-landing-returning.png") });
    const before = await ls(page, "atlas-proposal-engine");
    check("returning: the saved engagement is the seeded one", before === OWN);
    await page.getByTestId("try-sample").click();
    await page.waitForURL(/\/dashboard$/);
    await page.getByTestId("sample-banner").waitFor();
    check("returning: the engagement is parked byte for byte", (await ls(page, "stratovell-parked-workspace")) === OWN);
    check("returning: the workspace now holds the sample", JSON.parse(await ls(page, "atlas-proposal-engine")).state.client.id === "cli_blackwell");
    check("returning: the banner offers the way back by name", (await page.getByTestId("sample-leave").textContent()).includes(`Return to ${OWN_NAME}`));
    await page.screenshot({ path: path.join(OUT, "a7-sample-returning.png") });
    await page.getByTestId("sample-leave").click();
    await page.getByTestId("sample-return-restore").click();
    await page.waitForURL(/\/dashboard$/);
    await page.waitForTimeout(1500);
    const after = await ls(page, "atlas-proposal-engine");
    check("Return: the engagement is back, byte for byte", after === OWN, after === OWN ? "" : `differs: ${after?.length} vs ${OWN.length}`);
    check("Return: nothing is left parked", (await ls(page, "stratovell-parked-workspace")) === null && (await ls(page, "stratovell-sample-session")) === null);
    check("Return: no sample banner", (await page.getByTestId("sample-banner").count()) === 0);
    await ctx.close();
  }

  // 5. The public /copilot?q=… link in a fresh browser, desktop and phone: one primary action, a quiet sample.
  for (const [label, opts] of [["desktop", desktop], ["phone", phone]]) {
    const { ctx, page } = await newCtx(opts);
    await page.goto(`${ORIGIN}/copilot?q=${encodeURIComponent(Q)}`);
    await page.getByTestId("proposal-start").waitFor();
    check(`fresh ${label}: the heading is "Create a proposal with Claude"`, (await page.locator("#proposal-start-h").textContent()) === "Create a proposal with Claude");
    check(`fresh ${label}: Connect with an API key is primary, in the first screen`, (await page.getByTestId("proposal-primary").textContent()).includes("Connect with an API key") && (await inFirstScreen(page, "proposal-primary")));
    check(`fresh ${label}: its one-line note explains GitHub and Anthropic billing before the click`, /sign in with GitHub, then add your own Anthropic API key.*billed to your Anthropic account/.test(await page.getByTestId("proposal-step-note").textContent()));
    check(`fresh ${label}: the fictional sample is offered without sign-in, in the first screen`, await inFirstScreen(page, "proposal-sample"));
    check(`fresh ${label}: the prefilled question is in the box`, (await page.locator('textarea[aria-label="Question for Stratovell AI"]').inputValue()) === Q);
    check(`fresh ${label}: the client and included accounts appear once`, (await page.getByTestId("proposal-client").count()) === 1 && (await page.getByTestId("copilot-context").count()) === 0 && (await page.getByTestId("copilot-not-claude").count()) === 0);
    await page.screenshot({ path: path.join(OUT, `a8-copilot-fresh-${label}.png`) });
    if (label === "desktop") {
      await page.getByTestId("proposal-sample").click();
      await page.getByTestId("copilot-answer-origin").waitFor({ timeout: 60_000 });
      check("the sample answer keeps its label", /^Scripted example: a fixed script over the engine tools\. It is not Claude's analysis of this client\./.test(await page.getByTestId("copilot-answer-origin").textContent()));
      await page.screenshot({ path: path.join(OUT, "a9-copilot-sample-answer.png"), fullPage: true });
    }
    await ctx.close();
  }

  // 6. The same engagement after connecting: Connect → sign in → set a spending limit → Prepare proposal → Review.
  {
    const { ctx, page } = await newCtx(desktop, OWN);
    await page.goto(`${ORIGIN}/copilot?q=${encodeURIComponent(Q)}`);
    await page.getByTestId("proposal-start").waitFor();
    check("returning: the card names the engagement", (await page.getByTestId("proposal-client").textContent()).includes(OWN_NAME));
    await page.getByTestId("proposal-primary").click();
    await page.getByTestId("hosted-dev-login").fill(`fictional-advisor-${Date.now().toString(36)}`);
    await page.getByTestId("hosted-dev-signin").click();
    await page.locator('[data-testid="proposal-start"][data-step="limit"]').waitFor();
    check("signed in: the next step is Set a spending limit, in place", (await page.getByTestId("proposal-step-title").textContent()) === "Set a spending limit" && (await page.getByTestId("hosted-start").count()) === 1);
    await page.screenshot({ path: path.join(OUT, "a10-copilot-set-limit.png") });
    await page.getByTestId("hosted-allowance-confirm").check();
    await page.getByTestId("hosted-start-session").click();
    await page.locator('[data-testid="proposal-start"][data-step="prepare"]').waitFor();
    check("ready: Prepare proposal is primary, with the data and cost summary beside it", (await page.getByTestId("proposal-primary").textContent()).includes("Prepare proposal") && (await page.getByTestId("proposal-decision-summary").count()) === 1);
    check("the prefilled question survived setup", (await page.locator('textarea[aria-label="Question for Stratovell AI"]').inputValue()) === Q);
    check("the engagement survived setup", JSON.parse(await ls(page, "atlas-proposal-engine")).state.client.fullName === OWN_NAME);
    await page.locator('[data-testid="analyze-portfolio"]:enabled').waitFor();
    check("ready: the question's own run button is enabled too (same readiness)", await page.getByTestId("analyze-portfolio").isEnabled());
    await page.screenshot({ path: path.join(OUT, "a11-copilot-ready.png") });
    await page.getByTestId("proposal-primary").click();
    await page.locator('[data-testid="proposal-start"][data-step="review"]').waitFor({ timeout: 60_000 });
    check("a draft back: Review proposal is primary", (await page.getByTestId("proposal-primary").textContent()).includes("Review proposal"));
    await page.getByTestId("proposal-primary").click();
    await page.waitForTimeout(800);
    const box = await page.getByTestId("allocation-proposal").boundingBox();
    check("Review proposal goes to the draft", !!box && box.y < 450, JSON.stringify(box && { y: Math.round(box.y) }));
    check("nothing was added or approved", JSON.parse(await ls(page, "atlas-proposal-engine")).state.recommendations.length === 0);
    await page.screenshot({ path: path.join(OUT, "a12-copilot-review.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);
    check("phone, connected: the primary action is in the first screen", await inFirstScreen(page, "proposal-primary"));
    await page.screenshot({ path: path.join(OUT, "a13-copilot-connected-phone.png") });
    await ctx.close();
  }

  // 7. A question kept through GitHub sign-in (the tab's sessionStorage) comes back once.
  {
    const { ctx, page } = await newCtx(desktop);
    await ctx.addInitScript((q) => { if (!sessionStorage.getItem("kept-once")) { sessionStorage.setItem("stratovell-pending-question", q); sessionStorage.setItem("kept-once", "1"); } }, Q);
    await page.goto(`${ORIGIN}/copilot`);
    await page.getByTestId("proposal-start").waitFor();
    check("a question kept through sign-in comes back in the box", (await page.locator('textarea[aria-label="Question for Stratovell AI"]').inputValue()) === Q);
    check("and is taken back once", (await page.evaluate(() => sessionStorage.getItem("stratovell-pending-question"))) === null);
    await ctx.close();
  }

  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ origin: ORIGIN, results }, null, 2));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed} of ${results.length} browser checks passed.`);
  await browser.close();
  process.exitCode = failed ? 1 : 0;
})().catch(async (e) => {
  console.error(e);
  await browser?.close().catch(() => {});
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ error: String(e), results }, null, 2));
  process.exitCode = 2;
});
