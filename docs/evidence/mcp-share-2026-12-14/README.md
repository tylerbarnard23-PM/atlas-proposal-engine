# PR 5a: how holdings are named in a share (consent page)

Fictional sample household only. Run in the cloud against a production build of `claude/mcp-evidence` with the real connector, an isolated PostgreSQL database (`stratovell_accept_mcp5a`), the fake analysis provider (no Claude call) and an isolated `connector.localhost` origin.

`consent-accept.cjs <outDir> <desktop|phone>`: 19 checks per device, **19/19 on desktop (1360×900) and 19/19 on phone (iPhone 13)**.

| Check | What it shows |
|---|---|
| Default | "Keep every holding unnamed" is selected; the preview names nothing |
| Choosing to name | The holdings in scope are listed (24 in the sample); with none ticked the page says the share stays unnamed |
| One ticked | "1 of 24 holdings named."; the preview says "Named by you … Holding 1 as Apple Inc."; the exact data records `security_specific` |
| Layout | No sideways scroll; the choice sits inside its card (a phone overflow from the browser's default fieldset width was found here and fixed) |
| After sharing | The test client's `get_scope_overview` and `get_portfolio_overview` show Apple Inc. by name, no other holding's name and no Stratovell ID |
| Errors | None on the page |

Screenshots: `d-*` desktop, `p-*` phone. 1 default, 2 naming chosen, 3 one holding named.

## Capacity facts (R16)

`capacity-accept.cjs <outDir> <origin>`: restores the fictional Okafor v11 backup (`../discovery-screens-2026-12-14/okafor-existing-client-v11.json`) on an isolated `*.localhost` origin against a production build, then opens Client › Goals. **8/8: 4 on desktop (1360×900), 4 on phone (iPhone 13)** (`capacity-results.txt`).

| Check | What it shows |
|---|---|
| Panel | Seven facts beside "Ability to absorb losses", headed "calculated, not scored" |
| Missing input | The v11 backup predates the newer answers: those facts say "Can't calculate" and name the answer, never zero |
| Recorded answer | The reviewed "no need" answers give 0.0% with the formula and the answers used |
| Layout | No sideways scroll; no page errors |

Screenshots: `desktop-capacity-facts.png`, `phone-capacity-facts.png`.
