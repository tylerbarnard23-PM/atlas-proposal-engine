import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { createHash } from "node:crypto";
import type { ApprovedSnapshot } from "@/domain/types";
import { load as loadFixture, scripted, store, textOf, approveAndShow, type M } from "../support/allocationFixture";
import { AAPL, NVDA, VTI, okafor } from "../support/okaforFixture";

// UI polish PR 3 (docs/roadmap/UI_POLISH_PR3_CLIENT_PDF_LANGUAGE.md; plan 8f, 8g wording; backlog 6 and 7): a version
// approved from this PR on freezes `clientWording`. Its client PDF prints no advisor- or AI-workflow wording, a trade
// group's rationale once, no "Funding: no cash moves." and the trades' funding apart from the planned withdrawal. The
// advisor record keeps Claude's words in full, and a version approved before this PR reprints byte for byte.
// The fictional Okafor household through the real agent loop (a scripted stand-in for Claude), store, snapshot,
// template and backup paths.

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
  // IDs come from Math.random: seeded, so the byte-for-byte hashes below are reproducible.
  let seed = 23;
  vi.spyOn(Math, "random").mockImplementation(() => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function load() {
  return { ...(await loadFixture()), ...(await import("@/engines/snapshotRecord")) };
}
type L = Awaited<ReturnType<typeof load>>;

const READ = { tools: [{ name: "get_portfolio_overview", input: {} }, { name: "get_scope_overview", input: {} }, { name: "get_client_evidence", input: {} }] };
const weights = [
  { asset_class: "equity", pct: 71 },
  { asset_class: "fixed_income", pct: 26 },
  { asset_class: "cash", pct: 3 },
];

// Claude's wording as it reached the client PDF in the 23 Dec genuine run: attribution labels, a revision clause, a
// sentence about Stratovell itself and evidence references, around the reasons the advisor approved.
const V1 = {
  outcome: "propose_changes",
  headline: "Move part of the equity into bonds already held",
  rationale: "Stratovell calculated: equity is 87.2% of the scope, fixed income 10.0% and cash 2.8%. Claude suggests: the reviewed brief (client.objectives, client.time_horizon@1a2b3c4d) supports moving part of the equity into bonds already held.",
  client_basis: [{ ref: "client.objectives", supports: "Growing wealth over 15 years supports keeping most of the portfolio in equity." }],
  proposed_weights: weights,
  alternative: { summary: "Keep today's mix." },
  uncertainties: ["Tax treatment is not recorded for the account."],
};
const V2 = {
  ...V1,
  headline: "Revised: reach a steadier mix without selling Microsoft",
  rationale:
    "Revised after the advisor shared update 2: the planned withdrawal is now recorded. Stratovell calculated: equity is 87.2% of the scope, fixed income 10.0% and cash 2.8%. Claude suggests: the reviewed brief (client.objectives, client.liquidity@9f8e7d6c) supports moving part of the equity into bonds already held. Stratovell's evaluator decides what the approved actions achieve.",
};
const G1_WHY = "Reduce Apple Inc., the largest position, and add to the bond fund in the same account.";
const G2_WHY = "Trim NVIDIA Corporation next, as in the version approved earlier.";
const G3_WHY = "Trim the total market fund to rebuild cash.";
const groups = [
  { title: "Apple into the bond fund", rationale: "Reduce Apple Inc., the largest position (holding.H1), and add to the bond fund in the same account.", legs: [{ holding_id: AAPL, change: "reduce", amount: 300_000 }, { holding_id: AGG, change: "increase", amount: 300_000 }], evidence: ["holding.H1"], objective: "client.objectives", assumptions: [] },
  { title: "NVIDIA into the bond fund", rationale: "Claude suggests: trim NVIDIA Corporation next, as in the version approved earlier. Stratovell's evaluator decides what this achieves.", legs: [{ holding_id: NVDA, change: "reduce", amount: 250_000 }, { holding_id: AGG, change: "increase", amount: 250_000 }], evidence: ["holding.H2"], objective: "client.objectives", assumptions: [] },
  // One trade on its own: the only kind whose entry prints its cash (a linked leg's effect is the group's).
  { title: "Rebuild cash", rationale: "Trim the total market fund (holding.H4) to rebuild cash.", legs: [{ holding_id: VTI, change: "reduce", amount: 25_000 }], evidence: ["holding.H4"], objective: "client.objectives", assumptions: [] },
];

/** Claude's decision through the real agent loop and tools, accepted, approved and shown in the client proposal. */
async function decide(m: L, decision: typeof V1) {
  const client = scripted(m, [() => READ, () => ({ tools: [{ name: "propose_allocation", input: { ...decision, groups } }] }), () => ({ text: "Decision returned." })]);
  const { snapshotOf } = await import("../support/allocationFixture");
  const r = (await m.runAgent(snapshotOf(m) as never, "Prepare allocation proposal", { client: client as never, mode: "live", provider: "anthropic", now: NOW, task: "allocation_proposal" })) as import("../support/allocationFixture").Prepared;
  expect(r.allocation?.groups.length, JSON.stringify(r.allocation ?? r.answer)).toBe(3);
  const legs = r.allocation.groups.flatMap((g) => r.drafts.filter((d) => g.legIds.includes(d.id)));
  const strategy = r.drafts.find((d) => d.id === r.allocation.strategyDraftId)!;
  expect(store(m).acceptAgentDrafts([strategy, ...legs], r.context)).toMatchObject({ ok: true });
  approveAndShow(m, [strategy.id, ...legs.map((l) => l.id)]);
}

/** Okafor version 1 from Claude's first draft, then version 2 from its revised draft after the withdrawal changed. */
async function okaforV2(): Promise<{ m: L; v1: ApprovedSnapshot; v2: ApprovedSnapshot }> {
  const m = await load();
  okafor(m);
  await decide(m, V1);
  const a = store(m).approveVersion("Fictional approval: version 1.");
  if (!a.ok) throw new Error(a.failing.join("; "));
  expect(store(m).startNewProposal()).toMatchObject({ ok: true });
  store(m).setDiscoveryAnswer("liquidity", { need: "planned", amount: 150_000, currency: "USD", timing: "within_1_year" });
  store(m).recordDiscoveryReview();
  await decide(m, V2);
  const b = store(m).approveVersion("Fictional approval: version 2 after the withdrawal changed.");
  if (!b.ok) throw new Error(b.failing.join("; "));
  expect(b.snapshot.version).toBe(2);
  return { m, v1: a.snapshot, v2: b.snapshot };
}

const html = (m: L, s: ApprovedSnapshot, presentation: "issued" | "advisor_record") =>
  m.renderToStaticMarkup(React.createElement(m.ProposalPdfTemplate, m.snapshotTemplateProps(s, { variant: "final", presentation, issuedAt: NOW.toISOString(), timeZone: "UTC" }) as never));
/** One `data-section` block's text: from its opening tag to the next section's. */
const section = (markup: string, name: string) => {
  const at = markup.indexOf(`data-section="${name}"`);
  if (at < 0) return "";
  const next = markup.indexOf("data-section=", at + 10);
  return textOf(markup.slice(at, next < 0 ? undefined : next));
};
/** The Advisor Recommendations page's text (Your Proposal names the page too: this is its own heading). */
const recsPage = (markup: string) => {
  const t = textOf(markup);
  const at = t.indexOf("05 Advisor Recommendations");
  const end = t.indexOf("Before / After Allocation", at);
  return t.slice(at, end < 0 ? undefined : end);
};
const count = (text: string, part: string) => text.split(part).length - 1;
const json = (v: ApprovedSnapshot) => JSON.parse(JSON.stringify(v)) as ApprovedSnapshot;
/** The same version as one approved before PR 3: no marker, its fingerprint recomputed over what it holds. */
const beforePr3 = (m: L, v: ApprovedSnapshot): ApprovedSnapshot => {
  const inputs = { ...v.inputs } as ApprovedSnapshot["inputs"] & { clientWording?: string };
  delete inputs.clientWording;
  const b = { ...v, inputs };
  return { ...b, fingerprint: m.snapshotFingerprint(b) };
};
const sha = (x: string) => createHash("sha256").update(x).digest("hex");
const EVIDENCE_REF = /\b(?:client|risk|capacity|account|holding|gap|conflict|exposure|restriction)\.[A-Za-z_][\w.]*/;
const INTERNAL = ["Claude suggests", "Stratovell calculated", "Revised after the advisor shared", "update 2", "not Claude", "Stratovell's evaluator"];

describe("the client-wording rule", () => {
  it("removes attribution labels and evidence references, keeps the reason, and drops workflow sentences", async () => {
    const { clientProse } = await import("@/engines/clientWording");
    expect(clientProse(V2.rationale)).toBe(
      "The planned withdrawal is now recorded. Equity is 87.2% of the scope, fixed income 10.0% and cash 2.8%. The reviewed brief supports moving part of the equity into bonds already held."
    );
    expect(clientProse(groups[0].rationale)).toBe(G1_WHY);
    expect(clientProse(groups[1].rationale)).toBe(G2_WHY);
    // A revision clause that leaves only a dangling clause takes the sentence with it.
    expect(clientProse("Revised after the advisor shared update 3, which records the withdrawal. Bonds rise to 26%.")).toBe("Bonds rise to 26%.");
    expect(clientProse("Scripted test client (not Claude). The tax-deferred account is used first.")).toBe("The tax-deferred account is used first.");
  });

  it("leaves ordinary prose exactly as written, and gives null when nothing is left", async () => {
    const { clientProse } = await import("@/engines/clientWording");
    const plain = "Sales inside the tax-deferred account move the mix toward fixed income without a taxable gain. Cost basis is 60% of value (as recorded).";
    expect(clientProse(plain)).toBe(plain);
    // Abbreviations don't end a sentence, and a year or a "revised plan" is ordinary prose.
    for (const kept of ["Reduce exposure to U.S. equities to 60%, e.g. by trimming the ETF.", "Hold the 2032 bond to maturity. The tax update 2026 may matter.", "Revised plan: hold more cash.", "Keep the account's cash at 3% (as the client asked)."])
      expect(clientProse(kept)).toBe(kept);
    expect(clientProse("Prepared by Claude from share revision 4.")).toBeNull();
    expect(clientProse("  ")).toBeNull();
  });

  it("a revision clause ends at its own delimiter, never inside an amount, a percentage or a date", async () => {
    const { clientProse, clientTitle } = await import("@/engines/clientWording");
    // Codex review on #187: the thousands comma ended the clause and left "000 withdrawal: …".
    expect(clientProse("Revised to reflect the USD 150,000 withdrawal: retain more cash.")).toBe("Retain more cash.");
    expect(clientTitle("Revised to reflect the USD 150,000 withdrawal: hold more cash")).toBe("Hold more cash");
    expect(clientProse("Revised after the 1.5% drift: trim equity to 60%.")).toBe("Trim equity to 60%.");
    expect(clientProse("Revised for the 2026-27 plan: hold more cash.")).toBe("Hold more cash.");
    // A spaced dash still ends it.
    expect(clientProse("Revised after the advisor shared update 2 - trim Apple by USD 300,000.")).toBe("Trim Apple by USD 300,000.");
  });

  it("an abbreviation that ends a sentence still lets a label or workflow sentence after it be removed on its own", async () => {
    const { clientProse } = await import("@/engines/clientWording");
    // Codex review on #187: "Inc." merged the two sentences, and the label in the middle took the reasons with it.
    expect(clientProse("Reduce Apple Inc. Claude suggests: retain the bond fund.")).toBe("Reduce Apple Inc. Retain the bond fund.");
    expect(clientProse("Trim NVIDIA Corp. Stratovell's evaluator decides what this achieves.")).toBe("Trim NVIDIA Corp.");
    expect(clientProse("Sell part of the U.S. Revised after the advisor shared update 2: keep the bond fund.")).toBe("Sell part of the U.S. Keep the bond fund.");
    // Where nothing needs removing, an abbreviation still doesn't end the sentence.
    expect(clientProse("Reduce exposure to U.S. Equities first, then trim Apple Inc. By year end the mix is 60/35/5.")).toBe("Reduce exposure to U.S. Equities first, then trim Apple Inc. By year end the mix is 60/35/5.");
  });

  it("titles lose labels, revision prefixes and references but are never dropped", async () => {
    const { clientTitle } = await import("@/engines/clientWording");
    expect(clientTitle(V2.headline)).toBe("Reach a steadier mix without selling Microsoft");
    expect(clientTitle("Claude suggests: trim Apple (holding.H1)")).toBe("Trim Apple");
    expect(clientTitle("Reduce Apple Inc. by USD 300,000")).toBe("Reduce Apple Inc. by USD 300,000");
    expect(clientTitle("Claude")).toBe("Claude");
  });

  it("a trade's cash is the editor's own funding sentence; no cash moving says nothing", async () => {
    const { describeClientFunding, describeFunding } = await import("@/components/recommendations/recEffect");
    const line = (change: number) => ({ holdingId: "h_cash", name: "Cash & Money Market", accountId: "acc", accountName: "Joint", before: 100_000, after: 100_000 + change, change });
    const base = { accounts: [{ id: "acc", name: "Joint" }], shortfalls: [], withOthers: false, fundedByOthers: [] };
    const funded = { ...base, status: "funded", lines: [line(-25_000)] } as never;
    const proceeds = { ...base, status: "proceeds", lines: [line(25_000)] } as never;
    // The same sentence the editor and the saved card show, so the three keep agreeing.
    expect(describeClientFunding(funded, "USD", "words")).toBe(describeFunding(funded, "USD", "words"));
    expect(describeClientFunding(proceeds, "USD", "words")).toBe("Proceeds to Joint: Cash & Money Market from $100,000.00 to $125,000.00");
    expect(describeFunding({ ...base, status: "none", accounts: [], lines: [] } as never, "USD", "words")).toBe("Funding: no cash moves.");
    expect(describeClientFunding({ ...base, status: "none", accounts: [], lines: [] } as never, "USD", "words")).toBeNull();
  });

});

describe("PR 3: the client-wording marker is part of the version", () => {
  it("a version approved now freezes it; the fingerprint covers it; an unknown value isn't a version; a backup keeps it", async () => {
    const { m, v2 } = await okaforV2();
    expect((v2.inputs as { clientWording?: string }).clientWording).toBe("plain-v1");
    expect(m.snapshotIntegrity(v2)).toBeNull();
    const stripped = json(v2) as unknown as { inputs: Record<string, unknown> };
    delete stripped.inputs.clientWording;
    expect(m.snapshotIntegrity(stripped as never)).not.toBeNull();
    const unknown = json(v2) as unknown as { inputs: Record<string, unknown> };
    unknown.inputs.clientWording = "plain-v9";
    expect(m.checkSnapshot(unknown).ok).toBe(false);
    expect(m.snapshotStatus(v2, store(m) as never, NOW)).toEqual({ kind: "matches" });
    // A version approved before the marker isn't reported as changed by it.
    expect(m.snapshotStatus(beforePr3(m, v2), store(m) as never, NOW)).toEqual({ kind: "matches" });
    const parsed = m.parseBackup(m.serializeBackup(m.createBackup(store(m), NOW)), { disclosureIds: m.DISCLOSURE_LIBRARY.map((d) => d.id) });
    if (!parsed.ok) throw new Error(parsed.errors.join("; "));
    expect(JSON.stringify(parsed.backup.engagement.snapshots.find((x) => x.id === v2.id))).toBe(JSON.stringify(v2));
  });
});

describe("PR 3: Okafor version 2's client PDF reads as a client document", () => {
  it("prints none of the advisor- or AI-workflow wording, and keeps the reasons the advisor approved", async () => {
    const { m, v2 } = await okaforV2();
    const text = textOf(html(m, v2, "issued"));
    for (const phrase of INTERNAL) expect(text, phrase).not.toContain(phrase);
    expect(text).not.toMatch(EVIDENCE_REF);
    expect(text).not.toContain("Revised:");
    expect(text).toContain("Reach a steadier mix without selling Microsoft");
    expect(text).toContain("The reviewed brief supports moving part of the equity into bonds already held.");
    expect(text).toContain(G1_WHY);
    expect(text).toContain(G2_WHY);
    expect(text).toContain(G3_WHY);
  });

  it("prints each group's rationale once in Why and once under Advisor Recommendations, never under every trade", async () => {
    const { m, v2 } = await okaforV2();
    const markup = html(m, v2, "issued");
    const why = section(markup, "your-proposal");
    const recs = recsPage(markup);
    for (const reason of [G1_WHY, G2_WHY, G3_WHY]) {
      expect(count(why, reason), `Why: ${reason}`).toBe(1);
      expect(count(recs, reason), `Advisor Recommendations: ${reason}`).toBe(1);
    }
    // One Why item per group, naming both of its trades.
    expect(why).toMatch(/Reduce Apple Inc\.[^.]*; increase iShares Core U\.S\. Aggregate Bond ETF[^:]*: Reduce Apple Inc\., the largest position/);
    // Each trade keeps its own entry and figures, and says what it is carried out with.
    expect(count(recs, "Carried out together with recommendation")).toBe(4);
  });

  it("prints the trade's own proceeds, and states the planned withdrawal apart from them, once", async () => {
    const { m, v2 } = await okaforV2();
    const markup = html(m, v2, "issued");
    const text = textOf(markup);
    expect(text).not.toContain("Funding: no cash moves.");
    const recs = recsPage(markup);
    expect(recs).toContain("Proceeds to Okafor Joint Brokerage: Cash & Money Market from $96,400.00 to $121,400.00");
    const note = "Your planned withdrawal (USD 150,000, within 1 year) is a separate need recorded in your profile. The cash shown with each recommendation is the trades' own funding and proceeds, not that withdrawal.";
    expect(count(recs, note)).toBe(1);
    expect(count(text, "separate need recorded in your profile")).toBe(1);
    // It stays on the page of the first recommendation it explains, as the section heading already does.
    const tag = markup.match(/<p[^>]*data-testid="pdf-withdrawal-apart"[^>]*>/)?.[0] ?? "";
    expect(tag).toMatch(/break-after:\s*avoid/);
    expect(tag).toMatch(/break-inside:\s*avoid/);
  });

  it("with no planned withdrawal recorded, no withdrawal note", async () => {
    const m = await load();
    okafor(m);
    await decide(m, V1);
    const a = store(m).approveVersion("Fictional approval: version 1.");
    if (!a.ok) throw new Error(a.failing.join("; "));
    expect(textOf(html(m, a.snapshot, "issued"))).not.toContain("separate need recorded in your profile");
  });

  it("the advisor record of the same version keeps Claude's full wording, its citations and the fingerprint", async () => {
    const { m, v2 } = await okaforV2();
    const record = textOf(html(m, v2, "advisor_record"));
    expect(record).toContain("Claude suggests: the reviewed brief");
    expect(record).toContain("Revised after the advisor shared update 2");
    expect(record).toContain(v2.fingerprint);
    expect(record).toContain("Claude's Reasoning and Evidence");
  });
});

describe("PR 3: a version approved before this PR reprints exactly as approved", () => {
  // Recorded on d833ed4 (before PR 3) for the same seeded steps, where the version froze no clientWording.
  const LEGACY_CLIENT_SHA = "045e9d80cd0339901dcd0860b83c653d6d3430a4dd41c3e5d0cf0c6bce918d22";
  const LEGACY_RECORD_SHA = "b8a3912854c9be8e73f860e3b22b6f19632e4484fc5ce8de64cc011ae2be8ad4";
  it("client PDF and advisor record, byte for byte; its client PDF still prints the wording it was approved with", async () => {
    const { m, v2 } = await okaforV2();
    const legacy = beforePr3(m, v2);
    expect(m.snapshotIntegrity(legacy)).toBeNull();
    const client = html(m, legacy, "issued");
    const record = html(m, legacy, "advisor_record");
    expect(textOf(client)).toContain("Claude suggests:");
    expect(textOf(client)).toContain("Proceeds to Okafor Joint Brokerage: Cash & Money Market");
    expect({ client: sha(client), record: sha(record) }).toEqual({ client: LEGACY_CLIENT_SHA, record: LEGACY_RECORD_SHA });
  });

  it("the advisor record doesn't read the marker: with and without it, the same bytes", async () => {
    const { m, v2 } = await okaforV2();
    const legacy = beforePr3(m, v2);
    const strip = (s: string) => s.replace(new RegExp(v2.fingerprint, "g"), "FP").replace(new RegExp(legacy.fingerprint, "g"), "FP");
    expect(strip(html(m, v2, "advisor_record"))).toBe(strip(html(m, legacy, "advisor_record")));
  });
});

// The working draft's client preview and the final-PDF route pass the current marker, as they pass `clientSections`.
describe("PR 3: the live client document gets the current marker", () => {
  it("the final-PDF route and the proposal-pdf page pass clientWording", async () => {
    const fs = await import("node:fs");
    for (const f of ["src/app/api/proposals/[id]/generate-pdf/route.ts", "src/app/proposal-pdf/[id]/page.tsx"]) {
      const src = fs.readFileSync(f, "utf8");
      expect(src, f).toMatch(/clientWording[=:]\s*\{?CLIENT_WORDING/);
    }
  });
});
