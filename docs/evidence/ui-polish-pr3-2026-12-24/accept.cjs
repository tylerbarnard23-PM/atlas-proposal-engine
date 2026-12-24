// PR 3 acceptance (FINAL_UI_UX_POLISH_PLAN.md 8f, 8g wording) on the built app, fictional Okafor household only, in a
// fresh browser on an isolated *.localhost origin with its own PGlite database. The backup holds version 1 as approved
// before PR 3 (no wording marker) and version 2 approved with it, both from the scripted Claude decision of the tests.
//   DEVICE=desktop|mobile node accept.cjs
const { chromium, devices } = require("playwright");
const fs = require("node:fs"), path = require("node:path"), { execFileSync } = require("node:child_process");

const DEVICE = process.env.DEVICE ?? "desktop";
const O = process.env.ORIGIN ?? "http://pr3.localhost:3993";
const DIR = __dirname, OUT = path.join(DIR, "out");
const V = JSON.parse(fs.readFileSync(path.join(DIR, "versions.json"), "utf8"));
const R = { device: DEVICE, origin: O, checks: [], errors: [], files: {} };
const sq = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
const save = () => fs.writeFileSync(path.join(OUT, `result-${DEVICE}.json`), JSON.stringify(R, null, 1));
const check = (id, pass, detail) => { R.checks.push({ id, pass: !!pass, detail }); console.log(`${pass ? "PASS" : "FAIL"} [${DEVICE}] ${id} ${JSON.stringify(detail ?? "").slice(0, 300)}`); save(); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const count = (t, part) => t.split(part).length - 1;
const textOf = (pdf) => sq(execFileSync("pdftotext", ["-layout", pdf, "-"], { encoding: "utf8" }));
const INTERNAL = ["Claude suggests", "Stratovell calculated", "Revised after the advisor shared", "update 2", "not Claude", "Stratovell's evaluator", "Revised:"];
const REF = /\b(?:client|risk|capacity|account|holding|gap|conflict|exposure|restriction)\.[A-Za-z_][\w.]*/;
const G = ["Reduce Apple Inc., the largest position, and add to the bond fund in the same account.", "Trim NVIDIA Corporation next, as in the version approved earlier.", "Trim the total market fund to rebuild cash."];
const NOTE = "Your planned withdrawal (USD 150,000, within 1 year) is a separate need recorded in your profile.";

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const opts = DEVICE === "mobile" ? { ...devices["iPhone 13"] } : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 };
  const ctx = await browser.newContext({ ...opts, acceptDownloads: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => R.errors.push(String(e.message).slice(0, 300)));
  const shot = (name) => page.screenshot({ path: path.join(OUT, `${DEVICE}-${name}.png`) });
  const go = async (p) => { await page.goto(O + p); await page.waitForLoadState("networkidle").catch(() => {}); await sleep(1000); };
  const fits = async () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  const download = async (testid, name) => {
    await go("/engagement/deliver/review");
    const btn = page.getByTestId(testid);
    // Earlier versions sit under a collapsed "Previous versions" list.
    if (!(await btn.isVisible())) { await page.locator("#previous-versions > summary").click(); await sleep(500); }
    await btn.scrollIntoViewIfNeeded();
    const dlp = page.waitForEvent("download", { timeout: 120000 });
    await btn.click();
    const d = await dlp;
    const file = path.join(OUT, `${DEVICE}-${name}.pdf`);
    await d.saveAs(file);
    R.files[name] = path.basename(file);
    return file;
  };

  try {
    // 1. Restore the fictional backup.
    await go("/settings");
    await page.locator("[data-testid=backup-file]").setInputFiles(path.join(DIR, "okafor-pr3.json"));
    await page.locator("[data-testid=backup-preview]").waitFor();
    const other = page.locator("[data-testid=backup-other-client] input[type=checkbox]");
    if (await other.count()) await other.check();
    const firm = page.locator("[data-testid=backup-replace-firm]");
    if (await firm.count()) await firm.check();
    await page.locator("[data-testid=backup-replace]").click();
    await page.locator("[data-testid=backup-message]").waitFor();
    check("fictional Okafor backup restored", /restor/i.test(await page.locator("[data-testid=backup-message]").innerText()));

    // 2. Deliver lists both versions.
    await go("/engagement/deliver/review");
    check("Deliver lists version 2, with version 1 under Previous versions", (await page.getByTestId("client-proposal-2").count()) === 1 && (await page.locator("#previous-versions [data-testid=client-proposal-1]").count()) === 1);
    if (DEVICE === "mobile") check("Deliver fits the phone width", await fits());
    await page.getByTestId("client-proposal-2").scrollIntoViewIfNeeded();
    await shot("1-deliver-versions");

    // 3. Version 2's client proposal (approved with the marker): the client's words.
    const v2 = textOf(await download("client-proposal-2", "v2-client"));
    const internal = INTERNAL.filter((p) => v2.includes(p));
    check("v2 client PDF: no advisor- or AI-workflow wording", internal.length === 0, internal);
    check("v2 client PDF: no evidence reference", !REF.test(v2), (v2.match(REF) ?? [""])[0]);
    check("v2 client PDF: strategy title without 'Revised:'", v2.includes("Reach a steadier mix without selling Microsoft"));
    for (const [i, g] of G.entries()) check(`v2 client PDF: group ${i + 1}'s reason printed twice in all (once in Why, once under Advisor Recommendations)`, count(v2, g) === 2, count(v2, g));
    check("v2 client PDF: each trade of a group says what it is carried out with", count(v2, "Carried out together with recommendation") === 4, count(v2, "Carried out together with recommendation"));
    check("v2 client PDF: no 'Funding: no cash moves.'", !v2.includes("no cash moves"));
    check("v2 client PDF: the single trade's proceeds, as the editor words them", v2.includes("Proceeds to Okafor Joint Brokerage: Cash & Money Market from $96,400.00 to $121,400.00"));
    check("v2 client PDF: the planned withdrawal stated once, apart from the trades' cash", count(v2, NOTE) === 1, count(v2, NOTE));

    // 4. Version 1's client proposal (approved before PR 3): reprinted exactly as approved, old wording included.
    const v1 = textOf(await download("client-proposal-1", "v1-client"));
    check("v1 client PDF (approved before PR 3) still prints the words it was approved with", v1.includes("Claude suggests:") && v1.includes("(holding.H1)") && !v1.includes("Carried out together"), { claude: v1.includes("Claude suggests:"), ref: v1.includes("(holding.H1)") });

    // 5. Version 2's advisor record: every word, the citations and the fingerprint.
    const rec = textOf(await download("advisor-record-2", "v2-record"));
    check("v2 advisor record keeps Claude's full wording", rec.includes("Claude suggests: the reviewed brief") && rec.includes("Revised after the advisor shared update 2"));
    check("v2 advisor record keeps the fingerprint", rec.includes(V.v2.fingerprint), V.v2.fingerprint);
    check("v2 advisor record keeps Claude's reasoning page", rec.includes("Claude's Reasoning and Evidence"));

    // 6. The working draft's client preview: the current marker, so the advisor previews what the client will get.
    await go("/pdf-preview");
    const frame = page.frameLocator("iframe").first();
    await frame.locator("body").waitFor();
    await sleep(2500);
    const pv = sq(await frame.locator("body").innerText());
    check("client preview: the client's words", !INTERNAL.some((p) => pv.includes(p)) && pv.includes(G[0]), INTERNAL.filter((p) => pv.includes(p)));
    if (DEVICE === "mobile") check("client preview page fits the phone width", await fits());
    await shot("2-client-preview");
    const recs = frame.getByText("Your planned withdrawal", { exact: false }).first();
    if (await recs.count()) { await recs.scrollIntoViewIfNeeded(); await sleep(500); await shot("3-client-preview-recommendations"); }
    check("no page errors", R.errors.length === 0, R.errors);
  } catch (e) {
    R.errors.push(String(e?.stack ?? e).slice(0, 600));
    check("run completed", false, String(e?.message ?? e));
    await shot("error").catch(() => {});
  } finally {
    save();
    await browser.close();
  }
})();
