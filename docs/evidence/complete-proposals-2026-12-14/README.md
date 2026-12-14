# PR 6b: exploratory versus executable allocation proposals

Fictional sample household only. The run was in the cloud against a production build (`next start`) of `claude/complete-proposals`. The origin was the isolated `http://explore.localhost:3218`, no `ANTHROPIC_*` variable was set, and no Claude call was made.

`exploratory-workspace.json` is a fictional v13 backup. It holds one allocation decision saved as exploratory:
- Claude marked it incomplete because the pension income isn't recorded.
- Stratovell couldn't evaluate one group because the second equity fund's value isn't confirmed by the advisor.

`exploratory-accept.cjs <outDir> <origin>` restores the backup through `/clients`, then opens Proposal › Review and compare. **10/10: 5 on desktop (1360×900), 5 on phone (iPhone 13)** (`exploratory-results.txt`).

| Check | What it shows |
|---|---|
| Marking | The strategy and each of its actions say "Exploratory, not approvable" (3 notes) |
| Reasons | Who marked it and why: Claude's reason, and the group Stratovell couldn't evaluate, with the cause |
| Approval | Approve is disabled on every exploratory record |
| Bulk approval | No exploratory record counts. The bulk button reads "Nothing eligible to approve" |
| Layout | No sideways scroll and no page errors |

Screenshots: `desktop-exploratory.png` and `phone-exploratory.png`.

Not shown in the browser, but covered by tests (`tests/exploratoryProposals.test.ts`, `tests/connectorRevision.test.ts`):
- The readiness check `allocation_executable` fails while an exploratory record is approved or included in the PDF, and the final-PDF route uses that same evaluator.
- A decision with a missing exchange rate is refused whole.
- The v13 backup round trip keeps the marker.
- The connector saves Claude's `incomplete` flag.
