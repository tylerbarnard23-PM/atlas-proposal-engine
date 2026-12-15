// Task 7, before: the defects on #148 (496e243) that Task 7 corrects, shown with the real connector and the test client.
// Each "DEFECT" check passes when the defect is present. Usage: node before.cjs <outDir> <desktop|mobile>
const { chromium, devices } = require("playwright");
const L = require("./lib.cjs");

const [OUT, DEVICE = "desktop"] = process.argv.slice(2);
const P = DEVICE === "mobile" ? "m-before" : "d-before";
const { note, check, shot, save } = L.recorder(OUT, DEVICE, P);
const O = L.O;

(async () => {
  const browser = await chromium.launch();
  const { page } = await L.newPage(browser, devices, DEVICE, note);
  const nextLabel = () => page.getByTestId("next-label").innerText();

  await L.onboard(page, note);
  await L.fillFullName(page);

  // 1. Accounts with ?review=1: on the Accounts section itself, the next step focuses the heading, not the review queue.
  await page.goto(`${O}/engagement/portfolio/accounts`);
  await L.settle(page);
  const label1 = await nextLabel();
  const button1 = await page.getByTestId("next-go").innerText();
  await page.getByTestId("next-go").click();
  await page.waitForTimeout(900);
  const focused1 = await L.active(page);
  const url1 = new URL(page.url());
  check("DEFECT 1. on Accounts, the holdings next step reads Show me and focuses the heading, not the review control", /holdings/i.test(label1) && /Show me/.test(button1) && /^H1/.test(focused1) && !url1.searchParams.has("review"), { label1, button1, focused1, url: url1.pathname + url1.search });
  await shot(page, "accounts-show-me-focuses-heading");
  await page.getByRole("button", { name: /Confirm all without flags/ }).click();
  await L.settle(page);

  // 2. Claude's question is open, but the next step still says to approve a recommendation.
  const token = await L.connect(page);
  await page.goto(`${O}/engagement/proposal/claude`);
  await page.locator('[data-testid="share-control"][data-state="saved"]').waitFor();
  const q1 = await L.ask(token, 1, "Do the Okafors plan to take money out in the next year? If so, how much, in which currency and when?", "How much cash the mix must hold, and when.", ["liquidity"]);
  note("question accepted", !q1.isError);
  await page.goto(`${O}/engagement/client/goals`);
  await L.settle(page);
  const label2 = await nextLabel();
  check("DEFECT 2. with Claude's question open, the next step is a generic approval instruction", /Approve a recommendation/.test(label2), label2);
  await shot(page, "question-open-next-step-approval");

  // 3. From the rail (no ?share=), the Proposal stage doesn't show the question; three tabs split one workflow.
  await page.getByTestId("stage-rail").locator('a[data-stage="proposal"]').click();
  await page.waitForURL((u) => u.pathname.startsWith("/engagement/proposal/"));
  await L.settle(page);
  const tabs = await page.getByTestId("section-tabs").locator("a").allInnerTexts();
  const cardFromRail = await page.getByTestId("question-card").count();
  check("DEFECT 3. from the rail, Claude's question card isn't on the Proposal stage; the stage is three tabs", cardFromRail === 0 && tabs.length === 3, { tabs, cardFromRail });
  await shot(page, "proposal-from-rail-no-question");

  // 4. Answer and share from the review link; after a reload the question card is gone and nothing says Claude asked.
  const link = (q1.texts.join(" ").match(/http\S+\/copilot\?share=[^\s)]+/) ?? [])[0].replace(/^https?:\/\/[^/]+/, O);
  await page.goto(link);
  const card = page.getByTestId("question-card");
  await page.locator('[data-testid="question-card"][data-state="open"]').waitFor();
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
  await page.getByTestId("share-control").waitFor();
  await L.settle(page);
  const body4 = await page.locator("main").innerText();
  check("DEFECT 4. after a reload, nothing says Claude asked a question", (await card.count()) === 0 && !/asked/i.test(body4), (await page.getByTestId("share-control").innerText()).split("\n").slice(0, 3));
  await shot(page, "after-share-reload-question-gone");

  // 5. A failed share: from another stage, nothing says an update is waiting to be retried.
  await page.goto(`${O}/client-objectives`);
  await page.locator("#dq-timeHorizon-years").fill("16");
  await page.locator("#dq-timeHorizon-years").blur();
  await page.getByTestId("record-review").click();
  await page.goto(`${link}&update=1`);
  await page.locator('[data-testid="share-control"][data-state="changed"]').waitFor();
  await page.route("**/api/connector", (r) => ((r.request().postDataJSON?.() ?? {}).action === "update" ? r.abort("connectionrefused") : r.continue()));
  await page.getByTestId("share-consent").check();
  await page.getByTestId("proposal-primary").click();
  await page.locator('[data-testid="share-control"][data-state="failed"]').waitFor();
  await page.unroute("**/api/connector");
  await page.getByTestId("stage-rail").locator('a[data-stage="client"]').click();
  await page.waitForURL((u) => u.pathname.startsWith("/engagement/client/"));
  await L.settle(page);
  const label5 = await nextLabel();
  check("DEFECT 5. after a failed share, the next step elsewhere doesn't lead back to Retry", !/retry|share/i.test(label5), label5);
  await shot(page, "failed-share-next-step-elsewhere");

  // 6. A returned proposal, reached from the rail instead of the review link.
  await page.goto(link + "&update=1");
  await page.locator('[data-testid="share-control"][data-state="failed"]').waitFor();
  await page.getByTestId("share-control").getByRole("button", { name: "Retry" }).click();
  await page.locator('[data-testid="share-control"][data-state="saved"]').waitFor();
  const rev = await L.revisionOf(token);
  const p = await L.maintain(token, rev);
  note("proposal accepted", { rev, ok: !p.isError });
  await page.goto(`${O}/engagement/deliver`);
  await L.settle(page);
  await page.getByTestId("stage-rail").locator('a[data-stage="proposal"]').click();
  await page.waitForURL((u) => u.pathname.startsWith("/engagement/proposal/"));
  await L.settle(page);
  const proposalShown = await page.getByTestId("allocation-proposal").count();
  const label6 = await nextLabel();
  check("DEFECT 6. from the rail, the returned proposal isn't shown on the Proposal stage, and the next step doesn't mention it", proposalShown === 0 && !/Claude|draft/i.test(label6), { proposalShown, label6 });
  await shot(page, "returned-proposal-from-rail");
  for (const t of ["recommendations", "allocation"]) {
    await page.goto(`${O}/engagement/proposal/${t}`);
    await L.settle(page);
    await shot(page, `proposal-tab-${t}`);
  }

  await browser.close();
  const failed = save();
  console.log(`RESULT ${failed === 0 ? "ALL DEFECTS SHOWN" : failed + " not shown"}`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => {
  console.error(e);
  save();
  process.exit(2);
});
