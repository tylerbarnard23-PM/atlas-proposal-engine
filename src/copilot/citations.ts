import type { AllocationCitations, CitedRef } from "@/domain/types";
import type { Citable } from "./evidenceRegister";
import type { CopilotSnapshot } from "./snapshot";
import { citableFactsOf, CopilotContext } from "./tools";

// PR 5c (MCP_EVIDENCE.md R20): which facts Claude cited have changed since it saw them. The browser recomputes every
// ref's hash from the workspace (ID-free, R19), through the same register Claude's tools read; nothing is re-based.

export type CitationState = "current" | "changed" | "gone";

/** Every ref this workspace names now, with its hash and plain label (for a version: its frozen inputs). */
export function citableFacts(snapshot: CopilotSnapshot, now: Date): Map<string, Citable> {
  return citableFactsOf(new CopilotContext(snapshot, now));
}

// Holding and account refs name a place in the share (H1, A1), which moves when one before it is removed. A cited
// fact whose hash is found at another place of the same kind is the same fact, moved: it is current, named from there.
const PLACE = /^(holding\.H|account\.A)\d+/;
const shapeOf = (ref: string) => ref.replace(PLACE, "$1*");

/** The fact a citation names today: at its ref if unchanged, else where it moved; null if it changed or is gone. */
export function citedFact(cite: CitedRef, now: Map<string, Citable>): { ref: string; fact: Citable } | null {
  const here = now.get(cite.ref);
  if (here && here.hash === cite.hash) return { ref: cite.ref, fact: here };
  if (!PLACE.test(cite.ref)) return null;
  const shape = shapeOf(cite.ref);
  for (const [ref, fact] of now) if (fact.hash === cite.hash && PLACE.test(ref) && shapeOf(ref) === shape) return { ref, fact };
  return null;
}

/** Each cited ref: unchanged (or moved), changed since Claude saw it, or no longer named by the workspace. */
export function citationStatus(citations: AllocationCitations, now: Map<string, Citable>): Map<string, CitationState> {
  const out = new Map<string, CitationState>();
  const all = [...citations.basis, ...citations.groups.flatMap((g) => [...g.evidence, ...(g.objective ? [g.objective] : []), ...g.unresolved])];
  for (const c of all) out.set(c.ref, citedFact(c, now) ? "current" : now.has(c.ref) ? "changed" : "gone");
  return out;
}

/** What a changed holding or account fact is called: its place may now hold another one, so it isn't named. */
export function unnamedFact(ref: string): string | null {
  if (!PLACE.test(ref)) return null;
  const holding = ref.startsWith("holding.");
  if (ref.endsWith(".cost_basis")) return "the cost basis of a holding Claude cited";
  if (ref.endsWith(".class")) return "the classification of a holding Claude cited";
  if (ref.endsWith(".tax")) return "the tax treatment of an account Claude cited";
  return holding ? "a holding Claude cited" : "an account Claude cited";
}
