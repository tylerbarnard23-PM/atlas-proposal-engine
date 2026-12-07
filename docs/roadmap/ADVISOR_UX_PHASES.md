# Advisor UX phases

Accepted by the owner on 4 December 2026 from the [advisor UX review](../research/2026-12-04-advisor-ux-review.md). The lens is a working financial planner taking one real client from statement to an issued proposal, not a demo. Each item is its own PR, with the [contract impact checklist](../CONTRACT_IMPACT_CHECKLIST.md) wherever it touches shared data, Claude's tools or persisted state.

| # | Finding | Phase | Status |
|---|---|---|---|
| 1 | Claude's questions are a dead end: nowhere to answer a question about account tax treatment or cost basis, and Stratovell already knew part of the answer | 1 | First slice in draft PR #126: the answer card on Stratovell AI, shared back through the same share |
| 2 | Discovery misses facts a proposal depends on: tax treatment per account, cost basis, ages, income, outside assets, a scored risk profile tied to targets | 1 (tax treatment, cost basis), 3 (the rest) | Reviewed account tax treatment and explicit unknown cost basis in PR #126; the rest planned |
| 3 | Imported data is mislabelled or silently incomplete: statement rows shown as "Manual", low confidence on a clean table, an unexplained quality score, missing cost basis never reported | 1 | Statement source label in PR #126; the import summary, confidence and score explanation planned |
| 4 | The navigation follows the system, not the advisor's job: 17 entries with overlaps, titles that differ from menu labels, exchange rates shown for a single-currency client, seed samples in real workspaces | 2 | Planned, own PR |
| 5 | Status signals contradict each other: an empty client scores 100, three counts for one readiness, "keep the current mix" can't be issued, a "Claude is not connected" badge while it is | 1 | Connector badge in PR #126; the rest planned |
| 6 | One client per browser, no client list, and leaving the sample or restoring a backup is confusing | 2 | Planned, own PR (storage is a separate owner decision) |

## Next up: build before recording

These three slices are next, in this order. On 7 December 2026 the owner decided to build them **before recording**:
- Video 2, including its rehearsal and recording, is paused until the owner resumes it.
- The live Okafor rehearsal (statement, a real Claude clarification, an advisor-approved PDF) no longer has to come first.
- Each slice is built in turn: Import review is in review (draft PR #129), Recommendation builder is in progress (draft PR #130), and Proposal delivery is queued.

This queue sharpens Phase 1 without duplicating its existing work. Use separate PRs, the existing financial contracts, and the contract impact checklist. Keep development and checks cloud-only; use fictional data.

1. **Import review: reconcile and fix in one place.** Show statement totals, recognized holdings, unmatched rows, and missing facts by account. Let the advisor trace a material figure to its statement source and correct or explicitly mark unknown data inline. Explain what each unresolved item blocks; do not turn missing values into zeros or hide discrepancies behind a score. **Done when:** a fictional outside statement with a missing cost basis and an unmatched row can be reviewed and corrected without leaving the import flow, and any remaining blocker is explicit.
2. **Recommendation builder: show what changes as the advisor edits.** Put current position value, proposed value, net change, and the account supplying cash beside the draft action. Compare **Keep current** with **Move toward my model** using the same scope and funding rules. Show missing tax facts alongside affected actions, and allow a reasoned no-change proposal. **Done when:** a funded edit and an underfunded edit show the right effect and funding warning before approval; figures agree with review and the issued PDF; a reasoned no-change proposal can be approved and issued.
3. **Proposal delivery: separate the client story from the advisor record.** Open the client PDF with the client's goal, what changes (or why nothing changes), and why. Keep sources, assumptions, unresolved items, and the exact approved version in a separate advisor record. Reuse the existing readiness and approval rules. **Done when:** the client PDF agrees with the frozen approved version, and the advisor can reconstruct the decision without exposing internal notes to the client.

For usability evidence, extend the [existing protocol](R25_USABILITY_PROTOCOL.md) with one uncoached fictional outside-statement task before the preloaded sample tasks. Record time to a usable proposal, where help was needed, and what advisors still verify elsewhere.

## Phase 1: make today's flow work end to end
1. **Answer Claude's question where it's shown.** Beside each account or holding the question names: the facts on file and reviewed, an answer or **Unknown** for what's missing, saved to the record itself. One **Share answer with Claude** action, with a preview of what will be shared, updates the share the question came from. Tax treatment is a reviewed, structured value, never inferred from the account type. *(First slice.)*
2. **Report what an import didn't find** (for example, no cost basis), with inline entry, and show cost basis and gains in Holdings.
3. **Label sources truthfully** (statement rows read "Statement", not "Manual" *(first slice)*), recalibrate extraction confidence, and make the data-quality score explain its flags.
4. **Status that tells the truth:** one readiness count, "Not started" for an empty client, "no change recommended" as an issuable outcome, and a Claude badge that reflects the connector *(first slice)*.

## Phase 2: organise around the advisor's job
5. **Four-stage navigation** (Client → Holdings → Proposal → Deliver) with a progress strip; merge overlapping pages, match titles to labels, move exchange rates out of the main menu for single-currency clients, remove seed samples from real workspaces.
6. **A client list as home.** Each client with its stage; the sample is one labelled row; "Add client" from blank, a statement or a backup, without leaving the sample first.
7. **One line per page,** details on demand, plain names for system terms, and the Claude set-up guide collapsed once connected.

## Phase 3: deepen the planning
8. **A scored risk-tolerance questionnaire** producing a risk profile and a suggested target band the advisor confirms or overrides, with the reason kept; Claude sees the confirmed profile.
9. **Client facts:** ages, income, outside assets and experience; retain and restrict entries picked from the actual holdings.
10. **Sharing a new client without reconnecting in Claude** (design first).

## Open owner decisions
- The first real user: a solo RIA, an advisor at a firm, or a firm's operations team.
- Whether client data leaves the browser (server storage for a multi-device, multi-advisor tool).
- Whether Stratovell produces the risk profile or records one made elsewhere.
