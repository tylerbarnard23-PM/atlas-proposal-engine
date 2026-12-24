import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import type { ApprovedSnapshot, Recommendation } from "@/domain/types";
import { load as loadFixture, scripted, store, textOf, approveAndShow } from "../support/allocationFixture";
import { AAPL, VTI, okafor } from "../support/okaforFixture";

// Release candidate, Phase 2 item 2 (docs/roadmap/RELEASE_CANDIDATE_UI_POLISH.md): a sentence holding a figure
// Stratovell couldn't match stays out of the client PDF until the advisor corrects the figure (removes it or changes its
// value) or deliberately confirms its source. Punctuation, spacing, case, separators, a currency symbol for its code,
// merging sentences and rewording around the same figure release nothing. The advisor record always keeps Claude's
// original sentence and says what happened to it. The fictional Okafor household through the real agent loop (a
// scripted stand-in for Claude), store, snapshot, template, backup and share paths.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));
vi.hoisted(() => {
  const data = new Map<string, string>();
  const s = {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
  (globalThis as { window?: unknown }).window = { localStorage: s, location: { search: "" } };
});

const NOW = new Date("2026-12-16T12:00:00Z");
const AGG = "h_okafor_agg";

beforeEach(() => {
  vi.resetModules();
  (globalThis as { window: { localStorage: Storage } }).window.localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

async function load() {
  return { ...(await loadFixture()), ...(await import("@/engines/snapshotRecord")) };
}
type L = Awaited<ReturnType<typeof load>>;
type Prepared = import("../support/allocationFixture").Prepared;

const READ = { tools: [{ name: "get_portfolio_overview", input: {} }, { name: "get_scope_overview", input: {} }, { name: "get_client_evidence", input: {} }] };
const HELD_STRATEGY = "The household also saves USD 12,345 a year in fees.";
const HELD_GROUP = "This keeps USD 9,999 more in bonds than the model needs.";
const SELL = "Sell USD 300,000 of Apple Inc. and buy USD 300,000 of the bond fund in the same account.";
const DECISION = {
  outcome: "propose_changes",
  headline: "Move part of the equity into bonds already held",
  rationale: `Moving part of the equity into the bond fund already held suits the reviewed brief. ${HELD_STRATEGY}`,
  client_basis: [{ ref: "client.objectives", supports: "Growing wealth over 15 years supports keeping most of the portfolio in equity." }],
  proposed_weights: [
    { asset_class: "equity", pct: 71 },
    { asset_class: "fixed_income", pct: 26 },
    { asset_class: "cash", pct: 3 },
  ],
  alternative: { summary: "Keep today's mix." },
  uncertainties: ["Tax treatment is not recorded for the account."],
  groups: [
    { title: "Apple into the bond fund", rationale: `${SELL} ${HELD_GROUP}`, legs: [{ holding_id: AAPL, change: "reduce", amount: 300_000 }, { holding_id: AGG, change: "increase", amount: 300_000 }], evidence: ["holding.H1"], objective: "client.objectives", assumptions: [] },
    { title: "Rebuild cash", rationale: "Trim the total market fund by USD 25,000 to rebuild cash.", legs: [{ holding_id: VTI, change: "reduce", amount: 25_000 }], evidence: ["holding.H4"], objective: "client.objectives", assumptions: [] },
  ],
};

async function run(m: L): Promise<Prepared> {
  const client = scripted(m, [() => READ, () => ({ tools: [{ name: "propose_allocation", input: DECISION }] }), () => ({ text: "Decision returned." })]);
  const { snapshotOf } = await import("../support/allocationFixture");
  const r = (await m.runAgent(snapshotOf(m) as never, "Prepare allocation proposal", { client: client as never, mode: "live", provider: "anthropic", now: NOW, task: "allocation_proposal" })) as Prepared;
  expect(r.allocation?.groups.length, JSON.stringify(r.allocation ?? r.answer)).toBe(2);
  return r;
}
const appleLegs = (r: Prepared) => r.drafts.filter((d) => r.allocation.groups[0].legIds.includes(d.id));
/** Claude's draft taken up, the Apple group's reason edited by `edit` (as the editor saves it: every leg), approved as version 1. */
async function issued(m: L, r: Prepared, edit?: (rationale: string) => string, after?: (recs: Recommendation[]) => void): Promise<ApprovedSnapshot> {
  expect(store(m).acceptAgentDrafts(r.drafts, r.context)).toMatchObject({ ok: true });
  if (edit) for (const l of appleLegs(r)) {
    const rec = store(m).recommendations.find((x) => x.id === l.id)!;
    store(m).upsertRecommendation({ ...rec, rationale: edit(rec.rationale) });
  }
  after?.(store(m).recommendations);
  approveAndShow(m, r.drafts.map((d) => d.id));
  const a = store(m).approveVersion("Fictional approval: version 1.");
  if (!a.ok) throw new Error(a.failing.join("; "));
  return a.snapshot;
}
const html = (m: L, s: ApprovedSnapshot, presentation: "issued" | "advisor_record") =>
  m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, m.snapshotTemplateProps(s, { variant: "final", presentation, issuedAt: NOW.toISOString(), timeZone: "UTC" }) as never));
const esc = (s: string) => s.replace(/[.$()*+?[\]^{}|\\]/g, "\\$&");

describe("a trivial edit doesn't release an unmatched figure into the client PDF", () => {
  const trivial: [string, (t: string) => string][] = [
    ["full stop to exclamation mark", (t) => t.replace(HELD_GROUP, HELD_GROUP.replace(/\.$/, "!"))],
    ["full stop removed", (t) => t.replace(HELD_GROUP, HELD_GROUP.replace(/\.$/, ""))],
    ["comma added", (t) => t.replace(HELD_GROUP, HELD_GROUP.replace("keeps", "keeps,"))],
    ["double space and line break", (t) => t.replace(HELD_GROUP, HELD_GROUP.replace("keeps ", "keeps  ").replace(" than", "\nthan"))],
    ["capitals", (t) => t.replace(HELD_GROUP, HELD_GROUP.toUpperCase())],
    ["thousands separator removed", (t) => t.replace("USD 9,999", "USD 9999")],
    ["currency symbol for its code", (t) => t.replace("USD 9,999", "$9,999")],
    // Codex review of #192: the shared parser reads only uppercase codes and no ungrouped bare integer.
    ["currency code lowercased", (t) => t.replace("USD 9,999", "usd 9,999")],
    ["currency code lowercased and separator removed", (t) => t.replace("USD 9,999", "usd 9999")],
    ["currency code in mixed case", (t) => t.replace("USD 9,999", "Usd 9,999")],
    ["currency code and separator removed", (t) => t.replace("USD 9,999", "9999")],
    ["merged into the sentence before", (t) => t.replace("account. This keeps", "account, this keeps")],
    ["reworded around the same figure", (t) => t.replace(HELD_GROUP, "The bond fund ends up USD 9,999 above what the model needs, as the fund statement of 30 Nov shows.")],
  ];
  for (const [name, edit] of trivial) {
    it(`${name}: still left out, still flagged, and the advisor record still says so`, async () => {
      const m = await load();
      okafor(m);
      const r = await run(m);
      const v1 = await issued(m, r, edit);
      const client = textOf(html(m, v1, "issued"));
      expect(client).not.toMatch(/9,?999/);
      const record = textOf(html(m, v1, "advisor_record"));
      expect(record).toMatch(new RegExp(`Not in the client proposal \\(a figure Stratovell couldn't match\\): ${esc(HELD_GROUP)}`));
      // Claude's original sentence is kept with the record, never rewritten.
      for (const rec of v1.inputs.recommendations.filter((x) => appleLegs(r).some((l) => l.id === x.id))) expect(rec.heldSentences).toEqual([HELD_GROUP]);
      const { HeldNote } = await import("@/components/recommendations/HeldNote");
      const lead = store(m).recommendations.find((x) => x.id === appleLegs(r)[0].id)!;
      expect(m.renderToStaticMarkup(React.createElement(HeldNote, { rec: lead, onEdit: () => {}, onConfirm: () => {} }))).toContain('data-testid="rec-held-sentences"');
    });
  }
});

describe("a meaningful correction or a deliberate confirmation releases it, and the record keeps Claude's original", () => {
  for (const [name, corrected] of [
    ["figure changed", "This keeps USD 5,000 more in bonds than the model needs."],
    ["figure removed", "This keeps a little more in bonds than the model needs."],
  ] as const) {
    it(`${name}: the client PDF prints the advisor's sentence; the record says Claude's was corrected`, async () => {
      const m = await load();
      okafor(m);
      const r = await run(m);
      const v1 = await issued(m, r, (t) => t.replace(HELD_GROUP, corrected));
      const client = textOf(html(m, v1, "issued"));
      expect(client).toContain(corrected);
      expect(client).not.toContain("USD 9,999");
      const record = textOf(html(m, v1, "advisor_record"));
      expect(record).toMatch(new RegExp(`Corrected by the advisor \\(Claude's original, with a figure Stratovell couldn't match\\): ${esc(HELD_GROUP)}`));
      expect(record).not.toMatch(new RegExp(`Not in the client proposal[^:]*: ${esc(HELD_GROUP)}`));
    });
  }

  it("confirming the source, for the whole group, prints the sentence and records the confirmation", async () => {
    const m = await load();
    okafor(m);
    const r = await run(m);
    const { confirmHeldEdits } = await import("@/engines/clientWording");
    const v1 = await issued(m, r, undefined, (recs) => {
      const lead = recs.find((x) => x.id === appleLegs(r)[0].id)!;
      const updates = confirmHeldEdits(lead, recs);
      expect(updates.map((u) => u.id).sort()).toEqual(appleLegs(r).map((l) => l.id).sort());
      for (const u of updates) store(m).upsertRecommendation(u);
    });
    const client = textOf(html(m, v1, "issued"));
    expect(client).toContain(HELD_GROUP);
    // The strategy's own invented figure wasn't confirmed: it stays out.
    expect(client).not.toContain("USD 12,345");
    const record = textOf(html(m, v1, "advisor_record"));
    expect(record).toMatch(new RegExp(`Source confirmed by the advisor \\(Claude's original, with a figure Stratovell couldn't match\\): ${esc(HELD_GROUP)}`));
    expect(record).toMatch(new RegExp(`Not in the client proposal \\(a figure Stratovell couldn't match\\): ${esc(HELD_STRATEGY)}`));
    for (const rec of v1.inputs.recommendations.filter((x) => appleLegs(r).some((l) => l.id === x.id))) {
      expect(rec.heldSentences).toEqual([HELD_GROUP]);
      expect(rec.confirmedFigures).toEqual(["USD 9,999"]);
    }
    const { HeldNote } = await import("@/components/recommendations/HeldNote");
    const lead = store(m).recommendations.find((x) => x.id === appleLegs(r)[0].id)!;
    expect(m.renderToStaticMarkup(React.createElement(HeldNote, { rec: lead, onEdit: () => {}, onConfirm: () => {} }))).toBe("");
  });

  it("the held note offers the confirmation beside Edit, and says what each does", async () => {
    const { HeldNote } = await import("@/components/recommendations/HeldNote");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const rec = { title: "Reduce Apple Inc.", rationale: `Sell some Apple. ${HELD_GROUP}`, heldSentences: [HELD_GROUP], heldFigures: ["USD 9,999"] } as unknown as Recommendation;
    const note = renderToStaticMarkup(React.createElement(HeldNote, { rec, onEdit: () => {}, onConfirm: () => {} }));
    expect(textOf(note)).toContain(`Not in the client proposal until corrected or confirmed: Stratovell can't match USD 9,999 in "${HELD_GROUP}"`);
    expect(note).toMatch(/<button[^>]*>Edit<\/button>/);
    expect(note).toMatch(/<button[^>]*data-testid="rec-held-confirm"[^>]*>Confirm source<\/button>/);
  });
});

describe("the hold's figures are stamped, kept and never shared", () => {
  it("each draft carries the unmatched figures of its held sentences; a backup keeps them and the confirmation", async () => {
    const m = await load();
    okafor(m);
    const r = await run(m);
    const strategy = r.drafts.find((d) => d.id === r.allocation.strategyDraftId)!;
    expect(strategy.heldFigures).toEqual(["USD 12,345"]);
    for (const l of appleLegs(r)) expect(l.heldFigures).toEqual(["USD 9,999"]);
    const { confirmHeldEdits } = await import("@/engines/clientWording");
    await issued(m, r, undefined, (recs) => {
      for (const u of confirmHeldEdits(recs.find((x) => x.id === appleLegs(r)[0].id)!, recs)) store(m).upsertRecommendation(u);
    });
    const { DISCLOSURE_LIBRARY } = await import("@/domain/disclosureLibrary");
    const ids = { disclosureIds: DISCLOSURE_LIBRARY.map((d) => d.id) };
    const exported = m.exportBackup(store(m) as never, NOW, ids);
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    const parsed = m.parseBackup((exported as { text: string }).text, ids);
    expect(parsed.ok, JSON.stringify(parsed)).toBe(true);
    const text = JSON.stringify((parsed as { backup: unknown }).backup);
    expect(text).toContain('"heldFigures":["USD 9,999"]');
    expect(text).toContain('"confirmedFigures":["USD 9,999"]');
    const { copilotRequest } = await import("@/copilot/request");
    const { connectorShare } = await import("@/copilot/connectorInputs");
    const { inputs } = connectorShare(copilotRequest(store(m), "").snapshot as never, { salt: "s".repeat(32) });
    expect(JSON.stringify(inputs)).not.toMatch(/heldFigures|confirmedFigures|heldSentences/);
  });

  it("a record saved before the figures were stamped reads them from its held sentences", async () => {
    const { clientProse, stillHeld } = await import("@/engines/clientWording");
    const rec = { heldSentences: [HELD_GROUP] };
    const text = `${SELL} ${HELD_GROUP.replace(/\.$/, "!")}`;
    expect(clientProse(text, rec)).toBe(SELL);
    expect(stillHeld([text], rec)).toEqual([HELD_GROUP]);
    expect(stillHeld([`${SELL} This keeps more in bonds than the model needs.`], rec)).toEqual([]);
  });

  it("an ungrouped held figure stays held when its currency code is lowercased (Codex review of #192)", async () => {
    const { clientProse, stillHeld, heldOutcomes } = await import("@/engines/clientWording");
    const rec = { heldSentences: ["This saves USD 9999 per year."], heldFigures: ["USD 9999"] };
    for (const edited of ["This saves usd 9999 per year.", "This saves Usd 9999 per year!", "This saves 9,999 per year."]) {
      expect(clientProse(edited, rec), edited).toBeNull();
      expect(stillHeld([edited], rec), edited).toEqual(["This saves USD 9999 per year."]);
      expect(heldOutcomes([edited], rec), edited).toEqual([{ sentence: "This saves USD 9999 per year.", outcome: "held" }]);
    }
    // A changed value is still a correction, and a decimal part is never read as a separate group.
    expect(heldOutcomes(["This saves usd 8500 per year."], rec)).toEqual([{ sentence: "This saves USD 9999 per year.", outcome: "corrected" }]);
    expect(stillHeld(["The fee falls by 0.9999 percent."], rec)).toEqual([]);
  });
});
