# Video 2: from client statements to an approved proposal

This video follows a fictional advisor through the statement-first journey:

- import two statement PDFs and check them against their totals
- record goals and both sides of risk (willingness and ability to accept losses)
- share the brief through the Claude connector
- review the returned draft, add it and approve each action
- confirm values, pass readiness and approve a version
- issue the final PDF

All data is fictional. Recordings, audio, models and finished cuts stay **outside Git**. Use a work folder outside the repository.

The draft comes from the **labelled MCP test client**, not from Claude. No Anthropic key is set and no Claude call is made. The test client uses the same OAuth consent and `/api/mcp` tools as a real connection. Stratovell labels its draft "Test client example (not Claude)" wherever it appears, and the video keeps an on-screen note while it is shown. A clip of a real Claude conversation can replace this part only with the owner's separate approval.

## Pipeline

1. **Server:** build the app (`npm run build`), then start it locally with a throwaway PGlite database and key. Use the set-up from `docs/roadmap/HOSTED_CLAUDE.md`:
   - `COPILOT_MODE=hosted COPILOT_LIVE_PROVIDER=fake STRATOVELL_DEV_SIGNIN=1 STRATOVELL_CONNECTOR=1`
   - `STRATOVELL_PUBLIC_ORIGIN=http://connector.localhost:3976 DATABASE_URL=pglite:<work>/pg`
   - `STRATOVELL_CREDENTIAL_KEYS=k1:<random base64>`
   - then `npx next start -p 3976`, with no `ANTHROPIC_*` variables set.
   - Apply the hosted migrations to the PGlite folder first, with `migrate()` from `src/server/hosted/db.ts`.
2. **Voice:** copy `narration.json` to `<work>/` and run the parent folder's `tts.py` (Kokoro, local, no key): `python -I ../tts.py <work> af_heart`.
3. **Screens:** `PDFS=<dir> node record3.cjs v2 <work>/v2 <work>/audio/durations.json`.
   - `<dir>` holds `okafor-joint-brokerage-2026-11-30.pdf` and `okafor-rollover-ira-2026-11-30.pdf`, from `docs/evidence/statement-first-onboarding-2026-12-08/statements/`.
   - It records at 1920×1080 with marks per narration line, and saves the issued PDF as `<work>/v2/final.pdf`.
   - Between the `cut1` and `b16` marks, the recording pauses. During the pause, `draft.cjs` signs in as the test client, consents and sends its fixed draft with `propose_allocation`.
   - The draft's rationale contains no figures, so nothing is flagged as unsupported.
4. **Cards:**
   - Render PDF pages 1, 2, 4 and 9 with `pdftoppm -r 120 -singlefile -f N -l N -png <work>/v2/final.pdf <work>/cards/pdfN`.
   - Then run `node cards3.cjs <work>/cards`. It writes the intro, test-client, two PDF and closing cards.
5. **Assembly:** `python3 -I assemble3.py <work> <out.mp4>`.
   - Uses ffmpeg (libx264 and AAC), normalized to −16 LUFS.
   - Burns in one-line captions and the "Fictional data · demonstration" badge, and writes a matching `.srt`.
   - Adds the test-client note over the review segment.

## Narration rules

The rules in the parent README apply:

- Use only claims the screens show.
- Never say advisors tested it, that it saves time, or that it is compliant, secure or production-ready.
- Keep the test-client note on screen while its draft is shown.

Risk tolerance is shown as the two discovery questions. Stratovell has no scored risk profile.
