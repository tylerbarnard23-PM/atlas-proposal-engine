# Release readiness: PRs #143 to #165 (feature freeze, 15 Dec)

The release candidate is `claude/release-candidate`: the reviewed stack head `a04a5c9` (PR #165) plus the release-blocking corrections listed here and the launch configuration of 15 Dec (below). The runbook is [RELEASE_RUNBOOK.md](RELEASE_RUNBOOK.md) and the isolated real-Claude rehearsal is [REAL_CLAUDE_REHEARSAL.md](REAL_CLAUDE_REHEARSAL.md).

## Release corrections

Each correction has a failing test first. All are on the release branch after `a04a5c9`.

### 1. Industry coverage names its whole base (owner instruction)

- **Before:** the coverage sentence said "of single-company holdings", but since #165 the base also counts holdings with no recorded security type.
- **Change:** wording only, plus an additive `untyped` flag on the coverage and `base` on the evidence register's industry coverage. The calculation is unchanged.
- **Consumers:**
  - `ExposureSection` (sentence);
  - `exposureCoverageText` (version exposure and the advisor record);
  - `evidenceRegister` (additive field, so no tool-description or `TOOLS_VERSION` change).

### 2. Approved versions stay current when a classification is recorded

**Impact note, written before the code change.**

- **Finding (release review):** `snapshotStatus` compares a fresh capture with the version. A capture includes `inputs.classifications` whenever the workspace holds a record for one of the version's holdings. A version approved before any classification was recorded has none. Recording one later, for example when automatic enrichment runs on opening Portfolio › Exposure, makes the version read "Changed after approval" with an empty list of parts. Delivery status and the next action move back, although holdings, values and actions are unchanged.
- **Contract:** the comparison rule for approved versions. It is the same rule the file already applies to every other later marker (`clientBrief`, `riskAssessment`, `recordLayout` and the rest): a version that froze none of a part is compared without it.
- **Change:**
  - `snapshotStatus` drops `classifications` from the live capture when the version has none.
  - `PARTS` gains "security classifications". A version that did freeze classifications names that part when a record for one of its securities changes, instead of showing an empty list.
- **Unchanged:**
  - the version's frozen contents, its fingerprint and its reprints;
  - readiness and the final-PDF gate (`issuanceProblems` re-checks the version's own record);
  - the capture made at approval.
- **Consumers:**
  - `src/app/review/page.tsx` (Changed after approval);
  - `latestVersionFacts` (`useNextAction`, `engagementSummary`);
  - `tests/approvedSnapshot.test.ts`.

### 3. Years to first need never treats an unanswered retirement question as no need

**Impact note, written before the code change.**

- **Finding (release review):** the `years_to_first_need` capacity fact read the retirement answer without the strict rule every other fact uses. An Unknown, Declined or not-discussed retirement answer, or an earner with no target year who isn't retired, was skipped. With a planned withdrawal over 3 years, the fact read 3 years, and Claude could cite it as calculated, although the client might retire sooner.
- **Contract:** the file's own rule, "a fact whose input is Unknown, Declined or not discussed can't be calculated and says which input".
- **Change:**
  - retirement goes through the same strict `answer()` as the other inputs;
  - an earner with no target year who isn't retired stops the calculation with the reason.
  - Liquidity was already strict.
- **Consumers:**
  - the capacity facts display beside the capacity assessment;
  - the evidence register and the connector share (`capacity.years_to_first_need` becomes not available, with a reason, where an input is missing);
  - `tests/capacityFacts.test.ts`.
- **Unchanged:** the formula and the six other facts.

## Launch configuration (owner, 15 Dec, after the freeze)

The owner revised the launch requirements: no technical configuration for the advisor. Details, the contract impact note and tests are in [LAUNCH_CONFIGURATION.md](LAUNCH_CONFIGURATION.md).

- **SEC off, kept behind the scenes.** With `STRATOVELL_SECURITY_DATA` unset, SEC EDGAR, SIC and N-PORT are never asked and no SEC contact is needed. The code, tests, data structures and recorded provenance stay; `live` mode still works as before.
- **OpenFIGI identifier mapping on by default**, for new investment candidates only, keyless. Validated live ([evidence](../evidence/openfigi-live-2026-12-15/README.md)): tickers correct, about 140 ms a lookup, 25 a minute respected, 24-hour cache, ambiguous and not-found answers stay honest, outages report "couldn't be checked". Candidate review and the approved investment universe are unchanged.
- **Product completeness.** Every advisor screen walked on desktop and phone; unavailable options, setup wording and empty exposure tables are hidden conditionally ([evidence](../evidence/launch-walk-2026-12-15/README.md)).

## Codex review of 7a98738: impact note (written before the fix)

Codex found two defects in [#166](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/166) on `7a98738`. Both are confirmed in the code.

- **P1. Category restrictions aren't enforced again before approval and issuance.** `legRestriction` runs only when Claude's group is selected (`groupPaper`). The approval guards (`guardApproval`, `approveAllRecommendations`, the Recommendations page and `bulkApproval`) use `isExploratory`. Readiness and issuance use `approvedLegProblems` → `legProblem`. Neither checks category restrictions on a holding already owned. So a purchase added before the advisor recorded a restricted category can still be approved and issued.
- **P2. Reviewed candidates' classifications are missing from exposure.** A reviewed candidate's classification is kept on `destination.candidate.review.classification`. `evaluateExposure` looks positions up only in the holdings and the classification list, so a proposed-only candidate has no security type and no industry. This affects the working paper, Portfolio › Exposure and the advisor record.

**Fix (narrow):**
- **P1:** one engine rule, `purchaseRestriction`: `legRestriction` with the current classification, counting only `blocked`. `unchecked` stays a warning, as on selection. It is applied:
  - in `approvedLegProblems` (readiness: dashboard, PDF Preview, final-PDF route, Copilot, version creation);
  - in a new `approvalRestriction` used by every approval path.
- **P1, historical versions:** an approved version's own readiness (`snapshotReadiness`, `frozenVersion: true`) doesn't apply the new rule. A version approved earlier reprints and issues as approved.
- **P2:** `evaluateExposure` takes the decision's records (optional). A proposed-only position whose candidate the advisor has reviewed reads the reviewed asset class, security type and industry, labelled as the advisor's entry, or "verified" when SEC EDGAR was the source. An unreviewed candidate stays unclassified.

| Area | Impact |
|---|---|
| Engine and ordering | **Affected:** `allocationProposal.ts` (`purchaseRestriction`, `approvalRestriction`, `approvedLegProblems`) and `exposureEngine.ts` (candidate records). No calculation or order changes; only an eligibility check and exposure labels |
| Desk and previews | **Evidence:** the working paper (`groupPaper`) gets the group's legs, so a reviewed candidate's industry appears before and after |
| Store paths | **Affected:** `guardApproval` and `approveAllRecommendations` refuse a restricted purchase, its strategy and the other legs of its group. Unapprove, reject and delete are unchanged. Holdings never change |
| Readiness | **Affected:** `evaluateWorkspaceReadiness` takes `classifications` (optional; without them, asset-class and security-type restrictions still apply from the holding). Passed by the browser hook, the final-PDF route (from the request's state, shape-checked), `workspaceReadiness` (version creation), the engagement summary and the Copilot snapshot. `snapshotReadiness` is unchanged (frozen) |
| Copilot | **N/A for the contract:** no tool input or output changes, and `TOOLS_VERSION` is unchanged. `propose_allocation` already reports a blocked group through the working paper. `check_readiness` uses the shared evaluation, so it now reports a restricted approved purchase |
| Backups | **N/A:** no persisted shape changes |
| Transitions | **Evidence:** a classification corrected after approval changes the readiness result live, never an approved version |
| Alternatives | **N/A:** per-record and per-group checks |
| Money semantics | **N/A:** no amounts, currencies or dates change |
| Privacy and authority | **Unchanged:** Claude's `get_exposures` keeps its inputs, so nothing new is shared. Advisor approval only becomes stricter |

**Production data:** category restrictions and candidates are new in this release, so no production workspace or approved version contains either. Nothing released is reinterpreted.

**Regression tests first:** `tests/codexReview166.test.ts`. They must fail on `7a98738` before the fix.

**Result:** 8 of its 10 tests failed before the fix. The other two cover behaviour that must stay: version 1 still issues, and an unreviewed candidate stays unclassified. All 10 pass after the fix. The Recommendations card now shows "Restricted, not approvable" with the reason, and Approve all doesn't count the record.

**Security review of the launch commits (`eb29389`..`7a98738`) and this fix:** no material finding.
- The only new outbound path, keyless OpenFIGI, is reached solely through the authenticated connector's `resolve_security`. It sends the identifier only, gives up after 10 s and caches at most 2,000 public answers.
- `/api/security-data` still refuses lookups in the launch default (503 `security_data_off`). Its new `GET` returns one boolean.
- The final-PDF route takes the request's classifications only after a shape check, and they can only make the gate stricter.

## Workspace loading failure: impact note (written before the fix)

**Defect (launch-blocking, owner 15 Dec).** The app can stay on "Loading workspace…" forever, in production (`507048f`) and in this release candidate (`12b225e`). This blocks the owner from exporting a backup.
- Reproduced in a cloud browser on both builds when the saved workspace text can't be parsed or can't be migrated (for example, a `state` that isn't an object, or a recommendation list holding `null`).
- Cause: zustand's persist runs the loader, which throws. It then calls `onRehydrateStorage` with `(undefined, error)`. Our callback only handles success (`state?.setHasHydrated(true)`), so `hasHydrated` stays false and `ClientOnly` waits for ever.
- A second defect, found while reproducing: on both builds, a saved workspace whose `state` is `null`, `{}` or not an object loads as the fictional sample household, and the first save then writes the sample over the original text.

**Contract change (persisted workspace, all consumers):**
1. **What counts as a readable save.** A saved workspace is readable only if its text parses and holds `{ state, version }`, where `state` is an object with a `client` object and `version` is a number. Anything else is a loading failure, never a substitution. Every build since v1 saves the whole state, so a real save always has `client`.
2. **Nothing is written after a failure.**
   - Once this tab fails to load its workspace, `tabSync` refuses every write to that key: store saves, backup restores and their rollbacks, and `removeItem`. It also stops adopting other tabs' saves.
   - The saved text stays exactly as it was. Only a full reload tries again.
   - The engagement registry is not touched by this change; the release candidate's existing adoption step already leaves an unreadable workspace unlisted rather than rewriting it.
3. **What the advisor sees.**
   - Instead of the endless spinner, every `ClientOnly` page shows **"Your saved workspace couldn't be opened"**, with **Download saved data** and **Try again** (a reload).
   - The download is the browser's original text for every Stratovell key (`atlas-proposal-engine*`, `stratovell-*`), byte for byte, inside a dated JSON wrapper. Nothing is parsed, migrated or sanitised, and nothing is sent anywhere.
   - The screen says plainly that nothing was changed or deleted, and that sample data was not loaded in its place.
4. **Anything else that stalls loading** (a script error before the app starts, for example) is covered by a small static fallback.
   - If a "Loading workspace…" placeholder is still on screen after 15 seconds and the app hasn't marked the workspace loaded or failed, the page offers the same download and reload.
   - The fallback is plain inline script in the root layout, so it works even when the app bundle can't run.
5. **Unchanged.**
   - A successful load, including the additive migrations v11→v13 that the release-candidate upgrade runs, writes the migrated workspace exactly as before.
   - Cross-tab guards, the newer-version guard and the deleted-engagement marker behave as before.
   - Backups, financial calculations, readiness gates and the final-PDF route do not change.

**Rollback note.**
- Once a workspace has been opened by this release (store v13), a rollback to `507048f` (store v11) treats it as saved by a newer version. That build shows the workspace but refuses to save it, via the existing newer-version guard. Nothing is lost.
- Rolling forward again restores normal saving.

**Consumers checked:**
- `tabSync.storage` (getItem, setItem, removeItem), `tabSync.replace`, `freshen`, `revert`;
- the persist `onRehydrateStorage` and `migrate` path;
- `ClientOnly` and the other `hasHydrated` readers (`Topbar`, `StageNav`), which keep their loading state while the recovery screen shows;
- `restoreWorkspace`, `startNewClient` and the client dialogs' writes (all go through `tabSync`);
- the engagement registry adoption (`ensureAdopted`).

**Result:**
- The 15 new tests in `tests/workspaceLoadFailure.test.ts` all failed on `12b225e`.
- After the fix, 20 pass, including the top bar and clients-list follow-ups found in the browser.
- Cloud browser runs on the rebuilt release candidate:
  - Unparsable, unmigratable, null and empty saves each show the recovery screen with no endless wait.
  - **Download saved data** returns the original text exactly.
  - **Try again** fails the same way, and the saved text stays byte-identical throughout.
- **Upgrade 507048f → release:** run on one origin and one browser profile.
  - Production 507048f saved two workspaces at version 11.
  - The release then opened them in two tabs at once. Both were ready, the client, accounts and holdings were byte-identical, the saves were upgraded to version 13, and both appear on Clients.
- **Rollback:** 507048f then opened the upgraded workspace, showed its existing newer-version notice and wrote nothing.
- **Static fallback:** with every app script blocked, the fallback appeared at 15 s and its download matched exactly. A healthy page never shows it.

## Release review results

- **Security review** of the integrated diff (connector and OAuth, share projection, `/api/security-data`, final-PDF gates, client isolation, SQL): no release-blocking defect.
  - Non-blocking notes:
    - `/api/security-data` and OAuth client registration take requests without sign-in, a mild load surface. In the launch default the route refuses lookups and makes no outside request.
    - Some free-text brief fields are shared as the advisor wrote them, which is intended.
- **Correctness review** (persisted state v11 to v13, backups, reprints, discovery, references, MCP retries and stale decisions, limits 12/6/40, candidates, exposure, restriction checks, isolation): the two defects above. Everything else it checked was sound.
- **Migration rehearsal** on an isolated PostgreSQL 16 database, with the released code and the release code: see [RELEASE_RUNBOOK.md](RELEASE_RUNBOOK.md) and `docs/evidence/release-rehearsal-2026-12-15/`.
