// Task 9 (docs/roadmap/REDESIGN_CLEANUP.md): the screen review and the cleanup's browser checks. The fictional Okafor
// household on an isolated *.localhost origin with its own database; the labelled MCP test client stands in for Claude
// (no model, no real Claude call). Every stage and section is captured at two states: after the portfolio review (no
// proposal yet) and after version 1 is issued with further work underway.
// Usage: node run.cjs <outDir> <desktop|mobile>
const { chromium, devices } = require("playwright");
const L = require("../proposal-stage-2026-12-13/lib.cjs");

const [OUT, DEVICE = "desktop"] = process.argv.slice(2);
const P = DEVICE === "mobile" ? "m" : "d";
const { note, check, shot, save } = L.recorder(OUT, DEVICE, P);
const O = L.O;
const LEGACY = ["/client-objectives", "/client-profile", "/accounts-assets", "/import-center", "/statement-workbench", "/copilot", "/allocation-desk", "/review", "/pdf-preview", "/proposal-builder", "/recommendations", "/insights", "/use-in-claude"];
const SCREENS = [
  ["home", "/dashboard"],
  ["client-goals", "/engagement/client/goals"],
  ["client-profile", "/engagement/client/profile"],
  ["portfolio-accounts", "/engagement/portfolio/accounts"],
  ["portfolio-statements", "/engagement/portfolio/statements"],
  ["portfolio-workbench", "/engagement/portfolio/workbench"],
  ["proposal", "/engagement/proposal"],
  ["proposal-allocation", "/engagement/proposal/allocation"],
  ["deliver-review", "/engagement/deliver/review"],
  ["deliver-documents", "/engagement/deliver/documents"],
  ["deliver-contents", "/engagement/deliver/contents"],
];

(async () => {
  const browser = await chromium.launch();
  const { page } = await L.newPage(browser, devices, DEVICE, note);
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
  const text = (id) => page.getByTestId(id).first().innerText().catch(() => "");
  const step = async (name, fn) => {
    try {
      await fn();
    } catch (e) {
      check(name, false, `threw: ${String(e.message ?? e).split("\n")[0].slice(0, 200)}`);
    }
  };

  /** Every screen at one state: a full-page capture, what it says, and the layout facts the review checks. */
  async function walk(state) {
    const rows = [];
    for (const [name, path] of SCREENS) {
      await page.goto(`${O}${path}`);
      await L.settle(page);
      const facts = await page.evaluate((legacy) => {
        const links = [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")).filter((h) => legacy.some((p) => h === p || h.startsWith(p + "?") || h.startsWith(p + "#")));
        const nameEl = document.querySelector('[data-testid="topbar-client"]');
        return {
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          legacyLinks: links,
          nameCut: nameEl ? nameEl.scrollWidth > nameEl.clientWidth + 1 : null,
          nameWidth: nameEl ? Math.round(nameEl.getBoundingClientRect().width) : null,
          countWords: (document.body.innerText.match(/\b1 (accounts|holdings|flags)\b|\b\d+ (holding|account|flag)\(s\)/g) || []),
        };
      }, LEGACY);
      const row = { state, screen: name, url: page.url().replace(O, ""), pill: await text("readiness-pill"), next: await text("next-label"), status: await text("proposal-status"), ...facts };
      rows.push(row);
      note(`screen ${state}/${name}`, row);
      await shot(page, `${state}-${name}`, { fullPage: true });
    }
    check(`${state}: no screen links to a replaced address`, rows.every((r) => r.legacyLinks.length === 0), rows.filter((r) => r.legacyLinks.length).map((r) => `${r.screen}: ${r.legacyLinks.join(", ")}`).join("; "));
    check(`${state}: no screen scrolls sideways`, rows.every((r) => !r.overflowX), rows.filter((r) => r.overflowX).map((r) => r.screen).join(", "));
    check(`${state}: the client's name is shown whole in the top bar`, rows.every((r) => r.nameCut === false), rows.map((r) => `${r.screen}:${r.nameWidth}`).join(" "));
    check(`${state}: counts read as words ("1 account", never "1 accounts" or "holding(s)")`, rows.every((r) => r.countWords.length === 0), rows.filter((r) => r.countWords.length).map((r) => `${r.screen}: ${r.countWords.join(", ")}`).join("; "));
    const pills = new Set(rows.filter((r) => r.screen !== "home").map((r) => r.pill));
    const nexts = new Set(rows.filter((r) => r.next).map((r) => r.next));
    check(`${state}: one pill and one next action on every screen`, pills.size === 1 && nexts.size <= 1, { pills: [...pills], nexts: [...nexts] });
    return rows;
  }

  await L.onboard(page, note);
  await L.fillFullName(page);
  await page.goto(`${O}/engagement/portfolio/accounts`);
  await L.settle(page);
  await page.getByTestId("next-go").click();
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: /Confirm all without flags/ }).click();
  await L.settle(page);

  await step("walk: first visit", () => walk("first"));

  // Old addresses still arrive in one step, with their query and anchor.
  await step("old addresses arrive at their stage", async () => {
    const seen = {};
    for (const [from, want] of [["/copilot?share=grant_x", "/engagement/proposal?share=grant_x"], ["/insights", "/engagement/proposal?view=checks"], ["/review#versions", "/engagement/deliver/review#versions"], ["/recommendations", "/engagement/proposal?step=review"]]) {
      await page.goto(`${O}${from}`);
      await L.settle(page);
      seen[from] = page.url().replace(O, "");
    }
    check("old addresses arrive at their stage", seen["/copilot?share=grant_x"] === "/engagement/proposal?share=grant_x" && seen["/insights"] === "/engagement/proposal?view=checks" && seen["/review#versions"] === "/engagement/deliver/review#versions" && seen["/recommendations"].startsWith("/engagement/proposal?step=review"), seen);
    await page.goto(`${O}/insights`);
    await L.settle(page);
    await page.waitForTimeout(500);
    check("/insights opens Portfolio checks", await page.locator("details#portfolio-checks").evaluate((d) => d.open).catch(() => false));
  });

  // Claude connected, a returned draft added and approved, version 1 approved and its client proposal issued.
  const A = await L.connect(page);
  await step("setup: version 1 issued", async () => {
    await page.goto(`${O}/engagement/proposal`);
    await L.settle(page);
    await page.locator('[data-testid="share-control"][data-state="saved"]').waitFor();
    await L.maintain(A, await L.revisionOf(A));
    await L.focusEvent(page);
    await L.settle(page);
    await page.getByTestId("allocation-add").click();
    await L.settle(page);
    await page.locator("#review").getByRole("button", { name: "Approve", exact: true }).first().click();
    await L.settle(page);
    await page.goto(`${O}/engagement/deliver`);
    await L.settle(page);
    await page.getByRole("button", { name: "Approve version 1" }).click();
    await L.settle(page);
    await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.getByTestId("client-proposal-1").click()]);
    await L.settle(page);
    note("issued", { pill: await text("readiness-pill"), next: await text("next-label") });
  });

  // Task 9 item 4: a recommendation written on the Proposal screen joins the working proposal, with no desk step.
  await step("a Keep current written on Proposal joins the working proposal and awaits approval", async () => {
    await page.goto(`${O}/engagement/proposal`);
    await L.settle(page);
    await page.getByTestId("keep-current").click();
    await page.getByLabel("Reason for keeping the current holdings").fill("Fictional: the household asked to keep today's holdings while they review the plan.");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await L.settle(page);
    const s = { status: await text("proposal-status"), next: await text("next-label"), pill: await text("readiness-pill") };
    check("a Keep current written on Proposal joins the working proposal and awaits approval", /awaiting advisor approval/i.test(s.status) && s.next === "Approve 1 recommendation" && /^Version 1 issued · 1 to approve$/.test(s.pill), s);
  });

  // Screen review findings, fixed: a draft already added isn't called out of date, and no sample link mid-engagement.
  await step("Proposal: no 'can't be added' notice for a draft already added; no sample link while connected", async () => {
    await page.goto(`${O}/engagement/proposal`);
    await L.settle(page);
    const notice = await page.getByTestId("share-status").innerText().catch(() => "");
    const sample = await page.getByTestId("proposal-sample").count();
    const added = await page.getByText(/Added from this answer earlier/).count();
    check("Proposal: no 'can't be added' notice for a draft already added; no sample link while connected", !/can.t be added/.test(notice) && sample === 0 && added > 0, { notice, sample, added });
  });

  await step("walk: version 1 issued, work underway", () => walk("issued"));

  check("no page errors", errors.length === 0, errors.join(" | "));
  const failed = save();
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
