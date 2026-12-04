# Stratovell UX review: an advisor's planning tool, not a demo

**4 December 2026 · Review of the live site (production `d740840`)**

## How this review was done
- **Sources:** two.
  1. Your own live use today: leaving the sample, restoring a backup, re-adding the connector, and Claude's question that couldn't be answered.
  2. My walkthrough of every page on the live site, using the fictional Okafor engagement. I ran it once as a brand-new advisor with an empty client, and once with the client restored.
- **Lens:** can a working advisor take one real client from statement to an issued proposal without help?
- **Limits:** there's one real user (you) and one tester (me), and no analytics or outside advisors. Treat each finding as a strong hypothesis, not a measured result.

## What already works
- **The PDF import:** a clean statement gives 8 of 8 holdings, each with an asset class and date, plus "Matches the statement's total". That's a real advisor time-saver.
- **The trust model:** nothing is shared without consent, and nothing is approved for you. It's stated clearly and consistently.
- **The objectives questionnaire:** it records an answer and its review separately, and it says plainly that "nothing is filled in for you".

---

## Findings, most important first

### 1. Claude's questions are a dead end
**What happens:** Claude asked whether Account 1 is taxable or tax-deferred, and what the cost basis is on Holdings 1–4. Stratovell shows the question and says to "Record and review the answer in Client objectives". Client objectives has no field for either.
- The tax-type half is information Stratovell already has: the account is recorded as *Taxable Brokerage*. The share sends the type as the raw word `brokerage`, which doesn't state the tax treatment.
- The cost-basis half has nowhere to go from this screen. Cost basis lives on each holding in Accounts & Assets, and nothing links there.
- **Evidence:** your live test today ("VERY unclear where it wants me to answer that question"). The code sends every question to Client objectives (`AllocationProposal.tsx`, `CopilotWorkspace.tsx`).
- **Impact:** a blocker. Asking a question is one of Claude's three designed outcomes, so any data gap stops the proposal.
- **Confidence:** high.

### 2. Discovery doesn't capture the facts a proposal depends on
- **No tax treatment per account:** taxable, tax-deferred or tax-exempt isn't recorded or shared explicitly.
- **No cost basis or gains:** the PDF import doesn't read them, and nothing says they're missing.
- **No client facts beyond preferences:** no ages or dates of birth, income, assets held elsewhere, or investment experience.
- **Risk is three buttons:** willingness and ability are Low / Moderate / High. There's no scored risk-tolerance questionnaire and no resulting risk profile. The advisor's own target weights (Allocation desk) aren't linked to the profile at all.
- **Securities to retain and restricted investments are free text,** not picked from the client's holdings.
- **Evidence:**
  - Claude's question was caused by exactly these gaps.
  - The Client objectives and Allocation desk pages.
  - Your request in the video brief for a "risk tolerance questionnaire and client risk profile".
- **Impact:** high. These answers decide the proposal, so Claude either asks or guesses.
- **Confidence:** high.

### 3. Imported data is mislabelled or silently incomplete
- **Wrong source label:** holdings read from the PDF show the source badge **MANUAL** in Accounts & Assets, while the dashboard says "Statement value 8 / 8". The holding's price type is stored as `manual`, even though its valuation source is the statement.
- **Low confidence on a clean statement:** every row is marked low extraction confidence. That feeds an unexplained **Data quality score 70 · 15 flags**.
- **No missing-data summary:** cost basis was missing from the statement, and the import never says so.
- **An empty source record:** after a restore, Statement Workbench lists the PDF as "Extracted" with "Extracted holdings (0)", because backups don't keep extracted rows.
- **Impact:** high. An advisor can't trust or explain the numbers to a client.
- **Confidence:** high.

### 4. The navigation follows the system's parts, not the advisor's job
- **17 sidebar entries in 5 groups,** several of which overlap:
  - Import Center and Statement Workbench;
  - Stratovell AI, Allocation desk, Recommendations and Proposal Builder;
  - PDF Preview and Review & present.
- **Page titles don't match their menu labels:** "Recommendation Builder", "PDF Preview & Generation", "Source review & field mapping".
- **Irrelevant pages stay prominent:** Exchange rates is a main entry for a US-dollar-only client. It lists ten rates that are 218 days stale and all marked "Not in use". Assumptions & Disclosures repeats them.
- **Seed samples in real workspaces:** the Import Center shows "Quickstart samples" (Brokerage CSV, Swiss private bank, Crypto wallet) to every advisor.
- **Impact:** medium-high. Every session pays this cost, and new advisors don't know where to go next.
- **Confidence:** high.

### 5. Status and readiness signals contradict each other
- **An empty new client scores well:** Data quality **100** and readiness **16/20**, with nothing entered.
- **Three different counts for one idea:** the header says "Final PDF: 4 to resolve", the dashboard "4 items left", and the readiness card "16/20". Earlier builds counted 23 checks.
- **Holding the current mix can't be issued:** readiness requires at least one approved recommendation. "Maintain current mix", one of Claude's own designed outcomes, can't reach a final PDF.
- **A false badge:** Stratovell AI shows "SCRIPTED DEMONSTRATION · CLAUDE IS NOT CONNECTED" even when Claude is connected through the connector. That label refers to the API-key path.
- **Impact:** medium-high. Wrong signals erode trust in every other number.
- **Confidence:** high.

### 6. One client per browser, and switching is confusing
- **No client list.** The browser holds one engagement, plus the sample parked beside it.
- **"Return to The Blackwells"** is the only way out of the sample, and it doesn't say it means leaving the sample. Your own engagement and the sample are both Blackwell families.
- **Restore is refused while the sample is open,** and the message only says to leave the sample first.
- **Evidence:** your friction today, and the sample banner and `/sample/return` code.
- **Impact:** high for real use. An advisor has many clients. This is also the biggest structural limit, because storage is per browser.
- **Confidence:** high.

### 7. Every page opens with a wall of explanation
- **Long openings:** most pages start with a 2–4 line paragraph, and many sections add more.
- **System jargon an advisor must learn:** alternative, scope, denominator, context only, economic package, effective scope.
- **The Claude set-up tutorial is always open:** Stratovell AI shows the 4-step connection guide in full, even once Claude is connected.
- **Impact:** medium. It slows everyone down and hides the one thing to do next.
- **Confidence:** medium-high.

### 8. Sharing a different client with Claude needs Claude-side surgery
**What happens:** each authorization is one share. To share a new engagement, you had to disconnect or remove the connector in Claude and connect it again, outside Stratovell.
- **Impact:** medium, for every new client.
- **Confidence:** medium. It needs a design look at the authorization model before any change.

---

## Recommendations

### Phase 1: make the existing flow work end to end
1. **Answer Claude's question where it's shown** (finding 1).
   - Turn the question into an answer card on Stratovell AI, with the right input for the kind of question:
     - **Account tax type:** a picker for the account.
     - **Cost basis:** a small table of the named holdings with basis fields.
     - **Brief questions:** a link into that exact Client objectives question.
   - One button, **Send the answer to Claude**, updates the share. A ready-to-paste follow-up prompt comes with it.
   - Claude's link opens on that card.
2. **Share explicit tax treatment** (findings 1 and 2). Derive taxable, tax-deferred or tax-exempt from the account type, show it on the account, and include it in the share. This needs the contract-impact note, because it changes what Claude receives.
3. **Report what an import didn't find** (finding 3).
   - After an import, list the missing fields ("No cost basis on this statement: add it now or later"), with inline entry.
   - Add cost basis and unrealised gain columns to the holdings table.
4. **Fix the source labels** (finding 3).
   - Statement rows read "Statement · 30 Nov 2026", not MANUAL.
   - Recalibrate extraction confidence for clean tables.
   - Make the data-quality score clickable, listing what each flag is and where to fix it.
5. **Tell the truth in status** (finding 5).
   - One readiness count everywhere.
   - An empty client reads "Not started", not 100.
   - "No change recommended" becomes a valid, issuable proposal.
   - The Claude badge reflects the connector's state.

### Phase 2: organise the product around the advisor's job (findings 4, 6 and 7)
6. **Rebuild the navigation around four stages,** with a progress strip across the top:

   ```
   Client          Holdings          Proposal                Deliver
   profile         accounts          Claude (Stratovell AI)  review & approve
   objectives      import + review   allocation              meeting view
   risk profile                      recommendations         final PDF
   ```

   - Merge Statement Workbench into Import.
   - Move Exchange rates and Assumptions into Settings and Deliver, and show the rates only when a client holds more than one currency.
   - Make the page titles match their menu labels.
7. **Add a client list as the home screen.**
   - Each client is a row with its stage. The sample is one row, labelled Sample.
   - "Add client" offers three ways: blank, from a statement, or from a backup. That removes the leave-the-sample-first rule.
   - The storage design behind it (still in the browser, or a server) is a separate decision for you.
8. **Cut the copy to one line per page,** with details on demand.
   - Put the jargon in a glossary, or rename it: "alternative" becomes "scenario", "scope" becomes "accounts in this proposal".
   - Collapse the Claude set-up guide once a connection exists.
   - Remove the seed quickstart samples from real workspaces.

### Phase 3: deepen the planning (finding 2)
9. **A scored risk-tolerance questionnaire.** It produces a risk profile, which suggests a target allocation band. The advisor confirms or overrides it, and the reason is kept. Claude sees the confirmed profile.
10. **Client facts:** ages, income, outside assets and experience. Retain and restrict entries are picked from the actual holdings.
11. **Sharing a new client without reconnecting in Claude** (finding 8). Design this first, then build it.

---

## Open questions only you can answer
- **Who is the first real user?** A solo RIA, an advisor at a firm, or a firm's operations team? This decides how much of the risk questionnaire the product owns, versus importing the firm's own.
- **Should client data leave the browser?** A client list works either way, but a multi-device, multi-advisor tool needs server storage. That's a security and compliance decision.
- **Does Stratovell produce the risk profile, or record one made elsewhere?** That's a suitability-ownership question with regulatory weight.

*No application code was changed for this review.*
