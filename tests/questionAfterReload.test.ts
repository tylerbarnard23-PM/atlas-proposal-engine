import { describe, expect, it } from "vitest";
import { earlierQuestion } from "@/components/connector/shareStatus";
import type { ShareEvent } from "@/server/connector/connector";

// Task 7: after an answer is shared, saving the update clears Claude's question on the server, so a reload can't show
// the card. The share's server timeline still records that Claude asked about update Q, and which updates followed.
// The card after a reload says only that: no question text, no answer, and never "answered" (a later update doesn't
// prove the question was answered).

const at = (m: number) => `2026-12-13T10:${String(m).padStart(2, "0")}:00.000Z`;
const ev = (kind: ShareEvent["kind"], revision: number, m: number, detail?: string): ShareEvent => ({ kind, revision, at: at(m), ...(kind === "decided" ? { verified: true } : {}), ...(detail ? { detail } : {}) });
const view = (p: { revision: number; timeline: ShareEvent[]; retrieved?: number | null; hasDraft?: boolean; decision?: { revision: number; kind?: "question" | "proposal" } | null }) => ({
  revision: p.revision,
  timeline: p.timeline,
  retrieved: p.retrieved ? { revision: p.retrieved, at: at(30) } : null,
  hasDraft: p.hasDraft ?? false,
  decision: p.decision ? { revision: p.decision.revision, at: at(20), verified: true, kind: p.decision.kind } : null,
});
const asked = [ev("shared", 1, 1), ev("retrieved", 1, 2), ev("decided", 1, 3, "question")];

describe("earlierQuestion", () => {
  it("Claude asked about update 1; update 2 is shared and not yet read", () => {
    const q = earlierQuestion(view({ revision: 2, timeline: [...asked, ev("updated", 2, 4)] }));
    expect(q).toEqual({
      asked: 1,
      current: 2,
      retrieved: false,
      headline: "Claude asked a question about update 1",
      detail: "You've shared update 2 since. Claude hasn't read it yet.",
      note: "Its wording isn't kept after saving. Your Claude conversation has it.",
    });
    const words = `${q!.headline} ${q!.detail} ${q!.note}`;
    expect(words).not.toMatch(/answered|Answer shared/i);
    expect(words.split(/\s+/).length).toBeLessThanOrEqual(30);
  });

  it("once Claude reads the later update, it says so", () => {
    const q = earlierQuestion(view({ revision: 2, retrieved: 2, timeline: [...asked, ev("updated", 2, 4), ev("retrieved", 2, 5)] }));
    expect(q?.retrieved).toBe(true);
    expect(q?.detail).toBe("You've shared update 2 since. Claude retrieved it.");
  });

  it("nothing when the question is for the current update: the live card shows it", () => {
    expect(earlierQuestion(view({ revision: 1, hasDraft: true, decision: { revision: 1, kind: "question" }, timeline: asked }))).toBeNull();
  });

  it("nothing once Claude has responded again, or when it never asked", () => {
    expect(earlierQuestion(view({ revision: 2, timeline: [...asked, ev("updated", 2, 4), ev("decided", 2, 6, "proposal")] }))).toBeNull();
    expect(earlierQuestion(view({ revision: 2, timeline: [ev("shared", 1, 1), ev("decided", 1, 3, "proposal"), ev("updated", 2, 4)] }))).toBeNull();
    expect(earlierQuestion(view({ revision: 1, timeline: [ev("shared", 1, 1)] }))).toBeNull();
  });

  it("a response recorded before types were kept isn't taken as a question", () => {
    expect(earlierQuestion(view({ revision: 2, timeline: [ev("shared", 1, 1), ev("decided", 1, 3), ev("updated", 2, 4)] }))).toBeNull();
  });

  it("uses the last question when Claude asked more than once", () => {
    const q = earlierQuestion(view({ revision: 3, timeline: [...asked, ev("updated", 2, 4), ev("decided", 2, 5, "question"), ev("updated", 3, 6)] }));
    expect(q).toMatchObject({ asked: 2, current: 3 });
  });
});
