import type { AllocationCitations, CitedRef } from "@/domain/types";
import type { ShareSettings } from "./connectorInputs";
import type { Citable } from "./evidenceRegister";
import type { CopilotSnapshot } from "./snapshot";
import { citableFactsOf, CopilotContext } from "./tools";
import { formatTimestampDate } from "@/utils/formatting";

// PR 5c (MCP_EVIDENCE.md R20): which facts Claude cited have changed since it saw them. The browser recomputes every
// ref's hash from the workspace (ID-free, R19), through the same register Claude's tools read; nothing is re-based.

export type CitationState = "current" | "changed" | "gone";

/** Every ref this workspace names now, with its hash and plain label (for a version: its frozen inputs). */
export function citableFacts(snapshot: CopilotSnapshot, now: Date): Map<string, Citable> {
  return citableFactsOf(new CopilotContext(snapshot, now));
}

/** The facts as Claude can have seen them: one view per sharing mode, the engagement's own first. */
export type FactViews = Map<string, Citable> | readonly Map<string, Citable>[];
const views = (v: FactViews): readonly Map<string, Citable>[] => (v instanceof Map ? [v] : v);

/**
 * #162: a named holding's name (and its issuer's) is part of what Claude saw only under a security-specific share. A
 * connector decision was made through the engagement's recorded mode; an in-app one through a private view. Both are
 * read: the engagement's mode first, then private, so neither reads as changed merely for the mode it was made under.
 */
export function citableFactViews(snapshot: CopilotSnapshot, share: ShareSettings | undefined, now: Date): Map<string, Citable>[] {
  // The snapshot's schema carries a share's recorded mode (connectorInputs reads it); the browser's type leaves it out.
  const as = (mode: ShareSettings | undefined) => citableFacts({ ...snapshot, share: mode } as CopilotSnapshot, now);
  return share?.mode === "security_specific" && share.named.length > 0 ? [as(share), as(undefined)] : [as(share)];
}

// Holding, account and held-concentration refs name a place in the share (H1, A1), which moves when one before it is removed. A cited
// fact whose hash is found at another place of the same kind is the same fact, moved: it is current, named from there.
const PLACE = /^(holding\.H|account\.A|client\.concentrations\.H)\d+/;
const shapeOf = (ref: string) => ref.replace(PLACE, "$1*");

/** The fact a citation names today: at its ref if unchanged, else where it moved; null if it changed or is gone. */
export function citedFact(cite: CitedRef, facts: FactViews): { ref: string; fact: Citable } | null {
  for (const now of views(facts)) {
    const here = now.get(cite.ref);
    if (here && here.hash === cite.hash) return { ref: cite.ref, fact: here };
  }
  if (!PLACE.test(cite.ref)) return null;
  const shape = shapeOf(cite.ref);
  for (const now of views(facts)) for (const [ref, fact] of now) if (fact.hash === cite.hash && PLACE.test(ref) && shapeOf(ref) === shape) return { ref, fact };
  return null;
}

/** Each cited ref: unchanged (or moved), changed since Claude saw it, or no longer named by the workspace. */
export function citationStatus(citations: AllocationCitations, facts: FactViews): Map<string, CitationState> {
  const now = views(facts)[0];
  const out = new Map<string, CitationState>();
  const all = [...citations.basis, ...citations.groups.flatMap((g) => [...g.evidence, ...(g.objective ? [g.objective] : []), ...g.unresolved])];
  for (const c of all) out.set(c.ref, citedFact(c, facts) ? "current" : now.has(c.ref) ? "changed" : "gone");
  return out;
}

/**
 * Final polish P2: what Claude flagged as still open, against the working proposal now. A fact unchanged since Claude
 * saw it is still open; one the advisor has since changed or removed is updated in the working proposal (whether the
 * change settles it is the advisor's call; the draft itself is never rewritten).
 */
export function splitOpen(unresolved: readonly CitedRef[], status: ReadonlyMap<string, CitationState>): { open: CitedRef[]; updated: CitedRef[] } {
  const open: CitedRef[] = [];
  const updated: CitedRef[] = [];
  for (const c of unresolved) ((status.get(c.ref) ?? "current") === "current" ? open : updated).push(c);
  return { open, updated };
}

/** A current fact about an account or holding, named by the record it is about (Claude saw a place, never a name). */
export function subjectName(f: Citable, s: { holdings: { id: string; assetName: string }[]; accounts: { id: string; name: string }[] }): string | null {
  if (!f.subject) return null;
  const tail = f.label.includes(":") ? f.label.slice(f.label.indexOf(":")) : "";
  if (f.subject.kind === "account") {
    const acc = s.accounts.find((x) => x.id === f.subject!.id);
    return acc ? `${acc.name}${tail}` : null;
  }
  const h = s.holdings.find((x) => x.id === f.subject!.id);
  return h ? `${h.assetName}${tail}` : null;
}

/** What a changed holding or account fact is called: its place may now hold another one, so it isn't named. */
export function unnamedFact(ref: string): string | null {
  if (!PLACE.test(ref)) return null;
  if (ref.startsWith("client.concentrations.")) return "a concentration answer Claude cited";
  const holding = ref.startsWith("holding.");
  if (ref.endsWith(".cost_basis")) return "the cost basis of a holding Claude cited";
  if (ref.endsWith(".class")) return "the classification of a holding Claude cited";
  if (ref.endsWith(".tax")) return "the tax treatment of an account Claude cited";
  return holding ? "a holding Claude cited" : "an account Claude cited";
}

// Found in the Okafor run (docs/roadmap/OKAFOR_ACCEPTANCE.md): the risk records are the advisor's own reviewed answers.
const RISK_QUESTION: Record<string, string> = { willingness: "lossWillingness", capacity: "lossAbility", overall: "riskAssessment", external: "externalProfiles" };
const camel = (snake: string) => snake.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

/**
 * "Show evidence": where a cited discovery-side fact comes from, in words, or null when nothing can be said. Holdings
 * and accounts are named by the caller. Only what Stratovell computes is called a calculation; an assessment never is.
 */
export function citedSource(ref: string, answers: Partial<Record<string, { review?: { reviewedAt?: string } }>> | undefined): string | null {
  const [kind, part] = ref.split(".");
  const question = kind === "client" ? camel(part ?? "") : kind === "risk" ? RISK_QUESTION[part ?? ""] : undefined;
  if (question) {
    const at = answers?.[question]?.review?.reviewedAt;
    return at ? `you reviewed it on ${formatTimestampDate(at)}` : null;
  }
  switch (kind) {
    case "exposure":
      return "calculated by Stratovell from the recorded holdings";
    case "capacity":
      return "calculated by Stratovell from your recorded answers and the holdings in scope";
    case "restriction":
      return "a restriction you recorded";
    case "gap":
      return "an open item in your recorded answers";
    case "conflict":
      return "found by Stratovell in your recorded answers";
    default:
      return null;
  }
}
