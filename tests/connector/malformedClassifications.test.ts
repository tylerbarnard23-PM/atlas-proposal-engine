import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { load, portfolio, type M } from "../support/allocationFixture";

// Final review F2 (docs/roadmap/FINAL_USABILITY.md): the connector's share upload reads the Copilot request's snapshot
// schema, which checks only a record's key, so a classification record with a trusted security type and no corrections
// list reached trustedField (the share's fund flag) and threw. It is now ignored, as in the final-PDF route and the
// Copilot request (one predicate, usableRecords). The real consent, token and MCP handlers on PGlite; fictional data
// only; no model is called.

vi.mock("zustand", async (orig) => ({ ...(await orig<typeof import("zustand")>()), create: (await import("../support/liveStore")).liveCreate }));

const NOW = new Date("2026-11-27T12:00:00Z");
let m: M;
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  m = await load();
  portfolio(m, "cash_and_caution");
});
afterEach(() => vi.useRealTimers());

describe("F2: the connector's share upload ignores a malformed classification record", () => {
  it("the advisor's consent with a crafted record is answered (never a 500) and Claude's tools read the share", async () => {
    const { createHash, randomBytes } = await import("node:crypto");
    const { harness, shareBody, call, ORIGIN } = await import("../support/connectorHarness");
    const c = await import("@/server/connector/connector");
    const h = await harness(NOW);
    try {
      const CB = "https://claude.ai/api/mcp/auth_callback";
      const reg = await c.handleRegister(new Request(`${ORIGIN}/api/oauth/register`, { method: "POST", body: JSON.stringify({ client_name: "Claude", redirect_uris: [CB] }) }), h.deps());
      const clientId = ((await reg.json()) as { client_id: string }).client_id;
      const verifier = randomBytes(32).toString("base64url");
      const body = (await shareBody(m)) as { inputs: { holdings: { id: string }[]; classifications?: unknown[] } };
      // The crafted records name the shared holdings, as a share's own records do.
      body.inputs.classifications = [
        ...(body.inputs.classifications ?? []),
        ...body.inputs.holdings.flatMap((x) => [
          { key: `holding:${x.id}`, securityType: "common_stock", provenance: { status: "advisor_entered", source: "advisor" } },
          { key: `holding:${x.id}`, securityType: "common_stock", provenance: { status: "verified", source: "sec" }, corrections: "none" },
        ]),
      ];
      const res = await c.handleAuthorizeDecision(
        new Request(`${ORIGIN}/api/oauth/authorize`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({ client_id: clientId, redirect_uri: CB, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", decision: "approve", owner_key: randomBytes(32).toString("base64url"), ...body }),
        }),
        h.deps()
      );
      expect(res.status).toBe(200);
      const consent = (await res.json()) as { redirect: string };
      const t = await c.handleToken(new Request(`${ORIGIN}/api/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(consent.redirect).searchParams.get("code")!, code_verifier: verifier, client_id: clientId, redirect_uri: CB }).toString() }), h.deps());
      const token = ((await t.json()) as { access_token: string }).access_token;
      const evidence = await call(h, token, "get_client_evidence");
      expect(evidence.isError, evidence.text).toBe(false);
    } finally {
      await h.close();
    }
  });
});
