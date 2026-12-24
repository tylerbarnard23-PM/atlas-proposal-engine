import { NextResponse } from "next/server";
import { ACCOUNT_WORDING } from "@/domain/accountTaxonomy";
import { CLIENT_SECTIONS } from "@/domain/clientSections";
import { CLIENT_WORDING } from "@/domain/clientWording";
import { DELIVERY_LAYOUT } from "@/domain/deliveryLayout";
import { HOLDING_CURRENCY_LABELS } from "@/domain/holdingCurrencyLabels";
import { RECORD_LAYOUT } from "@/domain/recordLayout";
import * as React from "react";
import {
  ProposalPdfTemplate,
  buildPrintableHtml,
} from "@/pdf/templates/ProposalPdfTemplate";
import type {
  Account,
  WorkingDraft,
  AdvisorProfile,
  ClientProfile,
  Disclosure,
  FxRate,
  Holding,
  Proposal,
  ProposalSection,
  FxConfirmation,
  Recommendation,
  SourceDocument,
} from "@/domain/types";
import { evaluateWorkspaceReadiness, readinessOk } from "@/engines/complianceEngine";
import type { VersionMembers } from "@/engines/proposalScope";
import { usableRecords } from "@/engines/securityClassification";
import { checkLogoDataUrl, isValidAccentColor } from "@/domain/branding";
import { isValidTimeZone } from "@/utils/formatting";
import { checkSnapshot } from "@/engines/workspaceBackup";
import { PDF_MAX_BODY_BYTES, SHAPE_LIMITS, readBodyLimited, shapeProblem } from "@/server/requestLimits";
import { finalIssuanceBlockers, snapshotFileName, snapshotTemplateProps } from "@/engines/approvedSnapshot";
import type { ProposalPdfTemplateProps } from "@/pdf/templates/ProposalPdfTemplate";
import type { SecurityClassification } from "@/domain/classification";
import { presentedClientBrief, presentedRiskAssessment } from "@/engines/clientDiscovery";
import { PDF_PRINT_OPTIONS } from "@/pdf/printOptions";

export const runtime = "nodejs";
export const maxDuration = 120;

interface RequestBody {
  /**
   * D3: an approved version to render instead of `state`. Its fingerprint and
   * results are recomputed here, and a final document re-runs the shared
   * readiness on its own inputs with this server's clock: its inputs are
   * never refreshed, so stale rates mean approving a new version.
   */
  snapshot?: unknown;
  state: {
    client: ClientProfile;
    advisor: AdvisorProfile;
    accounts: Account[];
    holdings: Holding[];
    recommendations: Recommendation[];
    sections: ProposalSection[];
    disclosures: Disclosure[];
    /** D2: the working draft and other alternatives, so the gate can tell approvals that mix them. */
    workingDraft?: WorkingDraft;
    alternatives?: WorkingDraft[];
    proposal: Proposal;
    // Rates for expressing proposed trades in each holding's own currency.
    // Missing rates are reported by readiness; they never default to 1:1.
    fxRates?: FxRate[];
    // Each import's completeness (see forReadiness), for the readiness gate.
    sourceDocuments?: SourceDocument[];
    // The advisor's confirmation of stale rates in use (#26). The server
    // recomputes the rates in use and checks the fingerprint and expiry
    // against its own clock; the client's view of validity isn't trusted.
    fxConfirmation?: FxConfirmation | null;
    /** Codex review of 7a98738 (P1): the workspace's security classifications (shape-checked before the readiness gate). */
    classifications?: SecurityClassification[];
    /**
     * Repeat proposals (Codex P2 on #183): the approved versions' membership (version number and recommendation ids), so
     * the gate refuses an action a version froze that is approved but in no proposal, as the browser's readiness does.
     * Only the version and the ids are read; anything else in an entry is ignored.
     */
    versions?: unknown;
  };
  // The advisor's time zone (e.g. "America/New_York"), so timestamps such as
  // the prepared date read as in the in-app preview (#28). Calendar dates
  // don't depend on it. Ignored when absent or unusable: the server's applies.
  timeZone?: string;
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const url = new URL(req.url);
  const variant = (url.searchParams.get("variant") as "draft" | "final") ?? "draft";
  // Proposal delivery: "advisor_record" renders a version's internal record instead of the client document.
  const document = url.searchParams.get("document");
  if (document !== null && document !== "client" && document !== "advisor_record") {
    return NextResponse.json({ error: `Unknown document "${document}": use "client" or "advisor_record".` }, { status: 400 });
  }
  // #86: the body is limited while it is read, and its shape before anything
  // else runs — schema checks, readiness, the financial engines or Chromium —
  // so an oversized request costs a bounded amount of work on both paths.
  const read = await readBodyLimited(req, PDF_MAX_BODY_BYTES);
  if (!read.ok) {
    return read.tooLarge
      ? NextResponse.json({ error: `The request is larger than ${PDF_MAX_BODY_BYTES / 1_000_000} MB, so Stratovell didn't read it.`, code: "body_too_large" }, { status: 413 })
      : NextResponse.json({ error: "The request body couldn't be read." }, { status: 400 });
  }
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(read.text);
  } catch {
    return NextResponse.json({ error: "The request body must be JSON." }, { status: 400 });
  }
  if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
    return NextResponse.json({ error: "Invalid proposal state in request body." }, { status: 400 });
  }
  const tooLarge = shapeProblem(parsedBody, SHAPE_LIMITS);
  if (tooLarge) return NextResponse.json({ error: tooLarge, code: "request_too_large" }, { status: 400 });
  const body = parsedBody as RequestBody;
  const timeZone = isValidTimeZone(body?.timeZone) ? body.timeZone : undefined;

  if (body?.snapshot !== undefined) {
    const check = checkSnapshot(body.snapshot);
    if (!check.ok) return NextResponse.json({ error: check.error }, { status: 422 });
    const snapshot = check.snapshot;
    const issuedAt = new Date();
    // The advisor record reports readiness rather than being gated by it: it is the advisor's record of the version,
    // never the client's document. checkSnapshot above already refused a version that doesn't match its fingerprint.
    if (document === "advisor_record") {
      const props = snapshotTemplateProps(snapshot, { variant: "final", presentation: "advisor_record", issuedAt: issuedAt.toISOString(), timeZone });
      const { id } = await params;
      return renderPdf(props, snapshotFileName(snapshot, "final", issuedAt, "advisor_record"), id, "advisor_record");
    }
    if (variant === "final") {
      const failing = finalIssuanceBlockers(snapshot, issuedAt).map((b) => b.label);
      if (failing.length) {
        return NextResponse.json(
          { error: `Final PDF blocked: approved version ${snapshot.version} no longer passes readiness checks now (${failing.join("; ")}). Its inputs aren't refreshed; approve a new version.`, failing },
          { status: 422 }
        );
      }
    }
    const props = snapshotTemplateProps(snapshot, { variant, presentation: variant === "final" ? "issued" : "draft_copy", issuedAt: issuedAt.toISOString(), timeZone });
    const { id } = await params;
    return renderPdf(props, snapshotFileName(snapshot, variant, issuedAt), id, "client_proposal");
  }

  if (document === "advisor_record") {
    return NextResponse.json({ error: "The advisor record is made from an approved version: send its snapshot." }, { status: 400 });
  }
  if (!body?.state?.client?.fullName) {
    return NextResponse.json({ error: "Invalid proposal state in request body." }, { status: 400 });
  }

  // Branding comes from the browser, so check it here too: the logo must be an
  // embedded raster image (never a URL this server would fetch) and the accent a
  // plain hex color (it is written into the document's CSS).
  const { logoDataUrl, accentColor } = body.state.advisor ?? {};
  if (logoDataUrl !== undefined) {
    const check = checkLogoDataUrl(logoDataUrl);
    if (!check.ok) return NextResponse.json({ error: `Invalid firm logo: ${check.reason}` }, { status: 400 });
  }
  if (accentColor !== undefined && !isValidAccentColor(accentColor)) {
    return NextResponse.json({ error: "Invalid accent color: use a six-digit hex value such as #1F3F6E." }, { status: 400 });
  }

  const now = new Date();
  const fxConfirmation = parseFxConfirmation(body.state.fxConfirmation);

  // The UI disables the final button until readiness passes; enforce the same
  // gate here so a direct API call can't skip it.
  if (variant === "final") {
    const { client, advisor, accounts, holdings, recommendations, disclosures, fxRates, sourceDocuments } = body.state;
    const checks = evaluateWorkspaceReadiness({
      client,
      advisor,
      accounts: accounts ?? [],
      holdings: holdings ?? [],
      recommendations: recommendations ?? [],
      disclosures: disclosures ?? [],
      fxRates: Array.isArray(fxRates) ? fxRates : [],
      sourceDocuments: Array.isArray(sourceDocuments) ? sourceDocuments : [],
      fxConfirmation,
      now,
      drafts: [body.state.workingDraft, ...(Array.isArray(body.state.alternatives) ? body.state.alternatives : [])].filter(
        (d): d is WorkingDraft => !!d && typeof d.name === "string" && Array.isArray(d.memberIds)
      ),
      // Codex review of 7a98738 (P1): the workspace's classifications, for restricted categories on approved purchases.
      // Final review F2: only usable records (the client PDF's predicate), so a malformed one is ignored, never a 500.
      classifications: usableRecords(body.state.classifications),
      versions: versionMembers(body.state.versions),
    });
    if (!readinessOk(checks)) {
      const failing = checks.filter((c) => !c.passed).map((c) => c.label);
      return NextResponse.json(
        { error: `Final PDF blocked by readiness checks: ${failing.join("; ")}.`, failing },
        { status: 422 }
      );
    }
    // Repeat proposals (#183): a final client document is issued only from an approved version, never from the live
    // workspace, so it can't include an action outside the version being issued (for example when a caller omits
    // `versions`). The readiness gate above still runs first, so a direct caller learns what blocks the workspace. The
    // browser has sent finals as a snapshot since D3; workspace drafts are unchanged.
    return NextResponse.json(
      { error: "A final client proposal is issued from an approved version: approve the working proposal as a version, then send its snapshot." },
      { status: 400 }
    );
  }

  // #109: a workspace draft presents the current client brief, computed here from the client (never taken from the request).
  let clientBrief: ProposalPdfTemplateProps["clientBrief"];
  // PR 2: and the current overall risk assessment: the reviewed level and date, or not assessed (never from the request).
  let riskAssessment: ProposalPdfTemplateProps["riskAssessment"];
  try {
    clientBrief = presentedClientBrief(body.state.client);
    riskAssessment = presentedRiskAssessment(body.state.client);
  } catch {
    return NextResponse.json({ error: "The client discovery record couldn't be read. Nothing was generated." }, { status: 422 });
  }
  // Codex's review of 54743d3 (finding 3): a workspace draft names accounts by type and the recorded tax treatment.
  const props = { ...body.state, fxRates: Array.isArray(body.state.fxRates) ? body.state.fxRates : [], fxConfirmation, now: now.toISOString(), timeZone, variant, clientBrief, riskAssessment, accountWording: ACCOUNT_WORDING, deliveryLayout: DELIVERY_LAYOUT, holdingCurrencyLabels: HOLDING_CURRENCY_LABELS, recordLayout: RECORD_LAYOUT, clientSections: CLIENT_SECTIONS, clientWording: CLIENT_WORDING };
  const safeName = (body.state.client.householdName ?? body.state.client.fullName)
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const dateStamp = new Date().toISOString().slice(0, 10);
  const { id } = await params;
  return renderPdf(props, `SAMPLE_${safeName}_${variant === "draft" ? "Draft_" : ""}Wealth_Proposal_${dateStamp}.pdf`, id, "client_proposal");
}

// Task 7b: the response names the document rendered, so the browser records it rather than reading the file name.
async function renderPdf(props: ProposalPdfTemplateProps, filename: string, id: string, documentType: "client_proposal" | "advisor_record"): Promise<Response> {
  // Dynamically load react-dom/server inside the handler so the App Router
  // doesn't statically reject the import. (Next.js disallows static
  // `react-dom/server` imports in API routes; dynamic import is allowed.)
  const { renderToStaticMarkup } = await import("react-dom/server");
  const bodyMarkup = renderToStaticMarkup(React.createElement(ProposalPdfTemplate, props));
  const html = buildPrintableHtml(props, bodyMarkup);

  // Lazy-load puppeteer-core so the import isn't pulled into edge bundles.
  const puppeteer = (await import("puppeteer-core")).default;

  // Pick a Chromium binary based on environment:
  //  - On Vercel / AWS Lambda, use @sparticuz/chromium-min and fetch the
  //    binary tarball from the matching Sparticuz GitHub release. This keeps
  //    the function bundle small and avoids the Node 24 + bundled-binary
  //    extraction issues that produced cold-start 500s.
  //  - Locally, find the host's installed Chrome via chromiumPath.ts.
  const isServerless = !!process.env.AWS_LAMBDA_FUNCTION_NAME || !!process.env.VERCEL;
  let executablePath: string | undefined;
  let launchArgs: string[];
  let headlessMode: boolean | "shell" = true;
  if (isServerless) {
    const chromium = (await import("@sparticuz/chromium-min")).default;
    const tarball =
      process.env.CHROMIUM_TARBALL_URL ??
      "https://github.com/Sparticuz/chromium/releases/download/v148.0.0/chromium-v148.0.0-pack.x64.tar";
    executablePath = await chromium.executablePath(tarball);
    launchArgs = chromium.args;
    // chromium-min v148 dropped the static `headless` property; "shell" is
    // the recommended mode for the bundled binary.
    headlessMode = "shell";
  } else {
    const { resolveChromiumExecutable, ChromiumNotFoundError } = await import("@/pdf/chromiumPath");
    const local = resolveChromiumExecutable();
    if (!local) {
      return NextResponse.json({ error: new ChromiumNotFoundError().message }, { status: 500 });
    }
    executablePath = local;
    launchArgs = ["--no-sandbox", "--disable-setuid-sandbox", "--font-render-hinting=none"];
  }
  let browser: Awaited<ReturnType<typeof puppeteer.launch>>;
  try {
    browser = await puppeteer.launch({
      args: launchArgs,
      headless: headlessMode,
      executablePath,
    });
  } catch (err) {
    console.error("[generate-pdf] puppeteer.launch failed", err);
    return NextResponse.json(
      { error: `Browser launch failed: ${(err as Error).message ?? "unknown"}` },
      { status: 500 }
    );
  }
  try {
    const page = await browser.newPage();
    await page.emulateMediaType("print");
    // The template is self-contained (inline CSS, no scripts or remote assets),
    // so "load" is complete. puppeteer-core 25 dropped networkidle for setContent.
    await page.setContent(html, { waitUntil: "load", timeout: 60_000 });
    const pdf = await page.pdf({ ...PDF_PRINT_OPTIONS, margin: { ...PDF_PRINT_OPTIONS.margin } });
    return new Response(pdf as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Filename": filename,
        "X-Proposal-Id": id,
        "X-Document-Type": documentType,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[generate-pdf] PDF generation failed", err);
    return NextResponse.json(
      { error: (err as Error).message ?? "PDF generation failed" },
      { status: 500 }
    );
  } finally {
    await browser.close().catch(() => {});
  }
}

// Only a well-formed confirmation is considered; anything else counts as none.
function parseFxConfirmation(v: unknown): FxConfirmation | null {
  if (!v || typeof v !== "object") return null;
  const c = v as Record<string, unknown>;
  const str = (k: string) => typeof c[k] === "string";
  if (!["confirmedAt", "expiresAt", "oldestRateDate", "fingerprint", "reportingCurrency"].every(str)) return null;
  if (!Array.isArray(c.pairs) || !c.pairs.every((p) => typeof p === "string")) return null;
  return c as unknown as FxConfirmation;
}

/** The version membership the readiness gate reads, from a request: entries without a version number or ids are dropped. */
function versionMembers(raw: unknown): VersionMembers[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((v): VersionMembers[] => {
    const version = (v as { version?: unknown })?.version;
    const recs = (v as { inputs?: { recommendations?: unknown } })?.inputs?.recommendations;
    if (typeof version !== "number" || !Number.isInteger(version) || !Array.isArray(recs)) return [];
    const ids = recs.map((r) => (r as { id?: unknown })?.id).filter((id): id is string => typeof id === "string");
    return [{ version, inputs: { recommendations: ids.map((id) => ({ id })) } }];
  });
}
