# Four-stage navigation (redesign Task 3)

Status: design and impact note, written before code. Stacked on Task 2 (`claude/unified-readiness`, #147).

## Today (measured on c7106bd)
- A left sidebar of 16 entries in 6 groups. It is hidden below the `md` breakpoint, so a phone has no menu at all.
- The Okafor journey crosses about 11 of those pages. Claude's question and draft sit under "Stratovell AI", away from Recommendations and Review.
- There is no single next step. Each page explains itself in its own lead paragraph.

## What changes
- **Primary navigation is four stages: Client, Portfolio, Proposal, Deliver.** A stage rail under the top bar shows the household and the four stages, with done and current states. Stages are not gates: any stage can be opened.
- **Each stage is one screen with a few sections.** The sections render today's page modules unchanged, so no capability is lost and no calculation is duplicated.

  | Stage | Sections (address) | Today's page |
  |---|---|---|
  | Client | Goals (`/engagement/client/goals`), Profile (`…/profile`) | Client objectives, Client Profile |
  | Portfolio | Accounts (`/engagement/portfolio/accounts`), Statements (`…/statements`), Statement check (`…/workbench`) | Accounts & Assets, Import Center, Statement Workbench |
  | Proposal | Claude (`/engagement/proposal/claude`), Recommendations (`…/recommendations`), Allocation (`…/allocation`) | Stratovell AI, Recommendations, Allocation desk |
  | Deliver | Approve & present (`/engagement/deliver/review`), PDF (`…/documents`), Contents (`…/contents`) | Review & present, PDF Preview, Proposal Builder |

  `/engagement/<stage>` opens the stage's first section.
- **Sections use path segments, not a query parameter.** Stratovell AI and Recommendations already read `?view=`, `?q=`, `?share=`, `?update=`, `?focus=` and `?saved=`, so a stage never adds or removes a query key.
- **Next-step rail.**
  - It shows one next action with one button. "Show me" scrolls to and focuses the item when it is on this screen; otherwise the button opens the right section.
  - It also shows the readiness count from Task 2, by stage.
  - On a phone it is a bottom bar.
  - The next action comes from `nextAction()` (`src/engines/nextAction.ts`), a pure function of the store, the Task 2 readiness view and the approved versions:
    1. no holdings: "Upload the client's statements" (statement-first onboarding);
    2. otherwise the first required readiness item, in stage order;
    3. otherwise "Approve version N";
    4. otherwise "Generate version N documents";
    5. otherwise "Present version N".
- **Home and Firm stay reachable without competing.**
  - The wordmark opens Home (the engagement dashboard).
  - A Firm link in the top bar opens Firm settings: Firm & Branding, Assumptions & Disclosures, Exchange rates and Settings. These four pages share a small section switcher.
  - None of them is a stage, and none is redirected.
- **Legacy addresses keep working.** `src/lib/legacyRoutes.ts` maps every replaced page to its stage and section, and `next.config.ts` turns the map into temporary redirects. The query passes through unchanged, and the browser keeps the `#anchor`. Examples:
  - `/copilot?share=<id>&update=1` → `/engagement/proposal/claude?share=<id>&update=1` (Claude review links and the consent page's return).
  - `/client-objectives#client-discovery` → `/engagement/client/goals#client-discovery`.
  - `/accounts-assets?review=1` → `/engagement/portfolio/accounts?review=1`.
  - `/use-in-claude` and `/use-in-claude/share` go straight to the Claude section, with no second hop.
- **Readiness links go straight to the stage.** Task 2's panel, pill menu and rail turn their links into stage addresses with `stageHref()`. Internal links elsewhere still use the old paths and are redirected; moving them is cleanup (Task 9).

## What doesn't change
- Every page's content, store reads and writes, engines, readiness gates, approval, final-PDF route, approved versions and reprints.
- Statement-first onboarding (`/onboarding`, `/onboarding/goals`).
- The landing page, the sample's own pages (`/sample/…`), the consent page (`/oauth/…`), the meeting view and the PDF render routes. They keep their own layouts, outside the workstation.
- Saved workspaces. Nothing persisted changes, and there is no store migration.
- The connector and its review URL (`reviewUrl` still builds `/copilot?share=<id>`, which redirects).

## Contract impact
- **URL contract:** old addresses redirect (307, not cached as permanent). Query and anchor are preserved; each replaced route is tested.
- **No financial, persisted, connector or PDF contract changes.**
- **Consumers checked:**
  - the sidebar (removed), Topbar, Workstation and AppShell;
  - the Task 2 readiness links;
  - the onboarding links;
  - the Claude review links and the GitHub sign-in return (`/copilot`);
  - the `/insights` redirect;
  - the client-profile hash forwarder;
  - Copilot's and Recommendations' own `history` updates, which keep the current path.

## Tests (written first)
`tests/legacyRoutes.test.ts`:
- every replaced route maps to a stage and section;
- the query passes through untouched, including `share`, `update`, `view` and `q`;
- the Firm pages, Home, onboarding, the sample and the PDF routes are not redirected;
- the redirect list matches the map;
- `stageHref()` rewrites readiness links.

`tests/nextAction.test.ts`: the order above, using the real readiness view and version status.

The browser checks run on an isolated `stages.localhost` origin, on desktop and mobile:
- every old route lands on its stage with query and anchor intact;
- the Okafor journey runs from statement upload through the four stages;
- one next action shows per screen;
- "Show me" focuses its target;
- there is no horizontal scroll at 390 px.
