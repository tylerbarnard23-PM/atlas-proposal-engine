// Task 7b, before: Deliver as it is at Task 7's head. Records what disagrees, without fixing anything.
// Real connector, isolated *.localhost origin, the labelled MCP test client for Claude.
// Usage: node before.cjs <outDir> <desktop|mobile>
const { chromium, devices } = require("playwright");
const L = require("../proposal-stage-2026-12-13/lib.cjs");

const [OUT, DEVICE = "desktop"] = process.argv.slice(2);
const P = DEVICE === "mobile" ? "m-before" : "d-before";
const { note, check, shot, save } = L.recorder(OUT, DEVICE, P);
const O = L.O;

(async () => {
  const browser = await chromium.launch();
  const { page } = await L.newPage(browser, devices, DEVICE, note);
  const nextLabel = () => page.getByTestId("next-label").innerText();
  const pill = () => page.getByTestId("readiness-pill").innerText();

  await L.onboard(page, note);
  await L.fillFullName(page);
  await page.goto(`${O}/engagement/portfolio/accounts?review=1`);
  await page.getByRole("button", { name: /Confirm all without flags/ }).click();
  await L.settle(page);

  // A proposal returned by the test client, added and approved by the advisor.
  const token = await L.connect(page);
  const p = await L.maintain(token, await L.revisionOf(token));
  note("proposal accepted", !p.isError);
  await page.goto(`${O}/engagement/proposal`);
  await page.getByTestId("allocation-add").click();
  await L.settle(page);
  await page.locator("#review").getByRole("button", { name: "Approve", exact: true }).first().click();
  await L.settle(page);

  // a. Before any version: the pill says the final PDF is ready, the next step says approve version 1.
  await page.goto(`${O}/engagement/deliver`);
  await L.settle(page);
  check("DEFECT a. no version yet, but the readiness pill reads Ready for the final PDF", /Ready for the final PDF/.test(await pill()) && /Approve version 1/.test(await nextLabel()), { pill: await pill(), next: await nextLabel() });
  await shot(page, "deliver-no-version");

  // b. A failed final PDF is listed as Issued.
  await page.getByRole("button", { name: "Approve version 1" }).click();
  await L.settle(page);
  await page.route("**/generate-pdf**", (r) => r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Simulated renderer failure" }) }));
  await page.getByRole("button", { name: "Issue final PDF" }).click();
  await page.getByText(/Simulated renderer failure/).first().waitFor();
  const docs = await page.locator("#approved-versions li li").allInnerTexts();
  check("DEFECT b. the failed final PDF is listed as Issued", docs.some((t) => /^Issued .*Simulated renderer failure/.test(t)), docs);
  await shot(page, "failed-pdf-listed-issued");
  await page.unroute("**/generate-pdf**");

  // c. The advisor record is downloaded but not recorded; documents are told apart only by file name.
  const [rec] = await Promise.all([page.waitForEvent("download"), page.getByTestId("advisor-record-1").click()]);
  note("advisor record", rec.suggestedFilename());
  await L.settle(page);
  const docs2 = await page.locator("#approved-versions li li").allInnerTexts();
  check("DEFECT c. the advisor record isn't recorded in the version's documents", !docs2.some((t) => /Advisor_Record/.test(t)), docs2);
  const [client] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Issue final PDF" }).click()]);
  note("client proposal", client.suggestedFilename());
  await L.settle(page);
  note("after issuing", { pill: await pill(), next: await nextLabel() });
  await shot(page, "issued");

  // d. Facts change after approval: what the pill, the version and the next step say (recorded, not a defect).
  await page.goto(`${O}/client-objectives`);
  await page.locator("#dq-timeHorizon-years").fill("16");
  await page.locator("#dq-timeHorizon-years").blur();
  await page.getByTestId("record-review").click();
  await page.goto(`${O}/engagement/deliver`);
  await L.settle(page);
  const badge = await page.locator("#approved-versions li").first().innerText();
  // Not a defect: readiness asks for the re-review, and the version shows what changed.
  note("d. after a change, the pill, the next step and version 1", { pill: await pill(), next: await nextLabel(), version: badge.split("\n").slice(0, 2) });
  await shot(page, "changed-after-approval");

  await browser.close();
  const failed = save();
  console.log(`RESULT ${failed === 0 ? "ALL PASS" : failed + " FAILED"}`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => {
  console.error(e);
  save();
  process.exit(2);
});
