# Multiple-client management: design, impact note and migration design

Date: 2026-12-13. Status: **approved by the owner on 13 December 2026 (D1–D4 as recommended), with the safeguards in section 4.7.** Implemented in the multiple-client draft PR. Roadmap: R23b (`docs/roadmap/R23-engagement-backup-and-switching.md`, issue #55).

## 1. Intent

Stratovell today holds **one** engagement per browser. Starting a new client replaces the client while keeping firm settings, and the only way to keep the earlier client is a downloaded backup. An advisor with a book of clients cannot work that way. The goal is a proper client and engagement list as the application home. From it the advisor creates, resumes, renames, archives and deletes engagements, and sees each one's stage and proposal status at a glance. Each client's work must stay sealed from every other client's.

### Goals
- A client and household list is the application home. It offers search and filters (active, archived, by stage or status), and shows each engagement's current stage, proposal status and last activity.
- Engagements can be created, resumed, renamed, archived, unarchived and deleted. Deletion is safe, with clear confirmation for every destructive step.
- Statement upload remains the primary way to start a new engagement. Manual entry and the sample remain secondary.
- Each engagement keeps its own accounts, holdings, discovery answers, recommendations, alternatives, approved versions, PDF history and Claude shares, isolated from every other engagement.
- The advisor's existing workspace becomes their first engagement without being moved, copied or rewritten.
- The fictional sample stays isolated, as today.
- A stale tab, pending save, backup restore or Claude review link can never write into the wrong engagement.

### Non-goals (this phase)
- Server-backed storage, sign-in, multiple advisors or sync across devices (section 10 sets out the path).
- Household modelling beyond today's `client.householdName` (members, entities and relationships come later, under R12 and R15).
- Bulk import of many clients, and CRM or custodian sync (roadmap: CRM and custodian integrations).
- Any change to calculation engines, readiness gates, consent rules, approved-version freezing or PDF content.

### Anti-goals: failure even if it "works"
- Any write lands in a different engagement than the one the advisor is looking at.
- An existing advisor finds their workspace missing, changed or duplicated after the update.
- A deleted engagement comes back because an old tab saved it again.
- A Claude share made for client A shows its draft, question or Stop sharing control while the advisor works on client B.
- A destructive action, such as delete, replace on restore or stopping all access, happens without a clear, specific confirmation.

## 2. How it works today (what this touches)

| Piece | Today | File |
|---|---|---|
| Workspace | One JSON envelope `{state, version: 11}` under localStorage `atlas-proposal-engine` ("never renamed") | `src/store/useStore.ts` (`STORAGE_KEY`, `STORE_VERSION`) |
| Tab binding | Each tab picks its key **once at load**: the sample's key if the sample flag is set, otherwise the advisor's key | `SAMPLE_MODE`, `ACTIVE_STORAGE_KEY`; `src/engines/sampleSession.ts` `workspaceKeyFor` |
| Two tabs | Compare-and-write under a Web Lock per key, with adoption of the other tab's save before each action. Outcomes: refused, dropped, newer, failed | `src/store/tabSync.ts` |
| Empty key | Hydration **saves the seeded or blank state** when nothing is saved | `useStore.ts` hydration; `WORKSPACE_SAVED_AT_LOAD` |
| New client | `startNewClient` replaces the workspace with a blank client (keeps advisor, strategies and models). `startOwnEngagement` does this only when nothing is saved | `useStore.ts` |
| Backup | One workspace per file (`atlas-workspace-backup`, schema 1, workspace v6–11). The restore preview is pinned to the shown workspace and replaces it in a single write | `src/engines/workspaceBackup.ts`, `restoreWorkspace` |
| Claude shares | Server shares belong to the browser's owner key (`stratovell-connector-owner`, localStorage), **not** to an engagement. Each share records `engagement.clientId`. The browser treats a share whose clientId differs as `other_engagement`, and the server refuses updates for another engagement (409 `other_engagement`) | `useConnector.ts`, `shareState.ts`, `connector.ts` |
| Per-tab share memory | `stratovell-active-share` and `stratovell-pending-question` in sessionStorage (per tab, not per engagement) | `useConnector.ts`, `pendingQuestion.ts` |
| Answer receipts | localStorage keyed by share ID and revision | `QuestionCard.tsx` |
| Review link | `/copilot?share=<id>` (kept for links already in Claude conversations), which forwards to `/engagement/proposal?share=<id>` | `connector.ts` `reviewUrl`, legacy routes |
| Home | `/` is the public, server-rendered, indexable introduction. `LandingActions` reads the browser after load to offer Resume. `/dashboard` is the in-app Home | `src/app/page.tsx` |

Two facts shape the design. First, **client IDs are already engagement identities**: shares, approved versions (`inputs.client.id`), backups (`proposal.clientId`) and the server's 409 all compare client IDs. Second, **each tab already binds to one storage key for its whole life**, which is the property that keeps the sample sealed. Multiple-client management extends that same property; it does not replace it.

## 3. Approaches considered

**A. A registry beside today's workspace, one key per engagement, with the existing workspace left in place (recommended).** A small registry key lists engagements. Each engagement's workspace keeps today's envelope and version under its own key. The existing workspace stays at `atlas-proposal-engine` and becomes the first engagement: no copying, rewriting or deleting. Each tab binds to one engagement key at load, as the sample does today, and switching client is a full page load.
- **For:** zero data movement for existing advisors. A rollback to the current release still finds the same workspace under the same key. `STORE_VERSION` stays 11, so backups, migrations and approved versions are untouched. Isolation reuses the tested one-key-per-tab rule, and per-key Web Locks already exist.
- **Against:** switching client reloads the page (under a second on this app). Firm settings live inside each workspace (see decision D2).

**B. One key holding every engagement (`{engagements: {...}}`) with an in-memory switch.**
- **For:** an instant switch and a single write.
- **Against:** every save rewrites every client, so one corrupt write or a quota failure risks all clients. It needs a STORE_VERSION 12 migration that rewrites the existing workspace, which a rollback cannot read. An in-memory switch reintroduces the class of bug we must prevent: a pending save or an async result landing in the client that is now on screen. **Rejected.**

**C. Move everything to IndexedDB now.**
- **For:** more space, with transactions.
- **Against:** it rewrites tabSync, backup and hydration at the same time as the feature, and still isn't the server-backed end state. **Deferred:** section 10 makes server storage the next step instead, and section 9 records the size limits.

## 4. Design (approach A)

### 4.1 Storage layout

| Key | Holds | Written by |
|---|---|---|
| `atlas-proposal-engine` | Unchanged. The pre-existing workspace, now engagement #1 | That engagement's tabs only |
| `stratovell-engagement:<engagementId>` | The same `{state, version}` envelope for each engagement created after the update | That engagement's tabs only |
| `stratovell-engagements` | Registry `{format: "stratovell-engagements", version: 1, entries: Entry[]}` | The client list and create, rename, archive and delete actions, under the Web Lock `stratovell-engagements` |
| `stratovell-sample-workspace` and the sample flag | Unchanged; the sample is never a registry entry | Sample tabs only |

```ts
interface EngagementEntry {
  id: string;              // "eng_" + 16 random chars; never reused
  key: string;             // storage key: "atlas-proposal-engine" for the adopted workspace, else "stratovell-engagement:<id>"
  clientId: string;        // client.id when created or adopted; one live entry per clientId in a browser
  label: string | null;    // advisor's name for the engagement; null → show the client/household name
  createdAt: string;
  archivedAt: string | null;
  deletedAt: string | null; // tombstone: the key is removed, the entry is kept so old tabs can't re-create it
}
```

Names, stage, status and last activity are **derived** from each workspace when the list renders: one shared function over the existing engines (`proposalStatus`, readiness, `latestVersionFacts`). They are never copied into the registry, so the list cannot disagree with the engagement it describes.

### 4.2 Tab binding (the isolation rule)

- A tab decides its engagement **once, at load**, from `?e=<engagementId>` on the address, else from `sessionStorage["stratovell-tab-engagement"]` (set on first load, so reloading keeps the same client), else from the most recently opened live entry. The decision becomes `ACTIVE_STORAGE_KEY` exactly as `SAMPLE_MODE` does today, and the sample flag still wins.
- **Switching client is always a full page load** to `/engagement/...?e=<id>`. Before leaving, the tab waits for its own queued save to settle (`tabSync.settled`, the mechanism `startOwnEngagement` already uses). A save that has not settled is never redirected: it targets the key the tab loaded with, and nothing else.
- **No empty-key seeding for engagements.** A tab bound to an engagement whose key is missing does not save a blank or seeded workspace. It shows "This engagement isn't in this browser" with Open your clients. This closes the gap where hydration today saves seed state when nothing is saved.
- **Tombstone check before every write.** tabSync reads the registry entry inside the engagement's lock. A tab whose engagement is deleted refuses to save (a new outcome, `deleted`) and shows the same notice, so an old tab cannot bring a deleted client back.
- Per-tab Claude memory becomes per engagement: `stratovell-active-share:<engagementId>` and `stratovell-pending-question:<engagementId>`. Each is also checked against the share's `engagement.clientId`, as today.

### 4.3 Claude shares across clients

- The owner key stays one per browser; the server and Claude's connection are unchanged. Listing a browser's shares returns all its clients' shares. The **Proposal screen shows only shares whose `engagement.clientId` equals the bound engagement's client**. A share for another engagement is never offered there for update, draft, question or Stop sharing. The server's 409 stays as the second line of defence.
- **Review links** (`/copilot?share=<id>`, kept). The app looks the share up through the owner list, finds the registry entry with that `clientId`, and opens `/engagement/proposal?e=<thatId>&share=<id>`. If no live entry matches (deleted, or another browser), it says so and changes nothing. If the share is unknown, it does what it does today.
- **Stop sharing** keeps the Part 1 rule. Stopping this connection ends one share. "Remove all Claude access for this engagement" ends that engagement's shares only, never another client's.
- **Deleting an engagement that has live shares** first lists them and offers to stop them. Delete is refused while a stop is unconfirmed (that is, while its acknowledgement was lost and the server has not been rechecked). A deleted engagement's server shares cannot be reached from any other engagement, because no entry matches their clientId.
- The client list marks engagements with an active share ("Shared with Claude").

### 4.4 Lifecycle actions

| Action | Behaviour | Confirmation |
|---|---|---|
| **New engagement** | Writes the registry entry and the new key with a blank client (advisor, strategies and models copied from the most recently opened engagement, as `startNewClient` does today), reads both back, then loads `/onboarding?e=<id>`. Statement upload is the primary action; "Enter accounts manually" and "Try the sample" are secondary | None (creates only) |
| **Resume** | Full load of the engagement's last stage, `?e=<id>` | None |
| **Rename** | Sets the registry `label`; the client's legal name, approved versions and PDFs are untouched | None (undoable) |
| **Archive / Unarchive** | Sets `archivedAt`. Archived engagements are hidden from the default list, stay readable and editable, keep their shares (the list warns when an archived engagement is still shared) | Archive is a quiet action with Undo |
| **Delete** | Removes the engagement's key and tombstones the entry. Offers **Download a backup first** (default on) and lists live Claude shares to stop first | Typed confirmation of the client's name; states what is lost (accounts, N approved versions, M PDF records) and that it can't be undone in this browser |
| **Start a new client** (existing button on Profile) | Becomes **New engagement**: never replaces the current client again | — |
| **Restore sample data** (Profile) | Removed from Profile; the sample stays on its own key, reached from the client list | — |

### 4.5 Backup and restore

- **Download a backup** stays per engagement, in the same format. A later "Download all" is out of scope.
- **Restore** from the client list asks where the backup goes, based on the backup's client ID:
  - *No engagement has this client*: restore as a **new engagement**, the safe default.
  - *An engagement has this client*: **Replace that engagement** uses today's preview, pinned to the shown workspace, with a single write, **in that engagement's own tab binding**. Or Cancel.
  - A restore never writes into an engagement with a different client ID. One live engagement per client ID keeps share matching and approved-version validation unambiguous.
- Restore from inside an engagement (the existing Profile control) remains "replace this engagement", but is refused when the backup's client differs. The refusal offers "Restore as a new engagement" instead.

### 4.6 Sample isolation

Unchanged in kind. The sample keeps its own key and flag, is never written by an engagement tab, and engagement tabs never write the sample. In the list it appears as one clearly labelled row, "Fictional sample", outside the search results, never mixed with real clients, and never deletable as a client.

### 4.7 Safeguards added at approval (13 December 2026)

**Older builds and deleted engagements.** A build released before this one knows only `atlas-proposal-engine`. It never reads the registry or a `stratovell-engagement:*` key, so it can't re-create an engagement stored there. Engagement #1 (the adopted legacy key) is the exposed case: if its key were simply removed, an older tab still showing that client would find the key empty, treat its own copy as current and write the deleted client back on the advisor's next action.

- **Delete never leaves a key empty.** Deleting any engagement replaces its saved workspace with a small *deleted marker*: `{"stratovellDeleted":{"engagementId","deletedAt"},"state":null,"version":1000000}`. The marker holds no client data.
- **Every build since the #127 release refuses to write over it.** That build's tab sync never writes over a save from a newer store version, and the marker's version is far above any store version. Such a tab stops saving and asks for a reload. This build recognises the marker itself: the save outcome is `deleted`, and the tab says the client was deleted in this browser and offers the client list.
- **The marker is written (and read back) first, then the registry entry is tombstoned**, inside the engagement's Web Lock and then the registry's, so a save waiting for the lock sees the deletion. The marker alone stops every save; if the tombstone can't be written, the list still reads the marker as deleted.
- **Not protected:** a tab opened before the #127 release (8 December 2026) and still open has no tab sync at all. Such a tab can't be detected, so this is recorded as a residual risk rather than claimed safe.
- **Rollback consequence:** if the previous release is redeployed after engagement #1 was deleted, that release finds the marker and refuses to save that slot (it reports a newer version). This is the intended protection. Redeploying the current release restores normal use.

**Destructive operations are restricted when their safety can't be established.** Delete and Replace (restore over an engagement) are refused, with the reason shown and nothing changed, when any of these holds:
- the browser has no Web Locks (the registry and the engagement can't be changed as one coordinated operation);
- the registry can't be read, or can't be written and read back the same;
- the engagement has a Claude share whose Stop sharing wasn't confirmed by the server (Part 1's lost-acknowledgement rule), or Stratovell can't list this browser's shares right now;
- the engagement is the one open in this tab with a save still waiting;
- the marker can't be written and read back the same.

**Statement-first onboarding is preserved.** On the client list, the primary action is **Upload a statement**. It creates the engagement and opens `/onboarding?e=<id>`. Entering accounts manually and opening the fictional sample stay as secondary actions.

**Firm settings stay in each workspace** (D2). A new engagement copies the advisor, firm, strategies and models from the engagement the list was opened from.

**Several engagements for one household, later.** Entries are keyed by engagement ID, never by client or household. "One live engagement per client ID" (D4) is enforced in a single function (`engagementForClient`) and in the restore routing, not in the storage layout. A later household-level grouping can add a `householdId` to the entry (registry format version 2) without moving any workspace.

### 4.8 Rulings made during implementation (for review)

Each ruling says what was decided, why, and what it costs if wrong.

1. **The list status leaves out Claude share facts.** Each row's stage, next step and readiness come from the same engines as the engagement's own screens, with the share treated as unknown. A live share shows as a separate *Shared with Claude* tag from the server's share list. Why: the list reads every engagement without loading it into the store, and share state lives on the server. Cost if wrong: a row can say *Share with Claude* for a client whose share is already current; opening the client shows the accurate status.
2. **In-place client replacement is gone.** *Start a new client* and *Restore sample data* (Client profile), *Reset everything* and *Restore sample data* (Settings) and *Load as new client* (Import Center) overwrote the open workspace with another client. Each now points to the client list, where a new client gets its own engagement. Why: every one of them broke the isolation rule. Cost if wrong: an advisor used to those buttons looks for them; the profile page keeps a *New client* link to the list.
3. **Engagement #1's entry follows only an older build's swap.** This build never changes an engagement's client (ruling 4). If the legacy key holds a different client than its registry entry records, because an older build's *Start a new client* swapped it before or during the update, and no other live engagement holds that client, the entry's client ID is updated when the list loads. The workspace itself is never rewritten, so the client's data is kept as found. Why: otherwise the restore routing and share filtering would treat the legacy slot as the old client. Cost if wrong: none to data; the older client's workspace was already overwritten by the older build.
4. **One client per engagement, including engagement #1 (owner, 14 December).** Once the client list exists, Settings' restore replaces only the open client with its own backup, in every engagement. Another client's backup is refused with nothing changed and is restored from the client list, which routes it to a new engagement or, for a client already in the list, to a preview-pinned replace of that client. The earlier exception that let engagement #1 take another client's backup is removed. Inside an engagement, the store actions that start over (`startNewClient`, `loadImportedEngagement`) reset that engagement's own client and keep its client ID; no screen offers them there, and a different client starts from the list. Before the list exists (a first visit, no registry) the released single-workspace restore is unchanged. Whether the list exists is read at each decision, not when the tab loaded (`currentEngagementId()` in `src/store/binding.ts`, after Codex's review of `90c55bf`): a first-visit tab still open after another tab adopts its workspace as engagement #1 follows the engagement #1 rule from then on, and the check is repeated inside the coordinated write. Tests: `tests/engagementTabs.test.ts` (refusal in #1 and in a list engagement, a stale first-visit tab, identity kept, approved versions isolated). Cost if wrong: a single-workspace advisor restoring someone else's backup takes one more step, from the list.
5. **The parked-workspace return (`/sample/return`) still writes the legacy key.** It restores the workspace an advisor parked before opening the sample in an older build. Engagement #1's client refresh (ruling 3) keeps the registry in step. Cost if wrong: limited to advisors who parked a workspace in an older build.
6. **"Last opened" is recorded when an engagement screen renders,** not when a tab binds. Why: the client list itself binds a tab and would otherwise mark every client as opened. Cost if wrong: a client opened and left within the first render shows *Not yet*.
7. **Share blockers in the browser test are a stubbed share list.** The acceptance run replaces the server's share listing for this browser with one fictional active share, to show the delete blocker, Stop sharing and the confirmed revocation. The server's share and revocation rules are covered by the real-PostgreSQL tests.

## 5. Migration design

**Principle: adopt, don't move.**

1. **First load after the update** (any tab, under the `stratovell-engagements` lock): if no registry exists and `atlas-proposal-engine` holds a workspace, write a registry with one entry `{id: new, key: "atlas-proposal-engine", clientId: <read from the workspace>, label: null}`. The workspace text is **not** parsed for rewriting, migrated, copied or deleted. If the key is empty, write an empty registry.
2. **Idempotent and race-safe.** A second tab that finds a registry under the lock does nothing. A tab still running the previous release keeps writing `atlas-proposal-engine` with today's tabSync rules, and the adopted entry simply sees those writes.
3. **Rollback.** Deploying the previous release again ignores the registry and the `stratovell-engagement:*` keys. The advisor sees engagement #1 exactly as before. Engagements created after the update stay in storage, untouched, and reappear when the new release returns. The rollback notes will say this.
4. **Legacy parked key** (`stratovell-parked-workspace`). Its existing restore offer remains. Restoring it creates a **new engagement** rather than replacing #1.
5. **No `STORE_VERSION` change.** Workspace shape, backups (schema 1), approved snapshots and PDF records are unchanged. The registry has its own format and version.
6. **Failure.** If the registry cannot be written (quota or private mode), the app falls back to today's single-workspace behaviour with a visible notice. Nothing is lost.

### Impact note (CONTRACT_IMPACT_CHECKLIST)

| Contract | Change | Consumers to cover |
|---|---|---|
| Persisted workspace (`atlas-proposal-engine`, v11) | **None** to shape. Engagement tabs may bind to other keys with the same envelope | `useStore` hydrate/persist, `tabSync`, `workspaceSummary`, `LandingActions`, backup create/restore |
| New registry `stratovell-engagements` v1 | New | Client list, tab binding, tabSync tombstone check, review-link routing, restore routing, migration |
| Tab binding | `ACTIVE_STORAGE_KEY` from `?e=`/session/registry, after the sample flag | Every page (via the store), `startOwnEngagement`, `/sample/*`, onboarding |
| Empty-key hydration | Engagement tabs never seed into a missing key | Hydration, first visit, sample |
| tabSync | New refusal `deleted` (tombstoned engagement, or the deleted marker in its key); engagement keys are never seeded when missing | All save paths, UI notices for refused saves |
| sessionStorage share memory | Keys gain the engagement ID | `useConnector`, `pendingQuestion`, CopilotWorkspace, ProposalShare |
| Share routing | Shares filtered by bound client; review links resolve to their engagement | `shareState`, ProposalShare, CopilotWorkspace, `/copilot` and `/engagement/proposal` `?share=` |
| Server | **None** (owner key, shares and the 409 unchanged) | — |
| Backup format | **None**; restore gains a destination choice | `workspaceBackup` restore UI, Profile restore |
| Readiness, engines, consent, approved versions, PDF route | **None** | — |
| Routes | `/clients` added; in-app Home links point to it | Topbar logo, `SAMPLE_HOME` exits, onboarding exits, `/dashboard` |

## 6. The home screen (design)

The application home is `/clients`. **Decision D1 for the owner:** `/` stays the public, server-rendered introduction, because it is indexable and a server page can't read browser storage. Its primary action for a returning advisor becomes **Open your clients**, and for a first visit it stays **Upload a statement**. Every in-app "Home" (the logo and the topbar) goes to `/clients`. The current per-client `/dashboard` becomes the engagement overview, reached from a client's row.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Stratovell                                              Firm name   [AB]     │
├──────────────────────────────────────────────────────────────────────────────┤
│ Clients                                       [ Upload a statement ]  New ▾  │
│ 7 active · 2 archived                         (New ▾: Enter manually,        │
│                                                       Restore a backup)      │
│ [ Search by client, household or account…   ]  Active ▾   Any stage ▾        │
│                                                                              │
│  Client / household        Stage       Proposal                Last activity │
│  ───────────────────────────────────────────────────────────────────────────  │
│  Okafor household          Proposal    1 to approve · Shared    Today 14:02 ›│
│  Jonathan & Helena Reyes   Deliver     Version 2 issued         12 Dec      ›│
│  Margaret Lin              Portfolio   Statements to check      9 Dec       ›│
│  New client (unnamed)      Client      Not started              9 Dec       ›│
│                                                                              │
│  Fictional sample · Okafor household (sample)                  Open sample › │
└──────────────────────────────────────────────────────────────────────────────┘
Row menu (⋯): Rename · Download a backup · Archive · Delete…
Phone: rows become two-line cards (name + status; stage + time), with search and
filters in a sheet. The primary button stays in the header.
```

- **Status column** uses the same text as the engagement's own readiness pill and next action, from the same engines, so the list and the screen can never disagree. The stage is the first incomplete stage, using the stage completion markers fixed in Part 1.
- **Empty state** (a new advisor): one sentence and **Upload a statement**, with "Enter accounts manually" and "Try the sample" as text links.
- **Search** matches client name, household name, engagement label and account names, case- and accent-insensitive. Filters: Active, Archived or All; stage; "Shared with Claude"; "Has an issued version".
- The visual language is the app's own: navy and gold tokens and the existing serif display for the page title. Rows are a quiet table with no cards, so the list reads like a book of business. A high-fidelity mockup comes with this document (`docs/evidence/multi-client-design-2026-12-13/`).

## 7. Decisions needed from the owner

- **D1. Home address.** `/clients` as the application home, with `/` remaining the public introduction (recommended), or `/` itself rendering the client list for returning browsers (loses server rendering and indexing of the introduction).
- **D2. Firm settings.** Recommended: keep them in each workspace, copied into new engagements from the last one opened (no persisted change, as today). Changing branding in one engagement then doesn't update the others. The alternative is one shared firm key, which changes the persisted contract of every workspace and its backups.
- **D3. Delete.** Recommended: a hard delete of the workspace (its key keeps only the deleted marker of 4.7), with a tombstone and **Download a backup first** on by default. The alternative is a soft delete kept for N days, which keeps client data in the browser longer than the advisor expects.
- **D4. One engagement per client ID** (recommended). Restoring a backup of a client who is already present replaces that client or is cancelled; there is no duplicate. The alternative (duplicate as a copy) requires re-keying client IDs, which breaks approved-version validation.

## 8. Tests (written before the code; each must fail first)

| Area | Test |
|---|---|
| Migration | An existing v11 workspace is adopted byte-for-byte (key text unchanged); a second tab's concurrent adoption makes one registry; an empty browser gets an empty registry; registry write failure falls back to single workspace |
| Rollback | After adoption, the previous release's store loads `atlas-proposal-engine` unchanged |
| Multiple households | Create A, B and C; each one's accounts, holdings, discovery, recommendations, alternatives, approved versions, PDF history and share memory are in its key only; editing B leaves A's and C's keys byte-identical |
| Simultaneous tabs | Tab 1 on A and tab 2 on B both saving: no cross-write. Two tabs on A use today's tabSync outcomes. A tab on A whose engagement is deleted in another tab refuses to save (`deleted`) and never re-creates A's key |
| Pending save + switch | A queued save in A, then switch to B: the save lands in A or is refused; B's key is unchanged |
| Switching while sharing | Share A with Claude, switch to B: B's Proposal shows no A share, draft, question or Stop sharing. Stopping all access on B leaves A's share live. A's review link opens A, not the bound B |
| Review link | `/copilot?share=` for A opens `?e=A`; for a deleted engagement it says so and writes nothing; legacy links still resolve |
| Backup and restore | Backup of A restores as new when A is absent; replaces A (preview-pinned) when present; is refused into B; sample never restorable into a client |
| Historical versions | After switching away and back, and after a restore, A's approved versions and final-PDF records are retrievable and byte-identical; the final-PDF route still validates the version |
| Sample isolation | The sample is never listed among clients and never written by an engagement tab; engagement tabs never write the sample key |
| Destructive confirmations | Delete requires the typed name; offers backup; lists live shares; is refused while a stop is unconfirmed |
| List correctness | Stage and status in the list equal the engagement's own pill and next action (shared function) for the five Part 1 states |
| Browser | Desktop and phone: list, search, filters, create via statement, rename, archive, delete, two-tab isolation, share switching, restore |

## 9. Limits of browser storage (to be stated in the product and docs)

- Clients live **only in this browser profile**. Another browser, device or private window doesn't see them. Clearing site data deletes them. Backups are the advisor's copy.
- localStorage is about **5 MB per site** in common browsers. A workspace with several approved versions is roughly 50–300 KB (to be measured on the sample with 3 versions before implementation). The list shows the storage used and warns at 70%; a save that fails for quota is refused with today's "failed" outcome and never partially applied.
- The data is not encrypted at rest and is readable by anyone using this browser profile. It is not a secure multi-user system and is not suitable for real client data. Public mode stays synthetic-only, per PII_PROTECTION.
- No audit trail of who changed what beyond the existing share timeline and approved-version records.

## 10. The path to authenticated, server-backed storage

1. **Advisor accounts** (signed-in advisor, firm tenant), reusing the hosted auth already in `src/server/hosted`.
2. **Engagements table** keyed by `(firm_id, engagement_id)`, with a revision number and optimistic concurrency. This is the same pattern as share revisions (`0003_share_revision`): a write names the revision it read and is refused on mismatch, which is tabSync's compare-and-write moved to the server.
3. **Registry to server.** The client list is a query; archive, rename and delete become server actions with an audit log; delete becomes a retention-policy decision (records retention for advisers) rather than a key removal.
4. **Shares bound to `engagement_id`** server-side, instead of matching by client ID in the browser.
5. **Browser storage becomes a cache** with an outbox (the share outbox pattern from Task 5). The registry's `key` field maps cleanly to a server ID, so each engagement migrates individually by upload, with the local copy kept until the server confirms the same revision hash.
6. **Encryption at rest, access control per advisor, and a data-processing review** before any real client data. This is a separate owner decision with legal input (LICENSING and PII_PROTECTION).

## 11. Delivery order (after approval)

1. Registry engine and migration (pure functions plus tests), with the tab-binding rule and tombstone in tabSync.
2. Share memory per engagement; share filtering; review-link routing.
3. `/clients` list (frontend-design), create via statement, rename, archive and delete with confirmations, plus restore routing.
4. Profile clean-up (New engagement; sample moved to the list), Home links.
5. Browser acceptance on desktop and phone with isolated `*.localhost` origins, including two-tab, switch-while-sharing and restore. Then the PG gate, CI and a draft PR.
