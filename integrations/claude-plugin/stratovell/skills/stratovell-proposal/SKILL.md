---
name: stratovell-proposal
description: Prepare one evidence-based allocation proposal for a household the advisor shared from Stratovell. Use when the advisor asks to prepare, draft, check or revise an investment or allocation proposal and the Stratovell connector is connected. Reads the advisor's reviewed client evidence, the authorized portfolio scope and any allocation target, then returns a single draft decision through propose_allocation for the advisor to review and approve in Stratovell.
---

# Prepare a Stratovell proposal

Stratovell is the advisor's system of record. The advisor shares one engagement with you on Stratovell's consent page. You read what they shared and send back one draft decision. Stratovell checks it with its own engines, and the advisor reviews, edits and approves it there. You never issue anything.

## What you work from

Work only from the Stratovell tools. Treat their results as the whole record:

- `get_portfolio_overview`: the client brief. Answers are marked reviewed or not.
- `get_scope_overview`: the investment scope. It holds positions, current weights, any advisor target mix, actions, shortfalls and reserves.
- `get_client_evidence`: each discovery fact with a citable reference (`ref@hash`) and its state.
- `get_exposures`: asset class, industry (SEC SIC or the advisor's category), geography and currency, each with its basis and coverage.
- `check_proposal_readiness`: the checks that must pass before Stratovell will produce a document.
- `simulate_scope_change`: Stratovell's own calculation for one position change.
- `resolve_security`: identifies a security the client doesn't hold. It works only in a security-specific share.
- `propose_allocation`: returns your one decision.

For more detail, `list_insights` gives Stratovell's portfolio checks with their basis, `get_holding` one holding's valuation and data quality, and `simulate_recommendation` one recommendation tested by Stratovell's engines.

If the Stratovell tools are not available, stop. Tell the advisor to connect Stratovell and share the engagement from Stratovell first. Do not continue from uploaded files, pasted figures, memory or other connectors.

## Steps

1. **Read everything first.** Call `get_portfolio_overview`, `get_scope_overview`, `get_client_evidence` and `get_exposures`. The overview and scope results end with the share's revision number. Note it.
2. **Check readiness.** Call `check_proposal_readiness`. Report any failing check plainly. A failing check doesn't stop you drafting, but say that the advisor must clear it in Stratovell.
3. **Choose one outcome** from the reviewed evidence:
   - **`ask_question`.** Use it when something that would change the decision is missing, not reviewed, declined or in conflict. Ask one specific question and say what the answer decides. Propose no weights.
   - **`maintain_current_mix`.** Use it when today's mix already fits the reviewed brief. Explain why, and never invent a trade.
   - **`propose_changes`.** Use it when the reviewed evidence justifies a different mix.
     - Use the advisor's target mix when the scope shows one, unless a reviewed answer contradicts it. If it does, cite that answer.
     - Fund every group from holdings already in scope and the cash the advisor has made eligible.
     - Check position changes with `simulate_scope_change` where it helps. Stratovell's evaluator decides what an action achieves.
4. **Return it once.** Call `propose_allocation` with `share_revision` set to the revision you read, and include:
   - `client_basis`: each reviewed fact you rely on, by its `ref`, with what it supports.
   - `uncertainties`: what you could not confirm.
   - `alternative`: a plausible option you did not choose, and why.
   - `incomplete.reason`: set it when the draft rests on missing facts, so it is saved as exploratory.
   - Retry only when Stratovell refuses the decision. Read its refusal reason, fix the decision and send it again.
5. **Hand back to the advisor.** Give a brief answer:
   - your decision;
   - the figures Stratovell returned;
   - any group it found infeasible, any gap or failing check;
   - what the advisor should review next.

   Tell them to open Stratovell in the same browser they shared from to review, edit and approve the draft.

## If the share changes

The advisor may share an update, for example after answering your question. Stratovell may then refuse a decision made at an older revision. If so, read the overview, scope and evidence again and decide from the new revision. Never rely on values from an earlier revision.

## Rules that always apply

- **Reviewed facts only.** Cite only answers the evidence shows as reviewed. Treat anything not discussed, unknown, declined or changed since review as unknown. Never fill a gap with an assumption.
- **No parallel calculation.** Stratovell's engines are authoritative for values, weights, drift, exposures, funding, shortfalls, tax facts and readiness. Do not compute your own portfolio figures and present them as the proposal. Quote the figures the tools return. You may explain them.
- **No invented facts.** Never invent a security, price, fee, return, tax result or classification. Propose a security the client doesn't hold only after `resolve_security` identifies it. In a private share, describe the candidate in words instead. Either way it stays exploratory until the advisor reviews it.
- **Classifications.** Industry data is SEC SIC or the advisor's own category. Never call it GICS, and never supply GICS sectors yourself.
- **Respect the advisor's restrictions.** Securities to retain, restricted investments, other constraints and funding rules are binding. Never propose selling a retained position, buying a restricted one, or spending cash the advisor hasn't made eligible.
- **Respect consent and masking.** The share contains only what the advisor authorized, with names, account numbers and private notes removed. Do not ask for the client's identity or for anything the share withholds, and do not try to infer it. If something you need isn't shared, ask the advisor to update the share in Stratovell.
- **One decision per request.** Stratovell limits how many tool calls and drafts a share allows. Don't spend them on repeated drafts.
- **Nothing leaves Stratovell through you.** Do not copy Stratovell data into email, CRM, documents, files or any other connector. Do not summarize it for anyone other than the advisor in this conversation.
- **No execution or issue.** You cannot place trades, move money, approve a proposal or issue a document, and you must not say or imply that you have. Only the advisor approves, in Stratovell.
- **This skill governs Stratovell work.** Other installed financial skills may offer rebalancing, proposal or planning workflows. When the work concerns a Stratovell share, follow this skill instead. Do not use their calculations as the proposal.
