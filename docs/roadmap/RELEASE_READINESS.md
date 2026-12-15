# Release readiness: PRs #143 to #165 (feature freeze, 15 Dec)

The release candidate is `claude/release-candidate`: the reviewed stack head `a04a5c9` (PR #165) plus the release-blocking corrections listed here. Nothing else changes in the source tree. The runbook is [RELEASE_RUNBOOK.md](RELEASE_RUNBOOK.md) and the isolated real-Claude rehearsal is [REAL_CLAUDE_REHEARSAL.md](REAL_CLAUDE_REHEARSAL.md).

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

## Release review results

- **Security review** of the integrated diff (connector and OAuth, share projection, `/api/security-data`, final-PDF gates, client isolation, SQL): no release-blocking defect.
  - Non-blocking notes:
    - `/api/security-data` and OAuth client registration take requests without sign-in, a mild load surface. The security-data route is off by default.
    - Some free-text brief fields are shared as the advisor wrote them, which is intended.
- **Correctness review** (persisted state v11 to v13, backups, reprints, discovery, references, MCP retries and stale decisions, limits 12/6/40, candidates, exposure, restriction checks, isolation): the two defects above. Everything else it checked was sound.
- **Migration rehearsal** on an isolated PostgreSQL 16 database, with the released code and the release code: see [RELEASE_RUNBOOK.md](RELEASE_RUNBOOK.md) and `docs/evidence/release-rehearsal-2026-12-15/`.
