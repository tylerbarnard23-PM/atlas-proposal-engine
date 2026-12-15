# Discovery screens: Okafor acceptance (14 Dec 2026)

PR 2 of the evidence-based proposal plan: the five-section discovery questionnaire, the readiness links and the
overall risk assessment row in the document. Fictional Okafor household only, on an isolated `*.localhost` origin of
a local dev server. Desktop is 1360 x 900; phone is an emulated iPhone 13.

Run: `node docs/evidence/discovery-screens-2026-12-14/run.cjs <okafor-pdf-dir> <out-dir> http://okafor-disc.localhost:3217`

Result: 48 checks passed, 0 failed (24 desktop, 24 phone). See `results.txt`.

| Scenario | What it shows | Screens |
|---|---|---|
| Incomplete | Onboarded from the synthetic statement: 0 of 12 required items; Concentrated positions required for Apple, NVIDIA and Microsoft, each "Intent not recorded"; no level preselected; each open question linked from readiness, and the link lands on the question. | `*-01` to `*-04` |
| Existing-client migration | A v11 backup saved before the new questions (`okafor-existing-client-v11.json`): the ten core answers reviewed on 10 Dec stay reviewed; readiness lists only behaviour, the assessment and concentrations; nothing is invented. | `*-10`, `*-11` |
| Declined and Unknown | Cash flow Declined and behaviour Unknown, each with a note: the state and note are shown, no value is saved or shown, and the assessment's "What it rests on" says Not recorded. | `*-20`, `*-21` |
| Conflicting | Willingness Moderate and capacity High: the assessment asks for, and shows as open, how they were reconciled. | `*-30` |
| Complete | Behaviour answered, an intent recorded for each concentration, all reviewed: "Required discovery complete" with the declined cash flow non-blocking; the preview shows "Moderate, documented by your advisor (reviewed Dec 14, 2026)". | `*-40`, `*-41` |
| Changed after review | Capacity changes: the assessment is "Changed since review", required discovery is no longer complete, and the preview shows "Not assessed". | `*-50`, `*-51` |

Note on the backup: the shared test fixture (`tests/support/okaforFixture.ts`) records every Okafor security as an
ETF. Funds are never treated as concentrated positions, so the backup records Apple, NVIDIA and Microsoft as stocks
and the municipal bond as a bond, as the statement import does.
