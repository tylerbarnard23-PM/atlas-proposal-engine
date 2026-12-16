// Discovery guidance, point 9: the evidence Claude receives is unchanged. The fictional Okafor household is completed
// through the full questionnaire only (no guided view), so the same script runs on the released build and on this
// branch; each run saves the browser's workspace. after.cjs saves it after guided completion, and compare.mts builds
// what a share to Claude carries from each (the unchanged buildShare) and compares them. Fictional household only; no Claude call.
// Usage: node brief.cjs <outDir> <desktop|mobile>
const fs = require("fs");
const path = require("path");
const { chromium, devices } = require("playwright");
const K = require("./okafor.cjs");

const [OUT, DEVICE = "desktop"] = process.argv.slice(2);
const P = DEVICE === "mobile" ? "m" : "d";
const { note, check, save } = K.L.recorder(OUT, DEVICE, P);

(async () => {
  const browser = await chromium.launch();
  const { page } = await K.L.newPage(browser, devices, DEVICE, note);
  await K.onboard(page);
  await K.coreAnswers(page);
  await K.L.fillFullName(page);
  await page.goto(`${K.O}/engagement/client/goals`, { waitUntil: "networkidle" });
  await page.locator("#client-discovery").waitFor();
  await K.answerBehaviour(page);
  await K.answerConcentrations(page);
  await K.answerRisk(page);
  await K.choose(page, "taxSensitivity", "Low");
  await page.getByTestId("record-review").click();
  await K.answerExperience(page);
  const saved = await K.dump(page);
  fs.writeFileSync(path.join(OUT, `workspace-${P}.json`), JSON.stringify(saved, null, 1));
  note("saved keys", Object.keys(saved).join(" "));
  check("the saved workspace was captured", Object.keys(saved).length > 0, Object.keys(saved));
  await browser.close();
  process.exit(save() ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
