import { handleMcp } from "@/server/connector/connector";

// #123: Use in Claude, the remote MCP endpoint (Streamable HTTP with JSON responses; no server-sent event stream).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(req: Request) {
  return handleMcp(req);
}

export function GET() {
  return new Response("This MCP endpoint answers POST requests with JSON; it opens no event stream.", { status: 405, headers: { allow: "POST, OPTIONS" } });
}

export function DELETE() {
  return new Response(null, { status: 405, headers: { allow: "POST, OPTIONS" } });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, mcp-protocol-version, mcp-session-id", "access-control-allow-methods": "GET, POST, OPTIONS" } });
}
