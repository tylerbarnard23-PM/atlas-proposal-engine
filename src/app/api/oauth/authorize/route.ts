import { handleAuthorizeCheck, handleAuthorizeDecision } from "@/server/connector/connector";

// #123: the consent page's checks (GET: read only) and the advisor's decision (POST: same origin only).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return handleAuthorizeCheck(req);
}

export function POST(req: Request) {
  return handleAuthorizeDecision(req);
}
