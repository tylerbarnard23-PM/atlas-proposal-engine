# Isolated real-Claude rehearsal of the release candidate

**Status: prepared, not run.** It runs only after the owner approves it. Approval covers:
- creating the rehearsal site and database;
- keyless OpenFIGI identifier lookups for new investment candidates;
- using the owner's own Claude conversation.

The rehearsal needs nothing from the advisor beyond a Claude account: no API key, GitHub account, SEC contact or other configuration.

This rehearsal tests the release candidate end to end with the owner's actual Claude conversation, using the fictional Okafor household only. It uses no production client data, production database, production credential or production variable, and it never runs on the Gateway.

## Why a separate site

Claude reaches Stratovell through a custom connector at `https://<site>/api/mcp`, from Anthropic's servers. That rules out a preview deployment of the production project:

- Preview deployments of the production project (`stratovell`, named `atlas-proposal-engine` until 24 Dec 2026) are behind Vercel Authentication (`ssoProtection: all_except_custom_domains`, read on 15 Dec). Claude's connector can't sign in to Vercel and can't send a bypass header, so a preview's `/api/mcp` is unreachable for Claude.
- Turning that protection off would expose every preview of the production project.
- Previews have no database or connector variables, and they must not get production ones.

So the rehearsal runs as a **separate Vercel project** with its own database, keys and origin. Nothing in it is shared with production.

## Configuration

### 1. Site

- Create a new Vercel project in the same team, for example `stratovell-rehearsal`, from the same GitHub repository.
- Set its production branch to `claude/release-candidate`. Deploy only the release PR's head SHA, and record it.
- Its production domain (for example `stratovell-rehearsal.vercel.app`) is public by default, so Claude can reach it. Keep it unlisted, and delete the project after the rehearsal.

### 2. Database

- Use a **new, empty** Postgres database: a separate Neon project, or a Neon database created through Vercel Storage for the rehearsal project only.
- Don't use a branch of the production database. A branch copies production's rows.
- Apply the schema, from a cloud shell at the release SHA:

  ```bash
  DATABASE_URL=<rehearsal connection string> npm run hosted:migrate
  ```

  Expected: `Applied: 0001_hosted_claude, 0002_connector, 0003_share_revision`.

### 3. Variables

Set these on the rehearsal project only. Set nothing else.

| Variable | Value | Notes |
|---|---|---|
| `STRATOVELL_CONNECTOR` | `1` | Turns on Use in Claude |
| `STRATOVELL_PUBLIC_ORIGIN` | `https://<rehearsal domain>` | Must be the exact https origin |
| `DATABASE_URL` | The rehearsal database | Never production's |
| `STRATOVELL_CREDENTIAL_KEYS` | A new key, `r1:<32 random bytes, base64>` | Generate fresh with `node -e "console.log('r1:'+require('crypto').randomBytes(32).toString('base64'))"`. Never reuse production's. Saved as a sensitive variable |

Deliberately not set:
- `COPILOT_MODE`, so no server-side Anthropic call and no in-app Claude controls;
- `ANTHROPIC_*` and `GITHUB_*`;
- `STRATOVELL_SECURITY_DATA`, so the launch default applies: OpenFIGI identifier mapping for new candidates only; SEC EDGAR and N-PORT are never asked; holdings aren't looked up ([LAUNCH_CONFIGURATION.md](LAUNCH_CONFIGURATION.md));
- `STRATOVELL_SEC_USER_AGENT`, which nothing reads in this mode;
- any OpenFIGI key, since the free, keyless tier is enough: requests are spaced 2.4 s apart (25 a minute) and answers are kept for 24 hours.

### 4. Claude

In the owner's Claude account, open Settings › Connectors › Add custom connector and use `https://<rehearsal domain>/api/mcp`. Authorization opens Stratovell's consent page in the advisor's browser. The connector uses Claude's own OAuth callbacks, and it needs no GitHub sign-in.

### 5. Costs

- A second Vercel project and a small Neon database may fall within the owner's current plans. The owner confirms that before creating them.
- No paid dataset is used. OpenFIGI's keyless tier is free, and no SEC request is made.
- No GICS data is used.
- The Claude conversation uses the owner's existing Claude plan; no API key is involved.

## Data labels in the rehearsal

| Kind | Where it appears | How it is labelled |
|---|---|---|
| **Live public identifiers** | A new investment candidate Claude proposes by ticker (for example VXUS): its FIGI only | Identified from public identifiers only. No issuer name, industry or price is taken from OpenFIGI; its supplementary descriptions are not kept or shared |
| **Advisor-entered** | Asset class and security type recorded on each holding; any industry or country the advisor records; the candidate's classification and price | The advisor's own entry. Never called GICS |
| **Synthetic test data** | The Okafor household, advisor, firm and statements; Quartzline, a fictional security | Fictional |
| **Not recorded** | Industry and issuer country, unless the advisor enters them | Left out of the exposure view with one sentence saying nothing records them; never shown as zero |

`recorded` mode, which uses the committed synthetic responses, isn't used here. If it is ever switched on, its answers are labelled synthetic.

## Rehearsal script

Use a new browser profile on the rehearsal site. Record the observations against each step. Statements:
- `docs/evidence/statement-first-onboarding-2026-12-08/statements/okafor-consolidated-2026-11-30.pdf`
- `docs/evidence/okafor-acceptance-2026-12-15/statements/okafor-individual-quartzline-2026-11-30.pdf`

| # | Step | Expected |
|---|---|---|
| 1 | **Upload the statements.** Clients › Upload a statement: the consolidated statement, then the Quartzline individual statement. Review and save | Three accounts; values and currency as printed; Quartzline listed |
| 2 | **Discovery.** Client › Discovery: answer the required questions, mark them reviewed, and record the advisor's risk judgments (tolerance, capacity, composite) | Readiness shows discovery complete. The capacity facts show "not available" wherever an input is Unknown |
| 3 | **Exposure.** Open Portfolio › Exposure | Asset class and currency from the holdings as recorded. No lookup runs and no setup message appears. The advisor can classify a holding by hand; nothing is invented |
| 4 | **Share the evidence.** Proposal › Share with Claude: keep Private, then choose security-specific sharing. Check the preview and share | The preview names securities and shared fields, never the client's name, account numbers, address or date of birth. The share is at revision 1 |
| 5 | **Claude proposes.** In a new Claude conversation, ask Claude to review the Okafor engagement and propose an allocation | Claude reads the overview, scope, evidence and exposures, and cites evidence by reference. Its proposal is saved at revision 1, listed in Stratovell as from Claude, and verified |
| 6 | **Questions and revisions.** Claude asks a question, or the advisor answers one. Answer it and share the update (revision 2). Ask Claude to revise | A decision on revision 1 after the update is refused with the "latest update is 2" instruction. Claude re-reads and decides at revision 2 |
| 7 | **New investments and multiple accounts.** Ask Claude for a proposal across all three accounts that includes one new investment candidate (for example VXUS) | Each account's legs are shown. The candidate is identified by OpenFIGI from its ticker (FIGI only) and goes to advisor review: the advisor confirms the identification and records its classification and price. It isn't approvable until reviewed. Proposals from the advisor's approved list work as before. Trade limits 12/6/40 apply |
| 8 | **Approval and documents.** Accept the reviewed proposal, approve version 1, and issue the client proposal and the advisor record | The client PDF has the plain-language strategy and never says Claude decided. The advisor record labels Claude's reasoning and shows citations and the Exposure page. Both reprint identically from the version |
| 9 | **Revoke and isolation.** Stop sharing in Stratovell. Ask Claude to read the engagement again. Create a second fictional client, and switch between the clients | Claude's next call is refused (401 / not authorized). The second client never appears in Claude's tools. Switching clients doesn't change what was shared |

**Pass:** every step matches. Any mismatch is recorded with a screenshot and the Claude transcript excerpt, with no client data beyond the fictional household.

**Afterwards:**
- remove the connector in Claude;
- delete the rehearsal Vercel project and its database;
- rotate nothing in production, because nothing in production was used.

## What I can do once you approve

From this cloud session I can:
- create the rehearsal project and its variables through the Vercel connector;
- apply the schema to the rehearsal database, once you provide its connection string as a credential;
- prepare a checklist to record observations.

You:
- add the custom connector in Claude;
- run the conversation.

No real Claude call, paid service or production access happens before that approval.
