# Part 2: from a client statement to a proposal

This part shows a fictional advisor turning a fictional client's brokerage statement PDF into a proposal with Claude. It reuses the voice set-up from the parent README (Kokoro, `tts.py`). All data is fictional, and recordings stay outside Git.

1. **Statement:** `python3 make_statement.py <work>/Okafor-statement-2026-11-30.pdf` writes a one-page synthetic statement for the fictional Okafor household. It has eight positions, with a total of USD 3,454,135.00.
2. **Voice:** copy `narration.json` to `<work>/`, then run `python -I ../tts.py <work> af_heart`.
3. **Screens:** `node record2.cjs https://atlas-proposal-engine.vercel.app <work>/live <work>/audio/durations.json <work>/Okafor-statement-2026-11-30.pdf`. It records a fresh visitor through these steps:
   - Start your own engagement, the client profile, and a brokerage account.
   - The PDF statement import (read in the browser), and confirming the values.
   - The objectives questionnaire and its review.
   - Stratovell AI.

   It then exports a workspace backup to `<work>/live/` without recording. The advisor restores that backup in their own browser to record Claude's side.
4. **Cards:** copy `cards/stmt-crop.png` into `<work>/cards/` and run `node cards2.cjs <work>/cards`. `stmt-crop.png` is the statement page rendered with `pdftoppm -r 200` and cropped to the text.
5. **Assemble:** `python3 assemble2.py <work> <out.mp4>` builds part A, from the title card to Stratovell AI, with captions, the fictional-data badge and loudness normalisation.
