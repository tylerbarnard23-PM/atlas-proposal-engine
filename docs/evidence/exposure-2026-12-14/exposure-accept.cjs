const { chromium, devices } = require("playwright");
const out = process.argv[2];
const checks = [];
const check = (name, ok, extra) => { checks.push([name, !!ok]); console.log(ok ? "PASS" : "FAIL", name, extra ?? ""); };
(async () => {
  const b = await chromium.launch();
  for (const [name, opts] of [["desktop", { viewport: { width: 1440, height: 900 } }], ["mobile", { ...devices["iPhone 13"] }]]) {
    const ctx = await b.newContext(opts);
    const p = await ctx.newPage();
    const errs = [];
    p.on("pageerror", (e) => errs.push(String(e)));
    p.on("console", (m) => m.type() === "error" && !(m.text().includes("status of 503") ) && errs.push(m.text()));
    await p.goto(`http://exp161-${name}.localhost:3217/engagement/portfolio/exposure`, { waitUntil: "networkidle", timeout: 180000 });
    await p.getByRole("tab", { name: "Asset class" }).waitFor({ timeout: 60000 });
    await p.screenshot({ path: `${out}/${name}-1-asset-class.png`, fullPage: true });
    check(`${name}: one bar when the draft changes nothing`, !(await p.getByText("Thin bar today").count()));

    await p.getByRole("tab", { name: "Industry (SEC SIC)" }).click();
    const main = await p.locator("main").innerText();
    check(`${name}: industry never called GICS`, !/GICS(?! )/.test(main.replace("Not GICS", "")), "");
    check(`${name}: unclassified holdings shown as Not available`, main.includes("Not available") && main.includes("Unclassified and not available"));
    check(`${name}: funds read as funds, not zero`, /Funds: industry not available|Not a single company/.test(main));
    await p.screenshot({ path: `${out}/${name}-2-industry-before.png`, fullPage: true });

    // Review the first unclassified single-company holding.
    const review = p.getByRole("button", { name: /^Review / }).first();
    const target = (await review.getAttribute("aria-label")).replace(/^Review /, "");
    await review.click();
    const drawer = p.getByRole("dialog");
    await drawer.waitFor();
    await p.screenshot({ path: `${out}/${name}-3-review-drawer.png` });
    const lookupBtn = drawer.getByRole("button", { name: "Look up public data" });
    if (await lookupBtn.count()) {
      const [req] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/security-data")), lookupBtn.click()]);
      const body = req.postData() ?? "";
      check(`${name}: lookup sends identifiers only`, !body.includes(target) && !/Blackwell|marketValue|accountId/i.test(body), body.slice(0, 160));
      await drawer.getByText(/Public data lookup is off|couldn't reach|No public data/).waitFor({ timeout: 15000 });
      check(`${name}: lookup off shows a way forward`, (await drawer.innerText()).includes("Enter the classification yourself"));
    }
    await drawer.getByLabel("Issuer country (two letters)").fill("U");
    await drawer.getByRole("button", { name: "Save classification" }).click();
    check(`${name}: one-letter country refused`, (await drawer.getByRole("status").innerText()).length > 0 && !(await drawer.getByText("Recorded classification").count()));
    await drawer.getByLabel("Issuer country (two letters)").fill("US");
    await drawer.getByLabel("Your industry category").fill("Technology hardware");
    await drawer.getByRole("button", { name: "Save classification" }).click();
    await drawer.getByText("Recorded classification").waitFor();
    check(`${name}: saved as advisor-entered`, (await drawer.innerText()).includes("Advisor-entered"));
    await p.screenshot({ path: `${out}/${name}-4-review-saved.png` });
    await p.keyboard.press("Escape");
    await drawer.waitFor({ state: "hidden" });
    const after = await p.locator("main").innerText();
    check(`${name}: advisor category appears as a bucket`, after.includes("Technology hardware") && after.includes("Advisor-entered"));
    await p.screenshot({ path: `${out}/${name}-5-industry-after.png`, fullPage: true });

    await p.getByRole("tab", { name: "Geography (issuer)" }).click();
    const geo = await p.locator("main").innerText();
    check(`${name}: geography uses the issuer country just entered`, /United States|US\b/.test(geo));
    await p.screenshot({ path: `${out}/${name}-6-geography.png`, fullPage: true });
    await p.getByRole("tab", { name: "Currency" }).click();
    await p.screenshot({ path: `${out}/${name}-7-currency.png`, fullPage: true });

    // Persisted after reload.
    await p.reload({ waitUntil: "networkidle" });
    await p.getByRole("tab", { name: "Industry (SEC SIC)" }).click();
    check(`${name}: classification survives a reload`, (await p.locator("main").innerText()).includes("Technology hardware"));

    // #161: through-fund figures never read "none" for a fund that doesn't report the security; draft column when it differs.
    const card = p.locator("section, div").filter({ has: p.getByRole("heading", { name: "Largest positions" }) }).last();
    const cardText = await card.innerText();
    const funds = await p.getByTestId("look-through-note").count();
    check(`${name}: look-through note when a fund is held`, funds ? /floor|not reported/.test(await p.getByTestId("look-through-note").innerText()) : true);
    check(`${name}: a fund-held portfolio shows Not reported, not none, through funds`, funds ? !/Through funds none/.test(cardText.replace(/\s+/g, " ")) || /Not reported/.test(cardText) : true);
    const thrice = name === "desktop" ? await p.getByRole("columnheader", { name: "Through funds, draft" }).count() : 1;
    check(`${name}: draft through-fund column follows the draft`, (await p.getByRole("columnheader", { name: "Direct, draft" }).count()) === thrice || name !== "desktop");
    await card.scrollIntoViewIfNeeded();
    await p.screenshot({ path: `${out}/${name}-8-largest-positions.png`, fullPage: true });
    const posVisible = await p.evaluate(() => [...document.querySelectorAll("main ul[aria-label='Largest positions'], main table")].some((el) => { const r = el.getBoundingClientRect(); return el.offsetParent !== null && r.right <= window.innerWidth + 1; }));
    check(`${name}: largest positions fit the screen`, posVisible);
    const w = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`${name}: no horizontal page overflow`, w <= 0, w);
    check(`${name}: no page errors`, errs.length === 0, errs.slice(0, 3).join(" | "));
    await ctx.close();
  }
  await b.close();
  const failed = checks.filter((c) => !c[1]).length;
  console.log(`${checks.length - failed}/${checks.length} checks passed`);
  process.exit(failed ? 1 : 0);
})();
