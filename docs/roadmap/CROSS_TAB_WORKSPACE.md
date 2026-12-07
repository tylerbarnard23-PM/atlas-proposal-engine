# Two Stratovell tabs, one saved workspace

**Problem.** The workspace store (`src/store/useStore.ts`) is persisted to `localStorage` whole, from whichever tab writes last. With two Stratovell tabs open on the same origin, a write in tab A replaces a change tab B saved a moment earlier. Example: the advisor records a cost basis in tab B, then edits anything in tab A, and B's answer is gone. Value-review Undo is per page visit, so it can't bring the answer back. PR #126 lists this under "For review" as predating it; the owner asked for it as its own work item. Video 2 is recorded with the fictional Okafor client in one Stratovell tab and Claude in another, so a second Stratovell tab must never lose data.

## Approach: follow the latest save, never write over it

1. **Adopt another tab's save.** A tab listens for `storage` events on its own workspace key and rehydrates from the saved copy. It checks again when it gains focus, becomes visible or is restored from the back-forward cache (a page in that cache misses `storage` events).
2. **Freshen before every store action.** Each store action first compares the saved copy with what this tab last read or wrote. If another tab saved since, this tab adopts that save, and only then does the action run. So an edit in tab A is applied on top of B's answer, not on a stale copy.
3. **Guarded write.** The persist storage writes only if the saved copy is still exactly what this tab last read or wrote. Otherwise the write is refused: this tab adopts the latest save and tells the advisor that its last change wasn't saved (`role="alert"`). With step 2 this can only happen in a race between tabs.
4. **A newer version is never written over.** If the saved copy has a higher store version than this tab knows (a tab still running an older deployment), this tab stops saving and asks for a reload. Today it would label the newer workspace v11 and save it.

The comparison is on the saved text itself, so any writer counts: another tab, a tab on an older build, or the landing page restoring a parked engagement. Nothing is added to what is saved.

### Alternatives considered
- **`storage` events alone.** Nothing stops a stale write: a missed event (back-forward cache) or one arriving after a write still loses data.
- **Merge by revision (three-way merge).** The workspace has cross-slice rules: removed-holding markers on recommendations, a draft's input basis, append-only approved versions, the funding reserve. A merged workspace that no tab ever showed would be unreviewed financial state. Refusing and adopting keeps one evaluated state.
- **Single-writer lock.** A background tab couldn't save late results (a PDF job's status, a connector share reply), and the advisor would have to take over the lock on every tab switch. Web Locks are asynchronous and store actions are synchronous.

## Contract impact note (written before editing)

| Area | Impact |
|---|---|
| **Persisted state** | **Shape: N/A.** No new field. The saved envelope stays `{ state, version }`, `STORE_VERSION` stays 11 and `migrateAtlasState` is unchanged; it still runs when a tab adopts a save from an older version.<br>**Write path: affected.** `src/store/useStore.ts` persists through a guarded storage in a new `src/store/tabSync.ts`, and every action is wrapped to freshen first. `restoreWorkspace` writes the saved copy directly before `set`, so it records that write as this tab's own. Hydration in a fresh tab is unchanged, including the first save of the seed. A rehydrate from another tab's save doesn't write anything back, so two tabs can't echo each other. |
| **Store paths** | **Affected.** Save, approve, reject, reopen, undo, delete, restore, start a new client and reset all run after adopting the latest save. Cancelling changes nothing. Current holdings change only through the advisor's own actions, as now.<br>**Evidence:** Vitest with two store instances sharing one storage (the "tab" pattern in `tests/sampleSession.test.ts`): the issue's example keeps both changes; a stale write is refused and reported; a newer version is never written over; restore; no echo; the sample and the advisor's keys stay separate. |
| **Backups** | **N/A for the format.** Export and restore schemas are unchanged. Restore only records its own write (evidence: restore in one tab, then an edit in the other keeps the restored workspace; existing backup suites pass unchanged). |
| **Engine and ordering, desk and previews, readiness, alternatives, money semantics** | **N/A.** No calculation, readiness gate or evaluator changes. A tab that adopts a save evaluates it with the same engines, in the browser and in the final-PDF route. |
| **Copilot and connector** | **N/A.** The snapshot, tools, share inputs and labels are unchanged. A returned draft is added through the same store actions, which now apply it on top of the latest save. |
| **Transitions** | **N/A.** Nothing is deleted, reclassified or redirected by this change. Adopting another tab's save shows that tab's own deletions, which went through the existing rules. |
| **Forms open across a change** | **Affected, display only.** A form opened before another tab's change and saved after it writes what it shows. Two paths are tightened: the holding detail drawer applies its change to the current record rather than the copy it opened with, and value-review Undo is dropped when this tab adopts another tab's save (Undo is a per-visit convenience; PR #126 separately makes it restore only its own fields). A notice tells the advisor this tab was updated. |
| **Privacy and authority** | Nothing leaves the browser. No new service, key, provider or model; no Anthropic call. Fictional data only in tests and browser checks. The advisor's authority is unchanged. |

## Changes since the note
The note above is as written before the first code edit. What the implementation added:
- **Re-derived portfolio checks (`setInsights`).** The two-tab sweep of every page found that Portfolio checks, on Stratovell AI, saves the checks it re-derives after every change, each time with new random ids and a new time. Two such tabs re-saved each other's identical checks without end. `setInsights` now saves only when a check itself changed (ignoring the id and the derivation time). An unchanged check keeps the id and time it was first saved with; nothing reads either from the saved copy (dismissals use `insightKey`). It is the only store path whose behavior changes in one tab: it no longer re-saves identical checks.
- **Background saves.** If such a save of derived checks is refused in a race, the tab follows the latest save and shows the routine "updated" notice, not the "your last change wasn't saved" alert, since the advisor changed nothing (`tabSync.inBackground`).
- **The holding drawer** also shows the holding as saved now, not only saves onto it: its own buttons read fields such as the note and the value from the holding they show. If another tab removed the holding, the drawer closes and nothing is saved, so it is never added back.
- **Alerts stay in view.** The "wasn't saved" and "newer version" alerts stick under the top bar; the routine update scrolls with the page and can be dismissed.

## Review of 0a074fe: one coordinated write per workspace (impact note, written before editing)

**Change.** Every write to a workspace's saved copy is now one compare-and-write. That covers store saves, a backup restore, and the restore's rollback.
- It runs inside a Web Lock named for the workspace key (`stratovell-workspace:<key>`). Same-origin tabs share the lock, so no other Stratovell tab can read or write that key between the check and the write.
- Inside the lock, the write:
  - reads the saved copy;
  - refuses if the copy is from a newer store version, or isn't the save this write was based on;
  - otherwise writes.
- The advisor's key and the sample's key have separate locks.
- In a browser without Web Locks, the same compare-and-write runs at once, as in 0a074fe.

**Store saves.**
- Each save records the save it was based on: what this tab last read or wrote, or its own save queued just before. Saves land in the order they were made.
- If another tab's save landed first, this tab's save is refused. The tab adopts the winning save and shows the "wasn't saved" alert.
- If this tab adopts another tab's save while its own saves are still waiting, those changes are gone. That is reported as "wasn't saved", not as a routine update.

**Backup restore and rollback.** `restoreWorkspace` runs as one coordinated operation and returns a Promise.
- It is refused, writing nothing, if:
  - the saved copy is from a newer store version ("Reload this tab first"), or
  - another tab saved since this tab last read it. This tab then shows that save, and the advisor can restore again.
- If applying the restored workspace fails, the rollback runs inside the same lock. It writes the previous copy back only if the saved copy is still the restored text; otherwise it keeps the winning save and tells the advisor.

| Area | Impact |
|---|---|
| **Persisted state** | **Shape: N/A.** The envelope stays `{ state, version }`, store v11; `migrateAtlasState` is unchanged.<br>**Write path: affected.** `src/store/tabSync.ts` gains the coordinated write; `useStore.ts` restore and rollback use it. |
| **Store paths** | **Affected.** `restoreWorkspace` returns `Promise<{ ok: true } \| { ok: false; error }>`.<br>Consumers: `WorkspaceBackupPanel` (awaits it) and the 8 suites that restore a backup (they await it).<br>Every other action is unchanged and synchronous; only its save waits for the lock. |
| **Backups** | **Format: N/A.** Restore is refused over a newer-format save, or over a save this tab hasn't seen; the existing restore error area shows the reason. |
| **Engine, readiness, desk, alternatives, money, Copilot and connector, transitions** | **N/A.** No calculation, gate, share or tool changes. |
| **Privacy and authority** | Nothing leaves the browser. No new service, key, provider or model. Fictional data only. |

**Tests (deterministic, with an injected lock manager).**
- Overlapping saves from two tabs: the first lands, and the second is refused, adopts it and alerts.
- The check and the write run in one lock grant.
- Restore over a newer-format save: refused, the newer save kept.
- Restore after another tab's save: refused, that save kept. Also refused when this tab adopted that save while the restore waited for the lock.
- Rollback after another tab has saved: the winner kept, and the advisor told.
- The sample and the advisor's locks are separate.
- Without Web Locks, writes run at once.

**Browser.** Two tabs on an isolated origin hold the real Web Lock to force overlapping saves. The refused tab shows the alert and the winning save is the one kept. A restore over a newer-format save shows the refusal and keeps that save.

**Limits.**
- `localStorage` itself isn't transactional. The lock coordinates every writer built with this change.
- A tab still running an older build doesn't take the lock. Its write can still race, and the compare catches what it can.

**Changes since the note (found while testing).**
- **A restore skips the pre-action adopt.** Every store action first adopts another tab's save. For a restore, that adopted a save the advisor hadn't seen and then wrote the backup over it. `restoreWorkspace` is now exempt (`freshBeforeActions(…, ["restoreWorkspace"])`), so its own check inside the lock refuses instead.
- **A restore waiting for the lock is refused if this tab adopts another tab's save meanwhile.** The `storage` event can reach the tab before the restore is granted, and then the saved copy matches what the tab last read. The restore therefore records the tab's adoption count when it is asked for, as saves already do, and refuses if it changed.
- **The restore preview is refreshed after a refusal.** "Replaces the current workspace" then describes what this tab now shows, so a second attempt is confirmed against the right workspace.

## Review of 38920cc: a restore confirms the workspace it previewed (impact note, written before editing)

Codex reproduced two restore cases at `38920cc`.
1. **A stale confirmation.** The restore preview describes the workspace the tab showed when the backup was chosen. If that workspace then changes (an edit in this tab, or another tab's save this tab adopts), "Replace current workspace" still restored over it. The advisor confirmed one workspace and replaced another.
2. **A queued save overwrote a successful restore.** A store action in this tab while a restore waited for the lock queued a save of the pre-restore workspace behind it. The restore succeeded but never invalidated that save, so it then landed. The tab showed the restored workspace, but a reload brought back the old one, with no warning.

**Change.**
- **The confirmation is tied to the workspace shown at the preview.** When a backup is chosen, the panel records the workspace this tab shows: exactly the text persist would save. `restoreWorkspace(next, { shown })` checks it inside the restore's coordinated operation, before anything is written. If it differs, the restore is refused and writes nothing.
- **A change refreshes the preview.** While a preview is open, any change to the workspace this tab shows refreshes it. "Replaces the current workspace" then describes the new workspace, and a note says the workspace changed and the restore needs confirming again. A click counts only for the preview on screen when it was made. "Replace current workspace" is disabled while a restore runs.
- **A successful restore invalidates every save made before it.** It advances the tab's adoption count (`epoch`), as adopting another tab's save does. A save queued against the pre-restore workspace is dropped, not written. With the confirmation check, an edit made while the restore waits refuses the restore instead, and that edit's save then lands as usual. So a dropped save can only come from a caller that passes no `shown`.
- **After reload, the restored workspace is the one that was shown.** The tests and the browser check compare the workspace a fresh load reads with the one the restoring tab displays.

| Area | Impact |
|---|---|
| **Persisted state** | **Shape: N/A.** The envelope stays `{ state, version }`, store v11; `migrateAtlasState` is unchanged.<br>**Write path: affected.** `tabSync.replace` gains a still-shown check inside the lock, and a successful replacement advances `epoch`. |
| **Store paths** | **Affected.** `restoreWorkspace(next, opts?: { shown?: string })` adds a "changed" refusal. A new `shownWorkspace()` returns the text persist would save.<br>Consumers: `WorkspaceBackupPanel` (passes `shown`); the suites that restore a backup call it without `shown`, as before. |
| **Backups** | **Format: N/A.** The preview is recomputed when the workspace changes. Restore is refused when the confirmed preview is out of date. |
| **Engine, readiness, desk, alternatives, money, Copilot and connector, transitions** | **N/A.** No calculation, gate, share or tool changes. |
| **Privacy and authority** | Nothing leaves the browser. The advisor's confirmation now binds to what they saw. Fictional data only. |

**Tests (deterministic, injected lock manager):**
- The workspace changes after the preview, by an edit in this tab or another tab's save adopted. The restore is refused with nothing written, and confirming again restores.
- A save queued behind a successful restore is dropped. The saved copy is the restored workspace, and a fresh load shows what the restoring tab shows.
- An edit while the restore waits refuses the restore, and the edit is saved.

**Browser:**
- A preview open while another tab saves refreshes and asks for confirmation again.
- A restore followed by a reload shows the restored workspace.

**Changes since the note (found while testing).**
- **The restore's text and rollback point are taken when the operation runs,** not when the restore is asked for. A restore that failed after an edit made while it waited rolled memory back to before that edit, while the edit's save still landed: memory and the saved copy disagreed until reload. Now the rollback point includes the edit, and the saved text is the workspace the tab shows when the restore runs.
- **The no-storage path** also checks the confirmation.

## Review of d18b736: leave the page only after the save has landed (impact note, written before editing)

**Codex's finding (reproduced).** Since 0a074fe, a store action returns before its save lands: the save waits for the workspace's lock. "Start your own engagement" (`/sample/start-own`) calls `startNewClient()` and then replaces the whole page at once. If another Stratovell tab holds the lock at that moment, the page unloads before the save lands. The blank client is lost, and Client Profile opens on the fictional seed. Reproduced on a `d18b736` build: with the lock free, 5 of 5 runs saved the blank client; with another tab holding the lock, the advisor landed on "Jonathan & Helena Blackwell".

**Change.**
- **`tabSync` reports how a tab's saves ended.**
  - Each save made through persist records its outcome: written, refused (another tab saved first; this tab now shows that save), dropped (this tab adopted another save or a restore before it landed), newer (a newer version saved this workspace) or failed (the browser refused the write).
  - `tabSync.mark()` and `tabSync.settled(mark)` wait for every save made after the mark and report the first that didn't land. If the action queued no save, `settled` checks the saved copy instead: it must already be exactly what this tab shows.
- **Start your own engagement opens Client Profile only once the blank client is saved.**
  - The page takes a mark, starts the blank client and waits ("Saving the blank client…"). It moves on to Client Profile only when the save was written.
  - If a competing save won, or the browser refused the write, the page stays where it is and says what happened. The saved engagement is kept: a refused save means this tab now shows the winner; a failed write changed nothing. The page then offers a link that opens the saved engagement with a full page load.
- **An engagement saved by another tab after this page loaded is preserved.** Before it starts, the page first adopts any save made since it loaded. If this tab has adopted one, the page says an engagement is already saved, as it does for one found at load, and starts nothing.

**Other full-page navigations, checked.**
- None of the following changes the workspace through the store and then navigates before a save can land, so none has this defect:
  - the landing page's Try with a sample, `/sample/open`, `/sample/return` and its parked-engagement restore (they write `localStorage` synchronously through `sampleSession`, then navigate);
  - Leave the sample first, and the reload buttons;
  - Share update (a server call);
  - Connect Claude's sign-in (sessionStorage only).
- Recorded as a limit, not changed here: the `sampleSession` writes (opening and leaving the sample, restoring a parked engagement) don't take the workspace's lock. They check and write within one task in their own tab, and the cross-tab window they leave is the one 0a074fe had.

| Area | Impact |
|---|---|
| **Persisted state** | **Shape: N/A.** The envelope stays `{ state, version }`, store v11; migrations unchanged.<br>**Write path: affected, reporting only.** Saves record their outcome. No save is written, refused or dropped differently. |
| **Store paths** | **Affected.** `tabSync.mark()` and `tabSync.settled(mark)` are added. `startNewClient` is unchanged; `/sample/start-own` waits on it.<br>Consumers: `/sample/start-own` only. |
| **Backups, engine, readiness, desk, alternatives, money, Copilot and connector** | **N/A.** |
| **Transitions** | **Affected.** Start your own engagement opens Client Profile only after the blank client is saved; otherwise the advisor stays on the page with an explanation. |
| **Privacy and authority** | Nothing leaves the browser. Fictional data only. |

**Tests (deterministic, injected lock manager):**
- `settled` waits for a queued save, then reports it written.
- A competing save wins: refused, and the winner is kept.
- A failed write: failed, and nothing changed.
- A save dropped by an adoption.
- No save queued: the saved copy is compared.
- On the page, through `startOwnEngagement`:
  - it navigates only after the write;
  - it stays and explains when refused or failed;
  - an engagement another tab saved after load is kept.

**Browser:** on `d18b736` with the lock held, the advisor lands on the seed (reproduction). On the fix, with the lock held:
- the page waits;
- after release it opens Client Profile with the blank client, which survives reload;
- an advisor whose engagement is saved keeps it;
- an engagement saved by another tab while the page waits is kept, and the page explains.

## Review of 5f31828: a write refused inside startNewClient (impact note)

**Codex's finding (reproduced).** In a browser without Web Locks, a save runs synchronously inside `startNewClient()`. If the browser then refuses the write (a quota error), `startNewClient()` throws. `startOwnEngagement` didn't catch it, so the page stayed on "Saving the blank client…" and never offered the recovery link. The save tracker from `tabSync.mark()` was never released. Reproduced on a `5f31828` build with Web Locks removed and the blank client's write refused: 0 of 2 checks pass.

**Change.**
- **`startOwnEngagement` handles a thrown `startNewClient()`.** It reports `failed` with the browser's message, unless the tracker already recorded a more specific outcome (refused, dropped or newer). Any other unexpected error is also reported as `failed`; the page's own handler catches a rejection too.
- **The tracker is released on every exit.** `tabSync.release(mark)` runs in a `finally`, after success, refusal, failure or an exception.
- **A failed start leaves no blank client to save later.** After a failure, the tab shows the saved engagement again: `tabSync.revert()` reloads it from storage unless a newer save is pending. A later edit can't then write the blank client over it.

| Area | Impact |
|---|---|
| **Persisted state** | **Shape: N/A.** The envelope, store v11 and migrations are unchanged. |
| **Store paths** | **Affected.** `tabSync.release(mark)` and `tabSync.revert()` are added. `startNewClient` is unchanged.<br>**Consumers:** `startOwnEngagement` and `/sample/start-own` only. |
| **Transitions** | **Affected.** A refused write without Web Locks now leaves "Saving…", explains, and links to the saved engagement, as it already did with locks. |
| **Backups, engine, readiness, desk, alternatives, money, Copilot and connector** | **N/A.** |
| **Privacy and authority** | Nothing leaves the browser. Fictional data only. |

**Tests:**
- Without Web Locks, a refused write:
  - reports `failed`;
  - leaves storage unchanged;
  - shows the saved engagement again, also after reload;
  - adopts nothing;
  - releases the tracker.
- The tracker is released after success and after a refused save.
- With locks, a refused write is followed by a later save that doesn't write the blank client.
- The existing lock-contention tests are unchanged and pass.

**Browser:** scenario 5 in [the walkthrough](../evidence/start-own-save-2026-12-07/README.md). On `5f31828` it gives 0 of 2: the page is stuck on "Saving…". On the fix it gives 2 of 2, and scenarios 1 to 4 still pass.

## Limits
- `localStorage` has no compare-and-set of its own. Tabs on this build take the workspace's Web Lock around every check and write, so their writes can't interleave. A tab on an older build, or a browser without Web Locks, writes without it: two writes from such tabs inside the few milliseconds before the browser passes a write to other tabs can't see each other. Edits made by hand can't land that close; this is recorded, not hidden.
- Each tab still keeps its own key (advisor or sample), chosen when it loads (#123); the two keys are guarded separately.
- A page effect that saves re-derived data with fresh ids or times would make two tabs re-save each other's work. The sweep checks every page for it ([echo-sweep.cjs](../evidence/cross-tab-2026-12-06/echo-sweep.cjs)); a new page that saves derived data should be added to it.
- Only the holding drawer and value-review Undo were changed for forms open across another tab's change. Any other form that keeps its own copy of a record while open, and is saved after another tab changed that same record, writes what it shows; the notice tells the advisor that this tab was updated. Store actions themselves always apply to the latest save.
- A tab adopting another tab's save shows the routine notice even when only re-derived checks changed.

## Checks
- `tests/tabSync.test.ts` (Vitest).
- Playwright with two tabs on an isolated `*.localhost` origin and fictional data: [docs/evidence/cross-tab-2026-12-06](../evidence/cross-tab-2026-12-06/README.md).
- Playwright with the real Web Lock held to force overlapping saves and restores: [docs/evidence/cross-tab-locks-2026-12-06](../evidence/cross-tab-locks-2026-12-06/README.md).
- Required: `npm run typecheck`, `TZ=UTC npx vitest run`, `TZ=UTC npm run eval`, `npm run build`.
