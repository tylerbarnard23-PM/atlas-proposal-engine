# PR 7 evidence: recommendation experience and documents (15 December 2026)

Fictional data only: the cash-and-caution household from `tests/support/allocationFixture.ts`. Claude is a scripted stand-in inside the real agent loop; no provider was called, and nothing ran on the owner's Gateway.

## What was checked

- **The 12-group allocation card**, rendered by the real `AllocationProposal` component from a real agent-loop result, on desktop (1360 px) and phone (iPhone 13). A reviewed restricted industry (SEC SIC 3571) can't be checked against the unclassified equity fund, so its purchases read "Can't check: not classified" and stay selectable.
- **The documents** of a version approved from three of those groups: the client PDF and the advisor record, written as the printable HTML the final-PDF route prints, then printed to PDF with the same Chromium.

`accept.cjs` prints one PASS or FAIL line per check (`results.txt`); screenshots are at deviceScaleFactor 2.

| File | Shows |
|---|---|
| `desktop-card-group-1.png`, `phone-card-group-1.png` | A group as a working paper: what, this group alone, exposure moved, largest holding, cash, tax facts, trade-off, select box |
| `desktop-card-group-4-evidence.png`, `phone-card-group-4-evidence.png` | "Can't check" in words, and Show evidence open: each cited answer and fact with its source and date |
| `record-reasoning.png` | Advisor record, R3 Claude's Reasoning and Evidence: cited facts by name; Claude's words labelled as Claude's |
| `record-exposure.png` | Advisor record, R4 Exposure: today and proposed in four dimensions, with basis and coverage; not available, never zero |
| `client-your-proposal.png` | Client PDF, Your Proposal: The strategy in its approved words, and whether the approved actions reach the mix |
| `SAMPLE_advisor_record.pdf`, `SAMPLE_client_proposal.pdf` | Both documents, printed |

## Reproduce

From the repository root, after `npm run build` (the card page inlines the built CSS):

```bash
cp docs/evidence/recommendation-experience-2026-12-15/render-card-12.evidence.mts tests/zzRenderCard12.test.ts
EVIDENCE_OUT=/tmp/p7ev EVIDENCE_CSS=$(ls .next/static/chunks/*.css | head -1) TZ=UTC npx vitest run tests/zzRenderCard12.test.ts
unlink tests/zzRenderCard12.test.ts
node docs/evidence/recommendation-experience-2026-12-15/accept.cjs /tmp/p7ev docs/evidence/recommendation-experience-2026-12-15
```

The generator is `.mts` so the project typecheck doesn't read it in place.
