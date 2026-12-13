# Task 7b: approved versions and delivery (impact note, written before code)

Plan: Task 7b of [the redesign plan](../superpowers/plans/2026-12-10-stratovell-redesign-plan.md), refined by the owner's requirements of 13 December 2026. It stacks on Task 7 (`claude/proposal-stage`).

## Today (at Task 7's head)
- **Deliver opens on "Review & present",** a former page. It shows a long description, the readiness panel, "Approve version N", and every approved version in one list. Each version has four equal buttons: meeting view, Issue final PDF, Draft copy and Download advisor record.
- **The words differ from screen to screen.** The page doesn't name the working proposal, an approved version, an issued document or changes made after approval as distinct states.
- **The PDF history tells documents apart by file name.** `requestPdf` doesn't record the advisor record at all. The next action filters out the advisor record with `/_Advisor_Record_/` on the file name.
- **A failed final PDF reads "Issued".** The version's document list prints "Issued <date>: <error>" for a failed final job.
- **The readiness pill disagrees with the next step.** The pill reads "Ready for the final PDF" as soon as the workspace passes readiness, even before any version is approved and while the latest version no longer matches. The next step then says "Approve version N".

## What changes
1. **Explicit document type on new PDF history entries.**
   - `PdfGenerationJob.documentType?: "client_proposal" | "advisor_record"`. `requestPdf` sets it on every new entry, and the advisor record is now recorded too.
   - The final-PDF route already takes `document=client|advisor_record`. It now also returns `X-Document-Type` with what it rendered.
   - `requestPdf` records a success only when that header matches the type it asked for. Otherwise nothing is downloaded and the job is recorded as failed ("The server didn't confirm which document it produced").
2. **One reader of the PDF history,** `src/engines/pdfDocuments.ts`:
   - `documentTypeOf(job)` gives `"client_proposal" | "advisor_record" | "unknown"`. The recorded type wins.
   - For an entry recorded before document types, the type is read from Stratovell's own saved-file scheme (`snapshotFileName`): `_Advisor_Record_v` or `_Wealth_Proposal_v`. Anything else is `"unknown"`. This compatibility rule applies only to entries with no recorded type.
   - `issuedClientProposal(history, snapshotId)` returns the latest succeeded final job of type `client_proposal` for that version. A failed, running or unknown-type job never counts.
   - It is used by:
     - the next action and stage rail (`useNextAction`, replacing the file-name regex);
     - `aiWorkFacts` (the Claude workspace's "issued");
     - the Deliver page;
     - PDF Preview's "Recent generations".
3. **A simpler Deliver,** at `/engagement/deliver` (the "review" section, unchanged address). Its states are named as four distinct things:
   - **Working proposal:** what the workspace holds now.
   - **Approved version N:** frozen, with its fingerprint.
   - **Issued:** a client proposal PDF was produced from that version.
   - **Changed after approval:** the working proposal no longer matches the latest version. The parts that changed are listed, from `snapshotStatus`.

   The screen reads in order:
   1. **Outstanding requirements:** the shared readiness panel, shown only while something is left.
   2. **Approve the working proposal:** "Approve version N", when there is no version yet or the latest no longer matches. The existing gate applies (`approveVersion` and `buildSnapshot`), unchanged.
   3. **Latest approved version:** "Download the client proposal", "Download the advisor record" and "Present". The issue state is one of:
      - "Client proposal issued <date>";
      - "Not issued yet";
      - "Last attempt failed: <reason>".

      If the working proposal changed after approval, the card says so with the parts. The version stays downloadable and presentable as approved; nothing in it is updated.
   4. **Previous approved versions,** collapsed. Each one keeps its fingerprint and its reprints (client proposal, advisor record, meeting view), all rendered from its own snapshot.

   The watermarked draft copy of a version stays available, as a link under each version.
4. **Agreement.** The readiness pill, the Deliver stage marker, each version's status and the next action read the same facts: the shared readiness view plus `latest = { version, current, finalIssued }`. The pill shows:
   - "Final PDF: N to resolve": readiness fails (unchanged);
   - "Ready to approve version N": readiness passes, with no current version;
   - "Ready to issue version N": the current version isn't issued yet;
   - "Version N issued": the client proposal for the current version was issued.

   The next action's delivery labels become:
   - "Approve version N";
   - "Download the client proposal for version N";
   - "Present version N".

   Deliver is done on the rail only when the current version's client proposal was issued (unchanged rule, now typed). A stale version is never "issued" for the working proposal: the status reads "Changed since approval" and the next step reads "Approve version N+1", after any readiness item.

## Unchanged
- `buildSnapshot`, `snapshotStatus`, `snapshotReadiness`, `finalIssuanceBlockers` and `checkSnapshot`, plus the fingerprints and the frozen inputs. No snapshot field is added, so existing fingerprints and reprints are byte-identical.
- The final-PDF route's gates (the version's record check, then readiness on its frozen inputs at the server's clock). Claude has no tool that approves, issues or presents.
- **Ruling (plan step "frozen advisor record"):** storing the sharing history in the approved snapshot is not done here. It would add a snapshot field and change every new fingerprint, and the owner's 13 December requirements don't ask for it. The advisor record keeps what it prints today.

## Contract impact checklist
| Area | Impact |
|---|---|
| Engine and ordering | N/A: no calculation changes. |
| Desk and previews | N/A. |
| Store paths | **Affected:** `recordPdfJob` stores the new optional field. The advisor-record job is now recorded. History stays capped at 25. No migration: an entry without the field is read by the compatibility rule. |
| Readiness | **Evidence:** the pill and next action read the same `view` and `latest`. The final-PDF route is unchanged apart from the response header. |
| Copilot | N/A: no snapshot or tool change. `claudeAuthority` still shows no tool can approve, issue or present. |
| Backups | **Affected:** the current (v11) PDF job schema accepts the optional `documentType`. Older envelopes stay strict without it. Export, restore and reload are tested with a typed and an untyped entry. |
| Transitions | N/A. |
| Alternatives | **Evidence:** "issued" stays per version, and `aiWorkFacts` keeps its alternative check. |
| Money semantics | N/A. |
| Privacy and authority | No new service, key or provider. Only the advisor approves a version or issues a document. |

## Tests
- `tests/pdfDocuments.test.ts`:
  - the recorded type wins;
  - legacy file names are read as client proposal, advisor record or unknown;
  - failed, running and unknown entries never count as issued;
  - the latest issued client proposal is chosen per version.
- `tests/requestPdf.test.ts`:
  - a matching header records a success with its type, including the advisor record;
  - a missing or different header records a failure and downloads nothing.
- `tests/deliverAgreement.test.ts` (Okafor): approve version 1, then issue it.
  - The pill, rail marker, version status and next action all agree.
  - The working proposal is then changed (the withdrawal goes from $15,000 to $150,000). The status becomes "Changed since approval" and the next step "Approve version 2" (after re-review). The pill no longer says issued, and Deliver isn't done.
  - Version 1's reprint still renders its own snapshot with $15,000 and the same fingerprint.
- `tests/workspaceBackup*`: a v11 backup with a typed and an untyped job round-trips. An unknown `documentType` value is refused.
- Browser: the Deliver screen on desktop and mobile, as part of the end-to-end Okafor run.
