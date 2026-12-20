// PR 5b (docs/roadmap/MCP_EVIDENCE.md, spec 5.2): every fact Claude may rely on gets a stable reference with the hash
// of what it names, built deterministically from the shared inputs only (the 5a minimised, masked copy). A reader, not
// a calculation: the discovery engine gives states and requirements, the shared exposure engine gives exposures.
import type { DiscoveryQuestionId, Holding } from "@/domain/types";
import type { SecurityClassification } from "@/domain/classification";
import {
  ALL_QUESTIONS,
  answerHash,
  answerState,
  answerValue,
  conflictsOf,
  extendedDiagnostics,
  missingDetailsOf,
  questionStatus,
  requiredDiscovery,
  requirement,
  type DiscoveryFacts,
} from "@/engines/clientDiscovery";
import { capacityFacts, type CapacityInput } from "@/engines/capacityFacts";
import { discoveryFactsOf } from "@/engines/complianceEngine";
import type { DeskResult } from "@/engines/allocationDesk";
import { EXPOSURE_DIMENSIONS, evaluateExposure, type IndustryLevel } from "@/engines/exposureEngine";
import { classificationFor, classificationKey, normalClassificationKey } from "@/engines/securityClassification";
import { contentHash } from "@/engines/snapshotRecord";
import { costBasisStatus, taxTreatmentStatus } from "@/engines/taxFacts";
import { sharedDiscoveryFacts, type ConnectorInputs } from "./connectorInputs";

export const EVIDENCE_SCHEMA = "stratovell-evidence-v1";
export type EvidenceState = "reviewed" | "unknown" | "declined" | "not_discussed" | "withheld_until_reviewed";
export type ClassificationStatus = "verified" | "advisor_entered" | "ai_suggested" | "unknown" | "none";

/** The first eight hex characters of the content hash: what `ref@hash8` carries. */
export const hash8 = (v: unknown) => contentHash(v).slice(0, 8);
/** Question ids in references are snake case: `securitiesToRetain` → `securities_to_retain`. */
export const snakeRef = (id: string) => id.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "none";
const round2 = (n: number) => Math.round(n * 100) / 100;
const round1 = (n: number | null) => (n == null ? null : Math.round(n * 10) / 10);

interface Named {
  ref: string;
  cite: string;
}
export interface QuestionEvidence extends Named {
  question: DiscoveryQuestionId;
  label: string;
  section: string;
  requirement: "required" | "recommended" | "optional";
  state: EvidenceState;
  value?: unknown;
  note?: string;
  reviewed_at?: string;
  items?: (Named & { value: unknown })[];
}
interface RiskRecord extends Named {
  same_as: string;
  state: EvidenceState;
  level?: string;
  rationale?: string;
  reconciliation?: string;
}
export interface ClientEvidence {
  questions: QuestionEvidence[];
  risk: { willingness: RiskRecord; capacity: RiskRecord; overall: RiskRecord; external: (Named & { value: unknown })[] };
  gaps: (Named & { blocking: boolean; text: string })[];
  conflicts: (Named & { text: string })[];
  restrictions: (Named & { kind: "security" | "category"; value: string })[];
}

/** The register: every reference it names, with its hash, and the masked labels (A1, H3) by shared ID. */
export interface EvidenceRegister {
  inputs: ConnectorInputs;
  /** ref → hash8, for every reference named so far (5c checks citations against it). */
  refs: Map<string, string>;
  accounts: Map<string, { label: string; cite: string; taxCite: string }>;
  holdings: Map<string, { label: string; cite: string; costBasisCite: string; classCite: string; classification: ClassificationStatus }>;
  client: ClientEvidence;
  facts: DiscoveryFacts;
}

function name(refs: Map<string, string>, ref: string, value: unknown, hash = hash8(value)): Named {
  refs.set(ref, hash);
  return { ref, cite: `${ref}@${hash}` };
}

/** A holding's shared classification record, as the share keys it (by the holding's shared ID) or by its own key. */
export function sharedRecord(list: SecurityClassification[], h: Pick<Holding, "id" | "identifier">) {
  return classificationFor(list, `holding:${h.id}`) ?? classificationFor(list, classificationKey(h));
}

// A name the share gave by position ("Holding 2", "Account 1") says where a record is, not what it is: hashed as no
// name, so a record that only moved keeps its hash (R22). Labels are places; they move when a record before is removed.
const POSITIONAL = /^(Holding|Account) \d+/;
const ownName = (n: string) => (POSITIONAL.test(n) ? null : n);
const hashOf = (cite: string) => cite.slice(cite.indexOf("@") + 1);

/**
 * R19/R22: a record's own fields, hashed without the share-scoped IDs and without anything the share assigns by place.
 * R25 (#162 round 3): a holding names its statement by the statement's own fields, never by its "doc_N" label or its
 * "Statement N" file name, which are both places.
 * Final usability task 1: without the derived `fund` flag, which restates fields already hashed (the holding's own and
 * its classification record's), so a citation made from a share before the flag stays current.
 */
function ownRecords(inputs: ConnectorInputs) {
  const docBase = new Map(
    (inputs.sourceDocuments ?? []).map((d) => {
      const { id: _id, fileName: _f, ...own } = d;
      return [d.id, hash8(own)] as const;
    })
  );
  const accountOwn = (a: ConnectorInputs["accounts"][number]) => {
    const { id: _id, funding: _f, ...rest } = a;
    return { ...rest, name: ownName(a.name) };
  };
  const holdingOwn = (h: ConnectorInputs["holdings"][number]) => {
    const { id: _hid, accountId: _a, fund: _fund, ...own } = h as typeof h & { fund?: boolean };
    const t = h.sourceTrace;
    const trace = t?.sourceDocumentId ? { sourceTrace: { ...t, sourceDocumentId: docBase.get(t.sourceDocumentId) ?? null } } : {};
    return { ...own, ...trace, assetName: ownName(h.assetName) };
  };
  return { accountOwn, holdingOwn };
}

/** The register for shared inputs. Deterministic: the same inputs give the same refs and hashes. */
export function evidenceRegister(inputs: ConnectorInputs): EvidenceRegister {
  const refs = new Map<string, string>();
  // R19: hashed without the share-scoped ID, so the browser (which holds the real IDs) recomputes the same hash. R22
  // (#162): a relationship names the related record by its own fields (its base hash), never by its place, so removing
  // an unrelated record never changes this one's hash. The base leaves the relationship out, so none is circular.
  const { accountOwn, holdingOwn } = ownRecords(inputs);
  const accountBase = new Map(inputs.accounts.map((a) => [a.id, hash8(accountOwn(a))]));
  const holdingBase = new Map(inputs.holdings.map((h) => [h.id, hash8(holdingOwn(h))]));
  const accounts: EvidenceRegister["accounts"] = new Map();
  inputs.accounts.forEach((a, i) => {
    const label = `A${i + 1}`;
    const tax = taxTreatmentStatus(a);
    const funding = a.funding;
    const own = accountOwn(a);
    const record = funding ? { ...own, funding: { reserve: funding.reserve, reserveCurrency: funding.reserveCurrency, cashHolding: (funding.cashHoldingId && holdingBase.get(funding.cashHoldingId)) || null } } : own;
    const cite = name(refs, `account.${label}`, record).cite;
    // A sub-fact carries its account's hash, so a fact about one account never matches another now at the same place.
    accounts.set(a.id, { label, cite, taxCite: name(refs, `account.${label}.tax`, { of: hashOf(cite), tax }).cite });
  });
  const holdings: EvidenceRegister["holdings"] = new Map();
  const classifications = inputs.classifications ?? [];
  inputs.holdings.forEach((h, i) => {
    const label = `H${i + 1}`;
    const record = sharedRecord(classifications, h);
    const cite = name(refs, `holding.${label}`, { ...holdingOwn(h), account: accountBase.get(h.accountId) ?? null }).cite;
    // A sub-fact carries its holding's hash, so a fact about one holding never matches another now at the same place.
    const of = hashOf(cite);
    holdings.set(h.id, {
      label,
      cite,
      costBasisCite: name(refs, `holding.${label}.cost_basis`, { of, status: costBasisStatus(h) }).cite,
      classCite: name(refs, `holding.${label}.class`, { of, record: record ? { ...record, key: null } : null }).cite,
      classification: record ? record.provenance.status : "none",
    });
  });
  // Final usability task 1: the browser's household-wide facts when the share carries them; else, as before, recomputed.
  const facts = sharedDiscoveryFacts(inputs) ?? discoveryFactsOf(inputs.holdings, inputs.fxRates, inputs.client.proposalOutputCurrency || "USD", classifications);
  return { inputs, refs, accounts, holdings, client: clientEvidence(inputs, refs, facts), facts };
}

function clientEvidence(inputs: ConnectorInputs, refs: Map<string, string>, facts: DiscoveryFacts): ClientEvidence {
  const c = inputs.client;
  const d = c.discovery;
  const withheld = new Set<string>(d?.withheldFromShare ?? []);
  const up = (s: string) => s.trim().toUpperCase();
  const holdingLabel = (key: string) => {
    const i = holdingIndex(key);
    return i < 0 ? null : `H${i + 1}`;
  };
  // R25 (#162 round 3): a concentration item carries the referenced holding's own hash, so the same answer about
  // another security never matches it, while a holding that only moved keeps it.
  const { holdingOwn } = ownRecords(inputs);
  const holdingHash = (key: string) => {
    const i = holdingIndex(key);
    return i < 0 ? null : hash8(holdingOwn(inputs.holdings[i]));
  };
  function holdingIndex(key: string) {
    return inputs.holdings.findIndex((h) => up(key) === up(h.assetName) || (!!h.identifier?.value && up(key) === up(h.identifier.value)));
  }

  const questions: QuestionEvidence[] = [];
  for (const def of ALL_QUESTIONS) {
    const status = questionStatus(c, def.id);
    // A conditional question this portfolio doesn't call for is left out, unless the advisor shared an answer to it:
    // then it is a fact like any other, and optional (MCP_EVIDENCE R10).
    const r = requirement(c, def.id, facts);
    if (r === "hidden" && status !== "reviewed") continue;
    const req = r === "hidden" ? "optional" : r;
    const s = answerState(c, def.id);
    // A shared answer is reviewed (5a); anything else recorded was withheld whole, so its value is never here.
    const state: EvidenceState = status === "reviewed" ? (s === "answered" ? "reviewed" : (s as "unknown" | "declined")) : withheld.has(def.id) || status !== "not_discussed" ? "withheld_until_reviewed" : "not_discussed";
    const ref = `client.${snakeRef(def.id)}`;
    const shared = status === "reviewed";
    const entry = d?.answers[def.id];
    const q: QuestionEvidence = {
      ...name(refs, ref, null, shared ? answerHash(c, def.id).slice(0, 8) : hash8({ q: def.id, state })),
      question: def.id,
      label: def.label,
      section: def.section,
      requirement: req,
      state,
    };
    if (shared) {
      if (state === "reviewed") q.value = answerValue(c, def.id);
      if (entry?.note) q.note = entry.note;
      if (entry?.review?.reviewedAt) q.reviewed_at = entry.review.reviewedAt;
      const items = state === "reviewed" ? itemsOf(def.id, q.value, refs, holdingLabel, holdingHash) : null;
      if (items) q.items = items;
    }
    questions.push(q);
  }
  const byId = new Map(questions.map((q) => [q.question, q] as const));

  const alias = (ref: string, id: DiscoveryQuestionId): RiskRecord => {
    const q = byId.get(id)!;
    const hash = q.cite.split("@")[1];
    const out: RiskRecord = { ...name(refs, ref, null, hash), same_as: q.ref, state: q.state };
    if (q.state === "reviewed") {
      const v = q.value as { level?: string; rationale?: string; reconciliation?: string };
      if (v.level) out.level = v.level;
      const rationale = id === "riskAssessment" ? v.rationale : q.note;
      if (rationale) out.rationale = rationale;
      if (id === "riskAssessment" && v.reconciliation) out.reconciliation = v.reconciliation;
    }
    return out;
  };
  const external = byId.get("externalProfiles")?.items ?? [];

  // Gaps: what isn't discussed, isn't reviewed, or leaves a detail open. Only a required item's gap blocks.
  const gaps: ClientEvidence["gaps"] = [];
  const seen = new Set<string>();
  const gap = (code: string, blocking: boolean, text: string) => {
    if (seen.has(text)) return;
    seen.add(text);
    gaps.push({ ...name(refs, `gap.${code}`, text), blocking, text });
  };
  for (const q of questions) {
    if (q.requirement === "optional") continue;
    const blocking = q.requirement === "required";
    if (q.state === "not_discussed") gap(`${snakeRef(q.question)}_not_discussed`, blocking, `${q.label}: not discussed.`);
    if (q.state === "withheld_until_reviewed") gap(`${snakeRef(q.question)}_not_reviewed`, blocking, `${q.label}: recorded but not reviewed by the advisor, so it isn't shared.`);
  }
  // The share leaves some details out by design (the reserve's account, 5a); a placeholder stands in for them while the
  // details are read, so an omission by design is never reported as a gap (MCP_EVIDENCE R11). It is never returned.
  const diag = byDesign(c);
  const open = new Set(questions.filter((q) => q.state === "not_discussed" || q.state === "withheld_until_reviewed").map((q) => q.question));
  for (const item of requiredDiscovery(diag, facts).items) if (item.issue && !open.has(item.question)) gap(`detail_${contentHash(item.issue).slice(0, 6)}`, true, item.issue);
  for (const text of [...missingDetailsOf(diag), ...extendedDiagnostics(diag).missingDetails]) gap(`detail_${contentHash(text).slice(0, 6)}`, false, text);

  const conflicts = [...new Set([...conflictsOf(c), ...extendedDiagnostics(c).conflicts])].map((text) => ({ ...name(refs, `conflict.${contentHash(text).slice(0, 6)}`, text), text }));

  const restricted = [
    ...(c.restrictedSecurities ?? []).map((value) => ({ kind: "security" as const, value })),
    ...(byId.get("restrictedInvestments")?.state === "reviewed" ? (d?.restrictedCategories ?? []) : []).map((x) => ({ kind: "category" as const, value: x.label ?? x.value })),
  ];
  const restrictions = restricted.map((x, i) => ({ ...name(refs, `restriction.${i + 1}`, x), ...x }));

  return {
    questions,
    risk: { willingness: alias("risk.willingness", "lossWillingness"), capacity: alias("risk.capacity", "lossAbility"), overall: alias("risk.overall", "riskAssessment"), external },
    gaps,
    conflicts,
    restrictions,
  };
}

const SHARED_ELSEWHERE = "shared-account";
function byDesign(c: ConnectorInputs["client"]): ConnectorInputs["client"] {
  const r = c.discovery?.reserve;
  if (!r || r.location !== "stratovell_account" || r.accountId) return c;
  return { ...c, discovery: { ...c.discovery!, reserve: { ...r, accountId: SHARED_ELSEWHERE } } };
}

/** An item as hashed: a holding the share names by its place ("Holding 2") is hashed as no name (R22). */
const placeFree = (x: unknown): unknown => {
  if (!x || typeof x !== "object" || Array.isArray(x)) return x;
  const o = x as Record<string, unknown>;
  const out: Record<string, unknown> = { ...o };
  for (const k of ["key", "label"]) if (typeof o[k] === "string") out[k] = ownName(o[k] as string);
  return out;
};

/** One reference per item of a list answer (spec 5.2): numbered, a concentration by its holding (H) or position (P). */
function itemsOf(q: DiscoveryQuestionId, value: unknown, refs: Map<string, string>, holdingLabel: (key: string) => string | null, holdingHash: (key: string) => string | null): (Named & { value: unknown })[] | null {
  const list = (prefix: string, items: unknown[] | undefined, label: (x: unknown, i: number) => string = (_x, i) => String(i + 1), hashed: (x: unknown) => unknown = placeFree) =>
    (items ?? []).map((x, i) => ({ ...name(refs, `${prefix}.${label(x, i)}`, hashed(x)), value: x }));
  const v = value as Record<string, unknown[] | undefined> | null;
  if (!v) return null;
  if (q === "outsideAssets") return list("client.outside_assets", v.items);
  if (q === "otherLiabilities") return list("client.other_liabilities", v.items);
  if (q === "externalProfiles") return list("risk.external", v.profiles);
  if (q === "concentrations") {
    const key = (x: unknown) => (x as { key: string }).key;
    return list("client.concentrations", v.positions, (x, i) => holdingLabel(key(x)) ?? `P${i + 1}`, (x) => ({ ...(placeFree(x) as object), holding: holdingHash(key(x)) }));
  }
  return null;
}

/**
 * Spec 4.2: the capacity facts (the one engine) as evidence, each with its ref, formula and its inputs' refs. The
 * investable assets are the shared desk's scope total, or not available while any position in scope is unvalued.
 */
export function capacityEvidence(reg: EvidenceRegister, desk: DeskResult, now: Date) {
  const { inputs, refs } = reg;
  const investable = desk.unvalued.length || desk.totals.current == null ? null : round2(desk.totals.current);
  const currency = inputs.client.proposalOutputCurrency || "USD";
  const scope = { ...name(refs, "capacity.investable_assets", { investable, currency }), label: "Investable assets in scope", unit: "money", currency, value: investable, reason: investable == null ? "Can't calculate: investable assets in scope aren't fully valued." : null };
  const cites = new Map(reg.client.questions.map((q) => [q.question as CapacityInput, q.cite] as const));
  cites.set("investable_assets", scope.cite);
  const facts = capacityFacts({ client: inputs.client, investable, reportingCurrency: currency, fxRates: inputs.fxRates, now }).map((f) => {
    const value = f.value == null ? null : f.unit === "pct" ? round2(f.value) : Math.round(f.value * 100) / 100;
    return {
      ...name(refs, `capacity.${f.id}`, { value, reason: f.reason, rates: f.rates }),
      label: f.label,
      unit: f.unit,
      value,
      reason: f.reason,
      formula: f.formula,
      // A hidden question has no ref in the register; it is named by its own ref, with no hash.
      inputs: f.inputs.map((i) => cites.get(i) ?? `client.${snakeRef(i)}`),
      rates: f.rates,
    };
  });
  return [scope, ...facts];
}

/** The client evidence as `get_client_evidence` returns it. */
export function clientEvidenceResult(reg: EvidenceRegister, inputRevision: string, capacity: ReturnType<typeof capacityEvidence> = []) {
  return {
    evidence_schema: EVIDENCE_SCHEMA,
    input_revision: inputRevision,
    ...reg.client,
    capacity,
    note:
      "Cite a fact by its cite value (ref@hash). Only state reviewed carries a value; unknown and declined are the client's or advisor's recorded answer and stay unknown (never a default); not_discussed and withheld_until_reviewed have no value to rely on. Capacity facts are calculated, never scored: no threshold or band applies, and one that can't be calculated says which input is missing. Each figure is Stratovell's; nothing here scores risk or states suitability. A blocking gap needs one targeted question, not an assumption.",
  };
}

/**
 * `get_exposures`: the shared exposure engine over the shared desk, each bucket with a reference. Classifications are
 * found under the one key rule; a share made before they travelled says so. No identifier or record key is returned.
 */
export function exposureResult(reg: EvidenceRegister, desk: DeskResult, o: { inputRevision: string; classificationsShared: boolean; industryLevel?: IndustryLevel }) {
  const { inputs, refs } = reg;
  const list = inputs.classifications ?? [];
  // Re-keyed to each holding's own key, which is how the engine looks a record up.
  const classifications = inputs.holdings.flatMap((h) => {
    const c = sharedRecord(list, h);
    return c ? [{ ...c, key: classificationKey(h) }] : [];
  });
  const x = evaluateExposure({ desk, holdings: inputs.holdings, classifications, industryLevel: o.industryLevel });
  const holdingOf = (id: string) => reg.holdings.get(id)?.cite ?? null;
  const byKey = new Map(inputs.holdings.map((h) => [normalClassificationKey(classificationKey(h)), h.id] as const));
  const side = (s: { current: number; proposed: number; currentPct: number | null; proposedPct: number | null }) => ({ current: round2(s.current), proposed: round2(s.proposed), current_pct: round1(s.currentPct), proposed_pct: round1(s.proposedPct) });
  return {
    evidence_schema: EVIDENCE_SCHEMA,
    input_revision: o.inputRevision,
    reporting_currency: x.reportingCurrency,
    classifications_shared: o.classificationsShared,
    industry_level: o.industryLevel ?? "division",
    totals: { current: round2(x.totals.current), proposed: round2(x.totals.proposed) },
    dimensions: EXPOSURE_DIMENSIONS.map((dim) => {
      const d = x.dimensions[dim];
      return {
        dimension: dim,
        coverage: {
          of: d.coverage.of,
          // Release review: the industry base, as the advisor sees it: single companies, and any position whose type isn't recorded.
          ...(d.dimension === "industry" ? { base: d.coverage.untyped ? "single_company_and_untyped" : "single_company" } : {}),
          current_pct: round1(d.coverage.current),
          proposed_pct: round1(d.coverage.proposed),
        },
        buckets: d.buckets.map((b) => ({
          ...name(refs, `exposure.${dim}.${slug(b.id)}`, { label: b.label, kind: b.kind, current: round2(b.current), proposed: round2(b.proposed) }),
          label: b.label,
          kind: b.kind,
          current: round2(b.current),
          proposed: round2(b.proposed),
          current_pct: round1(b.currentPct),
          proposed_pct: round1(b.proposedPct),
          delta_pts: round1(b.deltaPts),
          basis: b.parts.map((p) => ({ basis: p.basis, via: p.via, current: round2(p.current), proposed: round2(p.proposed) })),
        })),
        unclassified: d.gaps.map((g) => ({ holding: holdingOf(g.positionId), name: g.name, current: round2(g.current), proposed: round2(g.proposed), reason: g.reason })),
        // Claude's own suggestions are never counted until the advisor accepts one in Stratovell.
        ai_suggestions_not_counted: d.suggestions.length,
      };
    }),
    concentration: x.concentration.map((r) => {
      const id = byKey.get(normalClassificationKey(r.key));
      const floor = r.throughFunds.unreported.current.length > 0 || r.throughFunds.unreported.proposed.length > 0;
      return {
        holding: id ? holdingOf(id) : null,
        name: r.name,
        direct: side(r.direct),
        through_funds: { ...side(r.throughFunds), via: r.throughFunds.via.map((v) => ({ fund: v.fund, as_of: v.asOf, pct: v.pct })), floor, not_reported_by: r.throughFunds.unreported },
      };
    }),
    look_through: x.lookThrough,
    unvalued: x.unvalued.map((u) => ({ holding: holdingOf(u.id), name: u.name })),
    sources: x.sources,
    note: [
      "Exposures are Stratovell's: direct and through-fund concentration are separate and never added together; a through-fund figure marked floor is at least that much. Missing data is listed as unclassified, never counted as zero. Industry is SEC SIC or an advisor category, never GICS.",
      o.classificationsShared ? null : "This share was made before security classifications were shared: industry and geography read as not available. Ask the advisor to share again if they matter.",
    ]
      .filter(Boolean)
      .join(" "),
  };
}

/** PR 5c: a fact Claude may cite: its hash, a plain label, and why it can't be relied on (null when it can). */
export interface Citable {
  hash: string;
  label: string;
  problem: string | null;
  /** The account or holding it names, by the inputs' own ID (the browser's real ID; never returned to Claude). */
  subject?: { kind: "account" | "holding"; id: string };
}
const STATE_PROBLEM: Record<Exclude<EvidenceState, "reviewed">, (label: string) => string> = {
  withheld_until_reviewed: (l) => `${l} is recorded but isn't reviewed by the advisor, so it wasn't shared and can't be cited.`,
  not_discussed: (l) => `${l} isn't discussed yet, so there is nothing to cite.`,
  unknown: (l) => `${l} is recorded as Unknown: it stays unknown and can't be cited as a fact.`,
  declined: (l) => `${l} is recorded as Declined: it stays unknown and can't be cited as a fact.`,
};

/**
 * PR 5c (R17): every ref the shared revision names, as Claude can read it from the evidence reads, the scope overview
 * and the exposures at each industry level. A client answer or risk record that isn't reviewed, and a capacity fact
 * that can't be calculated, are named but carry the reason they can't be cited.
 */
export function citableOf(reg: EvidenceRegister, desk: DeskResult, now: Date): Map<string, Citable> {
  const out = new Map<string, Citable>();
  const put = (cite: string, label: string, problem: string | null = null, subject?: Citable["subject"]) => {
    const [ref, hash] = cite.split("@");
    out.set(ref, { hash, label, problem, ...(subject ? { subject } : {}) });
  };
  for (const [id, a] of reg.accounts) {
    put(a.cite, `Account ${a.label}`, null, { kind: "account", id });
    put(a.taxCite, `Account ${a.label}: tax treatment`, null, { kind: "account", id });
  }
  for (const [id, h] of reg.holdings) {
    put(h.cite, `Holding ${h.label}`, null, { kind: "holding", id });
    put(h.costBasisCite, `Holding ${h.label}: cost basis`, null, { kind: "holding", id });
    put(h.classCite, `Holding ${h.label}: classification`, null, { kind: "holding", id });
  }
  const { questions, risk, gaps, conflicts, restrictions } = reg.client;
  for (const q of questions) {
    const problem = q.state === "reviewed" ? null : STATE_PROBLEM[q.state](q.label);
    put(q.cite, q.label, problem);
    (q.items ?? []).forEach((x, i) => put(x.cite, `${q.label}, item ${i + 1}`, problem));
  }
  const byQuestion = new Map(questions.map((q) => [q.ref, q] as const));
  for (const r of [risk.willingness, risk.capacity, risk.overall]) {
    const label = byQuestion.get(r.same_as)?.label ?? r.ref;
    put(r.cite, label, r.state === "reviewed" ? null : STATE_PROBLEM[r.state](label));
  }
  risk.external.forEach((x, i) => put(x.cite, `External risk profile ${i + 1}`));
  for (const g of gaps) put(g.cite, g.text);
  for (const c of conflicts) put(c.cite, c.text);
  for (const r of restrictions) put(r.cite, `Restriction: ${r.value}`);
  for (const f of capacityEvidence(reg, desk, now)) put(f.cite, f.label, f.value == null ? `${f.label} can't be calculated (${f.reason}), so it can't be cited.` : null);
  for (const industryLevel of ["division", "major_group", "industry"] as IndustryLevel[]) {
    const x = exposureResult(reg, desk, { inputRevision: "", classificationsShared: true, industryLevel });
    for (const d of x.dimensions) for (const b of d.buckets) put(b.cite, `Exposure: ${b.label}`);
  }
  return out;
}

export const questionRef = (q: DiscoveryQuestionId) => `client.${snakeRef(q)}`;
