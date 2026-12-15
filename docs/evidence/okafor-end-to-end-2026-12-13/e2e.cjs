// End-to-end acceptance on the four-stage application (Tasks 7, 7b and 8): the fictional Okafor household from statement
// upload to final delivery and Stop sharing. Real connector on an isolated *.localhost origin with its own database; the
// labelled MCP test client stands in for Claude (no model, no real Claude call).
// Usage: node e2e.cjs <outDir> <desktop|mobile>
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { chromium, devices } = require("playwright");
const L = require("../proposal-stage-2026-12-13/lib.cjs");

const [OUT, DEVICE = "desktop"] = process.argv.slice(2);
const P = DEVICE === "mobile" ? "m-e2e" : "d-e2e";
const { note, check, shot, save } = L.recorder(OUT, DEVICE, P);
const O = L.O;

(async () => {
  const browser = await chromium.launch();
  const { page } = await L.newPage(browser, devices, DEVICE, note);
  const nextLabel = () => page.getByTestId("next-label").innerText();
  const pill = () => page.getByTestId("readiness-pill").innerText();
  const status = () => page.getByTestId("proposal-status").innerText();
  const done = (stage) => page.getByTestId("stage-rail").locator(`a[data-stage="${stage}"]`).innerText().then((t) => /\(done\)/.test(t));
  const viaRail = async (stage) => {
    await page.getByTestId("stage-rail").locator(`a[data-stage="${stage}"]`).click();
    await page.waitForURL((u) => u.pathname.startsWith(`/engagement/${stage}`));
    await L.settle(page);
  };
  const pdfText = async (download, name) => {
    const file = path.join(OUT, `${P}-${name}.pdf`);
    await download.saveAs(file);
    const txt = execFileSync("pdftotext", ["-layout", file, "-"]).toString().replace(/\s+/g, " ");
    fs.unlinkSync(file);
    return txt;
  };
  const fingerprint = (v) => page.getByTestId(`version-${v}`).locator(".font-mono").innerText();
  const changeHorizon = async (years) => {
    await page.goto(`${O}/client-objectives`);
    await page.locator("#dq-timeHorizon-years").fill(String(years));
    await page.locator("#dq-timeHorizon-years").blur();
    await page.getByTestId("record-review").click();
    await L.settle(page);
  };

  // 1. Statement upload and client objectives (onboarding), client profile.
  await L.onboard(page, note);
  await L.fillFullName(page);
  check("1. statement uploaded and objectives recorded", (await page.evaluate(() => localStorage.length)) > 0, null);

  // 2. Portfolio review: Show me opens Accounts with ?review=1 and focuses the confirm control.
  await page.goto(`${O}/engagement/portfolio/accounts`);
  await L.settle(page);
  await page.getByTestId("next-go").click();
  await page.waitForTimeout(1200);
  check("2. portfolio review: Show me adds ?review=1 and focuses Confirm", new URL(page.url()).searchParams.get("review") === "1" && /^BUTTON:.*Confirm/.test(await L.active(page)), { url: page.url(), active: await L.active(page) });
  await page.getByRole("button", { name: /Confirm all without flags/ }).click();
  await L.settle(page);
  await shot(page, "portfolio-reviewed");

  // 3. Claude connection: the test client signs in and the advisor authorizes the share.
  const token = await L.connect(page);
  await page.goto(`${O}/engagement/proposal`);
  await page.locator('[data-testid="share-control"][data-state="saved"]').waitFor();
  check("3. shared and saved: Awaiting Claude, Continue in Claude", /awaiting claude/i.test(await status()) && (await nextLabel()) === "Continue in Claude", { status: await status(), next: await nextLabel() });
  await shot(page, "shared-awaiting-claude");

  // 4. Clarification: Claude's question takes precedence, and is answered on the Proposal screen.
  const q = await L.ask(token, 1, "Do the Okafors plan to take money out in the next year? If so, how much, in which currency and when?", "How much cash the mix must hold, and when.", ["liquidity"]);
  note("question accepted", !q.isError);
  // The advisor comes back from Claude to Stratovell's tab.
  await L.focusEvent(page);
  await L.settle(page);
  await viaRail("client");
  check("4. the next step everywhere is to answer Claude's question", (await nextLabel()) === "Answer Claude's question", await nextLabel());
  await viaRail("proposal");
  await page.locator('[data-testid="question-card"][data-state="open"]').waitFor();
  await shot(page, "question-on-proposal");
  const card = page.getByTestId("question-card");
  const liq = card.locator('section[data-question="liquidity"]');
  await liq.getByRole("button", { name: "Planned withdrawal", exact: true }).click();
  await page.locator("#qc-liquidity-amount").fill("15000");
  await page.locator("#qc-liquidity-amount").blur();
  await liq.getByRole("button", { name: "Within 1 year", exact: true }).click();
  await card.getByTestId("fix-withdrawal-currency").selectOption("USD");
  await card.getByTestId("question-consent").check();
  await card.getByTestId("question-share").click();
  await page.locator('[data-testid="question-card"][data-state="saved"]').waitFor();

  // 5. Share answer, continue in Claude; after a reload nothing is invented.
  await page.reload();
  await page.getByTestId("earlier-question").waitFor();
  await L.settle(page);
  const earlier = await page.getByTestId("earlier-question").innerText();
  check("5. answer shared: after a reload, Awaiting Claude and Continue in Claude; the earlier question isn't shown as answered", /awaiting claude/i.test(await status()) && (await nextLabel()) === "Continue in Claude" && !/answered/i.test(earlier), { status: await status(), next: await nextLabel(), earlier });

  // 6. A failed update, recovered from the next step.
  await changeHorizon(16);
  await page.goto(`${O}/engagement/proposal`);
  await page.locator('[data-testid="share-control"][data-state="changed"]').waitFor();
  await page.route("**/api/connector", (r) => ((r.request().postDataJSON?.() ?? {}).action === "update" ? r.abort("connectionrefused") : r.continue()));
  await page.getByTestId("share-consent").check();
  await page.getByTestId("proposal-primary").click();
  await page.locator('[data-testid="share-control"][data-state="failed"]').waitFor();
  await page.unroute("**/api/connector");
  await viaRail("deliver");
  check("6. a failed update: the next step elsewhere is Retry", (await nextLabel()) === "Retry sharing the update", await nextLabel());
  await shot(page, "failed-update-retry");
  await page.getByTestId("next-go").click();
  await page.waitForURL((u) => u.pathname === "/engagement/proposal");
  await page.getByTestId("share-control").getByRole("button", { name: "Retry" }).click();
  await page.locator('[data-testid="share-control"][data-state="saved"]').waitFor();
  check("6b. Retry shares the update", true, null);

  // 7. Returned proposal: discoverable from the rail and after a reload.
  const ret = await L.maintain(token, await L.revisionOf(token));
  note("proposal accepted", !ret.isError);
  await L.focusEvent(page);
  await L.settle(page);
  await viaRail("portfolio");
  await viaRail("proposal");
  await page.getByTestId("allocation-proposal").waitFor();
  await page.reload();
  await page.getByTestId("allocation-proposal").waitFor();
  check("7. returned proposal: Draft ready for review, Review Claude's draft, after rail navigation and a reload", /draft ready for review/i.test(await status()) && (await nextLabel()) === "Review Claude's draft", { status: await status(), next: await nextLabel() });
  await shot(page, "returned-proposal");

  // 8. Recommendation approval by the advisor, then Deliver.
  await page.getByTestId("allocation-add").click();
  await L.settle(page);
  await page.locator("#review").getByRole("button", { name: "Approve", exact: true }).first().click();
  await L.settle(page);
  check("8. approved by the advisor: Approved, Proposal done", /^approved$/i.test(await status()) && (await done("proposal")), { status: await status() });
  await page.getByTestId("continue-to-deliver").click();
  await page.waitForURL((u) => u.pathname.startsWith("/engagement/deliver"));
  await L.settle(page);
  check("8b. Deliver: Approve version 1 everywhere", /Approve version 1/.test(await nextLabel()) && /Ready to approve version 1/.test(await pill()), { next: await nextLabel(), pill: await pill() });

  // 9. Approved version.
  await page.getByRole("button", { name: "Approve version 1" }).click();
  await L.settle(page);
  const fp1 = await fingerprint(1);
  check("9. version 1 approved: Ready to issue version 1", /Ready to issue version 1/.test(await pill()) && /Download the client proposal for version 1/.test(await nextLabel()), { pill: await pill(), fp1 });

  // 10. Client PDF and advisor record.
  const [c1] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByTestId("client-proposal-1").click()]);
  const c1Text = await pdfText(c1, "client-v1");
  await L.settle(page);
  check("10. client proposal of version 1 issued: Version 1 issued, Present version 1, Deliver done", c1Text.includes(fp1) && /Version 1 issued/.test(await pill()) && /Present version 1/.test(await nextLabel()) && (await done("deliver")), { file: c1.suggestedFilename(), pill: await pill(), next: await nextLabel() });
  const [r1] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByTestId("advisor-record-1").click()]);
  const r1Text = await pdfText(r1, "record-v1");
  await L.settle(page);
  check("10b. advisor record of version 1 downloaded and recorded as such", r1Text.includes(fp1) && (await page.getByTestId("documents-1").innerText()).includes("Advisor record downloaded"), r1.suggestedFilename());
  await shot(page, "version-1-issued");

  // 11. Facts change after approval; the version stays as approved and its reprint is unchanged.
  await changeHorizon(17);
  await page.goto(`${O}/engagement/deliver`);
  await L.settle(page);
  check("11. changed after approval: no longer issued for the working proposal", /Changed after approval/i.test(await page.getByTestId("version-1").innerText()) && !/issued/.test(await pill()) && !(await done("deliver")) && (await fingerprint(1)) === fp1, { pill: await pill(), next: await nextLabel() });
  await shot(page, "changed-after-approval");
  const [re1] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByTestId("client-proposal-1").click()]);
  check("11b. historical reprint of version 1 carries version 1's fingerprint", (await pdfText(re1, "reprint-v1")).includes(fp1), re1.suggestedFilename());
  note("11c. next step after the change", await nextLabel());

  // 12. Resolve what readiness asks, approve version 2 and issue it.
  for (let i = 0; i < 4 && !/Approve version 2/.test(await nextLabel()); i++) {
    const label = await nextLabel();
    note(`12. next step: ${label}`);
    await page.getByTestId("next-go").click();
    await L.settle(page);
    const focused = await L.active(page);
    if (/^TEXTAREA#rereview-/.test(focused)) {
      await page.keyboard.type("Time horizon changed to 17 years; the proposed mix still fits.");
      await page.getByTestId("rec-allocation-rereview").first().click();
    } else if (/Share the update/.test(label)) {
      await page.getByTestId("share-consent").check();
      await page.getByTestId("proposal-primary").click();
      await page.locator('[data-testid="share-control"][data-state="saved"]').waitFor();
    } else {
      note("12. unhandled step", { label, focused });
      break;
    }
    await L.settle(page);
    await page.goto(`${O}/engagement/deliver`);
    await L.settle(page);
  }
  check("12. ready to approve version 2", /Approve version 2/.test(await nextLabel()), { next: await nextLabel(), pill: await pill() });
  await page.getByRole("button", { name: "Approve version 2" }).click();
  await L.settle(page);
  const fp2 = await fingerprint(2);
  const [c2] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByTestId("client-proposal-2").click()]);
  const c2Text = await pdfText(c2, "client-v2");
  await L.settle(page);
  check("12b. version 2 issued: Version 2 issued, Deliver done; version 1 kept under previous versions", c2Text.includes(fp2) && fp2 !== fp1 && /Version 2 issued/.test(await pill()) && (await done("deliver")) && /Previous approved versions \(1\)/.test(await page.locator("#previous-versions summary").innerText()), { pill: await pill(), fp1, fp2 });
  await shot(page, "version-2-issued");

  // 13. Stop sharing from Deliver: explained, Escape keeps sharing, a failed stop changes nothing, then stopped.
  const access = page.getByTestId("deliver-claude-access");
  await access.waitFor();
  await page.getByTestId("deliver-stop-sharing").click();
  const dialog = page.getByTestId("stop-sharing-dialog");
  await dialog.waitFor();
  const dText = await dialog.innerText();
  check(
    "13. the dialog explains the four consequences; Keep sharing has the focus",
    ["Claude loses access to this engagement right away.", "The Claude conversation has to sign in to Stratovell again before it can reconnect.", "Recommendations you added and versions you approved stay in Stratovell.", "An update still waiting to be shared can't restore it."].every((l) => dText.includes(l)) && /stop-sharing-keep/.test(await L.active(page)),
    { active: await L.active(page) }
  );
  await shot(page, "stop-sharing-dialog");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  check("13b. Escape keeps sharing and returns focus to Stop sharing", (await dialog.count()) === 0 && /deliver-stop-sharing/.test(await L.active(page)) && (await L.call(token, "get_scope_overview")).status === 200, await L.active(page));
  await page.route("**/api/connector", (r) => ((r.request().postDataJSON?.() ?? {}).action === "revoke" ? r.abort("connectionrefused") : r.continue()));
  await page.getByTestId("deliver-stop-sharing").click();
  await page.getByTestId("stop-sharing-confirm").click();
  await dialog.getByRole("alert").waitFor();
  const stillShared = await L.call(token, "get_scope_overview");
  check("13c. a failed stop keeps the dialog open, says nothing changed, and Claude can still read", /Nothing changed/.test(await dialog.innerText()) && stillShared.status === 200 && !stillShared.isError, await dialog.getByRole("alert").innerText());
  await page.unroute("**/api/connector");
  await page.getByTestId("stop-sharing-confirm").click();
  await page.getByTestId("deliver-stopped").waitFor();
  const after = await L.call(token, "get_scope_overview");
  check("13d. stopped: the time and what stays are shown; Claude's token no longer reads the engagement", /Sharing stopped at .*Your recommendations and approved versions are unchanged/.test(await page.getByTestId("deliver-stopped").innerText()) && (after.status !== 200 || after.isError), { line: await page.getByTestId("deliver-stopped").innerText(), mcp: after.status, isError: after.isError });
  await shot(page, "sharing-stopped");

  // 14. After stopping and a reload: versions, documents and approvals are as they were; nothing is shared.
  await page.reload();
  await L.settle(page);
  check("14. after a reload: Version 2 issued, version 1 kept, no Claude access card", /Version 2 issued/.test(await pill()) && (await fingerprint(2)) === fp2 && (await page.getByTestId("deliver-claude-access").count()) === 0, { pill: await pill() });
  await viaRail("proposal");
  check("14b. the approved recommendation is still approved; the proposal reads Delivered and the next step is Present version 2", /^delivered$/i.test(await status()) && Number(await page.getByTestId("approved-count").innerText()) > 0 && /Present version 2/.test(await nextLabel()), { status: await status(), next: await nextLabel() });
  await shot(page, "proposal-after-stop");

  await browser.close();
  const failed = save();
  console.log(`RESULT ${failed === 0 ? "ALL PASS" : failed + " FAILED"}`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => {
  console.error(e);
  save();
  process.exit(2);
});
