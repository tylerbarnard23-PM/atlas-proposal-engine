// Reproduction of the recorded "Share the update" failure (owner recording 10 Dec, 6:45-7:10).
// Fictional Okafor data, local connector build, labelled MCP test client. Usage: node repro.cjs <pdfDir> <outDir> [variant]
const path = require("node:path");
const fs = require("node:fs");
const L = require(process.env.LIB);
const { chromium } = require("playwright");

const [PDFS, OUT, VARIANT = "recorded"] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const O = L.ORIGIN;
const log = [];
const note = (what, detail = "") => {
  const line = `${new Date().toISOString().slice(11, 23)}  ${what}${detail ? "  " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""}`;
  log.push(line);
  console.log(line);
};
let n = 0;
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, "0")}-${name}.png`) });

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
  await ctx.route("https://claude.ai/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<p>Claude (intercepted)</p>" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => note("PAGEERROR", e.message.slice(0, 300)));
  page.on("console", (m) => m.type() === "error" && note("CONSOLE", m.text().slice(0, 300)));
  page.on("request", (r) => {
    if (r.url().includes("/api/connector") && r.method() === "POST") {
      let a = "";
      try { a = JSON.parse(r.postData() || "{}").action; } catch {}
      note("→ POST /api/connector", { action: a });
    }
  });
  page.on("response", async (r) => {
    if (r.url().includes("/api/connector") && r.request().method() === "POST") {
      let b = "";
      try { b = (await r.text()).slice(0, 160); } catch {}
      note(`← ${r.status()} /api/connector`, b);
    }
  });
  page.on("framenavigated", (f) => f === page.mainFrame() && note("URL", f.url()));
  const q = (id) => page.locator(`section[data-question="${id}"]`);
  const choose = (id, name) => q(id).getByRole("button", { name, exact: true }).click();

  // 1. Onboarding as recorded: two statements; withdrawal 15,000 with NO currency.
  await page.goto(`${O}/`);
  await page.getByTestId("upload-statements").click();
  await page.waitForURL((u) => u.pathname === "/onboarding");
  await page.getByTestId("household-name").fill("Okafor Household");
  await page.getByTestId("statement-file").setInputFiles(path.join(PDFS, "okafor-joint-brokerage-2026-11-30.pdf"));
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("add-another-statement").click()]);
  await chooser.setFiles(path.join(PDFS, "okafor-rollover-ira-2026-11-30.pdf"));
  await page.getByTestId("commit-statement").click();
  await page.getByTestId("statement-added").waitFor();
  await page.getByTestId("continue-to-goals").click();
  await page.waitForURL(/\/onboarding\/goals$/);
  await choose("objectives", "Reduce concentration");
  await page.locator("#dq-timeHorizon-years").fill("15");
  await page.locator("#dq-timeHorizon-years").blur();
  await choose("liquidity", "Planned withdrawal");
  await page.locator("#dq-liquidity-amount").fill("15000");
  await page.locator("#dq-liquidity-amount").blur();
  await choose("liquidity", "Within 1 year");
  await choose("income", "No income needed");
  await choose("lossWillingness", "Moderate");
  await choose("lossAbility", "Moderate");
  await choose("taxSensitivity", "High");
  await choose("securitiesToRetain", "None");
  await choose("restrictedInvestments", "None");
  await choose("otherConstraints", "None");
  await page.getByTestId("record-review").click();
  note("goals recorded", await page.getByTestId("goals-status").innerText());
  await shot(page, "goals-no-currency");

  // 2. The test client connects (consent in this browser) and reads the brief.
  const token = await L.connect(page, async (p) => { await shot(p, "consent"); });
  note("token issued", !!token);
  const brief1 = JSON.parse((await L.call(token, "get_portfolio_overview")).texts[0]).client.client_brief;
  note("MCP brief before", { liquidity: brief1?.answers?.liquidity ?? brief1?.liquidity ?? "(see file)" });
  fs.writeFileSync(path.join(OUT, "brief-before.json"), JSON.stringify(brief1, null, 1));
  await L.call(token, "get_scope_overview");
  // 3. Like Claude at 4:30: the test client asks for the missing currency.
  const ask = await L.call(token, "propose_allocation", {
    outcome: "ask_question",
    headline: "Withdrawal currency needed",
    rationale: "Test client (not Claude): the planned withdrawal has no currency recorded, so no allocation is proposed yet.",
    question: { text: "What currency is the planned withdrawal within one year?", decides: "Whether existing cash covers the withdrawal or a currency-specific reserve is needed." },
  });
  note("MCP ask_question", { isError: ask.isError, text: ask.texts.join(" ").slice(0, 200) });

  // 4. As recorded: the advisor sets the currency on Client objectives and records the review.
  await page.goto(`${O}/client-objectives`);
  await page.locator("#dq-liquidity-currency").selectOption("USD");
  await page.getByTestId("record-review").click().catch(async () => page.getByRole("button", { name: /Record advisor review/ }).click());
  await page.waitForTimeout(800);
  await shot(page, "objectives-usd-recorded");

  // 5. As recorded at 6:45: Stratovell AI with no ?share in the address; primary = Share the update.
  await page.goto(`${O}/copilot`);
  await page.waitForLoadState("networkidle");
  const step = await page.getByTestId("proposal-start").getAttribute("data-step");
  note("Stratovell AI step", step);
  await shot(page, "copilot-before-update");
  await page.getByTestId("proposal-primary").click();
  await page.getByTestId("share-update-panel").waitFor();
  const sendBtn = page.getByTestId("share-update-send");
  await sendBtn.waitFor({ timeout: 15000 }).catch(() => {});
  note("panel state", {
    send: await sendBtn.count(),
    other: await page.getByTestId("share-update-other").count(),
    gone: await page.getByTestId("share-update-gone").count(),
  });
  await shot(page, "update-panel");
  if (await sendBtn.count()) {
    const t0 = Date.now();
    const handle0 = await sendBtn.elementHandle();
    if (VARIANT === "recorded") await sendBtn.click();
    else {
      // The advisor returns to this tab from Claude and clicks: the window's focus event fires around the press.
      await sendBtn.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      const b = await sendBtn.boundingBox();
      note("button box before", { y: Math.round(b.y), h: Math.round(b.height) });
      await page.evaluate(([x, y]) => { window.__px = x; window.__py = y; }, [b.x + b.width / 2, b.y + b.height / 2]);
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      if (VARIANT === "focus-before") await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await page.mouse.down();
      if (VARIANT === "focus-during") await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await page.waitForTimeout(120);
      await page.mouse.up();
    }
    note("same button node after press", await handle0.evaluate((el) => el.isConnected).catch(() => "detached"));
    if (VARIANT !== "recorded") {
      const b = await sendBtn.boundingBox().catch(() => null);
      note("button box now", b && { y: Math.round(b.y), h: Math.round(b.height) });
      const pressed = await page.evaluate(() => { const e = document.elementFromPoint(window.__px, window.__py); return e ? (e.getAttribute("data-testid") || e.tagName + ":" + (e.textContent || "").trim().slice(0, 50)) : null; });
      note("element now under the pressed point", pressed);
    }
    note("clicked Share the update");
    for (let i = 0; i < 8; i++) {
      await page.waitForTimeout(250);
      note(`  +${Date.now() - t0}ms`, {
        url: page.url().replace(O, ""),
        busy: (await sendBtn.count()) ? await sendBtn.getAttribute("aria-busy") : "gone",
        error: (await page.getByTestId("share-update-error").count()) ? await page.getByTestId("share-update-error").innerText() : null,
      });
    }
    await page.waitForLoadState("networkidle");
    await shot(page, "after-update-click");
  }

  // 6. What the MCP connector serves now, and whether Claude's next decision is accepted.
  const brief2 = JSON.parse((await L.call(token, "get_portfolio_overview")).texts[0]).client.client_brief;
  fs.writeFileSync(path.join(OUT, "brief-after.json"), JSON.stringify(brief2, null, 1));
  note("brief changed on MCP", JSON.stringify(brief1) !== JSON.stringify(brief2));
  await L.call(token, "get_scope_overview");
  const again = await L.call(token, "propose_allocation", {
    outcome: "maintain_current_mix",
    headline: "Probe: is a new decision accepted?",
    rationale: "Test client (not Claude): probe only, to see whether the share's earlier decision was cleared by the update.",
    client_basis: [{ question: "objectives", supports: "Probe of the share state after the update." }],
  });
  note("MCP second decision", { isError: again.isError, text: again.texts.join(" ").slice(0, 240) });
  fs.writeFileSync(path.join(OUT, "log.txt"), log.join("\n") + "\n");
  await browser.close();
})().catch((e) => {
  note("FAILED", e.message.slice(0, 500));
  fs.writeFileSync(path.join(OUT, "log.txt"), log.join("\n") + "\n");
  process.exit(1);
});
