# Start your own engagement waits for the save: browser evidence (PR #127, the review of d18b736)

Codex found that "Start your own engagement" replaced the page right after `startNewClient()`. With #127, a save waits for the workspace's lock, so the save could be lost. This walk reproduces the failure on a `d18b736` build ("prev") and checks the fix ("after").

**Setup.**
- Each scenario runs in a fresh browser context on an isolated `*.localhost` origin, served by a local `next start` of each build.
- A second page on the same origin holds the workspace's real Web Lock, as another Stratovell tab saving at that moment would.
- The data is fictional: the Blackwell seed, plus "Fictional Okafor Household" typed in. No AI, connector or network call.

Script: [walkthrough.cjs](walkthrough.cjs). Results: [results.txt](results.txt). **prev 1 of 6, after 6 of 6.**

| # | Scenario | prev (`d18b736`) | after |
|---|---|---|---|
| 1 | A first visit while another tab holds the lock | Leaves at once and lands on Client Profile with the fictional seed, "Jonathan & Helena Blackwell", still after reload ([prev-02](prev-02-client-profile-after-reload.png)) | Waits, saying "Saving the blank client…" ([after-01](after-01-waiting-for-the-save.png)). After release it opens Client Profile with the blank client, which survives reload ([after-02](after-02-client-profile-after-reload.png)) |
| 2 | A returning advisor's saved engagement | Kept (this guard passes on both) | Kept, unchanged ([after-03](after-03-saved-engagement-kept.png)) |
| 3 | Another tab saves an engagement while the page waits | Leaves for Client Profile with no explanation | Keeps that engagement, stays on the page and says why ([after-04](after-04-competing-save-kept.png)) |
| 4 | The browser refuses the blank client's write | Leaves for Client Profile on the seed with no explanation | Stays on the page; the saved engagement is as it was, and the advisor is told ([after-05](after-05-write-refused.png)) |
