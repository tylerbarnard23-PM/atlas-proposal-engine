import type { Account, AdvisorProfile, ClientProfile, Disclosure, DiscoveryObjective, DiscoveryQuestionId, FxConfirmation, FxRate, Holding, Recommendation, SourceDocument, WorkingDraft } from "@/domain/types";
import { evaluateWorkspaceReadiness } from "@/engines/complianceEngine";
import { scopeAccountIds } from "@/engines/allocationDesk";
import { briefReadiness, MATERIAL_QUESTIONS } from "@/engines/allocationProposal";
import { answerValue, CONCENTRATION_INTENT_LABEL, conflictsOf, missingDetailsOf, namesPosition, questionLabel, questionStatus, QUESTIONS, type DiscoveryValues } from "@/engines/clientDiscovery";
import { normalizeHoldings } from "@/engines/normalizationEngine";
import { versionActionsInProposal, type VersionMembers } from "@/engines/proposalScope";
import { costBasisStatus, hasCostBasisQuestion, taxTreatmentStatus } from "@/engines/taxFacts";

// Task 5 (finding B): what must be settled before an update is shared with Claude. The list is built only from the
// existing validators (discovery, brief readiness, tax facts and workspace readiness on the proposal's scope); this
// module adds a level and plain words, never a rule of its own. Production twin of the prototype's shareChecks.

export type ShareLevel = "required" | "unknown_ok" | "optional";

export type ShareFixKind =
  | "withdrawal_currency"
  | "withdrawal_timing"
  | "withdrawal_amount"
  | "review"
  | "discovery"
  | "tax_treatment"
  | "cost_basis"
  | "holdings"
  | "imports"
  | "fx"
  | "new_proposal";

/** One inline resolution: the discovery answers it records, as the questionnaire records them. */
export interface ShareResolution {
  label: string;
  answers: [DiscoveryQuestionId, DiscoveryValues[DiscoveryQuestionId]][];
}

export interface ShareCheck {
  id: string;
  level: ShareLevel;
  /** What is open, in a sentence. */
  title: string;
  /** What to do, in a few words. */
  action: string;
  /** Extra facts on demand (the validator's own detail). */
  detail?: string;
  /** Where it is resolved: the field, or the account or question it belongs to. */
  fix: { kind: ShareFixKind; id?: string };
  /** One-step resolutions, when the answer can be chosen in place. */
  resolutions?: ShareResolution[];
}

/** The workspace fields the checks read (the store's own names). */
export interface ShareCheckInputs {
  client: ClientProfile;
  advisor: AdvisorProfile;
  accounts: Account[];
  holdings: Holding[];
  recommendations: Recommendation[];
  disclosures: Disclosure[];
  fxRates: FxRate[];
  sourceDocuments?: SourceDocument[];
  fxConfirmation?: FxConfirmation | null;
  workingDraft: WorkingDraft;
  /** REPEAT_PROPOSALS.md: the approved versions, to notice when the working proposal still holds a version's actions. */
  snapshots?: readonly VersionMembers[];
}

export const shareBlocked = (checks: ShareCheck[]) => checks.some((c) => c.level === "required");

const RETAIN_CONFLICT = "Reducing concentration is a priority, but the client wants to retain";
const BOTH_PRIORITIES = "Preserving wealth and growing it are both priorities";
const sentence = (s: string) => s.replace(/\.$/, "");

/** "Apple Inc." reads as "Apple" in sentences. */
export const shortName = (name: string) => name.replace(/,?\s+(Inc\.?|Corporation|Corp\.?|plc|Ltd\.?)$/i, "");
const listOf = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

function inScope(ws: ShareCheckInputs) {
  const ids = new Set(scopeAccountIds(ws.accounts, ws.workingDraft));
  return { accounts: ws.accounts.filter((a) => ids.has(a.id)), holdings: ws.holdings.filter((h) => ids.has(h.accountId)) };
}

/**
 * The engine's "reduce concentration but retain" conflict (conflictsOf), in plain English with the engine's own
 * valuation of the retained positions. The percentage is shown only when every investment in the proposal has a
 * reporting value and a retained name matches one; otherwise it is left out, never shown as zero.
 */
export function retainConflict(ws: ShareCheckInputs): { plain: string; names: string[]; share: number | null } | null {
  if (!conflictsOf(ws.client).some((c) => c.startsWith(RETAIN_CONFLICT))) return null;
  const retained = answerValue(ws.client, "securitiesToRetain")?.securities ?? [];
  const { holdings } = inScope(ws);
  const valued = normalizeHoldings(holdings, ws.fxRates, ws.client.proposalOutputCurrency).filter((h) => !h.isLiability);
  const allValued = valued.every((h) => h.reportingMarketValue != null);
  const key = (s: string) => s.trim().toLowerCase();
  const wanted = new Set(retained.map(key));
  const sum = (hs: typeof valued) => hs.reduce((n, h) => n + (h.reportingMarketValue as number), 0);
  const total = allValued ? sum(valued) : 0;
  const kept = allValued ? sum(valued.filter((h) => wanted.has(key(h.assetName)))) : 0;
  const share = allValued && total > 0 && kept > 0 ? Math.round((kept / total) * 100) : null;
  const names = retained.map(shortName);
  return { plain: `Reducing concentration is one of the goals, but the clients want to keep ${listOf(names)}${share != null ? `, ${share}% of their investments` : ""}.`, names, share };
}

function retainResolutions(c: ClientProfile): ShareResolution[] {
  const o = answerValue(c, "objectives")!;
  const out: ShareResolution[] = [{ label: "Keep none of them", answers: [["securitiesToRetain", { securities: [] }]] }];
  const rest = [o.primary, ...o.secondary].filter((x) => x !== "reduce_concentration");
  if (rest.length) out.push({ label: "Stop reducing concentration", answers: [["objectives", { primary: rest[0], secondary: rest.slice(1) }]] });
  return out;
}

/**
 * UI polish PR 5 (8o): Keep under Concentrated positions and Securities to retain are one fact, kept in step on every
 * write since this change. Answers recorded before it may still disagree; when both are reviewed (and so would be
 * shared together), the disagreement is reported with a resolution for each side. Both resolutions are ordinary
 * answers, so the engine's own sync settles the other view.
 */
export function keepConflict(c: ClientProfile): ShareCheck | null {
  if (questionStatus(c, "securitiesToRetain") !== "reviewed" || questionStatus(c, "concentrations") !== "reviewed") return null;
  const retain = answerValue(c, "securitiesToRetain")?.securities ?? [];
  const positions = answerValue(c, "concentrations")?.positions ?? [];
  const listed = (p: (typeof positions)[number]) => retain.some((r) => namesPosition(r, p));
  const notKept = positions.filter((p) => listed(p) && p.intent !== "keep");
  const notListed = positions.filter((p) => !listed(p) && p.intent === "keep");
  const all = [...notKept, ...notListed];
  if (!all.length) return null;
  const name = (p: (typeof positions)[number]) => p.label.trim() || p.key;
  const conc = questionLabel("concentrations");
  const ret = questionLabel("securitiesToRetain");
  const one = all.length === 1;
  const title = one
    ? notKept.length
      ? `${name(all[0])} is in ${ret}, but ${conc} records ${CONCENTRATION_INTENT_LABEL[all[0].intent]}.`
      : `${name(all[0])} is recorded as Keep in ${conc}, but isn't in ${ret}.`
    : `${listOf(all.map(name))} are recorded differently in ${ret} and ${conc}.`;
  const keep = new Set(all.map((p) => p.key));
  const dropped = retain.filter((r) => !notKept.some((p) => namesPosition(r, p)));
  return {
    id: "keep_conflict",
    level: "required",
    title,
    action: "Choose one",
    fix: { kind: "discovery", id: "concentrations" },
    resolutions: [
      { label: one ? "Keep it" : "Keep them", answers: [["concentrations", { positions: positions.map((p) => (keep.has(p.key) ? { ...p, intent: "keep" as const } : p)) }]] },
      { label: one ? "Don't retain it" : "Don't retain them", answers: [["securitiesToRetain", { securities: dropped }]] },
    ],
  };
}

const FIRST: Partial<Record<DiscoveryObjective, string>> = { grow_wealth: "Growing wealth", preserve_wealth: "Preserving wealth" };

function firstResolutions(c: ClientProfile, a: DiscoveryObjective, b: DiscoveryObjective): ShareResolution[] {
  const o = answerValue(c, "objectives")!;
  const first = (keep: DiscoveryObjective, drop: DiscoveryObjective): ShareResolution => ({
    label: `${FIRST[keep]} comes first`,
    answers: [["objectives", { primary: keep, secondary: [o.primary, ...o.secondary].filter((x) => x !== keep && x !== drop) }]],
  });
  return [first(a, b), first(b, a)];
}

export function shareChecks(ws: ShareCheckInputs, opts: { now?: Date } = {}): ShareCheck[] {
  const out: ShareCheck[] = [];
  const c = ws.client;
  const liquidity = answerValue(c, "liquidity");

  // The brief's open questions and missing details, from briefReadiness and missingDetailsOf.
  const brief = briefReadiness(c);
  for (const q of MATERIAL_QUESTIONS) {
    const label = questionLabel(q);
    const issue = brief.issues.find((i) => i.startsWith(`${label}:`));
    if (!issue) continue;
    const notDiscussed = questionStatus(c, q) === "not_discussed";
    out.push({ id: `brief_${q}`, level: "required", title: sentence(issue), action: notDiscussed ? "Answer it" : "Record your review", fix: notDiscussed ? { kind: "discovery", id: q } : { kind: "review" } });
  }
  missingDetailsOf(c).forEach((d, n) => {
    if (d.startsWith("Planned withdrawal: currency"))
      out.push({ id: "w_ccy", level: "required", title: `Withdrawal of ${(liquidity?.amount ?? 0).toLocaleString("en-US")} has no currency`, action: "Choose the currency", fix: { kind: "withdrawal_currency" } });
    else if (d.startsWith("Planned withdrawal: timing")) out.push({ id: "w_time", level: "required", title: "Withdrawal timing not recorded", action: "Choose when it is needed", fix: { kind: "withdrawal_timing" } });
    else if (d.startsWith("Planned withdrawal: amount")) out.push({ id: "w_amt", level: "required", title: "Withdrawal amount not recorded", action: "Enter the amount", fix: { kind: "withdrawal_amount" } });
    else if (brief.issues.includes(`Missing detail: ${d}`)) out.push({ id: `missing_${n}`, level: "required", title: sentence(d), action: "Complete it", fix: { kind: "discovery", id: d.startsWith("Income") ? "income" : "objectives" } });
  });
  conflictsOf(c).forEach((x, n) => {
    if (!brief.issues.includes(`Possible conflict: ${x}`)) return;
    if (x.startsWith(RETAIN_CONFLICT)) {
      const r = retainConflict(ws)!;
      out.push({ id: "retain_conflict", level: "required", title: r.plain, action: "Choose one", fix: { kind: "discovery", id: "securitiesToRetain" }, resolutions: retainResolutions(c) });
    } else if (x.startsWith(BOTH_PRIORITIES)) {
      out.push({ id: "conflict_preserve_grow", level: "required", title: sentence(x), action: "Choose which comes first", fix: { kind: "discovery", id: "objectives" }, resolutions: firstResolutions(c, "grow_wealth", "preserve_wealth") });
    } else out.push({ id: `conflict_${n}`, level: "required", title: sentence(x), action: "Resolve it in the brief", fix: { kind: "discovery", id: "objectives" } });
  });
  const keep = keepConflict(c);
  if (keep) out.push(keep);

  // Values of the investments in the proposal, from the shared readiness evaluation on its scope.
  const scope = inScope(ws);
  const readiness = evaluateWorkspaceReadiness({
    client: c,
    advisor: ws.advisor,
    accounts: scope.accounts,
    holdings: scope.holdings,
    recommendations: [],
    disclosures: [],
    fxRates: ws.fxRates,
    sourceDocuments: ws.sourceDocuments ?? [],
    fxConfirmation: ws.fxConfirmation ?? null,
    now: opts.now,
  });
  const failed = (code: string) => readiness.find((x) => x.code === code && !x.passed);
  const VALUATION: { code: string; level: ShareLevel; title: string; action: string; kind: ShareFixKind }[] = [
    { code: "holdings_valued", level: "required", title: "Some investments have no value in the reporting currency", action: "Add the missing exchange rate", kind: "fx" },
    { code: "imports_complete", level: "required", title: "An imported statement isn't fully accounted for", action: "Review the import", kind: "imports" },
    { code: "unverified_holdings", level: "optional", title: "Some values aren't confirmed yet", action: "Confirm them before delivery", kind: "holdings" },
    { code: "stale_valuations", level: "optional", title: "Some values are out of date", action: "Review them before delivery", kind: "holdings" },
    { code: "market_data", level: "optional", title: "Some values are placeholders", action: "Replace them before delivery", kind: "holdings" },
    { code: "fx_current", level: "optional", title: "Exchange rates are out of date", action: "Refresh or confirm the rates", kind: "fx" },
  ];
  for (const v of VALUATION) {
    const f = failed(v.code);
    if (f) out.push({ id: v.code, level: v.level, title: v.title, action: v.action, ...(f.detail ? { detail: f.detail } : {}), fix: { kind: v.kind } });
  }

  // Tax facts that may be recorded as unknown.
  for (const a of scope.accounts) {
    if (taxTreatmentStatus(a).status === "not_recorded")
      out.push({ id: `tax_${a.id}`, level: "unknown_ok", title: `${a.name}: tax treatment not confirmed`, action: "Confirm or record unknown", fix: { kind: "tax_treatment", id: a.id } });
  }
  const taxable = new Set(scope.accounts.filter((a) => { const t = taxTreatmentStatus(a); return t.value === "taxable" || (t.status === "not_recorded" && a.type === "brokerage"); }).map((a) => a.id));
  const missingBasis = scope.holdings.filter((h) => taxable.has(h.accountId) && hasCostBasisQuestion(h) && costBasisStatus(h).status === "not_recorded");
  if (missingBasis.length)
    out.push({ id: "basis", level: "unknown_ok", title: `Cost basis missing on ${missingBasis.length} taxable holding${missingBasis.length === 1 ? "" : "s"}`, action: "Enter or record unknown", fix: { kind: "cost_basis" } });

  // REPEAT_PROPOSALS.md: Claude's figures include actions already in the proposal. When they come from an approved
  // version, a fresh proposal from the current holdings needs Start a new proposal first. Optional: adding to the
  // earlier proposal is a legitimate choice, and Stratovell never takes the earlier trades as executed.
  const earlier = versionActionsInProposal(ws.workingDraft.memberIds, ws.snapshots);
  if (earlier)
    out.push({
      id: "new_proposal",
      level: "optional",
      title: `The proposal still holds ${earlier.count} ${earlier.count === 1 ? "action" : "actions"} from version ${earlier.version}`,
      detail: "Claude would add its decision to them. To propose afresh from the current recorded holdings, prepare the next proposal first; the version stays exactly as approved.",
      action: "Prepare the next proposal",
      fix: { kind: "new_proposal" },
    });

  // Optional answers Claude may ask about.
  for (const q of ["securitiesToRetain", "restrictedInvestments"] as const) {
    if (questionStatus(c, q) === "not_discussed")
      out.push({ id: `opt_${q}`, level: "optional", title: `${q === "securitiesToRetain" ? "Positions to keep" : "Investments to avoid"}: not discussed`, action: "Optional", fix: { kind: "discovery", id: q } });
  }
  for (const q of QUESTIONS.map((x) => x.id)) {
    if (MATERIAL_QUESTIONS.includes(q) || q === "securitiesToRetain" || q === "restrictedInvestments") continue;
    const issue = brief.unknowns.find((i) => i.startsWith(`${questionLabel(q)}:`));
    if (issue) out.push({ id: `unknown_${q}`, level: "optional", title: sentence(issue), action: "Optional", fix: { kind: "discovery", id: q } });
  }
  return out;
}
