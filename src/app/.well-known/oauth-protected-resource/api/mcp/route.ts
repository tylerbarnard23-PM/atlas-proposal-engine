import { handleProtectedResourceMetadata } from "@/server/connector/connector";

// #123: protected resource metadata (RFC 9728) for the MCP endpoint, at the root and the path-suffixed address.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return handleProtectedResourceMetadata(req);
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, mcp-protocol-version, mcp-session-id", "access-control-allow-methods": "GET, POST, OPTIONS" } });
}
