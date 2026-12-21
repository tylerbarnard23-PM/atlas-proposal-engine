import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import type { Recommendation, SourceDocument } from "@/domain/types";
import { migrate, pgliteSql, type Sql } from "@/server/hosted/db";
import type { ConnectorDeps } from "@/server/connector/connector";
import { ACC, BONDS, CASH, EQUITY, account, holding, load, portfolio, store, type M } from "./support/allocationFixture";
import { shareRevisionIn } from "./support/shareRevision";

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));

// Regression tests for Codex's review of #125 (c4a4964), one block per finding, through the real consent, token and
// MCP handlers on PGlite and the real allocation tools. Fictional data only; no network, no model, no API key.

const ORIGIN = "https://stratovell.test";
const CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback";
const RING = `k1:${Buffer.alloc(32, 5).toString("base64")}`;
const T0 = new Date("2026-12-01T12:00:00Z");
const OTHER_ACC = "acc_review_other";
const LIAB_ACC = "acc_review_mortgage";
const OTHER_FUND = "Fictional Other-Account Growth Fund";
const MORTGAGE = "Fictional Home Mortgage";

let db: PGlite;
let sql: Sql;
let clock: Date;
const env = { STRATOVELL_CONNECTOR: "1", STRATOVELL_PUBLIC_ORIGIN: ORIGIN, DATABASE_URL: "postgres://synthetic@db.invalid/stratovell", STRATOVELL_CREDENTIAL_KEYS: RING };
const deps = (): ConnectorDeps => ({ env, now: () => clock, openSql: async () => sql });
const C = () => import("@/server/connector/connector");
const ownerKey = () => randomBytes(32).toString("base64url");
const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

async function request(m: M) {
  const { copilotRequest } = await import("@/copilot/request");
  return copilotRequest(store(m), "");
}
async function share(m: M, o: { owner?: string; engagement?: object; fromSample?: boolean; salt?: string | null } = {}) {
  const c = await C();
  const reg = await c.handleRegister(new Request(`${ORIGIN}/api/oauth/register`, { method: "POST", body: JSON.stringify({ client_name: "Claude", redirect_uris: [CLAUDE_CB] }) }), deps());
  const clientId = ((await reg.json()) as { client_id: string }).client_id;
  const { verifier, challenge } = pkce();
  const { connectorInputs } = await import("@/copilot/connectorInputs");
  const { newShareSalt, shareEngagement } = await import("@/copilot/connectorMask");
  const r = await request(m);
  const owner = o.owner ?? ownerKey();
  // As the browser shares (masked with a fresh salt), unless a test passes salt: null for an unmasked upload.
  const salt = o.salt === null ? undefined : (o.salt ?? newShareSalt());
  const engagement = o.engagement ?? (salt ? shareEngagement(r.context, salt, !!o.fromSample) : r.context);
  const res = await c.handleAuthorizeDecision(
    new Request(`${ORIGIN}/api/oauth/authorize`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ client_id: clientId, redirect_uri: CLAUDE_CB, state: "s", code_challenge: challenge, code_challenge_method: "S256", decision: "approve", owner_key: owner, inputs: connectorInputs(r.snapshot, { salt }), engagement, from_sample: o.fromSample, share_salt: salt }),
    }),
    deps()
  );
  if (res.status !== 200) return { status: res.status, body: await res.json(), owner };
  const { redirect, grantId } = (await res.json()) as { redirect: string; grantId: string };
  const code = new URL(redirect).searchParams.get("code")!;
  const t = await c.handleToken(new Request(`${ORIGIN}/api/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: CLAUDE_CB }).toString() }), deps());
  return { status: 200, grantId, owner, salt, token: ((await t.json()) as { access_token: string }).access_token };
}
let id = 0;
async function call(token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await (await C()).handleMcp(new Request(`${ORIGIN}/api/mcp`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }) }), deps());
  const body = (await res.json()) as { result: { content: { text: string }[]; isError: boolean } };
  return { text: body.result.content.map((c) => c.text).join("\n"), first: body.result.content[0].text, isError: body.result.isError };
}
async function owner(action: "list" | "draft" | "revoke", key: string, grantId?: string) {
  const res = await (await C()).handleOwner(new Request(`${ORIGIN}/api/connector`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ action, owner_key: key, grant_id: grantId }) }), deps());
  return { status: res.status, body: (await res.json()) as Record<string, unknown> & { result?: import("@/copilot/agent").CopilotResult | null; engagement?: Record<string, unknown> } };
}
async function storedInputs(grantId: string) {
  const { keyRingFrom, open } = await import("@/server/hosted/crypto");
  const g = (await sql.query<{ inputs: unknown; engagement: unknown }>("select inputs, engagement from stratovell_connector_grants where id = $1", [grantId])).rows[0];
  const sealed = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
  return {
    inputs: open(keyRingFrom(RING), sealed(g.inputs), `connector:${grantId}`, "inputs")!,
    engagement: JSON.parse(open(keyRingFrom(RING), sealed(g.engagement), `connector:${grantId}`, "engagement")!),
    raw: JSON.stringify(g),
  };
}
/** Read the brief and the scope, then decide: what Claude's connector does, with the test provider's fixed rules. */
async function propose(token: string) {
  const overview = await call(token, "get_portfolio_overview");
  const scope = await call(token, "get_scope_overview");
  const { scriptedAllocationDecision } = await import("@/copilot/testProvider");
  const brief = (JSON.parse(overview.first) as { client: { client_brief: object } }).client.client_brief;
  return { overview, scope, decision: await call(token, "propose_allocation", { ...scriptedAllocationDecision(brief, JSON.parse(scope.first)), share_revision: shareRevisionIn(scope.text) }) };
}

/** The fictional engagement plus a second, distinctly different account and a liability account. */
async function household() {
  const m = await load();
  portfolio(m, "cash_and_caution");
  m.useAtlasStore.setState({
    accounts: [...store(m).accounts, account(OTHER_ACC, "Fictional Retirement Account"), { ...account(LIAB_ACC, "Fictional Mortgage Account"), type: "mortgage", isLiabilityAccount: true }] as never,
    holdings: [...store(m).holdings, holding("h_review_other", OTHER_FUND, "equity", 200_000, {}, OTHER_ACC), holding("h_review_mortgage", MORTGAGE, "cash", -300_000, { isLiability: true, assetType: "liability" }, LIAB_ACC)] as never,
  });
  return m;
}

beforeEach(async () => {
  vi.resetModules();
  db = new PGlite();
  sql = pgliteSql(db as never);
  await migrate(sql);
  clock = T0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});
afterEach(async () => {
  vi.useRealTimers();
  await db.close();
});

describe("finding 1: only the authorized accounts and the active proposal are shared", () => {
  it("two distinct accounts, one in scope; liabilities excluded; two alternatives, one active: only the active one's in-scope data leaves", async () => {
    const m = await household();
    const { newRecommendation } = await import("@/engines/recommendationAmounts");
    const rec = (rid: string, accountId: string, holdingId: string): Recommendation => ({ ...newRecommendation("USD"), id: rid, title: `Fictional advisor title ${rid}`, rationale: `Fictional rationale ${rid}`, type: "rebalance", relatedAccountId: accountId, relatedHoldingId: holdingId, actionAmountUnit: "amount", actionAmount: -1_000 });
    store(m).addDraftEdit([rec("rec_in_scope", ACC, EQUITY), rec("rec_out_of_scope", OTHER_ACC, "h_review_other")]);
    // A second alternative with its own action, then back to the first, scoped to one account.
    const first = store(m).workingDraft.id;
    store(m).duplicateDraft("Fictional Second Alternative");
    store(m).addDraftEdit(rec("rec_other_alternative", ACC, BONDS));
    store(m).setActiveDraft(first);
    store(m).setDraftScope([ACC]);

    const { connectorInputs, connectorPreview } = await import("@/copilot/connectorInputs");
    const r = await request(m);
    const inputs = connectorInputs(r.snapshot);
    expect(inputs.accounts.map((a) => a.id)).toEqual([ACC]);
    expect(new Set(inputs.holdings.map((h) => h.id))).toEqual(new Set([EQUITY, BONDS, CASH]));
    expect(inputs.recommendations.map((x) => x.id)).toEqual(["rec_in_scope"]);
    expect(inputs.workingDraft).toMatchObject({ id: first, name: "Active proposal", scopeAccountIds: [ACC], memberIds: ["rec_in_scope"] });
    expect(inputs.alternatives).toEqual([]);
    const preview = connectorPreview(inputs);
    expect(preview).toMatchObject({ accounts: [{ label: "Account 1", type: "brokerage", currency: "USD" }], holdings: 3, actions: 1, emptyScope: false });
    expect(connectorInputs(inputs as never)).toEqual(inputs); // the server's re-application changes nothing

    // The server enforces the same rule on an over-full upload (the whole workspace), and every tool reads only that.
    const { snapshot } = r;
    const s = await share(m, {});
    const stored = await storedInputs(s.grantId!);
    for (const never of [OTHER_FUND, MORTGAGE, "Fictional Retirement Account", "Fictional Second Alternative", "rec_other_alternative", "rec_out_of_scope", "Fictional advisor title"]) expect(stored.inputs, never).not.toContain(never);
    const { overview, scope } = await propose(s.token!);
    for (const never of [OTHER_FUND, MORTGAGE, "Fictional Retirement Account"]) expect(overview.text + scope.text, never).not.toContain(never);
    expect(snapshot.accounts).toHaveLength(3); // the web path's own request is unchanged
  });

  it("the server cuts an over-full upload down to the same scope", async () => {
    const m = await household();
    store(m).setDraftScope([ACC]);
    const r = await request(m);
    const c = await C();
    const reg = await c.handleRegister(new Request(`${ORIGIN}/api/oauth/register`, { method: "POST", body: JSON.stringify({ client_name: "Claude", redirect_uris: [CLAUDE_CB] }) }), deps());
    const clientId = ((await reg.json()) as { client_id: string }).client_id;
    const res = await c.handleAuthorizeDecision(
      new Request(`${ORIGIN}/api/oauth/authorize`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ client_id: clientId, redirect_uri: CLAUDE_CB, code_challenge: pkce().challenge, code_challenge_method: "S256", decision: "approve", owner_key: ownerKey(), inputs: r.snapshot, engagement: r.context }) }),
      deps()
    );
    expect(res.status).toBe(200);
    const stored = await storedInputs(((await res.json()) as { grantId: string }).grantId);
    expect(stored.inputs).not.toContain(OTHER_FUND);
    expect(stored.inputs).not.toContain(MORTGAGE);
  });

  it("the default scope excludes the liability account; an empty scope can't be shared", async () => {
    const m = await household();
    const { connectorInputs, connectorPreview } = await import("@/copilot/connectorInputs");
    store(m).setDraftScope(null); // the desk's default: every investment account
    expect(connectorInputs((await request(m)).snapshot).accounts.map((a) => a.id)).toEqual([ACC, OTHER_ACC]);
    store(m).setDraftScope([]);
    const inputs = connectorInputs((await request(m)).snapshot);
    expect(inputs.accounts).toEqual([]);
    expect(inputs.holdings).toEqual([]);
    expect(connectorPreview(inputs).emptyScope).toBe(true);
    const refused = await share(m);
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ error: expect.stringMatching(/scope has no accounts/) });
    expect(Number((await sql.query<{ n: number }>("select count(*)::int as n from stratovell_connector_grants")).rows[0].n)).toBe(0);
  });
});

describe("finding 2: nested text, unreviewed answers and identifying metadata stay in the browser", () => {
  it("valuation notes and providers, who approved a value, strategy review notes, sleeve review notes and unreviewed free text are removed", async () => {
    const m = await household();
    store(m).setDraftScope([ACC]);
    m.useAtlasStore.setState({
      holdings: store(m).holdings.map((h) =>
        h.id === EQUITY
          ? { ...h, valuationSource: { kind: "statement", asOf: "2026-10-31", confidence: "high", providerName: "Fictional Custodian Name", note: "VALUATION-NOTE-private" }, proposalApprovedValue: { amount: 350_000, currency: "USD", lockedAt: "2026-11-01T00:00:00Z", lockedBy: "Fictional Approver Person", source: { kind: "advisor_override", note: "APPROVED-VALUE-NOTE-private" } } }
          : h
      ) as never,
    });
    const { newRecommendation } = await import("@/engines/recommendationAmounts");
    const strategyRec = {
      ...newRecommendation("USD"),
      id: "rec_strategy",
      type: "rebalance",
      relatedAccountId: ACC,
      actionAmountUnit: "amount",
      actionAmount: 0,
      allocationStrategy: { outcome: "maintain", proposedWeights: [], currentWeights: [], objectiveRefs: ["objectives"], clientBasis: [{ question: "objectives", said: "CLIENT-SAID-quoted", supports: "EARLIER-AI-RATIONALE" }], alternative: { summary: "EARLIER-AI-ALTERNATIVE" }, groupIds: [], basis: { inputRevision: "x", scopeAccountIds: [ACC], reportingCurrency: "USD", scopeTotal: 500_000 }, reviews: [{ at: "2026-11-02T00:00:00Z", note: "STRATEGY-REVIEW-NOTE-private", alternativeScope: [ACC], material: { scope: "a", brief: "b", holdings: "c", fx: "d" } }] },
      destination: { id: "dest_1", name: "Fictional Sleeve", assetClass: "equity", accountId: ACC, currency: "USD", strategy: { id: "st_1", revision: 1, manager: "Fictional Manager", name: "Fictional Strategy", minimum: null, review: { note: "SLEEVE-REVIEW-NOTE-private", recordedAt: "2026-11-03T00:00:00Z" } } },
    } as unknown as Recommendation;
    store(m).addDraftEdit(strategyRec);
    // An answer recorded but not reviewed: its free text stays in the browser; a reviewed one is shared.
    store(m).setDiscoveryAnswer("otherConstraints", { text: "UNREVIEWED-CONSTRAINT-TEXT" });
    m.useAtlasStore.setState({ client: { ...store(m).client, advisorDiscoveryNotes: "PRIVATE-DISCOVERY-NOTE" } });

    const { connectorInputs, connectorPreview } = await import("@/copilot/connectorInputs");
    const r = await request(m);
    const text = JSON.stringify(connectorInputs(r.snapshot));
    for (const never of ["Fictional Custodian Name", "VALUATION-NOTE-private", "Fictional Approver Person", "APPROVED-VALUE-NOTE-private", "STRATEGY-REVIEW-NOTE-private", "SLEEVE-REVIEW-NOTE-private", "UNREVIEWED-CONSTRAINT-TEXT", "PRIVATE-DISCOVERY-NOTE", "EARLIER-AI-RATIONALE", "CLIENT-SAID-quoted", "EARLIER-AI-ALTERNATIVE", "Fictional Allocation Client"])
      expect(text, never).not.toContain(never);
    // Codex re-review of #125: names stay in the browser too; holdings and proposed investments go by label.
    for (const never of ["Fictional Equity Fund", "Fictional Sleeve", "Fictional Manager", "Fictional Strategy"]) expect(text, never).not.toContain(never);
    expect(text).toContain("Holding 1");
    expect(text).toContain("Proposed investment 1");
    expect(connectorPreview(connectorInputs(r.snapshot)).briefWithheld).toEqual(["Other constraints"]);
    // Once reviewed, the brief's free text is shared like the rest of the reviewed brief.
    store(m).recordDiscoveryReview();
    expect(JSON.stringify(connectorInputs((await request(m)).snapshot))).toContain("UNREVIEWED-CONSTRAINT-TEXT");
  });

  it("the engagement metadata is sealed, and the alternative's own name never leaves the browser", async () => {
    const m = await household();
    store(m).renameActiveDraft("Fictional Secret Alternative Name");
    const r = await request(m);
    const s = await share(m);
    const stored = await storedInputs(s.grantId!);
    const { maskId } = await import("@/copilot/connectorInputs");
    expect(stored.raw).not.toContain("Fictional Secret Alternative Name");
    // Codex re-review of #125: the server holds only share-scoped IDs; the real ones never leave the browser.
    for (const real of [r.context.clientId, r.context.alternativeId, ACC, EQUITY]) {
      expect(stored.raw, real).not.toContain(real);
      expect(stored.inputs, real).not.toContain(real);
      expect(JSON.stringify(stored.engagement), real).not.toContain(real);
    }
    expect(stored.engagement).toMatchObject({ clientId: maskId(s.salt!, "client", r.context.clientId), alternativeId: maskId(s.salt!, "alt", r.context.alternativeId), alternativeName: "Active proposal", inputRevision: r.context.inputRevision, shareSalt: s.salt });
    expect(stored.inputs).not.toContain("Fictional Secret Alternative Name");
    // The owner's browser still finds which engagement each share is for, through the share's own IDs.
    const listed = (await owner("list", s.owner)).body.shares as import("@/copilot/connectorMask").ShareEngagement[] & { engagement: import("@/copilot/connectorMask").ShareEngagement }[];
    const { localRef } = await import("@/copilot/connectorMask");
    expect(listed[0].engagement.clientId).toBe(localRef(listed[0].engagement, r.context).clientId);
  });

  it("the consent page calls an engagement fictional only in the sample, never by the seeded client ID", () => {
    const page = fs.readFileSync("src/app/oauth/authorize/page.tsx", "utf8");
    expect(page).toMatch(/const isSample = SAMPLE_MODE;/);
    expect(page).not.toMatch(/SAMPLE_CLIENT_ID|cli_blackwell/);
    expect(page).toMatch(/<SharePreview build=\{build\}/);
    const preview = fs.readFileSync("src/components/connector/SharePreview.tsx", "utf8");
    expect(preview).toMatch(/JSON\.stringify\(\{ inputs, engagement \}, null, 1\)/); // the exact data shows the metadata too
    // Task 5: the build is the pure shareBuild, given this tab's sample status.
    expect(preview).toMatch(/buildShare\(state, s, SAMPLE_MODE\)/);
    expect(fs.readFileSync("src/components/connector/shareBuild.ts", "utf8")).toMatch(/const engagement = shareEngagement\(request\.context, salt, sampleMode\);/);
    // Task 5: the first share runs the same pre-share checks as an update; required items keep Share disabled.
    expect(page).toMatch(/const checks = React\.useMemo\(\(\) => shareChecks\(state\), \[state\]\);/);
    expect(page).toMatch(/<ShareChecks checks=\{checks\} \/>/);
    expect(page).toMatch(/disabled=\{busy \|\| preview\.emptyScope \|\| shareBlocked\(checks\)\}/);
  });
});

describe("finding 3: an incomplete import blocks trade sizing through the connector exactly as on the web path", () => {
  const doc = (docId: string, completeness: SourceDocument["importCompleteness"]): SourceDocument =>
    ({ id: docId, fileName: `fictional-statement-${docId}-2026.pdf`, sourceType: "pdf_statement", uploadedAt: "2026-11-01T00:00:00Z", extractionStatus: "extracted", importCompleteness: completeness }) as unknown as SourceDocument;
  const cases: [string, SourceDocument["importCompleteness"], boolean][] = [
    ["a total mismatch", { status: "incomplete", reason: "total_mismatch", stated: 520_000, extracted: 500_000, currency: "USD", unreadableRows: 0 }, false],
    ["an unreadable row", { status: "incomplete", reason: "unreadable_rows", unreadableRows: 1 }, false],
    ["a reconciled import", { status: "complete", stated: 500_000, extracted: 500_000, currency: "USD", unreadableRows: 0 }, true],
  ];
  for (const [name, completeness, complete] of cases)
    it(`${name}: the same completeness through both portfolio overviews, without the statement or its file name`, async () => {
      const m = await household();
      store(m).setDraftScope([ACC]);
      m.useAtlasStore.setState({
        sourceDocuments: [doc("doc_fictional_a", completeness)] as never,
        holdings: store(m).holdings.map((h) => (h.accountId === ACC ? { ...h, sourceTrace: { sourceDocumentId: "doc_fictional_a", sourceType: "pdf_statement", page: 2, rawText: "ROW-RAW-TEXT-private" } } : h)) as never,
      });
      const { CopilotContext, executeTool } = await import("@/copilot/tools");
      const { connectorInputs } = await import("@/copilot/connectorInputs");
      const r = await request(m);
      const viaWeb = new CopilotContext(r.snapshot, T0);
      viaWeb.task = "allocation_proposal";
      const inputs = connectorInputs(r.snapshot);
      const viaConnector = new CopilotContext(inputs, T0);
      viaConnector.task = "allocation_proposal";
      const of = (ctx: InstanceType<typeof CopilotContext>) => (JSON.parse(executeTool(ctx, "get_portfolio_overview", {}).content) as { completeness: { imports_complete: boolean; import_issues: string[] } }).completeness;
      expect(of(viaWeb).imports_complete).toBe(complete);
      expect(of(viaConnector).imports_complete).toBe(complete);
      expect(of(viaConnector).import_issues.length).toBe(of(viaWeb).import_issues.length);
      if (!complete) expect(of(viaConnector).import_issues[0]).toMatch(/^Statement 1: /);
      const text = JSON.stringify(inputs);
      for (const never of ["fictional-statement-doc_fictional_a-2026.pdf", "doc_fictional_a", "ROW-RAW-TEXT-private"]) expect(text, never).not.toContain(never);
    });
});

describe("finding 4: each review link opens the specific proposal the advisor chose", () => {
  it("two returned proposals for the same client and different alternatives each open their own, from their own link", async () => {
    const m = await household();
    const key = ownerKey();
    const first = store(m).workingDraft.id;
    const s1 = await share(m, { owner: key });
    const d1 = await propose(s1.token!);
    expect(d1.decision.text).toContain(`${ORIGIN}/copilot?share=${s1.grantId}`);
    store(m).duplicateDraft("Fictional Second Alternative");
    const second = store(m).workingDraft.id;
    store(m).setDraftScope([ACC]);
    const s2 = await share(m, { owner: key });
    await propose(s2.token!);
    const o1 = (await owner("draft", key, s1.grantId)).body;
    const o2 = (await owner("draft", key, s2.grantId)).body;
    const { alternativeOf, unmaskShareResult } = await import("@/copilot/connectorMask");
    const ids = [first, second];
    expect(alternativeOf(o1.engagement as never, ids)).toBe(first);
    expect(alternativeOf(o2.engagement as never, ids)).toBe(second);
    // Mapped back with the alternative each was shared from active, as the page does once the link matches.
    const r2 = unmaskShareResult(o2.result!, o2.engagement as never, (await request(m)).snapshot);
    expect(r2.ok && r2.result.context.alternativeId).toBe(second);
    store(m).setActiveDraft(first);
    const r1 = unmaskShareResult(o1.result!, o1.engagement as never, (await request(m)).snapshot);
    expect(r1.ok && r1.result.context.alternativeId).toBe(first);
    store(m).setActiveDraft(second);

    const { shareStateFor, shareLookupOf } = await import("@/components/connector/shareState");
    // Task 6: the page reads a lookup (ok, ended or failed) from the server's own answer.
    const ok = (body: unknown) => ({ kind: "ok" as const, share: body as never });
    const here = { clientId: store(m).client.id, alternativeId: second, sampleMode: false, alternativeIds: store(m).alternatives.map((a) => a.id) };
    expect(shareStateFor(ok(o2), here)).toEqual({ state: "ok" });
    expect(shareStateFor(ok(o1), here)).toEqual({ state: "other_alternative", alternativeId: first, exists: true });
    expect(shareStateFor(ok(o1), { ...here, alternativeIds: [] })).toMatchObject({ state: "other_alternative", exists: false });
    expect(shareStateFor(ok(o2), { ...here, clientId: "cli_someone_else" })).toEqual({ state: "other_engagement" });
    expect(shareStateFor(ok(o2), { ...here, sampleMode: true })).toEqual({ state: "outside_sample" });
    expect(shareStateFor(ok({ ...(o2 as never as object), engagement: { ...o2.engagement, fromSample: true } }), here)).toEqual({ state: "in_sample" });

    // Revoked: the link explicitly says so; another browser never sees it.
    expect((await owner("draft", ownerKey(), s1.grantId)).status).toBe(404);
    await owner("revoke", key, s1.grantId);
    const revoked = await owner("draft", key, s1.grantId);
    expect(revoked.status).toBe(404);
    expect(shareStateFor(shareLookupOf({ status: revoked.status, body: revoked.body }), here)).toEqual({ state: "gone" });
    // A share with no proposal back yet waits.
    const s3 = await share(m, { owner: key });
    expect(shareStateFor(ok((await owner("draft", key, s3.grantId)).body), here)).toEqual({ state: "waiting" });
  });

  it("a clarifying question through the connector leads to answering it, not to starting over", async () => {
    const m = await load();
    portfolio(m, "cash_and_caution", (s) => s.setDiscoveryNotDiscussed("lossAbility"));
    const s = await share(m);
    const { decision } = await propose(s.token!);
    expect(decision.isError).toBe(false);
    const r = (await owner("draft", s.owner, s.grantId)).body.result!;
    expect(r.allocation).toMatchObject({ outcome: "ask", addable: false });
    expect(r.drafts).toEqual([]);
    const { proposalStep, questionHref } = await import("@/components/copilot/proposalStep");
    const q = r.allocation!.question!.text;
    // Signed out, with Use in Claude available: the question's answer comes first, not Continue in Claude or a new run.
    expect(proposalStep(null, { question: { text: q, viaConnector: true }, connector: true })).toMatchObject({ key: "answer", label: "Answer the question", note: expect.stringMatching(/then share the engagement with Claude again to continue\.$/) });
    expect(questionHref(q, r.allocation!.objectiveRefs)).toBe("/engagement/client/goals#dq-lossAbility");
  });
});

describe("finding 6: Connect Claude takes the visitor to Claude, with the address and their question", () => {
  it("one action opens Claude's Connectors page and copies the address, with a fallback; registration and the question are explained", async () => {
    const { CLAUDE_CONNECTORS_URL, claudePrompt } = await import("@/components/connector/useConnector");
    expect(CLAUDE_CONNECTORS_URL).toBe("https://claude.ai/customize/connectors");
    expect(claudePrompt(null)).toBe("Prepare an allocation proposal with Stratovell for the engagement I shared.");
    expect(claudePrompt("  Which holdings have the most concentration risk?  ")).toBe("Prepare an allocation proposal with Stratovell for the engagement I shared. Also: Which holdings have the most concentration risk?");
    // #123 (owner's request): setup and shares live on Stratovell AI, in the Claude connection panel.
    const panel = fs.readFileSync("src/components/connector/ClaudeConnection.tsx", "utf8");
    // The live Claude web test (3 Dec 2026): copy first, while this page has focus, then open Claude's tab
    // (tests/liveClaudeFixes.test.ts covers the order under Chrome's focus rule).
    expect(panel).toMatch(/const copied = await \(deps\.copy \?\? copyText\)\(address\);\n\s*const tab = \(deps\.open \?\? \(\(url: string\) => window\.open\(url, "_blank"\)\)\)\(CLAUDE_CONNECTORS_URL\);/);
    expect(panel).toMatch(/Your browser didn't allow copying\. The address is selected in the box below: press Ctrl\+C \(Cmd\+C on a Mac\), then paste it in Claude\./);
    expect(panel).toMatch(/choose <strong>Register automatically<\/strong>, and leave <strong>Advanced settings<\/strong> \(OAuth Client ID and Secret\) empty: Stratovell registers Claude itself\./);
    expect(panel).toMatch(/href=\{`\/engagement\/proposal\?share=\$\{encodeURIComponent\(s\.id\)\}`\}/);
    // Codex re-review of #125, finding 1: the typed question stays on this page; it never goes into a URL.
    const start = fs.readFileSync("src/components/copilot/ProposalStart.tsx", "utf8");
    expect(start).toMatch(/const prompt = claudePrompt\(p\.question\);/);
    expect(start).not.toMatch(/\/use-in-claude|\?q=/);
    expect(fs.readFileSync("src/components/layout/SampleBanner.tsx", "utf8")).toMatch(/href="\/engagement\/proposal"[^>]*data-testid="sample-use-in-claude"/);
  });

  it("earlier Use in Claude links open Stratovell AI: setup there, and a share's update in place", async () => {
    const cfg = (await import("../next.config")).default;
    const redirects = await cfg.redirects!();
    // Task 3, then Task 7: Stratovell AI is part of the one Proposal screen; the addresses go straight there.
    expect(redirects).toEqual(expect.arrayContaining([
      { source: "/use-in-claude", destination: "/engagement/proposal", permanent: false },
      { source: "/use-in-claude/share", destination: "/engagement/proposal?update=1", permanent: false },
      { source: "/copilot", destination: "/engagement/proposal", permanent: false },
      { source: "/engagement/proposal/claude", destination: "/engagement/proposal", permanent: false },
    ]));
    expect(fs.existsSync("src/app/use-in-claude")).toBe(false);
    expect(fs.readFileSync("src/app/client-objectives/page.tsx", "utf8")).toMatch(/proposalHref = share \? `\/engagement\/proposal\?share=\$\{encodeURIComponent\(share\)\}&update=1`/);
    // Task 5: one share control, on Stratovell AI. Client objectives only continues there (the deep link still focuses it).
    expect(fs.readFileSync("src/app/client-objectives/page.tsx", "utf8")).not.toMatch(/Share the updated brief/);
    expect(fs.existsSync("src/components/connector/ShareUpdate.tsx")).toBe(false);
    const page = fs.readFileSync("src/components/proposal/ProposalStage.tsx", "utf8"); // Task 9: the screen /copilot opens
    expect(page).toMatch(/update=\{params\?\.get\("update"\) === "1"\}/);
    for (const f of ["src/components/copilot/CopilotWorkspace.tsx", "src/components/copilot/ProposalStart.tsx", "src/components/layout/SampleBanner.tsx", "src/components/landing/ConnectorCta.tsx", "src/app/client-objectives/page.tsx"])
      expect(fs.readFileSync(f, "utf8"), f).not.toMatch(/href=["{`]+\/use-in-claude/);
  });
});
