// Release rehearsal: the advisor's browser data across release, rollback and roll forward. One browser profile on one
// isolated origin, while the server behind it swaps between the RELEASED build (main at 507048f) and the RELEASE build.
// Fictional households only; no Claude call. Usage: node rollback-browser.cjs <phase> <outDir> <profileDir>
//   released-1  the released build: the advisor's existing workspace (store version 11)
//   release-1   the release build: adoption as engagement #1, an edit (saved as version 13), a second client
//   released-2  rollback to the released build: what the advisor sees, and that nothing saved is overwritten
//   release-2   roll forward: both clients and the edit are back
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const [PHASE, OUT, PROFILE] = process.argv.slice(2);
const ORIGIN = "http://rollback.localhost:3990";
fs.mkdirSync(OUT, { recursive: true });
const RESULTS = path.join(OUT, "rollback-results.json");
const results = fs.existsSync(RESULTS) ? JSON.parse(fs.readFileSync(RESULTS, "utf8")) : [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push({ phase: PHASE, name, pass: !!pass, detail: d.slice(0, 400) });
  console.log(`${pass ? "PASS" : "FAIL"}  [${PHASE}] ${name}${d ? `: ${d.slice(0, 300)}` : ""}`);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const input = (page, label) => page.locator(`xpath=//*[normalize-space(text())="${label}"]/following::input[1]`).first();
const dumpFile = (p) => path.join(PROFILE, `storage-${p}.json`);
const storage = (page) => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)])));
const versionOf = (text) => (text ? JSON.parse(text).version : null);
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `rollback-${name}.png`), fullPage: false });
const ENG1 = "eng_0000000000000001";

(async () => {
  const ctx = await chromium.launchPersistentContext(path.join(PROFILE, "chromium"), { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 });
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  page.setDefaultTimeout(30_000);
  page.on("pageerror", (e) => console.error("PAGEERROR", e.message.slice(0, 200)));

  if (PHASE === "released-1") {
    await page.goto(`${ORIGIN}/client-profile`);
    await input(page, "Full name").waitFor();
    await input(page, "Full name").fill("Rollback Rehearsal Client (fictional)");
    await input(page, "Household name").fill("Rollback household (fictional)");
    await wait(1500);
    const s = await storage(page);
    check("the released build saves the workspace under atlas-proposal-engine at store version 11", versionOf(s["atlas-proposal-engine"]) === 11 && s["atlas-proposal-engine"].includes("Rollback Rehearsal Client (fictional)"), { version: versionOf(s["atlas-proposal-engine"]), keys: Object.keys(s) });
    fs.writeFileSync(dumpFile(PHASE), JSON.stringify(s));
    await shot(page, "1-released-profile");
  }

  if (PHASE === "release-1") {
    const before = JSON.parse(fs.readFileSync(dumpFile("released-1"), "utf8"));
    await page.goto(`${ORIGIN}/clients`);
    await page.getByTestId("clients-page").waitFor();
    await wait(800);
    let s = await storage(page);
    const reg = JSON.parse(s["stratovell-engagements"] ?? "null");
    check("the release adopts the existing workspace as engagement #1 under the same key", reg?.entries?.some((e) => e.id === ENG1 && e.key === "atlas-proposal-engine"), reg?.entries);
    check("adoption alone leaves the saved workspace byte-identical", s["atlas-proposal-engine"] === before["atlas-proposal-engine"], { version: versionOf(s["atlas-proposal-engine"]) });
    await shot(page, "2-release-clients-adopted");
    // An edit in engagement #1: saved by the release, so the workspace becomes store version 13.
    await page.goto(`${ORIGIN}/client-profile?e=${ENG1}`);
    await input(page, "Household name").waitFor();
    await input(page, "Household name").fill("Rollback household (fictional, edited after release)");
    await wait(1500);
    // A second client, created only in the release.
    await page.goto(`${ORIGIN}/clients`);
    await page.getByTestId("clients-page").waitFor();
    await page.getByTestId("clients-manual").click();
    await page.waitForURL(/\/engagement\/portfolio\/accounts\?e=eng_/);
    const second = new URL(page.url()).searchParams.get("e");
    await page.goto(`${ORIGIN}/client-profile?e=${second}`);
    await input(page, "Full name").waitFor();
    await input(page, "Full name").fill("Second Rehearsal Client (fictional)");
    await wait(1500);
    s = await storage(page);
    const secondKey = Object.keys(s).find((k) => k.startsWith("stratovell-engagement:") && (s[k] ?? "").includes("Second Rehearsal Client (fictional)"));
    check("the edit to engagement #1 is saved by the release at store version 13", versionOf(s["atlas-proposal-engine"]) === 13 && s["atlas-proposal-engine"].includes("edited after release"), { version: versionOf(s["atlas-proposal-engine"]) });
    check("the second client is saved under its own engagement key", !!secondKey, Object.keys(s));
    fs.writeFileSync(dumpFile(PHASE), JSON.stringify({ storage: s, second, secondKey }));
  }

  if (PHASE === "released-2") {
    const { storage: before } = JSON.parse(fs.readFileSync(dumpFile("release-1"), "utf8"));
    await page.goto(`${ORIGIN}/client-profile`);
    await input(page, "Full name").waitFor();
    await wait(1200);
    const body = await page.locator("body").innerText();
    const notice = /newer version of Stratovell/i.exec(body);
    check("the released build says a newer version saved this workspace and asks for a reload", !!notice, body.match(/[^\n]*newer version[^\n]*/i)?.[0] ?? "no notice");
    await shot(page, "3-rollback-notice");
    // The advisor tries to keep working in the released build.
    await input(page, "Household name").fill("Edited in the released build after the rollback");
    await wait(1500);
    const after = await storage(page);
    check("nothing the release saved is overwritten by the released build", JSON.stringify(after) === JSON.stringify(before), Object.keys(after).filter((k) => after[k] !== before[k]));
    await shot(page, "4-rollback-after-edit");
    fs.writeFileSync(dumpFile(PHASE), JSON.stringify(after));
  }

  if (PHASE === "release-2") {
    const { storage: before, second } = JSON.parse(fs.readFileSync(dumpFile("release-1"), "utf8"));
    await page.goto(`${ORIGIN}/clients`);
    await page.getByTestId("clients-page").waitFor();
    await wait(800);
    const body = await page.locator("body").innerText();
    check("roll forward: both clients are listed", body.includes("Rollback") && body.includes("Second Rehearsal Client (fictional)"), body.slice(0, 300));
    await shot(page, "5-roll-forward-clients");
    await page.goto(`${ORIGIN}/client-profile?e=${ENG1}`);
    await input(page, "Household name").waitFor();
    await wait(800);
    check("roll forward: engagement #1 shows the edit made after the release", (await input(page, "Household name").inputValue()).includes("edited after release"));
    await page.goto(`${ORIGIN}/client-profile?e=${second}`);
    await input(page, "Full name").waitFor();
    await wait(800);
    check("roll forward: the second client opens with its data", (await input(page, "Full name").inputValue()) === "Second Rehearsal Client (fictional)");
    const after = await storage(page);
    check("roll forward: engagement #1's saved workspace is the one the release saved", after["atlas-proposal-engine"] === before["atlas-proposal-engine"]);
  }

  fs.writeFileSync(RESULTS, JSON.stringify(results, null, 2));
  await ctx.close();
  const failed = results.filter((r) => r.phase === PHASE && !r.pass).length;
  console.log(`RESULT ${PHASE} ${failed ? `${failed} FAILED` : "ALL PASS"}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
