import { handleConnectorStatus, handleOwner } from "@/server/connector/connector";

// #123: whether Use in Claude is available (GET), and this browser's own shares (POST, same origin only).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return handleConnectorStatus();
}

export function POST(req: Request) {
  return handleOwner(req);
}
