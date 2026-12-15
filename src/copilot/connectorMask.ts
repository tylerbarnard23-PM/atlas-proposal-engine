import type { AgentContext } from "./context";
import type { CopilotResult } from "./agent";
import { MASK_PREFIXES, SHARED_ALTERNATIVE_NAME, connectorShare, maskId, type ConnectorSource, type ShareIndex } from "./connectorInputs";
import { materialBasis } from "@/engines/allocationBasis";
import { isReferenceLabel, questionReferenceSpans, referenceMap, translateReferences } from "./shareReferences";
import { factsOf, qualifiersOf, wordsOf, type NamedSpan, type Qualifier, type QuestionAbout, type UnresolvedReference } from "./questionFacts";

// #123 (Codex's re-review of #125, finding 2): Use in Claude shares share-scoped identifiers and labels only. The
// browser keeps the way back: a random salt, sent inside the sealed engagement, from which it rebuilds the map from its
// own workspace (connectorShare), so no real ID or name is ever uploaded and no map has to be stored. A returned draft is
// translated back here, before the advisor sees or adds it; anything that can't be matched is refused, never guessed.

/** The engagement reference a share carries: share-scoped IDs, the real input revision, and the salt. */
export type ShareEngagement = AgentContext & { fromSample?: boolean; shareSalt?: string };

/** A fresh random salt for one share (32 hex characters). */
export function newShareSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The reference uploaded on Share: the local engagement with share-scoped IDs and no names. */
export function shareEngagement(context: AgentContext, salt: string, fromSample: boolean): ShareEngagement {
  return {
    clientId: maskId(salt, "client", context.clientId),
    alternativeId: maskId(salt, "alt", context.alternativeId),
    alternativeName: SHARED_ALTERNATIVE_NAME,
    scopeAccountIds: context.scopeAccountIds ? context.scopeAccountIds.map((a) => maskId(salt, "acc", a)) : null,
    inputRevision: context.inputRevision,
    fromSample,
    shareSalt: salt,
  };
}

/** The local IDs a share's engagement stands for, in this workspace's terms (masked when the share was). */
export const localRef = (e: ShareEngagement, local: { clientId: string; alternativeId: string }) =>
  e.shareSalt ? { clientId: maskId(e.shareSalt, "client", local.clientId), alternativeId: maskId(e.shareSalt, "alt", local.alternativeId) } : local;

/** Which of these local alternatives a share's engagement names, if any. */
export const alternativeOf = (e: ShareEngagement, alternativeIds: string[]) => alternativeIds.find((id) => (e.shareSalt ? maskId(e.shareSalt, "alt", id) : id) === e.alternativeId) ?? null;

const MASKED = new RegExp(`^(${MASK_PREFIXES.join("|")})_[0-9a-f]{16}$`);
/** Parts of a result that aren't read as prose: references there are translated but not reported. */
const NOT_PROSE = new Set(["trace", "evidence", "figures", "context", "provider", "usage"]);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A returned draft in this workspace's own terms: every share-scoped ID mapped back, every label replaced by the real
 * name, and an allocation strategy's basis recomputed from this workspace (the same materialBasis the store uses), so an
 * unchanged engagement is recognised and a later material edit asks for review. Refused when anything can't be matched.
 *
 * Codex's review of 54743d3 (finding 1): with the share's own index (from the inputs stored with it), every label is
 * read in the share's terms: "Holding 3" is the holding that was Holding 3 when shared, found here by its share-scoped
 * ID, whatever the workspace's order is now. A label that no longer matches anything here isn't translated (it stays
 * as written and is reported). Without an index (a share read before it existed), labels follow the current order.
 */
export function unmaskShareResult(
  result: CopilotResult,
  engagement: ShareEngagement,
  ws: ConnectorSource,
  index?: ShareIndex | null
): { ok: true; result: CopilotResult } | { ok: false; error: string } {
  if (!engagement.shareSalt) return { ok: true, result };
  const { map } = connectorShare(ws, { salt: engagement.shareSalt });
  const ids = map!.ids;
  const pairs = index ? indexLabels(index, ids, ws) : { labels: map!.labels, refs: map!.refs };
  // Holdings and accounts, alone or in lists, through this share's own map (live test: "Holdings 18 and 9"); the
  // other labels (proposed investments, managers, strategies) as before.
  const references = referenceMap(pairs.labels);
  const labels = pairs.labels.filter(([l]) => !isReferenceLabel(l)).map(([l, real]) => [new RegExp(`(?<![\\w])${escape(l)}(?!\\d)`, "g"), real] as const);
  let unmatched = 0;
  const ambiguous = new Set<string>();
  const text = (s: string, readable: boolean) => {
    const t = translateReferences(s, references);
    if (readable) t.ambiguous.forEach((a) => ambiguous.add(a));
    let out = t.text;
    for (const [re, real] of labels) out = out.replace(re, real);
    return out.split(SHARED_ALTERNATIVE_NAME).join(map!.alternativeName);
  };
  // What the advisor reads (the answer, the decision and the drafts) is where an ambiguous reference is reported; the
  // tool trace and evidence are translated the same way but aren't shown as prose.
  const walk = (v: unknown, readable: boolean): unknown => {
    if (typeof v === "string") {
      if (MASKED.test(v)) {
        if (ids[v]) return ids[v];
        // PR 6c-3: an approved-list entry removed since the share names nothing here, so it stays as written; that purchase
        // then has no list entry to take as its review and waits for the advisor's (withApprovedEntry), instead of the
        // whole result being refused.
        if (v.startsWith("appr_")) return v;
        unmatched += 1;
        return v;
      }
      return text(v, readable);
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, readable));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "shareSalt" ? x : walk(x, readable && !NOT_PROSE.has(k))]));
    return v;
  };
  const out = walk(result, true) as CopilotResult;
  // Advisor UX phase 1: what Claude's question names ("Account 1", "Holdings 1–4"), read from its own words before
  // translation, so the answer card can show those rows. Ranges are read here only; the text keeps them as written.
  // Codex's review of 54743d3 (finding 1): resolved by the share's own labels; a reference that can't be resolved
  // completely ("Holdings 2 and 99" when there was no Holding 99) is kept as unresolved, and the card withholds every
  // edit and names it. Nothing is dropped silently. The facts Claude had when it asked are kept for the answer check.
  const asked = result.allocation?.question?.text;
  if (asked && out.allocation?.question) {
    const about: QuestionAbout = { accountIds: [], holdingIds: [] };
    const unresolved: UnresolvedReference[] = [];
    const words = wordsOf(asked);
    const spans: NamedSpan[] = [];
    for (const r of questionReferenceSpans(asked)) {
      if (!r.clear) {
        unresolved.push({ written: r.written, missing: [] });
        continue;
      }
      const labelsOf = r.numbers.map((n) => `${r.family} ${n}`);
      const missing = labelsOf.filter((l) => !pairs.refs[l]);
      if (missing.length) {
        unresolved.push({ written: r.written, missing });
        continue;
      }
      const list = r.family === "Account" ? about.accountIds : about.holdingIds;
      for (const l of labelsOf) if (!list.includes(pairs.refs[l])) list.push(pairs.refs[l]);
      const covered = words.map((w, i) => [w, i] as const).filter(([w]) => w.start >= r.at && w.end <= r.end).map(([, i]) => i);
      if (covered.length) spans.push({ kind: r.family === "Account" ? "account" : "investment", from: covered[0], to: covered[covered.length - 1], ids: labelsOf.map((l) => pairs.refs[l]) });
    }
    // Codex's re-reviews of 63e6c4f and 17ea818: the accounts written with a holding are checked as a whole against the
    // original share. Every holding must have been shared in one of those accounts, and every one of those accounts must
    // hold one of them: "Holding 1 in Account 1 and Account 2" and "Holding 1 in both accounts", with Holding 1 shared
    // only in Account 1, are clarified rather than shown. "Both" and "all" mean the share's own accounts.
    // A list sharing one qualifier ("Holding 4 and Holding 9 in both accounts") is checked as a whole, like one phrase
    // ("Holdings 4 and 9 in both accounts").
    const sharedIn = sharedAccounts(index, ids, ws, pairs.refs);
    const lists = new Map<number, { from: number; q: Qualifier; ids: string[] }>();
    for (const [s, q] of qualifiersOf(words, spans)) {
      const l = lists.get(q.to) ?? { from: q.from, q, ids: [] };
      lists.set(q.to, { ...l, from: Math.min(l.from, q.from), ids: [...l.ids, ...s.ids] });
    }
    for (const [to, { from, q, ids: listed }] of lists) {
      const held = new Set(listed.map((id) => sharedIn.holding.get(id) ?? ""));
      const named = "accounts" in q ? q.accounts : q.every === "both" && sharedIn.accounts.length !== 2 ? [] : sharedIn.accounts;
      if (named.length > 0 && [...held].every((a) => named.includes(a)) && named.every((a) => held.has(a))) continue;
      unresolved.push({ written: asked.slice(words[from].start, words[to].end), missing: [], reason: "not_in_account" });
    }
    if (unresolved.length) about.unresolved = unresolved;
    about.factsWhenAsked = index ? sharedFacts(index, ids) : factsOf(ws);
    out.allocation = { ...out.allocation, question: { ...out.allocation.question, about } };
  }
  if (ambiguous.size > 0) out.unresolvedReferences = [...ambiguous];
  if (unmatched > 0) return { ok: false, error: "This proposal refers to accounts, holdings or actions that are no longer in this engagement, so it can't be matched. Share the engagement again." };
  const ccy = ws.client.proposalOutputCurrency || "USD";
  out.drafts = out.drafts.map((d) => {
    const s = d.allocationStrategy;
    if (!s) return d;
    const scope = s.basis.scopeAccountIds ?? [];
    return {
      ...d,
      allocationStrategy: {
        ...s,
        basis: {
          ...s.basis,
          inputRevision: out.context.inputRevision,
          material: materialBasis({ client: ws.client, accounts: ws.accounts, holdings: ws.holdings, fxRates: ws.fxRates, reportingCurrency: s.basis.reportingCurrency || ccy }, scope, scope),
        },
      },
    };
  });
  return { ok: true, result: out };
}

/**
 * The share's labels in this workspace's terms (Codex's review of 54743d3, finding 1): each label the share gave, mapped
 * through its share-scoped ID to what it is here now. A label whose account, holding or action is gone maps to nothing.
 */
function indexLabels(index: ShareIndex, ids: Record<string, string>, ws: ConnectorSource): { labels: [string, string][]; refs: Record<string, string> } {
  const labels: [string, string][] = [];
  const refs: Record<string, string> = {};
  for (const a of index.accounts) {
    const real = ws.accounts.find((x) => x.id === ids[a.id]);
    if (!real) continue;
    refs[a.label] = real.id;
    if (real.name !== a.label) labels.push([a.label, real.name]);
  }
  for (const h of index.holdings) {
    const real = ws.holdings.find((x) => x.id === ids[h.id]);
    if (!real) continue;
    refs[h.label] = real.id;
    if (real.assetName !== h.label) labels.push([h.label, real.assetName]);
  }
  for (const d of index.destinations) {
    const dest = ws.recommendations.find((r) => r.id === ids[d.rec])?.destination;
    const real = d.part === "name" ? dest?.name : d.part === "manager" ? dest?.strategy?.manager : dest?.strategy?.name;
    if (real && real !== d.label) labels.push([d.label, real]);
  }
  // PR 6c-3: "Approved security N" is the entry that was shared as it, found here by its share-scoped ID.
  for (const a of index.approved ?? []) {
    const real = (ws.approvedEntries ?? []).find((e) => e.id === ids[a.id]);
    if (real && real.name !== a.label) labels.push([a.label, real.name]);
  }
  return { labels: labels.sort((a, b) => b[0].length - a[0].length), refs };
}

/**
 * The accounts as shared and the account each holding was shared in, by this workspace's IDs: from the share's own
 * index, or, for an index without the account (an older client), from the workspace now.
 */
function sharedAccounts(index: ShareIndex | null | undefined, ids: Record<string, string>, ws: ConnectorSource, refs: Record<string, string>): { accounts: string[]; holding: Map<string, string> } {
  const holding = new Map<string, string>();
  if (index && index.holdings.every((h) => h.account)) {
    for (const h of index.holdings) if (ids[h.id] && ids[h.account!]) holding.set(ids[h.id], ids[h.account!]);
    return { accounts: index.accounts.map((a) => ids[a.id]).filter(Boolean), holding };
  }
  for (const h of ws.holdings) holding.set(h.id, h.accountId);
  return { accounts: Object.entries(refs).filter(([l]) => l.startsWith("Account ")).map(([, id]) => id), holding };
}

/** The facts as shared, by this workspace's IDs (an answer is a displayed fact that differs from these). */
function sharedFacts(index: ShareIndex, ids: Record<string, string>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const x of [...index.accounts, ...index.holdings]) if (ids[x.id]) out[ids[x.id]] = x.fact;
  return out;
}
