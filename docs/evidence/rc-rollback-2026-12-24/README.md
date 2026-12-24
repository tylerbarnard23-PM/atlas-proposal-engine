# Rollback rehearsal: candidate data on the previous deployment (24 Dec 2026)

Release candidate, Phase 2 item 1 ([RELEASE_CANDIDATE_UI_POLISH.md](../../roadmap/RELEASE_CANDIDATE_UI_POLISH.md)). It
checks the three persisted additions (`listName`, `clientWording`, `heldSentences` with `heldFigures` and
`confirmedFigures`) across a rollback and a roll forward. It uses the fictional Okafor household and a scripted
stand-in for Claude, with no network.

## Steps

| Step | Build | What it does |
|---|---|---|
| 1 | Candidate (`feat/final-ui-ux-polish`, after the held-claim fix) | Takes up Claude's draft, approves version 1, saves the browser storage and two backups (with and without a list name), prints v1 |
| 2 | Previous deployment's source (`main` at 17dc0ec, the `src` that production runs) | Loads step 1's storage, checks v1, tries both backups, prints v1, edits a record, approves v2, tries its own export |
| 3 | Candidate | Loads step 2's storage, checks both versions, compares reprints byte for byte, restores step 1's backups, exports and restores |

Run from each worktree with:

```bash
RB_OUT=<dir> npx vitest run --config docs/evidence/rc-rollback-2026-12-24/scripts/vitest.rehearsal.config.mts <step>
```

## Results

The reports are [outputs/2-report.json](outputs/2-report.json) and [outputs/3-report.json](outputs/3-report.json).

On the previous deployment:
- The workspace loads. The v1 fingerprint matches, v1 stays unchanged, and the held fields survive an edit and save.
- The final-PDF check refuses v1 (`Unrecognized keys: "heldSentences", "heldFigures"`), so the route fails closed.
- Both candidate backups are refused for the same reason. The workspace's own export is refused, and nothing is
  exported or changed.
- Its preview of v1 prints both held sentences. That is a preview, not an issued document.
- v2, approved there, carries no wording marker and no held fields. Its client PDF prints the held sentences.

After rolling forward:
- v1 and v2 are stored unchanged, and the final-PDF check accepts both.
- The v1 client and record reprints are byte-identical to step 1.
- The v2 client reprint is byte-identical to the previous deployment's print.
- Both step-1 backups restore, the named one with its list name. A fresh export with the list name restores.

The recovery procedure is in the release-candidate document.
