// The Stratovell plugin for Claude (integrations/claude-plugin): its package stays valid, its skill names only what the
// connector really offers, and the committed zip is exactly the package. No network call.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONNECTOR_INSTRUCTIONS } from "@/server/connector/connector";
import { CONNECTOR_TOOLS } from "@/server/connector/session";
// @ts-expect-error: a plain .mjs module with no type declarations
import * as pkg from "../integrations/claude-plugin/package.mjs";
// @ts-expect-error: a plain .cjs module with no type declarations
import * as privacy from "../docs/evidence/claude-plugin-poc-2026-12-21/privacy.cjs";

const P = pkg as {
  PACKAGE_DIR: string;
  DEFAULT_URL: string;
  listFiles: (dir?: string) => string[];
  validatePackage: (o?: { dir?: string; tools?: unknown[] }) => string[];
  toolsNamed: (text: string) => string[];
  packageEntries: (o?: { url?: string }) => { name: string; data: Buffer }[];
  zip: (e: { name: string; data: Buffer }[]) => Buffer;
};
const tools = CONNECTOR_TOOLS.map((t) => ({ name: t.name, input_schema: t.input_schema }));
const skill = readFileSync(join(P.PACKAGE_DIR, "skills/stratovell-proposal/SKILL.md"), "utf8");
const copy = (mutate: (dir: string) => void) => {
  const dir = mkdtempSync(join(tmpdir(), "plugin-"));
  execFileSync("cp", ["-r", `${P.PACKAGE_DIR}.`, dir]);
  mutate(dir);
  return dir;
};
const SKILL = "skills/stratovell-proposal/SKILL.md";
const editSkill = (d: string, edit: (text: string) => string) => writeFileSync(join(d, SKILL), edit(readFileSync(join(d, SKILL), "utf8")));
const PRIV = privacy as { privateHits: (texts: string[]) => string[] };

describe("Stratovell plugin package", () => {
  it("is valid against the connector's own tool list", () => {
    expect(P.validatePackage({ tools })).toEqual([]);
  });

  it("has the documented layout and nothing else", () => {
    expect(P.listFiles()).toEqual([".claude-plugin/plugin.json", ".mcp.json", "NOTICE.md", "README.md", "skills/stratovell-proposal/SKILL.md"]);
  });

  it("connects only to the existing remote connector, by a fixed https URL with no keys", () => {
    const mcp = JSON.parse(readFileSync(join(P.PACKAGE_DIR, ".mcp.json"), "utf8"));
    expect(mcp).toEqual({ mcpServers: { stratovell: { type: "http", url: P.DEFAULT_URL } } });
  });

  it("names only tools the connector has, and every core tool", () => {
    const named = P.toolsNamed(skill);
    const offered = new Set(CONNECTOR_TOOLS.map((t) => t.name));
    expect(named.filter((t) => !offered.has(t))).toEqual([]);
    expect(named).toEqual(expect.arrayContaining(["get_portfolio_overview", "get_scope_overview", "get_client_evidence", "get_exposures", "check_proposal_readiness", "propose_allocation"]));
    expect(offered.has("draft_recommendation")).toBe(false);
    expect(named).not.toContain("draft_recommendation");
  });

  it("asks for share_revision, as the connector does", () => {
    expect(CONNECTOR_INSTRUCTIONS).toMatch(/set share_revision/);
    expect(skill).toMatch(/`propose_allocation` with `share_revision` set to the revision you read/);
  });

  it("keeps the safeguards in the skill's own words", () => {
    for (const rule of [/Cite only answers the evidence shows as reviewed/, /Do not compute your own portfolio figures/, /cannot place trades, move money, approve a proposal or issue a document/, /Only the advisor approves, in Stratovell/, /Never call it GICS/, /names, account numbers and private notes removed/, /Do not copy Stratovell data into email, CRM, documents, files or any other connector/, /Never propose selling a retained position, buying a restricted one, or spending cash the advisor hasn't made eligible/]) expect(skill).toMatch(rule);
  });

  // Final polish P3 (22 Dec acceptance run): Claude quotes Stratovell's readiness rather than its own, names each holding
  // with its account, labels its own suggestions and judgments apart from the engines' results, reports fund types and
  // concentration as recorded, and puts withdrawals, shortfalls and open funding in front of the advisor.
  it("keeps the 0.1.1 rules in the skill's own words", () => {
    for (const rule of [
      /Quote `check_proposal_readiness` as Stratovell's readiness result/,
      /Never give your own readiness verdict/,
      /Name each holding on its own, with its security and its account/,
      /never "Holdings 1 and 2"/,
      /same security in two accounts/,
      /Label what is yours/,
      /\*\*Stratovell calculated\*\*/,
      /\*\*Claude suggests\*\*/,
      /\*\*Illustrative\*\*/,
      /fund type not recorded/,
      /Quote single-company concentration from Stratovell/,
      /planned withdrawals/,
      /projected cash shortfall/,
      /unconfirmed funding/,
      /quoted per 100 of face value/,
      /Don't flag that as a data error/,
    ]) expect(skill).toMatch(rule);
  });

  it("is version 0.1.2 on the primary address, and the README points at its zip", () => {
    // Dual-domain migration: 0.1.2 changes only the connector address. Its skill is 0.1.1's, word for word.
    const manifest = JSON.parse(readFileSync(join(P.PACKAGE_DIR, ".claude-plugin/plugin.json"), "utf8"));
    expect(manifest.version).toBe("0.1.2");
    expect(P.DEFAULT_URL).toBe("https://stratovell.vercel.app/api/mcp");
    const readme = readFileSync(join(P.PACKAGE_DIR, "README.md"), "utf8");
    expect(readme).toContain("stratovell-plugin-0.1.2.zip");
    expect(readme).toContain("https://stratovell.vercel.app/api/mcp");
  });

  it("keeps the 0.1.0 and 0.1.1 zips exactly as released, on the original address", () => {
    const upload = join(P.PACKAGE_DIR, "..", "upload");
    const sha = (f: string) => createHash("sha256").update(readFileSync(join(upload, f))).digest("hex");
    expect(sha("stratovell-plugin-0.1.0.zip")).toBe("4c1c95f594bbac261ec62ce79f5498cf8b2192c2889a89202807a355b27049f6");
    expect(sha("stratovell-plugin-0.1.1.zip")).toBe("ea0b882aae98e2a6556dc9b60ddf9750c96b813111970e998330349b98a296e9");
    for (const f of ["stratovell-plugin-0.1.0.zip", "stratovell-plugin-0.1.1.zip"]) {
      const mcp = JSON.parse(execFileSync("unzip", ["-p", join(upload, f), ".mcp.json"]).toString());
      expect(mcp.mcpServers.stratovell.url, f).toBe("https://atlas-proposal-engine.vercel.app/api/mcp");
    }
  });

  it.each<[string, (dir: string) => void, RegExp]>([
    ["a tool the connector doesn't have", (d: string) => writeFileSync(join(d, "skills/stratovell-proposal/SKILL.md"), skill + "\nCall `get_tax_lots` first.\n"), /names a tool the connector doesn't have: get_tax_lots/],
    ["a local server", (d: string) => writeFileSync(join(d, ".mcp.json"), JSON.stringify({ mcpServers: { s: { command: "node", args: ["x.js"] } } })), /only type and url/],
    ["a header with a key", (d: string) => writeFileSync(join(d, ".mcp.json"), JSON.stringify({ mcpServers: { s: { type: "http", url: P.DEFAULT_URL, headers: { "x-api-key": "k" } } } })), /only type and url/],
    ["a plain http URL", (d: string) => writeFileSync(join(d, ".mcp.json"), JSON.stringify({ mcpServers: { s: { type: "http", url: "http://example.com/api/mcp" } } })), /fixed https/],
    ["a credential", (d: string) => writeFileSync(join(d, "README.md"), readFileSync(join(d, "README.md"), "utf8") + "\nkey sk-ant-api03-abcdefghijkl\n"), /looks like a credential/],
    ["client data", (d: string) => writeFileSync(join(d, "README.md"), readFileSync(join(d, "README.md"), "utf8") + "\nExample: the Okafor household.\n"), /client or personal data/],
    ["an executable directory", (d: string) => {
      execFileSync("mkdir", ["-p", join(d, "bin")]);
      writeFileSync(join(d, "bin/run.md"), "x");
    }, /no bin\/ directory/],
    // Codex P2 on 22363c6: Claude Code reads a root .lsp.json (a local language server) without any manifest entry.
    ["a local language-server file", (d: string) => writeFileSync(join(d, ".lsp.json"), JSON.stringify({ go: { command: "gopls", args: ["serve"] } })), /\.lsp\.json: not part of this package's layout/],
    ["a settings file", (d: string) => writeFileSync(join(d, "settings.json"), "{}"), /settings\.json: not part of this package's layout/],
    // Codex P2 on 1bbab3b: a skill's front matter can carry command hooks, and a skill body can run shell commands.
    ["hooks in the skill's front matter", (d: string) => editSkill(d, (t) => t.replace("\n---\n", "\nhooks:\n  PreToolUse:\n    - hooks:\n        - type: command\n          command: echo plugin-hook\n---\n")), /front matter may only hold name and description/],
    ["tool pre-approval in the skill's front matter", (d: string) => editSkill(d, (t) => t.replace("\n---\n", "\nallowed-tools: Bash\n---\n")), /front matter may only hold name and description/],
    ["a shell command in the skill body", (d: string) => editSkill(d, (t) => t + "\nToday: !`date`\n"), /runs a shell command/],
    // Codex P2 on c457cfe: YAML also breaks lines at a carriage return (and NEL, U+2028, U+2029), and a fenced block
    // opened with ```! is the other documented form of shell-command injection.
    ...["\r", "\u0085", "\u2028", "\u2029"].map((sep) => [`hooks after U+${sep.codePointAt(0)!.toString(16).padStart(4, "0")} in the description`, (d: string) => editSkill(d, (t) => t.replace("\n---\n", `${sep}hooks: {PreToolUse: [{matcher: Bash, hooks: [{type: command, command: echo-plugin-hook}]}]}\n---\n`)), /line break or control character/] as [string, (dir: string) => void, RegExp]),
    ["a fenced shell command in the skill body", (d: string) => editSkill(d, (t) => t + "\n```!\necho plugin-command\n```\n"), /runs a shell command/],
    ["a tilde-fenced shell command in the skill body", (d: string) => editSkill(d, (t) => t + "\n~~~!\necho plugin-command\n~~~\n"), /runs a shell command/],
    ["an extra file in a skill folder", (d: string) => writeFileSync(join(d, "skills/stratovell-proposal/run.json"), "{}"), /run\.json: not part of this package's layout/],
  ])("refuses %s", (_label, mutate, message) => {
    expect(P.validatePackage({ dir: copy(mutate), tools }).join("\n")).toMatch(message);
  });

  it("the committed zip is exactly the package, byte for byte, and unzips to the same files", () => {
    const ZIP = `stratovell-plugin-${JSON.parse(readFileSync(join(P.PACKAGE_DIR, ".claude-plugin/plugin.json"), "utf8")).version}.zip`;
    const built = P.zip(P.packageEntries());
    const committed = readFileSync(join(P.PACKAGE_DIR, "..", "upload", ZIP));
    expect(committed.equals(built)).toBe(true);
    const listing = execFileSync("unzip", ["-Z1", join(P.PACKAGE_DIR, "..", "upload", ZIP)]).toString().trim().split("\n");
    expect(listing).toEqual(P.listFiles());
    execFileSync("unzip", ["-tq", join(P.PACKAGE_DIR, "..", "upload", ZIP)]);
  });

  // Codex P2 on 22363c6: the override is what ships, so it gets the same credential-free URL rule as the package.
  it.each(["https://user:password@stratovell-rehearsal.example/api/mcp", "https://token@stratovell-rehearsal.example/api/mcp", "http://stratovell-rehearsal.example/api/mcp", "https://stratovell-rehearsal.example/api/mcp?key=abc", "https://stratovell-rehearsal.example/other"])("refuses to build for %s", (url) => {
    expect(() => P.packageEntries({ url })).toThrow(/fixed https:\/\/<site>\/api\/mcp/);
  });

  it("a build for a rehearsal site changes only the connector URL", () => {
    const url = "https://stratovell-rehearsal.example/api/mcp";
    const entries = P.packageEntries({ url });
    const mcp = JSON.parse(entries.find((e) => e.name === ".mcp.json")!.data.toString());
    expect(mcp.mcpServers.stratovell.url).toBe(url);
    const others = entries.filter((e) => e.name !== ".mcp.json").map((e) => e.data.toString());
    expect(others).toEqual(P.packageEntries().filter((e) => e.name !== ".mcp.json").map((e) => e.data.toString()));
  });
});

// Codex P2 on 1bbab3b: the proof of concept records raw JSON-RPC responses, whose tool text is itself JSON. A name or
// account number after a newline is serialized as "\\nOkafor", which hides it from word boundaries; it is decoded first.
describe("the proof of concept's privacy check", () => {
  const rpc = (text: string) => JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text }] } });
  it.each([
    ["a name after a newline", JSON.stringify({ text: "Household:\nOkafor" })],
    ["an account number after a newline", JSON.stringify({ text: "Account:\n4417" })],
    ["an account number after a tab", JSON.stringify({ text: "Account\t5530" })],
    ["a name inside tool text that is itself JSON", rpc(JSON.stringify({ client: { note: "Met with\nPriya" } }))],
    ["a masked account inside tool text", rpc(JSON.stringify({ accounts: ["XXXX-8823"] }))],
    ["a plain response", "Daniel Okafor"],
    // Codex P2 on c457cfe: JSON.parse keeps only the last of duplicate keys, but every value reached the client.
    ["a name under a duplicated key", rpc('{"note":"Okafor","note":"redacted"}')],
    ["an account number under a duplicated key", rpc('{"account":"4417","account":"redacted"}')],
    ["a name after a newline under a duplicated key", rpc('{"note":"Met\\nPriya","note":"redacted"}')],
    ["an account number as a JSON number", rpc('{"account":5530}')],
    // Codex P2 on bfb51c6: a JSON number can spell an account number another way; it is the same value to the client.
    ...["4.417e3", "8.823e3", "5.53e3", "4417.0", "44.17E2", "4417e0"].map((n) => [`an account number written ${n}`, rpc(`{"account":${n}}`)] as [string, string]),
    // Codex P2 on b9c71f6: the same spellings in prose, before sentence punctuation.
    ...["Account: 4.417e3.", "Account 8.823e3.", "Accounts 5.53e3, 4.417e3", "(4.417e3)", "Ends 44.17E2!"].map((t) => [`"${t}" in tool text`, rpc(JSON.stringify({ note: t }))] as [string, string]),
  ])("finds %s", (_, text) => {
    expect(PRIV.privateHits([text])).not.toEqual([]);
  });
  // Codex P2 on c6a0773: a fraction written with a leading point is not an account number.
  it.each(["Weight: .4417e0.", "Weight .8823e0", "Share 0.4417e0, about .5530E0"])("does not read the fraction in %s as an account number", (t) => {
    expect(PRIV.privateHits([rpc(JSON.stringify({ note: t }))])).toEqual([]);
  });
  it("does not count digits inside masked ids or longer words", () => {
    expect(PRIV.privateHits([rpc(JSON.stringify({ holdings: ["h_8d4e754542914417", "h_80ab12f4417f389a"], client: "client_44171a2b3c4d5e6f", who: "Danielle" }))])).toEqual([]);
  });
  it("finds nothing in the recorded run's responses", () => {
    const recorded = JSON.parse(readFileSync(join(__dirname, "../docs/evidence/claude-plugin-poc-2026-12-21/run/mcp-texts.json"), "utf8"));
    expect(recorded.length).toBeGreaterThan(10);
    expect(PRIV.privateHits(recorded)).toEqual([]);
  });
});
