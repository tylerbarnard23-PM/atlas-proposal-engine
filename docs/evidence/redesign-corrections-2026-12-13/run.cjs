// Review corrections on #149-#151 (docs/roadmap/REDESIGN_CORRECTIONS.md), in the browser: the fictional Okafor household
// on the four-stage application with the real connector on an isolated *.localhost origin and its own database; the
// labelled MCP test client stands in for Claude (no model, no real Claude call). Run on b701302 first (before) and on
// the corrected build (after).
// Usage: node run.cjs <outDir> <desktop|mobile>
const { chromium, devices } = require("playwright");
const L = require("../proposal-stage-2026-12-13/lib.cjs");

const [OUT, DEVICE = "desktop"] = process.argv.slice(2);
const P = DEVICE === "mobile" ? "m-fix" : "d-fix";
const { note, check, shot, save } = L.recorder(OUT, DEVICE, P);
const O = L.O;

(async () => {
  const browser = await chromium.launch();
  const { ctx, page } = await L.newPage(browser, devices, DEVICE, note);
  page.setDefaultTimeout(20_000);
  const text = (id) => page.getByTestId(id).innerText().catch(() => "");
  const nextLabel = () => text("next-label");
  const pill = () => text("readiness-pill");
  const status = () => text("proposal-status");
  const done = (stage) => page.getByTestId("stage-rail").locator(`a[data-stage="${stage}"]`).innerText().then((t) => /\(done\)/.test(t)).catch(() => null);
  const reads = async (token) => {
    const r = await L.call(token, "get_scope_overview");
    return r.status === 200 && !r.isError;
  };
  /** A step that can't crash the run: a failure is recorded as that check failing. */
  const step = async (name, fn) => {
    try {
      await fn();
    } catch (e) {
      check(name, false, `threw: ${String(e.message ?? e).split("\n")[0].slice(0, 200)}`);
    }
  };
  const toProposal = async () => {
    await page.goto(`${O}/engagement/proposal`);
    await L.settle(page);
  };
  const toDeliver = async () => {
    await page.goto(`${O}/engagement/deliver`);
    await L.settle(page);
  };
  const shareUpdate = async () => {
    await toProposal();
    await page.locator('[data-testid="share-control"][data-state="changed"]').waitFor();
    await page.getByTestId("share-consent").check();
    await page.getByTestId("proposal-primary").click();
    await page.locator('[data-testid="share-control"][data-state="saved"]').waitFor();
  };
  /** Another tab of the same browser authorizes a new connection for the same engagement. */
  const newConnection = async () => {
    const other = await ctx.newPage();
    const token = await L.connect(other);
    await other.close();
    return token;
  };
  const stopDialog = page.getByTestId("stop-sharing-dialog");

  // Setup: statement upload, objectives, profile, portfolio review, Claude connection A.
  await L.onboard(page, note);
  await L.fillFullName(page);
  await page.goto(`${O}/engagement/portfolio/accounts`);
  await L.settle(page);
  await page.getByTestId("next-go").click();
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: /Confirm all without flags/ }).click();
  await L.settle(page);
  const A = await L.connect(page);
  await toProposal();
  await page.locator('[data-testid="share-control"][data-state="saved"]').waitFor();

  // 1. A returned draft, then a change before reviewing it: the draft is out of date on every surface.
  await step("1. stale draft: Draft out of date; next step and pill ask to share the update", async () => {
    await L.maintain(A, await L.revisionOf(A));
    await L.focusEvent(page);
    await L.settle(page);
    await page.getByTestId("allocation-proposal").waitFor();
    await page.goto(`${O}/client-objectives`);
    await page.locator("#dq-timeHorizon-years").fill("16");
    await page.locator("#dq-timeHorizon-years").blur();
    await page.getByTestId("record-review").click();
    await L.settle(page);
    await toProposal();
    const s = { status: await status(), next: await nextLabel(), pill: await pill() };
    check("1. stale draft: Draft out of date; next step and pill ask to share the update", /draft out of date/i.test(s.status) && s.next === "Share the update with Claude" && !/Ready to approve/.test(s.pill), s);
    await shot(page, "stale-draft");
  });

  // Back on course: share the update, Claude returns a draft for it, the advisor adds and approves it, version 1 issued.
  await step("setup: version 1 issued", async () => {
    await shareUpdate();
    await L.maintain(A, await L.revisionOf(A));
    await L.focusEvent(page);
    await L.settle(page);
    await page.getByTestId("allocation-add").click();
    await L.settle(page);
    await page.locator("#review").getByRole("button", { name: "Approve", exact: true }).first().click();
    await L.settle(page);
    await toDeliver();
    await page.getByRole("button", { name: "Approve version 1" }).click();
    await L.settle(page);
    await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByTestId("client-proposal-1").click()]);
    await L.settle(page);
    note("baseline", { pill: await pill(), next: await nextLabel(), deliverDone: await done("deliver") });
  });

  // 2. An issued version that still matches, while the advisor writes a further recommendation (a reasoned Keep current):
  // it awaits approval on every surface, not Delivered, and version 1 stays issued and distinct.
  await step("2. issued version + new pending recommendation: approve it everywhere; version 1 stays issued and distinct", async () => {
    await toProposal();
    await page.getByTestId("keep-current").click();
    await page.getByLabel("Reason for keeping the current holdings").fill("Fictional: the household asked to keep today's holdings while they review the plan.");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await L.settle(page);
    // A recommendation saved from the editor starts outside the working draft; the advisor includes it on the desk.
    await page.goto(`${O}/allocation-desk`);
    await L.settle(page);
    await page.locator('[id^="desk-action-"]').filter({ hasText: "Keep current holdings" }).getByRole("checkbox").check();
    await L.settle(page);
    await toProposal();
    const s = { status: await status(), next: await nextLabel(), pill: await pill(), deliverDone: await done("deliver"), pending: await text("pending-count") };
    check(
      "2. issued version + new pending recommendation: approve it everywhere; version 1 stays issued and distinct",
      /awaiting advisor approval/i.test(s.status) && s.next === "Approve 1 recommendation" && /^Version 1 issued · 1 to approve$/.test(s.pill) && s.deliverDone === false,
      s
    );
    await shot(page, "issued-plus-pending");
  });

  // 3. Deliver names the new work under version 1 and keeps version 1 as issued.
  await step("3. Deliver: version 1 still issued, the new work named under it", async () => {
    await toDeliver();
    const r = { work: await text("work-underway"), state: await text("issue-state-1"), next: await nextLabel() };
    check("3. Deliver: version 1 still issued, the new work named under it", /New work in Proposal: 1 to approve\. Version 1 stays as it is until you approve version 2/.test(r.work) && /issued/i.test(r.state) && r.next === "Approve 1 recommendation", r);
    await shot(page, "deliver-work-underway");
  });

  // 4. The Stop sharing dialog pins the share it opened for: another tab creates a newer one meanwhile.
  let B = null;
  await step("4. pinned: the connection the dialog opened for is stopped; the newer one isn't", async () => {
    await toDeliver();
    await page.getByTestId("deliver-claude-access").waitFor();
    await page.getByTestId("deliver-stop-sharing").click();
    await stopDialog.waitFor();
    B = await newConnection();
    await L.focusEvent(page);
    await L.settle(page);
    await page.getByTestId("stop-sharing-confirm").click();
    await page.getByTestId("deliver-stopped").waitFor();
    const r = { aReads: await reads(A), bReads: await reads(B), line: await text("deliver-stopped") };
    check("4. pinned: the connection the dialog opened for is stopped; the newer one isn't", r.aReads === false && r.bReads === true, r);
    await shot(page, "pinned-stop");
  });

  // 5. A lost acknowledgment: the server stopped the share, the answer never arrived. The page checks before claiming.
  await step("5. lost acknowledgment: checked on the server and reported as stopped", async () => {
    await toDeliver();
    await page.getByTestId("deliver-claude-access").waitFor();
    await page.route("**/api/connector", async (r) => {
      const body = r.request().postDataJSON?.() ?? {};
      if (body.action !== "revoke") return r.continue();
      // The server receives the browser's own request and stops the share; the answer never reaches the page.
      // (Node can't resolve *.localhost: the same request goes to 127.0.0.1 with the page's headers and cookies.)
      const cookie = (await ctx.cookies(O)).map((c) => `${c.name}=${c.value}`).join("; ");
      await r.fetch({ url: `${L.RAW}/api/connector`, headers: { ...r.request().headers(), host: new URL(O).host, ...(cookie ? { cookie } : {}) } });
      return r.abort("connectionreset");
    });
    await page.getByTestId("deliver-stop-sharing").click();
    await page.getByTestId("stop-sharing-confirm").click();
    await page.waitForTimeout(1500);
    await page.unroute("**/api/connector");
    const r = { bReads: await reads(B), stopped: await text("deliver-stopped"), dialog: (await stopDialog.count()) ? await stopDialog.innerText() : "" };
    check("5. lost acknowledgment: checked on the server and reported as stopped", r.bReads === false && /stopped at/.test(r.stopped) && !/Nothing changed/.test(r.dialog), r);
  });

  // 6. Neither the stop nor the check answers: no outcome is claimed; Check again settles it.
  await step("6. no answer at all: it claims neither outcome, and Check again stops it", async () => {
    const C = await newConnection();
    await toDeliver();
    await page.getByTestId("deliver-claude-access").waitFor();
    await page.route("**/api/connector", (r) => (["revoke", "list"].includes((r.request().postDataJSON?.() ?? {}).action) ? r.abort("connectionrefused") : r.continue()));
    await page.getByTestId("deliver-stop-sharing").click();
    await page.getByTestId("stop-sharing-confirm").click();
    await stopDialog.getByRole("alert").waitFor();
    const said = { alert: await stopDialog.getByRole("alert").innerText(), button: await page.getByTestId("stop-sharing-confirm").innerText(), cReads: await reads(C) };
    await shot(page, "stop-unknown");
    await page.unroute("**/api/connector");
    await page.getByTestId("stop-sharing-confirm").click();
    await page.getByTestId("deliver-stopped").waitFor();
    check("6. no answer at all: it claims neither outcome, and Check again stops it", /couldn't (be )?confirm/i.test(said.alert) && !/Nothing changed/.test(said.alert) && /Check again/.test(said.button) && said.cReads === true && (await reads(C)) === false, said);
  });

  // 7. Two connections: Deliver offers Stop all, whose dialog says Claude loses all access; both stop.
  await step("7. several connections: Stop all removes all of Claude's access to the engagement", async () => {
    const D = await newConnection();
    const E = await newConnection();
    await toDeliver();
    await L.focusEvent(page);
    await L.settle(page);
    const count = await text("deliver-claude-access-count");
    await page.getByTestId("deliver-stop-sharing").click();
    await stopDialog.waitFor();
    const dText = await stopDialog.innerText();
    await shot(page, "stop-all-dialog");
    await page.getByTestId("stop-sharing-confirm").click();
    await page.getByTestId("deliver-stopped").waitFor();
    const r = { count, dialog: dText.slice(0, 160), dReads: await reads(D), eReads: await reads(E), line: await text("deliver-stopped") };
    check("7. several connections: Stop all removes all of Claude's access to the engagement", /through 2 connections/.test(count) && /loses all access to this engagement/.test(dText) && r.dReads === false && r.eReads === false && /Claude can't read this engagement/.test(r.line), r);
  });

  // 8. One of several from the Proposal screen's list: the dialog says the other stays open.
  await step("8. one of several from the connection list: the other stays open, and says so", async () => {
    const F = await newConnection();
    const G = await newConnection();
    await toProposal();
    await L.focusEvent(page);
    await L.settle(page);
    const rows = page.getByTestId("use-in-claude-share");
    await rows.first().waitFor();
    await rows.first().getByTestId("use-in-claude-stop").click();
    await stopDialog.waitFor();
    const dText = await stopDialog.innerText();
    await page.getByTestId("stop-sharing-confirm").click();
    await page.waitForTimeout(1500);
    const r = { dialog: dText.slice(0, 200), fReads: await reads(F), gReads: await reads(G) };
    check("8. one of several from the connection list: the other stays open, and says so", /through this connection/.test(dText) && /1 other connection to this engagement stays open/.test(dText) && r.fReads !== r.gReads, r);
  });

  await browser.close();
  const failed = save();
  console.log(`RESULT ${failed === 0 ? "PASS" : "FAIL"} (${failed} failed)`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  save();
  process.exit(2);
});
