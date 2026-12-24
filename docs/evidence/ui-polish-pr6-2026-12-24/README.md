# UI polish PR 6: consent and connector presentation (8n, 8p), 24 December

Fictional data only: the Okafor household from PR 5's journey (two fictional statements, guided discovery). Each build
ran on its own `*.localhost` origin, with its own PGlite connector database and the test provider. The scripted OAuth
client stands in for Claude, and Claude's callback is intercepted. No real Claude call was made, and no metered one.

| Build | Code | Origin |
| --- | --- | --- |
| Before | PR 5 build (its consent page, share step and connection steps are as on d833ed4) | `http://pr6b.localhost:3994` |
| After | this branch | `http://pr6a.localhost:3996` |

## Results

| | Before | After |
| --- | --- | --- |
| Consent page, What Claude will receive to Show the exact data (words) | 445 | 401 |
| In-app share step: times "What Claude will receive" is shown | 2 | 1 |
| In-app share step, up to Show the exact data (words) | 500 | 452 |
| Consent page lists | one list, then Free text and Never shared | Shared, Shared under a label, Never shared |
| Two-entries note on a production address | none | names both addresses and says which to keep |
| Checks passed, desktop / iPhone 13 | 8/8, 11/11 | 9/9, 12/12 |

Both builds fit the phone width on every screen checked.

The Stratovell AI connection steps were shown twice per run. First on the run's own address, where no note appears.
Then with the connector status answering as `https://stratovell.vercel.app/api/mcp`, through a browser-side route
for `/api/connector` only. That is the only way to show the production-address note on a local build. Who may connect
is still decided by the server, and nothing was sent to either production address.

## Screenshots (`shots/`)

`<before|after>-<desktop|phone>-…`:

- `connect-local`, `connect-primary`: How to connect Claude on the run's own address, and as the Stratovell address.
- `consent`: the whole consent page, opened by the scripted client.
- `in-app`, `in-app-preview`: after a target change Claude hasn't seen, the share step with **What Claude will
  receive** open.

## Scripts (`scripts/`)

| Script | What it does |
| --- | --- |
| `okafor-setup.cjs <desktop\|phone> <port> <statementsDir> <outDir>` | PR 5's `complete.cjs`, with `ORIGIN` settable and `STATE_OUT` saving the browser storage at the end. Its own 8c checks are PR 5's and fail on a build without PR 5; they are not PR 6 evidence. |
| `sharing.cjs <before\|after> <desktop\|phone> <origin> <okafor.state.json> <outDir>` | Opens the connection steps, then the consent page (measured). It shares, and the scripted client exchanges its code; the token is never printed or kept. Then it changes a target and opens the in-app share step. |

The statements are `docs/evidence/discovery-confirm-next-2026-12-20/statements/okafor-*.pdf` (fictional).
`sharing-*.txt` and `sharing-*.json` are each run's checks and measurements, including the consent text.
