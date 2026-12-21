// The Stratovell plugin package: static validation and a reproducible zip for "Upload plugin" in Claude.
// No dependencies; Node 22.2+ (zlib.crc32). Nothing here makes a network call.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { crc32 } from "node:zlib";

export const PACKAGE_DIR = new URL("./stratovell/", import.meta.url).pathname;
export const DEFAULT_URL = "https://atlas-proposal-engine.vercel.app/api/mcp";

/** Every file in the package, as sorted posix paths relative to the package root. */
export function listFiles(dir = PACKAGE_DIR) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(relative(dir, full).split(sep).join("/"));
    }
  };
  walk(dir);
  return out.sort();
}

const SECRET = [/sk-ant-[A-Za-z0-9_-]{8,}/, /\bghp_[A-Za-z0-9]{20,}/, /\bAKIA[0-9A-Z]{16}\b/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bBearer\s+[A-Za-z0-9._-]{16,}/, /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/\S+/i, /"(?:api[_-]?key|token|secret|password|client_secret|authorization)"\s*:/i, /\b(?:api[_-]?key|password|secret)\s*=\s*\S+/i];
// The fictional household's names and account numbers stand in for any client data: none may appear in the package.
const CLIENT_DATA = [/Okafor|Daniel|Priya/, /\b(?:4417|8823|5530)\b/, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/];
const ALLOWED_EXT = /\.(md|json)$/;
// The whole layout. Claude Code also reads files it is never pointed at (.lsp.json, settings.json, hooks/hooks.json,
// agents/, commands/ ...), some of which start local programs, so anything not listed here is refused by name.
const LAYOUT = [/^\.claude-plugin\/plugin\.json$/, /^\.mcp\.json$/, /^README\.md$/, /^NOTICE\.md$/, /^skills\/[a-z0-9]+(?:-[a-z0-9]+)*\/SKILL\.md$/];

/** Why a connector URL can't ship, or null: it must be a fixed, credential-free https://<site>/api/mcp. */
export function connectorUrlProblem(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return "url is not a URL";
  }
  if (u.protocol !== "https:" || u.pathname !== "/api/mcp" || u.search || u.hash || u.username || u.password || /\$\{/.test(url) || /[@?#]/.test(url)) return "url must be a fixed https://<site>/api/mcp";
  return null;
}
const TOOLISH = /^(?:get|list|check|simulate|resolve|draft)_[a-z_]+$|^propose_allocation$/;

/** Front matter fields of a SKILL.md (simple "key: value" lines). */
export function frontMatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!m) return null;
  return Object.fromEntries(m[1].split("\n").filter((l) => /^[a-z_-]+:/.test(l)).map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()]));
}

/** Backticked names in a skill that look like Stratovell tools. */
export function toolsNamed(text) {
  return [...new Set([...text.matchAll(/`([a-z_]+)`/g)].map((m) => m[1]).filter((t) => TOOLISH.test(t)))].sort();
}

/**
 * The package's problems, or [] when it is valid. `tools` is the connector's tool list ({name, input_schema}), so a
 * skill can never name a tool or a decision field the connector doesn't have.
 */
export function validatePackage({ dir = PACKAGE_DIR, tools } = {}) {
  const errors = [];
  const files = listFiles(dir);
  const read = (f) => readFileSync(join(dir, f), "utf8");
  const json = (f) => {
    try {
      return JSON.parse(read(f));
    } catch (e) {
      errors.push(`${f}: not valid JSON (${e.message})`);
      return null;
    }
  };

  // Layout: exactly the documented files; no executables, local servers, language servers, settings, hooks or agents.
  for (const f of ["README.md", ".claude-plugin/plugin.json", ".mcp.json"]) if (!files.includes(f)) errors.push(`missing ${f}`);
  for (const f of files) {
    if (f.startsWith(".claude-plugin/") && f !== ".claude-plugin/plugin.json") errors.push(`${f}: only plugin.json belongs in .claude-plugin`);
    if (/^(bin|hooks|agents|commands|scripts|node_modules)\//.test(f)) errors.push(`${f}: no ${f.split("/")[0]}/ directory in this package`);
    if (!ALLOWED_EXT.test(f)) errors.push(`${f}: only Markdown and JSON files belong in this package`);
    if (!LAYOUT.some((re) => re.test(f))) errors.push(`${f}: not part of this package's layout`);
    if (statSync(join(dir, f)).mode & 0o111) errors.push(`${f}: executable bit set`);
    const text = read(f);
    // YAML also breaks lines at CR, NEL, U+2028 and U+2029, so a "description:" line could hide a second key; none of
    // these, nor any other control character, has a place in this package's text.
    if (/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029\ufeff]/.test(text)) errors.push(`${f}: contains a line break or control character other than a newline or tab`);
    for (const re of SECRET) if (re.test(text)) errors.push(`${f}: looks like a credential (${re})`);
    for (const re of CLIENT_DATA) if (re.test(text)) errors.push(`${f}: looks like client or personal data (${re})`);
  }
  const bytes = files.reduce((n, f) => n + statSync(join(dir, f)).size, 0);
  if (files.length > 5000 || bytes > 200 * 1024 * 1024) errors.push("over the plugin size limits");

  const manifest = files.includes(".claude-plugin/plugin.json") ? json(".claude-plugin/plugin.json") : null;
  if (manifest) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.name ?? "")) errors.push("plugin.json: name must be lowercase words joined by hyphens");
    if (!/^\d+\.\d+\.\d+$/.test(manifest.version ?? "")) errors.push("plugin.json: version must be x.y.z");
    if (typeof manifest.description !== "string" || manifest.description.length < 20) errors.push("plugin.json: description missing");
    const known = new Set(["name", "displayName", "version", "description", "author", "homepage", "repository", "license", "keywords"]);
    for (const k of Object.keys(manifest)) if (!known.has(k)) errors.push(`plugin.json: unexpected field ${k}`);
  }

  const mcp = files.includes(".mcp.json") ? json(".mcp.json") : null;
  if (mcp) {
    const servers = Object.entries(mcp.mcpServers ?? {});
    if (Object.keys(mcp).join() !== "mcpServers" || servers.length !== 1) errors.push(".mcp.json: exactly one server under mcpServers");
    for (const [name, s] of servers) {
      if (Object.keys(s).sort().join() !== "type,url") errors.push(`.mcp.json ${name}: only type and url (no headers, env, command or args)`);
      if (s.type !== "http") errors.push(`.mcp.json ${name}: type must be http (a remote connector)`);
      const problem = connectorUrlProblem(s.url);
      if (problem) errors.push(`.mcp.json ${name}: ${problem}`);
    }
  }

  const skills = files.filter((f) => /^skills\/[^/]+\/SKILL\.md$/.test(f));
  if (skills.length !== 1) errors.push(`expected exactly one skill, found ${skills.length}`);
  const toolNames = new Set((tools ?? []).map((t) => t.name));
  const propose = (tools ?? []).find((t) => t.name === "propose_allocation");
  for (const f of skills) {
    const text = read(f);
    const fm = frontMatter(text);
    const folder = f.split("/")[1];
    if (!fm) errors.push(`${f}: no front matter`);
    else {
      // Skill front matter can also carry hooks (commands run after the skill is used), tool pre-approvals and model
      // or context settings; this skill needs none, so each line must be a plain name or description.
      const lines = /^---\n([\s\S]*?)\n---\n/.exec(text)[1].split("\n");
      if (lines.some((l) => !/^(?:name|description): \S/.test(l))) errors.push(`${f}: front matter may only hold name and description`);
      if (fm.name !== folder) errors.push(`${f}: name must equal its folder (${folder})`);
      if (!fm.description || fm.description.length > 1024) errors.push(`${f}: description missing or over 1024 characters`);
    }
    if (tools) {
      for (const t of toolsNamed(text)) if (!toolNames.has(t)) errors.push(`${f}: names a tool the connector doesn't have: ${t}`);
      for (const t of ["get_portfolio_overview", "get_scope_overview", "get_client_evidence", "get_exposures", "check_proposal_readiness", "propose_allocation"]) if (!text.includes(`\`${t}\``)) errors.push(`${f}: must direct Claude to ${t}`);
      const props = propose?.input_schema?.properties ?? {};
      const outcomes = props.outcome?.enum ?? [];
      for (const o of ["ask_question", "maintain_current_mix", "propose_changes"]) if (!outcomes.includes(o) || !text.includes(`\`${o}\``)) errors.push(`${f}: outcome ${o} must exist and be described`);
      for (const p of ["client_basis", "uncertainties", "alternative", "incomplete"]) if (!(p in props)) errors.push(`${f}: propose_allocation has no ${p}`);
    }
    if (!text.includes("`share_revision`")) errors.push(`${f}: must tell Claude to send share_revision`);
    // "!`command`" inline, or a fence opened with ```!, runs a shell command when the skill loads; no "!" may touch a
    // backtick or tilde in a skill.
    if (/!`|[`~]!/.test(text)) errors.push(`${f}: runs a shell command (!\`...\`)`);
  }
  const words = files.includes("README.md") ? read("README.md").split(/\s+/).filter(Boolean).length : 0;
  if (words < 40) errors.push("README.md: fewer than 40 words");
  return errors;
}

/** The package files, with .mcp.json's URL replaced when building for another Stratovell site. A URL that the
 * validator would refuse in .mcp.json is refused here too, since the replacement is what ships. */
export function packageEntries({ dir = PACKAGE_DIR, url } = {}) {
  if (url !== undefined) {
    const problem = connectorUrlProblem(url);
    if (problem) throw new Error(`--url: ${problem}`);
  }
  return listFiles(dir).map((f) => {
    let data = readFileSync(join(dir, f));
    if (f === ".mcp.json" && url) {
      const mcp = JSON.parse(data.toString("utf8"));
      for (const s of Object.values(mcp.mcpServers)) s.url = url;
      data = Buffer.from(JSON.stringify(mcp, null, 2) + "\n");
    }
    return { name: f, data };
  });
}

/** A stored (uncompressed) zip with fixed timestamps, so the same files always give the same bytes. */
export function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  const DOS_TIME = 0;
  const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01
  for (const { name, data } of entries) {
    const n = Buffer.from(name, "utf8");
    const crc = crc32(data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, n, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4); // made by: Unix, 2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38); // a regular, non-executable file
    central.writeUInt32LE(offset, 42);
    centrals.push(central, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
