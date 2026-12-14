import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { migrate, pgliteSql, type Sql } from "@/server/hosted/db";
import type { ConnectorDeps } from "@/server/connector/connector";
import type { ShareEngagement } from "@/copilot/connectorMask";
import { BONDS, CASH, EQUITY, load, portfolio, store, type M } from "./support/allocationFixture";
import { shareRevisionIn } from "./support/shareRevision";

// The revision contract: every owner update names the revision it was based on and its request key.
const newKey = () => `upd_${randomBytes(12).toString("hex")}`;

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

// Regression tests for Codex's December 2 re-review of #125 (fe16490), finding 2 (the share matches the consent) and
// finding 3 (sharing the updated brief through the existing share). Real consent, token, owner and MCP handlers on
// PGlite, the real allocation tools, and the browser's own masking and mapping back. Fictional data only.

const ORIGIN = "https://stratovell.test";
const CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback";
const RING = `k1:${Buffer.alloc(32, 3).toString("base64")}`;
const T0 = new Date("2026-12-02T12:00:00Z");
const env = { STRATOVELL_CONNECTOR: "1", STRATOVELL_PUBLIC_ORIGIN: ORIGIN, DATABASE_URL: "postgres://synthetic@db.invalid/stratovell", STRATOVELL_CREDENTIAL_KEYS: RING };

let db: PGlite;
let sql: Sql;
const deps = (): ConnectorDeps => ({ env, now: () => T0, openSql: async () => sql });
const C = () => import("@/server/connector/connector");
const ownerKey = () => randomBytes(32).toString("base64url");
type Result = import("@/copilot/agent").CopilotResult;

/** What the browser uploads on Share (or on Share the update): masked with the share's salt. */
async function build(m: M, salt?: string) {
  const { copilotRequest } = await import("@/copilot/request");
  const { connectorShare, connectorPreview } = await import("@/copilot/connectorInputs");
  const { newShareSalt, shareEngagement } = await import("@/copilot/connectorMask");
  const r = copilotRequest(store(m), "");
  const s = salt ?? newShareSalt();
  const { inputs } = connectorShare(r.snapshot, { salt: s });
  return { salt: s, inputs, preview: connectorPreview(inputs), body: { inputs, engagement: shareEngagement(r.context, s, false), from_sample: false, share_salt: s }, request: r };
}
async function share(m: M, key = ownerKey()) {
  const c = await C();
  const reg = await c.handleRegister(new Request(`${ORIGIN}/api/oauth/register`, { method: "POST", body: JSON.stringify({ client_name: "Claude", redirect_uris: [CLAUDE_CB] }) }), deps());
  const clientId = ((await reg.json()) as { client_id: string }).client_id;
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const b = await build(m);
  const res = await c.handleAuthorizeDecision(
    new Request(`${ORIGIN}/api/oauth/authorize`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ client_id: clientId, redirect_uri: CLAUDE_CB, code_challenge: challenge, code_challenge_method: "S256", decision: "approve", owner_key: key, ...b.body }) }),
    deps()
  );
  expect(res.status, await res.clone().text()).toBe(200);
  const { redirect, grantId } = (await res.json()) as { redirect: string; grantId: string };
  const t = await c.handleToken(new Request(`${ORIGIN}/api/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(redirect).searchParams.get("code")!, code_verifier: verifier, client_id: clientId, redirect_uri: CLAUDE_CB }).toString() }), deps());
  return { grantId, key, salt: b.salt, token: ((await t.json()) as { access_token: string }).access_token };
}
let id = 0;
async function call(token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await (await C()).handleMcp(new Request(`${ORIGIN}/api/mcp`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }) }), deps());
  const body = (await res.json()) as { result: { content: { text: string }[]; isError: boolean } };
  return { status: res.status, text: body.result.content.map((x) => x.text).join("\n"), first: body.result.content[0].text, isError: body.result.isError };
}
async function propose(token: string, decide?: (brief: object, scope: Record<string, unknown>) => Record<string, unknown>) {
  const overview = await call(token, "get_portfolio_overview");
  const scope = await call(token, "get_scope_overview");
  const brief = (JSON.parse(overview.first) as { client: { client_brief: Record<string, unknown> } }).client.client_brief;
  const { scriptedAllocationDecision } = await import("@/copilot/testProvider");
  const scopeData = JSON.parse(scope.first) as Record<string, unknown>;
  return { brief, overview, scope, decision: await call(token, "propose_allocation", { ...(decide ? decide(brief, scopeData) : scriptedAllocationDecision(brief, scopeData)), share_revision: shareRevisionIn(scope.text) }) };
}
async function owner(body: Record<string, unknown>) {
  const res = await (await C()).handleOwner(new Request(`${ORIGIN}/api/connector`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }), deps());
  return { status: res.status, body: (await res.json()) as { result?: Result | null; engagement?: ShareEngagement; updated?: boolean; error?: string } };
}
/** The returned draft in this workspace's terms, as the review page maps it back. */
async function localDraft(m: M, s: { key: string; grantId: string }) {
  const o = await owner({ action: "draft", owner_key: s.key, grant_id: s.grantId });
  const { unmaskShareResult } = await import("@/copilot/connectorMask");
  const { copilotRequest } = await import("@/copilot/request");
  return unmaskShareResult(o.body.result!, o.body.engagement!, copilotRequest(store(m), "").snapshot);
}

beforeEach(async () => {
  vi.resetModules();
  db = new PGlite();
  sql = pgliteSql(db as never);
  await migrate(sql);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});
afterEach(async () => {
  vi.useRealTimers();
  await db.close();
});

describe("finding 2: only the reviewed brief is shared; unknowns are explicit; restrictions stay enforced", () => {
  it("a withdrawal edited after review is withheld whole and shown as unknown; the analysis asks for its review", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution");
    store(m).setDiscoveryAnswer("liquidity", { need: "planned", amount: 80_000, currency: "USD", timing: "within_1_year" }); // after the review
    const { questionStatus } = await import("@/engines/clientDiscovery");
    expect(questionStatus(store(m).client, "liquidity")).toBe("review_stale");
    const b = await build(m);
    const d = b.inputs.client.discovery!;
    expect(d.liquidity).toBeUndefined();
    expect(d.answers.liquidity).toBeUndefined();
    expect(d.withheldFromShare).toEqual(["liquidity"]);
    expect(JSON.stringify(b.inputs.client)).not.toMatch(/80000|50000/);
    expect(b.preview.briefWithheld).toEqual(["Liquidity needs"]);
    // The nine reviewed core answers still shared, and (PR 5a) the reviewed overall assessment and decline answers.
    expect(b.preview.briefShared).toBe(11);
    // Reviewed answers stay reviewed in the share.
    expect(questionStatus(b.inputs.client, "objectives")).toBe("reviewed");

    const s = await share(m);
    const { brief, decision } = await propose(s.token);
    expect(brief).toMatchObject({ withheld_until_reviewed: ["Liquidity needs"] });
    expect((brief as { not_discussed: string[] }).not_discussed).not.toContain("Liquidity needs");
    expect(JSON.stringify(brief)).toMatch(/Answers withheld until reviewed are unknown here/);
    expect(JSON.parse(decision.first)).toMatchObject({ outcome: "ask_question" });
    expect(JSON.parse(decision.first).brief_issues).toEqual(["Liquidity needs: recorded in Stratovell but not reviewed (or changed since review), so withheld from this share."]);
  });

  it("a security to retain that names a held fund is enforced through the connector exactly as on the web path; others are shared word for word", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution", (s) => {
      s.setDiscoveryAnswer("securitiesToRetain", { securities: ["Fictional Equity Fund", "Fictional Unheld Heirloom Shares"] });
      s.setDiscoveryAnswer("restrictedInvestments", { securities: ["Fictional Tobacco Holdings"] });
    });
    const b = await build(m);
    expect(b.inputs.client.discovery!.securitiesToRetain).toEqual(["Holding 1", "Fictional Unheld Heirloom Shares"]);
    expect(b.preview.freeText).toEqual(expect.arrayContaining([{ what: "Security to retain", text: "Fictional Unheld Heirloom Shares" }, { what: "Restricted investment", text: "Fictional Tobacco Holdings" }]));
    const { questionStatus } = await import("@/engines/clientDiscovery");
    expect(questionStatus(b.inputs.client, "securitiesToRetain")).toBe("reviewed"); // re-recorded over the label

    // The same decision through both paths: reducing the retained fund is refused on each.
    const { callTool } = await import("@/server/connector/session");
    const run = (inputs: never) => {
      const calls: { name: string; arguments: unknown }[] = [];
      const step = (name: string, args: unknown = {}) => {
        const r = callTool(inputs, calls, name, args, T0);
        if (r.record) calls.push({ name, arguments: args });
        return r;
      };
      const scope = JSON.parse(step("get_portfolio_overview").text) && JSON.parse(step("get_scope_overview").text);
      const equity = (scope.positions as { holding_id: string; asset_class: string }[]).find((p) => p.asset_class === "equity")!.holding_id;
      const bonds = (scope.positions as { holding_id: string; asset_class: string }[]).find((p) => p.asset_class === "fixed_income")!.holding_id;
      return JSON.parse(
        step("propose_allocation", {
          outcome: "propose_changes",
          headline: "Shift from equities into bonds",
          rationale: "Fictional.",
          client_basis: [{ question: "lossWillingness", supports: "Fictional." }],
          proposed_weights: [
            { asset_class: "equity", pct: 60 },
            { asset_class: "fixed_income", pct: 35 },
            { asset_class: "cash", pct: 5 },
          ],
          alternative: { summary: "Keep today's mix." },
          groups: [{ title: "Shift", rationale: "Fictional.", legs: [{ holding_id: equity, change: "reduce", amount: 50_000 }, { holding_id: bonds, change: "increase", amount: 50_000 }], evidence: ["client.objectives"] }],
        }).text
      ) as { groups: { feasible: boolean; not_feasible_reason: string }[] };
    };
    const web = run(b.request.snapshot as never);
    const viaConnector = run(b.inputs as never);
    expect(web.groups[0]).toMatchObject({ feasible: false, not_feasible_reason: expect.stringMatching(/Fictional Equity Fund is a security the client wants to retain/) });
    expect(viaConnector.groups[0]).toMatchObject({ feasible: false, not_feasible_reason: expect.stringMatching(/Holding 1 is a security the client wants to retain/) });
  });

  it("the fictional sample's own identifiers and names never leave: not in the upload, not in any tool output", async () => {
    const fresh = await load(); // a freshly loaded store holds the seeded fictional household, as a first-time visitor sees it
    const ws = fresh.useAtlasStore.getState();
    expect(ws.client.id).toBe("cli_blackwell");
    const b = await build(fresh);
    const text = JSON.stringify({ inputs: b.inputs, engagement: b.body.engagement });
    for (const never of ["cli_blackwell", "acc_ira_jonathan", "Blackwell Biotech Advisors LLC", ...ws.accounts.map((a) => a.id), ...ws.holdings.map((h) => h.id), ...ws.accounts.map((a) => a.name).filter((n) => n.length > 3)])
      expect(text, never).not.toContain(never);
    const s = await share(fresh);
    const overview = await call(s.token, "get_portfolio_overview");
    const scope = await call(s.token, "get_scope_overview");
    for (const never of ["cli_blackwell", "acc_ira_jonathan", "Blackwell Biotech Advisors LLC"]) expect(overview.text + scope.text, never).not.toContain(never);
  });

  it("the returned actions apply to the right positions, named again in Stratovell", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution");
    const s = await share(m);
    await propose(s.token);
    const mapped = await localDraft(m, s);
    if (!mapped.ok) throw new Error(mapped.error);
    const legs = mapped.result.drafts.filter((d) => d.relatedHoldingId);
    expect(legs.length).toBeGreaterThan(0);
    expect(legs.every((d) => [EQUITY, BONDS, CASH].includes(d.relatedHoldingId!))).toBe(true);
    expect(JSON.stringify(mapped.result)).toContain("Fictional Equity Fund");
    expect(JSON.stringify(mapped.result)).not.toMatch(/Holding \d|Account \d|\b(h|acc|rec|alt|client)_[0-9a-f]{16}\b/);
    const added = store(m).acceptAgentDrafts(mapped.result.drafts, mapped.result.context);
    expect(added, JSON.stringify(added)).toMatchObject({ ok: true });
    expect(store(m).recommendations.filter((r) => r.relatedHoldingId === EQUITY).length).toBeGreaterThan(0);
  });

  it("a returned strategy is recognised for an unchanged engagement (even with a withheld clarification), and a material edit asks for review", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution");
    store(m).setDiscoveryAnswer("otherConstraints", { text: "Fictional clarification recorded after the review" }); // withheld
    const s = await share(m);
    await propose(s.token);
    const mapped = await localDraft(m, s);
    if (!mapped.ok) throw new Error(mapped.error);
    expect(store(m).acceptAgentDrafts(mapped.result.drafts, mapped.result.context)).toMatchObject({ ok: true });
    store(m).approveAllRecommendations(store(m).recommendations.map((r) => r.id));
    const { strategiesNeedingReview } = await import("@/engines/allocationBasis");
    const needing = () => {
      const st = store(m);
      return strategiesNeedingReview({ client: st.client, accounts: st.accounts, holdings: st.holdings, fxRates: st.fxRates, reportingCurrency: "USD", recommendations: st.recommendations, drafts: [st.workingDraft, ...st.alternatives] });
    };
    expect(needing()).toEqual([]); // unchanged: recognised
    store(m).setClient({ preferredName: "Fictional non-material edit" });
    expect(needing()).toEqual([]);
    m.useAtlasStore.setState({ holdings: store(m).holdings.map((h) => (h.id === BONDS ? { ...h, nativeMarketValue: 140_000 } : h)) });
    expect(needing().length).toBe(1); // a material edit asks for review
  });
});

describe("finding 3: the updated brief is shared again through the same share, with fresh consent", () => {
  it("a clarifying question, answered and reviewed, then shared through the existing share and connector: the new proposal returns and can be added", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution", (st) => st.setDiscoveryNotDiscussed("lossAbility"));
    const s = await share(m);
    const first = await propose(s.token);
    expect(JSON.parse(first.decision.first)).toMatchObject({ outcome: "ask_question" });
    const asked = await localDraft(m, s);
    expect(asked.ok && asked.result.allocation?.outcome).toBe("ask");

    // The advisor answers and reviews the question in Stratovell, then shares the update.
    store(m).setDiscoveryAnswer("lossAbility", { level: "moderate" });
    store(m).recordDiscoveryReview();
    expect(asked.ok && store(m).acceptAgentDrafts(asked.result.drafts, asked.result.context)).toMatchObject({ ok: true }); // nothing to add from a question
    const update = await build(m, s.salt);
    expect(update.preview.briefWithheld).toEqual([]);
    // Refused from another browser, for another engagement, or with an empty scope.
    const versioned = () => ({ base_revision: 1, idempotency_key: newKey() });
    expect((await owner({ action: "update", owner_key: ownerKey(), grant_id: s.grantId, ...update.body, ...versioned() })).status).toBe(404);
    expect((await owner({ action: "update", owner_key: s.key, grant_id: s.grantId, ...update.body, engagement: { ...update.body.engagement, clientId: "client_0000000000000000" }, ...versioned() })).status).toBe(400);
    const ok = await owner({ action: "update", owner_key: s.key, grant_id: s.grantId, ...update.body, ...versioned() });
    expect(ok).toMatchObject({ status: 200, body: { updated: true } });
    expect((await owner({ action: "draft", owner_key: s.key, grant_id: s.grantId })).body.result).toBeNull(); // the earlier draft is cleared

    // Claude continues in the same conversation with the same token: it reads the update and decides again.
    const second = await propose(s.token);
    expect(second.decision.isError).toBe(false);
    expect(JSON.parse(second.decision.first)).toMatchObject({ outcome: "propose_changes" });
    const back = await localDraft(m, s);
    if (!back.ok) throw new Error(back.error);
    expect(back.result.allocation).toMatchObject({ outcome: "propose", addable: true });
    expect(back.result.context.inputRevision).toBe(update.request.context.inputRevision);
    expect(store(m).acceptAgentDrafts(back.result.drafts, back.result.context)).toMatchObject({ ok: true });
  });
});

describe("Codex's review of ade5f00", () => {
  it("finding 1: every user-entered string in the upload is in the consent's word-for-word list; unused free text isn't shared", async () => {
    const m = await load(); // the seeded fictional household, with ordinary fictional holding data added below
    const ws = store(m);
    const target = ws.holdings.find((h) => !h.isLiability && h.assetClass === "fixed_income") ?? ws.holdings[0];
    m.useAtlasStore.setState({
      holdings: ws.holdings.map((h) => (h.id === target.id ? { ...h, taxTreatment: "Fictional: interest exempt from state tax for residents", region: "Fictional Pacific Northwest", restrictions: "Fictional: hold until the 2027 call date" } : h)),
    });
    store(m).setAnalysisNote?.("Fictional note for the analysis: focus on the planned withdrawal.");
    const b = await build(m);
    const text = JSON.stringify(b.inputs);
    expect(text).not.toContain("interest exempt from state tax");
    expect(text).not.toContain("Pacific Northwest");
    // Walk every string the upload carries: each is structural (an ID, code, date, enum, hash or label) or listed.
    const listed = new Set(b.preview.freeText.map((f) => f.text));
    const structural = (k: string, v: string) =>
      v === "" ||
      /^(client|acc|h|rec|grp|dest|strat|alt)_[0-9a-f]{16}$/.test(v) ||
      /^doc_\d+$/.test(v) ||
      /^\d{4}-\d{2}-\d{2}([T ][\d:.]+Z?)?$/.test(v) ||
      /^[A-Z]{2,3}$/.test(v) ||
      /^[a-z][a-z0-9_]*$/.test(v) ||
      /^[0-9a-f]{8,}$/.test(v) ||
      /^[a-z]{2}-[A-Z]{2}$/.test(v) ||
      /^(Account|Holding|Proposed investment|Strategy|Manager|Statement) \d+$/.test(v) ||
      ["Client", "Active proposal", "Recorded action"].includes(v) ||
      (k === "source" && /^[A-Za-z ]+$/.test(v)); // an exchange rate's provider (ECB, Manual…)
    const unlisted: string[] = [];
    const walk = (v: unknown, k = "") => {
      if (typeof v === "string") {
        if (!structural(k, v) && !listed.has(v.trim())) unlisted.push(`${k}=${v}`);
      } else if (Array.isArray(v)) v.forEach((x) => walk(x, k));
      else if (v && typeof v === "object") for (const [kk, x] of Object.entries(v)) walk(x, kk);
    };
    walk(b.inputs);
    expect(unlisted).toEqual([]);
    expect(b.preview.freeText).toEqual(expect.arrayContaining([{ what: expect.stringMatching(/^Restriction on Holding \d+$/), text: "Fictional: hold until the 2027 call date" }]));
    const preview = (await import("node:fs")).readFileSync("src/components/connector/SharePreview.tsx", "utf8");
    expect(preview).toMatch(/if it mentions names or other personal details, those are shared too/);
  });

  it("finding 2: an update stays within the engagement and proposal the advisor approved, even with two engagements in one browser", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution");
    const key = ownerKey();
    const a = await share(m, key);
    await propose(a.token);
    const aDraft = (await owner({ action: "draft", owner_key: key, grant_id: a.grantId })).body.result;
    expect(aDraft?.allocation?.outcome).toBe("propose");
    // Within engagement A: a change of scope or inputs is a valid update (built, not yet sent).
    store(m).setDiscoveryAnswer("otherConstraints", { text: "" });
    store(m).recordDiscoveryReview();
    const aUpdate = await build(m, a.salt);
    // Another alternative of A, then a second engagement B in the same browser.
    store(m).duplicateDraft("Fictional second proposal");
    const aOtherProposal = await build(m, a.salt);
    portfolio(m, "growth"); // a new fictional client, B
    const b = await share(m, key);
    const bBody = await build(m, b.salt);
    const send = (grant: string, body: Record<string, unknown>) => owner({ action: "update", owner_key: key, grant_id: grant, ...body, base_revision: 1, idempotency_key: newKey() });

    for (const [why, body] of [
      ["engagement B through A's share", bBody.body],
      ["another proposal of A", aOtherProposal.body],
      ["A with a different salt", (await (async () => { const { newShareSalt, shareEngagement } = await import("@/copilot/connectorMask"); const { connectorShare } = await import("@/copilot/connectorInputs"); const s = newShareSalt(); return { inputs: connectorShare(aUpdate.request.snapshot, { salt: s }).inputs, engagement: shareEngagement(aUpdate.request.context, s, false), share_salt: s }; })())],
      ["A as if from the sample", { ...aUpdate.body, from_sample: true }],
    ] as const) {
      const r = await send(a.grantId, body as Record<string, unknown>);
      expect(r.status, why).toBe(409);
      expect(r.body.error, why).toMatch(/another engagement or proposal/);
    }
    // A's share and its draft are untouched by every refused update.
    const still = await owner({ action: "draft", owner_key: key, grant_id: a.grantId });
    expect(still.body.result?.allocation?.outcome).toBe("propose");
    expect(JSON.stringify(still.body.engagement)).toBe(JSON.stringify((await owner({ action: "draft", owner_key: key, grant_id: a.grantId })).body.engagement));
    // B's own update goes through B's share; A's valid update goes through A's.
    expect((await send(b.grantId, bBody.body)).status).toBe(200);
    expect((await send(a.grantId, aUpdate.body)).status).toBe(200);
    expect((await owner({ action: "draft", owner_key: key, grant_id: a.grantId })).body.result).toBeNull();
  });
});
