# UI polish PR 6: sharing and connector presentation

Status: design and contract impact note, written before the first code change. Plan:
[FINAL_UI_UX_POLISH_PLAN.md](FINAL_UI_UX_POLISH_PLAN.md), PR 6 (items 8n and 8p). Backlog source:
[POST_MIGRATION_BACKLOG.md](POST_MIGRATION_BACKLOG.md).

Branch `feat/ui-pr6-sharing` from `feat/final-ui-ux-polish` (d833ed4). PRs 1 to 5 don't touch the files changed here.

## What the advisor saw before

### The consent page and the in-app share step (8n)

Both show one component, `SharePreview`. The consent page (`/oauth/authorize`) shows it in full. The in-app share step
(Proposal › Share the update, and the question card) shows it inside a collapsed **What Claude will receive**, and the
component then repeats that heading.

Measured on the fictional Okafor engagement (one account, eight holdings, three concentrated positions, one tax fact,
four pieces of free text), from the heading to the end, without the collapsed exact data: **445 words**.

The component lists what is shared, then what is never shared. Most shared items end with a "never…" clause that the
Never shared list says again:

| Shared item ends with | Never shared says again |
| --- | --- |
| The client isn't named. | the client's and household's names |
| Names and identifiers stay here. | holding names and identifiers (holdings are labelled Holding 1, Holding 2…) |
| never a position's exact percentage or the household's total | any position's exact percentage…, or the household's total |
| never the account's registration or institution | institutions, account numbers, account registrations and names |
| Other alternatives aren't shared. | other alternatives and their actions |
| never the statement or its file name | original statements, file names and source documents |
| Never a CIK or FIGI. | security identifiers (CIK, FIGI) |
| Not shared until reviewed | brief answers not reviewed, or changed since review |

The Never shared entry for out-of-scope accounts also restates, in a long parenthesis, how a concentrated position
outside the scope is labelled ("Position N"), which the concentration item already describes. Masking (what travels
under a label instead of its name) has no list of its own: it is spread over five items.

### Duplicate connector entries (8p)

During the migration, Claude.ai can list two Stratovell entries:

- the original connector at `https://atlas-proposal-engine.vercel.app/api/mcp` (plugin 0.1.0 or 0.1.1, or the custom
  connector added from Stratovell AI before the migration);
- plugin 0.1.2's connector at `https://stratovell.vercel.app/api/mcp`.

Neither Stratovell AI's **How to connect Claude** steps nor the install notes say which to keep. The plugin README says
"install only one Stratovell plugin at a time" but not what to do about a custom connector, and it is inside the 0.1.2
zip.

## Decisions

### 8n: three short lists, each thing said once

`SharePreview` shows:

1. **Shared**, one line per kind of data, with its count and labels: the reviewed brief (and, when some answers aren't
   reviewed, which ones Claude sees as unknown), the accounts in scope and the reporting currency, the holdings and what
   is shared of each, classifications, the approved list, concentrated positions grouped by level, tax facts, targets
   and actions, statement completeness, and the holdings named by the advisor (security-specific sharing only). The
   free text follows as **Shared word for word**, with its warning unchanged in substance.
2. **Shared under a label**: what travels with a label in place of its name, once: accounts, holdings and approved
   securities ("Account 1", "Holding 1", "Approved security 1"…), except the holdings the advisor named; concentration
   as a level, 8% or 12% or more; a concentrated position outside the scope as "Position N"; the engagement as
   share-only IDs and a fingerprint, stored encrypted.
3. **Never shared**: the existing list, with every entry kept. Only the out-of-scope entry loses its parenthesis, which
   moves to Shared under a label.

The "never…" clauses on shared items go, apart from the approved list's "never the price or where it comes from",
which no other list says. Duration, browser binding, Stop sharing and "nothing is added, approved or issued without
you" stay, in one sentence pair. **Show the exact data** stays.

In the in-app share step the component no longer repeats the **What Claude will receive** heading that its collapsed
summary already shows (`heading={false}`). The consent page keeps its heading.

Stratovell AI's one-line privacy summary (its full list on demand) uses the same Never shared list, so it loses the
same parenthesis; its shared line gains "a concentrated position outside the scope only as Position N".

Rulings:

- **The payload doesn't change.** `connectorShare`, `connectorPreview`, `buildShare`, masking, the exact data, the
  consent checkbox, the pre-share checks and every server check are untouched. Only text and layout change.
- **Every masked and never-shared fact stays on the page**, measured by a test that lists them.
- **`CONNECTOR_NEVER_SHARED` keeps all twelve entries.** It is display text, read only by `SharePreview` and
  `ClaudeConnection`; no server, tool or test reads its wording.
- **Test ids stay**, so earlier evidence scripts and tests still find the same elements.

### 8p: say which entry to keep, by address

A connection belongs to the address it was made at, and each address keeps its own browser storage, so the entry to
keep is the one whose address matches the site where the advisor's work is saved.

- **Stratovell AI, How to connect Claude**: when the page's own connector address is one of the two production
  addresses, a short note under the steps says that Claude may list two Stratovell entries during the move to the new
  address, names both addresses, says to keep the one shown above (this page's), and how to remove the other in Claude:
  a custom connector under Customize › Connectors, a plugin under Customize › Plugins. It adds that shares made through
  the removed entry stay until they expire or are stopped here. On any other address (a preview or rehearsal site) the
  note isn't shown, since neither entry would match.
- **Install notes**: a new `integrations/claude-plugin/INSTALL_NOTES.md`, outside the plugin package, says the same,
  with both addresses. `docs/roadmap/CLAUDE_PLUGIN_POC.md` links it.
- **The plugin package and its zips don't change.** The 0.1.2 README is inside the delivered 0.1.2 zip, which matches
  the package byte for byte today. Editing it would make the package differ from the zip the owner has; rebuilding the
  zip would change a delivered artifact. Both are avoided. A later plugin version can carry the note.
- **No authorization change.** Nothing about addresses, allowlists, tokens or shares changes; the note is text.

The two addresses come from one module, `src/components/connector/connectorAddresses.ts`, built from
`PRODUCTION_ORIGIN` (the legacy address) and the primary address. A test checks them against the 0.1.1 and 0.1.2 zips'
`.mcp.json`, so the note can't name a wrong address.

## Contract impact note (CONTRACT_IMPACT_CHECKLIST.md)

- **Financial calculations, readiness, approvals, versions, PDFs:** untouched.
- **Persisted state:** none. `STORE_VERSION` stays 13. No backup, storage key or migration change.
- **Share payload and consent:** unchanged. The consent preview is still built from the same `ShareBuild` that is sent;
  only its wording and grouping change. Every consent, masking, isolation and never-shared test stays as it is and must
  pass unchanged.
- **Connector, OAuth and the two addresses:** unchanged. The note reads the connector address the status route already
  returns.
- **Plugin package and zips:** unchanged (see 8p).
- **Consumers of the changed components:** the consent page, `ShareStatus`, `QuestionCard` and `ClaudeConnection`.
  Each is rendered in a test.

## Acceptance

- The Okafor consent text is shorter than 445 words (measured by a test on the same engagement) and still contains
  every masked and never-shared fact.
- Each fact is said once: no Shared line repeats a Never shared entry.
- The in-app share step shows **What Claude will receive** once.
- Every existing consent, masking, isolation and plugin test passes unchanged.
- Stratovell AI names both addresses correctly on either production address, and shows no note elsewhere.
- Desktop and phone screenshots of the consent page, the in-app share step and the connection steps, before and after.

## Results

Evidence: [docs/evidence/ui-polish-pr6-2026-12-24](../evidence/ui-polish-pr6-2026-12-24/README.md). Same fictional
Okafor engagement for both builds, desktop and iPhone 13, isolated `*.localhost` origins, scripted OAuth client.

| | Before | After |
| --- | --- | --- |
| Consent page, What Claude will receive to Show the exact data (words) | 445 | 401 |
| In-app share step: "What Claude will receive" shown | twice | once |
| Two-entries note on a production address | none | both addresses, which to keep, how to remove the other |

What changed beyond the plan, and why:

- **"holding names and identifiers, unless you name the holding".** The Never shared entry used to say "(holdings are
  labelled Holding 1, Holding 2…)". In a security-specific share that is wrong for the holdings the advisor names, so
  the entry now says when the exception applies. The list still has 12 entries.
- **The out-of-scope Position N wording stays on the Never shared list.** The first draft moved it to Shared under a
  label. `tests/connector/concentrationParity.test.ts` pins it on the Never shared entry, and that test is unchanged,
  so the wording went back.
- **Account types in words.** The Shared list printed Stratovell's internal key ("ira_traditional"). It now uses the
  labels Stratovell shows elsewhere (`ACCOUNT_TYPE_LABELS`): "IRA — Traditional". This was already the case on d833ed4
  and is display only; the payload still carries the key.
- **Stratovell AI's privacy summary** now says how a concentrated position outside the scope is shared.

The production-address note was shown by answering `/api/connector` in the browser as the Stratovell address, since a
local build cannot run on either production address. Its render on both addresses, and its absence elsewhere, are
also tested (`tests/uiPolish/connectorEntries.test.ts`).
