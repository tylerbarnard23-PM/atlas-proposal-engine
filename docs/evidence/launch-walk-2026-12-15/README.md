# Launch product-completeness walk, 15 Dec 2026

The advisor journey on the release candidate with the launch configuration: Use in Claude on, no in-app Claude
(`COPILOT_MODE` unset, so the scripted example), `STRATOVELL_SECURITY_DATA` unset (OpenFIGI identifiers only for new
candidates; SEC EDGAR and N-PORT never asked; no holdings lookup). Fictional Okafor household only. The connector's
test client stands in for Claude, so no model ran and nothing was paid for.

Run on a production build (`next start`) against a throwaway local PostgreSQL database:

```bash
bash docs/evidence/launch-walk-2026-12-15/launch-run.sh . stratovell_launch docs/evidence/launch-walk-2026-12-15/launch.cjs <outDir> desktop
```

and the same with `mobile`. The only outside call is one keyless OpenFIGI mapping for the candidate VXUS.

## Result

| | Desktop | Mobile |
|---|---|---|
| Journey checks | 34 passed, 0 failed | 34 passed, 0 failed |
| Sideways scroll on any of the 18 screens, in any of 3 states | none | none |
| Page errors | none | none |
| Client names or account numbers reaching the test client | none | none |
| OpenFIGI VXUS | FIGI BBG001F8JPC4, no issuer, no industry, no price | same |

`d-results.json` and `m-results.json` list every check; `d-log.txt`/`m-log.txt` are the run logs.

## The sweep

`launch.cjs` opens 18 advisor screens (introduction, clients, the four stages and the firm pages) in three states: a
first visit, the Okafor household after version 1 is issued, and a new empty client. Each screen's text is kept in
`*-pages.json` with any match for setup or technical wording (SEC, EDGAR, GICS, OpenFIGI, N-PORT, provider,
placeholder, "not configured", API key, test client, coming soon …). The regulator disclaimer ("not affiliated with …
the SEC, FINRA") is a required disclosure and is excluded before matching.

The matches left are deliberate:

| Where | Text | Why it stays |
|---|---|---|
| Introduction, Proposal › Prepare | "no GitHub account or API key" | Tells the advisor nothing needs configuring |
| Assumptions & disclosures | "[Firm] is a placeholder …", "Mock and Fallback Data" | The firm's own disclosure template and an optional disclosure |
| Proposal, after the run | "Fictional MCP test client (test client)", "scripted example" | The test client stands in for Claude in this run; a real Claude conversation shows its own name |

## Fixed during the walk (all before these runs)

- Proposal: the in-app "Run the scripted example" ask box and suggestion chips are hidden unless an in-app Claude
  analysis can run (or the sample).
- Proposal: "Other connection options … isn't offered on this site" is hidden; it appears only where another
  connection is actually offered.
- Recommendations empty state: the hosted-demo wording and a redundant Open Stratovell AI button are replaced by
  "share this engagement with Claude … or write your own" when Use in Claude is on.
- Settings: the deployment-configuration line, the "Scripted demo · no model" AI connection card and the
  `localStorage` code tag are gone; AI connection shows only where an in-app Claude applies.
- Goals: "What a live analysis sends to Anthropic" shows only where an in-app analysis can run; "Earlier profile fields
  (kept for compatibility)" shows only where a version approved before discovery prints them.
- Candidate review: a lone "My own classification" radio is gone; a candidate no public source classifies says the
  classification is the advisor's.
- Version exposure (Deliver and the advisor record): dimensions nothing records (industry, issuer country) are left
  out with one sentence saying so, instead of empty tables; a version whose classifications came from SEC EDGAR keeps
  its "SEC SIC" title and note.
- Introduction: the "API key: Available now" card shows only where the site offers hosted analysis; the heading is
  "Work with Claude".
