# Four-stage navigation evidence (Task 3), 13 Dec 2026

These are browser checks of the fictional Okafor household on an isolated origin, `stages.localhost:3978`. They use a production build (`next start`), on desktop at 1440 x 900 and on mobile at 390 x 844 (iPhone emulation). No saved workspace was touched, and no Claude call was made.

Run: `$S/stage-run.sh <worktree> <desktop|mobile> <before|after>`, which calls `run.cjs <out> <device> <mode> <origin>`.

## Before (`claude/unified-readiness` at c7106bd)
- A 16-entry sidebar sits beside every page. On mobile it is hidden, with no menu to reach it.
- Screenshots `before-*/`: onboarding, Home, Client Objectives, Client Profile, Accounts, Claude, Recommendations, Review, PDF preview.

## After (`claude/four-stage-navigation`), 11/11 on desktop and 11/11 on mobile
1. Prepare with Claude, at the end of onboarding, opens the Proposal stage (`/engagement/proposal/claude`).
2. The rail opens the four stages: Client, Portfolio, Proposal, Deliver. Each is marked current when open.
3. Each stage screen shows exactly one next step, with one button.
4. No stage scrolls sideways at 390 px.
5. Home (wordmark) and Firm sit in the top bar. Firm shows its 4 pages: Firm & Branding, Disclosures, Exchange rates, Settings. Firm has no next step.
6. 14 old addresses land on their stage, with query and anchor kept. This includes the Claude review link `/copilot?share=grant_demo_x&update=1`, `/use-in-claude/share`, `/accounts-assets?review=1` and `/client-objectives#client-discovery`.
7. A legacy `#client-discovery` anchor scrolls into view.
8. Home, the Firm pages and onboarding keep their addresses.
9. The next step names its destination ("Open Profile"). On arrival it reads "Show me" and focuses the page heading.
10. Following the next step moves through the stages as each item is done:
    - "Complete the client profile";
    - then "Confirm values for 8 holdings";
    - then "Approve a recommendation and include it in the PDF".

    The readiness count falls from 3 to 1.
11. Deliver keeps the final PDF locked. The count comes from the shared evaluator ("Final PDF: 1 to resolve").

The `after-*/` folders hold the screenshots, `*-log.txt` and `*-results.json`.

## Not shown here
- The journey stops at recommendation approval. Approving a recommendation, approving a version, issuing the final PDF and presenting all need Claude or advisor drafting. Task 6's evidence covers those with the scripted connector client, and the approval and PDF gates are unchanged here.
