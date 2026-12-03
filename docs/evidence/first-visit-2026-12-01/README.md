# Cloud evidence: the first visit, "Try a sample proposal" and the Stratovell AI page (#123, part 1)

Recorded on 1 December 2026 in a Claude Code cloud container, nothing on the owner's computer. Fictional data only.

## Set-up

- **The app:** the built app (`next start`) on the isolated origin `http://hosted.localhost:3975`.
- **Server settings:**
  - hosted mode with the isolated test provider (`COPILOT_LIVE_PROVIDER=fake`; no model and no Anthropic request);
  - local test sign-in (`STRATOVELL_DEV_SIGNIN=1`);
  - PGlite;
  - no `ANTHROPIC_*` variables.
- **Browsers:** fresh Playwright profiles at desktop (1360×900) and phone (iPhone 13) sizes.
- **The returning browser** was seeded with a fictional engagement, "Fictional Allocation Client" (one USD account, a reviewed brief).
- **Script:** [`evidence-run.cjs`](evidence-run.cjs).

## Results: 48 of 48 checks passed ([`results.json`](results.json))

| What was checked | Captures |
|---|---|
| **What crawlers and link previews read.** `/` is server-rendered with the product story and **Try a sample proposal**. It is indexable, with a canonical address, Open Graph and Twitter previews and an image. It has no workspace data. App pages are `noindex`. `robots.txt` keeps crawlers off `/api/`, and the sitemap lists only `/`. | [head](a0-public-html-head.txt) |
| **A clean first visit, desktop.** Try a sample proposal is in the first screen. It opens the fictional sample (nothing to park) with its banner. Its goals, and its proposal in PDF Preview, are reviewed still marked as the sample. **Start your own engagement** ends the sample on a blank client. | [a1](a1-landing-desktop.png), [a1 full](a1-landing-desktop-full.png), [a2](a2-sample-dashboard.png), [a3](a3-sample-goals.png), [a4](a4-sample-proposal-preview.png) |
| **A clean first visit, phone.** Try a sample proposal is in the first screen. | [a5](a5-landing-phone.png) |
| **A returning browser.** **Resume Fictional Allocation Client** is offered. The sample parks the engagement byte for byte, and the banner names it. **Return** restores it byte for byte, with nothing left parked. | [a6](a6-landing-returning.png), [a7](a7-sample-returning.png) |
| **The public `/copilot?q=…` link, fresh, desktop and phone.** **Create a proposal with Claude**, with **Connect with an API key** as the primary action in the first screen. Its one-line note covers GitHub sign-in and Anthropic billing before the click. The fictional sample is offered in the first screen, without sign-in. The question is prefilled. The client and its included accounts appear once. The sample answer keeps its "Scripted example" label. | [a8 desktop](a8-copilot-fresh-desktop.png), [a8 phone](a8-copilot-fresh-phone.png), [a9](a9-copilot-sample-answer.png) |
| **The same engagement after connecting.** Connect → local test sign-in → **Set a spending limit**, in place → **Prepare proposal**, with the data and cost summary beside it. The question and the engagement survived setup. **Review proposal** appears once the draft is back and goes to it. Nothing was added or approved. The primary action is in the first screen at phone width. | [a10](a10-copilot-set-limit.png), [a11](a11-copilot-ready.png), [a12](a12-copilot-review.png), [a13](a13-copilot-connected-phone.png) |
| **A question kept through GitHub sign-in.** It comes back in the box once, from this tab's `sessionStorage`. GitHub itself isn't reachable here, so the return was emulated. | — |

Screenshots are scaled down to keep the folder small.
