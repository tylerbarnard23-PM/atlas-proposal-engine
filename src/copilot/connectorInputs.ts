import type { Account, ApprovedListEntry, ClientProfile, DiscoveryQuestionId, FxRate, Holding, Recommendation, SourceDocument, ValuationSource, WorkingDraft } from "@/domain/types";
import { scopeAccountIds } from "@/engines/allocationDesk";
import type { CorrectableField, SecurityClassification } from "@/domain/classification";
import { ALL_QUESTIONS, QUESTIONS, answerHash, questionStatus } from "@/engines/clientDiscovery";
import { recordForHolding } from "@/engines/securityClassification";
import { isFundLike, type SharedFundFlag } from "@/engines/insightEngine";
import { contentHash } from "@/engines/snapshotRecord";
import { recordedCompleteness } from "@/engines/importCompleteness";
import { TAX_TREATMENT_LABEL, costBasisAmount, costBasisStatus, taxTreatmentStatus } from "@/engines/taxFacts";
import type { CopilotSnapshot, SharedConcentrationFact } from "./snapshot";
import { normalizeHoldings } from "@/engines/normalizationEngine";
import { concentratedPositions, concentrationBand } from "@/engines/insightEngine";
import type { DiscoveryFacts } from "@/engines/clientDiscovery";
import { accountFact, holdingFact } from "./questionFacts";

// #123: what "Use in Claude" may share. The advisor previews exactly this on the consent page and approves it before
// anything leaves the browser; the server applies the same rules again to what it receives (without the salt), so an
// over-full upload is cut down to the same set. Built field by field from allowlists, nested structures included, so a
// new field is never shared by accident. Idempotent.
//
// Codex's reviews of #125:
//   - Scope (c4a4964, finding 1): only the active proposal's effective investment scope, resolved with the desk's own
//     rule (an empty scope stays empty; liabilities excluded unless chosen): those accounts, their holdings, and the
//     active alternative's member actions inside the scope. No other alternatives.
//   - The reviewed brief only (fe16490, finding 2): an answer recorded but not reviewed, or changed since review, is
//     withheld whole (value, clarification and review) and listed as withheld, so it is unknown to Claude rather than
//     guessed. Restrictions on file and holding restrictions are always kept: the engines enforce them.
//   - Share-scoped identifiers (fe16490, finding 2): with the share's random salt, every ID becomes an opaque one
//     derived from it, and accounts, holdings, proposed investments and strategies are labelled "Account 1",
//     "Holding 1"…; identifiers, registrations and names stay in the browser. A security to retain, or a restricted
//     one, that names a holding in scope is relabelled to that holding's label, so the engines enforce it exactly as on
//     the web path. The browser rebuilds the same map from its workspace and the salt when a draft returns
//     (src/copilot/connectorMask.ts); the real IDs never leave it.
//   - Import completeness (c4a4964, finding 3): each statement with holdings in scope travels as "Statement N" with its
//     recorded completeness, and holdings keep only their link to it.
// Advisor UX phase 1: an account's reviewed tax treatment travels as its structured value and review date only (never
// the registration, institution or name), and a holding's explicit unknown cost basis as its date. A value outside
// the known set isn't shared.
// Final usability task 1 (docs/roadmap/FINAL_USABILITY.md): each holding carries a derived `fund` boolean (never the name
// behind it), so the concentration rule reads the same on both sides; and the share carries the browser's household-wide
// concentrated positions, each with its kind and band (8% or 12% or more), never a percentage: a holding in scope by its
// label, any other as "Position N". The consent preview lists them.

export const CONNECTOR_NEVER_SHARED = [
  "your private discovery notes",
  "original statements, file names and source documents",
  "the client's and household's names, and every Stratovell ID",
  "your name, email and firm",
  "institutions, account numbers, account registrations and names",
  "holding names and identifiers (holdings are labelled Holding 1, Holding 2…)",
  "account and holding notes, and who confirmed a value",
  "accounts outside the proposal's scope and their holdings (a concentrated position there is shared only as \"Position N\" with its kind and whether it is 8% or 12% or more, without its name, identifier, account, amount or percentage), other alternatives and their actions",
  "any position's exact percentage of the household's investible assets, or the household's total",
  "brief answers not reviewed, or changed since review",
  "outside assets' descriptions, the account a reserve is held in and external profiles' documents",
  "security identifiers (CIK, FIGI) and, unless you name the holding, its issuer and a fund's own holdings",
] as const;

/**
 * PR 5a (docs/roadmap/MCP_EVIDENCE.md): how a share treats securities. Private (the default) keeps every holding as
 * "Holding N" and its classification without an issuer or a fund's constituents. Security-specific names only the
 * holdings the advisor ticked: their name, their ticker and their issuer. Recorded with the share; the server re-applies it.
 */
export type ShareMode = "private" | "security_specific";
export interface ShareSettings {
  mode: ShareMode;
  /** The holdings named (security-specific only): real IDs in the browser, share-scoped IDs once shared. */
  named: string[];
}
export const PRIVATE_SHARE: ShareSettings = { mode: "private", named: [] };

type Obj = Record<string, unknown>;
const pick = <T extends object>(o: T | undefined | null, keys: readonly string[]): Obj => {
  const out: Obj = {};
  if (!o) return out;
  for (const k of keys) if ((o as Obj)[k] !== undefined) out[k] = (o as Obj)[k];
  return out;
};

const CLIENT_KEYS = ["countryOfResidence", "taxResidency", "reportingCountry", "baseCurrency", "proposalOutputCurrency", "locale"] as const;
const ACCOUNT_KEYS = ["type", "baseCurrency", "country", "asOf", "isLiabilityAccount", "createdAt", "updatedAt"] as const;
// Codex's review of ade5f00, finding 1: free-text holding fields no tool reads (region, tax treatment) aren't shared; the
// one that is (restrictions, which the engines enforce) is listed word for word on the consent page.
const HOLDING_KEYS = [
  "assetType", "assetClass", "subAssetClass", "country", "currency", "quantity", "price",
  "nativeMarketValue", "reportingMarketValue", "costBasis", "unrealizedGainLoss", "incomeYieldPct", "expenseRatioPct", "liquidity", "valuationDate",
  "quoteType", "priceFreshness", "riskRating", "restrictions", "advisorVerification", "proposedOnly",
  "isLiability", "createdAt", "updatedAt",
] as const;
const REC_KEYS = [
  "type", "currentValue", "proposedValue", "actionAmount", "actionAmountUnit", "currency", "currencyReview", "priority",
  "status", "includeInPdf", "approvedByAdvisor", "origin", "createdAt", "updatedAt",
] as const;
// #140: currencyProblem holds currency codes only, like otherCurrencies; the file name is still replaced.
const DOC_COMPLETENESS_KEYS = ["status", "reason", "stated", "extracted", "currency", "unreadableRows", "unverifiedRows", "otherCurrencies", "currencyProblem"] as const;
/**
 * A document's completeness as readiness reads it (#141 review: with the currency reason a #139 record's saved extraction
 * keeps), allow-listed: status, reasons, totals and currency codes only. Never the extraction or the file name.
 */
const completenessFor = (doc: SourceDocument) => {
  const c = doc.importCompleteness ? recordedCompleteness(doc) : undefined;
  return c ? { importCompleteness: pick(c, DOC_COMPLETENESS_KEYS) } : {};
};
/** The active alternative's shared name: the advisor's own name for it stays in the browser. */
export const SHARED_ALTERNATIVE_NAME = "Active proposal";
/** The prefixes of share-scoped identifiers (src/copilot/connectorMask.ts recognises them). */
export const MASK_PREFIXES = ["client", "acc", "h", "rec", "grp", "dest", "strat", "alt", "appr"] as const;
export type MaskPrefix = (typeof MASK_PREFIXES)[number];

/** A share-scoped identifier: opaque, stable for this share's salt, never the real one. */
export const maskId = (salt: string, prefix: MaskPrefix, id: string) => `${prefix}_${contentHash({ salt, prefix, id })}`;

const valuationSource = (v: ValuationSource | undefined) => (v ? pick(v, ["kind", "asOf", "confidence"]) : undefined);
const norm = (s: string) => s.trim().toLowerCase();
const picks = <T extends object>(list: T[] | undefined, keys: readonly string[]) => (list ? list.map((x) => pick(x, keys)) : undefined);
const defined = (o: Obj): Obj => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

const STATED = ["amount", "currency", "frequency"] as const;
/**
 * PR 5a: each extended answer as shared, field by field (the impact note's "What extended answers carry"). Fields that
 * can name an institution, an account or a document are never copied; concentrations are relabelled by the caller.
 */
const EXTENDED_VALUE: Record<string, (d: NonNullable<ClientProfile["discovery"]>) => [string, unknown] | null> = {
  household: (d) => (d.household ? ["household", { members: picks(d.household.members, ["relationship", "age", "dependant", "employment"]) }] : null),
  cashFlow: (d) =>
    d.cashFlow
      ? ["cashFlow", defined({ incomes: picks(d.cashFlow.incomes, ["source", "amount", "currency", "frequency", "stability", "endsOn", "typicalLowYear"]), essentialSpending: d.cashFlow.essentialSpending && pick(d.cashFlow.essentialSpending, STATED), discretionarySpending: d.cashFlow.discretionarySpending && pick(d.cashFlow.discretionarySpending, STATED) })]
      : null,
  reserve: (d) => (d.reserve ? ["reserve", pick(d.reserve, ["amount", "currency", "location", "targetMonths"])] : null),
  otherLiabilities: (d) => (d.otherLiabilities ? ["otherLiabilities", { items: picks(d.otherLiabilities.items, ["type", "balance", "currency", "payment", "paymentFrequency", "rate", "rateType", "resetDate", "endDate"]) }] : null),
  outsideAssets: (d) => (d.outsideAssets ? ["outsideAssets", { items: picks(d.outsideAssets.items, ["type", "value", "currency", "asOf", "source"]) }] : null),
  retirement: (d) =>
    d.retirement
      ? ["retirement", defined({ earners: picks(d.retirement.earners, ["relationship", "retired", "targetYear"]), spendingGoal: d.retirement.spendingGoal && pick(d.retirement.spendingGoal, STATED), benefits: picks(d.retirement.benefits, ["type", "amount", "currency", "frequency", "startYear"]) })]
      : null,
  behaviour: (d) => (d.behaviour ? ["behaviour", pick(d.behaviour, ["declineResponse", "feeling", "tolerableFall", "pastDecline", "pastDeclineWhen"])] : null),
  experience: (d) => (d.experience ? ["experience", pick(d.experience, ["years", "products", "decisions"])] : null),
  externalProfiles: (d) => (d.externalProfiles ? ["externalProfiles", picks(d.externalProfiles, ["provider", "date", "result", "scale"])] : null),
  riskAssessment: (d) => (d.riskAssessment ? ["riskAssessment", pick(d.riskAssessment, ["level", "rationale", "reconciliation"])] : null),
  taxCircumstances: (d) =>
    d.tax
      ? ["tax", defined({ ...pick(d.tax, ["filingStatus", "marginalRate", "charitableIntent", "giftAppreciated"]), expectedGains: d.tax.expectedGains && pick(d.tax.expectedGains, ["amount", "currency"]), lossCarryForward: d.tax.lossCarryForward && pick(d.tax.lossCarryForward, ["amount", "currency"]) })]
      : null,
  preferences: (d) => (d.preferences ? ["preferences", defined({ ...pick(d.preferences, ["management", "incomeProducing", "homeCountry", "values"]), vehicles: d.preferences.vehicles && pick(d.preferences.vehicles, ["prefer", "avoid"]) })] : null),
};

/** A string that matches `form`, or nothing. */
const token = (v: unknown, form: RegExp): string | undefined => (typeof v === "string" && form.test(v) ? v : undefined);
/** Each listed key whose value is a string, or nothing when a required one is missing. */
const stringsOf = (v: unknown, keys: readonly string[], required: readonly string[]): Obj | undefined => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Obj = {};
  for (const k of keys) if (typeof (v as Obj)[k] === "string") out[k] = (v as Obj)[k];
  return required.every((k) => k in out) ? out : undefined;
};
const CODE = /^[a-z][a-z0-9_]{0,39}$/;
/**
 * #162: a correction's before and after values, projected by field. A backup accepts any value there, so only the
 * shape the record's own field allows crosses: a code for a code, the listed string fields of an industry or a fixed-income
 * description. Anything else (nested objects, free text, arrays) is shared as null, never copied.
 */
function correctionValue(field: CorrectableField, v: unknown): unknown {
  if (v === undefined) return undefined;
  let out: unknown;
  switch (field) {
    case "securityType":
    case "assetClass":
      out = token(v, CODE);
      break;
    case "issuerCountry":
      out = token(v, /^[A-Z]{2}$/);
      break;
    case "currency":
      out = token(v, /^[A-Z]{3}$/);
      break;
    case "industry": {
      const i = stringsOf(v, ["scheme", "code", "label", "division", "majorGroup"], ["scheme", "label"]);
      out = i && ["sec_sic", "advisor_category", "licensed_vendor"].includes(i.scheme as string) ? i : undefined;
      break;
    }
    case "fixedIncome": {
      const f = stringsOf(v, ["kind", "issuerCountry"], ["kind"]);
      out = f && CODE.test(f.kind as string) && (f.issuerCountry === undefined || /^[A-Z]{2}$/.test(f.issuerCountry as string)) ? f : undefined;
      break;
    }
  }
  return out ?? null;
}

const PROVENANCE_KEYS = ["status", "source", "effectiveDate", "retrievedAt", "reviewedBy", "reviewedAt"] as const;
/**
 * PR 5a: a classification as shared, keyed by the holding's shared ID. Never its identifiers, location code, source
 * detail, AI suggestion or correction reasons; its issuer and a fund's own holdings only for a holding the advisor named.
 */
function sharedClassification(c: SecurityClassification, key: string, named: boolean): SecurityClassification {
  return defined({
    key,
    securityType: c.securityType,
    assetClass: c.assetClass,
    issuerName: named ? c.issuerName : undefined,
    issuerCountry: c.issuerCountry,
    currency: c.currency,
    industry: c.industry && pick(c.industry, ["scheme", "code", "label", "division", "majorGroup"]),
    fixedIncome: c.fixedIncome && pick(c.fixedIncome, ["kind", "issuerCountry"]),
    fund: c.fund && defined({ ...pick(c.fund, ["asOf", "source", "method", "coveragePct", "caveat"]), weights: picks(c.fund.weights, ["dimension", "bucket", "pct"]), topHoldings: named ? picks(c.fund.topHoldings, ["key", "name", "pct"]) : undefined }),
    provenance: pick(c.provenance, PROVENANCE_KEYS),
    corrections: (c.corrections ?? []).map((x) => ({ ...defined({ at: x.at, field: x.field, from: correctionValue(x.field, x.from), to: correctionValue(x.field, x.to) }), reason: "" })),
  }) as unknown as SecurityClassification;
}

/** The workspace fields the minimum inputs are built from (the Copilot request's snapshot, or the store's state). */
export interface ConnectorSource {
  client: ClientProfile;
  accounts: Account[];
  holdings: Holding[];
  fxRates: FxRate[];
  recommendations: Recommendation[];
  fxConfirmation?: CopilotSnapshot["fxConfirmation"];
  sourceDocuments?: SourceDocument[];
  workingDraft: WorkingDraft;
  alternatives?: WorkingDraft[];
  /** PR 5a: the engagement's classification records (absent from older snapshots). */
  classifications?: SecurityClassification[];
  /** PR 5a: a stored share's recorded mode (absent before this change: private). */
  share?: ShareSettings;
  /** PR 6c-3: the advisor's approved list, by ref and without a price (absent from older snapshots). */
  approvedEntries?: ApprovedListEntry[];
}

export type ConnectorInputs = CopilotSnapshot & { workingDraft: WorkingDraft; share: ShareSettings; classifications: SecurityClassification[] };

/** How a share's masked values map back, kept in the browser only (rebuilt from the workspace and the salt). */
export interface ShareMap {
  /** Share-scoped ID → real ID. */
  ids: Record<string, string>;
  /** "Account 2" / "Holding 3" → the real account or holding ID (advisor UX phase 1: what a question names). */
  refs: Record<string, string>;
  /** Label → real name ("Holding 3" → its asset name), longest label first. */
  labels: [string, string][];
  /** The active alternative's real name. */
  alternativeName: string;
}

/** The minimum analysis inputs; with a salt, masked, together with the map back. */
export function connectorShare(ws: ConnectorSource, opts: { salt?: string; share?: ShareSettings } = {}): { inputs: ConnectorInputs; map: ShareMap | null } {
  const salt = opts.salt;
  const settings = opts.share ?? ws.share ?? PRIVATE_SHARE;
  const ids: Record<string, string> = {};
  const m = (prefix: MaskPrefix, id: string | undefined | null) => {
    if (id == null) return id ?? undefined;
    if (!salt) return id;
    const masked = maskId(salt, prefix, id);
    ids[masked] = id;
    return masked;
  };
  const labels: [string, string][] = [];
  const refs: Record<string, string> = {};
  // Labels apply with or without the salt (so the server's re-check never keeps a name); only the map needs the salt.
  const label = (text: string, real: string | undefined) => {
    if (salt && real && real !== text) labels.push([text, real]);
    return text;
  };

  // Scope: the desk's own rule, resolved once.
  const scope = scopeAccountIds(ws.accounts, ws.workingDraft);
  const inScope = new Set(scope);
  const accounts = ws.accounts.filter((a) => inScope.has(a.id));
  const holdings = ws.holdings.filter((h) => inScope.has(h.accountId));
  const holdingIds = new Set(holdings.map((h) => h.id));
  // The active alternative's member actions that stay inside the scope; a linked group goes whole or not at all.
  const members = new Set(ws.workingDraft.memberIds);
  const inside = (r: Recommendation) =>
    members.has(r.id) && (!r.relatedAccountId || inScope.has(r.relatedAccountId)) && (!r.relatedHoldingId || holdingIds.has(r.relatedHoldingId)) && (!r.destination || inScope.has(r.destination.accountId));
  const candidates = ws.recommendations.filter((r) => members.has(r.id));
  const brokenGroups = new Set(candidates.filter((r) => !inside(r) && r.linked).map((r) => r.linked!.groupId));
  const recs = candidates.filter((r) => inside(r) && !(r.linked && brokenGroups.has(r.linked.groupId)));
  // Statements behind the holdings in scope, by an opaque label.
  const docIds = [...new Set(holdings.map((h) => h.sourceTrace?.sourceDocumentId).filter((x): x is string => !!x))];
  const docs = (ws.sourceDocuments ?? []).filter((d) => docIds.includes(d.id));
  const docLabel = new Map(docs.map((d, i) => [d.id, `doc_${i + 1}`]));

  // Labels, in the scope's order.
  const accountLabel = new Map(accounts.map((a, i) => [a.id, label(`Account ${i + 1}`, a.name)]));
  const holdingLabel = new Map(holdings.map((h, i) => [h.id, label(`Holding ${i + 1}`, h.assetName)]));
  for (const [id, l] of [...accountLabel, ...holdingLabel]) refs[l] = id;
  // PR 5a: a security-specific share names only the ticked holdings in scope (an unknown or out-of-scope tick is dropped).
  const named = new Set(settings.mode === "security_specific" ? settings.named.filter((id) => holdingIds.has(id)) : []);
  const sharedName = (h: Holding) => (named.has(h.id) ? h.assetName : holdingLabel.get(h.id)!);
  for (const h of holdings) if (named.has(h.id)) refs[h.assetName] = h.id;
  // PR 6c-3: the approved list. An entry is "Approved security N" unless the advisor ticked it (security-specific); its
  // price and source never leave the browser (copilotSnapshot doesn't carry them, and only these fields are picked).
  const approved = (ws.approvedEntries ?? []).slice(0, 100);
  const namedEntries = new Set(settings.mode === "security_specific" ? settings.named.filter((id) => approved.some((e) => e.id === id)) : []);
  const entryLabel = new Map(approved.map((e, i) => [e.id, label(`Approved security ${i + 1}`, namedEntries.has(e.id) ? undefined : e.name)]));
  const sharedEntryName = (e: ApprovedListEntry) => (namedEntries.has(e.id) ? e.name : entryLabel.get(e.id)!);
  // A named security to retain, or a restricted one, that is a holding in scope: relabelled, so the engines still match it.
  const relabel = (list: string[] | undefined) => {
    if (!list) return list;
    return [
      ...new Set(
        list.flatMap((entry) => {
          const hit = holdings.filter((h) => norm(h.assetName) === norm(entry) || (!!h.identifier?.value && norm(h.identifier.value) === norm(entry)));
          const onList = approved.filter((e) => norm(e.name) === norm(entry) || (!!e.identifier?.value && norm(e.identifier.value) === norm(entry)));
          return hit.length || onList.length ? [...hit.map(sharedName), ...onList.map(sharedEntryName)] : [entry];
        })
      ),
    ];
  };
  // Security-specific: a named holding's ticker (no other identifier kind).
  const sharedTicker = (h: Holding) => (named.has(h.id) && h.identifier?.type === "ticker" && h.identifier.value ? h.identifier.value : undefined);
  // PR 5a: a concentrated position that is a holding in scope travels keyed and labelled as that holding is shared, so
  // the readiness rule (concentratedPositions: the identifier, else the name) finds it in the shared copy too; any other
  // is "Position N" (its name and identifier stay in the browser, whatever the mode).
  const up = (s: string) => s.trim().toUpperCase();
  const holdingByKey = (key: string) => holdings.find((h) => up(key) === up(h.identifier?.value ?? h.assetName) || up(key) === up(h.assetName));
  const concentrations = (cs: NonNullable<NonNullable<ClientProfile["discovery"]>["concentrations"]>) => ({
    positions: cs.positions.map((p, i) => {
      const h = holdingByKey(p.key);
      return { ...pick(p, ["intent", "reasons", "constraints"]), key: h ? (sharedTicker(h) ?? sharedName(h)).trim() : `position:${i + 1}`, label: h ? sharedName(h) : `Position ${i + 1}` };
    }),
  });
  // A classification for a holding in scope, as the exposure engine finds it (the one key rule: by identifier, else by
  // holding); once shared, by the holding's shared ID, which is how the server finds it again.
  const records = ws.classifications ?? [];
  const classifications = holdings.flatMap((h) => {
    const c = recordForHolding(records, h);
    return c ? [sharedClassification(c, `holding:${m("h", h.id)}`, named.has(h.id))] : [];
  });
  // Final usability task 1: whether the holding is a fund, by the engine's own test on what the browser holds (its type,
  // its record and its name), so the shared copy's concentration rule gives the browser's answer for "Holding N". A
  // boolean only; the server, re-applying this to a share, keeps the flag it received (an older share has none).
  const fundOf = (h: Holding): boolean => {
    const received = (h as Holding & SharedFundFlag).fund;
    return typeof received === "boolean" ? received : isFundLike(h, recordForHolding(records, h));
  };

  // The brief: reviewed answers only; restrictions on file always.
  const c = ws.client;
  const reviewed = (q: DiscoveryQuestionId) => questionStatus(c, q) === "reviewed";
  const withheld = [...new Set([...(c.discovery?.withheldFromShare ?? []), ...ALL_QUESTIONS.filter(({ id }) => questionStatus(c, id) !== "not_discussed" && !reviewed(id)).map(({ id }) => id)])];
  const d = c.discovery;
  // PR 5a: the reviewed extended answers, minimised (Unknown and Declined travel as their state, with no value).
  const extended = d
    ? Object.fromEntries(
        ALL_QUESTIONS.filter(({ id }) => reviewed(id) && d.answers[id]?.status === "answered").flatMap(({ id }) => {
          if (id === "concentrations") return d.concentrations ? [["concentrations", concentrations(d.concentrations)]] : [];
          if (id === "restrictedInvestments") return d.restrictedCategories?.length ? [["restrictedCategories", picks(d.restrictedCategories, ["kind", "scheme", "value", "label", "appliesTo"])]] : [];
          const v = EXTENDED_VALUE[id]?.(d);
          return v ? [v] : [];
        })
      )
    : {};
  // Final usability task 1 (controller ruling; docs/roadmap/FINAL_USABILITY.md, addenda 1 and 2): the browser's
  // household-wide concentration facts, from the one evaluator on every holding (not only the scope's), so Claude's
  // evidence and checks list exactly the positions the browser requires an intent for.
  //   - Every fact carries its band ("review" or "critical", from the engine's review levels), never a percentage, so
  //     the household's total can't be worked out from a holding's amount (addendum 3).
  //   - A flagged holding in scope: its own label and shared ID; keyed as
  //     the concentration answer above keys it (the first in-scope holding on its identifier or name), so a recorded
  //     intent closes it even where two holdings share an identifier.
  //   - The same security held outside the scope: that in-scope key (one intent closes both), "held outside the scope",
  //     no ID.
  //   - Any other position outside the scope: "Position N" (numbered as the reviewed answer numbers it, else after its
  //     positions), its kind and band only: no name, identifier, account, amount or percentage.
  // Built only from the browser's workspace (a source with no recorded sharing mode). A shared copy always records its
  // mode: re-applying keeps only valid entries of those forms and labels them itself; a copy without any gets none, so
  // every reader recomputes from its holdings as before.
  const answered = reviewed("concentrations") ? (d?.concentrations?.positions ?? []) : [];
  const extra: string[] = [];
  const positionOf = (key: string) => {
    let i = answered.findIndex((p) => up(p.key) === up(key));
    if (i < 0) i = answered.length + (extra.includes(up(key)) ? extra.indexOf(up(key)) : extra.push(up(key)) - 1);
    return { key: `position:${i + 1}`, label: `Position ${i + 1}` };
  };
  const sharedKey = (h: Holding) => (sharedTicker(h) ?? sharedName(h)).trim();
  const heldOutside = (h: Holding) => `${sharedName(h)} (held outside the scope)`;
  const holdingById = (id: string) => (holdingIds.has(id) ? holdings.find((h) => h.id === id) : undefined);
  const received = (ws as ConnectorSource & { concentrationFacts?: unknown }).concentrationFacts;
  const sanitized = (list: unknown[]) =>
    list.flatMap((f): SharedConcentrationFact[] => {
      if (!f || typeof f !== "object") return [];
      const { key, kind, band, holdingId } = f as Record<string, unknown>;
      if (typeof key !== "string" || (kind !== "issuer" && kind !== "asset") || (band !== "review" && band !== "critical")) return [];
      const n = /^position:(\d{1,4})$/.exec(key)?.[1];
      if (n) return [{ key, label: `Position ${n}`, kind, band }];
      const at = holdingByKey(key);
      if (!at || sharedKey(at) !== key.trim()) return [];
      const own = typeof holdingId === "string" ? holdingById(holdingId) : undefined;
      if (!own) return [{ key: sharedKey(at), label: heldOutside(at), kind, band }];
      return [{ key: sharedKey(at), label: sharedName(own), kind, band, holdingId: m("h", own.id)! }];
    });
  const concentrationFacts: SharedConcentrationFact[] | undefined = ws.share
    ? Array.isArray(received)
      ? sanitized(received)
      : undefined
    : concentratedPositions(normalizeHoldings(ws.holdings, ws.fxRates, c.proposalOutputCurrency), records).map((p): SharedConcentrationFact => {
        const own = holdingById(p.holdingId);
        const at = holdingByKey(p.key);
        const band = concentrationBand(p.pct);
        if (own) return { key: sharedKey(at ?? own), label: sharedName(own), kind: p.kind, band, holdingId: m("h", own.id)! };
        if (at) return { key: sharedKey(at), label: heldOutside(at), kind: p.kind, band };
        return { ...positionOf(p.key), kind: p.kind, band };
      });

  const client = {
    ...pick(c, CLIENT_KEYS),
    id: m("client", c.id),
    fullName: "Client",
    ...(reviewed("timeHorizon") ? { timeHorizonYears: c.timeHorizonYears } : {}),
    ...(reviewed("taxSensitivity") ? { taxSensitivity: c.taxSensitivity } : {}),
    restrictedSecurities: relabel(c.restrictedSecurities) ?? [],
    ...(d
      ? {
          discovery: {
            answers: Object.fromEntries(ALL_QUESTIONS.filter(({ id }) => reviewed(id) && d.answers[id]).map(({ id }) => [id, { ...pick(d.answers[id]!, ["status", "updatedAt", "review", "note"]) }])),
            ...extended,
            ...(reviewed("objectives") ? pick(d, ["objectives"]) : {}),
            ...(reviewed("liquidity") ? pick(d, ["liquidity"]) : {}),
            ...(reviewed("income") ? pick(d, ["income"]) : {}),
            ...(reviewed("lossWillingness") ? pick(d, ["lossWillingness"]) : {}),
            ...(reviewed("lossAbility") ? pick(d, ["lossAbility"]) : {}),
            ...(reviewed("securitiesToRetain") && d.securitiesToRetain ? { securitiesToRetain: relabel(d.securitiesToRetain) } : {}),
            ...(reviewed("otherConstraints") && d.otherConstraints !== undefined ? { otherConstraints: d.otherConstraints } : {}),
            ...pick(d, ["analysisNote"]),
            ...(withheld.length ? { withheldFromShare: withheld } : {}),
          },
        }
      : {}),
  } as unknown as ClientProfile;
  // A reviewed answer stays reviewed: its review is re-recorded over the shared (relabelled) value.
  for (const { id } of ALL_QUESTIONS) {
    const st = client.discovery?.answers[id];
    if (st?.review && reviewed(id)) st.review = { ...st.review, answerHash: answerHash(client, id) };
  }

  const inputs: ConnectorInputs = {
    client,
    advisor: { id: "advisor", name: "", email: "", firmName: "" } as CopilotSnapshot["advisor"],
    accounts: accounts.map(
      (a) =>
        ({
          ...pick(a, ACCOUNT_KEYS),
          id: m("acc", a.id),
          name: accountLabel.get(a.id),
          ...(a.funding ? { funding: { ...pick(a.funding, ["reserve", "reserveCurrency"]), cashHoldingId: m("h", a.funding.cashHoldingId) } } : {}),
          ...(a.taxTreatment && a.taxTreatment.value in TAX_TREATMENT_LABEL ? { taxTreatment: pick(a.taxTreatment, ["value", "reviewedAt"]) } : {}),
        }) as unknown as Account
    ),
    holdings: holdings.map((h) => {
      const doc = h.sourceTrace?.sourceDocumentId ? docLabel.get(h.sourceTrace.sourceDocumentId) : undefined;
      const approved = h.proposalApprovedValue;
      return {
        ...pick(h, HOLDING_KEYS),
        id: m("h", h.id),
        accountId: m("acc", h.accountId),
        assetName: sharedName(h),
        fund: fundOf(h),
        ...(sharedTicker(h) ? { identifier: pick(h.identifier!, ["type", "value"]) } : {}),
        // Only the kind, date and confidence of a value's source: never the statement, provider or note behind it.
        valuationSource: valuationSource(h.valuationSource),
        ...(approved ? { proposalApprovedValue: { ...pick(approved, ["amount", "currency", "lockedAt"]), source: valuationSource(approved.source) } } : {}),
        ...(doc ? { sourceTrace: { sourceDocumentId: doc, sourceType: h.sourceTrace!.sourceType } } : {}),
        // The one cents value (the re-review of 06b9e91): Claude's tools, the consent preview and the share's index read
        // what is shared, so it is the value the answer card shows and the re-review check compares, never more decimals.
        ...(h.costBasis != null && Number.isFinite(h.costBasis) ? { costBasis: costBasisAmount(h.costBasis) } : {}),
        ...(h.costBasisUnknown && h.costBasis == null ? { costBasisUnknown: pick(h.costBasisUnknown, ["recordedAt"]) } : {}),
        dataQuality: [],
      } as unknown as Holding;
    }),
    fxRates: ws.fxRates.map((r) => pick(r, ["base", "quote", "rate", "asOf", "source"]) as unknown as FxRate),
    recommendations: recs.map((r, i) => {
      const s = r.allocationStrategy;
      const dest = r.destination;
      return {
        ...pick(r, REC_KEYS),
        id: m("rec", r.id),
        title: "Recorded action",
        rationale: "",
        ...(r.relatedAccountId ? { relatedAccountId: m("acc", r.relatedAccountId) } : {}),
        ...(r.relatedHoldingId ? { relatedHoldingId: m("h", r.relatedHoldingId) } : {}),
        ...(r.linked ? { linked: { groupId: m("grp", r.linked.groupId), legs: r.linked.legs } } : {}),
        ...(r.allocationLeg ? { allocationLeg: { groupId: m("grp", r.allocationLeg.groupId) } } : {}),
        ...(s
          ? {
              allocationStrategy: {
                ...pick(s, ["outcome", "proposedWeights", "currentWeights", "objectiveRefs"]),
                groupIds: s.groupIds.map((g) => m("grp", g)),
                basis: { ...s.basis, scopeAccountIds: s.basis.scopeAccountIds ? s.basis.scopeAccountIds.map((a) => m("acc", a)!) : null },
                ...(s.reviews ? { reviews: s.reviews.map((x) => ({ ...pick(x, ["at", "material"]), alternativeScope: x.alternativeScope.map((a) => m("acc", a)!), note: "" })) } : {}),
              },
            }
          : {}),
        ...(dest
          ? {
              destination: {
                ...pick(dest, ["assetClass", "currency"]),
                id: m("dest", dest.id),
                accountId: m("acc", dest.accountId),
                name: label(`Proposed investment ${i + 1}`, dest.name),
                ...(dest.strategy
                  ? {
                      strategy: {
                        ...pick(dest.strategy, ["revision", "minimum"]),
                        id: m("strat", dest.strategy.id),
                        manager: label(`Manager ${i + 1}`, dest.strategy.manager),
                        name: label(`Strategy ${i + 1}`, dest.strategy.name),
                        ...(dest.strategy.review ? { review: { note: "", recordedAt: dest.strategy.review.recordedAt } } : {}),
                      },
                    }
                  : {}),
              },
            }
          : {}),
      } as unknown as Recommendation;
    }),
    disclosures: [],
    sourceDocuments: docs.map((doc, i) => ({ id: docLabel.get(doc.id)!, fileName: `Statement ${i + 1}`, sourceType: doc.sourceType, extractionStatus: doc.extractionStatus, ...completenessFor(doc) }) as unknown as SourceDocument),
    fxConfirmation: ws.fxConfirmation ?? null,
    workingDraft: {
      ...pick(ws.workingDraft, ["targets", "createdAt", "updatedAt"]),
      id: m("alt", ws.workingDraft.id),
      name: SHARED_ALTERNATIVE_NAME,
      scopeAccountIds: scope.map((a) => m("acc", a)!),
      memberIds: recs.map((r) => m("rec", r.id)!),
      model: null,
      inputBasis: null,
    } as unknown as WorkingDraft,
    alternatives: [],
    classifications,
    ...(concentrationFacts ? { concentrationFacts } : {}),
    approvedEntries: approved.map((e) => ({
      id: m("appr", e.id)!,
      ref: e.ref,
      name: sharedEntryName(e),
      ...(namedEntries.has(e.id) && e.identifier ? { identifier: pick(e.identifier, ["type", "value"]) } : {}),
      assetClass: e.assetClass,
      securityType: e.securityType,
      ...(e.industry ? { industry: pick(e.industry, ["scheme", "code", "label"]) } : {}),
      ...(typeof e.advisorCategory === "string" && e.advisorCategory.trim() ? { advisorCategory: e.advisorCategory.trim().slice(0, 80) } : {}),
      valuation: pick(e.valuation, ["currency", "asOf"]),
      updatedAt: e.updatedAt,
    })) as ApprovedListEntry[],
    // Security-specific with nothing named in scope shares exactly as private, and says so.
    share:
      named.size || namedEntries.size
        ? { mode: "security_specific", named: [...holdings.filter((h) => named.has(h.id)).map((h) => m("h", h.id)!), ...approved.filter((e) => namedEntries.has(e.id)).map((e) => m("appr", e.id)!)] }
        : { mode: "private", named: [] },
  };
  return { inputs, map: salt ? { ids, refs, labels: labels.sort((a, b) => b[0].length - a[0].length), alternativeName: ws.workingDraft.name } : null };
}

/**
 * Codex's review of 54743d3 (finding 1): a share's own labels, read from the inputs stored with it, so a returned draft
 * and its question are read in the share's terms even after the workspace's order changes. Share-scoped IDs and labels
 * only, and the tax facts as shared (the same comparable values the answer card uses); returned to the owner only.
 */
export interface ShareIndex {
  accounts: { label: string; id: string; fact: string | null }[];
  /** Each holding as shared; `account` is the share-scoped ID of the account it was shared in. */
  holdings: { label: string; id: string; fact: string | null; account?: string }[];
  /** The proposed-investment, manager and strategy labels, by the shared action they belong to. */
  destinations: { label: string; rec: string; part: "name" | "manager" | "strategy" }[];
  /** PR 6c-3: each approved-list entry as shared, by its share-scoped ID (absent from an older share's index). */
  approved?: { label: string; id: string }[];
}

export function shareIndex(inputs: Pick<ConnectorInputs, "accounts" | "holdings" | "recommendations" | "approvedEntries">): ShareIndex {
  const destinations: ShareIndex["destinations"] = [];
  for (const r of inputs.recommendations ?? []) {
    const d = r.destination;
    if (!d) continue;
    if (d.name) destinations.push({ label: d.name, rec: r.id, part: "name" });
    if (d.strategy?.manager) destinations.push({ label: d.strategy.manager, rec: r.id, part: "manager" });
    if (d.strategy?.name) destinations.push({ label: d.strategy.name, rec: r.id, part: "strategy" });
  }
  return {
    accounts: (inputs.accounts ?? []).map((a) => ({ label: a.name, id: a.id, fact: accountFact(a) })),
    holdings: (inputs.holdings ?? []).map((h) => ({ label: h.assetName, id: h.id, fact: holdingFact(h), account: h.accountId })),
    destinations,
    approved: (inputs.approvedEntries ?? []).map((e) => ({ label: e.name, id: e.id })),
  };
}

/**
 * Final usability task 1: the discovery facts a shared copy carries (the browser's household-wide positions), or
 * undefined for a share made before them, whose readers then recompute from its own holdings as before.
 */
export function sharedDiscoveryFacts(inputs: Pick<CopilotSnapshot, "concentrationFacts">): DiscoveryFacts | undefined {
  const f = inputs.concentrationFacts;
  return Array.isArray(f) ? { concentratedPositions: f.map(({ key, label }) => ({ key, label })) } : undefined;
}

/** The minimum analysis inputs (masked when a salt is given). Idempotent without a salt, as the server applies it. */
export const connectorInputs = (ws: ConnectorSource, opts: { salt?: string } = {}): ConnectorInputs => connectorShare(ws, opts).inputs;

/** What the consent page summarises before the advisor approves: derived from the very inputs that are shared. */
export interface ConnectorPreview {
  /** PR 5a: how securities are shared, and the holdings named (with the label they would otherwise have). */
  mode: ShareMode;
  namedSecurities: { label: string; name: string }[];
  /** PR 5a: how many holdings travel with a classification. */
  classifications: number;
  /** PR 6c-3: how many approved-list entries are shared, and those named (with the label they would otherwise have). */
  approved: { count: number; named: { label: string; name: string }[] };
  briefShared: number;
  briefWithheld: string[];
  accounts: { label: string; type: string; currency: string }[];
  holdings: number;
  actions: number;
  statements: { label: string; complete: boolean }[];
  reportingCurrency: string;
  emptyScope: boolean;
  /** Every piece of free text that is shared, word for word. */
  freeText: { what: string; text: string }[];
  /** Advisor UX phase 1: the tax facts the advisor recorded that are shared, by label (not recorded ones aren't listed). */
  taxFacts: { label: string; fact: "Tax treatment" | "Cost basis"; value: string }[];
  /**
   * Final usability task 1: the concentrated positions shared, as labelled in the share, with the level each reached
   * (addendum 3: never a percentage).
   */
  concentrations: { label: string; band: "review" | "critical"; outsideScope: boolean }[];
}

/** How a shared tax fact reads on the consent and update previews. */
function taxFactsOf(inputs: ConnectorInputs): ConnectorPreview["taxFacts"] {
  const out: ConnectorPreview["taxFacts"] = [];
  for (const a of inputs.accounts) {
    const t = taxTreatmentStatus(a);
    if (t.status !== "not_recorded") out.push({ label: a.name, fact: "Tax treatment", value: t.value ? TAX_TREATMENT_LABEL[t.value] : "Unknown (you recorded that it isn't known)" });
  }
  for (const h of inputs.holdings) {
    const c = costBasisStatus(h);
    if (c.status === "recorded") out.push({ label: h.assetName, fact: "Cost basis", value: `${c.currency} ${c.amount!.toLocaleString("en-US", { maximumFractionDigits: 2 })}` });
    else if (c.status === "unknown") out.push({ label: h.assetName, fact: "Cost basis", value: "Unknown (you recorded that it isn't known)" });
  }
  return out;
}

export function connectorPreview(inputs: ConnectorInputs): ConnectorPreview {
  const d = inputs.client.discovery;
  const answers = d?.answers ?? {};
  const freeText: { what: string; text: string }[] = [];
  const add = (what: string, text: string | undefined | null) => {
    if (text?.trim()) freeText.push({ what, text: text.trim() });
  };
  add("Your note for the analysis", d?.analysisNote);
  add("Other constraints", d?.otherConstraints);
  for (const s of d?.securitiesToRetain ?? []) add("Security to retain", s);
  for (const s of inputs.client.restrictedSecurities ?? []) add("Restricted investment", s);
  for (const { id, label } of ALL_QUESTIONS) add(`Clarification (${label})`, answers[id]?.note);
  // PR 5a: the extended answers' own words.
  add("When they lived through a decline", d?.behaviour?.pastDeclineWhen);
  add("Values preferences", d?.preferences?.values);
  for (const p of d?.concentrations?.positions ?? []) add(`Constraints on ${p.label}`, p.constraints);
  for (const p of d?.externalProfiles ?? []) add("External risk profile", [p.provider, p.result, p.scale].filter(Boolean).join(", "));
  add("Overall risk assessment: rationale", d?.riskAssessment?.rationale);
  add("Overall risk assessment: reconciliation", d?.riskAssessment?.reconciliation);
  for (const r of d?.restrictedCategories ?? []) if (r.scheme === "advisor_category") add("Restricted category (your own)", r.label);
  for (const c of inputs.classifications ?? []) if (c.industry?.scheme === "advisor_category") add("Industry category (your own)", c.industry.label);
  for (const h of inputs.holdings) add(`Restriction on ${h.assetName}`, h.restrictions);
  for (const e of inputs.approvedEntries ?? []) {
    if (e.industry?.scheme === "advisor_category") add(`Industry category (your own) for ${e.name}`, e.industry.label);
    add(`Industry category (your own) for ${e.name}`, e.advisorCategory);
  }
  const share = inputs.share ?? PRIVATE_SHARE;
  const namedIds = new Set(share.mode === "security_specific" ? share.named : []);
  return {
    mode: share.mode,
    namedSecurities: inputs.holdings.flatMap((h, i) => (namedIds.has(h.id) ? [{ label: `Holding ${i + 1}`, name: h.assetName }] : [])),
    classifications: (inputs.classifications ?? []).length,
    approved: {
      count: (inputs.approvedEntries ?? []).length,
      named: (inputs.approvedEntries ?? []).flatMap((e, i) => (namedIds.has(e.id) ? [{ label: `Approved security ${i + 1}`, name: e.name }] : [])),
    },
    briefShared: Object.values(answers).filter((a) => a?.status === "answered").length,
    briefWithheld: (d?.withheldFromShare ?? []).map((q) => ALL_QUESTIONS.find((x) => x.id === q)?.label ?? q),
    accounts: inputs.accounts.map((a) => ({ label: a.name, type: String(a.type), currency: String(a.baseCurrency) })),
    holdings: inputs.holdings.length,
    actions: inputs.recommendations.length,
    statements: (inputs.sourceDocuments ?? []).map((doc) => ({ label: doc.fileName, complete: doc.importCompleteness?.status !== "incomplete" && doc.importCompleteness?.status !== "unknown" })),
    reportingCurrency: inputs.client.proposalOutputCurrency || "USD",
    emptyScope: inputs.accounts.length === 0,
    freeText,
    taxFacts: taxFactsOf(inputs),
    concentrations: (inputs.concentrationFacts ?? []).map((f) => ({ label: f.label, band: f.band, outsideScope: !f.holdingId })),
  };
}
