import { ACCOUNT_TYPE_LABELS } from "@/domain/accountTaxonomy";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { load as loadStore, store, type M } from "../support/allocationFixture";
import { okafor, AAPL, NVDA, MSFT } from "../support/okaforFixture";

// UI polish PR 6, 8n (docs/roadmap/UI_POLISH_PR6_SHARING.md): the consent page and the in-app share step show what
// Claude receives as three short lists, Shared, Shared under a label and Never shared, and say each thing once. The
// payload, its masking and every consent check are unchanged. Rendered from the store with the fictional Okafor
// engagement, as the advisor sees it.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

const SALT = "fixed-test-salt-0000000000000000";
const T = "2026-12-24T09:00:00.000Z";

async function load() {
  const m = await loadStore();
  return { m, ...(await import("react-dom/server")), ...(await import("@/components/connector/SharePreview")), ...(await import("@/components/connector/shareBuild")), ...(await import("@/copilot/connectorInputs")) };
}
type L = Awaited<ReturnType<typeof load>>;

/** The Okafor engagement with its three concentrated positions recorded and one restriction written by the advisor. */
function okaforShared(m: M) {
  okafor(m, (s) => {
    // The three single stocks are stocks (the fixture's default type is a fund), and the account is recorded as taxable.
    m.useAtlasStore.setState({
      holdings: s.holdings.map((h) => (([AAPL, NVDA, MSFT] as string[]).includes(h.id) ? { ...h, assetType: "stock" } : h)) as never,
      accounts: s.accounts.map((a) => ({ ...a, taxTreatment: { value: "taxable", reviewedAt: T } })) as never,
    });
    store(m).setDiscoveryAnswer("concentrations", {
      positions: [
        { key: "AAPL", label: "Apple Inc.", intent: "keep", reasons: ["low_cost_basis"] },
        { key: "NVDA", label: "NVIDIA Corporation", intent: "reduce_gradually", reasons: [] },
        { key: "MSFT", label: "Microsoft Corporation", intent: "reduce_gradually", reasons: [], constraints: "Sell after the lock-up ends (fictional)." },
      ],
    });
  });
}

function rendered(l: L) {
  const build = l.buildShare(store(l.m) as never, SALT, false);
  const html = l.renderToStaticMarkup(React.createElement(l.SharePreview, { build, recipient: "Claude", grantHours: 24 }));
  return { build, html };
}

/** The text the advisor reads, without the collapsed exact data and the sharing-mode chooser above the lists. */
function consentText(html: string): string {
  const lists = html.slice(html.indexOf("What Claude will receive"));
  return lists
    .replace(/<details[\s\S]*?<\/details>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&ldquo;|&rdquo;|&quot;|[“”]/g, '"')
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** The text of one element, found by its test id (the element's own tag, through its matching close). */
function section(html: string, id: string): string {
  const at = html.indexOf(`data-testid="${id}"`);
  if (at < 0) return "";
  const open = html.lastIndexOf("<", at);
  const tag = html.slice(open + 1).match(/^[a-z0-9]+/)![0];
  let depth = 0;
  const re = new RegExp(`<${tag}[\\s>]|</${tag}>`, "g");
  re.lastIndex = open;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[0].startsWith("</") ? -1 : 1;
    if (depth === 0) return consentText(`What Claude will receive ${html.slice(open, m.index + m[0].length)}`).replace(/^What Claude will receive /, "");
  }
  return "";
}
const count = (hay: string, needle: string) => hay.split(needle).length - 1;
const BASELINE_WORDS = 445; // the same engagement on d833ed4 (docs/roadmap/UI_POLISH_PR6_SHARING.md)

describe("8n: the Okafor consent text", () => {
  let l: L;
  beforeEach(async () => {
    vi.resetModules();
    l = await load();
    okaforShared(l.m);
  });
  afterEach(() => vi.restoreAllMocks());

  it("is shorter than before, in three lists: Shared, Shared under a label, Never shared", () => {
    const { html } = rendered(l);
    const text = consentText(html);
    if (process.env.MEASURE_OUT) require("node:fs").writeFileSync(process.env.MEASURE_OUT, `WORDS ${words(text)} CHARS ${text.length}\n${text}\n`);
    expect(words(text)).toBeLessThan(BASELINE_WORDS);
    for (const [id, title] of [["connector-shared", "Shared"], ["connector-masked", "Shared under a label"], ["connector-never", "Never shared"]]) {
      expect(html, id).toContain(`data-testid="${id}"`);
      expect(html, title).toContain(`>${title}</h3>`);
    }
  });

  it("names each account's type in words, not as Stratovell's internal key", () => {
    const shared = section(rendered(l).html, "connector-shared");
    expect(shared).toContain(`Account 1 (${ACCOUNT_TYPE_LABELS.brokerage}, USD)`);
    expect(shared).not.toMatch(/\((brokerage|ira_traditional|ira_roth),/);
  });

  it("still lists every never-shared fact, each once", () => {
    const text = consentText(rendered(l).html);
    expect(l.CONNECTOR_NEVER_SHARED).toHaveLength(12);
    for (const entry of l.CONNECTOR_NEVER_SHARED) expect(count(text, entry.replace(/"/g, '"')), entry).toBe(1);
  });

  it("says once what travels under a label instead of its name", () => {
    const masked = section(rendered(l).html, "connector-masked");
    for (const fact of ['"Account 1"', '"Holding 1"', "8% or 12% or more", "share-only IDs", "fingerprint", "stored encrypted"]) expect(masked, fact).toContain(fact);
    // A position outside the scope: its label is on the Never shared list (pinned by concentrationParity), so not here.
    expect(masked).not.toContain("Position N");
    expect(section(rendered(l).html, "connector-never")).toContain('"Position N"');
  });

  it("no Shared line repeats what the other two lists say", () => {
    const shared = section(rendered(l).html, "connector-shared");
    expect(shared).not.toMatch(/\bnever\b|isn't named|stay here|aren't shared|no names|Holding 2"…|encrypted/i);
    // What is shared, with its count and labels.
    expect(shared).toContain("13 reviewed answers");
    expect(shared).toContain("Account 1 (Taxable Brokerage, USD)");
    expect(shared).toContain("8 holdings");
    expect(shared).toContain("Concentrated positions: Holding 1 (12% or more); Holding 2 (12% or more); Holding 3 (12% or more)");
    expect(shared).toContain("Account 1 tax treatment: Taxable");
    expect(shared).toContain("0 actions (amounts only)");
  });

  it("keeps the free text word for word, with its warning", () => {
    const { html } = rendered(l);
    const free = section(html, "connector-free-text");
    expect(free).toContain('Security to retain: "Holding 1"');
    expect(free).toContain('Constraints on Holding 3: "Sell after the lock-up ends (fictional)."');
    expect(section(html, "connector-free-text-note")).toMatch(/if it mentions names or other personal details, those are shared too/);
  });

  it("keeps the share's limits and the exact data", () => {
    const { html, build } = rendered(l);
    const text = consentText(html);
    expect(text).toMatch(/24 hours/);
    expect(text).toMatch(/this browser and this engagement/);
    expect(text).toMatch(/Stop sharing|Stop it/);
    expect(text).toMatch(/nothing is added, approved or issued without you/);
    expect(html).toContain('data-testid="connector-exact"');
    expect(html).toContain(`&quot;${build.inputs.accounts[0].id}&quot;`);
  });
});

describe("8n: the parts that only some shares have", () => {
  let l: L;
  beforeEach(async () => {
    vi.resetModules();
    l = await load();
    okaforShared(l.m);
  });

  const withPreview = (over: Partial<import("@/copilot/connectorInputs").ConnectorPreview>) => {
    const { build } = rendered(l);
    const html = l.renderToStaticMarkup(React.createElement(l.SharePreview, { build: { ...build, preview: { ...build.preview, ...over } }, recipient: "Claude", grantHours: 24 }));
    return { html, shared: section(html, "connector-shared"), masked: section(html, "connector-masked") };
  };

  it("answers not reviewed yet: named on the brief line, once", () => {
    const { shared, html } = withPreview({ briefWithheld: ["Liquidity needs"] });
    expect(shared).toContain("Not reviewed yet, so shown to Claude as unknown: Liquidity needs");
    expect(count(consentText(html), "Liquidity needs")).toBe(1);
  });

  it("security-specific: the named holdings are on the Shared list, and the label list says they are the exception", () => {
    const { shared, masked } = withPreview({ mode: "security_specific", namedSecurities: [{ label: "Holding 1", name: "Apple Inc." }] });
    expect(shared).toContain("Named by you");
    expect(shared).toContain("Holding 1 as Apple Inc.");
    expect(masked).toMatch(/except the holdings you named/);
  });

  it("a concentrated position outside the scope is counted on the Shared list", () => {
    const { shared } = withPreview({ concentrations: [{ label: "Holding 1", band: "critical", outsideScope: false }, { label: "Position 1", band: "review", outsideScope: true }] });
    expect(shared).toContain("Holding 1 (12% or more); 1 position outside the scope");
    expect(shared).not.toContain("Position 1");
  });

  it("the approved list keeps its own price clause, the only never on the Shared list", () => {
    const { shared, masked } = withPreview({ approved: { count: 2, named: [] } });
    expect(masked).toContain('"Approved security 1"');
    expect(shared).toMatch(/2 securities from your approved list/);
    expect(shared).toMatch(/never the price or where it comes from/);
    expect(shared.match(/\bnever\b/gi)).toHaveLength(1);
  });

  it("the in-app share step shows its heading once: the collapsed summary, not the component's own", () => {
    const { build } = rendered(l);
    const html = l.renderToStaticMarkup(React.createElement(l.SharePreview, { build, recipient: "Claude", grantHours: 24, heading: false }));
    expect(html).not.toContain("What Claude will receive");
    for (const f of ["src/components/connector/ShareStatus.tsx", "src/components/engagement/QuestionCard.tsx"]) {
      expect(require("node:fs").readFileSync(f, "utf8"), f).toMatch(/<SharePreview build=\{[a-z.]+\} recipient="Claude" grantHours=\{[a-zA-Z.]+\} heading=\{false\} \/>/);
    }
    // The consent page keeps it.
    expect(require("node:fs").readFileSync("src/app/oauth/authorize/page.tsx", "utf8")).toMatch(/<SharePreview build=\{build\} recipient=\{[^}]+\} grantHours=\{check\.grantHours\} \/>/);
  });
});
