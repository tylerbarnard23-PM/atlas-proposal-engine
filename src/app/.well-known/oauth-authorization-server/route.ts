import { handleAuthServerMetadata } from "@/server/connector/connector";

// #123: OAuth 2.0 authorization server metadata (RFC 8414) for Use in Claude.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return handleAuthServerMetadata(req);
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, mcp-protocol-version, mcp-session-id", "access-control-allow-methods": "GET, POST, OPTIONS" } });
}
