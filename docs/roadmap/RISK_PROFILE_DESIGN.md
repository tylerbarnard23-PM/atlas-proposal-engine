# Risk profiling and expanded financial discovery: methodology and design for review

> **Superseded in part (13 December 2026, later).** The owner withdrew proprietary risk scoring. The scored willingness questionnaire (3.2), the capacity bands and ceilings (3.3), the default lower-of-two-bands rule (R4) and the fixed-shock illustration (R3) are withdrawn. The advisor now records willingness, capacity and an overall assessment, each with a rationale, beside calculated capacity facts. See [EVIDENCE_BASED_PROPOSALS.md](EVIDENCE_BASED_PROPOSALS.md) sections 3–4. External profiles (3.4), the limits (8) and decision R1 still apply.

Date: 2026-12-13. Status: **proposed for independent review. No scoring engine, persisted field or client-document change is implemented by this document.** Roadmap: R15 (`R15-transparent-risk-review.md`, issue #12) and R12 (client objectives and constraints). Owner instruction of 13 Dec: present the methodology and design for independent review before implementing the scoring engine.

## 1. Why, and what this must not become

Today the engagement records two discovery levels, "willingness to accept losses" and "ability to absorb losses" (low, moderate or high, or "not discussed"), plus a legacy `client.riskTolerance` profile field. That is too thin to support a suitability conversation, and in one place it invents a fact (F0 below). Advisors need to see and record two things separately: how much risk the client is **willing** to take, and how much loss they can **afford**. They need to compare both with the current and proposed portfolio, document their own judgment, and show the client how each conclusion was reached.

**Anti-goals** (each is a failure even if the feature "works"):
- A single number that looks precise, proprietary or validated. In particular, no imitation of any vendor's risk number (R15).
- Presenting an allocation estimate (an asset-mix label, a guessed volatility, or a fixed shock) as *measured* investment risk.
- Filling an unanswered question with a default, or treating "Not discussed" as an answer.
- Software deciding suitability. The score informs the advisor; the advisor decides and documents why.
- Claiming the questionnaire is externally validated, psychometrically tested or compliant with any rule.

## 2. Pre-existing defect found while preparing this (F0), corrected 13 December 2026

A blank client is created with default levels it never asked about: `riskTolerance: "moderate"`, `liquidityNeeds: "moderate"`, `incomeNeeds: "modest"` (`src/store/blankWorkspace.ts`).

**Where the default appeared.** The earlier version of this section said the final PDF for a new client prints "Risk tolerance: Moderate". That was wrong. `ProposalPdfTemplate.tsx` prints those levels only when the document has no client brief, and every workspace draft and every version approved since #109 carries one. A render of a new client's draft PDF shows no risk tolerance row and no "moderate" (test `F0: a new client's draft PDF…`, which fails if the brief guard is removed). The levels print only for versions approved before discovery existed, and those must keep printing exactly as approved.

The unsupported value did appear on screen: the Client Goals page's *Earlier profile fields* showed "Risk level (earlier): moderate" (and the liquidity and income defaults) for every new client.

**Fix (safe-fixes draft PR, no data-model change).** The *Earlier profile fields* show the levels only where a version approved before discovery prints them (a stored version without a frozen client brief). Otherwise each level reads **Not assessed**. Stored values, backups and historical versions are unchanged.

**Still for decision (R1).** When the advisor-adopted risk assessment of section 5 exists, client documents present it; until then they say nothing about risk tolerance unless the discovery brief records the client's answers.

## 3. Methodology

### 3.1 Two measures, never added together

| Measure | Question it answers | Source | Result |
|---|---|---|---|
| **Willingness** (risk tolerance) | How much short-term loss and uncertainty is the client prepared to accept, in their own words? | A scored questionnaire answered by the client with the advisor | Band 1–5, with the score range and how many items were answered |
| **Capacity** (ability to absorb loss) | How much loss can the client's finances absorb without derailing stated goals? | Expanded discovery facts (section 4), by explicit rules | Band 1–5 or "Not enough facts", with the deciding rule shown |

The two are always shown side by side. When they differ, the **lower band governs by default**: the advisor sees "Capacity limits this profile to band 2". The advisor may adopt a different band only through a documented override (section 5).

### 3.2 Willingness questionnaire (proposed v1, `stratovell-risk-q-2026-12-v1`)

- Ten multiple-choice items. Each has 4–5 answers worth 0–4 points, plus **Not discussed** and **Client unsure**, both of which score nothing and count as unanswered.
- Items cover four facets, each with 2–3 items:
  - reaction to a hypothetical decline;
  - preference between certainty and potential gain;
  - past behaviour in a real downturn (with a "No experience" answer that scores nothing rather than low);
  - comfort with investment complexity and illiquidity.
- **Hypothetical declines are stated in currency and percent of this client's own portfolio**, for example "a fall of USD 150,000 (15%) over a year". The illustration uses round, fixed percentages and is labelled as a hypothetical question, not a forecast.
- **Scoring is shown in full.** Each answer's points appear beside it. The total, the maximum possible from answered items, and the band thresholds are on screen and in the advisor record.
- **Banding:** the percentage of available points maps to bands at 0–20, 20–40, 40–60, 60–80 and 80–100%. Each band has a plain-language description ("Band 2: prefers stability, accepts small declines"), not a product name.
- **Minimum evidence:** fewer than 7 of 10 items answered gives "Not enough answers" and no band. Between 7 and 9 answers, the band shows "based on N of 10 answers".
- **Consistency check:** if answers within one facet differ by 3 or more points, the profile shows "Answers point in different directions — discuss" and names the items. It is never silently averaged away.
- **Wording is a draft** for the owner's review and for compliance review by any firm that adopts it. Section 8 lists what "not validated" means.

### 3.3 Capacity rules (proposed v1)

Capacity is computed only from recorded facts, with every rule visible. Starting from band 5, each rule that fires lowers the ceiling; the lowest ceiling wins, and the rule that set it is named.

| Rule | Fires when | Ceiling |
|---|---|---|
| Short horizon | Money needed within 3 years is over 25% of investable assets | 2 |
| Spending depends on the portfolio | Planned withdrawals over 5% of investable assets a year | 3 |
| Thin reserve | Emergency reserve under 6 months of essential expenses | 3 |
| Income not secure | No earned or pension income and essential expenses not covered by guaranteed income | 3 |
| Debt pressure | Debt payments over 36% of gross income | 3 |
| Near or in retirement | Retirement within 5 years or retired, and portfolio funds over half of spending | 3 |
| Concentration outside the portfolio | Single business or property over 50% of net worth | 4 |

- If a fact a rule needs is **Unknown** or **Not discussed**, the rule shows "Could not check: <fact> not recorded". If two or more of the first four rules cannot be checked, capacity is "Not enough facts", not band 5.
- Thresholds are **proposals for review**, not industry standards. They are versioned, and the firm may adjust them in Firm settings, with the version recorded on every profile.

### 3.4 Externally supplied risk profiles

- The advisor records a profile from another tool or document: provider (free text), date, the provider's own label and scale (for example "62 on 1–99", or "Balanced"), and an optional attached file name. The attached file stays in the browser like other source documents.
- Stratovell **never re-scores, converts or maps** an external result automatically. The advisor may state "I treat this as equivalent to band 3", with a reason, and that statement is recorded as the advisor's judgment.
- External profiles older than 12 months are marked "Out of date".

## 4. Expanded discovery

Every new question supports **Answered**, **Unknown (client doesn't know)**, **Not discussed** and, where personal, **Declined to share**. Each records the date, an optional note and the advisor's review, using the existing review and answer-hash mechanism. Nothing is pre-filled from defaults.

| Area | Fields | Notes |
|---|---|---|
| People | Each household member: name, relationship, date of birth or age as of a date | Age is derived from date of birth when given; never guessed |
| Retirement | Retired / not retired; target year or age for each earner | |
| Income | Sources (employment, business, pension, Social Security or state pension, rental, other): amount, currency, frequency, stability (stable, variable, ending on a date) | |
| Expenses | Essential and discretionary, annual or monthly, currency | "Unknown" is allowed and lowers capacity confidence |
| Liabilities | Pulls liability accounts already in the portfolio and adds others (mortgage elsewhere, loans): balance, payment, rate, end date | Payments feed the debt rule |
| Outside assets | Held away, real estate, business interests, pensions, insurance cash value: value, currency, as-of date, source (statement or client estimate) | Not added to the proposal's investable assets; shown separately |
| Liquidity | The existing planned-withdrawal question, plus emergency reserve held and target | |
| Tax | Filing status, marginal bracket (as a band), state or country of tax, expected large gains or losses this year, charitable intent, plus the account tax treatments already recorded | Tax facts inform; Stratovell gives no tax advice |
| Experience | Years investing, products used (stocks, funds, alternatives, options) | Feeds the questionnaire's complexity facet |

The existing ten discovery questions are kept unchanged. The two current levels, `lossWillingness` and `lossAbility`, stay readable as "Earlier quick assessment", and are superseded, not deleted, once a profile is adopted.

## 5. Advisor review and documented override

- **Adopted profile:** the advisor confirms a band and writes a rationale (required). The rationale must explain the choice when the band differs from the lower of willingness and capacity, or when either measure is unavailable.
- **Override record:** the adopted band, both measures with their methodology versions, the answers' dates, unknowns, the advisor's name, date and reason. An override is labelled "Advisor override" everywhere it appears.
- **Staleness:** the adopted profile is marked stale when a questionnaire answer or a capacity fact changes after adoption, or after 12 months. A stale profile still shows, with "Review again".
- **Who decides:** every screen and the PDF say the profile is "documented by your advisor". No screen says a portfolio "is suitable".

## 6. Comparing preferences with current and proposed portfolios

Only **measured composition** is compared. The comparison never presents an estimated risk level for the portfolio.

- **Shown:** share in growth assets (equity and equity-like), defensive assets (fixed income and cash), illiquid assets, largest single holding, and foreign-currency exposure. Each is shown current versus proposed, with its data coverage (for example "3 holdings unclassified, 4% of value"), from the existing exposure engines.
- **Firm ranges (optional):** a firm may set, per band, a growth-asset range it uses internally. The setting is labelled "Firm guideline". When none is set, which is the default, **no range is shown**, and Stratovell invents none.
- **Illustrative decline (decision R3):** the advisor may optionally show "if growth assets fell 30% and defensive assets 5%, this portfolio would fall by about X". It is computed from the fixed shock on current and proposed weights, always labelled "Illustration with fixed assumptions — not a forecast or a measure of risk", and never shown under a historical or performance heading (R15).
- **Not shown:** volatility, value-at-risk, probability of loss, or any back-test. These need return histories and a chosen method (R15, VALUATION_SCOPE) and stay "Not available" with a reason.

## 7. Integration with the existing workflow

| Place | Change |
|---|---|
| Client › Goals | A "Risk profile" section: questionnaire, capacity facts, external profiles, adopted profile with rationale. Unknown and not-discussed items stay visible |
| Readiness (decision R2) | New gate before the final PDF: "Adopt a risk profile" (adopted, reviewed, not stale), using the shared readiness engine. Draft PDFs are not blocked |
| Claude brief | Includes the adopted band, both measures, unknowns, methodology versions and the override note. Unreviewed answers are withheld, as discovery answers are today (`withheldFromShare`). Claude may compare but is told it must not state suitability |
| Recommendation review | The comparison card (section 6) for the working proposal and each alternative |
| Approved version | The adopted profile, measures and methodology versions are frozen into the version's inputs, so a historical version shows the profile it was approved under |
| PDF | Risk profile row: the adopted band and description, "documented by your advisor", the date and methodology version. Otherwise "Not assessed" (F0). The comparison table may appear with its coverage notes |
| Backup | Included automatically as workspace state, with the schema version bumped |

## 8. Limits stated in the product

- The questionnaire and capacity rules were written for this product. They **have not been externally validated**, tested for reliability, or reviewed by a regulator. A firm adopting them should have them reviewed by its compliance function.
- Bands describe what the client said and what their recorded finances allow. They do not measure the risk of a portfolio.
- Results depend on the answers and facts recorded, and change when those change.
- Suitability is the advisor's judgment, documented by the advisor.

## 9. Persisted contract impact (for the implementation PR)

- `ClientDiscovery` gains optional `riskQuestionnaire`, `capacityFacts`, `externalProfiles` and `adoptedProfile`, plus the expanded discovery fields. Every field is optional, and its absence means "Not discussed".
- `STORE_VERSION` 11 → 12: an additive migration that leaves existing answers byte-identical. The backup schema accepts 6–12. Approved versions made before the change show "Risk profile: not recorded at approval".
- Consumers: discovery engine, readiness, the Claude snapshot and masking, the backup validator, the approved-snapshot fingerprint (new versions only), the PDF template, client-objectives, and the `sampleValuationBaseline` fixture (PDF text, only once F0 changes it).
- No server or connector schema change. The share carries the brief as today.

## 10. Decisions for the owner

- **R1.** Approve fixing F0 (the PDF shows the adopted profile or "Not assessed", never the default) in the first implementation slice.
- **R2.** Make "Adopt a risk profile" a final-PDF readiness gate (recommended), or a warning only.
- **R3.** Allow the optional fixed-shock illustration, fully labelled (recommended: allow, off by default), or omit it.
- **R4.** Keep the lower of the two bands as the default, with the advisor's documented override (recommended).
- **R5.** The questionnaire and rule wording in sections 3.2–3.3 as drafts for external review before release to any advisor outside this demo.

## 11. Implementation plan (after approval)

1. **F0 fix** with regression tests (PDF and Goals): no default risk tolerance in any client document.
2. **Expanded discovery** fields and states, with the store v12 migration and backup support (TDD; migration byte-identity tests).
3. **Scoring engine**, a pure function: questionnaire → willingness, facts → capacity, with fixtures for every band edge, the minimum-evidence rule, the consistency check, unknown handling and methodology version changes.
4. **Adopted profile**, override and staleness. Readiness gate (if R2). Claude brief and withholding.
5. **Comparison card** from the existing exposure engines, with coverage, and the optional illustration (if R3).
6. **Approved-version freezing** and the PDF row. Browser acceptance on desktop and phone with the fictional sample.

High-fidelity designs: `docs/evidence/risk-profile-design-2026-12-13/` (questionnaire, profile summary with both measures and override, portfolio comparison), on desktop and phone.
