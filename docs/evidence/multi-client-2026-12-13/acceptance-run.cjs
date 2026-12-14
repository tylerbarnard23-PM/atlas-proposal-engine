// /clients acceptance on an isolated *.localhost origin with fictional households only.
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const OUT = process.argv[2];
const DEVICE = process.argv[3] === "phone" ? "phone" : "desktop";
const P = DEVICE === "phone" ? "p" : "d";
const ORIGIN = "http://proposal.localhost:3979";
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, pass, detail = "") => {
  const d = typeof detail === "string" ? detail : JSON.stringify(detail);
  results.push({ device: DEVICE, name, pass: !!pass, detail: d });
  console.log(`${pass ? "PASS" : "FAIL"}  [${DEVICE}] ${name}${d ? `: ${d}` : ""}`);
};
const shot = (page, name, fullPage = true) => page.screenshot({ path: path.join(OUT, `${P}-${name}.png`), fullPage });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ls = (page, key) => page.evaluate((k) => localStorage.getItem(k), key);
const rowSel = DEVICE === "phone" ? '[data-testid="client-card"]' : '[data-testid="client-row"]';
const rows = (page) => page.locator(`${rowSel}:visible`);
const rowFor = (page, id) => page.locator(`${rowSel}[data-engagement="${id}"]:visible`);
const engId = (url) => new URL(url).searchParams.get("e");
const input = (page, label) => page.locator(`xpath=//*[normalize-space(text())="${label}"]/following::input[1]`).first();

async function newContext(browser) {
  const opts = DEVICE === "phone" ? { ...devices["iPhone 13"], acceptDownloads: true } : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true };
  const ctx = await browser.newContext(opts);
  return ctx;
}
async function newPage(ctx) {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error("PAGEERROR", e.message.slice(0, 300)));
  page.setDefaultTimeout(30_000);
  return page;
}
async function openClients(page) {
  await page.goto(`${ORIGIN}/clients`);
  await page.getByTestId("clients-page").waitFor();
  await wait(400);
}
async function menu(page, id, item) {
  await rowFor(page, id).getByRole("button", { name: /^Actions for/ }).click();
  await page.getByTestId(item).filter({ visible: true }).first().click();
}
async function nameClient(page, id, full, household) {
  await page.goto(`${ORIGIN}/client-profile?e=${id}`);
  await input(page, "Full name").waitFor();
  await input(page, "Full name").fill(full);
  if (household) await input(page, "Household name").fill(household);
  await wait(1200);
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await newContext(browser);
  const page = await newPage(ctx);

  // 1. First visit: the empty clients home.
  await openClients(page);
  check("empty state on first visit", await page.getByTestId("clients-empty").isVisible());
  await shot(page, "01-empty");

  // 2. Three fictional households: one statement-first, two entered manually.
  await page.getByTestId("clients-upload").first().click();
  await page.waitForURL(/\/onboarding\?e=eng_/);
  const B = engId(page.url());
  check("Upload a statement opens onboarding bound to a new engagement", !!B, page.url());
  await shot(page, "02-onboarding-new-client", false);
  await nameClient(page, B, "Tomas Varga (fictional)", "Varga household (fictional)");

  await openClients(page);
  await page.getByTestId("clients-manual").click();
  await page.waitForURL(/\/engagement\/portfolio\/accounts\?e=eng_/);
  const A = engId(page.url());
  await nameClient(page, A, "Ingrid Halvorsen (fictional)", "Halvorsen household (fictional)");

  await openClients(page);
  await page.getByTestId("clients-manual").click();
  await page.waitForURL(/\/engagement\/portfolio\/accounts\?e=eng_/);
  const C = engId(page.url());
  await openClients(page);
  check("three clients listed", (await rows(page).count()) === 3, await rows(page).count());
  check("unnamed client shows its placeholder", (await rowFor(page, C).innerText()).includes("New client (unnamed)"));
  check("named client shows household", (await rowFor(page, A).innerText()).includes("Halvorsen household"));
  check("distinct engagement ids", new Set([A, B, C]).size === 3, [A, B, C]);
  await shot(page, "03-list-three");

  // 3. Search folds case.
  await page.getByTestId("clients-search").fill("VARGA");
  await wait(200);
  check("search finds one client", (await rows(page).count()) === 1 && (await rowFor(page, B).count()) === 1);
  await page.getByTestId("clients-search").fill("");

  // 4. Rename the unnamed client.
  await menu(page, C, "client-rename");
  await page.getByTestId("rename-input").fill("Osei family (fictional)");
  await shot(page, "04-rename", false);
  await page.getByTestId("rename-save").click();
  await wait(300);
  check("rename shows the new name", (await rowFor(page, C).innerText()).includes("Osei family (fictional)"));

  // 5. Archive with Undo, then archive and move back.
  await menu(page, B, "client-archive");
  await page.getByTestId("clients-undo").waitFor();
  await wait(300);
  check("archived client leaves the Active list", (await rowFor(page, B).count()) === 0);
  await shot(page, "05-archived-notice", false);
  await page.getByTestId("clients-undo").click();
  await wait(300);
  check("Undo brings the client back", (await rowFor(page, B).count()) === 1);
  await menu(page, B, "client-archive");
  await wait(300);
  await page.getByTestId("clients-show-archived").click();
  await wait(200);
  check("Archived filter shows only the archived client", (await rows(page).count()) === 1 && (await rowFor(page, B).count()) === 1);
  await menu(page, B, "client-archive"); // "Move back to active"
  await wait(300);
  await page.getByTestId("clients-show-active").click();
  await wait(200);
  check("moved back to active", (await rowFor(page, B).count()) === 1);

  // 6. Two tabs on two clients: each edit stays with its own client.
  const tab2 = await newPage(ctx);
  await page.goto(`${ORIGIN}/client-profile?e=${A}`);
  await tab2.goto(`${ORIGIN}/client-profile?e=${B}`);
  await input(page, "Preferred name").waitFor();
  await input(tab2, "Preferred name").waitFor();
  await input(page, "Preferred name").fill("Ingrid-tab1");
  await input(tab2, "Preferred name").fill("Tomas-tab2");
  await wait(1500);
  const sA = await ls(page, `stratovell-engagement:${A}`);
  const sB = await ls(page, `stratovell-engagement:${B}`);
  check("tab 1 edit saved to client A only", sA.includes("Ingrid-tab1") && !sA.includes("Tomas"), "");
  check("tab 2 edit saved to client B only", sB.includes("Tomas-tab2") && !sB.includes("Ingrid"), "");
  await page.goto(`${ORIGIN}/client-profile`);
  await tab2.goto(`${ORIGIN}/client-profile`);
  await input(page, "Full name").waitFor();
  await input(tab2, "Full name").waitFor();
  await wait(500);
  check("tab 1 stays on client A without ?e=", (await input(page, "Full name").inputValue()).startsWith("Ingrid"), await input(page, "Full name").inputValue());
  check("tab 2 stays on client B without ?e=", (await input(tab2, "Full name").inputValue()).startsWith("Tomas"), await input(tab2, "Full name").inputValue());
  await shot(tab2, "06-tab2-client-b", false);
  await tab2.close();

  // 7. Backup of A, then change A, then restore the backup over A (replace).
  await openClients(page);
  const [dl] = await Promise.all([page.waitForEvent("download"), menu(page, A, "client-backup")]);
  const backupPath = path.join(OUT, `${P}-backup-halvorsen.json`);
  await dl.saveAs(backupPath);
  check("backup download contains client A", fs.readFileSync(backupPath, "utf8").includes("Ingrid Halvorsen"));
  await nameClient(page, A, "Ingrid Halvorsen CHANGED (fictional)");
  await openClients(page);
  await page.getByTestId("clients-restore-file").setInputFiles(backupPath);
  await page.getByTestId("restore-dialog").waitFor();
  const kind = await page.getByTestId("restore-destination").getAttribute("data-kind");
  check("restoring A's backup offers to replace A", kind === "replace", kind);
  await shot(page, "07-restore-replace", false);
  await page.getByTestId("restore-confirm").click();
  await wait(800);
  const restoredA = await ls(page, `stratovell-engagement:${A}`);
  check("replace restored A's saved state", restoredA.includes("Ingrid Halvorsen (fictional)") && !restoredA.includes("CHANGED"));

  // 8. Delete A while it is shared with Claude (share listing stubbed for this browser; the server's share API is covered by tests).
  const clientIdA = JSON.parse(restoredA).state.client.id;
  let shared = true;
  let revoked = 0;
  await page.evaluate(() => localStorage.setItem("stratovell-connector-owner", "A".repeat(43)));
  await page.route(`${ORIGIN}/api/connector`, async (route) => {
    const req = route.request();
    if (req.method() === "GET") return route.fulfill({ json: { available: true, mcpUrl: `${ORIGIN}/api/mcp`, grantHours: 72 } });
    const body = JSON.parse(req.postData() || "{}");
    if (body.action === "list") {
      const now = Date.now();
      const share = { id: "grant_fictional_1", clientName: "Ingrid Halvorsen (fictional)", claude: true, engagement: { clientId: clientIdA }, createdAt: new Date(now - 3600e3).toISOString(), expiresAt: new Date(now + 3600e3).toISOString(), hasDraft: false, revision: 1, revisionMode: "tracked", sharedAt: new Date(now - 3600e3).toISOString(), contentHash: null, retrieved: null, decision: null, draftProvenance: null, timeline: [] };
      return route.fulfill({ json: { shares: shared ? [share] : [] } });
    }
    if (body.action === "revoke") {
      revoked++;
      shared = false;
      return route.fulfill({ json: { stopped: true } });
    }
    return route.fulfill({ status: 400, json: {} });
  });
  await openClients(page);
  await wait(600);
  check("shared client is tagged Shared with Claude", (await rowFor(page, A).getByTestId("client-shared").count()) === 1);
  await menu(page, A, "client-delete");
  await page.getByTestId("delete-dialog").waitFor();
  await page.getByTestId("delete-confirm").fill("Halvorsen household (fictional)");
  await wait(200);
  check("delete is blocked while the client is shared", await page.getByTestId("delete-confirm-button").isDisabled());
  check("blocker names the share", (await page.getByTestId("delete-shares").innerText()).length > 0);
  await shot(page, "08-delete-blocked-shared", false);
  await page.getByTestId("delete-stop-sharing").click();
  await wait(800);
  check("Stop sharing revoked the share", revoked === 1, revoked);
  check("delete enabled after stopping and typing the name", await page.getByTestId("delete-confirm-button").isEnabled());
  check("Download a backup first is on by default", await page.getByTestId("delete-backup-first").isChecked());
  await shot(page, "09-delete-ready", false);

  // An old tab on A stays open through the delete.
  const stale = await newPage(ctx);
  await stale.goto(`${ORIGIN}/client-profile?e=${A}`);
  await input(stale, "Preferred name").waitFor();
  const [dl2] = await Promise.all([page.waitForEvent("download"), page.getByTestId("delete-confirm-button").click()]);
  await dl2.saveAs(path.join(OUT, `${P}-backup-before-delete.json`));
  await wait(800);
  check("deleted client leaves the list", (await rowFor(page, A).count()) === 0);
  const marker = await ls(page, `stratovell-engagement:${A}`);
  check("deleted workspace is a deleted marker", !!marker && JSON.parse(marker).version === 1000000, marker?.slice(0, 80));
  await input(stale, "Preferred name").fill("written by an old tab");
  await wait(1500);
  const after = await ls(page, `stratovell-engagement:${A}`);
  check("old tab's edit does not recreate the deleted client", !!after && JSON.parse(after).version === 1000000 && !after.includes("written by an old tab"));
  await shot(stale, "10-old-tab-after-delete", false);
  await stale.close();

  // 9. Restore the deleted client's backup as a new client.
  await openClients(page);
  await page.getByTestId("clients-restore-file").setInputFiles(backupPath);
  await page.getByTestId("restore-dialog").waitFor();
  const kind2 = await page.getByTestId("restore-destination").getAttribute("data-kind");
  check("restoring a deleted client's backup makes a new client", kind2 === "new", kind2);
  await shot(page, "11-restore-new", false);
  await page.getByTestId("restore-confirm").click();
  await wait(1000);
  await openClients(page);
  const ids = await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-engagement")));
  check("restored client gets a new engagement", ids.length === 3 && !ids.includes(A), ids);
  check("restored client is listed by name", (await page.getByTestId("clients-list").innerText()).includes("Halvorsen household"));
  await shot(page, "12-list-after-restore");

  // 10. Legacy single workspace is adopted as client #1 in a fresh browser.
  const legacyText = restoredA;
  const ctx2 = await newContext(browser);
  await ctx2.addInitScript((t) => {
    if (!localStorage.getItem("stratovell-engagements")) localStorage.setItem("atlas-proposal-engine", t);
  }, legacyText);
  const p2 = await newPage(ctx2);
  await openClients(p2);
  const reg = JSON.parse((await ls(p2, "stratovell-engagements")) || "null");
  check("legacy workspace adopted as engagement #1", reg?.entries?.some((e) => e.id === "eng_0000000000000001" && e.key === "atlas-proposal-engine"), reg?.entries?.map((e) => e.id));
  check("adopted client listed", (await rows(p2).count()) === 1 && (await p2.getByTestId("clients-list").innerText()).includes("Halvorsen"));
  check("legacy key still holds the workspace", (await ls(p2, "atlas-proposal-engine")) === legacyText);
  await shot(p2, "13-legacy-adopted");
  await ctx2.close();

  // 11. Owner, 14 Dec: engagement #1 keeps one client too. A single-workspace advisor (Lindqvist, fictional) can't
  // replace their client with another client's backup from Settings; the preview points to the clients list.
  const other = JSON.parse(legacyText);
  other.state.client = { ...other.state.client, id: "cli_lindqvist_fictional", fullName: "Lindqvist (fictional)", householdName: "Lindqvist household" };
  const otherText = JSON.stringify(other);
  const ctx3 = await newContext(browser);
  await ctx3.addInitScript((t) => {
    if (!localStorage.getItem("stratovell-engagements")) localStorage.setItem("atlas-proposal-engine", t);
  }, otherText);
  const p3 = await newPage(ctx3);
  await openClients(p3);
  await p3.goto(`${ORIGIN}/settings`);
  await p3.getByTestId("backup-panel").waitFor();
  await p3.getByTestId("backup-file").setInputFiles(backupPath);
  await p3.getByTestId("backup-preview").waitFor();
  await p3.getByTestId("backup-other-client").waitFor();
  check("engagement #1: another client's backup is refused at preview", await p3.getByTestId("backup-replace").isDisabled());
  await p3.getByTestId("backup-other-client").scrollIntoViewIfNeeded();
  await shot(p3, "14-legacy-other-client-refused", false);
  const kept = await ls(p3, "atlas-proposal-engine");
  check("engagement #1 keeps its own client", kept === otherText);
  const reg3 = JSON.parse((await ls(p3, "stratovell-engagements")) || "null");
  check("engagement #1's entry keeps its client", reg3?.entries?.find((e) => e.id === "eng_0000000000000001")?.clientId === "cli_lindqvist_fictional");
  await ctx3.close();

  fs.writeFileSync(path.join(OUT, `${P}-results.json`), JSON.stringify(results, null, 2));
  await browser.close();
  const failed = results.filter((r) => !r.pass).length;
  console.log(`${DEVICE}: ${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("SCRIPT ERROR", e);
  process.exit(2);
});
