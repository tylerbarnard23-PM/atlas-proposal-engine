# Hosted Claude connectivity (#113)

This is how the shared website runs real Claude analysis for a signed-in user, with that user's own Anthropic API key. It is a separate path from the local launcher ([LOCAL_CLAUDE_SETUP.md](LOCAL_CLAUDE_SETUP.md)), which is unchanged.

**Status:** implementation-ready, not deployed. It was exercised with fake keys, a fake GitHub and a fake Anthropic client, through the real handlers and real Postgres semantics. Production stays the scripted demonstration until the owner completes the setup below. No real key, provider call or deployment setting was used to build it.

## What a visitor sees
- **Public preview (anyone):** "Scripted demonstration · Claude is not connected." The scripted example is a separate, labelled action and is never presented as Claude. There is an obvious "Sign in with GitHub to use Claude" entry.
- **Connected workspace (signed in):** Settings · AI connection, and the connection card on Stratovell AI, together provide:
  - **Connect Claude:** a masked key field, used to save, replace or disconnect the key. Status reads "Saved · not yet verified", then "Verified" once an analysis the user ran is accepted by Anthropic, or "Rejected".
  - **Session:** the session limits (Start, after the user confirms the allowance), the model, usage, Stop and sign out.
  - **Analysis inputs:** shown before every run. They cover the brief counts and unknowns, the scope and holdings, and the advisor-set targets (labelled as the advisor's own, not Claude's). Private discovery notes are never sent.

Nothing runs or is billed on page load, questionnaire or target edits, key save or session start. Only the user's explicit run does.

## Architecture
| Piece | Where | Notes |
|---|---|---|
| Mode and readiness | `src/server/hosted/config.ts` | `COPILOT_MODE=hosted`. Fails closed on a missing or unsafe setting, then shows the scripted demonstration only. Test-only infrastructure (PGlite, the test provider, dev sign-in) is accepted only for a local `*.localhost` origin off Vercel; any public deployment refuses it. Problems are logged by setting name, never by value. |
| Sign-in | `src/server/hosted/auth.ts`, `/api/auth/*` | GitHub OAuth authorization code flow with `state` and PKCE. The GitHub token is used once and never stored. The app session is a random 256-bit token in an HttpOnly, Secure, SameSite=Lax `__Host-` cookie, lasting 12 hours; only its SHA-256 hash is stored. Every write requires the site's own `Origin`. Optional login allow-list. On every request, a sign-in's provider must be allowed by the current configuration: dev identities only while dev sign-in is enabled for a local check, GitHub identities only while GitHub sign-in is configured and the login is on the allow-list. Removing a login, or turning dev sign-in off, ends those sign-ins at once; nothing is deleted. |
| Storage | `src/server/hosted/db.ts`, `migrations.ts` | Postgres through `pg` (pool of 3). Every statement is parameterized. A dropped idle connection is discarded and logged without values (never an unhandled error); a connection whose rollback fails is destroyed. Five tables: users, auth sessions, credentials, live sessions and the session archive. |
| Credentials | `src/server/hosted/credentials.ts`, `crypto.ts` | One key per user. AES-256-GCM with a random IV, bound by AAD to the user and the credential revision. Keys come from `STRATOVELL_CREDENTIAL_KEYS` (the first encrypts; every listed key decrypts, for rotation). An HMAC fingerprint detects a changed key. The key is never returned, logged, put in a URL, written to a backup or sent in a model message. Saving makes no provider request. |
| Sessions and spending | `liveSessionStore.ts` (unchanged state machine) with `src/server/hosted/sessionBackend.ts` | The same version-3 session record and limits as local: 30 minutes, 3 runs, 10 requests, one run at a time, and a USD 5 estimate-based guard. It lives in one row per user, locked `for update` in a transaction for every operation, so admission and reservations are atomic across serverless instances. A replaced session is archived with its counters. |
| Metering | `liveGate.meteredRun` (shared with local) | Each request is reserved at its worst case before it is sent, then settled to its priced usage only when that accounting is complete. Errors, timeouts and cancellations keep the reservation as spend. The key is re-checked before every request. USD figures are estimates, not billing caps. |
| Gate and routes | `src/server/hosted/hosted.ts`, `/api/copilot`, `/api/copilot/hosted/{connection,session}` | Every credential, session and analysis operation re-reads the signed-in user. Claude runs only for that user's key and session. The scripted example and the test provider never answer a Claude request (`run_mode_mismatch`). |
| Analysis | `runAgent` (unchanged) | The same model (`claude-opus-5-5`), fallback policy, prompt and tools. The client brief reaches Claude through `get_portfolio_overview`, and targets through `get_scope_overview`; `target_pct` is labelled as the advisor's own target. |

**Not used by the hosted path:** local pairing, the OS credential store, local session files, loopback checks and `ANTHROPIC_API_KEY`.

**Stop across instances:** Stop marks the session stopped in the database, so the next request on any instance is refused. A request already in flight on another instance completes, and its reservation is counted. Cancellation is immediate only on the instance running the request.

## Owner setup (required before the public site can connect Claude)
None of this has been done, and each step is the owner's decision.
1. **Database:** create a Postgres database (for example Neon through the Vercel Marketplace). Use its pooled `postgres://…?sslmode=require` URL as `DATABASE_URL`.
2. **Schema:** from a trusted machine, run `DATABASE_URL=<url> npm run hosted:migrate` once. The site refuses live analysis (503) until the schema is present.
3. **Encryption key:** generate one and keep it only in the deployment's secret settings, never in the repository:

   ```
   node -e "console.log('k1:'+require('crypto').randomBytes(32).toString('base64'))"
   ```

   It is required to decrypt saved keys; losing it means users re-enter theirs. To rotate, put the new key first and keep the old one after it.
4. **GitHub OAuth app:** set the homepage to the site's origin and the callback to `<origin>/api/auth/github/callback`. Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. Consider `STRATOVELL_ALLOWED_GITHUB_LOGINS` to limit who can sign in.
5. **Deployment environment:**
   - Set `COPILOT_MODE=hosted` and `STRATOVELL_PUBLIC_ORIGIN=https://<the production origin>`, plus the variables above.
   - Make sure `ANTHROPIC_BASE_URL`, `STRATOVELL_DEV_SIGNIN` and `COPILOT_LIVE_PROVIDER` are **not** set in production.
   - Redeploy.
6. **Verify on production with a throwaway account:**
   - the public preview;
   - sign-in and sign-out;
   - saving a key (status "Saved · not yet verified", with no provider request);
   - starting and stopping a session;
   - another account isolated.

   Before or alongside this step, run the opt-in real-Postgres test against a disposable database or branch, never the production one (see Limits).

   A real Claude run spends the signed-in user's own money and needs that user's explicit choice. The owner's USD 5 live-take allowance is a separate approval and remains unapproved.

## Use in Claude (#123): the advisor's own Claude chat, no API key
A remote MCP connector (`/api/mcp`, OAuth 2.1 with PKCE). An advisor adds it in Claude under Settings → Connectors → Add custom connector. Their browser shares one engagement's minimum inputs on Stratovell's consent page, and Claude's draft returns to Stratovell AI for review. Stratovell calls no model and holds no key for this. Design and data rules: the [#123 impact note](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/issues/123#issuecomment-7323135616); evidence: [use-in-claude-2026-12-01](../evidence/use-in-claude-2026-12-01/README.md).

Owner setup, after the database, schema and encryption key above (none of it done; each step is the owner's decision):
1. Run `npm run hosted:migrate` again, which adds `0002_connector`. Until then the connector reports itself unavailable, and the API-key path keeps working.
2. Set `STRATOVELL_CONNECTOR=1` and redeploy. GitHub sign-in isn't needed for the connector.
3. In a Claude account, add the custom connector with `<origin>/api/mcp`. Then connect, share the fictional sample, and ask for an allocation proposal. The owner ran this once on an isolated preview of `663a60d` on 3 December 2026. It passed from consent to the final PDF, and Stop sharing revoked Claude's access ([record](../evidence/live-claude-fixes-125-2026-12-03/README.md)).

Masking (December 2): a share carries share-scoped IDs and labels only ("Account 1", "Holding 1"), and only reviewed brief answers; the advisor's browser maps a returned draft back. Lists ("Holdings 18 and 9") are mapped back in the order written; a reference that can't be matched safely is left as written and flagged for the advisor on review and on Recommendations ([evidence](../evidence/share-references-125-2026-12-03/README.md)). After answering a clarifying question, "Share the updated brief with Claude" sends the update through the same share and connector (fresh consent in place on Stratovell AI, which since December 2 also holds the connection steps and this browser's shares; `/use-in-claude` redirects there).

Scope: a share holds only the active alternative's investment scope (as the allocation desk resolves it), its member actions and those accounts' holdings; unreviewed brief text, notes and names stay in the browser. Drafts are labelled "Returned via connector · model unverified" (from Claude's callback) or "Test client example" (any other client); each has its own review link, `/copilot?share=<id>`.

Limits: shares last 24 hours, with 30 tool calls each. Shares are tied to the browser that made them, so clearing site data loses access to them; they still expire. Only Claude's two callbacks can register on a public site. Claude doesn't report which model answered, so Stratovell never labels these drafts as Claude's own.

## Local check (no services, no provider)
- Build with `npm run build`.
- Create a PGlite folder and apply the schema. The evidence scripts include a `prepare-db.mjs`.
- Serve the build:

  ```
  COPILOT_MODE=hosted STRATOVELL_PUBLIC_ORIGIN=http://hosted.localhost:3975 DATABASE_URL=pglite:<folder> STRATOVELL_CREDENTIAL_KEYS=k1:<random> STRATOVELL_DEV_SIGNIN=1 COPILOT_LIVE_PROVIDER=fake npx next start -p 3975
  ```

- Unset `ANTHROPIC_BASE_URL` in that shell if it is set, because hosted mode refuses any endpoint override.
- With `COPILOT_LIVE_PROVIDER=fake`, the deterministic test provider answers through the whole hosted gate (no model, no API calls), and its drafts are labelled as test examples.

## Limits
- GitHub is the only production sign-in. There is no email sign-in and no organization or team model.
- One saved key and one session per user. Signing out ends that browser's sign-in only.
- **Cross-connection locking: independent evidence only.** Codex ran the opt-in test below on a disposable PostgreSQL 17.12 at `780c099`, and all five cases passed. It hasn't been run on this machine, which has no database, or on any later head. PGlite has a single connection, so the regular tests show the atomic state transitions but can't show two database connections racing for a row lock; that relies on Postgres `select … for update` semantics.
  - `tests/hostedRealPostgres.test.ts` runs the competing operations through two independent `pg` pools when `STRATOVELL_PG_TEST_URL` names a **disposable** database. The operations are first use, admission, reservations, a held row lock, and Stop from another connection.
  - It works only inside a new schema of its own and drops it afterwards. It uses fake users and the test provider only.
  - Use a direct (non-pooled) URL, because the schema is chosen with a connection startup option. For example: `STRATOVELL_PG_TEST_URL=postgres://…/disposable TZ=UTC npx vitest run tests/hostedRealPostgres.test.ts`.
  - Without that URL, its real-Postgres half is skipped. Its PGlite half checks the scenarios themselves, not locking.
- The R25 study, the 27-trial paid agent evaluation and real-model browser checks remain unperformed.
