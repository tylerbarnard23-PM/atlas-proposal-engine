// Discovery guidance, Codex review of a2b2028: historical approvals are preserved.
// A workspace saved on released main (d979b4c) by the launch walk, with the fictional Okafor household's version 1
// approved and issued (SAVE_STATE in launch.cjs), is opened on this branch's build. Version 1 must still read as issued
// with the same fingerprint, the questionnaire must open on the saved answers (the risk level and its rationale), and
// nothing the advisor approved or answered may change in browser storage.
// Usage: SAVED=<main-issued.json> node approvals.cjs <outDir> <desktop|mobile>
const fs = require("fs");
const { chromium, devices } = require("playwright");
const L = require("../proposal-stage-2026-12-13/lib.cjs");
const K = require("./okafor.cjs");

const [OUT, DEVICE = "desktop"] = process.argv.slice(2);
const P = DEVICE === "mobile" ? "m" : "d";
const { note, check, shot, save } = L.recorder(OUT, DEVICE, `${P}-approvals`);
const O = L.O;
const saved = JSON.parse(fs.readFileSync(process.env.SAVED, "utf8"));
const before = Object.fromEntries(saved.state.origins.find((o) => o.origin === O).localStorage.map((i) => [i.name, i.value]));
const KEY = `stratovell-engagement:${before["stratovell-last-engagement"]}`;
const parse = (v) => { try { return JSON.parse(v); } catch { return v; } };

/** Every path where two values differ, as "a.b.0.c". */
function diff(a, b, path = "", out = []) {
  if (Object.is(a, b)) return out;
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], path ? `${path}.${k}` : k, out);
    return out;
  }
  out.push(path || "(root)");
  return out;
}

(async () => {
  const browser = await chromium.launch();
  const opts = DEVICE === "mobile" ? { ...devices["iPhone 13"] } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
  const ctx = await browser.newContext({ ...opts, storageState: saved.state });
  await ctx.route("https://claude.ai/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<p>Claude (intercepted in this test)</p>" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  const errors = [];
  page.on("pageerror", (e) => { errors.push(String(e).split("\n")[0]); note("PAGEERROR", e.message.slice(0, 300)); });
  const pill = () => page.getByTestId("readiness-pill").innerText();
  note("saved on released main", { fingerprint: saved.fingerprint, engagement: KEY });

  await page.goto(`${O}/engagement/deliver`, { waitUntil: "networkidle" });
  await page.getByTestId("version-1").waitFor();
  const fp = await page.getByTestId("version-1").locator(".font-mono").innerText();
  await shot(page, "01-version-1-issued");
  check("A1. Deliver: version 1 approved on released main still reads as issued, same fingerprint", /Version 1 issued/.test(await pill()) && fp === saved.fingerprint, { pill: await pill(), fp });

  await page.goto(`${O}/engagement/client/goals`, { waitUntil: "networkidle" });
  // Complete sections open collapsed in the approved design; open the risk section the way an advisor would.
  const risk = await K.reveal(page, "riskAssessment");
  await risk.scrollIntoViewIfNeeded();
  const level = await risk.locator('button[aria-pressed="true"]').evaluateAll((bs) => bs.map((b) => b.textContent.trim()));
  const ta = page.locator("#dq-riskAssessment-rationale");
  const rationale = { disabled: await ta.isDisabled(), value: await ta.inputValue() };
  const storedRisk = parse(before[KEY]).state.client.discovery.riskAssessment;
  await shot(page, "02-goals-saved-risk");
  check("A2. Goals: the saved risk level and rationale open as recorded, rationale editable", level.includes("Moderate") && !rationale.disabled && rationale.value === storedRisk.rationale && rationale.value.length > 0, { level, rationale });
  const outstanding = await page.locator("#discovery-outstanding").count();
  note("outstanding list present", outstanding);

  // Leave the questionnaire through the guided view and back to Deliver, so every page this change touches has rendered.
  await page.goto(`${O}/engagement/client/goals?q=riskAssessment`, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  await page.goto(`${O}/engagement/deliver`, { waitUntil: "networkidle" });
  await page.getByTestId("version-1").waitFor();
  const fp2 = await page.getByTestId("version-1").locator(".font-mono").innerText();
  check("A3. after opening the questionnaire: version 1 still issued with the same fingerprint", /Version 1 issued/.test(await pill()) && fp2 === saved.fingerprint, { pill: await pill(), fp2 });

  const after = Object.fromEntries(await page.evaluate(() => Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])));
  const changed = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const d = diff(parse(before[k]), parse(after[k]));
    if (d.length) changed[k] = d;
  }
  note("browser storage paths that differ from the saved workspace", changed);
  const b = parse(before[KEY]).state;
  const a = parse(after[KEY]).state;
  const same = (x, y) => diff(x, y).length === 0;
  check("A4. version 1 snapshot (approval, approver, fingerprint, frozen inputs) unchanged in storage", same(b.snapshots, a.snapshots) && same(b.pdfHistory, a.pdfHistory), diff(b.snapshots, a.snapshots).slice(0, 10));
  check("A5. approved recommendations, proposal and discovery answers unchanged in storage", same(b.recommendations, a.recommendations) && same(b.proposal, a.proposal) && same(b.client.discovery, a.client.discovery), [...diff(b.recommendations, a.recommendations), ...diff(b.proposal, a.proposal), ...diff(b.client.discovery, a.client.discovery)].slice(0, 10));
  check("A6. no page errors", errors.length === 0, errors);
  fs.writeFileSync(`${OUT}/${P}-approvals-storage-diff.json`, JSON.stringify(changed, null, 2));
  await save();
  await browser.close();
  process.exit(0);
})().catch(async (e) => { note("ERROR", String(e)); await save(); process.exit(2); });
