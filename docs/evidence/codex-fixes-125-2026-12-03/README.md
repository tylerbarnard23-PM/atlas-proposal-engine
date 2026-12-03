# Cloud evidence: Stop sharing and Share the update act on the share being viewed (#125)

Fixes for [Codex's re-review of `d2945da`](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/125#pullrequestreview-6171328484). Recorded on 3 December 2026 in a Claude Code cloud container, nothing on the owner's computer. Fictional data only. No Anthropic request and no real Claude conversation.

## Set-up

The set-up is the same as [stratovell-ai-fold-2026-12-02](../stratovell-ai-fold-2026-12-02/README.md):

- **The app:** the built app on `http://connector.localhost:3976`.
- **Server settings:** Use in Claude switched on for this local check only, with PGlite and a throwaway key ring; no `ANTHROPIC_*` variables.
- **Claude's side:** a labelled loopback MCP test client stands in for Claude. Each share in the journeys below is a separate consent in the visitor's browser.
- **Devices:** desktop (1360 × 900) and phone (iPhone 13 emulation), in fresh browser contexts.
- **Script:** [`evidence-run.cjs`](evidence-run.cjs), run as `node evidence-run.cjs <this folder> desktop|phone`. `ONLY=<letter>` runs a single journey.

## Results: 46 of 46 on desktop, 46 of 46 on phone ([`results.json`](results.json))

- **Journeys A, B and C (34 checks):** rerun unchanged from [codex-fixes-125-2026-12-02b](../codex-fixes-125-2026-12-02b/README.md) as a regression check.
- **Journeys D, E and F (12 checks):** new. Each uses two shares of the same proposal, A and the newer B.

| # | What was checked | Desktop | Phone |
|---|---|---|---|
| D1 | **Codex's case 1.** The final PDF is issued with share A, then a newer share B is authorized. Reopening A's review link marks **only A's row "Currently viewing"**, and the main action is Stop sharing. | [d-d01](d-d01-viewing-a-issued.png) | [p-d01](p-d01-viewing-a-issued.png) |
| D2 | **The main Stop sharing button stops A.** A's token is refused (401), B's still works, B stays listed, and the address still names A. | [d-d02](d-d02-stopped-a.png) | [p-d02](p-d02-stopped-a.png) |
| D3 | B is still usable: its Review link opens its proposal, now marked "Currently viewing". | | |
| E1 | Viewing A, with both drafts returned: only A's row is marked, and A's draft can be added. | [d-e01](d-e01-viewing-a.png) | [p-e01](p-e01-viewing-a.png) |
| E2 | **Codex's case 2.** **Stop in A's own row** clears A's draft, groups and Add button at once, and says the share was stopped. There is no navigation, focus change or reload, and the address still names A. | [d-e02](d-e02-stopped-a.png) | [p-e02](p-e02-stopped-a.png) |
| E3 | A later focus check keeps A stopped and its draft cleared. | | |
| E4–E5 | **Stopping A leaves B usable.** A's token is refused while B's works. B stays listed with Review and Stop sharing, its proposal opens, and Add adds B's action. | | |
| F1 | Viewing A after the engagement changed, **the main Share the update sends the update to A, not to the newer B.** A's client brief changes and B's doesn't. | | |
| F2–F3 | **Stopping B while viewing A keeps A's draft.** A's new draft is still shown and addable, and A is still marked. B's token is refused while A's works. | [d-f01](d-f01-stopped-b-viewing-a.png) | [p-f01](p-f01-stopped-b-viewing-a.png) |
| F4 | **Actions already added are kept.** After Add, stopping A clears its draft from the page. The added actions stay in the working draft, unapproved, and the next step is Review and approve. | [d-f02](d-f02-stopped-a-kept-added.png) | [p-f02](p-f02-stopped-a-kept-added.png) |

**Against the previous head (`d2945da`):** D, E and F fail.

- **E:** no row is marked (E1). After Stop in A's row, the stopped state never appears and A's draft stays on the page (E2).
- **F:** Share the update goes to the newer B, not A (F1).
- **D:** no row is marked (D1), and the main Stop never stops the share being viewed.

## Unit regressions

- `tests/stratovellAiFold.test.ts`:
  - `currentShare` with an opened share returns A even when B is newer. A stopped, expired or foreign opened share returns none, with no fallback to B.
  - Stopping the share being viewed clears its draft and sets "stopped". Stopping another share doesn't, and a later refresh keeps it stopped.
  - Both Stop buttons report a confirmed stop to the page.
- `tests/firstVisit.test.ts`: only the viewed row is marked "Currently viewing" and keeps its Stop sharing button; with no review link open, no row is marked.
