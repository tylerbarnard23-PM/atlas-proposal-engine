// Task 7, after: the six defects shown by before.cjs, corrected, on the unified Proposal screen; then the returned
// proposal through approval. Real connector, isolated *.localhost origin, the labelled MCP test client for Claude.
// Usage: node after.cjs <outDir> <desktop|mobile>
const { chromium, devices } = require("playwright");
const L = require("./lib.cjs");

const [OUT, DEVICE = "desktop"] = process.argv.slice(2);
const P = DEVICE === "mobile" ? "m-after" : "d-after";
const { note, check, shot, save } = L.recorder(OUT, DEVICE, P);
const O = L.O;

(async () => {
  const browser = await chromium.launch();
  const { page } = await L.newPage(browser, devices, DEVICE, note);
  const nextLabel = () => page.getByTestId("next-label").innerText();
  const status = () => page.getByTestId("proposal-status").innerText();
  const strip = () => page.getByTestId("proposal-strip").evaluate((el) => Object.fromEntries([...el.querySelectorAll("li")].map((li) => [li.dataset.step, li.dataset.state])));
  const viaRail = async (stage) => {
    await page.getByTestId("stage-rail").locator(`a[data-stage="${stage}"]`).click();
    await page.waitForURL((u) => u.pathname.startsWith(`/engagement/${stage}`));
    await L.settle(page);
  };

  await L.onboard(page, note);
  await L.fillFullName(page);

  // 0. Before Claude: one Proposal screen, Not started, and a manual path.
  await page.goto(`${O}/engagement/proposal`);
  await page.getByTestId("proposal-stage").waitFor();
  await L.settle(page);
  check("0. Proposal is one screen: no section tabs; status Not started; a way to write recommendations without Claude", (await page.getByTestId("section-tabs").count()) === 0 && /not started/i.test(await status()), { status: await status(), strip: await strip(), manual: await page.getByTestId("manual-path").innerText() });
  await shot(page, "proposal-not-started", { fullPage: false });

  // 1. Accounts and ?review=1: Show me updates the address and focuses the review control, not the heading.
  await page.goto(`${O}/engagement/portfolio/accounts`);
  await L.settle(page);
  const label1 = await nextLabel();
  const button1 = await page.getByTestId("next-go").innerText();
  await page.getByTestId("next-go").click();
  await page.waitForTimeout(1200);
  const focused1 = await L.active(page);
  const url1 = new URL(page.url());
  check("1. on Accounts, Show me adds ?review=1 and focuses the control that confirms the values", /holding/i.test(label1) && /Show me/.test(button1) && url1.searchParams.get("review") === "1" && /^BUTTON:.*Confirm/.test(focused1), { label1, button1, focused1, url: url1.pathname + url1.search + url1.hash });
  await shot(page, "accounts-show-me-focuses-confirm");
  await page.getByRole("button", { name: /Confirm all without flags/ }).click();
  await L.settle(page);

  // 2. Claude's question outranks the generic approval instruction, everywhere.
  const token = await L.connect(page);
  await page.goto(`${O}/engagement/proposal`);
  await page.locator('[data-testid="share-control"][data-state="saved"]').waitFor();
  check("2a. shared, nothing back: Awaiting Claude, Continue in Claude", /awaiting claude/i.test(await status()) && (await nextLabel()) === "Continue in Claude", { status: await status(), next: await nextLabel() });
  const q1 = await L.ask(token, 1, "Do the Okafors plan to take money out in the next year? If so, how much, in which currency and when?", "How much cash the mix must hold, and when.", ["liquidity"]);
  note("question accepted", !q1.isError);
  await page.goto(`${O}/engagement/client/goals`);
  await L.settle(page);
  const label2 = await nextLabel();
  check("2. with Claude's question open, the next step is to answer it", label2 === "Answer Claude's question", label2);
  await shot(page, "question-open-next-step-answer");

  // 3. From the rail, without a review link, the question card is on the Proposal screen.
  await viaRail("proposal");
  await page.locator('[data-testid="question-card"][data-state="open"]').waitFor();
  check("3. from the rail, the Proposal screen shows Claude's question; status Additional information required; Claude is the current step", /additional information required/i.test(await status()) && (await strip()).claude === "current", { status: await status(), strip: await strip() });
  await shot(page, "proposal-from-rail-question");
  await page.getByTestId("next-go").click();
  await page.waitForTimeout(900);
  check("3b. the next step's Show me focuses the question card", /question/i.test(await L.active(page)) || /qc-|question/.test(await page.evaluate(() => document.activeElement?.closest("[id]")?.id ?? "")), await L.active(page));

  // 4. Answer and share here; after a reload, the screen says Claude asked about update 1, without inventing an answer.
  const card = page.getByTestId("question-card");
  const liq = card.locator('section[data-question="liquidity"]');
  await liq.getByRole("button", { name: "Planned withdrawal", exact: true }).click();
  await page.locator("#qc-liquidity-amount").fill("150000");
  await page.locator("#qc-liquidity-amount").blur();
  await liq.getByRole("button", { name: "Within 1 year", exact: true }).click();
  await card.getByTestId("fix-withdrawal-currency").selectOption("USD");
  await card.getByTestId("question-consent").check();
  await card.getByTestId("question-share").click();
  await page.locator('[data-testid="question-card"][data-state="saved"]').waitFor();
  await page.reload();
  await page.getByTestId("earlier-question").waitFor();
  await L.settle(page);
  const earlier = await page.getByTestId("earlier-question").innerText();
  check("4. after a reload, the screen says Claude asked about update 1 and that update 2 is shared; never that it was answered", /asked a question about update 1/.test(earlier) && /update 2/.test(earlier) && !/answered/i.test(earlier), earlier.split("\n"));
  check("4b. status and next step agree: Awaiting Claude, Continue in Claude", /awaiting claude/i.test(await status()) && (await nextLabel()) === "Continue in Claude", { status: await status(), next: await nextLabel() });
  await shot(page, "after-share-reload-earlier-question");

  // 5. A failed share: Retry is the next step everywhere, and it leads back to the share control.
  await page.goto(`${O}/client-objectives`);
  await page.locator("#dq-timeHorizon-years").fill("16");
  await page.locator("#dq-timeHorizon-years").blur();
  await page.getByTestId("record-review").click();
  await page.goto(`${O}/engagement/proposal`);
  await page.locator('[data-testid="share-control"][data-state="changed"]').waitFor();
  check("5a. a change not yet shared: Share the update with Claude", (await nextLabel()) === "Share the update with Claude", await nextLabel());
  await page.route("**/api/connector", (r) => ((r.request().postDataJSON?.() ?? {}).action === "update" ? r.abort("connectionrefused") : r.continue()));
  await page.getByTestId("share-consent").check();
  await page.getByTestId("proposal-primary").click();
  await page.locator('[data-testid="share-control"][data-state="failed"]').waitFor();
  await page.unroute("**/api/connector");
  await viaRail("client");
  const label5 = await nextLabel();
  check("5. after a failed share, the next step elsewhere is Retry", label5 === "Retry sharing the update", label5);
  await shot(page, "failed-share-next-step-retry");
  await page.getByTestId("next-go").click();
  await page.waitForURL((u) => u.pathname === "/engagement/proposal");
  await page.locator('[data-testid="share-control"][data-state="failed"]').waitFor();
  await page.waitForTimeout(900);
  check("5b. Open Proposal lands on the share control with Retry", /share-control|Retry/.test(await L.active(page)) || (await page.evaluate(() => document.activeElement?.closest("#share-control") != null)), await L.active(page));
  await page.getByTestId("share-control").getByRole("button", { name: "Retry" }).click();
  await page.locator('[data-testid="share-control"][data-state="saved"]').waitFor();

  // 6. Claude's proposal comes back: discoverable from the rail and after a reload; status and next step agree.
  const rev = await L.revisionOf(token);
  const p = await L.maintain(token, rev);
  note("proposal accepted", { rev, ok: !p.isError });
  await page.goto(`${O}/engagement/deliver`);
  await L.settle(page);
  await viaRail("proposal");
  await page.getByTestId("allocation-proposal").waitFor();
  const label6 = await nextLabel();
  check("6. from the rail, the returned proposal is on the Proposal screen; Draft ready for review; Review Claude's draft", /draft ready for review/i.test(await status()) && label6 === "Review Claude's draft" && (await strip()).review === "current", { status: await status(), label6, strip: await strip() });
  await shot(page, "returned-proposal-from-rail");
  await page.reload();
  await page.getByTestId("allocation-proposal").waitFor();
  check("6b. after a reload it is still there", /draft ready for review/i.test(await status()), await status());

  // 7. Add it, approve it (the advisor, not Claude), continue to Deliver.
  await page.getByTestId("allocation-add").click();
  await L.settle(page);
  check("7a. added: Awaiting advisor approval; approve on the Proposal screen", /awaiting advisor approval/i.test(await status()) && (await nextLabel()) === "Approve a recommendation and include it in the PDF", { status: await status(), next: await nextLabel(), pending: await page.getByTestId("pending-count").innerText() });
  await page.getByTestId("next-go").click();
  await page.waitForTimeout(1200);
  check("7b. Show me moves to the Review step", new URL(page.url()).searchParams.get("step") === "review" && /review/.test(await page.evaluate(() => document.activeElement?.id ?? "")), { url: page.url(), active: await L.active(page) });
  await shot(page, "review-step");
  // A test-client example is approved on its own row: Approve all deliberately leaves examples out.
  await page.locator("#review").getByRole("button", { name: "Approve", exact: true }).first().click();
  await L.settle(page);
  const approved = await page.getByTestId("approved-count").innerText();
  check("7c. approved by the advisor: Approved; the Proposal stage shows done; Continue to Deliver", /^approved$/i.test(await status()) && Number(approved) > 0 && (await page.getByTestId("stage-rail").locator('a[data-stage="proposal"]').innerText()).includes("done"), { status: await status(), approved, next: await nextLabel() });
  await page.getByTestId("proposal-approve").scrollIntoViewIfNeeded();
  await shot(page, "approved-continue-to-deliver");
  await page.getByTestId("continue-to-deliver").click();
  await page.waitForURL((u) => u.pathname.startsWith("/engagement/deliver"));
  await L.settle(page);
  check("7d. Deliver opens with Approve version 1 as the next step", /Approve version 1/.test(await nextLabel()), await nextLabel());

  // 8. Home shows the same status.
  await page.goto(`${O}/dashboard`);
  await L.settle(page);
  check("8. Home shows the same proposal status", /approved/i.test(await page.getByTestId("home-proposal-status").innerText()), await page.getByTestId("home-proposal-status").innerText());

  await browser.close();
  const failed = save();
  console.log(`RESULT ${failed === 0 ? "ALL PASS" : failed + " FAILED"}`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => {
  console.error(e);
  save();
  process.exit(2);
});
