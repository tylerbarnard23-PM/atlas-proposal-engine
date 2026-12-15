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

# PR 6c-2: the advisor reviews Claude's new candidates

Fictional data only. The run was in the cloud against a production build (`next start`) of `claude/complete-proposals`, on the isolated origin `http://candidates8.localhost:3219`. No `ANTHROPIC_*` variable was set and no Claude call was made.

`candidate-workspace.json` is a fictional v13 backup of the same household. It holds one allocation decision that buys two new candidates:
- ZZQT, resolved from the committed synthetic recorded responses (OpenFIGI identifiers, and SEC EDGAR's issuer name and SIC).
- A short-duration Treasury fund that Claude only described.

The client has a reviewed restriction on one SEC SIC industry (2834, which ZZQT's 3571 doesn't match).

`candidate-accept.cjs <outDir> <origin>` restores the backup through `/clients` and reviews both candidates on Proposal › Review and compare. **32/32: 16 on desktop (1360×900), 16 on phone (iPhone 13)** (`candidate-results.txt`).

| Check | What it shows |
|---|---|
| Panels | Each new candidate has its own review panel, full card width |
| Evidence | What Claude proposed (identifier, or description) is shown apart from the public record (issuer, "SEC SIC 3571 … not GICS", FIGI and CIK, each source with its retrieval date). Claude's class is labelled a suggestion. "Stratovell supplies no price" |
| No defaults | The form starts empty: no price, currency, date, source, class or type, and nothing ticked |
| Described | A described candidate asks for its identifier and offers only the advisor's own classification |
| Gates | Before review, every record of the decision stays unapprovable; with one candidate still unreviewed, it still does |
| Refusal | An empty review is refused with what to do |
| Restriction | With SEC EDGAR as the source, SEC's SIC is used and no code is asked for. For the described fund, the client's SIC restriction asks for its SIC code, which the advisor enters and which is kept as their entry |
| Recorded | The review shows the confirmed identification, the valuation input with its source and date, and the classification with its source |
| Link | "Review it" in the exploratory note opens the other candidate's panel with focus on its first control |
| Executable | With both reviewed, the exploratory notes go, bulk approval counts the decision, and Approve all approves it |
| Re-review | Changing an approved candidate's review warns first, then returns it to review |
| Layout | No sideways scroll and no page errors |

Screenshots: `desktop-candidate-review.png`, `desktop-candidate-reviewed.png`, `phone-candidate-review.png` and `phone-candidate-reviewed.png`. On the phone, the shot is of the screen, because the next-step bar is fixed to the bottom.

Covered by tests, not by the browser run (`tests/candidateReviewPanel.test.ts`, `tests/candidateProposals.test.ts`):
- With SEC EDGAR as the source, the review's industry is the one SEC EDGAR returned, whatever the input says.
- The advisor's own industry is their category or a four-digit SIC code they entered, kept as their entry, never a licensed vendor's.
- An industry restriction stays "can't be checked" until an industry in its own scheme is recorded (Codex review of ac050d7).
- A duplicated alternative is its own decision: reviewing its candidate doesn't depend on the original (Codex review of ac050d7).
- A blank price is never read as zero.
- The readiness check and the final-PDF route refuse an unreviewed candidate.
- The v13 backup keeps the review.

# PR 6c-3: the advisor's approved list

Fictional data only. The run was in the cloud against a production build (`next start`) of `claude/complete-proposals`, on the isolated origin `http://approved3.localhost:3219`, with the local connector on a throwaway PostgreSQL database in this container. No `ANTHROPIC_*` variable was set and no Claude call was made.

`approved-workspace.json` is a fictional v13 backup. Its approved list has two entries, a dividend ETF (ZZHD) and a short Treasury fund (ZZST, with the advisor's SEC SIC 6189). It holds one accepted decision that buys both. The Treasury entry was changed after Claude saw it, so that purchase is unreviewed.

`approved-accept.cjs <outDir> <origin>` restores the backup through `/clients`, then uses the editor, the consent page and Proposal › Review and compare. **34/34: 17 on desktop (1360×900), 17 on phone (iPhone 13)** (`approved-results.txt`).

| Check | What it shows |
|---|---|
| Editor | "Your approved list" on the Allocation desk: each entry with its identifier, valuation input (price, currency, date, source) and the advisor's classification ("SEC SIC 6189 (your entry)", "your category"), and the count out of 100. It says what Claude sees, never the price or its source, and never calls SEC SIC GICS |
| Add | A new entry starts empty; an empty one is refused with what to do; a reviewed one is added with its identifier upper-cased |
| Remove | Remove asks first ("Proposals keep the review they have") |
| Consent, private | The consent page lists the approved list as "Approved security 1, 2…" with what is shared of it and "never the price or where it comes from"; no entry can be named |
| Consent, security-specific | Each entry is offered to name, unnamed until ticked; a ticked entry is named with its identifier, the others and every price stay in Stratovell |
| Review, unchanged | The list entry is the purchase's review, with its date, and nothing is called Claude's suggestion |
| Review, changed | An entry changed after Claude proposed it isn't used: the panel says so and asks for the review, and the decision stays unapprovable |
| Layout | No sideways scroll and no page errors |

Screenshots: `desktop-approved-list.png`, `desktop-approved-consent-choose.png`, `desktop-approved-consent.png`, `desktop-approved-reviewed.png`, `desktop-approved-changed.png` and the `phone-` equivalents.

Covered by tests, not by the browser run (`tests/approvedList.test.ts`, `tests/approvedListPanel.test.ts`, `tests/approvedListConnector.test.ts`):
- The validator's refusals, and the advisor's SIC labelled as their entry.
- The list is carried into a new client, and the v13 backup keeps it (a backup without it restores an empty list).
- The price and its source never leave the browser, in the app or in a share; a restricted entry is relabelled as shared.
- `get_scope_overview` lists the list by ref; an unknown ref refuses the whole decision; a restricted entry can't be bought.
- The connector round trip (PGlite): a private share's masked ref comes back as the entry and is accepted with the entry as its review; an entry removed since sharing leaves that purchase unreviewed rather than refusing the result.
