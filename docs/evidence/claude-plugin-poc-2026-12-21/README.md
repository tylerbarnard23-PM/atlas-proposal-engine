# Stratovell plugin proof of concept: scripted evidence (21 December 2026)

Fictional Okafor household only. No model ran and no real Claude call was made: a scripted test client played Claude's hosted connector flow. Nothing in production was changed. The only production request was a read-only GET of the public OAuth metadata, listed below.

The plan, the web installation findings and the decisions left are in [docs/roadmap/CLAUDE_PLUGIN_POC.md](../../roadmap/CLAUDE_PLUGIN_POC.md).

## Result: 29 of 29 checks passed

[run/results.json](run/results.json) has every check with its detail. In order:

| Group | What the test client did | Checks |
| --- | --- | --- |
| Package | Read `.mcp.json` from the uploaded zip: one remote http connector, no keys. | 1a |
| Discovery | Called `/api/mcp` with no token: 401 with `resource_metadata`. Read both metadata documents: the resource is the exact `/api/mcp` URL; S256 PKCE only, public clients, dynamic registration. | 2a–2c |
| Registration | Registered with Claude's hosted callback `https://claude.ai/api/mcp/auth_callback`: accepted, no client secret. Any other callback, or a list that adds one, is refused. | 3a–3c |
| Advisor | Imported the fictional consolidated statement, then completed and reviewed discovery in Stratovell. | 4a |
| Consent | Without S256 PKCE, there is no consent button. The consent page is Stratovell's, in the advisor's browser, with private sharing as the default; the exact data shown has no names or account numbers. Consent returns to Claude's callback with a code and the same state. The code exchanges once with the verifier; a replay is refused. | 5a–5e |
| Tools | `initialize` instructions ask for `share_revision`. Every tool the skill names is offered and `draft_recommendation` is not. `propose_allocation` requires `share_revision` and is the only tool that writes. | 6a–6c |
| Skill steps | The four reads and readiness succeed at revision 1. Evidence carries `ref@hash` citations and the advisor's reviewed assessment, with nothing scored. Exposures come from Stratovell's engine; industry is SEC SIC, never GICS. | 7a–7c |
| Refusals | A decision without `share_revision`, at a revision never shared, or citing a fact not in the evidence is refused. | 8a–8c |
| Decision | `maintain_current_mix` at the shared revision is accepted and Stratovell returns its own figures (scope total USD 4,019,135, equity 84.1%). An identical retry returns the first decision instead of a second draft. | 9a–9b |
| Advisor review | Stratovell shows "Draft ready for review". Deliver has no version: nothing was approved or issued. | 10a–10b |
| Privacy and stop | No text the test client received carries the household's names or account numbers. After Stop sharing in Stratovell, the token gets 401. No page errors. | 11a–11c |

The test client intercepts the redirect to Claude's callback inside its own browser, so nothing is sent to claude.ai. A wrong-verifier exchange is covered separately by `tests/connector.test.ts`.

Files:

- `run/mcp-reads.json`, `run/mcp-decision.json` and `run/mcp-texts.json` are what the connector returned to the test client.
- `run/01-consent.png` is the consent page.
- `run/02-draft-for-review.png` is the returned "Keep today's mix" decision in Stratovell, marked "Preview only — nothing added" and waiting for the advisor to add or discard it.
- `run/03-sharing-stopped.png` shows sharing stopped.

## Package checks

- `claude plugin validate integrations/claude-plugin/stratovell` (Claude Code CLI 2.1.353): **Validation passed**. Full output, with local paths replaced by `<repo>`, is in [checks/claude-plugin-validate.txt](checks/claude-plugin-validate.txt).
  - Its plugin-directory checks are advisory for an uploaded plugin and do not change the verdict.
  - They ask for a LICENSE, an icon and a privacy policy URL. These matter only for submission to Anthropic's plugin directory, which is not proposed. See the roadmap note.
- `tests/claudePlugin.test.ts`, 15 tests:
  - validates the package against the connector's real tool list and the `propose_allocation` schema;
  - refuses an unknown tool, a local (stdio) server, headers, a non-HTTPS URL, a credential, client data and a `bin/` folder;
  - checks that the committed zip equals a fresh build byte for byte.

Local typecheck, build, eval and full-suite results are in [checks/local-checks.txt](checks/local-checks.txt): 2683 passed, 28 skipped, and the same 4 sandbox-only `pdfPageNotice` failures that pass in CI.

## Production metadata read (GET only, 21 December)

- `GET https://atlas-proposal-engine.vercel.app/.well-known/oauth-protected-resource/api/mcp` gives resource `https://atlas-proposal-engine.vercel.app/api/mcp`.
- The authorization-server metadata gives S256, token auth `none`, a registration endpoint and a revocation endpoint.
- An unauthenticated `POST /api/mcp` gets 401 with `WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource"`.
- The deployed callback allowlist already includes `https://claude.ai/api/mcp/auth_callback` (and the claude.com equivalent). No change to it is needed or proposed.

## Reproduce (cloud container, no keys)

From the repository root:

```bash
npm run build
```

```bash
node docs/evidence/claude-plugin-poc-2026-12-21/prepare-db.mjs <empty folder>
```

```bash
COPILOT_MODE=test STRATOVELL_SECURITY_DATA=recorded STRATOVELL_CONNECTOR=1 STRATOVELL_PUBLIC_ORIGIN=http://plugin.localhost:3981 DATABASE_URL=pglite:<that folder> STRATOVELL_CREDENTIAL_KEYS=r1:<random 32 bytes, base64> npx next start -p 3981
```

```bash
node docs/evidence/claude-plugin-poc-2026-12-21/poc.cjs <output folder>
```

Leave every `ANTHROPIC_*` variable unset. The credential key is a throwaway generated for the run and is not recorded anywhere.
