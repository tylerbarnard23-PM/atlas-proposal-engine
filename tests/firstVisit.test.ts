import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import * as fs from "node:fs";
import * as path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { HostedInfo } from "@/server/hosted/hosted";

// #123: the first visit (the public introduction) and the hosted Stratovell AI page's first screen. Fictional data.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("./support/liveStore")).liveCreate }));
vi.hoisted(() => {
  const data = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), clear: () => data.clear(), key: () => null, length: 0 },
    location: { search: "", href: "http://localhost/", pathname: "/", hash: "" },
    history: { pushState() {}, replaceState() {} },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return true;
    },
  };
});

const SRC = path.join(__dirname, "..", "src");
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

describe("the public introduction at /", () => {
  it("is server-rendered with the product story, Upload client statements first (then manual entry and the sample) and Use in Claude", async () => {
    const src = fs.readFileSync(path.join(SRC, "app", "page.tsx"), "utf8");
    expect(src).not.toMatch(/^"use client"/m); // a server component: crawlers get the content
    const { default: Landing } = await import("@/app/page");
    const html = renderToStaticMarkup(React.createElement(Landing));
    const t = text(html);
    expect(t).toMatch(/From a client's goals and holdings to a proposal you approve\./);
    expect(html).toContain('data-testid="try-sample"');
    expect(t).toContain("Try a fictional sample");
    // Statement-first onboarding: a new visitor gets Upload client statements, Enter holdings manually and Try a fictional
    // sample, in that order. Final usability task 8b: the Claude section's one call to action appears only once Use in
    // Claude is known to be available (review fix round 1; tests/landing/oneClaudePath.test.ts), so the page as served
    // has these three and nothing else.
    expect(t).toMatch(/Upload client statements.*Enter holdings manually.*Try a fictional sample/);
    expect(html.match(/<(a|button)\b(?![^>]*href="#)/g) ?? []).toHaveLength(3); // besides the page's own section links
    expect(html).not.toContain("data-claude-cta");
    for (const step of ["Review the client's goals and holdings", "Consider Claude's proposed allocation", "Approve what the client should see", "Issue the proposal"]) expect(t).toContain(step);
    expect(t).toMatch(/Illustrative example · fictional figures · not advice/);
    // Launch: the Console API key option appears only where the site offers hosted analysis (known after load).
    expect(t).not.toMatch(/In Stratovell, with your Claude Console API key/);
    expect(t).toMatch(/Use in Claude, with your Claude plan/);
    expect(html).toMatch(/data-testid="connector-status"[^>]*>Not available yet/);
    expect(html).not.toContain('data-testid="use-in-claude"');
    expect(t).toMatch(/Start from the client in Stratovell, which shows what you'll share and your next step\./);
    expect(t).toMatch(/Never shared: your private discovery notes, original statements, or names and account numbers\./);
  });

  it("holds no workspace data: no sample client, advisor or firm from the app, and the resume action waits for the browser", async () => {
    const { default: Landing } = await import("@/app/page");
    const html = renderToStaticMarkup(React.createElement(Landing));
    const { SEED_CLIENT, SEED_ADVISOR } = await import("@/data/seedClient");
    for (const s of [SEED_CLIENT.fullName, SEED_CLIENT.preferredName!, SEED_ADVISOR.name, SEED_ADVISOR.email]) expect(html).not.toContain(s);
    expect(html).not.toContain('data-testid="resume-engagement"');
  });

  it("is indexable with public metadata; app pages are not", async () => {
    const { metadata } = await import("@/app/page");
    expect(metadata.robots).toEqual({ index: true, follow: true });
    expect(metadata.alternates?.canonical).toBe("/");
    expect(metadata.openGraph).toMatchObject({ type: "website", siteName: "Stratovell" });
    const { PUBLIC_DESCRIPTION } = await import("@/domain/publicSite");
    expect(metadata.description).toBe(PUBLIC_DESCRIPTION);
    expect(PUBLIC_DESCRIPTION).toMatch(/fictional household/);
    const layout = await import("@/app/layout");
    expect(layout.metadata.robots).toEqual({ index: false, follow: false });
    expect(String(layout.metadata.metadataBase)).toBe("https://atlas-proposal-engine.vercel.app/");
  });

  it("robots.txt and the sitemap list only the public page; the API is never crawled", async () => {
    const robots = (await import("@/app/robots")).default();
    expect(robots.rules).toEqual([{ userAgent: "*", allow: "/", disallow: ["/api/"] }]);
    expect(robots.sitemap).toBe("https://atlas-proposal-engine.vercel.app/sitemap.xml");
    expect((await import("@/app/sitemap")).default().map((e) => e.url)).toEqual(["https://atlas-proposal-engine.vercel.app/"]);
  });

  it("the public origin is the production address unless an https origin is configured", async () => {
    const { publicOrigin } = await import("@/domain/publicSite");
    expect(publicOrigin({}).href).toBe("https://atlas-proposal-engine.vercel.app/");
    expect(publicOrigin({ STRATOVELL_PUBLIC_ORIGIN: "https://stratovell.example/path" }).href).toBe("https://stratovell.example/");
    expect(publicOrigin({ STRATOVELL_PUBLIC_ORIGIN: "http://hosted.localhost:3975" }).href).toBe("https://atlas-proposal-engine.vercel.app/");
    // Dual-domain migration: the allowlist's first address is the primary one (canonical metadata, sitemap, robots).
    const both = { STRATOVELL_PUBLIC_ORIGIN: "https://atlas-proposal-engine.vercel.app", STRATOVELL_PUBLIC_ORIGINS: "https://stratovell.vercel.app,https://atlas-proposal-engine.vercel.app" };
    expect(publicOrigin(both).href).toBe("https://stratovell.vercel.app/");
    expect(publicOrigin({ ...both, STRATOVELL_PUBLIC_ORIGINS: "http://stratovell.vercel.app,https://atlas-proposal-engine.vercel.app" }).href, "an http primary is ignored").toBe("https://atlas-proposal-engine.vercel.app/");
  });

  it("the dashboard moved to /dashboard; the introduction and the sample pages sit outside the app shell", async () => {
    // Task 3: Home is the top bar's wordmark; no stage, section or Firm page is the introduction. Multiple clients: Home is
    // the client list, and the dashboard is one engagement's overview.
    const { HOME, ENGAGEMENT_OVERVIEW, STAGE_SECTIONS, FIRM_PAGES, legacyTarget } = await import("@/lib/legacyRoutes");
    expect(HOME).toBe("/clients");
    expect(ENGAGEMENT_OVERVIEW).toBe("/dashboard");
    expect([...Object.values(STAGE_SECTIONS).flat().map((s) => s.legacy), ...FIRM_PAGES.map((p) => p.href)]).not.toContain("/");
    expect(legacyTarget("/", "")).toBe("/");
    expect(fs.existsSync(path.join(SRC, "app", "dashboard", "page.tsx"))).toBe(true);
    const shell = fs.readFileSync(path.join(SRC, "components", "layout", "AppShell.tsx"), "utf8");
    expect(shell).toMatch(/pathname === "\/" \|\| pathname === "\/clients" \|\| pathname\?\.startsWith\("\/sample\/"\)/);
    for (const f of [["components", "layout", "Topbar.tsx"], ["components", "engagement", "StageNav.tsx"]]) expect(fs.readFileSync(path.join(SRC, ...f), "utf8")).not.toMatch(/href="\/"/);
  });
});

const session = (over: Partial<NonNullable<HostedInfo["session"]>> = {}) =>
  ({ status: "active", message: "", provider: "anthropic", id: "s", armedAt: null, expiresAt: null, limits: { minutes: 30, runs: 3, requests: 10, usd: 5, activeRuns: 1 }, used: { runs: 0, requests: 0, attempts: 0, spentUsd: 0, retainedUsd: 0, committedUsd: 0 }, remaining: { runs: 3, requests: 10, usd: 5 }, runInProgress: false, nextRequestUsd: 0.42, history: [], ...over }) as NonNullable<HostedInfo["session"]>;
const conn = (status: string) => ({ status, label: status, message: "", savedAt: null, verifiedAt: null }) as NonNullable<HostedInfo["connection"]>;
const info = (over: Partial<HostedInfo> = {}): HostedInfo => ({
  available: true,
  message: null,
  provider: "anthropic",
  model: "claude-opus-5-5",
  signIn: { github: true, dev: false },
  user: { login: "advisor-a", provider: "github" },
  connection: conn("saved"),
  session: session(),
  ceilings: { minutes: 30, runs: 3, requests: 10, usd: 5 },
  minimumUsd: 2.71,
  ...over,
});

describe("the hosted Stratovell AI page's one primary action", () => {
  it("follows the advisor's state: connect, add the key, set a spending limit, prepare, review", async () => {
    const { proposalStep, CONNECT_NOTE } = await import("@/components/copilot/proposalStep");
    const cases: [string, HostedInfo | null, string, string | null][] = [
      ["checking", null, "checking", null],
      ["unavailable", info({ available: false, message: "Claude isn't connected on this site yet." }), "unavailable", null],
      ["signed out", info({ user: null, connection: null, session: null }), "connect", "Connect with an API key"],
      ["no key", info({ connection: conn("none"), session: null }), "key", "Add your API key"],
      ["rejected key", info({ connection: conn("rejected") }), "key", "Add your API key"],
      ["unreadable key", info({ connection: conn("unreadable") }), "key", "Add your API key"],
      ["no session", info({ session: null }), "limit", "Set a spending limit"],
      ["unarmed", info({ session: session({ status: "unarmed" }) }), "limit", "Set a spending limit"],
      ["stopped", info({ session: session({ status: "stopped" }) }), "limit", "Set a spending limit"],
      ["expired", info({ session: session({ status: "expired" }) }), "limit", "Set a spending limit"],
      ["exhausted", info({ session: session({ status: "exhausted" }) }), "limit", "Set a spending limit"],
      ["in progress", info({ session: session({ runInProgress: true }) }), "busy", "Preparing…"],
      ["ready", info(), "prepare", "Prepare proposal"],
      ["test provider", info({ provider: "fake", connection: conn("none") }), "prepare", "Prepare proposal (test provider)"],
    ];
    for (const [name, h, key, label] of cases) expect(proposalStep(h), name).toMatchObject({ key, label });
    expect(proposalStep(info({ user: null })).note).toBe(CONNECT_NOTE);
    expect(CONNECT_NOTE).toMatch(/sign in with GitHub.*Anthropic API key.*billed to your Anthropic account.*spending limit/);
    expect(proposalStep(info({ session: session({ status: "stopped" }) })).note).toMatch(/^Your last session was stopped\./);
    // A draft back takes precedence, even when the session has ended. #123 part 2: a draft returned through Use in
    // Claude needs no sign-in here, so it takes precedence for a signed-out visitor too.
    expect(proposalStep(info(), { review: true })).toMatchObject({ key: "review", label: "Review proposal" });
    expect(proposalStep(info({ session: session({ status: "expired" }) }), { review: true }).key).toBe("review");
    expect(proposalStep(info({ user: null }), { review: true }).key).toBe("review");
    // With Use in Claude available: Connect Claude leads for anyone not on the API-key path; that path is kept.
    const { CLAUDE_NOTE } = await import("@/components/copilot/proposalStep");
    expect(proposalStep(info({ user: null, connection: null, session: null }), { connector: true })).toMatchObject({ key: "claude", label: "Connect Claude", note: CLAUDE_NOTE });
    expect(proposalStep(null, { connector: true }).key).toBe("claude");
    expect(proposalStep(info({ available: false, message: "x", user: null }), { connector: true }).key).toBe("claude");
    expect(CLAUDE_NOTE).toMatch(/no GitHub account and no API key/);
    expect(proposalStep(info({ session: null }), { connector: true }).key).toBe("limit");
    expect(proposalStep(info(), { connector: true }).key).toBe("prepare");
  });

  // Codex review of #124, finding 3: the next step after a result never disappears.
  it("after a result: Review proposal, then Answer the question for a clarification, then Review and approve once added", async () => {
    const { proposalStep, questionHref } = await import("@/components/copilot/proposalStep");
    const ask = { text: 'Please discuss "Ability to absorb losses" with the client and record it.' };
    expect(proposalStep(info(), { question: ask })).toMatchObject({ key: "answer", label: "Answer the question", note: expect.stringContaining("Ability to absorb losses") });
    expect(proposalStep(info(), { question: ask }).note).toMatch(/Record it in Client objectives, then prepare the proposal again\.$/);
    expect(questionHref(ask.text)).toBe("/engagement/client/goals#dq-lossAbility");
    expect(questionHref("Which should guide the allocation?", ["liquidity"])).toBe("/engagement/client/goals#dq-liquidity");
    expect(questionHref("Which should guide the allocation?")).toBe("/engagement/client/goals");
    // Adding makes the preview itself stale (the workspace changed), but what was added still needs approval.
    expect(proposalStep(info(), { added: { pending: 3 } })).toMatchObject({ key: "approve", label: "Review and approve", note: expect.stringMatching(/^3 actions are in the working draft, unapproved\./) });
    expect(proposalStep(info(), { added: { pending: 1 } }).note).toMatch(/^1 action is in the working draft/);
    // Everything added is approved (or rejected): back to the ordinary next step.
    expect(proposalStep(info(), { added: { pending: 0 } }).key).toBe("prepare");
    // Precedence: a current draft first, then its question, then approval of what was added earlier.
    expect(proposalStep(info(), { review: true, added: { pending: 2 } }).key).toBe("review");
    expect(proposalStep(info(), { question: ask, added: { pending: 2 } }).key).toBe("answer");
    // #123 part 2: a result returned through Use in Claude needs no sign-in here, so its next step comes first.
    expect(proposalStep(info({ user: null }), { added: { pending: 2 } }).key).toBe("approve");
    expect(proposalStep(info({ user: null }), { question: ask }).key).toBe("answer");
  });

  it("the page computes those steps from the result, the workspace and what was added here; unrelated edits still make an unadded preview stale", () => {
    const page = fs.readFileSync(path.join(SRC, "components", "copilot", "CopilotWorkspace.tsx"), "utf8");
    expect(page).toMatch(/const reviewReady = !!\(result\?\.allocation && result\.allocation\.addable && !stale\);/);
    expect(page).toMatch(/const addedPendingIds = \[\.\.\.addedHere\]\.filter\(\(id\) => state\.recommendations\.some\(\(r\) => r\.id === id && !r\.approvedByAdvisor && r\.status !== "excluded"\)\);/);
    // A question stays the next step while current; advisor UX phase 1: also once answered on its card after coming
    // through Use in Claude (sharing the answer is then the step). Any other stale question isn't one.
    expect(page).toMatch(/const asking = result\?\.allocation\?\.outcome === "ask" && result\.allocation\.question \? result\.allocation\.question : null;/);
    // Codex's review of 54743d3 (finding 4): sharing the answer follows an actual answer to the displayed question, not staleness.
    expect(page).toMatch(/const answeredHere = !!askingRows && answeredRows\(askingRows, asking!\.about\?\.factsWhenAsked\)\.length > 0;/);
    expect(page).toMatch(/const answeredForShare = answeredHere && !!fromShare;/);
    // Task 6: a question that came through a share stays while its card handles the answer and its sharing.
    expect(page).toMatch(/const askNow = asking && \(!stale \|\| answeredForShare \|\| !!cardShare\) \? asking : null;/);
    expect(page).toMatch(/href: reviewHref\(addedPendingIds\)/);
    // The stale rule itself is unchanged: any change of client, alternative or input revision.
    expect(page).toMatch(/const stale = result \? result\.context\.inputRevision !== context\.inputRevision \|\| result\.context\.alternativeId !== context\.alternativeId \|\| result\.context\.clientId !== context\.clientId : false;/);
  });

  it("a question survives sign-in in this tab only, and is taken back once", async () => {
    const { savePendingQuestion, takePendingQuestion, PENDING_QUESTION_KEY } = await import("@/components/copilot/pendingQuestion");
    const data = new Map<string, string>();
    const s = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
    savePendingQuestion("  Which holdings have the most concentration risk?  ", s);
    expect(data.get(PENDING_QUESTION_KEY)).toBe("Which holdings have the most concentration risk?");
    expect(takePendingQuestion(s)).toBe("Which holdings have the most concentration risk?");
    expect(takePendingQuestion(s)).toBeNull();
    savePendingQuestion("x".repeat(3000), s);
    expect(takePendingQuestion(s)).toHaveLength(2000);
    savePendingQuestion("   ", s);
    expect(data.has(PENDING_QUESTION_KEY)).toBe(false);
    const page = fs.readFileSync(path.join(SRC, "components", "proposal", "ProposalStage.tsx"), "utf8"); // Task 9: the screen /copilot opens
    expect(page).toMatch(/takePendingQuestion\(\)/);
    expect(page).toMatch(/params\?\.get\("q"\) \?\? kept/);
  });

  async function card(h: HostedInfo | null, extra: Partial<import("@/components/copilot/ProposalStart").ProposalStartProps> = {}) {
    const { ProposalStart } = await import("@/components/copilot/ProposalStart");
    return renderToStaticMarkup(
      React.createElement(ProposalStart, {
        info: h,
        onChanged: () => {},
        clientName: "Fictional Allocation Client",
        briefLine: "Objectives not reviewed yet",
        inSample: false,
        claude: { status: { available: false, mcpUrl: null }, shares: [], refresh: () => {}, current: null, here: { clientId: "cli_x", alternativeId: "alt_x", sampleMode: false, drafts: [] }, updating: null, setUpdating: () => {}, viewing: null, onStopped: () => {} },
        work: { pendingApproval: 0, toIssue: false, issued: false },
        scope: { count: 1, total: 1, text: "1 account: Fictional Taxable Account" },
        question: "Which holdings have the most concentration risk?",
        onPrepare: () => {},
        preparing: false,
        after: {},
        sample: { inPlace: true, onRun: () => {} },
        details: React.createElement("p", null, "details"),
        ...extra,
      })
    );
  }

  it("a signed-out visitor sees the heading, the client once, Connect with an API key with its one-line note, and a quiet sample", async () => {
    const html = await card(info({ user: null, connection: null, session: null }));
    const t = text(html);
    expect(t).toMatch(/Create a proposal with Claude/);
    expect(html.match(/Fictional Allocation Client/g)).toHaveLength(1);
    expect(t).toMatch(/Fictional Allocation Client · 1 account included · Objectives not reviewed yet/);
    expect(html).toMatch(/data-testid="proposal-primary"[^>]*>[^<]*Connect with an API key|data-testid="proposal-primary"[\s\S]{0,400}Connect with an API key/);
    expect(t).toMatch(/You'll sign in with GitHub, then add your own Anthropic API key/);
    expect(t).not.toMatch(/Sign in with GitHub to use Claude/); // credentials are explained before any sign-in button
    expect(html).toMatch(/data-testid="proposal-sample"[^>]*>See a fictional sample answer \(no sign-in\)/);
    expect(t).toMatch(/Use in Claude with your Claude plan: not available yet/);
    expect(html).toMatch(/<details[^>]*data-testid="proposal-details"/);
  });

  it("the client line counts the included accounts; the names are in the details", async () => {
    const { includedAccounts } = await import("@/components/copilot/ProposalStart");
    expect(includedAccounts({ count: 14, total: 14 })).toBe("All 14 accounts included");
    expect(includedAccounts({ count: 2, total: 14 })).toBe("2 of 14 accounts included");
    expect(includedAccounts({ count: 1, total: 1 })).toBe("1 account included");
    expect(includedAccounts({ count: 0, total: 3 })).toBe("No accounts included");
  });

  it("the sample link opens the fictional sample first when this browser holds the advisor's own client", async () => {
    const html = await card(info({ user: null }), { sample: { inPlace: false, onRun: () => {} } });
    const link = html.match(/<a[^>]*data-testid="proposal-sample"[^>]*>/)?.[0] ?? "";
    expect(link).toContain('href="/sample/open?next=/engagement/proposal"');
  });

  it("each setup step is done in place: the key form, then the spending limit", async () => {
    const key = await card(info({ connection: conn("none"), session: null }));
    expect(key).toContain('data-testid="hosted-key-input"');
    expect(key).toMatch(/type="password"/);
    const limit = await card(info({ session: null }));
    expect(limit).toContain('data-testid="hosted-start"');
    expect(limit).toContain('data-testid="hosted-allowance-confirm"');
  });

  it("ready: Prepare proposal is primary, with the data-sharing and cost summary beside it", async () => {
    const html = await card(info());
    expect(html).toMatch(/data-testid="proposal-primary"[\s\S]{0,600}Prepare proposal/);
    const t = text(html);
    expect(t).toMatch(/never your private discovery notes, names or original statements/);
    expect(t).toMatch(/estimated USD 0\.42; this session has 3 analyses and USD 5\.00 left\. Nothing is added or approved until you choose\./);
    expect(html).toContain('data-testid="hosted-stop"');
  });

  it("a returned draft: Review proposal is primary", async () => {
    const html = await card(info(), { after: { review: { onReview: () => {} } } });
    expect(html).toMatch(/data-step="review"/);
    expect(html).toMatch(/data-testid="proposal-primary"[\s\S]{0,600}Review proposal/);
  });

  it("a clarifying question links to where it is answered; added actions link to their approval", async () => {
    const q = await card(info(), { after: { question: { text: 'Please discuss "Ability to absorb losses" with the client and record it.', href: "/client-objectives#dq-lossAbility" } } });
    expect(q).toMatch(/data-step="answer"/);
    expect(q.match(/<a[^>]*data-testid="proposal-primary"[^>]*>/)?.[0]).toContain('href="/client-objectives#dq-lossAbility"');
    expect(text(q)).toMatch(/Answer the question/);
    const { reviewHref } = await import("@/copilot/request");
    const added = await card(info(), { after: { added: { pending: 2, href: reviewHref(["rec_a", "rec_b"]) } } });
    expect(added).toMatch(/data-step="approve"/);
    expect(added.match(/<a[^>]*data-testid="proposal-primary"[^>]*>/)?.[0]).toContain('href="/engagement/proposal?step=review&amp;view=draft&amp;focus=rec_a,rec_b"');
    expect(text(added)).toMatch(/Review and approve/);
  });
});

describe("Stratovell AI with Use in Claude (#123: connection and sharing folded in)", () => {
  const on = { available: true, mcpUrl: "https://fictional.example/api/mcp", grantHours: 24 };
  const here = { clientId: "cli_x", alternativeId: "alt_x", sampleMode: true, drafts: [] };
  const later = new Date(Date.now() + 3600_000).toISOString();
  const shareView = (over: Record<string, unknown> = {}) => ({
    id: "grant_1",
    clientName: "Claude",
    claude: true,
    engagement: { clientId: "client_m", alternativeId: "alt_m", alternativeName: "Active proposal", scopeAccountIds: null, inputRevision: "r", fromSample: true, shareSalt: "a".repeat(32) },
    createdAt: new Date().toISOString(),
    expiresAt: later,
    hasDraft: false,
    revision: 1,
    revisionMode: "tracked",
    sharedAt: new Date().toISOString(),
    contentHash: "h",
    retrieved: null,
    decision: null,
    draftProvenance: null,
    timeline: [{ kind: "shared", revision: 1, at: new Date().toISOString() }],
    ...over,
  });
  async function page(over: Record<string, unknown> = {}, h: HostedInfo | null = info({ user: null, connection: null, session: null })) {
    const { ProposalStart } = await import("@/components/copilot/ProposalStart");
    const base = {
      info: h,
      onChanged: () => {},
      clientName: "Harrow household",
      briefLine: "All 12 required discovery questions complete",
      inSample: true,
      scope: { count: 14, total: 14, text: "All accounts" },
      question: "",
      onPrepare: () => {},
      preparing: false,
      after: {},
      sample: { inPlace: true, onRun: () => {} },
      claude: { status: on, shares: [] as unknown[], refresh: () => {}, current: null, here, updating: null, setUpdating: () => {}, viewing: null, onStopped: () => {} },
      work: { pendingApproval: 0, toIssue: false, issued: false },
      details: null,
    };
    const props = { ...base, ...over, claude: { ...base.claude, ...((over.claude as object) ?? {}) } };
    return renderToStaticMarkup(React.createElement(ProposalStart, props as never));
  }

  it("shows the client and one primary action, Connect Claude, with the steps open while nothing is shared", async () => {
    const html = await page();
    const t = text(html);
    expect(t).toMatch(/Harrow household \(fictional sample\) · All 14 accounts included · All 12 required discovery questions complete/);
    expect(html.match(/data-testid="proposal-primary"/g)).toHaveLength(1);
    expect(html).toMatch(/data-step="claude"/);
    expect(html).toMatch(/data-testid="proposal-primary"[\s\S]{0,400}Connect Claude/);
    expect(html).toMatch(/<details[^>]*open=""[^>]*data-testid="use-in-claude-steps"/);
    expect(html).toContain('value="https://fictional.example/api/mcp"');
    expect(t).toMatch(/Nothing shared from this browser/);
    // The API-key path sits under Other connection options, collapsed.
    expect(html).toMatch(/<details[^>]*data-testid="proposal-other-options"/);
    expect(html).not.toMatch(/<details[^>]*open=""[^>]*data-testid="proposal-other-options"/);
    expect(t).toMatch(/Other connection options Your own Anthropic API key\./);
  });

  it("while a share is active, Stop sharing stays visible, outside any collapsed section", async () => {
    const html = await page({ claude: { shares: [shareView()], current: { id: "grant_1", hasDraft: false, changed: false, expiresAt: later } } });
    expect(html).toMatch(/data-step="share"/);
    expect(text(html)).toMatch(/Update 1 saved in Stratovell at/);
    expect(text(html)).toMatch(/1 active share from this browser/);
    const stop = html.indexOf('data-testid="use-in-claude-stop"');
    const steps = html.indexOf('data-testid="use-in-claude-steps"');
    expect(stop).toBeGreaterThan(0);
    expect(stop).toBeLessThan(steps); // the share list comes before the (now collapsed) connection steps
    expect(html).not.toMatch(/<details[^>]*open=""[^>]*data-testid="use-in-claude-steps"/);
    expect(text(html)).toMatch(/“Prepare an allocation proposal with Stratovell for the engagement I shared\.”/);
  });

  it("a returned draft, a changed engagement and an issued proposal each lead to their own step", async () => {
    const decided = { hasDraft: true, decision: { revision: 1, at: later, verified: true, kind: "proposal" }, draftProvenance: "verified" };
    const review = await page({ claude: { shares: [shareView(decided)], current: { id: "grant_1", hasDraft: true, changed: false, expiresAt: later } } });
    expect(text(review)).toMatch(/Proposal returned for update 1/);
    expect(review.match(/<a[^>]*data-testid="proposal-primary"[^>]*>/)?.[0]).toContain('href="/engagement/proposal?share=grant_1"');
    // Task 5: a changed engagement is shared from the one share control: checks, consent beside the one button.
    const update = await page({ claude: { shares: [shareView(decided)], current: { id: "grant_1", hasDraft: true, changed: true, expiresAt: later } } });
    expect(update).toMatch(/data-step="share"/);
    expect(text(update)).toMatch(/Changes not yet shared/);
    expect(update.match(/data-testid="share-control"/g)).toHaveLength(1);
    expect(update.match(/>Share the update</g)).toHaveLength(1);
    expect(update).toContain('data-testid="share-consent"');
    expect(update).not.toContain("Share the update with Claude");
    // The connection list never repeats the control's status or action for the same share; another share shows its
    // own server-confirmed status.
    expect(text(update)).not.toMatch(/Draft returned|No draft yet/);
    expect(update.match(/<li[^>]*data-share="grant_1"[\s\S]*?<\/li>/)?.[0]).not.toContain("use-in-claude-review");
    const two = await page({ claude: { shares: [shareView(decided), shareView({ ...decided, id: "grant_2" })], current: { id: "grant_1", hasDraft: true, changed: true, expiresAt: later } } });
    const row2 = two.match(/<li[^>]*data-share="grant_2"[\s\S]*?<\/li>/)?.[0] ?? "";
    expect(text(row2)).toMatch(/Proposal returned for update 1/);
    expect(row2).toContain('href="/engagement/proposal?share=grant_2"');
    // The ?update=1 deep link focuses the same control; it never opens a second panel.
    const focused = await page({ claude: { shares: [shareView(decided)], current: { id: "grant_1", hasDraft: true, changed: true, expiresAt: later }, updating: "grant_1" } });
    expect(focused.match(/data-testid="share-control"/g)).toHaveLength(1);
    expect(focused).not.toContain("share-update-panel");
    // A share whose review link names it but that this browser no longer holds reads as ended, with Reconnect.
    const ended = await page({ claude: { shares: [], current: null, viewing: "grant_gone" } });
    expect(text(ended)).toMatch(/Sharing stopped or expired/);
    expect(ended.match(/<button[^>]*data-testid="proposal-primary"[^>]*>[\s\S]*?<\/button>/)?.[0]).toMatch(/Reconnect Claude/);
    const issue = await page({ work: { pendingApproval: 0, toIssue: true, issued: false } });
    expect(issue.match(/<a[^>]*data-testid="proposal-primary"[^>]*>/)?.[0]).toContain('href="/engagement/deliver/review"');
    // Task 9: with nothing Claude hasn't seen, the step after issuing is Stop sharing (unshared changes lead to the share control).
    const stop = await page({ claude: { shares: [shareView()], current: { id: "grant_1", hasDraft: true, changed: false, expiresAt: later } }, work: { pendingApproval: 0, toIssue: false, issued: true } });
    expect(stop).toMatch(/data-step="stop_sharing"/);
  });

  it("Task 9 screen review: with Claude connected to this engagement, the sample link is gone (it starts nothing here)", async () => {
    const shared = await page({ claude: { shares: [shareView()], current: { id: "grant_1", hasDraft: false, changed: false, expiresAt: later } } });
    expect(shared).not.toContain('data-testid="proposal-sample"');
    const fresh = await page({ claude: { shares: [], current: null } });
    expect(fresh).toContain('data-testid="proposal-sample"');
  });

  it("Codex's re-review of d2945da: the share being viewed is marked Currently viewing, and only that row", async () => {
    const two = [shareView({ id: "grant_a", hasDraft: true }), shareView({ id: "grant_b", hasDraft: true })];
    const html = await page({ claude: { shares: two, current: { id: "grant_a", hasDraft: true, changed: false, expiresAt: later }, viewing: "grant_a" } });
    expect(html.match(/data-testid="use-in-claude-viewing"/g)).toHaveLength(1);
    const rowA = html.slice(html.indexOf('data-share="grant_a"'), html.indexOf('data-share="grant_b"'));
    expect(rowA).toContain("Currently viewing");
    expect(rowA).toContain('data-viewing="true"');
    expect(rowA).toContain('data-testid="use-in-claude-stop"');
    expect(html.slice(html.indexOf('data-share="grant_b"'))).not.toContain("Currently viewing");
    // No review link open: no row is marked.
    expect(await page({ claude: { shares: two } })).not.toContain("Currently viewing");
  });

  it("where the site doesn't offer an API key, there are no Other connection options (launch: no unavailable option)", async () => {
    const html = await page({}, null);
    expect(html).toMatch(/data-step="claude"/);
    expect(html).not.toContain('data-testid="proposal-other-options"');
    expect(text(html)).not.toMatch(/API key isn't offered/);
  });
});
