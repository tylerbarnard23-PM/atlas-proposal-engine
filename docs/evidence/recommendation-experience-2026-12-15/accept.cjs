// PR 7 acceptance on desktop and phone: the 12-group allocation card (card-12.html) and the client PDF and advisor
// record of a version approved from three of its groups (client-pdf.html, advisor-record.html), all written by
// render-card-12.evidence.mts. Each check prints PASS or FAIL; screenshots are taken at deviceScaleFactor 2 and the
// documents are printed to PDF with the same Chromium. Fictional data only; no network.
// Usage: node accept.cjs <dir with the HTML files> <output dir>
const { chromium, devices } = require("playwright");
const path = require("node:path");

const [dir, out] = process.argv.slice(2);
const results = [];
const check = (name, ok, detail = "") => {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};
const REFS = /client\.[a-z]+|holding\.H\d|account\.A\d|@[0-9a-f]{8}|rec_ai_|propose_allocation|get_client_evidence/;

(async () => {
  const b = await chromium.launch();
  for (const phone of [false, true]) {
    const form = phone ? "phone" : "desktop";
    const ctx = await b.newContext(phone ? devices["iPhone 13"] : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    await p.goto("file://" + path.resolve(dir, "card-12.html"));
    const g = p.getByTestId("allocation-group");
    check(`${form}: card shows 12 groups`, (await g.count()) === 12);
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(`${form}: no horizontal scroll`, overflow <= 0, `overflow ${overflow}px`);
    check(`${form}: no refs, hashes or tool names on the card`, !REFS.test(await p.locator("body").innerText()));
    check(`${form}: every group has its working paper`, (await p.getByTestId("group-paper").count()) === 12);
    const fourth = g.nth(3);
    check(`${form}: an equity purchase that can't be checked says so`, /Can't check: not classified/.test(await fourth.innerText()));
    check(`${form}: that group stays selectable`, await fourth.locator("input[type=checkbox]").isEnabled());
    const ev = fourth.getByTestId("group-evidence");
    check(`${form}: evidence is closed by default`, !(await ev.evaluate((d) => d.open)));
    await g.nth(0).scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(out, `${form}-card-group-1.png`) });
    await ev.locator("summary").click();
    check(`${form}: Show evidence opens the cited facts with source and date`, /you reviewed it on/.test(await ev.innerText()));
    await fourth.scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(out, `${form}-card-group-4-evidence.png`) });
    await ctx.close();
  }

  // The documents: printed to PDF, and the new pages captured.
  const ctx = await b.newContext({ viewport: { width: 900, height: 1200 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.goto("file://" + path.resolve(dir, "advisor-record.html"));
  const record = await p.locator("body").innerText();
  check("advisor record: Claude's Reasoning and Evidence page", /Claude's Reasoning and Evidence/.test(record));
  check("advisor record: Claude's words labelled as Claude's", /Claude assumed/.test(record) && /Claude's trade-off/.test(record) && /not a recorded fact/.test(record));
  check("advisor record: Exposure page in four dimensions", ["Asset class", "Industry (SEC SIC)", "Geography (issuer)", "Currency"].every((d) => record.includes(d)));
  check("advisor record: SIC is not called GICS", /not GICS/.test(record));
  const reasoning = await p.locator('[data-section="record-reasoning"]').innerText();
  check("advisor record: no refs or hashes on the reasoning page", !REFS.test(reasoning));
  await p.locator('[data-section="record-reasoning"]').screenshot({ path: path.join(out, "record-reasoning.png") });
  await p.locator('[data-section="record-exposure"]').screenshot({ path: path.join(out, "record-exposure.png") });
  await p.pdf({ path: path.join(out, "SAMPLE_advisor_record.pdf"), format: "Letter", printBackground: true });
  await p.goto("file://" + path.resolve(dir, "client-pdf.html"));
  const client = await p.locator("body").innerText();
  check("client PDF: The strategy in plain language", /The strategy/.test(client) && /The approved actions (reach|don't fully reach) the proposed mix/.test(client));
  check("client PDF: never names Claude", !/Claude/.test(client));
  await p.locator('[data-section="your-proposal"]').screenshot({ path: path.join(out, "client-your-proposal.png") });
  await p.pdf({ path: path.join(out, "SAMPLE_client_proposal.pdf"), format: "Letter", printBackground: true });
  await ctx.close();
  await b.close();
  console.log(results.join("\n"));
  process.exitCode = results.some((r) => r.startsWith("FAIL")) ? 1 : 0;
})();
