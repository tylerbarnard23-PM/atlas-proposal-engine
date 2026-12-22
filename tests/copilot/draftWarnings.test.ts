import { describe, expect, it } from "vitest";
import { splitOpen } from "@/copilot/citations";
import type { CitedRef } from "@/domain/types";

// Final polish P2: on Claude's returned draft, what Claude flagged as still open is split in two: what is still open
// in the workspace, and what the advisor has since changed in the working proposal (the draft itself is unchanged).

const cite = (ref: string): CitedRef => ({ ref, hash: `h-${ref}` }) as CitedRef;

describe("Claude's open items against the working proposal", () => {
  it("unchanged facts stay open in Claude's draft; changed or removed ones are updated in the working proposal", () => {
    const status = new Map([
      ["A1.funding", "current"],
      ["A2.H3.costBasis", "changed"],
      ["A1.taxTreatment", "gone"],
    ] as const);
    const out = splitOpen([cite("A1.funding"), cite("A2.H3.costBasis"), cite("A1.taxTreatment")], status);
    expect(out.open.map((c) => c.ref)).toEqual(["A1.funding"]);
    expect(out.updated.map((c) => c.ref)).toEqual(["A2.H3.costBasis", "A1.taxTreatment"]);
  });

  it("a fact with no recorded status counts as still open", () => {
    expect(splitOpen([cite("A1.funding")], new Map()).open).toHaveLength(1);
  });

  it("the draft card labels the two apart", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync("src/components/copilot/AllocationProposal.tsx", "utf8");
    expect(src).toMatch(/Still open in Claude(&apos;|')s draft/);
    expect(src).toMatch(/Updated in your working proposal since the draft/);
  });
});
