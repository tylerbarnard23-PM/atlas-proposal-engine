# Evidence-based proposals: discovery, MCP evidence, classification and exposure

Date: 2026-12-13, revised 2026-12-14. Status: **approved by the owner on 14 December 2026, with the changes in section 0, which win over anything below that conflicts with them.** Implementation proceeds in the slices of the plan. Each slice that changes a persisted or financial contract carries its own impact note.

Supersedes: the scored willingness questionnaire and capacity bands in [RISK_PROFILE_DESIGN.md](RISK_PROFILE_DESIGN.md) sections 3.2–3.3. The owner withdrew proprietary risk scoring on 13 December. Its expanded-discovery list (section 4) and its integration points (section 7) are refined here.

Related plans:
- [MULTI_CLIENT_MANAGEMENT.md](MULTI_CLIENT_MANAGEMENT.md) (draft [#155](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/155))
- [SAFE_FIXES_2026-12-13.md](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/blob/claude/safe-fixes/docs/roadmap/SAFE_FIXES_2026-12-13.md) (draft [#156](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/156))
- [R12](R12-client-objectives-and-constraints.md), [R14](R14-classification-and-exposure-coverage.md), [R15](R15-transparent-risk-review.md)
- [REVISION_AWARE_SHARING.md](REVISION_AWARE_SHARING.md), [PII_PROTECTION.md](PII_PROTECTION.md)

High-fidelity screens: [docs/evidence/evidence-proposals-design-2026-12-13/](../evidence/evidence-proposals-design-2026-12-13/). They show the questionnaire, the risk assessment, portfolio exposure and recommendation evidence, on desktop and phone.

## 0. Owner decisions of 14 December 2026

**Objective.** Stratovell is an AI-native investment proposal platform. It connects advisor-led client discovery, verified portfolio data and Claude's investment reasoning to produce transparent, personalised, advisor-approved proposals. Stratovell is the authoritative source of client facts, portfolio calculations, approval controls and proposal documents. It is not a conventional analytics platform.

**Approved as recommended:** E1, E2, E3, E4, E5, E6 (state or province only where relevant and authorised), E7, M1, M2, M3 and R1.

**Changed or added by the owner:**

| Area | Decision |
|---|---|
| Sector scheme (was L1) | **No GICS.** GICS licensing is deferred indefinitely. Stratovell does not embed, reproduce, scrape, redistribute or recreate the GICS dataset or hierarchy, and does not obtain classifications from Claude as a substitute. No "GICS-compatible" four-level structure. Industry exposure uses **SEC SIC codes as published** (division, major group, industry), the advisor's own categories, and any future licensed provider through an adapter. Every value is labelled with its methodology. SIC or custom categories are never described as GICS (7.1) |
| Public sources (was L2) | A **small working integration** for representative US stocks, ETFs and bonds, after the terms check in 2.1: SEC EDGAR (issuer identity and SIC), OpenFIGI (identification, subject to per-field terms) and SEC Form N-PORT (dated US fund holdings for look-through). Coverage and accuracy are assessed before any expansion. No comprehensive securities database and no historical market data |
| Discovery (section 3) | Organised around twelve areas (3.2). **Actual client responses** are captured, including structured behavioural questions about market declines and investment experience, beside the advisor's Low / Moderate / High assessments and rationale. No score, no automatic level, no silent default. Unknown and Declined states. Required, recommended and conditional questions; only what is material to the analysis is required |
| Sharing modes (5.4) | Two modes. **Private portfolio analysis** (the default): masked holdings, values, classifications and reviewed client evidence. **Security-specific analysis**: the same, plus security names and tickers the advisor explicitly authorises, for investment research. Never shared in either mode: client names, account numbers, addresses, dates of birth, original statements and private advisor notes. Additional financial circumstances and tax jurisdiction only where relevant and explicitly authorised |
| Claude's statements (5.3) | Claude distinguishes **verified evidence** (cited refs), **missing information** (gaps), **assumptions** and **its own investment judgements**. Each is a separate field of the decision and is shown separately |
| Proposal scope (section 8) | **Advisor-directed selection** from an advisor-approved universe or model portfolio, and **research-assisted selection** of new candidates outside the holdings. A new security enters an executable proposal only once it is identified, reviewed and has valuation inputs, currency, classification, funding and restriction checks. Claude never supplies securities that can't be identified, or prices, fees, performance or tax calculations |
| Trade limits (was T1) | **12 groups, 6 legs per group, 40 legs per decision** as the initial target, subject to payload and performance tests. The whole proposal is validated **atomically**: nothing is truncated, limits can't be bypassed through repeated requests, and no conflicting decision is appended to the same share revision. **The same-revision follow-up in the earlier 8.2 is withdrawn.** An incomplete or unevaluable proposal may be shown as **exploratory**, and can't be approved as a complete executable proposal |
| Recommendation experience (section 6) | Each recommendation shows what, why, the supporting client answers and portfolio facts, current versus proposed composition, funding and available tax information, trade-offs and uncertainties, restriction conflicts and the advisor's decision. **No hashes, refs or implementation terms in the default view**; evidence opens on demand. Client → Portfolio → Proposal → Deliver stays the workflow. The client PDF explains the strategy in plain language; the advisor record keeps the evidence, sources, calculations, approvals and uncertainties. Approved proposals stay frozen and reproducible |
| Multiple clients | One client identity per engagement. The engagement #1 restore exception is removed ([#155](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/155), MULTI_CLIENT_MANAGEMENT.md 4.8) |

**Deferred:** proprietary risk scoring; Monte Carlo; historical market-data infrastructure; paid GICS or other paid data; full CRM; trade execution or custody integrations; further statement-import edge-case hardening unless a material calculation, security or data-loss defect is found.

**Acceptance scenario:** the fictional Okafor household end to end, through the scripted test client on the real connector (11.7).

## 1. Product direction

Stratovell lets independent advisors use Claude's reasoning, through MCP, to prepare evidence-based, personal investment proposals.

| Stratovell owns | Claude provides |
|---|---|
| Client discovery and its review | Investment analysis |
| Portfolio data, reconciled accounts and holdings | The proposed strategy and allocation |
| Security classifications and their provenance | The reasons, tied to cited client evidence |
| Every calculation: valuation, FX, allocation, exposure, concentration, funding, tax facts | Trade-offs and remaining uncertainties, stated |
| Readiness gates, advisor approval and versions | A targeted question when a material fact is missing |
| Proposal documents and delivery | |

Three rules carry through every section:
1. **Claude never states a figure Stratovell did not calculate.** Claude proposes; Stratovell calculates the consequences. Stratovell checks every figure in Claude's text against its own results (the existing check in `src/copilot/evidence.ts`).
2. **Claude never sees unreviewed or unauthorized information.** The revision-aware share and its consent page stay the only route out of the browser, and they still send reviewed answers only.
3. **Unknown is never filled in.** A missing answer, classification or exposure is shown as missing, to the advisor and to Claude.

**Deferred** (section 9): proprietary risk scoring, Monte Carlo, historical market-risk models and large market-data infrastructure. Integration points are kept for established external providers.

## 2. Research basis

- **CFA Institute IPS framework.** An investment policy statement for an individual sets return and risk objectives. Risk tolerance combines the *ability* (capacity) and the *willingness* to bear risk. Constraints cover time horizon, liquidity, taxes, legal and regulatory factors, and unique circumstances. Sources: [Elements of an Investment Policy Statement for Individual Investors](https://rpc.cfainstitute.org/-/media/documents/article/position-paper/investment-policy-statement-individual-investors.pdf); [The Portfolio Management Process and the IPS](https://www.cfainstitute.org/membership/professional-development/refresher-readings/2018/the-portfolio-management-process-and-the-investment-policy-statement).
- **CFA Institute, Investment Risk Profiling: A Guide for Financial Advisors (2020).**
  - A risk profile reconciles three components: risk *need*, risk-taking *ability* (time horizon, liquidity, financial capacity) and behavioural loss *tolerance*.
  - The advisor reconciles them, and documents how.
  - Sources: [the guide](https://rpc.cfainstitute.org/-/media/documents/survey/investment-risk-profiling.pdf); [New Vistas in Risk Profiling (Davies, 2017)](https://rpc.cfainstitute.org/research/foundation/2017/new-vistas-in-risk-profiling).
- **Customer investment profile (US practice).**
  - FINRA Rule 2111 names age, other investments, financial situation and needs, tax status, investment objectives, experience, time horizon, liquidity needs and risk tolerance. FINRA also notes that not every factor is relevant to every client.
  - Regulation Best Interest's care obligation likewise requires a reasonable understanding of the retail customer's investment profile.
  - Stratovell claims no compliance with either. Their factor lists are used only as a coverage checklist.
  - Sources: [FINRA Rule 2111 FAQ](https://www.finra.org/rules-guidance/key-topics/suitability/faq); [Regulatory Notice 12-25](https://www.finra.org/rules-guidance/notices/12-25); [Reg BI and Form CRS](https://www.finra.org/rules-guidance/guidance/reports/2024-finra-annual-regulatory-oversight-report/reg-bi-form-crs).
- **GICS.**
  - The 2023 structure has 11 sectors, 25 industry groups, 74 industries and 163 sub-industries.
  - A company is assigned to one sub-industry by its principal business activity, mainly revenue.
  - GICS is proprietary to MSCI and S&P Dow Jones Indices, and its data is licensed (directly or through vendors). Typical vendor terms restrict redistribution.
  - A consultation on changes for 2027 closed on 30 October 2026, so the structure itself changes over time.
  - Sources: [GICS Methodology 2023](https://www-cdn.msci.com/documents/1296102/11185224/GICS+Methodology+2023.pdf); [MSCI GICS](https://msci.com/indexes/index-resources/gics); [S&P DJI data licensing](https://www.spglobal.com/spdji/en/about-us/data-index-licensing); [an example of vendor GICS terms](https://www.fisglobal.com/-/media/fisglobal/files/PDF/policy/third-party-terms/GICS-Service-Third-Party-Data-Terms.pdf?sc_lang=en); [2026 consultation](https://www.spglobal.com/spdji/en/documents/indexnews/announcements/20260717-1484356/1484356_gicsconsultation2026.pdf).
- **Free and public classification sources** (the terms are checked in 2.1):
  - **OpenFIGI.** Free identifier mapping with security type and market sector. The sector here is Bloomberg's broad market sector, not GICS, and is never shown as an industry. Terms in 2.1. [API documentation](https://www.openfigi.com/api/documentation), [terms](https://openfigi.com/docs/terms-of-service).
  - **SEC EDGAR.** SIC codes for US registrants, through the submissions API. SIC is a different taxonomy and must never be shown as GICS. [EDGAR APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces), [SIC code list](https://www.sec.gov/search-filings/standard-industrial-classification-sic-code-list).
  - **SEC Form N-PORT data sets.** Public, quarterly, security-level holdings of US registered funds, published with a lag. A sourced look-through basis for US mutual funds and ETFs, with an as-of date. [N-PORT data sets](https://www.sec.gov/data-research/sec-markets-data/form-n-port-data-sets).
  - **ISO 10962 (CFI).** A six-letter instrument classification, available through the ANNA ISIN lookup. The standard itself is copyrighted. [ANNA FAQ](https://anna-web.org/faq-page/), [ISO 10962:2021](https://www.iso.org/standard/81140.html).
  - **CUSIP.** CUSIP numbers are licensed, and their licensing is the subject of ongoing litigation. Stratovell stores an identifier only as it appears on the client's own statement, and builds no CUSIP database. [Waters Technology coverage](https://www.waterstechnology.com/data-management/7952899/where-have-four-years-of-cusip-legal-drama-gone).

### 2.1 Source terms, verified 14 December 2026

Read from each source's own pages on 14 December 2026. This is a product reading, not legal advice, and makes no legal-clearance claim.

| Source | What the terms say | How Stratovell uses it |
|---|---|---|
| SEC EDGAR (`www.sec.gov`, `data.sec.gov`) | "Information presented on sec.gov is considered public information and may be copied or further distributed by users of the web site without the SEC's permission. Please consider appropriate citation to the SEC as the source." ([Privacy and security policy](https://www.sec.gov/privacy)). Fair access: "no more than 10 requests per second", with a declared User-Agent naming the company and a contact address ([Developer resources](https://www.sec.gov/about/developer-resources), [Accessing EDGAR data](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data)) | Issuer name, CIK, SIC code and SIC description, state or country of the business address, from `company_tickers.json`, `company_tickers_mf.json` and the submissions API. Stored with source, date and "SEC EDGAR" citation. Requests are server-side, rate-limited well under the limit, cached, and carry a configured User-Agent (`STRATOVELL_SEC_USER_AGENT`; no SEC call is made without it) |
| SEC Form N-PORT | Quarterly data sets of monthly portfolio holdings of registered funds and ETFs organised as unit investment trusts (not money market funds), "derived exclusively from structured data filed with the Commission"; the SEC "cannot guarantee the accuracy of the data" ([N-PORT data sets](https://www.sec.gov/data-research/sec-markets-data/form-n-port-data-sets)). Public under the same SEC policy | Per fund, the latest public N-PORT filing through EDGAR (not the ~400 MB quarterly archive). Look-through weights by asset category, issuer country, currency and issuer type, plus top holdings, each with the report date. Shown with the SEC's accuracy disclaimer |
| OpenFIGI (`api.openfigi.com`) | Bloomberg "dedicates FIGI Identifiers to the public domain" and they "may be freely reproduced, distributed … for any purpose, commercial or non-commercial". The "related security descriptions" (name, security type, market sector) are disclaimed "as is", and **no licence is stated for them** ([Terms of service](https://www.openfigi.com/docs/terms-of-service), last updated 27 November 2018). Marks may be used only to refer to FIGIs | **Per-field rule:** the FIGI, composite FIGI and share-class FIGI are stored and may be shown and shared. The descriptions are used only transiently, to match a statement line and to suggest a security type that the advisor confirms. A confirmed type is stored as the advisor's, noting it was matched through OpenFIGI. Descriptions are not stored as a dataset, not redistributed and not sent to Claude. Bloomberg's market sector is never shown as an industry classification |

An owner or counsel review of the OpenFIGI description rule is listed in section 10 (L3). The conservative rule above applies until then.

## 3. Investment discovery questionnaire

### 3.1 Principles

- **One source of truth per fact.**
  - The ten existing questions, their canonical fields, `answerHash` and review are kept exactly. Existing reviews stay valid (section 3.6).
  - Facts already recorded elsewhere are shown read-only, with a link to where they are edited, and are never asked again: tax residency, base currency, account tax treatments, cost basis, liability accounts and the holdings themselves.
- **Every answer has a state.**
  - Existing states: **Answered** and **Not discussed** (the default).
  - New states: **Unknown** (the client doesn't know, or the figure isn't available yet) and **Declined to share**.
  - Each state is recorded with a date and an optional note, and is reviewed with the same hash mechanism.
  - Unknown and Declined are *answers about the information*: they tell Claude not to assume, and not to ask the advisor again for the same thing.
- **Required, recommended or conditional,** shown on every question (section 3.4):
  - Required items block a personal proposal until they are reviewed.
  - Recommended items improve the analysis and are listed to Claude as unknown when missing.
  - Conditional items appear only when an earlier answer or the portfolio calls for them.
- **Manageable.**
  - Five sections, each completed and reviewed on its own. Progress is counted per section.
  - Follow-ups appear only when an answer needs them.
  - A first pass takes the required items only (about 12 answers). The rest can be completed later without blocking a draft.
- **No score.** Nothing in the questionnaire adds points or produces a number.

### 3.2 Sections and questions

The owner's twelve discovery areas map to the sections below: household and financial circumstances (A); objectives and priorities, time horizon, income requirements and planned withdrawals (B); financial capacity to withstand losses, behavioural willingness, investment experience and the advisor's overall assessment (C); tax circumstances and concentrated positions (D); outside assets and liabilities (A); restrictions and preferences (D and E).

`E` marks an existing question (canonical field unchanged); `N` marks a new one. "Stored in" names the canonical field.

**Section A. Household and finances**

| Question | Kind | Captures | Follow-ups | States allowed | Stored in |
|---|---|---|---|---|---|
| Household | N, recommended | Members (relationship; **age in years** as of the recorded date, or birth year), dependants, earners' employment status | When a member is retired → retirement question pre-selects them | Answered, Unknown, Declined, Not discussed | `discovery.household` |
| Income and expenses | N, recommended | Income sources (employment, business, pension, government benefit, rental, other) with amount, currency, frequency, stability (stable / variable / ends on a date); essential and discretionary spending with amount, currency, period | "Variable" → typical low year; "ends on a date" → the date | Answered, Unknown, Declined, Not discussed | `discovery.cashFlow` |
| Emergency reserve | N, recommended | Reserve held (amount, currency), where (an account in Stratovell, picked from the list; or held elsewhere), target in months of essential spending | Held in an in-scope account → that account is shown on the Proposal as "reserve held here" (information only; no engine reserve) | Answered, Unknown, Not discussed | `discovery.reserve` |
| Liabilities | N, recommended | Liability accounts already in Stratovell, **read-only** (balance from the statement); plus others not imported: type, balance, payment, rate, end date, currency | A variable-rate debt → rate reset date | Answered, Unknown, Declined, Not discussed | `discovery.otherLiabilities` (imported ones are not copied) |
| Outside assets | N, recommended | Assets held away: type (held-away account, property, business interest, pension, insurance cash value, other), value, currency, as-of, source (statement / client estimate), included in the proposal: never | Business interest or property over a stated share → feeds concentration (Section D) | Answered, Unknown, Declined, Not discussed | `discovery.outsideAssets` |

**Section B. Goals**

| Question | Kind | Captures | Follow-ups | States | Stored in |
|---|---|---|---|---|---|
| Objectives | E, **required** | Primary and secondary objectives (existing five) | Each objective selected → its priority rank (new, optional) | Answered, Not discussed | `discovery.objectives` (+ optional `rank`, see 3.6) |
| Time horizon | E, **required** | Years | — | Answered, Not discussed | `client.timeHorizonYears` |
| Retirement | N, conditional (an earner is within 15 years of retirement, or retired) | Retired or target year per earner; retirement spending goal (amount, currency, period); expected pensions or government benefits (amount, currency, start) | — | Answered, Unknown, Declined, Not discussed | `discovery.retirement` |
| Income from the portfolio | E, **required** | Need, amount, currency, frequency (existing) | — | Answered, Unknown, Not discussed | `discovery.income` |
| Planned withdrawals | E, **required** | Need, amount, currency, timing (existing "Liquidity needs") | — | Answered, Unknown, Not discussed | `discovery.liquidity` |

**Section C. Risk** (section 4 describes the assessment itself)

| Question | Kind | Captures | States | Stored in |
|---|---|---|---|---|
| Willingness to accept losses | E, **required** | The advisor's assessment, Low / Moderate / High, with **rationale** (required for new entries) | Answered, Not discussed | `discovery.lossWillingness` + the answer's `note` |
| Capacity to absorb losses | E, **required** | The advisor's assessment, Low / Moderate / High, with **rationale**; the capacity facts (4.2) are shown alongside | Answered, Not discussed | `discovery.lossAbility` + `note` |
| Client's response to a market decline | N, **required** (Unknown and Declined satisfy it, with a note) | **The client's own answers, recorded as given, never scored or mapped to a level** (3.2.1) | Answered, Unknown, Declined, Not discussed | `discovery.behaviour` |
| Investment experience | N, recommended | Years investing; products used (individual stocks, funds, bonds, alternatives or private investments, options or leverage); who makes the decisions (client, client with an advisor, delegated); what the client did in their most significant past decline, and when | Answered, Unknown, Declined, Not discussed | `discovery.experience` |
| External risk profiles | N, optional | Provider, date, the provider's own result and scale, document reference | (a list; each entry reviewed) | `discovery.externalProfiles` |
| Overall risk assessment | N, **required** | The advisor's adopted level, Low / Moderate / High, with rationale; how differences between willingness and capacity were reconciled | Answered, Not discussed | `discovery.riskAssessment` |

#### 3.2.1 Behavioural questions (client responses)

Written for Stratovell, informed by the CFA Institute guide's distinction between willingness and capacity; no proprietary questionnaire is copied. Each is asked of the client and recorded in the client's words or chosen option. None produces a number.

| Question put to the client | Options |
|---|---|
| If your investments fell by about a fifth over a few months, because markets fell generally, what would you most likely do? | Sell most or all; sell some; wait and do nothing; invest more; not sure |
| Which comes closer to how you feel about your investments? | Keeping the value steady matters most, even if growth is lower; a balance; long-term growth matters most, even with larger falls along the way |
| Over one year, what fall in value could you live with before you would want to change your plan? | Under 5%; 5–10%; 10–20%; 20–30%; more than 30%; not sure |
| Have you held investments through a large fall? What did you do? | Sold most; sold some; held; bought more; no such experience. Optional: when, in the client's words |

The advisor's willingness assessment (Low, Moderate or High, with rationale) sits next to these answers and is expected to refer to them. A difference between the client's answers and the advisor's assessment is shown, never resolved by the software.

**Section D. Tax and holdings**

| Question | Kind | Captures | Follow-ups | States | Stored in |
|---|---|---|---|---|---|
| Tax sensitivity | E, **required** | Low / Moderate / High (existing) | — | Answered, Not discussed | `client.taxSensitivity` |
| Tax circumstances | N, recommended | Tax residency (read-only from the profile); filing status; marginal rate band; expected realised gains or losses this year; loss carry-forwards; charitable intent; account tax treatments (read-only, from Accounts) | Charitable intent → appreciated securities preferred for gifts (yes/no) | Answered, Unknown, Declined, Not discussed | `discovery.tax` |
| Concentrated positions | N, **conditional: required when Stratovell finds one** | For each position over the concentration review level in scope (deterministic, from the valuation engine), or an outside concentration from Section A: the client's intent (keep, reduce gradually, reduce now, undecided), reasons (low cost basis, employer stock, lock-up, attachment, other), constraints (dates, amounts) | Intent "keep" → the holding is added to Securities to retain (the one canonical list) | Answered, Unknown, Not discussed | `discovery.concentrations` |
| Securities to retain | E, **required** (None is an answer) | Existing list | — | Answered, Not discussed | `discovery.securitiesToRetain` |
| Investment restrictions | E, **required** (None is an answer) | Existing securities list, **plus categories** (asset class, security type, SIC industry or advisor category) | A category → whether it applies to new purchases only or also to current holdings | Answered, Not discussed | `client.restrictedSecurities` + `discovery.restrictedCategories` |

**Section E. Preferences and other constraints**

| Question | Kind | Captures | States | Stored in |
|---|---|---|---|---|
| Investment preferences | N, recommended | Vehicles preferred or avoided (individual stocks, ETFs, mutual funds, bonds held to maturity); passive or active; income-producing preference; home-country preference; values-based preferences (free text, kept separate from restrictions: a preference is not enforced) | Answered, Unknown, Not discussed | `discovery.preferences` |
| Other constraints | E, optional | Free text (existing) | Answered, Not discussed | `discovery.otherConstraints` |

`client.esgPreferences` and `client.specialInstructions` stay profile fields shown in the PDF, as today. They are not discovery answers. The preferences question can show `esgPreferences` as a starting point, but never adopts it silently.

### 3.3 Conditional logic

The conditions are deterministic, computed by the discovery engine from recorded facts, and listed in the engine's own table so they can be tested:

- **Retirement** appears when Household records a retired member, or an earner aged 50 or over, or when Objectives includes Fund upcoming spending.
- **Concentrated positions** appear when a position is at or above the existing concentration review level (`CONCENTRATION_PCT`, today 8%, a product default) or when Outside assets records a business or property interest.
- **Rationale** is required for willingness, capacity and the overall assessment, and for the overall assessment's reconciliation text when willingness and capacity differ.
- **Liability rate reset** appears for variable-rate debt only.

### 3.4 Required versus optional, and readiness

A personal proposal (a mix, a hold, or Claude's draft) needs every **required** item reviewed. This extends `MATERIAL_QUESTIONS` in `src/engines/allocationProposal.ts`, the existing brief-readiness rule, and shows in unified readiness under Client.

| Item | States that satisfy it |
|---|---|
| Objectives, time horizon, willingness, capacity, overall risk assessment, tax sensitivity | Answered and reviewed |
| Client's response to a market decline | Answered, or Unknown or Declined with a note, reviewed |
| Income from the portfolio, planned withdrawals | Answered, or Unknown with a note, reviewed |
| Securities to retain, investment restrictions | Answered (None counts), reviewed |
| Concentrated positions (only when found) | Answered, or Unknown with a note, reviewed |

- **Recommended items** never block. When missing they are listed to Claude as unknown, and Claude's draft must disclose them.
- **Draft PDFs** are never blocked.
- **Decision E5:** the final-PDF gate uses the same required set.

### 3.5 Reviews

The review mechanism is unchanged: the advisor reviews per section ("Review section") or per answer, and the stored hash makes any later edit stale.

### 3.6 Persisted contract (impact note for the implementation PR)

- **Additive only.**
  - New `DiscoveryQuestionId` values, and new optional `ClientDiscovery` fields: `behaviour`, `household`, `cashFlow`, `reserve`, `otherLiabilities`, `outsideAssets`, `retirement`, `experience`, `externalProfiles`, `riskAssessment`, `tax`, `concentrations`, `restrictedCategories`, `preferences`.
  - `DiscoveryAnswerState.status` gains `unknown` and `declined`.
- **Hash invariant (tested).**
  - For every existing answer, `answerHash` is byte-identical before and after the change.
  - New keys enter the hashed value only when present: `rank` in objectives, `categories` in restrictions, and `state` for Unknown and Declined.
  - So an existing review stays "reviewed" until the advisor changes the answer.
- **Store version.** The next `STORE_VERSION`, with an additive migration and no rewrite of existing answers. The backup schema accepts the old and new versions.
- **Approved versions.** Those made earlier show "not recorded at approval" for the new items. Their frozen brief and PDF are unchanged.
- **Consumers:**
  - the discovery engine (`clientDiscovery.ts`), brief readiness and unified readiness;
  - the client brief and its model-bound projection; the connector allowlist (`connectorInputs.ts`) and the server re-projection;
  - consent-page wording, masking (`connectorMask.ts`), `questionFields`/`questionFacts` (Claude's question card), share checks and the backup validator;
  - the approved-snapshot fingerprint (new versions only), the PDF template (the risk row, 4.4), client-objectives, the onboarding goals step and the sample fixtures.

## 4. Risk assessment without a score

### 4.1 What the advisor records

| Record | What it is | Required |
|---|---|---|
| **Willingness** | The advisor's assessment of the client's willingness to accept losses: Low, Moderate or High, with a rationale ("Said she would sell after a 15% fall; sold in 2020") | Yes |
| **Capacity** | The advisor's assessment of the client's financial capacity to absorb losses: Low, Moderate or High, with a rationale. The capacity facts (4.2) sit beside it as evidence; they do not set it | Yes |
| **Overall risk assessment** | The level the advisor adopts for this proposal, with a rationale. When willingness and capacity differ, how they were reconciled is required (CFA guide: reconcile, and document) | Yes |
| **External risk profiles** | Results from other tools or documents, recorded as given: provider, date, the provider's result and scale, document reference. **Never converted, mapped or re-scored.** The advisor may cite one in a rationale | No |

- **Levels.** Low, Moderate and High (the existing `DiscoveryLevel`) are kept for all three records. Decision E2 is to keep three, or move to five ("very low" to "very high") in a later version.
- **No band, no default** (the anti-goals of RISK_PROFILE_DESIGN section 1 still apply):
  - The software never proposes a level, and never adopts "the lower of the two" on its own.
  - A difference between willingness and capacity is shown as a **conflict to reconcile**, through the existing `conflictsOf`, not resolved.

### 4.2 Capacity facts (calculated, not scored)

Each fact is computed only from recorded answers and the valuation engine. Each shows its inputs as evidence references (section 5). Any fact whose input is Unknown or Not discussed reads "Can't calculate: <fact> not recorded". No threshold is applied, no colour implies good or bad, and no band is derived.

| Fact | Calculation |
|---|---|
| Money needed within 3 years | Planned withdrawals due within 3 years ÷ investable assets in scope |
| Portfolio income need | Annual income need from the portfolio ÷ investable assets |
| Reserve coverage | Emergency reserve ÷ monthly essential spending, in months |
| Spending covered by secure income | (Pensions + government benefits + stable employment income) ÷ essential spending |
| Debt service | Annual debt payments ÷ gross annual income |
| Outside concentration | Largest single outside asset ÷ (investable assets + outside assets − liabilities) |
| Years to first need | The earliest dated withdrawal or retirement, in years |

- **Amounts in different currencies** are converted only through the FX engine, with the rate's date shown. If a rate is missing, the fact reads "Can't calculate: no EUR→USD rate".
- **Firm guidelines (optional, later).** A firm may set its own guideline ranges in Firm settings, labelled "Firm guideline". There is none by default, and Stratovell invents none.

### 4.3 Comparing the assessment with the portfolio

As in RISK_PROFILE_DESIGN section 6:
- Only **measured composition** is compared: growth versus defensive share, illiquid share, largest position, foreign-currency share, current versus proposed, each with coverage.
- No volatility, value-at-risk or probability of loss is shown.
- **The fixed-shock illustration is withdrawn** with the scoring. It can return only through an established external analytics provider (section 9).

### 4.4 F0 and documents

- **F0 is fixed by draft [#156](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/156).** Client › Goals shows "Not assessed" instead of the blank-client defaults. New-client PDFs were already correct, because they print the brief, not the default.
- **Next (decision R1):**
  - The PDF's risk row shows the **reviewed overall risk assessment** with "documented by your advisor" and its date, or "Not assessed".
  - Approved versions reprint exactly as approved: a version keeps the frozen inputs it was approved with.
  - Versions approved before discovery existed still print their earlier levels, unchanged.

## 5. Evidence-rich MCP interface

### 5.1 What exists today (reviewed)

**One tool set** for the in-app Copilot and the connector: `copilotToolsFor("allocation_proposal")` in `src/copilot/tools.ts`, served by `src/server/connector/session.ts`.

**What Claude receives:**
- **The client brief** (`modelBoundClientBrief`), inside `get_portfolio_overview`. Answers arrive as **prose** with a status, plus what wasn't discussed, possible conflicts, missing details and restrictions on file.
- **Holdings and scope**, from `get_portfolio_overview`, `get_scope_overview` and `get_holding`. Holdings are masked as "Holding N" and accounts as "Account N" (`connectorInputs.ts`, `connectorMask.ts`).
- **Engine checks** (`list_insights`) and simulations (`simulate_recommendation`, `simulate_scope_change`).

**The decision, `propose_allocation`:**
- It carries `client_basis`, which cites **question ids only** (one of ten). Each cited answer must be reviewed, or the call is refused.
- Weights are by asset class. There are at most `MAX_GROUPS` (4) groups of up to 4 legs, and at most `MAX_DRAFTS_PER_RUN` (5) records per request.

**Sharing:**
- The share projects only the proposal's scope and only reviewed answers. Unreviewed answers are listed as withheld.
- Each share revision is identified (`share_revision`).
- Stratovell checks Claude's figures against typed engine results (`evidence.ts`).

**Gaps against the owner's goals:**
1. Answers are prose, so Claude can't reason on a structured value, and a citation can't name a specific fact or detect that it changed.
2. Holdings, tax treatment, cost basis and classifications can't be cited.
3. There is no industry, geography or currency look-through exposure, so Claude can't reason about diversification beyond asset class and the insight checks.
4. Group rationales cite nothing.
5. Restrictions beyond named securities can't be checked.
6. The trade limits force omission (section 8).

### 5.2 Evidence references

Every fact Claude may rely on gets a **stable reference**, built deterministically from the shared revision.

| Reference | Names | Example |
|---|---|---|
| `client.<question>` | A discovery answer (structured value, state, review date) | `client.liquidity` |
| `client.<question>.<item>` | One item in a list answer | `client.outside_assets.2`, `client.concentrations.H3` |
| `risk.willingness`, `risk.capacity`, `risk.overall`, `risk.external.<n>` | The risk records (4.1) | `risk.overall` |
| `capacity.<fact>` | A calculated capacity fact (4.2) | `capacity.reserve_months` |
| `account.<A>` / `account.<A>.tax` | A masked account and its reviewed tax treatment | `account.A2.tax` |
| `holding.<H>` / `.cost_basis` / `.class` | A masked holding, its cost basis status and its classification record | `holding.H3.class` |
| `exposure.<dimension>.<bucket>` | A calculated exposure (section 7), current or proposed | `exposure.industry.sic_division_d`, `exposure.currency.eur` |
| `security.<S>` | A security named in a security-specific share, or a reviewed new candidate (section 8) | `security.S4` |
| `gap.<code>` | Missing information Stratovell has identified | `gap.retirement_not_discussed` |
| `conflict.<code>` | A recorded conflict not yet resolved | `conflict.preserve_and_grow` |
| `restriction.<n>` | A recorded restriction (security or category) | `restriction.2` |

Question names in references are written in snake case, for example `client.securities_to_retain` for Securities to retain.

**Version and staleness:**
- Each reference carries the content hash of what it names, as `ref@hash8` in tool results. A cited ref is checked against the shared revision.
- When a draft returns after the advisor has changed that fact, the citation is marked **"changed since Claude saw it"**. The draft is not silently re-based.
- This reuses the existing answer hashes and the snapshot `contentHash`.

**Masking:**
- References use the share's masked labels (A1, H3), never Stratovell IDs.
- The browser maps them back with the existing salt (`connectorMask.ts`).

### 5.3 Tools (proposed changes)

| Tool | Change |
|---|---|
| `get_client_evidence` (new) | The structured discovery evidence. For each question: ref, section, requirement, state (`reviewed`, `unknown`, `declined`, `not_discussed`, `withheld_until_reviewed`), the **structured value** (amounts with currency and period, lists, levels), review date and rationale. Also returns the risk records, capacity facts with formulas and input refs, external profiles as given, gaps, conflicts and restrictions (securities and categories) |
| `get_portfolio_overview` | Kept, for compatibility. Its brief summary adds the refs and points to `get_client_evidence` for values |
| `get_scope_overview` | Holdings gain `holding.*` refs, classification status (verified / advisor-entered / AI-suggested / unknown), cost basis status and the account tax-treatment ref |
| `get_exposures` (new) | Calculated exposures (section 7) for the scope: asset class, industry (SIC division, major group, industry; advisor category), geography, currency, single-security concentration and unclassified, **current and, when given, proposed**, each bucket with value, percent, basis and coverage. Input: optional proposed groups or weights. Output from the shared exposure engine only |
| `simulate_recommendation` / `simulate_scope_change` | Gain the same exposure block for the simulated state, so Claude can test a change before deciding |
| `propose_allocation` | `client_basis` items cite **refs** (any `client.*`, `risk.*`, `capacity.*`) instead of question ids only. Each group adds `evidence` (refs it rests on: verified evidence), `objective` (which objective ref it serves), `assumptions` (Claude's stated assumptions), `judgement` (Claude's own investment reasoning), `trade_offs` (text) and `unresolved` (refs of gaps it depends on: missing information). The decision adds `uncertainties`. Stratovell shows these four kinds apart. Stratovell refuses a citation of a withheld, unreviewed, non-existent or changed fact, as it refuses an unreviewed question today |
| `ask_question` outcome | `question.fields` accepts the new question ids and fact kinds, so Claude's question opens the right card |

**Versioning:**
- `TOOLS_VERSION` changes.
- Every evidence result carries `evidence_schema: "stratovell-evidence-v1"` and the `share_revision`.
- Older shares (made before the change) keep working through the existing tools, because the new fields are additive.

**Tool descriptions state the contract in code terms:**
- cite refs;
- every figure comes from a Stratovell result;
- unknown and declined facts are unknown;
- ask one targeted question when a required fact is missing;
- never state suitability.

**Stratovell checks in code, not only through instructions:**
- refs exist, and are reviewed and unchanged;
- each group has at least one `client.*` or `risk.*` ref;
- figures in the rationale match engine results (existing);
- restriction conflicts (section 6).

### 5.4 Sharing, consent and PII minimisation

**Two sharing modes** (owner, 14 December), chosen on the consent page and recorded with each share revision:

| | Private portfolio analysis (default) | Security-specific analysis |
|---|---|---|
| Holdings | Masked ("Holding 3"), with values, weights, classifications and their provenance | The same, plus the name and ticker of each security the advisor ticks on the consent page |
| Reviewed client evidence | Yes | Yes |
| New candidates Claude may propose | By description only, to be identified by the advisor | By ticker or FIGI, then identified and reviewed in Stratovell (section 8) |
| Additional financial circumstances, tax jurisdiction (country, and state or province) | Only when relevant and ticked | Only when relevant and ticked |
| Never | Client names, account numbers, addresses, dates of birth, original statements, private advisor notes | Same |

- Changing mode, or the securities named, is a new share revision with its own consent; the server re-projects against the recorded mode, so a private share can never carry names.

- **No new route out of the browser.** Everything travels in the existing revision-aware share, built field by field from allowlists (`connectorInputs.ts`) and re-applied by the server. The consent page shows exactly what is sent.
- **Reviewed only.** New answers follow today's rule: recorded but unreviewed, or changed since review, means withheld and listed as withheld.

Never shared, in addition to today's list (`CONNECTOR_NEVER_SHARED`):

| Information | What is shared instead |
|---|---|
| Household members' names | Relationship only |
| Dates of birth | Age in whole years as of the share date |
| Employer and business names | Income type only |
| Addresses and outside institutions' names | Nothing |
| Outside account numbers | Nothing |
| External profile document names | Nothing |

- **Free text** (rationales, notes, preferences) is sent word for word only as shown on the consent page, after the existing name redaction. The advisor sees this on the consent page. Private discovery notes are never shared.
- **Investment detail kept.** Amounts, currencies, periods, levels, structured preferences, restrictions, tax facts (residency country, filing status, rate band) and classifications are what the analysis needs. Decision E6 is whether to also share state or province of tax residence, which is useful for tax-exempt bonds.

### 5.5 Clarification instead of invention

- When a required fact is missing, Claude returns `ask_question` naming the field. This already exists (Task 6, [QUESTION_ANSWERS.md](QUESTION_ANSWERS.md)). With the new ids the advisor's card opens on the right question.
- When only recommended facts are missing, Claude may proceed but must list them in `uncertainties`. Stratovell also lists its own `gap.*` refs, so an omission is visible either way.

## 6. Recommendation quality: what the advisor sees

For each recommendation group in Claude's draft (the screen is in the designs folder, `recommendation-evidence.html`):

| Block | Source | Who calculated it |
|---|---|---|
| What Claude recommends (title, legs) | Claude | — |
| Why: the client answers it rests on, each with state and review date, and the objective it serves | Claude cites refs; Stratovell quotes the recorded answer | Stratovell quotes |
| Holdings and exposures affected | Claude cites; Stratovell resolves to masked or real names in the browser | Stratovell |
| Before → after: allocation by asset class, the affected industry, geography and currency buckets, largest-position concentration | The shared evaluator and exposure engine | Stratovell |
| Funding and tax: sale proceeds, cash used, unrealised gain or loss realised, account tax treatment, cost basis gaps | Existing `recommendationAmounts`, `actionTaxFacts` | Stratovell |
| Trade-offs | Claude's text, figure-checked | Claude (figures: Stratovell) |
| Uncertainties: Claude's list plus Stratovell's gaps the group depends on | Both | — |
| Restriction check: **conflicts with a recorded restriction?** | Deterministic: named securities (existing) plus categories (asset class, security type, SIC industry or advisor category, from verified or advisor-entered classifications). An AI-suggested or unknown classification gives "Can't check: not classified", never "no conflict" | Stratovell |
| Changed since Claude saw it | Ref hashes (5.2) | Stratovell |

- **Default view and evidence on demand (owner, 14 December).** The default view reads as an advisor's working paper: what, why in plain words, the client answers quoted, before and after, funding and tax, trade-offs, uncertainties, conflicts and the decision buttons. Refs, hashes, tool names and validation codes never appear there. "Show evidence" opens the supporting answers and facts with their sources and dates; "changed since Claude saw it" is shown in words.
- **Approval is unchanged.** The advisor accepts each group into the working draft, or not. Claude can't approve, apply or deliver anything. Nothing Claude states becomes a figure in a document unless Stratovell calculated it.
- **The advisor record** (PDF), for an approved version, gains the citations and the uncertainties, frozen with the version.

## 7. Security classification and portfolio exposure

### 7.1 Classification record (proposed data model, decision M1)

```ts
interface SecurityClassification {
  key: string;                       // the identifier as on the statement (ISIN, CUSIP, ticker+exchange) or the holding id when none
  securityType: AssetType;           // existing taxonomy
  assetClass: AssetClass;            // existing
  subAssetClass?: SubAssetClass;     // existing
  issuerCountry?: CountryCode;       // single issuers only
  currency?: CurrencyCode;           // denomination; not economic exposure (R14)
  industry?: IndustryClassification; // single-company issuers only (below)
  fixedIncome?: { kind: "government" | "agency" | "municipal" | "corporate" | "securitized" | "mixed"; issuerCountry?: CountryCode };
  fund?: FundExposure;               // funds only: look-through or sourced weights
  provenance: Provenance;
  corrections: { at: string; field: string; from: unknown; to: unknown; reason: string }[];
}
interface IndustryClassification {
  scheme: "sec_sic" | "advisor_category" | "licensed_vendor"; // never GICS without a licence
  code?: string;                     // e.g. SIC "3571"
  label: string;                     // as published, e.g. "Electronic Computers"
  division?: string;                 // SIC division, e.g. "D: Manufacturing" (SIC's own published grouping)
  majorGroup?: string;               // SIC two-digit major group
}
interface FundExposure {
  asOf: string; source: string; method: "holdings" | "country_weights" | "currency_weights";
  coveragePct: number;               // share of the fund the data covers; the rest is "not available"
  weights: { dimension: "asset_class" | "country" | "currency" | "issuer_type"; bucket: string; pct: number }[];
  topHoldings?: { key: string; name: string; pct: number }[];
}
interface Provenance {
  status: "verified" | "advisor_entered" | "ai_suggested" | "unknown";
  source: "statement" | "advisor" | "sec_edgar" | "sec_nport" | "openfigi" | "licensed_vendor" | "synthetic_fixture" | "claude";
  sourceDetail?: string;             // e.g. "N-PORT, 2026-09-30" or the vendor's name
  methodology?: string;              // e.g. the scheme and its version
  effectiveDate?: string;
  reviewedBy?: "advisor"; reviewedAt?: string;
}
```

**Rules (each a validation and a test):**
1. **Industry fields only for single-company issuers** (equities, REIT shares and, later, corporate bonds). A fund, ETF, cash or private holding with an `industry` is refused. Funds express exposure only through `fund.weights`.
2. **Cash, fixed income, alternatives, real assets, private and other holdings** use the existing asset-class taxonomy and `fixedIncome.kind`, never a company industry. A corporate bond's issuer sector is out of scope for v1.
3. **Unknown is explicit.**
   - Unknown is not zero, and is not "Other".
   - A fund without weights is exposed as "Fund — underlying not available" with its whole value.
   - Weights covering 92% leave 8% in "not available".
4. **No fabrication.**
   - Weights, holdings and industries come only from a recorded source, with a date.
   - Claude can **suggest** a classification. It is stored as `ai_suggested`, shown in its own band, never counted as verified, and accepted only by the advisor, as a correction with a reason.
5. **Advisor corrections** keep a history, and win over every other source until the source data changes. When the source changes, the conflict is shown.
6. **Stored per engagement** in the workspace for v1, with the holdings. A firm-level shared classification library comes with server storage (multiple-client design, section 10). Approved versions freeze the classifications they used.

**Industry scheme (owner, 14 December):**
- **SEC SIC as published** (code, description, the SIC manual's divisions and major groups), from EDGAR, labelled "Industry (SEC SIC)".
- **Advisor categories**: the advisor may group SIC codes or securities into their own named categories, labelled "Advisor category".
- **Licensed providers** later, through the `licensed_vendor` adapter, only with an approved licence.
- No GICS dataset, hierarchy, names or codes are embedded, reproduced, recreated or redistributed, and none is requested from Claude. The UI never calls SIC or advisor categories "sectors" in the GICS sense, nor "GICS".

### 7.2 Synthetic fixtures

- `tests/fixtures/classifications/` holds a handful of **fictional** securities, used only in tests and in the sample household. They include a fictional single-company stock, a fictional broad-market ETF with partial fund weights (coverage 85%), a bond fund, cash, a private fund and an unclassified holding.
- Each fixture has `source: "synthetic_fixture"` and a visible "Synthetic data for testing" label wherever shown.
- Real tickers in fixtures carry only what a recorded public source returned (SEC EDGAR, N-PORT), with its date; nothing is assigned by hand to a real ticker.
- The sample keeps real-looking holdings unclassified, or advisor-entered with "synthetic" provenance.

### 7.3 Exposure engine

**One pure engine,** `src/engines/exposureEngine.ts` (proposed):
- **Inputs:** the in-scope holdings as valued by `normalizationEngine` (current), and the proposed holdings from the shared evaluator (`evaluateDesk`), plus classifications.
- **Output:** for each dimension, the buckets with value, percent, basis tier and coverage, current and proposed, plus the deltas.
- No second calculation path: the Proposal stage, `get_exposures`, simulations and the PDF all call it.

| Dimension | Single holdings | Funds |
|---|---|---|
| Asset class | Existing classification | `fund.weights` (asset_class) when sourced, else the fund's own asset class with "fund-level" basis |
| Industry or business (SIC division, major group, industry; or advisor category) | `industry` | Not available from N-PORT in v1 (it has no industry field); the fund's value stays "fund: industry not available", never spread by assumption |
| Geography | `issuerCountry` (the issuer's country, labelled "issuer"; not economic exposure) | `fund.weights` (country), from N-PORT, labelled "fund holdings' issuer country" |
| Currency | Denomination, labelled "denomination" | `fund.weights` (currency), labelled "underlying"; without it, "denomination only" |
| Single-security concentration | Direct value ÷ scope | Look-through from N-PORT holdings matched by ISIN or CUSIP ("8.0% direct + 1.4% through funds, N-PORT 2026-09-30"), shown separately and never added silently; direct and through-fund parts are never double-counted |
| Unclassified / not available | Holdings with `unknown` status | The fund's uncovered share |

**Basis tiers in every bucket:**
- verified;
- advisor-entered;
- **AI-suggested (unverified)**, shown separately and never merged by default;
- not available.

**Other rules:**
- Coverage is always stated ("Industry data covers 78% of the portfolio").
- FX follows the existing valuation rules. An unvalued holding is "not valued", never zero (as `allocationDesk` today).
- Estimated mixes from R14 (advisor estimates for balance-only accounts) enter as `advisor_entered` with `method: "estimate"`. They are analytical children and are never added to net worth.

### 7.4 Exposure screen and documents

- **Portfolio › Exposure** (the screen is in the designs folder):
  - A dimension switcher.
  - Current versus proposed bars with deltas, coverage and the basis legend.
  - The largest-positions table, with concentration and look-through.
  - An "Unclassified and not available" list with a Fix link per holding (classification review).
- **Proposal stage:** the comparison card shows the dimensions affected by the working draft.
- **PDF (later, with R1-style approval):** an exposure table with coverage notes. Approved versions freeze it.

## 8. Tool limits

### 8.1 The aggregate-count defect (fixed in draft [#156](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/156))

`propose_allocation` now counts records already saved by `draft_recommendation` in the same request. The limits themselves are unchanged.

### 8.2 Trade-limit policy (approved with changes, 14 December)

| | Before | Now |
|---|---|---|
| Strategy record per decision | 1 | 1 |
| Groups per decision | 4 | **12** |
| Legs per group | 4 | **6** (a funded group's legs stay together) |
| Legs per decision | 4 (5 records) | **40** |
| One-off drafts (`draft_recommendation`) per request | shared with the 5 | **5**, counted separately from the decision |
| Over a limit | Claude must omit | The whole decision is **refused, nothing saved**, with the limit named. No truncation |
| Repeated requests | — | One decision per share revision. A second, different decision on the same revision is refused (an identical retry returns the first). A new decision needs a new revision |
| Can't be evaluated | — | Saved as **exploratory** (shown, never approvable as a complete executable proposal) when Claude marks it `incomplete`, or when Stratovell can't evaluate it (an unidentified, unvalued or unreviewed security; a missing FX rate) |

The constants are configuration with boundary tests, and payload and timing tests at 40 legs. Tool descriptions read them from the constants.

### 8.3 Advisor-directed and research-assisted selection

- **Advisor-directed.** Claude proposes from the advisor's approved universe: the engagement's holdings, the securities of the advisor's models (`models`), and an **approved list** the advisor maintains (identifier, classification, valuation input). These are identified and classified already.
- **Research-assisted.** Claude may propose a **new candidate** outside the holdings and the universe, giving an identifier (ticker and exchange, ISIN or FIGI) and its reasoning. Stratovell resolves the identifier (OpenFIGI, EDGAR); an identifier that doesn't resolve is refused, so Claude can't invent a security.
- **Before a candidate enters an executable proposal**, Stratovell requires: identification confirmed by the advisor; a valuation input (price, currency, date and source, entered or confirmed by the advisor); currency; a classification (EDGAR SIC or advisor-entered; AI-suggested doesn't count); funding by the shared evaluator; and the restriction check. Until then the proposal is exploratory.
- **Claude never supplies** prices, fees, performance figures or tax calculations. Figures in its text that don't match a Stratovell result are marked unsupported (existing check).

## 9. Deferred, with integration points kept

| Deferred | Integration point kept |
|---|---|
| Proprietary risk score or psychometric questionnaire | External risk profiles (4.1) record any provider's result, unconverted |
| Monte Carlo, historical market-risk, volatility, VaR | An `ExposureSource` / analytics-provider adapter interface in the exposure engine. Results enter as a sourced, dated basis tier and are never computed by Stratovell |
| Large market-data infrastructure | Classification `Provenance.source: "licensed_vendor"` and `"public_filing"` with an adapter per source. Nothing is fetched until a source, licence and cost are approved |
| Firm-wide classification library | Classifications keyed by security, not by holding, so a firm library can replace the per-engagement store with server storage |

## 10. Decisions

Resolved on 14 December 2026 (section 0). The table records the original recommendations. Still open for the owner or counsel: **L3**, the OpenFIGI description rule (2.1), and **L4**, the contact address in the SEC User-Agent for production (a configuration value the owner supplies; until then live SEC calls are off).

| # | Decision | Recommendation |
|---|---|---|
| **E1** | Reuse `lossWillingness` and `lossAbility` as the advisor's willingness and capacity assessments, with the answer's existing note shown as "Rationale" (required for new entries); no parallel fields | Reuse: no duplicate fields, and existing reviews stay valid |
| **E2** | Levels for willingness, capacity and overall: keep Low / Moderate / High | Keep three for v1 |
| **E3** | New states Unknown and Declined to share, with the hash invariant (3.6) and an additive store migration | Approve |
| **E4** | Restriction categories (asset class, security type, industry) alongside named securities, checked deterministically; "can't check" when unclassified | Approve |
| **E5** | The required set (3.4) for a personal proposal and for the final PDF | Approve as listed |
| **E6** | What leaves the browser for the new facts (5.4): ages not birth dates; relationship not names; amounts; rate band; tax country; **state or province: yes or no** | Approve; state or province **yes**, since it changes tax-exempt bond analysis |
| **E7** | Evidence references, `get_client_evidence`, `get_exposures`, ref-based citations in `propose_allocation`, `TOOLS_VERSION` change and the consent-page additions | Approve |
| **L1** (superseded, section 0) | Sector scheme: (a) GICS-compatible four-level fields filled only by the advisor, statements or synthetic fixtures, with no official dataset and no GICS mark in the UI until counsel and the owner approve; (b) licence GICS through a vendor later; (c) own taxonomy only | **(a) now**, with (b) as the upgrade path once a licence and budget are approved. No paid subscription is started |
| **L2** (changed, section 0) | Free and public sources to integrate first, each in its own approved plan: OpenFIGI (identifiers and security type; terms to check), SEC N-PORT (US fund look-through, dated), SEC EDGAR SIC (labelled SIC, never GICS) | Plan N-PORT first; it adds the most exposure coverage |
| **M1** | The classification record (7.1), stored per engagement in v1 and frozen with versions | Approve |
| **M2** | AI-suggested classifications kept as their own unverified tier, excluded from verified exposure by default, accepted only by the advisor | Approve |
| **M3** | Exposure methodology (7.3): look-through only from a sourced, dated basis; denomination versus underlying currency labelled; concentration review level stays the product default (8%), labelled as such | Approve |
| **T1** (changed, section 0) | Trade-limit policy (8.2): 12 groups, 6 legs per group, 40 legs per decision, separate one-off cap, `incomplete` flag and same-revision follow-up; or T1-b | 8.2 as proposed |
| **R1** | The PDF risk row shows the reviewed overall assessment or "Not assessed" (unchanged decision from RISK_PROFILE_DESIGN) | Approve |

## 11. Acceptance criteria

**Discovery**
- [ ] Every existing answer's `answerHash` is unchanged after migration. Every existing review still reads "reviewed".
- [ ] A new client shows every question "Not discussed", the risk row "Not assessed", and no default level anywhere: screen, brief, Claude or PDF.
- [ ] Unknown and Declined can be recorded, reviewed and made stale. Claude receives them as `unknown` / `declined`, never as a value.
- [ ] Conditional questions appear and disappear exactly per the engine's table. Hiding a question never deletes its recorded answer.
- [ ] Recording "keep" on a concentrated position adds it to Securities to retain once, and the two never disagree.
- [ ] Tax residency, account tax treatments, cost basis and imported liabilities are shown read-only, and are never asked again.
- [ ] Required items block a personal proposal until reviewed. Recommended items never block, and are listed as unknown.
- [ ] Desktop and phone: a fictional household completes the required pass in one sitting. Each section shows its own progress and review.

**Risk assessment**
- [ ] No number, score or band is computed or shown. The software never proposes a level.
- [ ] Willingness, capacity and overall each need a rationale. A difference between willingness and capacity needs reconciliation text, and is shown as a conflict until the overall assessment is reviewed.
- [ ] Capacity facts show their inputs. A missing input reads "Can't calculate", never zero.
- [ ] External profiles are stored exactly as given, and never converted.
- [ ] Approved versions print the assessment they were approved with. Earlier versions reprint unchanged.

**MCP evidence**
- [ ] Every fact in `get_client_evidence`, `get_scope_overview` and `get_exposures` has a ref and a hash. Refs are stable across revisions while the fact is unchanged.
- [ ] A citation of an unreviewed, withheld, unknown-id or changed fact is refused, and the refusal tells Claude what to do.
- [ ] A returned draft whose cited fact changed afterwards shows "changed since Claude saw it" on that citation.
- [ ] The consent page lists every new category. The server re-projection drops anything outside the allowlist (test: an over-full upload).
- [ ] Never shared (tested): names, birth dates, employer names, addresses, outside institutions, outside account numbers and document names.
- [ ] With a required fact missing, the scripted provider's decision is `ask_question` naming the field, and the card opens on that question.
- [ ] No real Claude call. Evaluation uses the scripted and test providers only.

**Classification and exposure**
- [ ] A fund or ETF can't hold an industry classification. A bond or cash holding can't hold one either.
- [ ] No GICS name, code or hierarchy appears in the code, fixtures, screens, documents or Claude's evidence. SIC values carry "SEC SIC" and their source date.
- [ ] Every bucket states its basis tier. Coverage is shown, and unknown is never zero.
- [ ] Current and proposed exposures come from the same engine as `get_exposures` (tested by comparing outputs).
- [ ] AI-suggested classifications are shown separately, excluded from verified totals, and become advisor-entered only through an accepted correction with a reason.
- [ ] Look-through concentration shows direct and through-fund parts separately, with the source date.
- [ ] Every fixture is fictional and labelled "Synthetic data for testing". No official classification dataset is in the repository.

**Recommendation quality**
- [ ] Each group shows the cited client answers, affected holdings and exposures, Stratovell's before and after, funding and tax facts, trade-offs, uncertainties and the restriction check.
- [ ] A recorded restriction conflict, by name or by category, is flagged before the advisor can accept the group. An unclassified security reads "Can't check".
- [ ] Every figure in the group view comes from Stratovell. A figure in Claude's text that doesn't match is marked unsupported (existing check).
- [ ] Claude cannot approve, apply or deliver. Approval controls are unchanged.

**Tool limits**
- [ ] One request can't exceed the record limit, counting earlier drafts (done in [#156](https://github.com/tylerbarnard23-PM/atlas-proposal-engine/pull/156)).
- [ ] Boundary tests at 12 groups, 6 legs per group and 40 legs; one over each limit is refused whole, with nothing saved. Payload and timing tests at 40 legs.
- [ ] A second, different decision on the same share revision is refused; an identical retry returns the first.
- [ ] An incomplete or unevaluable proposal is exploratory and can't be approved as a complete executable proposal.

**Sharing modes and candidates**
- [ ] A private share carries no security name or ticker (tested on the server re-projection with an over-full upload). A security-specific share carries only the names the advisor ticked.
- [ ] A candidate with an identifier that doesn't resolve is refused. A resolved candidate stays exploratory until identification, valuation input, currency, classification, funding and restriction checks pass.

**11.7 Okafor end to end** (scripted test client over the real connector, desktop and phone): create the client and import statements; complete and review discovery; enrich supported classifications automatically; review current exposures; authorise the sharing mode; give Claude structured, versioned evidence; receive and answer a clarification question; receive a complete multi-account proposal including a new candidate; review rationale, evidence and calculated changes; approve and issue both documents; stop Claude's access; switch clients without data or share contamination.

The implementation plan, in slices with tests: [docs/superpowers/plans/2026-12-13-evidence-based-proposals-plan.md](../superpowers/plans/2026-12-13-evidence-based-proposals-plan.md).
