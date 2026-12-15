// Task 7b, after: the new Deliver screen. Approve, fail, confirm the document type, issue, present, change after approval,
// reprint the earlier version and approve the next one. Real connector, isolated *.localhost origin, labelled test client.
// Usage: node after.cjs <outDir> <desktop|mobile>
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { chromium, devices } = require("playwright");
const L = require("../proposal-stage-2026-12-13/lib.cjs");

const [OUT, DEVICE = "desktop"] = process.argv.slice(2);
const P = DEVICE === "mobile" ? "m-after" : "d-after";
const { note, check, shot, save } = L.recorder(OUT, DEVICE, P);
const O = L.O;

(async () => {
  const browser = await chromium.launch();
  const { page } = await L.newPage(browser, devices, DEVICE, note);
  const nextLabel = () => page.getByTestId("next-label").innerText();
  const pill = () => page.getByTestId("readiness-pill").innerText();
  const deliverDone = () => page.getByTestId("stage-rail").getByRole("link", { name: /Deliver/ }).innerText().then((t) => /\(done\)/.test(t)).catch(() => false);
  const issueText = (v) => page.getByTestId(`issue-state-${v}`).innerText();
  const docs = (v) => page.getByTestId(`documents-${v}`).locator("li").allInnerTexts().catch(() => []);
  const pdfText = async (download, name) => {
    const file = path.join(OUT, `${P}-${name}.pdf`);
    await download.saveAs(file);
    const txt = execFileSync("pdftotext", ["-layout", file, "-"]).toString();
    fs.unlinkSync(file);
    return txt.replace(/\s+/g, " ");
  };

  await L.onboard(page, note);
  await L.fillFullName(page);
  await page.goto(`${O}/engagement/portfolio/accounts?review=1`);
  await page.getByRole("button", { name: /Confirm all without flags/ }).click();
  await L.settle(page);
  const token = await L.connect(page);
  const p = await L.maintain(token, await L.revisionOf(token));
  note("proposal accepted", !p.isError);
  await page.goto(`${O}/engagement/proposal`);
  await page.getByTestId("allocation-add").click();
  await L.settle(page);
  await page.locator("#review").getByRole("button", { name: "Approve", exact: true }).first().click();
  await L.settle(page);

  // 1. No version yet: the pill, the next step and the screen agree; Show me focuses the Approve button.
  await page.goto(`${O}/engagement/deliver`);
  await L.settle(page);
  check("1. no version: pill Ready to approve version 1, next Approve version 1, Deliver not done", /Ready to approve version 1/.test(await pill()) && /Approve version 1/.test(await nextLabel()) && !(await deliverDone()), { pill: await pill(), next: await nextLabel() });
  await page.getByTestId("next-go").click();
  await page.waitForTimeout(800);
  check("1b. Show me focuses the Approve version 1 button", /Approve version 1/.test(await L.active(page)), await L.active(page));
  await shot(page, "1-no-version");

  // 2. Approve version 1.
  await page.getByRole("button", { name: "Approve version 1" }).click();
  await L.settle(page);
  check("2. version 1 approved: pill Ready to issue version 1, next Download the client proposal for version 1, not issued yet", /Ready to issue version 1/.test(await pill()) && /Download the client proposal for version 1/.test(await nextLabel()) && /not issued yet/.test(await issueText(1)) && !(await deliverDone()), { pill: await pill(), next: await nextLabel(), issue: await issueText(1) });
  check("2b. the approve card is gone while the working proposal matches version 1", (await page.locator("#approve-version").count()) === 0, null);
  const fp1 = await page.getByTestId("version-1").locator(".font-mono").innerText();
  note("version 1 fingerprint", fp1);
  await page.getByTestId("next-go").click();
  await page.waitForTimeout(800);
  check("2c. Show me focuses Download the client proposal", /Download the client proposal/.test(await L.active(page)), await L.active(page));
  await shot(page, "2-approved");

  // 3. A failed client proposal is a failure, never Issued.
  await page.route("**/generate-pdf**", (r) => r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Simulated renderer failure" }) }));
  await page.getByTestId("client-proposal-1").click();
  await page.getByText(/Simulated renderer failure/).first().waitFor();
  await L.settle(page);
  const d3 = await docs(1);
  check("3. failed: version 1 reads Not issued, the last attempt failed; listed as Client proposal failed; pill unchanged", /Not issued\. The last attempt failed: Simulated renderer failure/.test(await issueText(1)) && d3.some((t) => /Client proposal failed: Simulated renderer failure/.test(t)) && !d3.some((t) => /issued/i.test(t)) && /Ready to issue version 1/.test(await pill()), { issue: await issueText(1), docs: d3, pill: await pill() });
  await shot(page, "3-failed");
  await page.unroute("**/generate-pdf**");

  // 4. The server doesn't confirm the document type: nothing is downloaded and it isn't issued.
  // A PDF response that doesn't say which document it is (an older or misbehaving server).
  await page.route("**/generate-pdf**", (r) => r.fulfill({ status: 200, contentType: "application/pdf", headers: { "content-disposition": 'attachment; filename="unconfirmed.pdf"' }, body: Buffer.from("%PDF-1.4\n%%EOF\n") }));
  let downloaded = false;
  const onDl = () => (downloaded = true);
  page.on("download", onDl);
  await page.getByTestId("client-proposal-1").click();
  await page.getByText(/didn't confirm which document/).first().waitFor({ timeout: 120_000 });
  await page.waitForTimeout(1000);
  page.off("download", onDl);
  check("4. unconfirmed document type: no download, recorded as failed, still not issued", !downloaded && /Not issued/.test(await issueText(1)), { downloaded, issue: await issueText(1) });
  await page.unroute("**/generate-pdf**");

  // 5. The advisor record is recorded by type and doesn't count as issued.
  const [rec] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByTestId("advisor-record-1").click()]);
  note("advisor record file", rec.suggestedFilename());
  const recText = await pdfText(rec, "advisor-record-v1");
  await L.settle(page);
  check("5. advisor record listed as Advisor record downloaded; pill still Ready to issue version 1", (await docs(1)).some((t) => /Advisor record downloaded/.test(t)) && /Ready to issue version 1/.test(await pill()) && recText.includes(fp1), { docs: await docs(1), pill: await pill(), fingerprintInPdf: recText.includes(fp1) });

  // 6. Issue the client proposal.
  const [client] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByTestId("client-proposal-1").click()]);
  note("client proposal file", client.suggestedFilename());
  const clientText = await pdfText(client, "client-proposal-v1");
  await L.settle(page);
  check("6. issued: version 1 Client proposal issued, pill Version 1 issued, next Present version 1, Deliver done", /Client proposal issued/.test(await issueText(1)) && /Version 1 issued/.test(await pill()) && /Present version 1/.test(await nextLabel()) && (await deliverDone()) && clientText.includes(fp1), { issue: await issueText(1), pill: await pill(), next: await nextLabel(), done: await deliverDone(), fingerprintInPdf: clientText.includes(fp1) });
  await shot(page, "6-issued");

  // 7. Reload: everything still agrees.
  await page.reload();
  await L.settle(page);
  check("7. after reload: issued, Version 1 issued, Present version 1, Deliver done", /Client proposal issued/.test(await issueText(1)) && /Version 1 issued/.test(await pill()) && /Present version 1/.test(await nextLabel()) && (await deliverDone()), { issue: await issueText(1), pill: await pill(), next: await nextLabel() });

  // 8. Present: the meeting view opens version 1.
  const [meeting] = await Promise.all([page.context().waitForEvent("page"), page.getByTestId("present-1").click()]);
  await meeting.waitForLoadState("networkidle").catch(() => {});
  const meetingText = (await meeting.locator("body").innerText()).replace(/\s+/g, " ");
  check("8. Present opens the read-only meeting view of version 1, with a way back to Deliver", /Approved version 1 · read-only meeting view/.test(meetingText) && /Back to Deliver/.test(meetingText), meetingText.slice(0, 160));
  await meeting.close();

  // 9. Facts change after approval: the pill, the marker, the status and the next step stop saying issued.
  await page.goto(`${O}/client-objectives`);
  await page.locator("#dq-timeHorizon-years").fill("16");
  await page.locator("#dq-timeHorizon-years").blur();
  await page.getByTestId("record-review").click();
  await page.goto(`${O}/engagement/deliver`);
  await L.settle(page);
  const v1 = await page.getByTestId("version-1").innerText();
  check(
    "9. changed after approval: badge and parts on version 1, approve card names version 2, pill and next step not issued, Deliver not done, fingerprint kept",
    /Changed after approval/i.test(v1) && (await page.getByTestId("changed-after-approval").count()) === 1 && /version 2/i.test(await page.locator("#approve-version").innerText()) && !/issued/.test(await pill()) && !/Present/.test(await nextLabel()) && !(await deliverDone()) && v1.includes(fp1),
    { pill: await pill(), next: await nextLabel(), done: await deliverDone(), badge: /Changed after approval/i.test(v1), fpKept: v1.includes(fp1), approveCard: await page.locator("#approve-version").innerText().then((t) => t.slice(0, 80)).catch(() => ""), changed: await page.getByTestId("changed-after-approval").innerText().catch(() => "") }
  );
  await shot(page, "9-changed-after-approval");

  // 10. A reprint of version 1 prints version 1 as approved.
  const [reprint] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByTestId("client-proposal-1").click()]);
  const reprintText = await pdfText(reprint, "client-proposal-v1-reprint");
  check("10. reprint of version 1 after the change carries version 1's fingerprint", reprintText.includes(fp1), { file: reprint.suggestedFilename() });

  // 11. Resolve what readiness asks for, then approve version 2.
  for (let i = 0; i < 4 && /to resolve/.test(await pill()); i++) {
    note(`11. resolving: ${await nextLabel()}`);
    await page.getByTestId("next-go").click();
    await L.settle(page);
    const focused = await L.active(page);
    note("focused", focused);
    if (/^TEXTAREA#rereview-/.test(focused)) {
      check("11a. Show me opens the re-review note, not the Review heading", true, focused);
      await page.keyboard.type("Time horizon changed to 16 years; the proposed mix still fits.");
      await page.getByTestId("rec-allocation-rereview").first().click();
      await L.settle(page);
    } else {
      check("11a. Show me opens the re-review note, not the Review heading", false, focused);
      break;
    }
    await page.goto(`${O}/engagement/deliver`);
    await L.settle(page);
  }
  check("11. after resolving, pill Ready to approve version 2 and next Approve version 2", /Ready to approve version 2/.test(await pill()) && /Approve version 2/.test(await nextLabel()), { pill: await pill(), next: await nextLabel() });
  await page.getByRole("button", { name: "Approve version 2" }).click();
  await L.settle(page);
  const fp2 = await page.getByTestId("version-2").locator(".font-mono").innerText();
  check("11b. version 2 is the latest and not issued; version 1 is under Previous approved versions with its fingerprint", /not issued yet/.test(await issueText(2)) && /Previous approved versions \(1\)/.test(await page.locator("#previous-versions summary").innerText()) && fp2 !== fp1 && /Ready to issue version 2/.test(await pill()), { fp1, fp2, pill: await pill() });
  await page.locator("#previous-versions summary").click();
  const prev = await page.locator("#previous-versions").innerText();
  check("11c. version 1 keeps its fingerprint and its issued client proposal, with reprint buttons", prev.includes(fp1) && /Client proposal issued/.test(prev) && /Reprint the client proposal/.test(prev) && /Reprint the advisor record/.test(prev), prev.slice(0, 300));
  await shot(page, "11-version-2");

  await browser.close();
  const failed = save();
  console.log(`RESULT ${failed === 0 ? "ALL PASS" : failed + " FAILED"}`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => {
  console.error(e);
  save();
  process.exit(2);
});
