# Cloud evidence: fixes for Codex's reviews of #124 (`b1f1f45`, then `d0b3771`)

Recorded on 1 December 2026 in a Claude Code cloud container, nothing on the owner's computer. Fictional data only; no Anthropic request.

## Set-up

- **The app:** the built app (`next start`) on the isolated origin `http://hosted.localhost:3975`.
- **Server settings:** hosted mode with the isolated test provider (`COPILOT_LIVE_PROVIDER=fake`), local test sign-in, PGlite, and no `ANTHROPIC_*` variables.
- **Browsers:** fresh Playwright profiles at desktop (1360×900) and phone (iPhone 13) sizes.
- **Fictional workspaces:**
  - "Fictional Allocation Client", the advisor's own;
  - an edited copy of the seeded household that keeps its client ID `cli_blackwell` (Codex's case);
  - a client whose brief leaves "Ability to absorb losses" undiscussed.

  Each was seeded in the app's own compact JSON, so the byte-for-byte checks compare like with like.
- **Script:** [`evidence-run.cjs`](evidence-run.cjs).

This supersedes the parking checks in [first-visit-2026-12-01](../first-visit-2026-12-01/README.md). That evidence stays as the record of `b1f1f45`.

## Results: 30 of 30 checks passed ([`results.json`](results.json)), rerun on 2 December 2026

| Codex finding | What was checked | Captures |
|---|---|---|
| 3 (landing) | **Try a sample proposal** opens the fictional proposal preview (`/pdf-preview`) with the sample banner, on desktop and phone. A first visit saves only the sample's own keys; no workspace of the visitor's is created. (Loading `/` used to create one; the workstation chrome, which loads the store, is now loaded only on pages that show it.) | [c1 desktop](c1-sample-proposal-desktop.png), [c1 phone](c1-sample-proposal-phone.png) |
| 1 | **The edited household (same client ID) is the advisor's work.** The landing page offers to resume it by its own name, and the sample opens fresh beside it. An edit in the sample is saved only to the sample. **Start a new client** in the sample asks to leave the sample first and does nothing when declined. **Return** opens the edited household byte for byte as it was. | [c2](c2-returned-edited-household.png) |
| 2 | **A second sample tab left open after Return.** It says the sample was left in another tab and still saves only to the sample. An edit there leaves the restored engagement byte for byte the same, while an edit in the engagement tab is saved to the engagement. Reloading the stale tab opens the engagement with that edit. | [c3](c3-stale-sample-tab.png) |
| 3 | **Prepare → Add → Review and approve in the actual UI, on desktop and phone.** After Add, **Review and approve** is the primary action, in the first screen, with the count. It links to exactly those actions on Recommendations, where the advisor approves them. | [c4 desktop](c4-after-add-desktop.png), [c4 phone](c4-after-add-phone.png), [c5](c5-approved.png) |
| 3 | **A clarifying question.** **Answer the question** is primary and quotes the question. It opens Client objectives at that question, below the top bar. | [c6](c6-question.png), [c7](c7-question-in-objectives.png) |

| December 2 re-review | **Start your own engagement, through the actual links, on desktop and phone.** A first-time visitor goes from the landing page to the sample, then the banner's **Start your own engagement**, then **Start your own engagement**. Nothing of theirs was saved before the click; they land on a blank client profile, never the fictional household. A returning advisor is offered **Return to** their engagement, which opens byte for byte as saved; the start page reached directly keeps it. (The store now records whether a workspace was saved when the tab loaded, before its first save.) | [c8 desktop](c8-start-own-blank-desktop.png), [c8 phone](c8-start-own-blank-phone.png) |

Unit tests cover the rest: `tests/sampleSession.test.ts` (16) uses the real store, with separate module instances standing in for tabs, and `tests/firstVisit.test.ts` (17) covers the step precedence. An unadded preview still goes stale on any workspace change; the rule is unchanged and covered by those tests, because a browser tab's store doesn't follow edits made in another tab.

Screenshots are scaled down to half size.
