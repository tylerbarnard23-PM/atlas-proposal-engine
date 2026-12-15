# Unified readiness: evidence (13 December 2026)

Fictional Okafor household, from statement upload with some discovery questions unanswered. Isolated origin `readiness.localhost:3977`, production build (`next start`). Runner: `run.cjs <before|after> <desktop|mobile>`.

## Before (`before-desktop/`, `before-mobile/`, branch at `aa893ef`)
- Pill: "Final PDF: 3 to resolve". Each page's banner: "3 items left before the final PDF".
- Dashboard, PDF Preview and Review also show a second count, "17/20" checks passed.
- PDF Preview's lock reads "3 items to resolve"; Review's line "3 readiness items to resolve first".
- The side menu carries per-page numbers beside the banner's numbered list.

## After (`after-desktop/`, `after-mobile/`): 6/6 checks on each device
| Check | Desktop | Mobile |
|---|---|---|
| One count: pill and panel on Dashboard, Proposal Builder, PDF Preview and Review | 3 everywhere | 3 everywhere |
| Required items grouped by stage, in order | Client, Portfolio, Proposal | same |
| The panel lists exactly the counted items | 3 items, count 3 | same |
| Optional items separate and not counted | Optional (2) | Optional (2) |
| No per-page numbers in the side menu | 0 | 0 |
| A Fix link opens the page that resolves it | /client-profile | /client-profile |

Screenshots: `*-01-dashboard`, `*-02-proposal-builder`, `*-03-pdf-preview`, `*-04-review`, `*-05-pill-open`, `*-06-panel-open` (one reason and the optional list opened), `*-07-fix-link-landing`. Page text is saved beside them (`*.txt`).

Inside Optional, the numbers of open questions and answers to review varied by one between runs (3 and 7, or 2 and 8) depending on how many answers the scripted goals step saved before moving on. The required count was 3 in every run.
