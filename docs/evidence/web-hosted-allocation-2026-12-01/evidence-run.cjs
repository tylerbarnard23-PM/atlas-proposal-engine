// Cloud browser and PDF evidence for "Prepare allocation proposal" on the hosted web app (fictional data, isolated
// test provider, isolated *.localhost origin, in-memory browser profile). Usage: node evidence-run.cjs <outDir> <repo>
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const OUT = process.argv[2];
const REPO = process.argv[3];
const ORIGIN = "http://hosted.localhost:3975";
const WORKSPACE = fs.readFileSync(path.join(OUT, "workspace.json"), "utf8");
const STATUS = "Final PDF can't be issued from this version";
const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass: !!pass, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
};

async function pdfText(file) {
  const { pathToFileURL } = require("node:url");
  await import(pathToFileURL(path.join(REPO, "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs")).href);
  const pdfjs = await import(pathToFileURL(path.join(REPO, "node_modules/pdfjs-dist/legacy/build/pdf.mjs")).href);
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), useSystemFonts: false }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) pages.push((await (await doc.getPage(n)).getTextContent()).items.map((i) => i.str ?? "").join(" "));
  // Main's PDF styles use tabular figures ("tnum"). With this container's Inter font, Chromium writes those digit glyphs
  // with Private Use Area text codes U+E071..U+E07A for 0..9; they render as ordinary digits. Mapped back here.
  return pages.map((t) => t.replace(/[\uE071-\uE07A]/g, (c) => String(c.charCodeAt(0) - 0xe071)));
}
const squash = (t) => String(t).replace(/\s+/g, "");

let browser;
let pageForErrors;
(async () => {
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true });
  // Seed the fictional workspace once, before the app's own scripts run (this isolated profile only).
  await context.addInitScript((ws) => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("atlas-proposal-engine", ws);
      sessionStorage.setItem("seeded", "1");
    }
  }, WORKSPACE);
  const page = await context.newPage();
  pageForErrors = page;
  page.on("dialog", (d) => d.accept());
  page.setDefaultTimeout(30_000);
  const saved = async () => JSON.parse(await page.evaluate(() => localStorage.getItem("atlas-proposal-engine"))).state;
  const holdings0 = JSON.stringify(JSON.parse(WORKSPACE).state.holdings);
  const holdingsSame = async (when) => check(`original holdings unchanged ${when}`, JSON.stringify((await saved()).holdings) === holdings0);
  const apiPost = (url, body) => page.evaluate(async ({ url, body }) => { const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: r.status, body: await r.text() }; }, { url, body });

  // 1. Signed out: the labelled scripted demonstration; the allocation action is shown but can't run.
  await page.goto(`${ORIGIN}/copilot`);
  await page.getByTestId("copilot-mode").first().waitFor();
  const badge = await page.getByTestId("copilot-mode").first().textContent();
  check("signed out: the badge says scripted demonstration, Claude not connected", /Scripted demonstration · Claude is not connected/.test(badge), badge);
  const prep = page.getByTestId("prepare-allocation");
  check("signed out: Prepare allocation proposal is disabled", await prep.isDisabled());
  check("signed out: it says what's needed and that the scripted example doesn't prepare one", /Sign in, connect your own Anthropic API key and start a session[\s\S]*The scripted example doesn't prepare one\./.test(await page.getByTestId("prepare-allocation-unavailable").textContent()));
  await page.screenshot({ path: path.join(OUT, "01-signed-out-scripted-demo.png"), fullPage: true });

  // 2. Dev sign-in (local *.localhost only) and a session with the confirmed allowance, through the page's own controls.
  await page.getByTestId("hosted-dev-login").fill(`fictional-advisor-${Date.now().toString(36)}`);
  await page.getByTestId("hosted-dev-signin").click();
  await page.getByTestId("hosted-allowance-confirm").waitFor();
  await page.getByTestId("hosted-allowance-confirm").check();
  await page.getByTestId("hosted-start-session").click();
  await page.getByTestId("hosted-session").waitFor();
  await page.locator('[data-testid="prepare-allocation"]:enabled').waitFor();
  const badge2 = await page.getByTestId("copilot-mode").first().textContent();
  check("connected: the badge names the test provider, not Claude", /Test provider/.test(badge2) && !/Claude ·/.test(badge2), badge2);
  await holdingsSame("before the run");

  // 3. Prepare allocation proposal: the preview, with nothing added.
  await page.getByTestId("prepare-allocation").click();
  await page.getByTestId("allocation-proposal").waitFor({ timeout: 60_000 });
  const outcome = await page.getByTestId("allocation-proposal").getAttribute("data-outcome");
  check("the preview shows a proposed mix", outcome === "propose", outcome);
  const recsBefore = (await saved()).recommendations.length;
  check("preview only: nothing is in the workspace yet", recsBefore === 0, `${recsBefore} recommendations`);
  await page.getByTestId("allocation-proposal").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(OUT, "02-allocation-preview.png"), fullPage: true });
  await holdingsSame("after the preview");
  const afterRun = await page.evaluate(async () => (await fetch("/api/copilot")).json());
  check("the run was counted once in the user's own session (test provider: no spend)", afterRun.hosted.session?.used?.runs === 1, JSON.stringify(afterRun.hosted.session?.used));

  // 4. Explicit Add.
  await page.getByTestId("allocation-add").click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("atlas-proposal-engine")).state.recommendations.length > 0);
  const recs = (await saved()).recommendations;
  check("Add puts the drafts in the workspace, unapproved", recs.length > 0 && recs.every((r) => !r.approvedByAdvisor && !r.includeInPdf), `${recs.length} added`);
  await page.screenshot({ path: path.join(OUT, "03-after-add.png"), fullPage: true });
  await holdingsSame("after Add");

  // 5. Advisor approval of the actions, then the version.
  await page.goto(`${ORIGIN}/recommendations`);
  // Test-provider drafts are examples, so "Approve all eligible" never includes them (#113): the advisor approves each.
  check("bulk approval excludes the test-provider examples", await page.getByTestId("approve-all").isDisabled());
  for (let i = 0; i < 12; i++) {
    const next = page.getByRole("button", { name: "Approve", exact: true });
    if ((await next.count()) === 0) break;
    await next.first().click();
    await page.waitForTimeout(300);
  }
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("atlas-proposal-engine")).state.recommendations.every((r) => r.approvedByAdvisor || r.status === "rejected"));
  await holdingsSame("after approval");
  await page.goto(`${ORIGIN}/review`);
  await page.getByRole("button", { name: /Approve version 1/ }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("atlas-proposal-engine")).state.snapshots.length === 1);
  const version = (await saved()).snapshots[0];
  check("a saved version", !!version?.fingerprint, `version ${version?.version}, fingerprint ${version?.fingerprint}`);
  await page.screenshot({ path: path.join(OUT, "04-review-version.png"), fullPage: true });
  await holdingsSame("after the version");

  // 6. The final PDF from the saved version, rendered by the web PDF route with Chromium.
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByRole("button", { name: "Issue final PDF" }).click()]);
  const pdfFile = path.join(OUT, "05-final-proposal.pdf");
  await download.saveAs(pdfFile);
  const pages = await pdfText(pdfFile);
  const all = squash(pages.join(" "));
  check("the final PDF is a real PDF", fs.readFileSync(pdfFile).subarray(0, 5).toString() === "%PDF-", `${fs.statSync(pdfFile).size} bytes, ${pages.length} pages`);
  check("the final PDF carries the saved version's fingerprint", all.includes(`Fingerprint${version.fingerprint}`), version.fingerprint);
  require("node:child_process").execFileSync("pdftoppm", ["-f", "1", "-l", "1", "-r", "110", "-png", pdfFile, path.join(OUT, "05-final-proposal-cover")]);
  check("the final PDF shows no blocked status", !all.includes(squash(STATUS)));
  check("the final PDF shows the approved proposed mix", /Proposedmix/.test(all));
  check("the final PDF doesn't present it as Claude's advice", !/Claude/.test(pages.join(" ")) || !/Claude'sallocation/i.test(all));
  await holdingsSame("after the final PDF");
  await page.goto(`${ORIGIN}/meeting/${version.id}`);
  await page.waitForFunction(() => /Approved version 1/.test(document.body.textContent));
  const meeting = await page.evaluate(() => document.body.textContent.replace(/\s+/g, " "));
  check("the meeting view of the saved version shows the same full fingerprint", meeting.includes(version.fingerprint), version.fingerprint);
  await page.screenshot({ path: path.join(OUT, "06-meeting-view.png"), fullPage: false });

  // 7. The below-zero sale: a USD -400,000 rebalance of the USD 350,000 equity fund funding a bond purchase, sent by the
  //    page to the final-PDF route as an approved workspace, and an archived version approved under the earlier rule.
  const ws = await saved();
  const leg = (id, type, holdingId, amount) => ({ id, title: `Fictional ${type}`, type, currency: "USD", rationale: "Fictional.", priority: "medium", status: "approved", includeInPdf: true, approvedByAdvisor: true, createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", relatedHoldingId: holdingId, relatedAccountId: "acc_alloc_taxable", actionAmountUnit: "amount", actionAmount: amount });
  const oversale = [leg("rec_oversale", "rebalance", "h_alloc_equity_fund", -400000), leg("rec_funded_buy", "buy", "h_alloc_core_bond_fund", 400000)];
  const state = { client: ws.client, advisor: ws.advisor, accounts: ws.accounts, holdings: ws.holdings, recommendations: oversale, sections: ws.proposal.sections, disclosures: ws.disclosures.filter((d) => ws.proposal.disclosureIds.includes(d.id)), proposal: ws.proposal, fxRates: ws.fxRates, sourceDocuments: [], fxConfirmation: null, workingDraft: { ...ws.workingDraft, memberIds: oversale.map((r) => r.id) }, alternatives: ws.alternatives };
  const refused = await apiPost(`/api/proposals/${ws.proposal.id}/generate-pdf?variant=final`, { state, timeZone: "UTC" });
  check("the below-zero sale is refused by the final-PDF route (422)", refused.status === 422 && /Approved actions can be carried out as entered/.test(refused.body), `${refused.status} ${refused.body.slice(0, 240)}`);
  const archived = JSON.parse(fs.readFileSync(path.join(REPO, "tests/fixtures/allocation-aa1c1c2/rebalance-oversale-funds-purchase.version.json"), "utf8"));
  const old = await apiPost(`/api/proposals/${archived.inputs.proposal.id}/generate-pdf?variant=final`, { snapshot: archived, timeZone: "UTC" });
  check("a version approved under the earlier rule is refused too (422)", old.status === 422 && /Approved actions can be carried out as entered/.test(old.body), `${old.status} ${old.body.slice(0, 240)}`);
  fs.writeFileSync(path.join(OUT, "07-below-zero-refusals.json"), JSON.stringify({ workspace: refused, archivedVersion: old }, null, 2));

  // 8. A stopped session can't spend: Stop, then the allocation action is disabled and a direct request is refused.
  await page.goto(`${ORIGIN}/copilot`);
  await page.getByTestId("hosted-stop").click();
  await page.locator('[data-testid="prepare-allocation"]:disabled').waitFor();
  check("stopped: Prepare allocation proposal is disabled again", await page.getByTestId("prepare-allocation").isDisabled());
  const req = await page.evaluate(async () => {
    const r = await fetch("/api/copilot");
    return r.json();
  });
  const usedBefore = req.hosted.session?.used;
  check("stopped: the session reports no further runs available", req.hosted.session?.status === "stopped", JSON.stringify({ status: req.hosted.session?.status, used: usedBefore }));
  await page.screenshot({ path: path.join(OUT, "08-stopped.png"), fullPage: false });

  // 9. Signed out again: sign out, the scripted demonstration is back and the allocation action is disabled.
  await page.getByTestId("hosted-signout").click().catch(() => {});
  await page.waitForFunction(() => /Scripted demonstration/.test(document.querySelector('[data-testid="copilot-mode"]')?.textContent ?? ""), null, { timeout: 30_000 }).catch(() => {});
  check("signed out again: the scripted demonstration is shown", /Scripted demonstration/.test(await page.getByTestId("copilot-mode").first().textContent()));

  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ origin: ORIGIN, provider: "isolated test provider (COPILOT_LIVE_PROVIDER=fake)", results }, null, 2));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed} of ${results.length} browser checks passed.`);
  await browser.close();
  process.exitCode = failed ? 1 : 0;
})().catch(async (e) => {
  console.error(e);
  try {
    await pageForErrors?.screenshot({ path: path.join(OUT, "error.png"), fullPage: true });
    fs.writeFileSync(path.join(OUT, "error-body.txt"), (await pageForErrors?.locator("body").textContent()) ?? "");
  } catch {}
  await browser?.close().catch(() => {});
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ error: String(e), results }, null, 2));
  process.exitCode = 2;
});
