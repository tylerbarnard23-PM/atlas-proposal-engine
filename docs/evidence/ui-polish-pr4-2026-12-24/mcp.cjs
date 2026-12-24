// Scripted connector client for the PR 2 acceptance on an isolated *.localhost origin (stands in for Claude; no model calls).
// It holds the token from the advisor's consent in secret/token (never printed).
// usage: node mcp.cjs read <tag> | call <tool> [args.json] | propose <decision.json> <tag> | status
const fs = require("node:fs"), path = require("node:path");
const O = process.env.ORIGIN; if (!O || !/^http:\/\/[a-z0-9-]+\.localhost:\d+$/.test(O)) throw new Error("ORIGIN must be an isolated *.localhost origin");
const DIR = __dirname, TOK = path.join(DIR, "secret", "token");
const token = () => fs.readFileSync(TOK, "utf8").trim();
let id = 0;
async function rpc(method, params) {
  id += 1;
  const r = await fetch(O + "/api/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token()}` }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
  const text = await r.text(); let body = null; try { body = JSON.parse(text); } catch {}
  return { status: r.status, body, text, challenge: r.headers.get("www-authenticate") ?? "" };
}
async function call(name, args = {}) {
  const r = await rpc("tools/call", { name, arguments: args });
  return { tool: name, status: r.status, isError: !!r.body?.result?.isError, texts: (r.body?.result?.content ?? []).map((c) => c.text), error: r.body?.error ?? null, challenge: r.challenge };
}
(async () => {
  const [cmd, a, b] = process.argv.slice(2);
  if (cmd === "read") {
    const out = {};
    for (const t of ["get_portfolio_overview", "get_scope_overview", "get_client_evidence", "get_exposures", "check_proposal_readiness"]) out[t] = await call(t);
    fs.writeFileSync(path.join(DIR, "claude", `read-${a}.json`), JSON.stringify(out, null, 1));
    console.log(Object.entries(out).map(([k, v]) => `${k}: ${v.status}${v.isError ? " ERROR" : ""} ${v.texts.join("").length} chars`).join("\n"));
  } else if (cmd === "call") {
    const out = await call(a, b ? JSON.parse(fs.readFileSync(b, "utf8")) : {});
    console.log(JSON.stringify(out, null, 1).slice(0, 8000));
  } else if (cmd === "propose") {
    const out = await call("propose_allocation", JSON.parse(fs.readFileSync(a, "utf8")));
    fs.writeFileSync(path.join(DIR, "claude", `propose-${b}.json`), JSON.stringify(out, null, 1));
    console.log(JSON.stringify(out, null, 1).slice(0, 8000));
  } else if (cmd === "status") {
    const r = await rpc("tools/list", {});
    console.log(JSON.stringify({ status: r.status, tools: r.body?.result?.tools?.length ?? 0, challenge: r.challenge.slice(0, 160) }));
  } else throw new Error("usage");
})().catch((e) => { console.error(String(e.message ?? e).split("\n")[0]); process.exit(2); });
