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

## Limits
- `localStorage` has no compare-and-set across tabs, and browsers pass a write to other tabs after a few milliseconds. Two writes from two tabs inside that window can't see each other. Edits made by hand in two tabs can't land that close; this is recorded, not hidden.
- Each tab still keeps its own key (advisor or sample), chosen when it loads (#123); the two keys are guarded separately.
- A page effect that saves re-derived data with fresh ids or times would make two tabs re-save each other's work. The sweep checks every page for it ([echo-sweep.cjs](../evidence/cross-tab-2026-12-06/echo-sweep.cjs)); a new page that saves derived data should be added to it.
- Only the holding drawer and value-review Undo were changed for forms open across another tab's change. Any other form that keeps its own copy of a record while open, and is saved after another tab changed that same record, writes what it shows; the notice tells the advisor that this tab was updated. Store actions themselves always apply to the latest save.
- A tab adopting another tab's save shows the routine notice even when only re-derived checks changed.

## Checks
- `tests/tabSync.test.ts` (Vitest).
- Playwright with two tabs on an isolated `*.localhost` origin and fictional data: [docs/evidence/cross-tab-2026-12-06](../evidence/cross-tab-2026-12-06/README.md).
- Required: `npm run typecheck`, `TZ=UTC npx vitest run`, `TZ=UTC npm run eval`, `npm run build`.
