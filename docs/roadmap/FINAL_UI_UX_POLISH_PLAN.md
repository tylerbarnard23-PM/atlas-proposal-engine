# Final UI/UX polish: consolidated implementation plan

Status: **approved by the owner on 24 Dec 2026; implementation in progress.** Prepared 23 Dec from `main` 7809724 (PR #183 released). Committed on `feat/final-ui-ux-polish` from `main` 17dc0ec (PR #184 released) after the GitHub and Vercel renames were verified.

**How it is delivered:**
- The seven PRs are implemented one after another, in the owner's order: PR 1 to PR 7.
- Each is a draft PR from its own branch into `feat/final-ui-ux-polish`, with tests written first, the full checks, desktop and mobile acceptance evidence, and an independent Codex review before the next PR starts.
- Nothing from this plan is merged to `main`, deployed or recorded as a demo until the owner has reviewed the integrated result.

## Scope

This plan covers:
- the 17 findings from ChatGPT's review of Video 2 (8a–8i) and from the genuine Claude.ai acceptance test of plugin 0.1.2 (8j–8q);
- the earlier backlog items they overlap (1–7, 9);
- two observations from the 23 Dec production acceptance of #183 (O1, O2).

The source is [POST_MIGRATION_BACKLOG.md](POST_MIGRATION_BACKLOG.md).

**Goal.** An advisor who has issued a proposal can prepare, review, approve and deliver the next one without hunting for the next step, without confusing history with the working proposal, and without client documents that read like an internal AI log. The result should be suitable for the LinkedIn demonstration.

**Constraints (unchanged):**
- **No change to the safeguards:**
  - Every readiness, approval, reconciliation, valuation, funding, tax, privacy, consent and historical-version safeguard stays exactly as strict.
  - Presentation may change; the gates may not.
- **One evaluator.** Every figure shown comes from the existing engines (`proposalEngine`, `allocationDesk`, `complianceEngine`, `recommendationLinks`). No second calculation path in a page, the PDF or the Copilot.
- **Frozen contracts:**
  - `STORE_VERSION` stays 13.
  - No database migrations.
  - No new infrastructure or paid services.
  - No change to the connector's authorization boundaries.
- **Compatibility names are not renamed:**
  - browser-storage keys, `atlas-workspace-backup`, legacy cookies and credential identifiers;
  - `PRODUCTION_ORIGIN` and `package.json` `name`.
- **Impact notes.** Any PR that touches a persisted or financial contract (PR 5, PR 7) writes its `CONTRACT_IMPACT_CHECKLIST` note first.
- **No wider redesign.** The navy/gold identity and existing primitives stay. The four stages (Client, Portfolio, Proposal, Deliver) stay.
- **Testing:** fictional households only; cloud only; nothing on the Gateway; no metered Claude calls. The genuine Claude.ai retest is ChatGPT's.

## Finding map

| # | Finding | Overlaps | PR |
|---|---|---|---|
| 8a | One clear next action in recommendation review and approval | 1, 2 | PR 2 |
| 8b | Distinguish returned drafts, outdated proposals, shared updates and revised proposals | | PR 1 |
| 8c | Remove duplicate **Prepare proposal with Claude** buttons | | PR 5 |
| 8d | Simplify questionnaire guidance and progress indicators | | PR 5 |
| 8e | Allocation-desk draft-status wording; hide misleading empty agent traces | | PR 4 |
| 8f | Client-facing language separate from internal advisor/AI wording; no repeated group rationale or irrelevant boilerplate | 6, 7 | PR 3 |
| 8g | Unmatched numerical claims in client proposals; transaction funding vs planned withdrawal funding | 8q | PR 3 (wording), PR 4 (claims) |
| 8h | Hydration responsiveness, statement-table density, client-list names after restore | 3, 4 | PR 7 |
| 8i | Shorter LinkedIn demonstration of the genuine Claude.ai flow | 9 | After the release (owner instruction) |
| 8j | Make **Prepare the next proposal** the obvious step after a version is issued | | PR 1 |
| 8k | Historical recommendations read as history, separate from the working proposal | | PR 1 |
| 8l | Approval dialog shows the same figures as the preview | | PR 2 |
| 8m | Every readiness/approval message has one next action and a button that performs it | | PR 2 |
| 8n | Shorter consent presentation (shared / masked / never shared, no repeated lists) | | PR 6 |
| 8o | Concentration instruction and retained securities stay in sync | | PR 5 |
| 8p | Explain the duplicate connector entries (0.1.1 vs 0.1.2) | | PR 6 |
| 8q | Show unsupported numerical claims plainly beside the claim, with what to do | 8g | PR 4 |
| O1 | After an approval, a shared-fact change offers "Approve version N+1" before "Share the update with Claude" | 8b | PR 1 |
| O2 | The draft card flags leg amounts quoted in group titles (e.g. USD 325,000) as unsupported | 8q | PR 4 |
| 5 | Workspaces live only in the browser that created them | | Documentation only (known product limit) |

## Pull requests, in recommended order

Each PR is a focused draft PR from `feat/final-ui-ux-polish`. Each runs typecheck, the full tests, eval, build, desktop and mobile Okafor journeys and a Codex review before the next starts. Click counts are measured on `main` before the PR, from the same fictional starting backup, and recorded after it.

### PR 1 (Priority 1): Repeat proposals and history (8j, 8k, 8b, O1)

**Dependencies:** none (builds on #183's Start a new proposal).

**Changes:**
- Deliver, after a version is issued, and the client home show **Prepare the next proposal** as the primary action. It names the version that stays as approved and uses #183's existing confirmation, not a second path.
- Recommendations from issued versions are grouped under "From version N (approved …)", muted and collapsed by default, with a version badge. Working-proposal recommendations come first.
- One status vocabulary for Claude's work is shown on the draft card, Recommendations and the share status: Draft returned, Out of date (an earlier update), Update shared (Claude hasn't read it), Revised.
- O1: when shared facts or targets change after an approval, the next step says both what changed and the order, for example "Share the update with Claude, then approve version 3". The advisor can still approve directly. Precedence comes from the existing `proposalStatus` engine, not a page rule.

**Acceptance:**
- From the Okafor backup with version 1 issued, **Prepare the next proposal** is reachable in one click from Deliver and from the client home.
- Version 1's recommendations never appear in the working list or in Include all eligible. They appear only in the collapsed history group, and version 1 reprints unchanged.
- Each of the four Claude states shows the same label in all three places (unit test over `proposalStatus`, plus a browser check).
- After an approval and a target change, the next step mentions sharing the update.

**Expected gain:** no search for how to start a second proposal (21 Dec), and no confusion between version 1's trades and the new ones (23 Dec acceptance).

### PR 2 (Priority 1): Review and approval around one next action (8a, 8l, 8m; backlog 1, 2)

**Dependencies:** PR 1 (the history group changes what the review list shows).

**Changes:**
- Recommendation review shows one primary action at a time (Include, Approve version N, or the single blocking fix). Secondary actions move into an overflow menu.
- The approval dialog shows the preview's allocation, funding summary and trade count from the same evaluator call, so the advisor sees exactly what is approved.
- Reject and reopen become one action each from the card, with no detour through the list.
- Every readiness and approval message is audited for one next action and a button that performs it, and repeated messages are folded. Messages come from `complianceEngine`/`readinessTasks`.

**Acceptance:**
- The dialog's figures equal the preview's for the Okafor v2 case: the same rounding source and the same 60.0/35.0/5.0.
- No two buttons on the review screen perform the same action.
- Clicks from "draft returned" to "version approved" for the Okafor v2 case fall by at least a third against the `main` baseline.
- Each message in the audit table (committed with the PR) has an action target that a browser test follows.
- Every existing approval and readiness test passes unchanged.

**Expected gain:** this addresses the owner's 21 Dec finding ("too complex") directly, and makes rejecting and reopening faster (23 Dec).

### PR 3 (Priority 1): Client-facing PDF language (8f, 8g wording; backlog 6, 7)

**Dependencies:** none. It can run in parallel with PR 1–2.

**Changes:**
- The client proposal no longer prints advisor- or AI-workflow wording:
  - no "Claude suggests:", "Stratovell calculated:", "Revised after the advisor shared update N" or `holding.H1`-style references;
  - the full wording stays in the advisor record.
- A group's rationale is printed once per group, not under every trade.
- Boilerplate that doesn't apply to the version is dropped. For example, a funding note is left out when no trade needs funding.
- Transaction funding (sales that pay for purchases) and a planned client withdrawal are described separately and never combined.

**Acceptance:**
- The PDF text of the Okafor v2 client proposal contains none of the listed internal phrases (text-extraction test).
- Each group's rationale appears once.
- The advisor record keeps the full wording, citations and fingerprint.
- Snapshot reprints of versions approved before this PR are unchanged, byte for byte, apart from the generation timestamp. A frozen version's wording is part of the version.

**Expected gain:** a client document fit to hand over and to show in the demonstration.

### PR 4 (Priority 2): Claude's draft presentation and numerical claims (8e, 8q, 8g claims, O2)

**Dependencies:** PR 3 (shared wording rules).

**Changes:**
- Allocation-desk draft statuses use the PR 1 vocabulary. Empty agent traces are hidden, not shown as blank steps.
- A figure Claude cites that Stratovell can't match is marked beside the claim. The mark says what to do: edit the wording, or confirm the source.
- O2: amounts that equal one of the decision's own leg amounts, or their sum, are recognised as supported. Only figures unmatched by both the engine results and the decision's legs are flagged. This changes the figure checker's support set, not the engine.

**Acceptance:**
- For the Okafor v2 decision, USD 325,000, 274,904, 267,337 and 7,567 are no longer flagged.
- A deliberately invented figure in the rationale is still flagged, and the flag says what to do.
- An unmatched figure never reaches the client PDF unflagged: either the advisor has edited the wording, or the figure prints from the advisor record only.

**Expected gain:** fewer false warnings, so the real ones are noticed.

### PR 5 (Priority 2): Questionnaire and preparation (8c, 8d, 8o)

**Dependencies:** none for 8c and 8d. 8o needs a contract impact note first, because discovery answers and retained securities are persisted and shared.

**Changes:**
- Every **Prepare proposal with Claude** button but one is removed: the stage's primary action.
- The questionnaire shows one progress indicator and one line of guidance per section.
- 8o: setting a security to Keep in the concentration instruction adds it to the securities to retain, and the reverse. Both views edit one stored fact, so the share can't carry conflicting instructions.

**Acceptance:**
- One **Prepare proposal with Claude** per screen (browser check).
- Marking Microsoft as Keep in either place updates the other, and the next share's evidence carries one consistent instruction (unit test on the share projection).
- Existing discovery and retained-security tests pass.
- Backups made before this PR restore with the same answers.

**Expected gain:** the 23 Dec acceptance's two-place edit becomes one, and the preparation screens get quieter.

### PR 6 (Priority 2): Sharing and connector presentation (8n, 8p)

**Dependencies:** none.

**Changes:**
- The consent page and the in-app share step show three short lists (Shared, Masked, Never shared) without repeating them. The exact-payload consent and the masking stay as they are.
- The install instructions and the Stratovell AI page explain that Claude.ai may list two Stratovell entries during the migration (the 0.1.1 connector at the legacy address and the 0.1.2 plugin connector), which one to keep, and how to remove the other.

**Acceptance:**
- The consent text for the Okafor share is shorter than on `main` (measured) and still lists every masked and never-shared field.
- Every consent and isolation test passes unchanged.
- The instructions name both addresses correctly.

**Expected gain:** a shorter first-share experience, and fewer support questions during the migration.

### PR 7 (Priority 3): Responsiveness and restore (8h; backlog 3, 4)

**Dependencies:**
- A contract impact note for the backup change: an additive optional field, with the `atlas-workspace-backup` identifier unchanged.
- No `STORE_VERSION` change.

**Changes:**
- The landing page's first actions respond before hydration completes: progressive enhancement, or a visible pending state instead of a dead tap.
- The statement table has a compact density.
- Backups carry the client-list display name, and restore applies it.
- On a phone, the client preview on `/pdf-preview` fits its frame. Today the letter-width document is clipped at the frame's right edge. Observed during PR 3's acceptance: `docs/evidence/ui-polish-pr3-2026-12-24/screens/mobile-3-client-preview-recommendations.png`.

**Acceptance:**
- A tap within the first second on the landing page either acts or shows that it is pending.
- A backup made before this PR restores as today.
- A backup made after this PR restores the renamed client-list name.
- Backup format tests and the migration rehearsal pass.

**Expected gain:** a responsive first impression, and restores that don't need a second rename.

## After the PRs (not implementation)
- **Backlog 5** (browser-only workspaces): document it as a known limit in the README and in the demonstration script. No sync feature is added.
- **8i and 9:** re-render the video's closing card with the new address, then the shorter LinkedIn demonstration. Only after the release, and only on the owner's instruction. Not recorded in this phase.
- **Genuine Claude.ai retest:** ChatGPT conducts it independently after PR 1–4 are released.

## Recommended order and dependencies

```
PR 1 ──► PR 2
PR 3 ──► PR 4
PR 5 (8c, 8d first; 8o after its impact note)
PR 6
PR 7 (after its impact note)
```

Priority 1 (PR 1–3) is what the LinkedIn demonstration depends on. PR 4–6 improve trust and polish. PR 7 can follow the demonstration if time is short.

## Review focus (risks the tests must pin)
1. **A presentation change that alters a gate.** Each PR keeps every existing readiness, approval and consent test unchanged and green.
2. **Frozen versions changing their print.** PR 3's wording rules apply to new versions only. Older snapshots reprint as approved.
3. **A second calculation path.** The PR 2 dialog figures and the PR 4 support set come from the existing engines and the decision record, never from a page.
4. **Persisted-data compatibility.** PR 5's 8o and PR 7's backup field restore older backups unchanged.
5. **Mobile.** Every PR runs the Okafor journey on a phone viewport. No primary action may sit below an overflow without a visible label.
