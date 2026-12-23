// #113: the hosted path's database schema, applied in order by `migrate`
// (npm run hosted:migrate, or the tests). A migration is never edited once
// released: add a new one. No table holds a prompt, an answer, a workspace or
// an API key in clear text.

export interface Migration {
  id: string;
  statements: string[];
}

export const MIGRATIONS: Migration[] = [
  {
    id: "0001_hosted_claude",
    statements: [
      // A signed-in person: the sign-in provider ("github", or "dev" for local checks) and its stable subject id.
      `create table stratovell_users (
        id uuid primary key,
        provider text not null check (provider in ('github', 'dev')),
        subject text not null,
        login text not null,
        created_at timestamptz not null default now(),
        unique (provider, subject)
      )`,
      // A sign-in: only the SHA-256 hash of the cookie's random token is stored.
      `create table stratovell_auth_sessions (
        token_hash text primary key,
        user_id uuid not null references stratovell_users (id) on delete cascade,
        created_at timestamptz not null,
        expires_at timestamptz not null
      )`,
      "create index stratovell_auth_sessions_user on stratovell_auth_sessions (user_id)",
      // One API key per user: AES-256-GCM ciphertext bound to the user and the revision, plus a keyed fingerprint
      // (to tell whether a key changed). The key itself is never stored in clear and never returned.
      `create table stratovell_credentials (
        user_id uuid primary key references stratovell_users (id) on delete cascade,
        revision text not null,
        salt text not null,
        fingerprint text not null,
        key_id text not null,
        iv text not null,
        tag text not null,
        ciphertext text not null,
        saved_at timestamptz not null,
        verified_at timestamptz,
        rejected_at timestamptz
      )`,
      // The user's live session: the same version-3 record the local file holds (liveSessionStore.ts), one row per user,
      // locked for every operation. A null state means none was ever started.
      `create table stratovell_live_sessions (
        user_id uuid primary key references stratovell_users (id) on delete cascade,
        state jsonb,
        updated_at timestamptz not null default now()
      )`,
      // Sessions replaced by a new one, kept with their counters and run history.
      `create table stratovell_live_session_archive (
        id bigserial primary key,
        user_id uuid not null references stratovell_users (id) on delete cascade,
        session_id text,
        state jsonb not null,
        archived_at timestamptz not null default now()
      )`,
      "create index stratovell_live_session_archive_user on stratovell_live_session_archive (user_id)",
    ],
  },
  {
    // #123: "Use in Claude", the remote MCP connector. One exception to "no workspace in the database": a grant holds
    // the minimum analysis inputs the advisor previewed and explicitly approved for Claude (src/copilot/connectorInputs.ts),
    // and the draft Claude returns, both sealed with AES-256-GCM under STRATOVELL_CREDENTIAL_KEYS and bound to the
    // grant. A grant expires after 24 hours and is deleted, with its tokens and draft, on expiry or revocation.
    // Codes and tokens are stored as SHA-256 hashes only. Nothing here identifies the advisor beyond the hash of a
    // random key their browser holds.
    id: "0002_connector",
    statements: [
      // OAuth clients registered dynamically (RFC 7591): only their redirect URIs and display name.
      `create table stratovell_connector_clients (
        client_id text primary key,
        client_name text not null,
        redirect_uris jsonb not null,
        created_at timestamptz not null
      )`,
      // A share: the advisor's browser (owner key hash), the engagement it is about, and the sealed inputs and draft.
      `create table stratovell_connector_grants (
        id text primary key,
        owner_hash text not null,
        client_id text not null references stratovell_connector_clients (client_id) on delete cascade,
        redirect_uri text not null,
        engagement jsonb not null,
        inputs jsonb not null,
        calls jsonb not null default '[]'::jsonb,
        draft jsonb,
        created_at timestamptz not null,
        expires_at timestamptz not null
      )`,
      "create index stratovell_connector_grants_owner on stratovell_connector_grants (owner_hash)",
      // A single-use authorization code (5 minutes), bound to its client, redirect URI, PKCE challenge and grant.
      `create table stratovell_connector_codes (
        code_hash text primary key,
        grant_id text not null references stratovell_connector_grants (id) on delete cascade,
        client_id text not null,
        redirect_uri text not null,
        code_challenge text not null,
        expires_at timestamptz not null
      )`,
      // Access tokens (1 hour) and rotating refresh tokens (until the grant expires), bound to one grant.
      `create table stratovell_connector_tokens (
        token_hash text primary key,
        grant_id text not null references stratovell_connector_grants (id) on delete cascade,
        kind text not null check (kind in ('access', 'refresh')),
        expires_at timestamptz not null
      )`,
      "create index stratovell_connector_tokens_grant on stratovell_connector_tokens (grant_id)",
    ],
  },
  {
    // Redesign Task 4: revision-aware sharing. Every consented share and update gets a revision the server assigns,
    // and each confirmed step (shared, updated, read by Claude, decided, refused) is recorded as an event: kinds,
    // revisions, times, a server-computed content hash and a short reason, never client data. Events go with their
    // share (cascade). Additive: an existing share becomes revision 1 with one backfilled "shared" event whose
    // content hash is unknown (null).
    id: "0003_share_revision",
    statements: [
      "alter table stratovell_connector_grants add column revision integer not null default 1",
      `create table stratovell_connector_events (
        id bigserial primary key,
        grant_id text not null references stratovell_connector_grants (id) on delete cascade,
        revision integer not null,
        kind text not null check (kind in ('shared', 'updated', 'retrieved', 'decided', 'refused')),
        at timestamptz not null,
        idempotency_key text,
        content_hash text,
        verified boolean,
        detail text
      )`,
      "create index stratovell_connector_events_grant on stratovell_connector_events (grant_id, id)",
      // One save per revision, and one per idempotency key: a backstop beneath the row lock.
      "create unique index stratovell_connector_events_saved on stratovell_connector_events (grant_id, revision) where kind in ('shared', 'updated')",
      "create unique index stratovell_connector_events_key on stratovell_connector_events (grant_id, idempotency_key) where idempotency_key is not null",
      "insert into stratovell_connector_events (grant_id, revision, kind, at) select id, 1, 'shared', created_at from stratovell_connector_grants",
      // Codex's review of 260fbd0, finding 1: where a share came from (legacy: before this migration, or the released
      // code during a deploy or after a rollback), and the revision a draft was decided at (null: a historical draft,
      // with no revision claimed for it).
      "alter table stratovell_connector_grants add column revision_mode text not null default 'legacy' check (revision_mode in ('legacy', 'tracked'))",
      "alter table stratovell_connector_grants add column draft_revision integer",
      // Finding 2: the released code keeps writing while it overlaps the revision-aware code (during the deploy, and
      // after a rollback). The revision-aware code marks its own transactions; any other write is the released code's.
      // Its shares and updates are recorded as untracked revisions, so the history stays true and anything based on a
      // replaced revision is stale; its draft writes are refused, so no proposal skips the revision check.
      `create function stratovell_connector_untracked_share() returns trigger language plpgsql as $$
      begin
        if coalesce(current_setting('stratovell.connector_writer', true), '') = 'revision-aware' then
          return null;
        end if;
        insert into stratovell_connector_events (grant_id, revision, kind, at, detail) values (new.id, new.revision, 'shared', new.created_at, 'untracked');
        return null;
      end $$`,
      `create function stratovell_connector_untracked_update() returns trigger language plpgsql as $$
      begin
        if coalesce(current_setting('stratovell.connector_writer', true), '') = 'revision-aware' then
          return new;
        end if;
        if new.draft is not null and new.draft is distinct from old.draft then
          raise exception 'Stratovell connector: this share is revision-aware; proposals are saved only by the revision-aware connector' using errcode = 'P0001';
        end if;
        if new.inputs is distinct from old.inputs or new.engagement is distinct from old.engagement then
          new.revision := old.revision + 1;
          new.draft_revision := null;
          insert into stratovell_connector_events (grant_id, revision, kind, at, detail) values (new.id, new.revision, 'updated', now(), 'untracked');
        end if;
        return new;
      end $$`,
      "create trigger stratovell_connector_untracked_share after insert on stratovell_connector_grants for each row execute function stratovell_connector_untracked_share()",
      "create trigger stratovell_connector_untracked_update before update on stratovell_connector_grants for each row execute function stratovell_connector_untracked_update()",
    ],
  },
  {
    // Dual-domain migration (owner's Option A, 23 Dec 2026; docs/roadmap/DUAL_DOMAIN_CONNECTOR.md): the address a share
    // was approved at. Null: the legacy origin (STRATOVELL_PUBLIC_ORIGIN), as every share made before this migration
    // and every share the released code makes beside it or after a rollback. Additive and nullable; the released code
    // never reads it, and its credentials can't be used there anyway (they are hashed with the address).
    id: "0004_grant_origin",
    statements: [
      "alter table stratovell_connector_grants add column origin text check (origin is null or origin ~ '^https?://[a-z0-9.-]+(:[0-9]{1,5})?$')",
      "create index stratovell_connector_grants_origin on stratovell_connector_grants (origin) where origin is not null",
    ],
  },
];

/** The migrations each feature needs: the API-key path doesn't wait for the connector's, nor the reverse. */
export const HOSTED_MIGRATIONS = ["0001_hosted_claude"] as const;
export const CONNECTOR_MIGRATIONS = ["0001_hosted_claude", "0002_connector", "0003_share_revision", "0004_grant_origin"] as const;
