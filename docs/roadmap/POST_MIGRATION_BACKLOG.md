# Stratovell post-migration backlog

Status, 24 Dec 2026: the migration is complete (#183 released; repository and Vercel project renamed; #184 released). Items 1–8q are planned in [FINAL_UI_UX_POLISH_PLAN.md](FINAL_UI_UX_POLISH_PLAN.md). This file is kept as written on 23 Dec.

These items are deferred until the branding migration is complete, as instructed on 23 Dec. None of them is being worked on during the migration. After the migration, pick them up in the order you choose, then produce the final LinkedIn demonstration.

## UI and UX
1. **The recommendation approval screen is too complex.** You found it slow on 21 Dec: "I was slowed down on the approval recommendation screen, it seems too complex."
2. **Rejecting and reopening a proposal takes many clicks** (23 Dec acceptance).
3. **A tap on the landing page in its first half-second does nothing**, because the page hasn't finished loading (23 Dec acceptance).
4. **Client-list names don't travel in a backup.** After a restore, the row shows the client's own name, and a Rename has to be applied again. Found in the 23 Dec migration rehearsal.
5. **Workspaces are saved only in the browser that created them** (23 Dec acceptance). This is a known product limit, not a defect. It is listed because the migration makes it visible.

## PDF
6. **The client PDF copies Claude's advisor-facing wording word for word** into its strategy and "Why" lines, such as "Revised after the advisor shared update 2…" and "Claude suggests:" (23 Dec acceptance).
7. **Each trade in a group repeats the group's rationale** in the client PDF (23 Dec acceptance).

## Video
8. **Video 2 findings from ChatGPT's independent review** (received 23 Dec). They are listed as given. Where one overlaps an earlier item, the item number is shown.
   - **8a.** Simplify recommendation review and approval around one clear next action. Keep every approval safeguard. Overlaps items 1 and 2.
   - **8b.** Clearly distinguish returned drafts, outdated proposals, shared updates and revised proposals.
   - **8c.** Remove the duplicate **Prepare proposal with Claude** buttons.
   - **8d.** Simplify the questionnaire's guidance and progress indicators.
   - **8e.** Improve the allocation desk's draft-status wording, and hide misleading empty agent traces.
   - **8f.** Separate client-facing proposal language from internal advisor and AI workflow details. Reduce repeated trade-group rationales and irrelevant boilerplate. Overlaps items 6 and 7.
   - **8g.** Investigate unmatched numerical claims that enter client proposals. Distinguish transaction funding from planned client withdrawal funding.
   - **8h.** Improve the initial hydration responsiveness, the statement-table density, and the restoring of client-list names from a backup. Overlaps items 3 and 4.
   - **8i.** After the final UI/UX release, produce a shorter LinkedIn demonstration showing the genuine claude.ai experience and the actual proposal contents.
   - **8j–8q. Findings from the real Claude.ai acceptance test of plugin 0.1.2** (23 Dec). They were added after the repeat-proposal defect.
     - The defect itself is corrected in draft PR #183, not in this backlog. #183 provides a minimal Start a new proposal, one scope for preview and approval, and a single deduplicated approval message.
     - The items below are the remaining presentation work.
   - **8j. Starting a fresh proposal for an existing client.**
     - #183 adds Start a new proposal to the Recommendations toolbar and to the refused approval dialog.
     - Still to do: make it the obvious first step after a version is issued, for example on Deliver and on the client home ("Prepare the next proposal"), and say there which version stays as approved.
   - **8k. Distinguishing historical recommendations from active recommendations.** Recommendations from issued versions should read as history (version badge, muted, collapsed by default), clearly separate from the working proposal's recommendations. Today they are shown in the same list.
   - **8l. Consistent preview and approval calculations.**
     - #183 makes readiness and approval judge the same scope as the preview.
     - Still to do: show the same figures in the approval dialog as in the preview (allocation, funding and the trade count), so the advisor sees the scope they are approving.
   - **8m. Actionable, deduplicated validation messages.**
     - #183 folds repeated trade-group messages and gives one recovery for version leftovers.
     - Still to do: audit every remaining readiness and approval message for a single next action and a button that performs it.
   - **8n. Simplified consent presentation.** The share consent page and the in-app share step should be shorter. They should show what is shared, what is masked and what is never shared, without repeating the same lists. Keep every consent safeguard.
   - **8o. Synchronizing concentration instructions and retained securities.** In the acceptance test, Microsoft had to be changed to Keep separately before Claude's update could exclude selling it. A retained security should update the concentration instruction (and the reverse) in one place, so the share never carries conflicting instructions.
   - **8p. Duplicate connector entries during the migration.** Claude.ai can show both the 0.1.1 connector (old address) and the 0.1.2 plugin connector (new address). Explain in the install instructions and on the Stratovell AI page which entry to keep and how to remove the other. Don't change authorization boundaries.
   - **8q. Clearer presentation of unsupported numerical claims.** When Claude's text cites a figure Stratovell can't match to its own results, show that plainly next to the claim. Explain what the advisor should do: edit the wording or confirm the source. Overlaps 8g.
9. **Video 2's closing card shows `atlas-proposal-engine.vercel.app`.** Re-render the closing card with the new address after the migration, before any publication. The video is not to be published yet.

## Sequence
1. PR #183 (repeat-proposal correction) passes CI, real PostgreSQL and Codex review, and is released on your approval.
2. The infrastructure renames are completed on your approval.
3. Then `feat/final-ui-ux-polish` is created from the latest main, with one consolidated implementation plan covering items 1–8q. It contains no wider redesign, no new paid services and no Gateway changes.
4. Video 2 is re-recorded (8i, 9) only after that release and on your instruction.

## Not in this backlog
- **Versions approved under older readiness rules can't be issued** (HTTP 422, "approve a new version"). This is an intended safeguard. Issued versions still reprint.
- **Developer-facing names stay as they are:** `ATLAS_*` local variables, `useAtlasStore` and similar code identifiers. They are optional later refactors, not product quality.
