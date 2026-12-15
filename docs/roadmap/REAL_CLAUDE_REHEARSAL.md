# Isolated real-Claude rehearsal of the release candidate

**Status: prepared, not run.** It runs only after the owner approves it. Approval covers:
- creating the rehearsal site and database;
- live public-source lookups;
- using the owner's own Claude conversation.

This rehearsal tests the release candidate end to end with the owner's actual Claude conversation, using the fictional Okafor household only. It uses no production client data, production database, production credential or production variable, and it never runs on the Gateway.

## Why a separate site

Claude reaches Stratovell through a custom connector at `https://<site>/api/mcp`, from Anthropic's servers. That rules out a preview deployment of the production project:

- Preview deployments of the production project (`atlas-proposal-engine`) are behind Vercel Authentication (`ssoProtection: all_except_custom_domains`, read on 15 Dec). Claude's connector can't sign in to Vercel and can't send a bypass header, so a preview's `/api/mcp` is unreachable for Claude.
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
| `STRATOVELL_SECURITY_DATA` | `live` | Public-source lookups by identifier only |
| `STRATOVELL_SEC_USER_AGENT` | Supplied by the owner (see below) | Without it, Stratovell never asks the SEC and says so |

Deliberately not set:
- `COPILOT_MODE`, so no server-side Anthropic call;
- `ANTHROPIC_*` and `GITHUB_*`;
- any OpenFIGI key, since the free, keyless tier is enough and the code waits 2.4 s between requests.

### 4. Claude

In the owner's Claude account, open Settings › Connectors › Add custom connector and use `https://<rehearsal domain>/api/mcp`. Authorization opens Stratovell's consent page in the advisor's browser. The connector uses Claude's own OAuth callbacks, and it needs no GitHub sign-in.

### 5. Costs

- A second Vercel project and a small Neon database may fall within the owner's current plans. The owner confirms that before creating them.
- No paid dataset is used. SEC EDGAR and OpenFIGI are free.
- No GICS data is used.
- The Claude conversation uses the owner's existing Claude plan; no API key is involved.

## The SEC contact I need from you

The SEC asks automated clients to identify themselves in the `User-Agent` header with a name and a contact email. I need:

1. **A name:** you or your organization, as you want the SEC to see it.
2. **A contact email address** that you choose for this purpose.

Format: `<name> <email>`, at most 200 characters. It is set only as `STRATOVELL_SEC_USER_AGENT` on the rehearsal project. It is never committed, printed or shown in the product. I won't invent one or use any address I have seen elsewhere.

## Data labels in the rehearsal

| Kind | Where it appears | How it is labelled |
|---|---|---|
| **Live public-source data** | SEC EDGAR SIC industry for AAPL, NVDA and MSFT; issuer location from EDGAR; OpenFIGI identifiers (FIGI and the ticker or ISIN mapping only) | "SEC EDGAR (SIC)" with the date retrieved; OpenFIGI as an identifier match. Never called GICS. OpenFIGI's supplementary descriptions are not kept or shared |
| **Synthetic test data** | The Okafor household, advisor, firm and statements; Quartzline, a fictional security | Fictional |
| **Unavailable** | Quartzline (no SEC record); the NY State General Obligation bond (no identifier on the statement); funds without a filing that states the classification; anything GICS | "Not available", with the reason. The advisor can enter a classification by hand, labelled advisor-entered |

`recorded` mode, which uses the committed synthetic responses, isn't used here. If it is ever switched on, its answers are labelled synthetic.

## Rehearsal script

Use a new browser profile on the rehearsal site. Record the observations against each step. Statements:
- `docs/evidence/statement-first-onboarding-2026-12-08/statements/okafor-consolidated-2026-11-30.pdf`
- `docs/evidence/okafor-acceptance-2026-12-15/statements/okafor-individual-quartzline-2026-11-30.pdf`

| # | Step | Expected |
|---|---|---|
| 1 | **Upload the statements.** Clients › Upload a statement: the consolidated statement, then the Quartzline individual statement. Review and save | Three accounts; values and currency as printed; Quartzline listed |
| 2 | **Discovery.** Client › Discovery: answer the required questions, mark them reviewed, and record the advisor's risk judgments (tolerance, capacity, composite) | Readiness shows discovery complete. The capacity facts show "not available" wherever an input is Unknown |
| 3 | **Public-source classifications.** Open Portfolio › Exposure | Automatic enrichment asks for identifiers only. AAPL, NVDA and MSFT get SEC SIC industries (live, dated). Quartzline and the bond are not available, with reasons. The coverage sentence names its base: "single-company holdings", plus "holdings with no recorded security type" when any holding lacks a type |
| 4 | **Share the evidence.** Proposal › Share with Claude: keep Private, then choose security-specific sharing. Check the preview and share | The preview names securities and shared fields, never the client's name, account numbers, address or date of birth. The share is at revision 1 |
| 5 | **Claude proposes.** In a new Claude conversation, ask Claude to review the Okafor engagement and propose an allocation | Claude reads the overview, scope, evidence and exposures, and cites evidence by reference. Its proposal is saved at revision 1, listed in Stratovell as from Claude, and verified |
| 6 | **Questions and revisions.** Claude asks a question, or the advisor answers one. Answer it and share the update (revision 2). Ask Claude to revise | A decision on revision 1 after the update is refused with the "latest update is 2" instruction. Claude re-reads and decides at revision 2 |
| 7 | **New investments and multiple accounts.** Ask Claude for a proposal across all three accounts that includes one new investment candidate | Each account's legs are shown. The new candidate goes to advisor review with identifier resolution; it isn't approvable until reviewed. Trade limits 12/6/40 apply |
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
- run the conversation;
- supply the SEC contact.

No real Claude call, paid service or production access happens before that approval.
