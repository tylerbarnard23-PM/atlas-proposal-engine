import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import { ADDRESS_FIELD_ID, addressCopyText, openClaudeConnectors } from "@/components/connector/ClaudeConnection";
import { copyText, CLAUDE_CONNECTORS_URL } from "@/components/connector/useConnector";
import { shareResponseIgnored } from "@/components/connector/shareState";
import { weightsText } from "@/utils/formatting";
import { strategyRecordProblems } from "@/engines/allocationBasis";
import { ASSET_CLASS_LABELS } from "@/domain/assetTaxonomy";

// #123: fixes from the owner's live Claude web test of 663a60d (3 Dec 2026, fictional Blackwell sample), and Codex's
// re-review of 663a60d. Synthetic data only.

const ADDRESS = "https://stratovell.example/api/mcp";
const g = globalThis as Record<string, unknown>;
const saved = { navigator: g.navigator, document: g.document, window: g.window };
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete g[k];
    else Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }
  vi.restoreAllMocks();
});
const setGlobal = (k: string, v: unknown) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });

/** Chrome's rule, as the live test met it: a clipboard write is refused once another tab has taken focus. */
function chromeLike() {
  const order: string[] = [];
  let focused = true;
  const copy = vi.fn(async (t: string) => {
    order.push(`copy:${focused ? "focused" : "blurred"}`);
    return focused && t === ADDRESS;
  });
  const tab = { opener: {} as unknown };
  const open = vi.fn((url: string) => {
    order.push(`open:${url}`);
    focused = false;
    return tab as unknown as Window;
  });
  return { order, copy, open, tab };
}

describe("Copy the address and open Claude (live test: the address wasn't copied in Chrome)", () => {
  it("copies while this page still has focus, then opens Claude's Connectors page and cuts the link back", async () => {
    const c = chromeLike();
    const r = await openClaudeConnectors(ADDRESS, { copy: c.copy, open: c.open });
    expect(r).toEqual({ copy: "copied", opened: true });
    expect(c.order).toEqual(["copy:focused", `open:${CLAUDE_CONNECTORS_URL}`]);
    expect(c.tab.opener).toBeNull();
  });

  it("the old order (open first) fails under the same rule: this is the failure the live test found", async () => {
    const c = chromeLike();
    c.open(CLAUDE_CONNECTORS_URL);
    expect(await c.copy(ADDRESS)).toBe(false);
    expect(c.order[1]).toBe("copy:blurred");
  });

  it("when copying isn't allowed, the address is selected in its field for Ctrl+C and the message says so", async () => {
    const field = { focus: vi.fn(), select: vi.fn() };
    setGlobal("document", { getElementById: (id: string) => (id === ADDRESS_FIELD_ID ? field : null) });
    const r = await openClaudeConnectors(ADDRESS, { copy: async () => false, open: () => ({}) as Window });
    expect(r).toEqual({ copy: "failed", opened: true });
    expect(field.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(field.select).toHaveBeenCalled();
    expect(addressCopyText("failed")).toMatch(/selected in the box below: press Ctrl\+C \(Cmd\+C on a Mac\)/);
  });

  it("when the browser blocks the new tab, it says so and offers a plain link", async () => {
    const r = await openClaudeConnectors(ADDRESS, { copy: async () => true, open: () => null });
    expect(r).toEqual({ copy: "copied", opened: false });
    expect(addressCopyText("copied", false)).toMatch(/blocked the new tab: use Open Claude's Connectors page below/);
    const ui = fs.readFileSync("src/components/connector/ClaudeConnection.tsx", "utf8");
    expect(ui).toMatch(/\{!tabOpened && \(\s*<a href=\{CLAUDE_CONNECTORS_URL\} target="_blank" rel="noopener"/);
    expect(ui).toMatch(/id=\{ADDRESS_FIELD_ID\}\s*readOnly/);
    expect(fs.readFileSync("src/components/copilot/ProposalStart.tsx", "utf8")).toMatch(/\{!tabOpened && \(\s*<a href=\{CLAUDE_CONNECTORS_URL\}/);
  });

  it("copyText falls back to the older copy command when the Clipboard API refuses, and reports a refusal of both", async () => {
    const area = { value: "", style: {} as Record<string, string>, setAttribute: vi.fn(), select: vi.fn(), remove: vi.fn() };
    let copied = "";
    const exec = vi.fn(() => {
      copied = area.value;
      return true;
    });
    const before = { focus: vi.fn() };
    setGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("Document is not focused.")) } });
    setGlobal("document", { activeElement: before, createElement: () => area, body: { appendChild: vi.fn() }, execCommand: exec });
    expect(await copyText(ADDRESS)).toBe(true);
    expect(exec).toHaveBeenCalledWith("copy");
    expect(copied).toBe(ADDRESS);
    expect(area.remove).toHaveBeenCalled();
    expect(before.focus).toHaveBeenCalled();
    exec.mockReturnValue(false);
    expect(await copyText(ADDRESS)).toBe(false);
  });
});

describe("Codex's re-review of 663a60d: a refresh that finishes after Stop sharing", () => {
  it("is ignored for a share stopped or discarded here, or once the page has moved on", () => {
    const none = new Set<string>();
    expect(shareResponseIgnored("grant_a", { live: true, stopped: none, discarded: none })).toBe(false);
    expect(shareResponseIgnored("grant_a", { live: true, stopped: new Set(["grant_a"]), discarded: none })).toBe(true);
    expect(shareResponseIgnored("grant_a", { live: true, stopped: new Set(["grant_b"]), discarded: none })).toBe(false);
    expect(shareResponseIgnored("grant_a", { live: true, stopped: none, discarded: new Set(["grant_a"]) })).toBe(true);
    expect(shareResponseIgnored("grant_a", { live: false, stopped: none, discarded: none })).toBe(true);
  });

  it("is checked when the lookup answers, on both its success and its error path, against the shares stopped by then", () => {
    const src = fs.readFileSync("src/components/copilot/CopilotWorkspace.tsx", "utf8");
    const look = src.slice(src.indexOf("const look = () => {"), src.indexOf('window.addEventListener("focus", look);'));
    // Task 6: openShare never rejects; a failed or thrown lookup comes back as a ShareLookup on the same path, so the
    // one check (plus the newer-lookup guard) covers success and error alike.
    expect(look).toMatch(/\.then\(\(lookup\) => \{\s*if \(ignored\(\) \|\| seq < lookups\.current\.applied\) return;/);
    expect(look).not.toMatch(/\.catch\(/);
    expect(look).not.toMatch(/if \(!live\) return;/);
    // Read when the answer arrives (the refs), not a copy taken when the lookup started.
    expect(src).toMatch(/const ignored = \(\) => shareResponseIgnored\(shareId, \{ live, stopped: stoppedShares\.current, discarded: discardedShares\.current \}\);/);
  });
});

describe("a returned review link opens on the draft (live test: it landed on a Review proposal button)", () => {
  it("moves to the draft only when a share's draft is first shown; adding and approving stay explicit", () => {
    const src = fs.readFileSync("src/components/copilot/CopilotWorkspace.tsx", "utf8");
    const look = src.slice(src.indexOf("const look = () => {"), src.indexOf('window.addEventListener("focus", look);'));
    const afterShow = look.slice(look.indexOf('if (step !== "show") return;'));
    // Task 7: only from a review link; a response the Proposal screen opens by itself shows without moving the page.
    expect(afterShow).toMatch(/if \(!updateParam && jump\) setJumpToDraft\(true\);/);
    expect(look.slice(0, look.indexOf('if (step !== "show") return;'))).not.toMatch(/setJumpToDraft/);
    // Nothing is added or approved by opening the link.
    expect(look).not.toMatch(/addSelected|onAdd|approve/i);
    expect(src).toMatch(/const target = document\.getElementById\("allocation-review"\);\s*if \(!target\) return;\s*target\.scrollIntoView\(\{ block: "start" \}\);\s*target\.focus\(\{ preventScroll: true \}\);/);
    expect(src).toMatch(/<div id="allocation-review" tabIndex=\{-1\}/);
  });
});

describe("allocation percentages are shown rounded; stored weights keep full precision (live test)", () => {
  const label = (c: keyof typeof ASSET_CLASS_LABELS) => ASSET_CLASS_LABELS[c];
  it("shows one decimal per class", () => {
    const stored = [
      { assetClass: "equity" as const, pct: 28.018392997732865 },
      { assetClass: "fixed_income" as const, pct: 7.7347581847433 },
      { assetClass: "cash" as const, pct: 1.4448750782312645 },
    ];
    expect(weightsText(stored, label)).toBe(`${label("equity")} 28.0% · ${label("fixed_income")} 7.7% · ${label("cash")} 1.4%`);
    expect(stored[0].pct).toBe(28.018392997732865); // display never rewrites the record
  });

  it("every display of a strategy's weights rounds: Recommendations, the alternative considered, and a hold's mismatch", () => {
    const recs = fs.readFileSync("src/app/recommendations/page.tsx", "utf8");
    expect(recs).toMatch(/weightsText\(r\.allocationStrategy\.proposedWeights,/);
    expect(recs).toMatch(/\(when proposed: \{weightsText\(r\.allocationStrategy\.currentWeights,/);
    expect(recs).not.toMatch(/\$\{w\.pct\}%/);
    expect(fs.readFileSync("src/components/copilot/AllocationProposal.tsx", "utf8")).not.toMatch(/\$\{w\.pct\}%/);
    const problems = strategyRecordProblems({
      outcome: "maintain",
      proposedWeights: [{ assetClass: "equity", pct: 60 }, { assetClass: "cash", pct: 40 }],
      currentWeights: [{ assetClass: "equity", pct: 59.876543210987 }, { assetClass: "cash", pct: 40.123456789013 }],
      basis: { material: true } as never,
    });
    expect(problems.join(" ")).toMatch(/weight \(60%\) differs from the 59\.88% when proposed/);
  });
});
