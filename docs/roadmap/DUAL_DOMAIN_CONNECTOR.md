# Dual-domain connector (Stratovell address beside the Atlas address)

Owner decision (23 Dec 2026): Option A, a controlled dual-domain migration. `https://stratovell.vercel.app` becomes the primary working address. `https://atlas-proposal-engine.vercel.app` keeps working, with no redirect, for compatibility and recovery. Both are attached to the same Vercel project and the same Neon database. The owner approved one additive database column (the grant's origin). Nothing in browser storage, backups, cookies or credential identifiers is renamed.

This note is the contract impact note. It was written and committed before any code.

## The rule

A Claude connection belongs to exactly one address. That address is the one on which the advisor approved the share. Its authorization codes, access tokens, refresh tokens, review link and the browser that can list or stop it all belong to that address. Nothing issued at one address is accepted at the other.

- Plugin 0.1.1 and existing connectors keep using the Atlas address. Their shares, codes and tokens are unchanged, byte for byte.
- Plugin 0.1.2 points at the Stratovell address. A connection made there is authorized there, and only there.
- An address that isn't on the allowlist is refused: no metadata, no consent, no tokens, no MCP.

## Configuration

| Variable | Meaning |
|---|---|
| `STRATOVELL_PUBLIC_ORIGIN` (existing) | The **legacy origin**. Unchanged in production (`https://atlas-proposal-engine.vercel.app`). Shares with no recorded origin belong to it. Hosted sign-in (GitHub) keeps using it. |
| `STRATOVELL_PUBLIC_ORIGINS` (new, optional) | An ordered, comma-separated allowlist of exact origins. The first is the primary address, used for the site's canonical metadata, sitemap and robots. It must contain `STRATOVELL_PUBLIC_ORIGIN`. At most 4, https only (http only for a local `*.localhost` check off Vercel), no paths, no duplicates, no wildcards. |

- **Unset:** the allowlist is `[STRATOVELL_PUBLIC_ORIGIN]`. Behavior is identical to today, including the exact hashes stored. Deploying this code without the variable changes nothing.
- **Invalid** (malformed, missing the legacy origin, or a duplicate): the connector reports itself unavailable (fail closed), as for any other configuration problem. The site itself keeps working.
- **Production, after the owner approves the release package:** `https://stratovell.vercel.app,https://atlas-proposal-engine.vercel.app`.

## Which address a request is for

- The request's own `Host` header names the address. When the header is absent, as in tests, the request URL's host does. It must match an allowlisted origin's host exactly (lowercased, port included).
- `X-Forwarded-Host`, `Forwarded`, `X-Forwarded-Proto`, the `Origin` header and anything in the body are never used to choose the address.
- On Vercel, `Host` is the domain the request was routed by, so it can only be one of the project's domains. Deployment URLs and the project's team aliases aren't on the allowlist, so they are refused.
- A request whose host isn't listed gets 421 ("This address isn't one of Stratovell's addresses"). Nothing is read or written.
- With a single-origin allowlist (the variable unset), the address is always that origin, whatever the host. That is today's behavior.

The browser checks compare the request's `Origin` header with the request's own address, never with any other listed origin. They cover consent, list, draft, update and stop sharing.

## Rollback safety by construction

ChatGPT's concern: older code that ignores the new column must not accept new-origin credentials.

- **Legacy origin:** codes, access tokens and refresh tokens are stored as `sha256(secret)`, exactly as today.
- **Any other allowlisted origin:** codes, tokens and the owner key are stored as `o1:` followed by `sha256(origin + "\n" + secret)`. Origins never contain a newline, so two addresses can never share a stored value.
- The released code (`eadc000`) looks every credential up by `sha256(input)`, which is always 64 lowercase hex characters. No input it is sent can equal a stored value that starts with `o1:`. It therefore can't find, redeem, refresh, revoke or accept a code or token issued at the new address, even if the sender puts the address and a newline in front of the secret. A new-origin connection simply fails with 401 or `invalid_grant` there. This needs no help from the column, so it holds even though old code never reads the column.
  - Codex found on fd71ee0 that the first design, `sha256(origin + "\n" + secret)` with no prefix, could be reproduced by sending `origin + "\n" + secret` to the released code. The rehearsal confirmed it: the released build issued tokens for a new-address refresh token sent that way. The `o1:` prefix closes it.
- **Defence in depth:** the new code also checks that the grant's recorded origin matches the request's address on every code, token, refresh, MCP and revocation lookup.
- **Shares the old code makes** during a rollback have no recorded origin, so they are legacy shares. They are exactly what that code would have made before.
- **The other old-code paths are also safe on the new address:**
  - Old code's consent, list, draft, update and stop sharing require `Origin === STRATOVELL_PUBLIC_ORIGIN`, so a browser on the new address gets 403.
  - Old code's metadata names only the Atlas resource, so a new-origin client can't use it.
- New-origin shares are inert under old code, and they expire within 24 hours as every share does.

**Tests:**

1. **Repository test.** It runs the released code's exact lookup statements and hashing, copied verbatim from `eadc000`, against rows written by the new code.
   - New-origin codes, access tokens and refresh tokens are never found.
   - Legacy credentials still are.
2. **Rehearsal.**
   - Deploy the new code on the rehearsal project with two allowlisted addresses, and make connections on both.
   - Then deploy `eadc000` against the same rehearsal database.
   - The new-origin token gets 401, its refresh token and an unused code get `invalid_grant`, and the legacy connection still works.

## Revocation and rollback procedure

**Before rolling back**, while the new code is still live:

1. Pause Claude work.
2. On the Stratovell address, in the advisor's browser, use **Stop sharing** on each share made there. The connector's status lists them.
3. Optionally, in Claude, remove the Stratovell connector (plugin 0.1.2).

**Roll back:**

4. Promote the recorded previous production deployment in Vercel.
5. Unset `STRATOVELL_PUBLIC_ORIGINS`. The old code ignores it, but unsetting it keeps a later redeploy of the new code from re-enabling the second address without a decision.
6. Leave the column in place. It is additive and nullable, and the old code ignores it.

**What remains after a rollback:**

- A new-origin share the advisor didn't stop is inert (see above), can't be listed or stopped from the old code, and expires within 24 hours.
- To remove such shares sooner, run `scripts/connector-origin-cleanup.mjs` from the new code.
  - It deletes grants with a recorded non-legacy origin; their codes, tokens, events and drafts go with them by cascade.
  - It is a dry run unless `--apply` is given, and it prints counts only.
  - The default is to let them expire. Removing them sooner is optional and owner-gated. A promoted older deployment has no build step, so the cleanup runs the way migrations run: in a one-off production build of the new code with `STRATOVELL_PUBLIC_ORIGINS` unset, whose temporary build command runs `npm run connector:origin-cleanup -- --apply` against `DATABASE_URL_UNPOOLED`. That build serves the legacy address only, exactly as the old code does. Then the older deployment is promoted again, or left in place.
  - It is never run from the Gateway, and no connection string is asked for or printed.
  - `tests/connectorOriginCleanup.test.ts` covers the dry run, `--origin` and `--apply`, and that a legacy share is never touched.

**Rolling forward again** re-enables any new-origin share that hasn't expired or been stopped. Those shares remain the advisor's own, valid shares.

## Contract table

| Area | Status | Paths and evidence |
|---|---|---|
| Engine and ordering | N/A | No calculation changes. The connector's tools run the same engines. |
| Desk and previews | N/A | No change. |
| Store paths | N/A | No browser store change. `STORE_VERSION` stays 13. The owner key stays `stratovell-connector-owner`, per origin as browser storage already is. |
| Readiness | N/A | The final-PDF route and every readiness gate are unchanged. PDFs are issued on either address through the same route. Proved by a rehearsal on the second address. |
| Copilot / connector | **Affected** | `src/server/connector/config.ts` (allowlist, request address); `src/server/connector/connector.ts` (per-address metadata, registration, consent, codes, tokens, refresh, revocation, MCP, owner actions, review link); the route wrappers under `src/app/.well-known/` and `src/app/api/connector`. Evidence: unit tests on PGlite and the same flows on real PostgreSQL. |
| Database | **Affected** | Migration `0004_grant_origin` adds `stratovell_connector_grants.origin text null`, with a check that it is an origin and an index. It is additive, and old code ignores it. `CONNECTOR_MIGRATIONS` gains it, so the connector stays unavailable until the migration is applied (fail closed). It is applied in the production build, as `0003` was (RELEASE_RUNBOOK step 6). |
| Backups | N/A | Backups never hold connector data. `BACKUP_FORMAT` stays `atlas-workspace-backup`. Moving a workspace between addresses uses the existing row backups, as rehearsed on 23 Dec. |
| Transitions | N/A | No holding, account or reference semantics change. |
| Alternatives | N/A | No change. |
| Money semantics | N/A | No change. |
| Privacy and authority | **Affected (tightened)** | No new service, key, provider or paid call. A credential's authority is narrowed to one address. The advisor's consent is still the only way a share is made. Share ownership is now the owner key and the address. |
| Site metadata | **Affected** | `src/domain/publicSite.ts`: `publicOrigin()` returns the allowlist's first entry when it is set and valid, else `STRATOVELL_PUBLIC_ORIGIN`, else the existing default. `metadataBase`, sitemap and robots follow. `tests/firstVisit.test.ts` is extended. No redirect is added. |
| Hosted sign-in (GitHub) | N/A (stays on the legacy origin) | `src/server/hosted/*` keeps `STRATOVELL_PUBLIC_ORIGIN`. Adding the new address to the GitHub OAuth app is an owner setting and is not part of this change. On the new address, a hosted write is refused (403), as any cross-origin write is today. |
| Plugin | **Affected** | `integrations/claude-plugin/stratovell` 0.1.2 points at `https://stratovell.vercel.app/api/mcp`. The 0.1.0 and 0.1.1 zips and their checksums are unchanged and still reproduce from their commits. |

## OAuth details per address

- **Metadata.**
  - Each address serves its own authorization server metadata: `issuer` equals that origin, with that origin's authorize, token, registration and revocation endpoints.
  - Each address serves its own protected resource metadata: `resource` is `<origin>/api/mcp` and `authorization_servers` is `[<origin>]`.
  - The MCP 401's `WWW-Authenticate` points at that origin's metadata.
- **Registration.**
  - A client registered at the legacy origin keeps its existing id form (`mcp_` plus 24 characters).
  - A client registered elsewhere gets an id bound to that origin (`mcp_<random>.<tag>`, where the tag is derived from the origin and the random part).
  - A client id is accepted only at the origin it was registered at. Clients carry no authority by themselves, so this is a consistency check and is not relied on for security.
- **Resource.** A `resource` parameter must be this address's MCP URL or this address's origin. The other address's resource is refused: "This connection request is for another service."
- **Codes.** A code is bound to the address of its consent: its hash, its grant's recorded origin, its client, its redirect URI and its PKCE challenge. Redemption deletes a code only when its grant belongs to the request's address, so an attempt at the other address never consumes it.
- **Tokens.** Access and refresh tokens are bound to the grant's address in the same way. A token presented at the other address is invalid there.
- **Refresh.** A refresh token rotates at its own address only. Presented at the other address, it is `invalid_grant` and is not consumed.
- **Revocation.** RFC 7009 revocation at an address affects only that address's tokens. It always returns 200.
- **Consent and share ownership.**
  - Consent records the address it was given at.
  - List, draft, update and stop sharing act only on shares of the request's address and owner key.
  - The review link Claude is given names the share's address.

## Negative tests (unit, and the core ones on real PostgreSQL)

- **Tokens and codes across addresses:**
  - an Atlas token at the Stratovell MCP endpoint, and the reverse;
  - a code issued at one address redeemed at the other;
  - a refresh token used at the other address, which is refused and stays usable at its own;
  - revocation at the other address, which leaves the token working.
- **Resource and client mismatches:**
  - a `resource` naming the other address;
  - a client registered at one address used at the other.
- **Requests that name the address dishonestly:**
  - a spoofed `Host` that isn't listed, which gets 421;
  - `X-Forwarded-Host` naming the other address, which is ignored;
  - an `Origin` header from the other address, or an unlisted one, on consent, list, draft, update and stop sharing.
- **Legacy shares on the new address:** a legacy (null-origin) share's token, its owner actions and its review link are refused there.
- **Configuration:**
  - a malformed allowlist, or one without the legacy origin, fails closed;
  - with the variable unset, the stored hashes and every response are exactly today's.
- **Rollback:** the released code's lookups find no new-origin credential.

## Not changed

Storage keys, backup format identifiers, cookies, credential identifiers, the repository name and the Vercel project name. No redirect from either address. Production environment variables, the production database and the deployment are not touched until the owner approves the reviewed release package.
