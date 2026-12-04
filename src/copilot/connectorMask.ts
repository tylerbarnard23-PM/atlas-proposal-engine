import type { AgentContext } from "./context";
import type { CopilotResult } from "./agent";
import { MASK_PREFIXES, SHARED_ALTERNATIVE_NAME, connectorShare, maskId, type ConnectorSource } from "./connectorInputs";
import { materialBasis } from "@/engines/allocationBasis";
import { isReferenceLabel, referenceMap, referencedLabels, translateReferences } from "./shareReferences";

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
 */
export function unmaskShareResult(result: CopilotResult, engagement: ShareEngagement, ws: ConnectorSource): { ok: true; result: CopilotResult } | { ok: false; error: string } {
  if (!engagement.shareSalt) return { ok: true, result };
  const { map } = connectorShare(ws, { salt: engagement.shareSalt });
  const ids = map!.ids;
  // Holdings and accounts, alone or in lists, through this share's own map (live test: "Holdings 18 and 9"); the
  // other labels (proposed investments, managers, strategies) as before.
  const references = referenceMap(map!.labels);
  const labels = map!.labels.filter(([l]) => !isReferenceLabel(l)).map(([l, real]) => [new RegExp(`(?<![\\w])${escape(l)}(?!\\d)`, "g"), real] as const);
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
  const asked = result.allocation?.question?.text;
  if (asked && out.allocation?.question) {
    const named = referencedLabels(asked);
    const ref = (family: string) => (n: number) => map!.refs[`${family} ${n}`];
    out.allocation = {
      ...out.allocation,
      question: {
        ...out.allocation.question,
        about: {
          accountIds: named.Account.map(ref("Account")).filter((x): x is string => !!x),
          holdingIds: named.Holding.map(ref("Holding")).filter((x): x is string => !!x),
        },
      },
    };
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
