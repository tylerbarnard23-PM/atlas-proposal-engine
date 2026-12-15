# PR 8 evidence: the Okafor household end to end (15 December 2026)

This is the 12-step acceptance in [EVIDENCE_BASED_PROPOSALS.md section 11.7](../../roadmap/EVIDENCE_BASED_PROPOSALS.md), run on desktop (1360 px) and on a phone (iPhone 13).

- **Fictional data only.** The household, the advisor, the firm and the statements are fictional.
- **The scripted test client stands in for Claude.** It speaks to the real connector (OAuth consent, then MCP tools over HTTP). No model or provider was called, nothing ran on the owner's Gateway, and nothing was deployed.
- **Isolated setup.** Each run has its own PostgreSQL database and the `proposal.localhost` origin.
- **Security data is `recorded`.** Synthetic responses are labelled as such, and no request left the server.

`okafor.cjs` prints one PASS or FAIL line per check. Each run writes `<d|m>-results.json`, `<d|m>-log.txt` and the screenshots, taken at deviceScaleFactor 2.

## The twelve steps and what each checks

| Step | Checked | Screens |
|---|---|---|
| 1 | Create the client and import a consolidated statement (two accounts) plus an individual statement (Quartzline, a fictional security with a synthetic SEC record) | `01-consolidated-review`, `02-statements-added` |
| 2 | Discovery is completed and reviewed. No risk level is preselected. Each concentrated position has an intent. Willingness and capacity carry rationales, and the overall assessment is the advisor's Moderate with a rationale | `03-discovery-complete`, `04-risk-assessment` |
| 3 | Opening Exposure records Quartzline's SEC SIC from the synthetic response, labelled "not real data". Real tickers stay Not available with the reason, and cash isn't looked up. The lookup sends identifiers only | `05-enrichment-status` |
| 4 | Industry (SEC SIC), never called GICS. Missing is Not available, never zero. A reload looks nothing up again. The advisor chooses the brokerage's eligible cash | `06-exposure-industry` |
| 5 | Private is the default. Security-specific sharing is chosen and recorded in the exact data; the preview names securities, not the client | `07-consent-security-specific` |
| 6 | `get_client_evidence` and `get_exposures` carry versioned refs (`ref@hash`) and the advisor's reviewed assessment, with no score | `mcp-evidence.json` |
| 7 | Claude's question becomes the next step on the Proposal screen. The advisor answers it on the card and shares it: Awaiting Claude | `08-question` |
| 8 | A new candidate resolves from public identifiers. A two-account decision with that candidate is accepted, but stays exploratory until the candidate is reviewed | `mcp-decision.json` |
| 9 | Both groups read as working papers. Show evidence names each cited fact's source ("you reviewed it on …"). Nothing is approvable before the candidate's review. Approve all leaves out test-client examples, so each is approved individually | `09-working-paper-evidence`, `10-candidate-review` |
| 10 | Deliver shows version 1's exposure from its frozen inputs. Both documents are issued: the client proposal (fingerprint, the strategy, "Moderate, documented by your advisor", never Claude) and the advisor record (Claude's reasoning labelled as Claude's, the Exposure page) | `11-version-exposure`, `12-version-1-issued`, `client-v1.pdf`, `record-v1.pdf` |
| 11 | Stop sharing: the token gets 401, and the version is unchanged | `13-sharing-stopped` |
| 12 | A second client has none of the Okafor data, share, proposal or classification. Back on Okafor, version 1 has the same fingerprint and sharing is still stopped | `14-clients`, `15-okafor-after-switch` |

Two checks run over the whole journey:

- **Privacy:** no text the test client received contains the household's names or account numbers (`mcp-texts.json`).
- **Layout:** no sideways scroll and no page errors.

## Reproduce

First build: `npm run build`. Then start the server on `http://proposal.localhost:3979` against a fresh, migrated database, with these settings:

- `STRATOVELL_SECURITY_DATA=recorded`
- `COPILOT_MODE=hosted`
- `COPILOT_LIVE_PROVIDER=fake`
- `STRATOVELL_DEV_SIGNIN=1`
- `STRATOVELL_CONNECTOR=1`

Then run:

```bash
NODE_PATH=<global node_modules with playwright> node docs/evidence/okafor-acceptance-2026-12-15/okafor.cjs <outDir> desktop
NODE_PATH=<global node_modules with playwright> node docs/evidence/okafor-acceptance-2026-12-15/okafor.cjs <outDir> mobile
```

`make-statement.evidence.mts` generates `statements/okafor-individual-quartzline-2026-11-30.pdf`, the fictional individual statement. The consolidated statement is the existing fictional one in `../statement-first-onboarding-2026-12-08/statements/`.
