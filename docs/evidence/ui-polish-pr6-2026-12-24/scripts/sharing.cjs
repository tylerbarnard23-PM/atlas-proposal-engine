// UI polish PR 6 acceptance (8n, 8p): restores the fictional Okafor backup, then on desktop or an iPhone 13 shows
// Stratovell AI's connection steps (on this site's own address, and with the connector status answering as the
// Stratovell production address, to show the two-entries note), the consent page (measured), and, after one share and
// a target change, the in-app share step. Isolated *.localhost origin with its own database. The scripted OAuth client
// stands in for Claude; Claude's callback is intercepted. Fictional data only.
// usage: node sharing.cjs <before|after> <desktop|phone> <origin> <okafor.state.json | backup.json> <outDir>
const { chromium, devices } = require("playwright");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const [TAG, VP, O, BACKUP, OUT] = process.argv.slice(2);
const CB = "https://claude.ai/api/mcp/auth_callback";
const PRIMARY = "https://stratovell.vercel.app/api/mcp";
const LEGACY = "https://atlas-proposal-engine.vercel.app/api/mcp";
const SHOTS = path.join(OUT, "shots");
fs.mkdirSync(SHOTS, { recursive: true });
const ctxOpts = VP === "phone" ? { ...devices["iPhone 13"] } : { viewport: { width: 1440, height: 900 } };
const R = { tag: TAG, viewport: VP, origin: O, checks: [], measures: {}, errors: [] };
const check = (id, pass, detail) => { R.checks.push({ id, pass, detail }); console.log(`[${TAG}/${VP}] ${pass ? "PASS" : "FAIL"} ${id} ${JSON.stringify(detail ?? {}).slice(0, 300)}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const words = (s) => s.split(/\s+/).filter(Boolean).length;

(async () => {
  const browser = await chromium.launch();
  const fromState = BACKUP.endsWith(".state.json");
  const ctx = await browser.newContext({ ...ctxOpts, ...(fromState ? { storageState: BACKUP } : {}) });
  let landed = "";
  await ctx.route("https://claude.ai/**", (r) => { landed = r.request().url(); return r.fulfill({ status: 200, contentType: "text/html", body: "<p>Claude's callback (intercepted)</p>" }); });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => R.errors.push(String(e.message).slice(0, 300)));
  const go = async (p) => { await page.goto(O + p); await page.waitForLoadState("networkidle").catch(() => {}); await sleep(1000); };
  const shot = (name, full = false) => page.screenshot({ path: path.join(SHOTS, `${TAG}-${VP}-${name}.png`), fullPage: full });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  try {
    // 1. The fictional Okafor engagement: PR 5's journey (statement import, guided discovery) saved as browser storage,
    // or else a fictional backup restored in Settings.
    if (fromState) {
      await go("/engagement/proposal");
      check("fictional Okafor engagement from PR 5's journey", /Okafor/.test(await page.locator("body").innerText()));
    } else {
    await go("/settings");
    await page.locator("[data-testid=backup-file]").setInputFiles(BACKUP);
    await page.locator("[data-testid=backup-preview]").waitFor();
    const other = page.locator("[data-testid=backup-other-client] input[type=checkbox]");
    if (await other.count()) await other.check();
    const firm = page.locator("[data-testid=backup-replace-firm]");
    if (await firm.count()) await firm.check();
    await page.locator("[data-testid=backup-replace]").click();
    await page.locator("[data-testid=backup-message]").waitFor();
    check("fictional Okafor backup restored", /restor/i.test(await page.locator("[data-testid=backup-message]").innerText()));
    }

    // 2. Stratovell AI, How to connect Claude: on this site's own address, then as the Stratovell production address.
    const steps = async (name) => {
      await go("/copilot");
      const d = page.getByTestId("use-in-claude-steps");
      await d.waitFor({ state: "attached" });
      if (!(await d.evaluate((e) => e.open))) await d.locator(":scope > summary").click();
      await sleep(500);
      const dup = page.getByTestId("use-in-claude-duplicates");
      const n = await dup.count();
      if (n) await dup.scrollIntoViewIfNeeded();
      else await d.scrollIntoViewIfNeeded();
      await shot(name);
      return { n, text: n ? (await dup.innerText()).replace(/\s+/g, " ") : "" };
    };
    const local = await steps("connect-local");
    check("connection steps on this site's own address: no two-entries note", local.n === 0, local);
    await page.route("**/api/connector", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ available: true, mcpUrl: PRIMARY, grantHours: 24 }) }));
    const prim = await steps("connect-primary");
    await page.unroute("**/api/connector");
    R.measures.duplicatesNote = prim.text;
    if (TAG === "after") {
      check("as the Stratovell address: the note names both addresses and keeps this one", prim.n === 1 && prim.text.includes(PRIMARY) && prim.text.includes(LEGACY) && prim.text.includes(`Keep the one at ${PRIMARY}`), prim.text.slice(0, 300));
    } else check("before: no two-entries note anywhere", prim.n === 0, prim);
    if (VP === "phone") check("connection steps fit the phone width", await fits());

    // 3. The consent page for the restored engagement, opened by the scripted OAuth client.
    const reg = await page.evaluate(async ([cb]) => (await fetch("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Scripted MCP test client (stands in for Claude; PR 6 acceptance)", redirect_uris: [cb] }) })).json(), [CB]);
    const verifier = crypto.randomBytes(32).toString("base64url");
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    await page.goto(`${O}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: CB, state: crypto.randomBytes(8).toString("hex"), code_challenge: challenge, code_challenge_method: "S256", resource: `${O}/api/mcp` })}`);
    await page.getByTestId("connector-share").waitFor();
    await sleep(800);
    const consent = (await page.getByTestId("connector-preview").innerText()).replace(/\s+/g, " ");
    const from = consent.indexOf("What Claude will receive");
    const to = consent.indexOf("Show the exact data");
    const lists = consent.slice(from, to);
    R.measures.consentWords = words(lists);
    R.measures.consentText = lists;
    check("consent page measured", from >= 0 && to > from, { words: R.measures.consentWords });
    const heads = await page.locator("[data-testid=connector-preview] h3").allInnerTexts();
    R.measures.consentHeadings = heads;
    if (TAG === "after") check("consent page: three lists", ["Shared", "Shared under a label", "Never shared"].every((h) => heads.includes(h)), heads);
    if (VP === "phone") check("consent page fits the phone width", await fits());
    await shot("consent", true);

    // 4. Share, change a target Claude hasn't seen, then the in-app share step.
    const share = page.getByTestId("connector-share");
    if (await share.isDisabled()) {
      check("Share is enabled for the restored engagement", false, (await page.getByTestId("connector-blocked").innerText().catch(() => "")).slice(0, 200));
      throw "blocked";
    }
    await share.click();
    await page.waitForURL((u) => u.href.startsWith(CB), { timeout: 20000 });
    await page.goto(O + "/engagement/proposal");
    // The scripted client exchanges the code, as Claude would; the token is used for nothing else and never printed.
    const tok = await page.evaluate(async (f) => { const r = await (await fetch("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(f).toString() })).json(); return !!r.access_token; }, { grant_type: "authorization_code", code: new URL(landed).searchParams.get("code"), code_verifier: verifier, client_id: reg.client_id, redirect_uri: CB, resource: `${O}/api/mcp` });
    check("shared with the scripted client, which exchanged its code", tok);
    // The restored working proposal has recommendations waiting for approval: approve version 2 as PR 1's run did, so
    // that the next change Claude hasn't seen leads to the share step.
    await go("/engagement/proposal");
    if (!fromState && await page.getByTestId("include-all-eligible").count()) {
      await page.getByTestId("include-all-eligible").first().click(); await sleep(800);
      if (await page.getByTestId("include-all-confirm").count()) { await page.getByTestId("include-all-confirm").click(); await sleep(1200); }
    }
    if (!fromState) {
      await page.getByTestId("approve-version").first().click(); await sleep(1200);
      await page.getByTestId("approve-version-confirm").click(); await sleep(2500);
    }
    await go("/engagement/proposal");
    await page.getByTestId("prepare-edit-targets").click();
    await sleep(800);
    await page.getByLabel("Target weight for Fixed Income, percent").fill("34");
    await page.getByLabel("Target weight for Cash & Equivalents, percent").fill("6");
    await page.getByLabel("Target weight for Cash & Equivalents, percent").blur();
    await sleep(1000);
    await go("/engagement/proposal");
    await page.evaluate(() => { dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); });
    await sleep(3000);
    const next = (await page.getByTestId("next-label").first().innerText().catch(() => "")).replace(/\s+/g, " ");
    R.measures.nextStepAfterChange = next;
    check("after the change, the next step is to share it with Claude", /Share the update/.test(next), next);
    await page.getByTestId("next-go").click();
    await sleep(1000);
    const sc = page.getByTestId("share-control");
    await sc.waitFor({ state: "attached" });
    await sc.scrollIntoViewIfNeeded();
    check("share step shows a change Claude hasn't seen", (await sc.getAttribute("data-state")) === "changed", await sc.getAttribute("data-state"));
    const det = sc.getByTestId("share-preview-details");
    await det.locator(":scope > summary").click();
    await sleep(600);
    const inApp = (await det.innerText()).replace(/\s+/g, " ");
    const times = inApp.split("What Claude will receive").length - 1;
    R.measures.inAppHeadingTimes = times;
    R.measures.inAppWords = words(inApp.slice(0, inApp.indexOf("Show the exact data")));
    if (TAG === "after") check("in-app share step: What Claude will receive once", times === 1, { times });
    else check("before: in-app share step heading count recorded", true, { times });
    if (VP === "phone") check("in-app share step fits the phone width", await fits());
    await det.scrollIntoViewIfNeeded();
    await shot("in-app");
    await det.screenshot({ path: path.join(SHOTS, `${TAG}-${VP}-in-app-preview.png`) });
  } catch (e) {
    if (e !== "blocked") { R.errors.push(String(e?.message ?? e).slice(0, 400)); console.log(`[${TAG}/${VP}] CRASH ${String(e?.message ?? e).slice(0, 400)}`); }
  } finally {
    fs.writeFileSync(path.join(OUT, `sharing-${TAG}-${VP}.json`), JSON.stringify(R, null, 1));
    console.log(`[${TAG}/${VP}] DONE ${R.checks.filter((c) => c.pass).length}/${R.checks.length} passed, errors ${R.errors.length}`);
    await browser.close();
  }
})();
