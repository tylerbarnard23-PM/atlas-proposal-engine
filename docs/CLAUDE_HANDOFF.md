# Handoff

## Current checkpoint — 30 November 2026 (re-review of `2327b44`): three more upgrade-test issues reproduced and fixed; awaiting independent review, not run

- **Where:** the hosted cloud session only; nothing on the Gateway. **Scope:** `desktop/uat/`, `tests/uatHarness.test.ts`, `tests/uatUpgradeWorkspace.test.ts` and this file. No application code or workflow change. The application on PR #120 is still `001c4c6`.
- **To make the run's logic testable, without changing what it did:**
  - the phase order moved to [`desktop/uat/upgradePlan.mjs`](../desktop/uat/upgradePlan.mjs);
  - `SUMMARY.md` and the exit code moved to [`desktop/uat/report.mjs`](../desktop/uat/report.mjs);
  - the network checks moved to `coverageChecks` in `networkCoverage.mjs`.
  - The 29 earlier harness and fixture tests passed unchanged on that move.
- **Issue 1, the full saved workspace:** [`workspaceCompare.mjs`](../desktop/uat/workspaceCompare.mjs) compares every part of the saved state, all 22, plus the store version, each with its own check.
  - Lists are compared item by item and as a whole, so a duplicated id fails. Other values report the paths that differ (for example `workingDraft.scopeAccountIds`).
  - Two expectations from the previous commit were renamed with it ("approved versions" is now the saved key "snapshots"). The headless test now expects a check for every saved part.
  - 0.1.3's own code (probed in a `6e87cb5` checkout) and this branch's code both save the fixture back unchanged across every part.
- **Issue 2, network coverage:**
  - The sampler writes a heartbeat only after a successful query. "Nothing found" is a success: `ObjectNotFound` from `Get-Process` or `Get-NetTCPConnection`. Any other error is a failed query and writes an error row; the earlier `SilentlyContinue` hid failed queries.
  - Coverage fails on any failed query, on a tested phase with no successful sample however short, on an early exit, or on a gap over 5 s.
  - The coverage check fails in the job (exit code 1), and `SUMMARY.md` says "Network: coverage FAILED." with the reasons. A successful query that finds no connection passes.
- **Issue 3, a validated 0.1.3 workspace before the 0.1.4 installer:** after `prepare-0.1.3`, the gate "0.1.3 workspace saved and validated" ([`upgradePlan.mjs`](../desktop/uat/upgradePlan.mjs), `gate` in `phaseRunner.mjs`) requires all of:
  - the phase completed with no failed check (so 0.1.3 closed cleanly);
  - a saved workspace was read;
  - every part equals the fixture.
  - If not, it keeps the evidence in `failures/<gate>/` (the reasons, the saved file or its absence, the data folder, a `tasklist`) and halts. The upgrade and every later phase are recorded as not run.
- **Failing first, then passing** (`TZ=UTC npx vitest run tests/uatHarness.test.ts tests/uatUpgradeWorkspace.test.ts`, run on `2327b44` plus only the no-behaviour-change move and the new tests):
  - **Before the fix:** 12 failed, 29 passed. The failures were the duplicated holding and cleared draft scope both reading as "same"; a failed query and a short phase without samples both passing coverage, with nothing in the summary; and the 0.1.4 installer step running with no saved workspace, an unreadable one, a mismatched one, or after a failed 0.1.3 check.
  - The 13th new test is the control, "a successful query with no connection is valid", which passes both before and after.
  - **After:** 41 of 41.
- **Checked in the cloud container (Linux, Node 22; the repository pins Node 24):**
  - typecheck clean;
  - full suite 1,152 passed, 2 skipped, 13 failed: the same 13 container-only failures in `csvImport`, `excel`, `liveSession`, `localConnect` and `pdfPageNotice`;
  - eval 2/2 and the web build pass.
  - `net-sampler.ps1` couldn't be run there (no PowerShell). Its query handling is checked by a static test only.
  - **Nothing was built, installed or launched;** the Windows workflow was not triggered and no `uat/windows-upgrade/…` branch exists.
- **State:** PR #120 stays a draft. No packaging, merge or release.

## Earlier on 30 November — the four review findings on the hosted Windows scripts fixed at `2327b44`

- **Scope:** the workflow, the `desktop/uat/` scripts, regression tests and this file only. No application code; the application on PR #120 is still `001c4c6`.
- **Finding 1, checkouts and commits:** the workflow uses three separate clean checkouts.
  - `old` at `6e87cb5` builds 0.1.3.
  - `new` at `001c4c6` (`APP_REF`, the reviewed application) builds 0.1.4.
  - `harness` is the commit the workflow runs from, and runs the scripts and tests. The run stops if the harness commit doesn't descend from `001c4c6`, or changes any file outside `docs/`, `tests/`, `desktop/uat/` or this workflow.
  - The run stops if either application checkout isn't clean before its build.
  - The three SHAs go to the step summary, `results.json` and `SUMMARY.md`, with both installer hashes.
- **Finding 2, the saved working workspace:** [`desktop/uat/workspaceCompare.mjs`](../desktop/uat/workspaceCompare.mjs) compares accounts, holdings, recommendations, approved versions and the store version, part by part.
  - It compares what 0.1.3 saved with the same file after 0.1.4's first launch, after the relaunch, and after recovery. Each stage's file is kept in `workspaces/`.
  - Every PDF is requested with the versions read back from the running app. Those must match the fixture's ids and fingerprints, and, after the upgrade, every field 0.1.3 saved.
  - The headless test now also checks that 0.1.4's code saves the fixture back unchanged. The same was probed against 0.1.3's code.
- **Finding 3, overruns and failed installs:** [`desktop/uat/phaseRunner.mjs`](../desktop/uat/phaseRunner.mjs).
  - A phase that overruns, fails to install or throws gets a stop signal, which its steps check. The running processes are listed, then every owned process (the app, the installers and the NSIS uninstaller copies) is ended. The run waits for the phase's code to finish, for a limited time.
  - The evidence is kept in `failures/<phase>/`: `failure.json`, a `tasklist`, the phase's logs, its data folders and the network samples so far.
  - The run **halts** on an overrun, a failed or mismatched installation, phase code still running, or a process that survives. Every later phase is then recorded as "not run".
  - The installer now runs asynchronously, with its own timeout and process-tree kill.
- **Finding 4, the network sampler:**
  - The sampler writes a heartbeat on every pass and records failed passes rather than exiting.
  - [`desktop/uat/networkCoverage.mjs`](../desktop/uat/networkCoverage.mjs) reports an early exit, any gap longer than 5 s in a tested phase (from its start to its end), and every external TCP connection.
  - Its one-line statement says whether any external connection was observed during sampling. When coverage was incomplete, it says "none" covers only the sampled periods.
  - The run waits for the first heartbeat before the first phase.
- **Regression tests:** [`tests/uatHarness.test.ts`](../tests/uatHarness.test.ts), 23 tests, with fakes, so nothing is launched:
  - a lost holding while the approved versions survive (the requested case); changed, reordered and unreadable workspaces;
  - an overrun with evidence and the next phase never started; phase code still running after the stop; a fatal install failure; a process that survives the kill; an ordinary failure that doesn't halt; leftovers after a normal phase;
  - an early sampler exit, a coverage gap, a phase with no heartbeat, an external connection, an unreadable sample file;
  - the driver refusing to run outside a GitHub-hosted Windows runner;
  - the workflow's checkouts, commits, triggers and uploads.
  - [`tests/uatUpgradeWorkspace.test.ts`](../tests/uatUpgradeWorkspace.test.ts) has 5 tests.
- **Checked in a cloud container (Linux, Node 22; the repository pins Node 24):**
  - typecheck clean;
  - the 28 harness and fixture tests pass;
  - full suite 1,139 passed, 2 skipped, 13 failed. They are the same 13 tests in the same five files (`csvImport`, `excel`, `liveSession`, `localConnect`, `pdfPageNotice`) that fail there without this work: Node 22, `xlsx` unreachable and stubbed, that container's Chromium;
  - eval 2/2 and the web build pass.
  - **Nothing was built, installed or launched;** no `uat/windows-upgrade/…` branch exists. CI on this push is the reference.
- **State then:** PR #120 stays a draft. No packaging, merge or release.

## Earlier on 30 November — `001c4c6` passed independent review; hosted Windows scripts first added at `116837e` (superseded in part above)

- **Independent review of `001c4c6`: passed**, as reported by the owner on 30 November. No review comment for it is on PR #120; add a link here if one is posted. The application code on PR #120 is unchanged since `001c4c6`.
- **Added in this commit (scripts, a test and a fictional fixture; no application code):**
  - [`.github/workflows/desktop-upgrade-uat.yml`](../.github/workflows/desktop-upgrade-uat.yml): builds unsigned 0.1.3 (from `6e87cb5`) and 0.1.4 (at `116837e`: from the commit under test; now from `001c4c6`, see above) on a GitHub-hosted `windows-2025` runner, runs the static checks, then the installed upgrade. **It never runs on a pull request or an ordinary push.** It starts only on a push to a `uat/windows-upgrade/**` branch, or by "Run workflow" once the file is on the default branch, where the reviewed SHA must be given. It uploads results, logs, network samples and PDFs of fictional data, **never the installers**. Its permissions are read-only, and it uses no secret or API key.
  - [`desktop/uat/upgrade-uat.mjs`](../desktop/uat/upgrade-uat.mjs): the installed-app driver. It refuses to start anywhere but a GitHub-hosted Windows runner (`RUNNER_ENVIRONMENT=github-hosted`). Every launch is hidden, with `--disable-gpu`, the labelled test provider, an explicit data folder and a watchdog per phase. It closes the app with a close message, not a forced end. Phases:
    1. install 0.1.3 silently, per-user;
    2. open the fictional workspace in 0.1.3: both versions present, both final PDFs issue;
    3. upgrade silently to 0.1.4: installed files match the build, the data folder is unchanged;
    4. first launch of 0.1.4: version and source shown; versions unchanged in every field; version 1 shows no status and still issues; version 2's meeting view and draft copy say it can't be issued, and why; its final PDF is refused (422, "Approved actions can be carried out as entered"); a second launch hands over to the open window;
    5. relaunch;
    6. recovery from the previous copy;
    7. an unreadable workspace: load problem reported, saving paused, nothing on disk changed;
    8. a clean exit after every launch, and the default profile never used.
  - [`desktop/uat/static-check.mjs`](../desktop/uat/static-check.mjs) (read-only build checks: build record and commit, contents, no excluded material or links, unsigned, the new status text present in 0.1.4 and absent from 0.1.3) and [`desktop/uat/net-sampler.ps1`](../desktop/uat/net-sampler.ps1) (lists Stratovell's TCP connections with `Get-NetTCPConnection`; no driver, no packet capture).
  - **The fictional workspace:** [`tests/fixtures/uat-0.1.3/`](../tests/fixtures/uat-0.1.3/workspace.manifest.json), saved by 0.1.3's own code with [`desktop/uat/generate-0.1.3-workspace.vitest.ts`](../desktop/uat/generate-0.1.3-workspace.vitest.ts), which runs only inside a `6e87cb5` checkout.
    - One USD account: equity fund USD 754,040, bond fund USD 200,000, cash USD 45,960 with a USD 5,000 reserve.
    - **Version 1:** a USD 30,000 bond purchase from cash.
    - **Version 2:** a USD −800,000 "rebalance" of the equity fund that funds a USD 800,000 bond purchase.
    - 0.1.3's own route issued both final PDFs.
  - [`tests/uatUpgradeWorkspace.test.ts`](../tests/uatUpgradeWorkspace.test.ts) (4 tests, also run by CI): this branch's code opens that workspace. Both versions are unchanged in every field, version 1 issues, and version 2 is refused with the reason on its cover. Version 1 also issued at every clock tried up to 30 June 2027, so the hosted run has no deadline.
- **Checked in a cloud container (Linux, Node 22; the repository pins Node 24):**
  - typecheck clean;
  - full suite 1,115 passed, 2 skipped, 13 failed. The same 13 fail without this commit: they come from that container (Node 22, the `xlsx` package unreachable and stubbed, its Chromium), not from the change;
  - extraction eval 2/2 and the web build pass.
  - The generator ran against `6e87cb5`.
  - The Windows scripts were syntax-checked, and the static check was run against a fake folder only.
  - **Nothing was built, installed or launched.** The workflow wasn't linted with `actionlint` (it couldn't be installed there). CI on this push is the reference.
- **Not covered by the hosted run:** the owner's hands-on UAT, a visible window, the Settings restore flows of #118 (headless tests only), signing and SmartScreen, uninstall, a real Claude request, and the Gateway's own hardware.
- **State then:** PR #120 stays a draft. No installer has been built or run. No packaging, merge or release.

## Earlier on 30 November — recovery after the Gateway crash; 0.1.4 installed-app testing incomplete

- **Saved from a cloud session.** The Gateway (the owner's Windows computer, which built and tested every installer so far) was not used. Nothing here was re-run on it.
- **PR #120, verified on GitHub on 30 November:** head `001c4c6fc2f6f87db354a83d0d77fa4652cb4e04` on `feat/allocation-proposal`, still a draft, base PR #117 at `6e87cb5`. It is the only application commit after the 29 November checkpoint below (`1837711`, then the docs-only `457fa98`).
  - **What it does:** a version's meeting view and draft copy say when its final PDF can't be issued, and why. The decision comes from the final-PDF route's own gate on the version's frozen inputs, at viewing or export time, and is shown at the top of the cover with the approval date and advisor. Frozen figures and fingerprints are unchanged. The readiness line now says the checks are rerun, instead of "Readiness at approval".
  - **Files:** `src/app/api/proposals/[id]/generate-pdf/route.ts`, `src/engines/approvedSnapshot.ts`, `src/pdf/styles/pdfStyles.ts`, `src/pdf/templates/ProposalPdfTemplate.tsx`, `tests/approvedSnapshot.test.ts`, and the committed [`tests/versionIssuanceStatus.test.ts` at `001c4c6`](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/blob/001c4c6fc2f6f87db354a83d0d77fa4652cb4e04/tests/versionIssuanceStatus.test.ts).
  - **CI on `001c4c6`:** [run 46294047742 passed](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/actions/runs/46294047742): 67 files, 1,124 tests passed, 2 private-PDF tests skipped (1,126 in total), extraction eval 2/2 and the build.
  - **Local results for `001c4c6`:** none survive.
  - **Independent review:** passed (see the checkpoint above).
- **The incident (29 November, after that CI run passed):** the Gateway stopped with a Windows kernel error during the private-UAT **0.1.4** installed-app test.
  - The owner reset the Gateway with a local wipe and a Windows reinstall. It **is working again**. Local data was not recoverable.
  - **The test was interrupted at the first-launch step:** the first start of the installed 0.1.4, which the harness ran hidden, with `--disable-gpu`, a watchdog and one isolated copy of the 0.1.3 UAT data, while a network sampler was running.
  - **Unknown:** whether the 0.1.4 app started, which driver caused the crash, and how the network sampler worked (it isn't recorded). No crash dump or event log survives.
  - **This is the second incident on the Gateway during an Electron launch,** after the 24 November freeze (below). The cause of either is unconfirmed.
  - **Reported on screen only, with no surviving record (not evidence):**
    - 0.1.4 was built unsigned from `001c4c6` after CI passed, and passed 49 of 49 static checks.
    - A 0.1.3 preparation passed 10 of 10 on a copy of the 0.1.3 UAT data. In it, 0.1.3 approved an $800,000 rebalance against a $754,040 holding.
    - The silent per-user upgrade to 0.1.4 passed 10 of 10.
- **0.1.4 installed-app testing is incomplete.** No launch, recovery, smoke or issuance check of 0.1.4 counts as done. The 0.1.4 build no longer exists. (Still true: the hosted run above hasn't happened.)
- **Rule from now on: no installer or Electron testing on the Gateway.** That covers building or running installers, launching the desktop app (packaged or unpacked) and the installed-app harness. It runs on a hosted Windows machine (plan at the end) or, for the owner's hands-on UAT, on a second, clean computer.
- **The last good installed-app record is the [0.1.3 UAT checkpoint on PR #117](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/117#issuecomment-7223289932).** 0.1.3 was built from `6e87cb5` (131,674,848 bytes, SHA-256 `be0af605226ef422f2845db7e016143d1ce06c186c4db36570d6e53c9f2f5c40`), upgraded from 0.1.2, and passed 78 of 78 hidden, `--disable-gpu` checks on the Gateway, with #118 confirmed fixed.
- **Local-only files are unavailable unless a backup is verified.** Every local path this file mentions points to the Gateway before its reset. Treat these as gone until the owner restores a backup and its contents are checked:
  - the installers `dist-desktop/0.1.0`–`0.1.3` and the 0.1.4 build (their recorded sizes and hashes on PR #117 remain as records only);
  - every `evidence/…` folder, `REPORT.md` (sections 32–34 included), the UAT checklist, the 0.1.2 and 0.1.3 UAT data folders, and `%USERPROFILE%\Videos\stratovell-demo\…`, including the 29 November evidence below;
  - the 0.1.4 harness and copy scripts (`uat014.cjs`, `copy-data.cjs`), never committed. Any uncommitted edit made after `001c4c6`, including to `tests/versionIssuanceStatus.test.ts`, is also gone; the committed file is intact;
  - the stash, worktrees, `.claude/launch.json`, browser data, and any recordings or voiceover packages kept on the Gateway;
  - `tests/fixtures/private/`, so the two private-PDF tests skip locally too until it is restored.
- **Safe in Git:** PR #120 at `001c4c6`, PR #117 at `6e87cb5` (the desktop source, the 0.1.0–0.1.3 records in its comments), every pushed branch and these docs.
- **State then:** PR #120 stays a draft. No packaging, merge or release.

## Earlier on 29 November — #119 (draft PR #120): both open items fixed, awaiting independent re-review

- **Commits for re-review:** `539349e4055c32269c3ce429f2e68f86509e2cf2` (item 1) and `18377119d712221707f68fcf53aac7a8d3780ba9` (item 2), on `feat/allocation-proposal`. Previously reviewed application commit: `dc85fe6`. **Base:** PR #117 at `6e87cb5`. Later handoff-only commits aren't code.
- **CI on `1837711`:** [passed](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/actions/runs/46287412837): 66 files, 1,115 tests passed, 2 private-PDF tests skipped, extraction eval and build. Vercel deployment succeeded. The restore handling was also checked locally against a backup made by `main`'s own code.
- **Local, `TZ=UTC`:** typecheck; 66 files, 1117 passed, 0 skipped; extraction eval 2/2; build.
- **Item 1** (`tests/allocationOldTrades.test.ts`): an action also counts as an allocation action when `origin.promptVersion` names the allocation task (`draftedInAllocationTask`).
- **Item 2** (`tests/rebalanceBelowZero.test.ts`): the shared evaluator leaves out any action that would take an investment (not cash, not a liability) below zero; it frees no cash (`BlockedUnit.cause: "below_zero"`). A version approved under the earlier rule stays restorable (`EvaluatorOptions.allowBelowZero`, only for checking and showing a stored version) and is refused at issuance.
- **Ambiguous, by design:** test-provider drafts record no prompt version, so without a marker or strategy they aren't rechecked; at `d004791` a `draft_recommendation` made inside the task got the same tag and is rechecked; advisor-written and non-task drafts aren't judged on eligibility.
- **For the owner to decide:** the meeting view and draft copy of a version approved under the earlier rule still show it as approved, negative figure included. The zero floor also applies to workspaces and versions made on `main`.
- **Evidence (outside Git):** `%USERPROFILE%\Videos\stratovell-demo\20261119-101020\evidence\allocation-fourth-review-2026-11-29` (before/after logs, the `aa1c1c2` fixture generator, browser screenshots, issued PDFs). **Unavailable since the 30 November reset unless a backup is verified.**
- **State then:** PR #120 stays a draft with Auto-fix off. No merge, packaging or release. Preserve #117. The stash, installers and local evidence it named are unavailable (see above).

## Earlier on 28 November — `dc85fe6` re-reviewed: the three examples passed, two items opened (both now fixed above)

- **CI on `dc85fe6`:** [passed](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/actions/runs/46212123360): 64 files, 1,083 tests passed, 2 private-PDF tests skipped. Vercel succeeded.
- **Opened:** an `aa1c1c2` trade-only approval of a retained fund still issued; a −$400k rebalance on $350k of equity funded a $400k bond purchase.

## Earlier on 28 November — the three findings reproduced at `aa1c1c2`, fixed at `dc85fe6`

- **Fixes** (impact note posted on PR #120 before any edit), regressions in `tests/allocationThirdReview.test.ts` (19 failed and 6 controls passed before):
  1. **Foreign-currency sale:** the evaluator now records what each action did (`applyWithActionRecord`: value before/after and the sale asked for, at its own rate). `executionProblems` reads that one run, so a USD sale in EUR reporting is compared after conversion.
  2. **Saved order:** the same record gives the evaluator's per-holding order; linked groups are no longer regrouped by the check (the evaluator still applies or leaves them out whole). A sale of more than 100% is now refused too.
  3. **Eligibility at issuance:** new readiness check **"Allocation actions still eligible"** (`allocation_eligible`, `approvedLegProblems`) applies `legProblem` to every approved allocation action against the facts being issued; a strategy re-review doesn't clear it. Frozen versions are judged on their frozen facts.
- **Persisted:** optional `allocationLeg: { groupId }` on recommendations (v11 backups; no version bump). Earlier records are recognised from the strategy's `groupIds`, or from the saved task provenance (29 November). Duplicating an alternative keeps it.
- **Fixtures:** `tests/fixtures/allocation-aa1c1c2/`, versions approved by `aa1c1c2`'s own code; three must now be refused at issuance, the valid version 1 still issues.
- **Evidence (outside Git):** `evidence/allocation-third-review-2026-11-28/`.
- **Limits:** advisor-written actions aren't newly gated on retention or restrictions; an alternative duplicated at an earlier head of this draft has no way to recognise its copied allocation actions; **found, not fixed:** a "rebalance" with a negative amount larger than the position leaves the holding below zero and passes readiness (the evaluator's rule on `main` too).
- **Since:** independently re-reviewed; see above.

## Earlier on 28 November — the re-review of `4291a8a`, findings 1–6 fixed at `aa1c1c2`

- **Re-review fixes** (impact note posted on PR #120 before any edit), regressions in `tests/allocationReReview.test.ts` (18 failed first; the malformed-record guard passed by design):
  1. **Executable approved trades:** `executionProblems` (allocationDesk) replays actions in saved order, a linked group at a time, through `evaluateDesk`; preview/Add use it, and the new readiness check **"Approved actions can be carried out as entered"** (`actions_executable`) blocks version approval and both final-PDF route paths. A trim then an exit passes.
  2. **Tool/validator agree:** the published `propose_allocation` schema and task prompt ask for `client_basis` {question, supports} (no `objective_refs`); only reviewed answers can be cited. `TOOLS_VERSION` `claude-led-2026-11-28-allocation`, task tag `allocation-task-2026-11-28`.
  3. **Figure attribution:** a `requested` evidence source (the simulation's `requested_amount` and refusal reasons; `applied_amount` is the engine's); the Answer panel (`FigureStatus`) and the card never say "all matched" for proposal or requested figures.
  4. **Material facts as consumed:** `materialBasis` recipe 2 (normalized valuations with FX legs, funding rules, answer hashes incl. clarifications). A frozen version whose strategy predates the basis counts as reviewed at its approval. A cleared cited answer prints "when proposed; the client brief now has no recorded answer".
  5. **Existing holdings only:** zero units or zero value is not owned (no purchase, not an eligible candidate); a valued holding with no quantity stays eligible.
  6. **Backward compatibility:** fixtures generated by `d004791`'s own code in `tests/fixtures/allocation-d004791/` (equal-thirds hold restores; the 70/25/5 version still issues, fingerprint intact; the impossible-sale version is refused at issuance).
- **Evidence (outside Git):** `evidence/allocation-rereview-2026-11-28/` (before/after logs, final checks, browser screenshots, actual final PDFs v1/v3, the d004791 generator).
- **Limits:** any change to a rate an in-scope holding uses (live FX refresh included) asks for a strategy re-review; amounts in a currency other than the reporting one aren't compared by the executability check (as before); test provider and scripted stand-ins only.
- **Next:** independent review of PR #120. No merge; PR #117 is unchanged.

## Earlier on 28 November — the first review of `d004791`, findings 1–6 fixed at `4291a8a`

- **Correction to the earlier #119 description:** Claude supplies the **proposed weights**. The engines calculate the current weights, check whether the trades can be funded and executed, and calculate the resulting allocation. Matching those calculations does not establish that the proposal is appropriate for the client.
- **Fixed (review of `d004791`), each with failing-first regressions** in `tests/allocationProposalReview.test.ts` (fixture `tests/support/allocationFixture.ts`):
  1. The brief and scope must reach the model on an earlier turn; only one completed, validated decision is addable; the decision tool exists only for the allocation task; the five-record limit counts strategy + legs.
  2. Executable amounts per holding, group and selection (after existing actions, in run order), shared by preview and Add; restrictions apply in the trade's direction.
  3. Claude's weights and gaps are reported as the proposal, never as engine evidence; the card's texts are checked too.
  4. Actual scope account IDs and a material basis (brief, holdings and values, FX, scope) are saved; a change blocks approving or issuing a new version until **Record re-review** (Recommendations card, with a note); prior versions stay frozen. The PDF and meeting view quote the client "when proposed" and show the brief's answer now and the re-review note.
  5. Zero-group / no-eligible-holding proposals show the achievable mix, gap and reason with an explicit strategy-only Add; a hold is exact, $0 of action, with existing actions shown apart.
  6. One validation for creation and backup restore.
- **Not done / limits:** test provider and scripted stand-ins only (not evidence of advice quality); no live Claude run; tax effects unknown; public preview out of scope; no new-security proposals.
- **Evidence (outside Git):** `evidence/allocation-review-2026-11-27/` (logs, browser screenshots, rendered final PDFs v1/v2). Impact note on PR #120.
- **Next:** independent re-review of PR #120. No merge; PR #117 is unchanged.

## Previous checkpoint — 27 November 2026: Codex's re-review of PR #117 passed at `82b7751`; private-UAT 0.1.2 built and UAT-tested installed; the one defect it found (#118) is fixed on the branch and awaits Codex review; production rollback still awaits the owner's Vercel re-verification

- **27 November: #118 fixed on PR #117** (source work and headless tests; the 0.1.2 binary is unchanged and stays the tested artifact).
  - **The defect:** found by the installed-app UAT. While every saved copy is unreadable, the window holds only the fictional sample, so a default Settings restore ("keep current firm & branding") saved the sample's firm, or an edit typed while saving was paused, instead of the backup's.
  - **The fix:**
    - One rule, `restoreTakesBackupFirm` in `src/engines/workspaceBackup.ts`: a restore takes the backup's firm when the advisor chooses it, or while the saved workspace is unreadable.
    - A store action, `restoreBackup`, applies it; Settings calls that action.
    - A read-only IPC call, `stratovell:workspace:status`, answered only for the app's own pages, tells the page about the load problem.
    - During a load problem the preview says the workspace couldn't be read and that the firm comes from the backup.
  - **Unchanged:** outside a load problem, nothing.
  - **Evidence:** the "#118" block of `tests/desktopReliability.test.ts`, with a failing-first log outside Git in `evidence/fix-118-2026-11-27/`. The impact note is on [#118](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/issues/118).
- **27 November: installed-app UAT of 0.1.2**, owner-authorized. The first launch was visible, with the owner present; one isolated data folder; the test provider and dummy credentials only.
  - **Results:** all five stages ran. Raw: 131 passed, 5 failed. Three failures were test-script faults, corrected. Two are #118.
  - **Network:** no connection to a non-loopback address was observed.
  - **Not reproduced manually:** the stale-restore race; it is covered headless only.
  - **PDF:** the overflow pages are the existing #114, identical in 0.1.0.
  - **Record:** outside Git, `evidence/pr117-uat-0.1.2-installed-2026-11-27/UAT-RESULTS.md`, and REPORT.md section 34.
- **25 November, third batch:** Codex's source re-review passed at `82b7751b1f7bc03b7d001ee2ac859761f68f8c44` (CI: 992 tests and 2 private-fixture skips).
  - The unsigned private-UAT installer **0.1.2** was built from it: `dist-desktop\0.1.2\…` (outside Git), 131,674,610 bytes, SHA-256 `bd14e02c18ad8b77d13340d42a39cc8b011246fb59adde86a009dc72f59d57a5`.
  - 45 of 45 static checks passed.
- **25 November, second batch: Codex's re-review of `055f99b`** (source work and headless tests only). Three more findings are fixed in `f935e84`, each with a regression that failed first (the "re-review" block of `tests/desktopReliability.test.ts`; logs in `evidence/pr117-rereview-2026-11-25/`):
  1. **A Settings restore from a stale window bypassed the revision check:** its rollback read advanced the revision. The rollback copy is now peeked, so a stale restore is refused, the window refreshes, and the advisor retries. Tested through the real `restoreWorkspace`: newer firm details and an approved version are kept.
  2. **A failed restore cleared the load-problem guard.** The guard now stays until the replacement is on disk, the unreadable files are kept once, and a retry succeeds. Start over remains a separate choice.
  3. **An unlistable `backups` path blocked a healthy workspace.** The current file is now read first. A listing failure is a load problem only when a fallback is needed, and the daily copy is best-effort.
  - The [Install as app note](roadmap/INSTALL_AS_APP_ASSESSMENT.md) is corrected:
    - CMEK and zero-data-retention organizations start with the settings off, and apps aren't covered by zero data retention; HIPAA and hybrid deployments are separate.
    - The shared-link limits are documented, but behaviour for installed recipients is unverified.
    - A local MCP adapter remains possible.
    - PDF fidelity, storage and porting effort are unverified.
    - Electron is recommended because it is implemented and a migration is uncertain.
- **25 November, first batch (source work and headless tests only; Electron not launched, no installer run):**
  - **Codex review of `fd2db60`: NOT approved, with four findings.** All four are now fixed on PR #117, each with regression tests that failed before the fix and pass after it (`tests/desktopReliability.test.ts`; failing-first logs outside Git in `evidence/pr117-fixes-2026-11-25/`):
    - **A:** an unreadable workspace is reported as unreadable, never as new. Nothing is changed, saving is paused until the advisor chooses, and the unreadable files are kept in `unreadable-<time>/`.
    - **B:** writes are checked against a revision, so a stale window can't overwrite newer changes or approved versions.
    - **C:** a failed restore keeps the earlier unsaved workspace.
    - **D:** Getting started asks unless the workspace is the untouched sample, judged by content.
  - **The IPC handlers and the preload bridge now live in `desktop/shared/`**, so the tests drive the real code over an in-memory IPC.
  - **The freeze wording is corrected** (see the incident below).
  - **Install as app:** [INSTALL_AS_APP_ASSESSMENT.md](roadmap/INSTALL_AS_APP_ASSESSMENT.md). Keep the Electron route; no port, second UI or MCP. The note was revised in the second batch.
  - **Not covered by this batch:** the fixes are not checked in a running app (the notices are unrendered, and the cost of the synchronous save call is unmeasured). The 0.1.0 installer (built from `476e71d`) is the **pre-fix** artifact.

- **Released before this checkpoint (detail in [history (24 November)](CLAUDE_HANDOFF_HISTORY_2026-11-24.md) and earlier files):** D1–D4, the D5 gates and fixes, the Stratovell rename, PR #110 (`58deeb0`), PR #112 (`1f17770`) and **PR #115 (#113), merged as `831612cbb95bb91d528dfcb438dd612de03a41fe`**, release-verified (main CI, Production deployment 8032420343, smoke 18/18). Saved examples, "Approve all eligible", the analysis-inputs summary and the `target_pct` label from #115 remain.
- **Hosted pilot (#113), live briefly on 24 November and now retired.** It ran owner-only on Production, with a Neon Free database, a GitHub allow-list of `tylerbarnard23-PM`, and zero provider requests; no real Claude analysis ran. The checkpoint is REPORT.md section 32 and the [PR #115 comment](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/115#issuecomment-7139409869).
  - **Retained, nothing deleted, and not inactive:** until the owner verifies the rollback, production still runs the hosted pilot (`COPILOT_MODE=hosted` at `831612c`) and uses this infrastructure. It covers Neon `stratovell-hosted` and its integration and rows, `STRATOVELL_CREDENTIAL_KEYS`, the GitHub OAuth app (exactly one active secret, "Last used"; the exposed one was revoked by the owner) and the Production variables.
  - **Production rollback:** authorized by the owner on 24 November: set `COPILOT_MODE=demo`, then redeploy the approved release. It is **not yet done**: Vercel requires the owner's own re-verification (passkey or authenticator) to edit that variable, so I cancelled the prompt and changed nothing. Until it is done, production still runs hosted mode at `831612c`. Once this PR is merged, the code itself treats `hosted` as the scripted demo.
  - The two-account hosted tests are superseded.
- **#116 desktop application, PR open:** branch `feat/desktop-windows-app` from main `831612c`. The impact note is on [#116](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/issues/116). Architecture, build, signing and update path: [DESKTOP_APP.md](roadmap/DESKTOP_APP.md).
  - **Shape:** Electron 45.4.1 around the unchanged Next.js server.
    - **Persistence:** the workspace is saved to a per-user file, atomically, with a previous copy, daily backups and recovery.
    - **Local service:** a utility process on 127.0.0.1 with an allow-listed environment. The window pairs itself; CSRF, the credential store and the session gate are unchanged.
    - **PDFs:** printed with Electron's Chromium after the unchanged route gates.
    - **Window and quit:** a single instance; hardware acceleration off; closing stops the session and keeps its counters.
    - **Pages:** the welcome workflow page, the website's `/download` entry (no link until an approved release is recorded) and the preview banner.
  - **Hosted code removed:** sign-in, cloud keys, Postgres, their routes and `pg`.
  - **Installers** (all unsigned, private UAT, outside Git):
    - **0.1.0**, from `476e71d`: the pre-fix artifact, never relabelled. Its record is on the PR and in REPORT.md section 33.
    - **0.1.1:** an update-path test build only.
    - **0.1.2**, from `82b7751`: installed-app UAT done 27 November. It does **not** contain the #118 fix.
    - **0.1.3**, from `6e87cb5`: 78 of 78 installed checks, #118 confirmed fixed ([checkpoint](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/117#issuecomment-7223289932)).
    - **Since the 30 November reset none of these files is available** unless a backup is verified; their records are on PR #117.
  - **Tested on Windows 11 Home 10.0.26200 only (the build machine). No clean-machine test.**
    - The 68 installed-app checks ran on 0.1.0. The 0.1.2 UAT is a separate, current record. Both are my own reported results; Codex hasn't repeated them independently.
    - No real Claude request was made, and no public download is approved.
- **Incident, 24 November:** the computer froze during the first visible desktop-window test of an unpacked Electron 45 build (hybrid AMD/NVIDIA laptop, 2022 NVIDIA driver). The owner forced a restart.
  - **The cause is unconfirmed.** A graphics-driver hang is a hypothesis only.
  - **Mitigations, not guarantees:** hardware acceleration is off. Later automated checks ran off-screen with `--disable-gpu` and a watchdog, and nothing froze again. That doesn't show a freeze can't recur, and those scripted checks were not a recovery test of the incident.
  - **Evidence** was kept outside Git (`evidence/pr116-desktop-2026-11-24/incident-and-run-logs/`, REPORT.md section 33); unavailable since the 30 November reset unless a backup is verified.
  - **A second incident followed on 29 November** (a kernel error during the 0.1.4 first launch; see the current checkpoint). Installer and Electron testing no longer runs on the Gateway.
- **Separate follow-ups (unchanged, not in #116):**
  - [#114](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/issues/114): final-PDF pagination. The Client Profile section overflows onto a near-blank page, and footer numbers don't match the PDF's pages.
  - **The restriction-confirmation finding:** re-entering an unchanged restricted list records nothing (`ListQuestion` in `src/components/profile/DiscoveryQuestionnaire.tsx`). It needs an explicit "Confirm existing restrictions" followed by separate review. Restrictions stay enforced throughout.
  - Also: database TLS `verify-full` (now moot unless hosted returns), the "1 analyses" pluralization, and code signing before any public release.
- **Desktop demo: implementation, production verification and rehearsal are complete.** The recording package (PR #100: docs and ten synthetic captures only) holds the production evidence, a second fresh-profile rehearsal of the walkthrough, the narration outline and the capture checklist: [D5_RECORDING_PACKAGE.md](roadmap/D5_RECORDING_PACKAGE.md); its merge is recorded on PR #100 and [#57](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/issues/57). **The owner's next task is to record and edit the video** of the scripted, synthetic demo. The R25 scorecard stays empty; no usability claim.
- **Delivered contracts to build on (store/backup v11, PR #110):** scope, alternatives and the shared desk evaluator (D1/D2); versioned models and sleeves (D2a); append-only approved versions, one meeting-view/PDF template and server re-gating (D3); the context-bound agent with preview and explicit Add, labelled demo/test/live modes (PR #110: Claude-only AI recommendations with recorded origins; Portfolio checks), and local onboarding with a user-owned key (D4). Earlier detail: [history (28 October)](CLAUDE_HANDOFF_HISTORY_2026-10-28.md), [history (16 November)](CLAUDE_HANDOFF_HISTORY_2026-11-16.md).
- **Remaining work (concise):**
  - **Owner decisions:** counsel's clearance of Stratovell (#35); [#85](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/issues/85) secret scanning and push protection; [#87](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/issues/87) PDF-route abuse controls; Vercel access (its settings remain unread); closing PR #80 as superseded.
  - D5: the R25 study itself (when participants exist); deferred mobile findings [#92](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/issues/92), [#93](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/issues/93), [#97](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/issues/97) (draft PR #98 parked); the secrets and exposure gate items before any publication.
  - Agent: the 27-trial evaluation and real-model browser checks (budget unapproved; one owner-operated run has passed); finding 3's pairing policy; [#83](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/issues/83); [#84](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/issues/84).
  - Other: #76. Real-client use still requires #59.
- **Next action (pickup order, saved 27 November 2026; superseded by "Next pickup" at the end of this file).** Steps 1 and 2 got as far as Codex's pass at `6e87cb5` and the 0.1.3 build and installed checks ([checkpoint](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/117#issuecomment-7223289932)). The owner's hands-on UAT wasn't done. Steps 3–5 are unchanged:
  1. **Codex reviews the #118 fix on PR #117** at the head named in the PR description. Address its findings, each with a regression test written first.
  2. **Only after that review passes, and on the owner's instruction:**
     - Build private UAT **0.1.3** in a new version folder. Keep 0.1.0–0.1.2 and their records.
     - Re-run the installed recovery stage (including a default restore during a load problem) and a short smoke test. The owner authorizes the controlled launches: no GPU, the watchdog, one isolated data folder.
     - Then the owner's UAT, ideally on a second, clean Windows computer. The checklist is outside Git: `evidence/pr117-uat-0.1.2-2026-11-25/DESKTOP-UAT-CHECKLIST-0.1.2.md`. Record failures; fix nothing silently.
  3. **Separately, when the owner's Vercel re-verification is available:** the authorized production rollback.
     - Set Production `COPILOT_MODE=demo` and redeploy `831612c`.
     - Then run the keyless check: the site must be scripted, and hosted credential, session and analysis operations must be refused, also with an existing signed-in cookie.
     - Record it on #116 and PR #115. Delete nothing.

     This step doesn't block steps 1 and 2.
  4. **Release decisions (owner):** code signing (a certificate, purchased only on the owner's instruction); where installers are published; when `src/domain/desktopRelease.ts` records an approved release; counsel's clearance of the name (#35).
  5. **Only then:** the recorder update and a free labelled rehearsal on the desktop build; separate approval before any real Claude analysis (the USD 5 take is still **unapproved**); the cut review before replacing the Windows voice.
  - Merge, publication of an installer, announcement, paid requests, re-recording, mobile and MCP work all need the owner's explicit instruction. Keep #114 and the restriction finding separate. Preserve all originals, recordings, voiceover packages, the stash, worktrees, `launch.json` and browser data. See "Next task" in [CLAUDE_COMMANDS.md](roadmap/CLAUDE_COMMANDS.md).
  - **Publication decisions stay open:** #35, [#85](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/issues/85), [#87](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/issues/87). The R25 study and the 27-trial paid evaluation remain unperformed.
- **Limitations carried forward:** replacements stay within one account and its cash currency; alternatives and library entries can't be deleted; no reserve conversion helper. D2a has no manager feeds, verified offerings, automatic funding sales, fee aggregation or nested models. D3 versions are local records, not tamper-proof books and records. Readiness labels, but doesn't refuse, an approved action outside a version's scope. All 25 R-plans remain Planned or partial; no scope issue closes.
- **Preserved:** accepted values, FX and source dates, every readiness and final-PDF gate, legacy recommendation effects, #59 privacy, backup and agent requirements.

## Working agreements

- One active implementation branch/coherent task. Preserve other files, the stash and existing work; do not reset or clean. If the previous command already created work, reconcile/reuse it.
- Current holdings are observed data. Draft actions, action approval, prose inclusion and version approval are distinct. Use one shared evaluator; preserve source/currency/date, FX, funding, incomplete-import, missing-value, link/currency-review and approval gates.
- Trace the minimum contract before changing it (impact note first: [checklist](CONTRACT_IMPACT_CHECKLIST.md)); test financial/state examples first. Iterate with focused checks, self-review and fix blockers together, then run the required final typecheck/full tests/eval/build and relevant browser/PDF checks. Keep baseline assertions; no recapture to hide regressions. CI remains enabled.
- Include plan/checkpoint docs in the feature PR. Stop for Codex review; merge/deploy only when owner-authorized and pinned to the reviewed head. Record releases on the PR/issue, not a new release-only docs PR.
- Public mode stays scripted/synthetic, with no live API key or real client information. Follow [PII_PROTECTION.md](roadmap/PII_PROTECTION.md) / #59 and [AGENT_EVALUATION.md](roadmap/AGENT_EVALUATION.md). Paid live evaluations need an explicit budget. No provider/model/spend/name decision is implied by routine coding authority.
- No installer or Electron testing on the Gateway (two incidents: 24 and 29 November). Desktop builds, installs and launches run on a hosted Windows machine with fictional data, or on a second, clean computer for the owner's hands-on UAT.
- Preserve browser data before opening Atlas for mutation tests; restore exactly, keep test data synthetic/private and stop task-owned servers. Third-party PDFs stay out of git; the private UBS fixture remains ignored and its two tests may skip in CI.
- Development models: Sonnet 5.5 for routine work; Opus 5.5 at High effort for financial/domain, migration and security decisions. Development guidance only, never Atlas's runtime model or API settings.

## Context budget and history

Keep this file to the latest checkpoint, rules and next command (roughly 100 lines or fewer). Move superseded notes to a same-directory history file when needed rather than appending every release forever. Earlier checkpoints are preserved in [CLAUDE_HANDOFF_HISTORY_2026-10-24.md](CLAUDE_HANDOFF_HISTORY_2026-10-24.md), [CLAUDE_HANDOFF_HISTORY_2026-10-28.md](CLAUDE_HANDOFF_HISTORY_2026-10-28.md), [CLAUDE_HANDOFF_HISTORY_2026-11-16.md](CLAUDE_HANDOFF_HISTORY_2026-11-16.md), [CLAUDE_HANDOFF_HISTORY_2026-11-17.md](CLAUDE_HANDOFF_HISTORY_2026-11-17.md) and [CLAUDE_HANDOFF_HISTORY_2026-11-20.md](CLAUDE_HANDOFF_HISTORY_2026-11-20.md), [CLAUDE_HANDOFF_HISTORY_2026-11-23.md](CLAUDE_HANDOFF_HISTORY_2026-11-23.md), [CLAUDE_HANDOFF_HISTORY_2026-11-24.md](CLAUDE_HANDOFF_HISTORY_2026-11-24.md); the D2 release record is on [PR #75](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/75) and the licensing correction in [LICENSING.md](../LICENSING.md). Do not load them automatically.

For the next package read [the delivery plan](roadmap/DEMO_DELIVERY_PLAN.md), [the command playbook](roadmap/CLAUDE_COMMANDS.md), the shared implementation rules and only the needed plan/code contracts. Start from [CLAUDE.md](../CLAUDE.md); for financial or persisted-state changes use the [contract impact checklist](CONTRACT_IMPACT_CHECKLIST.md). All 25 plans remain linked from [ROADMAP.md](../ROADMAP.md), not prerequisites to read in full each session.

## Next pickup (saved 30 November 2026, after the re-review issues of `2327b44` were fixed)

### 1. Re-review the hosted-run scripts (read-only)

Review this commit's `desktop/uat/`, `tests/uatHarness.test.ts`, `tests/uatUpgradeWorkspace.test.ts` and the fixture, with `.github/workflows/desktop-upgrade-uat.yml` (unchanged since `2327b44`). Check the three re-review issues and the four earlier findings above, and also:
- the triggers: never on a pull request or ordinary push;
- the GitHub-hosted-only guards in the workflow and the driver;
- that installers are never uploaded;
- that every launch is hidden, uses `--disable-gpu`, the test provider and an explicit data folder, and runs under the phase watchdog.

### 2. Run it on GitHub's hosted Windows runner (only on the owner's instruction)

- **Start it:** push the reviewed test-script commit to a new branch named `uat/windows-upgrade/<date>` (for example `git push origin <reviewed-sha>:refs/heads/uat/windows-upgrade/2026-12-01`). Alternatively, once the workflow file is on the default branch, use "Run workflow" with that SHA as `expected_head`. The 0.1.4 application is always built from `001c4c6`, whatever the test-script commit. **Never on the Gateway:** no local build, install or launch of either version.
- **The run:** about 1.5–2.5 hours on `windows-2025`.
  1. Three clean checkouts and `npm ci`.
  2. The harness and fixture tests, and the generator against `6e87cb5`.
  3. Both unsigned builds, then their static checks. The 0.1.3 hash is compared with `be0af605…` for information.
  4. The installed upgrade.
  5. A results artifact `desktop-upgrade-uat-<run id>`: `SUMMARY.md`, `results.json`, static-check JSON, `network-coverage.json` and samples, the saved workspaces by stage, app logs, any `failures/<phase>/` evidence and fictional PDFs. No installers.
- **Afterwards:**
  - Post a summary comment on PR #120 with the run link, the three SHAs, both installer hashes, pass/fail counts by phase, the network statement and any failure or halt, and record it here.
  - Record failures; fix nothing silently. A failed check is a finding to review, not something to tune the script around.
  - Delete the `uat/windows-upgrade/…` branch only when the owner says so.
- **Limit:** the runner's hardware isn't the Gateway's. A pass there doesn't show the Gateway is safe, and doesn't replace the owner's hands-on UAT on a second, clean computer.
- **Still needs the owner's explicit instruction:** starting the run, packaging for release, signing, publication, merge and deployment.
