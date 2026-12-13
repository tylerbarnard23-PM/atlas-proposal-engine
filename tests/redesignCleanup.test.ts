import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { LEGACY_ROUTES, stageHref } from "@/lib/legacyRoutes";
import { MAX_DRAFTS_PER_RUN, copilotToolsFor } from "@/copilot/tools";
import { ALLOCATION_TASK_TEXT } from "@/copilot/agent";
import { joinsOpenDraft } from "@/engines/allocationDesk";
import { proposalStep } from "@/components/copilot/proposalStep";
import * as step from "@/components/copilot/proposalStep";

// Task 9 (docs/roadmap/REDESIGN_CLEANUP.md): the redesign cleanup. Each block failed before its change.

const ROOT = path.resolve(__dirname, "..");
function filesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? filesUnder(p) : /\.(ts|tsx)$/.test(e.name) ? [p] : [];
  });
}

describe("internal links open the four stages directly", () => {
  // The link Claude conversations already hold keeps its address; the redirect serves it.
  const EXTERNAL = new Set(["src/server/connector/connector.ts"]);
  const legacy = Object.keys(LEGACY_ROUTES).concat("/insights").map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(?:["'\`]|next=)(${legacy.join("|")})(?=["'\`?#/&$]|$)`, "g");

  it("no file in src names a replaced address, except the map itself and the review link given to Claude", () => {
    const found: string[] = [];
    for (const file of filesUnder(path.join(ROOT, "src"))) {
      const rel = path.relative(ROOT, file).split(path.sep).join("/");
      if (rel === "src/lib/legacyRoutes.ts" || EXTERNAL.has(rel)) continue;
      const text = fs.readFileSync(file, "utf8");
      for (const m of text.matchAll(pattern)) found.push(`${rel}: ${m[1]}`);
    }
    expect(found).toEqual([]);
  });

  it("the review link given to Claude, old bookmarks and /insights still arrive, with their query and anchor", () => {
    expect(stageHref("/copilot?share=g1")).toBe("/engagement/proposal?share=g1");
    expect(stageHref("/review#versions")).toBe("/engagement/deliver/review#versions");
    expect(stageHref("/insights")).toBe("/engagement/proposal?view=checks");
  });
});

describe("redundant pages and duplicated logic are gone", () => {
  it("the unreachable /copilot and /insights page files are removed", () => {
    expect(fs.existsSync(path.join(ROOT, "src/app/copilot/page.tsx"))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, "src/app/insights/page.tsx"))).toBe(false);
  });

  it("the work facts have one derivation (workFactsOf), not a second one beside it", () => {
    expect("aiWorkFacts" in step).toBe(false);
  });
});

describe("a recommendation written on the Proposal screen joins the working proposal", () => {
  const alternatives = [{ id: "alt2", name: "Option B", memberIds: ["r9"] }];
  const recs = [{ id: "r1" }, { id: "r9" }];
  it("a new record joins the open draft; an existing record or another alternative's keeps its membership", () => {
    expect(joinsOpenDraft("r-new", recs as never, alternatives as never)).toBe(true);
    expect(joinsOpenDraft("r1", recs as never, alternatives as never)).toBe(false);
    expect(joinsOpenDraft("r9", [{ id: "r1" }] as never, alternatives as never)).toBe(false);
  });
});

describe("after a version is issued, an update can still be shared", () => {
  const issued = { pendingApproval: 0, pendingIds: [], toIssue: false, issued: true };
  const share = (changed: boolean) => ({ id: "g1", hasDraft: true, changed, expiresAt: "2099-01-01T00:00:00.000Z" });
  it("with unshared changes the share control leads; with none, Stop sharing", () => {
    expect(proposalStep(null, { connector: true, share: share(true), work: issued }).key).toBe("share");
    expect(proposalStep(null, { connector: true, share: share(false), work: issued }).key).toBe("stop_sharing");
  });
});

describe("Claude's tool descriptions state the limits the engine enforces", () => {
  const tools = [...copilotToolsFor("allocation_proposal"), ...copilotToolsFor(null)];
  const desc = (name: string) => tools.find((t) => t.name === name)?.description ?? "";
  const legs = MAX_DRAFTS_PER_RUN - 1;

  it("propose_allocation: at most 5 records, the strategy plus 4 trade legs in total; a sale-and-purchase group uses 2", () => {
    const d = desc("propose_allocation");
    expect(d).toContain(`at most ${MAX_DRAFTS_PER_RUN} records`);
    expect(d).toContain(`${legs} trade legs in total across all groups`);
    expect(d).toMatch(/a group with a sale and a purchase uses 2/);
    expect(d).not.toMatch(/up to 4 funded implementation options/);
  });

  it("draft_recommendation: the per-request limit counts an allocation decision's records", () => {
    expect(desc("draft_recommendation")).toContain(`At most ${MAX_DRAFTS_PER_RUN} records per request, counting the strategy and trade legs of an allocation decision`);
  });

  it("the allocation task says the same", () => {
    expect(ALLOCATION_TASK_TEXT).not.toMatch(/up to four funded implementation groups/);
    expect(ALLOCATION_TASK_TEXT).toContain(`${legs} trade legs in total`);
  });
});
