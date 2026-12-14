import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { LEGACY_ROUTES, stageHref } from "@/lib/legacyRoutes";
import { copilotToolsFor } from "@/copilot/tools";
import { MAX_DECISION_LEGS, MAX_GROUPS, MAX_LEGS_PER_GROUP, MAX_ONE_OFF_DRAFTS } from "@/engines/allocationProposal";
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
  // PR 6a (intended): 12 groups, 6 legs per group, 40 legs; one-off drafts counted apart (was 5 records in all).
  it("propose_allocation: groups, legs per group and legs in total; a sale-and-purchase group uses 2", () => {
    const d = desc("propose_allocation");
    expect(d).toContain(`at most ${MAX_GROUPS} groups, ${MAX_LEGS_PER_GROUP} trade legs per group and ${MAX_DECISION_LEGS} trade legs in total`);
    expect(d).toMatch(/a group with a sale and a purchase uses 2/);
    expect(d).not.toMatch(/up to 4 funded implementation options/);
  });

  it("draft_recommendation: its own per-request limit, apart from an allocation decision's records", () => {
    expect(desc("draft_recommendation")).toContain(`At most ${MAX_ONE_OFF_DRAFTS} one-off drafts per request (an allocation decision's records are counted apart)`);
  });

  it("the allocation task says the same", () => {
    expect(ALLOCATION_TASK_TEXT).not.toMatch(/up to four funded implementation groups/);
    expect(ALLOCATION_TASK_TEXT).toContain(`${MAX_DECISION_LEGS} trade legs in total`);
  });
});

describe("screen review (Task 9): one vocabulary, no contradicting notice", () => {
  it("counts read as words: no \"holding(s)\", \"account(s)\" or \"flag(s)\" in what the advisor sees", () => {
    // Screens only: the PDF's prose is the client document, pinned by its baselines, and reviewed on its own.
    const hits = ["src/app", "src/components"].flatMap((d) => filesUnder(path.join(ROOT, d))).flatMap((f) =>
      fs.readFileSync(f, "utf8").split(/\r?\n/).flatMap((line, i) => (/^\s*(\/\/|\*)/.test(line) || !/\b(holding|account|flag)\(s\)/.test(line) ? [] : [`${path.relative(ROOT, f)}:${i + 1}`])),
    );
    expect(hits).toEqual([]);
  });
  it("no screen sends the advisor to Recommendations or Review, pages that are now steps of Proposal and Deliver", () => {
    const found: string[] = [];
    for (const file of filesUnder(path.join(ROOT, "src"))) {
      const rel = path.relative(ROOT, file).split(path.sep).join("/");
      fs.readFileSync(file, "utf8").split("\n").forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        if (/\bon Recommendations\b|Review on Recommendations|\bOn Review, /.test(line)) found.push(`${rel}:${i + 1}`);
      });
    }
    expect(found).toEqual([]);
  });

  it("no screen offers its own version step beside the one next action (it said Approve a version while work waited)", () => {
    const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8");
    // The readiness panel states the checks; the next-step bar above every engagement screen carries the action.
    expect(read("src/components/proposal/ReadinessPanel.tsx")).not.toMatch(/Approve a version/);
    expect(read("src/app/pdf-preview/page.tsx")).not.toMatch(/Approve a version and issue|readyAction=/);
    // Home had two Open proposal buttons (the next-step bar's and the header's); the status chip already links there.
    expect(read("src/app/dashboard/page.tsx")).not.toMatch(/>Open proposal</);
    expect(read("src/app/pdf-preview/page.tsx")).not.toMatch(/on Review &amp; present/);
  });

  it("buttons and titles use the stage and section names the navigation shows", () => {
    const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8");
    // Stratovell AI is now the Proposal screen; a button that goes there says so.
    expect(read("src/app/client-objectives/page.tsx")).not.toMatch(/Continue to Stratovell AI/);
    expect(read("src/app/onboarding/goals/page.tsx")).not.toMatch(/Opens Stratovell AI/);
    expect(read("src/components/layout/SampleBanner.tsx")).not.toMatch(/\["Stratovell AI",/);
    // Each section's title is its tab's name.
    expect(read("src/app/import-center/page.tsx")).toMatch(/title="Statements"/);
    expect(read("src/app/statement-workbench/page.tsx")).toMatch(/title="Statement check"/);
    expect(read("src/app/pdf-preview/page.tsx")).toMatch(/title="PDF"/);
  });

  it("a returned draft already in the workspace is never called out of date with 'can't be added'", async () => {
    const { staleShareNotice } = await import("@/copilot/request");
    const drafts = [{ id: "r1" }, { id: "r2" }];
    // Added on an earlier visit: the records are in the workspace, so the notice stays quiet (the card says it was added).
    expect(staleShareNotice(drafts, new Set(["r1"]), true, new Set())).toBe(false);
    // Added in this visit.
    expect(staleShareNotice(drafts, new Set(), true, new Set(["r2"]))).toBe(false);
    // Not added and the workspace changed since it was shared: the notice asks for the update.
    expect(staleShareNotice(drafts, new Set(["other"]), true, new Set())).toBe(true);
    expect(staleShareNotice(drafts, new Set(), false, new Set())).toBe(false);
  });
});
