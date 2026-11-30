// Private UAT 0.1.3 -> 0.1.4 (#119): the run's SUMMARY.md and exit code, from its recorded checks.
// Pure functions: tests/uatHarness.test.ts drives them directly.

/** Recorded checks only (notes have pass === null). */
export const checksOf = (results) => results.filter((r) => r.pass !== null);
/** The job fails when any check failed. */
export const exitCodeFor = (results) => (checksOf(results).some((r) => !r.pass) ? 1 : 0);

/**
 * facts: { commits: { app013, app014, testScripts }, installers: { old, new }, runner, fixtureSha256 }.
 * phases: the runner's phase records. halted: the runner's halt, or null. network: from analyzeSamples.
 */
export function renderSummary({ facts, results, phases, halted, network }) {
  const checks = checksOf(results);
  const failed = checks.filter((r) => !r.pass);
  const names = [...new Set(results.map((r) => r.phase))];
  return [
    "# Private UAT 0.1.3 -> 0.1.4: installed upgrade on a GitHub-hosted Windows runner",
    "",
    `- **Application sources:** 0.1.3 \`${facts.commits.app013}\`; 0.1.4 \`${facts.commits.app014}\`. **Test scripts:** \`${facts.commits.testScripts}\`.`,
    `- **Installers (not uploaded):** ${facts.installers.old.file} \`${facts.installers.old.sha256}\`; ${facts.installers.new.file} \`${facts.installers.new.sha256}\``,
    `- Runner image ${facts.runner?.os ?? "?"} ${facts.runner?.version ?? ""}. Fictional workspace SHA-256 \`${facts.fixtureSha256}\`. Hidden windows, --disable-gpu, the test provider, isolated data folders, a watchdog per phase.`,
    network.coverageComplete ? `- **Network:** ${network.statement}` : `- **Network: coverage FAILED.** ${network.statement}`,
    halted ? `- **HALTED after ${halted.phase}:** ${halted.reason}. Later phases were not run; evidence is in failures/.` : "- Every phase ran.",
    `- **${checks.length - failed.length} of ${checks.length} checks passed.**`,
    "",
    "| Phase | Status | Passed | Failed |",
    "|---|---|---|---|",
    ...names.map((p) => `| ${p} | ${phases.find((x) => x.name === p)?.status ?? ""} | ${checks.filter((r) => r.phase === p && r.pass).length} | ${checks.filter((r) => r.phase === p && !r.pass).length} |`),
    "",
    ...(failed.length ? ["## Failed", "", ...failed.map((r) => `- [${r.phase}] ${r.name}${r.detail ? `: ${r.detail}` : ""}`), ""] : []),
    "Not covered: the owner's hands-on UAT, a visible window, Settings restore flows (headless tests only), signing and SmartScreen, uninstall, a real Claude request, and the Gateway's own hardware.",
    "",
  ].join("\n");
}
