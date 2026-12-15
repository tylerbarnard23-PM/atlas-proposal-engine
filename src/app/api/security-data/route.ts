import { NextResponse } from "next/server";
import { z } from "zod";
import { describeIssues, readBodyLimited } from "@/server/requestLimits";
import { defaultDeps } from "@/securityData/http";
import { createOpenFigi, type OpenFigi } from "@/securityData/openFigi";
import { createSecEdgar, secUserAgent, type SecEdgar } from "@/securityData/secEdgar";
import { asRecordedFixture, lookupSecurities } from "@/securityData/lookup";
import { recordedSecurityFetch } from "@/securityData/candidates";
import { holdingsLookupAvailable, securityDataMode } from "@/securityData/mode";

export const runtime = "nodejs";

// PR 3: public security data by identifier. The request carries identifiers only (ticker, ISIN or CUSIP as on the
// statement, at most 25); any other field refuses it, so no client, account, value or note can reach SEC EDGAR or
// OpenFIGI through this route. Off unless STRATOVELL_SECURITY_DATA=live (launch leaves it off); the SEC is asked only with a configured
// contact (STRATOVELL_SEC_USER_AGENT). PR 8: =recorded answers from the committed synthetic responses, labelled as
// synthetic, and no request leaves the server. Nothing is recorded here: the browser records what a source states.

const MAX_BODY_BYTES = 8_000;
export const MAX_SECURITIES_PER_REQUEST = 25;

const identifier = z
  .object({
    type: z.enum(["ticker", "isin", "cusip"]),
    value: z.string().trim().min(1).max(12),
  })
  .strict()
  .superRefine((id, ctx) => {
    const ok = id.type === "ticker" ? /^[A-Za-z0-9][A-Za-z0-9.-]{0,11}$/.test(id.value) : id.type === "isin" ? /^[A-Za-z]{2}[A-Za-z0-9]{9}[0-9]$/.test(id.value) : /^[A-Za-z0-9]{9}$/.test(id.value);
    if (!ok) ctx.addIssue({ code: "custom", message: `That isn't a ${id.type === "ticker" ? "ticker" : id.type.toUpperCase()}.` });
  });
const body = z.object({ securities: z.array(identifier).min(1).max(MAX_SECURITIES_PER_REQUEST) }).strict();

// One client per server process, so the SEC and OpenFIGI rate limits hold across requests.
let clients: { sec: SecEdgar; figi: OpenFigi; userAgent: string | null } | null = null;
let recorded: { sec: SecEdgar; figi: OpenFigi } | null = null;
function recordedSources() {
  if (!recorded) {
    const deps = { fetch: recordedSecurityFetch(), now: () => Date.now(), sleep: async () => {} };
    // The recorded responses are never sent anywhere, so no SEC contact is involved.
    recorded = { sec: createSecEdgar({ ...deps, userAgent: "Stratovell recorded responses" }), figi: createOpenFigi(deps) };
  }
  return recorded;
}
function sources() {
  const userAgent = secUserAgent(process.env);
  if (!clients || clients.userAgent !== userAgent) {
    const deps = defaultDeps();
    clients = { sec: createSecEdgar({ ...deps, userAgent }), figi: createOpenFigi(deps), userAgent };
  }
  return clients;
}

/** Whether Portfolio › Exposure offers the holdings lookup here (docs/roadmap/LAUNCH_CONFIGURATION.md). */
export function GET() {
  return NextResponse.json({ holdingsLookup: holdingsLookupAvailable(process.env) });
}

export async function POST(req: Request) {
  const mode = securityDataMode(process.env);
  if (mode !== "live" && mode !== "recorded") {
    return NextResponse.json({ error: "Public security data is off in this environment.", code: "security_data_off" }, { status: 503 });
  }
  const read = await readBodyLimited(req, MAX_BODY_BYTES);
  if (!read.ok) {
    return read.tooLarge
      ? NextResponse.json({ error: "The request is too large. Send identifiers only, at most 25.", code: "body_too_large" }, { status: 413 })
      : NextResponse.json({ error: "The request body couldn't be read." }, { status: 400 });
  }
  let raw: unknown;
  try {
    raw = JSON.parse(read.text);
  } catch {
    return NextResponse.json({ error: "The request body must be JSON." }, { status: 400 });
  }
  const parsed = body.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: describeIssues(parsed.error.issues), code: "identifiers_only" }, { status: 400 });
  const { sec, figi } = mode === "recorded" ? recordedSources() : sources();
  const results = await lookupSecurities(parsed.data.securities, { sec, figi, now: () => Date.now() });
  return NextResponse.json({ results: mode === "recorded" ? asRecordedFixture(results) : results });
}
