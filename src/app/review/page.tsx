"use client";

import { frozenDiscoveryCountText } from "@/components/profile/discoveryGuidance";
import * as React from "react";
import Link from "next/link";
import { BadgeCheck, ChevronDown, Download, ExternalLink, FilePlus2, FileText, Lock } from "lucide-react";
import { useAtlasStore } from "@/store/useStore";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { PageHeader } from "@/components/ui/Section";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Label, Textarea } from "@/components/ui/Input";
import { ReadinessPanel, countLine } from "@/components/proposal/ReadinessPanel";
import { nudgeReadiness } from "@/components/proposal/readinessNudge";
import { requestPdf } from "@/components/proposal/requestPdf";
import { useWorkspaceReadiness } from "@/hooks/useWorkspaceReadiness";
import { useFxNow } from "@/hooks/useFxNow";
import { reviewedAlternative, snapshotStatus } from "@/engines/approvedSnapshot";
import { scopeAccountIds } from "@/engines/allocationDesk";
import { findRevision } from "@/engines/strategyProposals";
import { documentLabel, issueState } from "@/engines/pdfDocuments";
import { useProposalShare } from "@/components/proposal/ProposalShare";
import { useNextAction } from "@/hooks/useNextAction";
import { workInHand } from "@/engines/deliverState";
import { NEXT_PROPOSAL_HREF } from "@/engines/nextAction";
import { sectionHref } from "@/lib/legacyRoutes";
import { StopSharingButton, stoppedLine } from "@/components/connector/StopSharingDialog";
import { cn } from "@/utils/cn";
import { formatDateTime } from "@/utils/formatting";
import { versionOrigins, versionOriginsText } from "@/engines/recommendationOrigin";
import { VersionExposure } from "@/components/review/VersionExposure";
import type { ApprovedSnapshot, PdfGenerationJob } from "@/domain/types";

// Task 7b: Deliver. Four distinct things, named the same way everywhere:
// - the working proposal: what the workspace holds now;
// - an approved version: frozen with its fingerprint, never updated from the workspace;
// - issued: a client proposal PDF was produced from that version (the typed PDF history says so);
// - changed after approval: the working proposal no longer matches the latest version (snapshotStatus).
// The screen reads in order: what is outstanding, approve the working proposal, the latest version's documents, and the
// earlier versions' reprints. Every document is rendered from its version's own snapshot by the final-PDF route.

type Doc = "client_proposal" | "advisor_record" | "draft";

export default function ReviewPage() {
  return (
    <ClientOnly>
      <Inner />
    </ClientOnly>
  );
}

function Inner() {
  const state = useAtlasStore();
  const { ready, view } = useWorkspaceReadiness();
  const now = useFxNow();
  const [note, setNote] = React.useState("");
  const [message, setMessage] = React.useState<{ tone: "positive" | "negative"; text: string } | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  const draft = reviewedAlternative(state);
  const approvedCount = state.recommendations.filter((r) => r.approvedByAdvisor).length;
  const scope = scopeAccountIds(state.accounts, draft).length;
  const versions = [...state.snapshots].sort((a, b) => b.version - a.version);
  const latest = versions[0] ?? null;
  const latestStatus = latest ? snapshotStatus(latest, state, now) : null;
  const current = latestStatus?.kind === "matches";
  const nextVersion = (latest?.version ?? 0) + 1;
  const previous = versions.slice(1);

  function approve() {
    if (!ready) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      nudgeReadiness();
      return;
    }
    const r = state.approveVersion(note);
    if (r.ok) {
      setNote("");
      setMessage({ tone: "positive", text: `Version ${r.snapshot.version} approved. It won't change when the working proposal does.` });
    } else {
      setMessage({ tone: "negative", text: `Not approved: ${r.failing.join("; ")}.` });
    }
  }

  async function download(s: ApprovedSnapshot, doc: Doc) {
    setBusy(`${s.id}:${doc}`);
    setMessage(null);
    const r = await requestPdf({
      proposalId: s.inputs.proposal.id,
      variant: doc === "draft" ? "draft" : "final",
      body: { snapshot: s },
      record: state.recordPdfJob,
      snapshot: { id: s.id, version: s.version },
      document: doc === "advisor_record" ? "advisor_record" : undefined,
    });
    setBusy(null);
    const what = doc === "client_proposal" ? "client proposal" : doc === "advisor_record" ? "advisor record" : "watermarked draft copy";
    setMessage(r.ok ? { tone: "positive", text: `${r.fileName} downloaded: the ${what} of version ${s.version}, exactly as approved.` } : { tone: "negative", text: `The ${what} of version ${s.version} wasn't produced. ${r.error}` });
  }

  return (
    <>
      <PageHeader eyebrow="Deliver" title="Approve and present" description="Approve the working proposal as a version, then issue and present that version. An approved version never changes." />

      {!ready && <ReadinessPanel className="mb-5" />}

      {message && (
        <div
          role="status"
          className={cn(
            // Acceptance run, 22 Dec: the downloaded file's name is one long word; it wraps here, or on a phone it
            // widened the whole page (and the Stop sharing dialog with it) past the screen.
            "mb-5 rounded-md px-4 py-3 text-[13px] ring-1 ring-inset [overflow-wrap:anywhere]",
            message.tone === "positive" ? "bg-positive-50 text-positive-600 ring-positive-500/30" : "bg-negative-50 text-negative-600 ring-negative-500/30"
          )}
        >
          {message.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[2fr_1fr] gap-5">
        <div className="space-y-5 min-w-0">
          {(!latest || !current) && (
            <Card id="approve-version" className={cn(ready && "ring-2 ring-positive-500/50")}>
              <CardHeader>
                <CardTitle>Approve the working proposal as version {nextVersion}</CardTitle>
              </CardHeader>
              <CardBody className="space-y-3">
                <PendingApprovals />
                {latest && latestStatus?.kind === "changed" && (
                  <p className="rounded-md bg-warning-50 px-3 py-2 text-[13px] text-warning-600 ring-1 ring-inset ring-warning-500/30" data-testid="changed-after-approval">
                    Changed after approval: {latestStatus.parts.join(", ")}. Version {latest.version} stays exactly as approved; approve version {nextVersion} to deliver these changes.
                  </p>
                )}
                <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-[13px]">
                  <dt className="text-ink-500">Alternative</dt>
                  <dd className="min-w-0">{draft.name}</dd>
                  <dt className="text-ink-500">Scope</dt>
                  <dd>{draft.scopeAccountIds == null ? `Every investment account (${scope})` : `${scope} account${scope === 1 ? "" : "s"}`}</dd>
                  <dt className="text-ink-500">Approved actions</dt>
                  <dd>{approvedCount}</dd>
                  <dt className="text-ink-500">Model</dt>
                  <dd className="min-w-0">{draft.model ? `${findRevision(state.models, draft.model.id, draft.model.revision)?.name ?? draft.model.id} (rev ${draft.model.revision})` : "None pinned"}</dd>
                </dl>
                <div>
                  <Label htmlFor="version-note">Note (optional)</Label>
                  <Textarea id="version-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Reviewed with the household" />
                </div>
                <Button
                  data-resolve
                  onClick={approve}
                  aria-disabled={!ready}
                  iconLeft={ready ? <BadgeCheck className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                  className={cn(ready ? "bg-positive-600 hover:bg-positive-500 active:bg-positive-600" : "bg-slatey-300 text-ink-700 hover:bg-slatey-300")}
                >
                  Approve version {nextVersion}
                </Button>
                {!ready && (
                  <p className="text-[12px] text-warning-600">
                    {countLine(view.count)}, listed above. A watermarked draft of the working proposal is in{" "}
                    <Link href="/engagement/deliver/documents" className="font-medium text-navy-700 hover:underline">Documents</Link>.
                  </p>
                )}
                <p className="text-[12px] text-ink-600">
                  The version freezes the accepted values and their dates, exchange rates, approved actions, funding, results, disclosures and model, with who approved it and when.
                </p>
              </CardBody>
            </Card>
          )}

          {latest && (
            <Card id="latest-version" className={cn(current && ready && "ring-2 ring-positive-500/50")}>
              <CardHeader>
                <CardTitle>Latest approved version</CardTitle>
              </CardHeader>
              <CardBody>
                <VersionEntry s={latest} status={latestStatus!} history={state.pdfHistory} busy={busy} onDownload={download} primary />
                <WorkSinceVersion version={latest.version} matches={current} />
              </CardBody>
            </Card>
          )}

          {previous.length > 0 && (
            <details id="previous-versions" className="group rounded-lg border border-ink-100 bg-white">
              <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-3 text-sm font-medium text-ink-900 [&::-webkit-details-marker]:hidden">
                Previous approved versions ({previous.length})
                <ChevronDown className="h-4 w-4 text-ink-500 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <ul className="divide-y divide-ink-100 border-t border-ink-100">
                {previous.map((s) => (
                  <li key={s.id} className="px-5 py-4">
                    <VersionEntry s={s} status={snapshotStatus(s, state, now)} history={state.pdfHistory} busy={busy} onDownload={download} />
                  </li>
                ))}
              </ul>
            </details>
          )}

          {!latest && <p className="text-[13px] text-ink-600">No version approved yet. Documents are issued from an approved version.</p>}
        </div>

        <div className="space-y-4">
          <ClaudeAccess />
          <Card>
            <CardHeader>
              <CardTitle>What each state means</CardTitle>
            </CardHeader>
            <CardBody>
              <dl className="space-y-2 text-[12px] text-ink-600">
                <div>
                  <dt className="font-medium text-ink-900">Working proposal</dt>
                  <dd>What the workspace holds now. It is never sent to the client directly.</dd>
                </div>
                <div>
                  <dt className="font-medium text-ink-900">Approved version</dt>
                  <dd>A frozen copy with a fingerprint. It never changes; a changed proposal is approved again as a new version.</dd>
                </div>
                <div>
                  <dt className="font-medium text-ink-900">Issued</dt>
                  <dd>A client proposal PDF was produced from that version. The advisor record and draft copies don&apos;t count.</dd>
                </div>
                <div>
                  <dt className="font-medium text-ink-900">Changed after approval</dt>
                  <dd>The working proposal no longer matches the latest version. Its documents still print the version as approved.</dd>
                </div>
              </dl>
              <p className="mt-3 text-[12px] text-ink-500">
                Versions are kept in this browser and in workspace backups. They are not tamper-proof and record no client acknowledgement. Only you approve, issue and present; Claude can&apos;t.
              </p>
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}

function VersionEntry({
  s,
  status,
  history,
  busy,
  onDownload,
  primary = false,
}: {
  s: ApprovedSnapshot;
  status: ReturnType<typeof snapshotStatus>;
  history: PdfGenerationJob[];
  busy: string | null;
  onDownload: (s: ApprovedSnapshot, doc: Doc) => void;
  primary?: boolean;
}) {
  const issue = issueState(history, s.id);
  const docs = history.filter((j) => j.snapshotId === s.id);
  const origins = versionOriginsText(versionOrigins(s));
  // 8j: once the latest version is issued and still matches, the next proposal is the primary step. The version stays
  // available below to reprint and present, unchanged.
  const next = primary && issue.kind === "issued" && status.kind === "matches";
  const downloadPrimary = primary && !next;
  return (
    <div className="space-y-3" data-testid={`version-${s.version}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-serif text-lg text-ink-900">Version {s.version}</span>
        {issue.kind === "issued" ? <Badge tone="positive">Issued</Badge> : <Badge tone="navy">Approved, not issued</Badge>}
        {status.kind === "changed" && primary && <Badge tone="warning">Changed after approval</Badge>}
      </div>
      <div className="text-[12px] text-ink-600 break-words">
        Approved {formatDateTime(s.approvedAt)} by {s.approvedBy.name || "the advisor"}. {s.alternative.name}, {s.inputs.recommendations.length} action
        {s.inputs.recommendations.length === 1 ? "" : "s"}. Fingerprint <span className="font-mono">{s.fingerprint}</span>
        {s.note ? `. Note: “${s.note}”` : ""}
      </div>
      <p className={cn("text-[13px]", issue.kind === "failed" ? "text-negative-600" : issue.kind === "issued" ? "text-positive-600" : "text-ink-700")} data-testid={`issue-state-${s.version}`}>
        {issue.kind === "issued"
          ? `Client proposal issued ${formatDateTime(issue.at)}.` + (issue.lastFailed ? ` A later reprint failed: ${issue.lastFailed}` : "")
          : issue.kind === "failed"
            ? `Not issued. The last attempt failed: ${issue.reason}`
            : "Client proposal not issued yet."}
      </p>
      {primary && status.kind === "changed" && (
        <p className="text-[12px] text-warning-600">
          The working proposal changed after this version was approved ({status.parts.join(", ")}). These documents print version {s.version} as approved, not the changes.
        </p>
      )}
      {next && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-navy-50 px-3 py-2.5 ring-1 ring-inset ring-navy-200" data-testid="next-proposal">
          <Link
            href={NEXT_PROPOSAL_HREF}
            className="inline-flex h-8 items-center gap-2 rounded-md bg-navy-700 px-3 text-[13px] font-medium text-white hover:bg-navy-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-navy-300 focus-visible:ring-offset-1 max-sm:h-11"
            data-testid="prepare-next-proposal"
          >
            <FilePlus2 className="h-3.5 w-3.5" aria-hidden />
            Prepare the next proposal
          </Link>
          <span className="text-[12px] text-ink-700">Version {s.version} stays exactly as approved and issued. You confirm what is set aside before anything changes.</span>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          data-resolve={downloadPrimary || undefined}
          onClick={() => onDownload(s, "client_proposal")}
          loading={busy === `${s.id}:client_proposal`}
          iconLeft={<Download className="h-3.5 w-3.5" />}
          className={downloadPrimary ? "bg-positive-600 hover:bg-positive-500 active:bg-positive-600" : undefined}
          variant={downloadPrimary ? "primary" : "secondary"}
          data-testid={`client-proposal-${s.version}`}
        >
          {primary ? "Download the client proposal" : "Reprint the client proposal"}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => onDownload(s, "advisor_record")}
          loading={busy === `${s.id}:advisor_record`}
          iconLeft={<FileText className="h-3.5 w-3.5" />}
          data-testid={`advisor-record-${s.version}`}
        >
          {primary ? "Download the advisor record" : "Reprint the advisor record"}
        </Button>
        <a
          href={`/meeting/${s.id}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-md border border-ink-200 bg-white px-3 h-8 text-[12px] font-medium text-ink-900 hover:bg-slatey-50"
          data-testid={`present-${s.version}`}
        >
          Present version {s.version} <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
      <div className="text-[12px] text-ink-600" data-testid={`version-brief-${s.version}`}>
        {s.inputs.clientBrief
          ? // Final polish P2: one questionnaire count. A version with the discovery questionnaire states its required count,
            // from the profile it froze; an older one keeps its brief count. The documents are unchanged.
            (frozenDiscoveryCountText(s)
              ? `Client discovery frozen in this version: ${frozenDiscoveryCountText(s)!.replace(/^All/, "all")}`
              : `Client brief frozen in this version: ${s.inputs.clientBrief.counts.answered} of ${s.inputs.clientBrief.counts.total} answered, ${s.inputs.clientBrief.counts.reviewed} reviewed` +
                (s.inputs.clientBrief.notDiscussed.length ? `; not discussed: ${s.inputs.clientBrief.notDiscussed.map((q) => q.label).join(", ")}` : "")) +
            (s.inputs.clientBrief.conflicts.length ? `; ${s.inputs.clientBrief.conflicts.length} possible conflict${s.inputs.clientBrief.conflicts.length === 1 ? "" : "s"}` : "") +
            "."
          : "Approved before the client brief: its meeting view and PDFs show the client profile as it was then."}
      </div>
      <VersionExposure snapshot={s} />
      {origins && (
        <div className="text-[12px] text-ink-600" data-testid={`version-origins-${s.version}`}>
          Where its actions came from: {origins}. For your records; the client documents don&apos;t print it.
        </div>
      )}
      {docs.length > 0 && (
        <ul className="space-y-0.5 text-[12px]" data-testid={`documents-${s.version}`}>
          {docs.map((j) => {
            const l = documentLabel(j);
            return (
              <li key={j.id} className={cn(l.tone === "positive" ? "text-positive-600" : l.tone === "negative" ? "text-negative-600" : "text-ink-600")}>
                {formatDateTime(j.completedAt ?? j.startedAt)}: {l.text}
              </li>
            );
          })}
        </ul>
      )}
      <button
        type="button"
        onClick={() => onDownload(s, "draft")}
        disabled={busy === `${s.id}:draft`}
        className="text-[12px] font-medium text-navy-700 hover:underline disabled:opacity-60"
      >
        {busy === `${s.id}:draft` ? "Preparing the draft copy…" : "Watermarked draft copy"}
      </button>
    </div>
  );
}

/** Task 8: while Claude can read this engagement, Deliver says so and offers Stop sharing (with its explanation). */
/**
 * Owner's acceptance (22 Dec): recommendations still waiting for approval are named on Deliver, with the way to the one
 * approval flow, Approve version in Proposal (it approves them together with the version). Deliver approves none.
 */
function PendingApprovals() {
  const { proposal } = useNextAction();
  if (proposal.pending === 0) return null;
  return (
    <p role="note" className="rounded-md bg-warning-50 px-3 py-2 text-[13px] text-ink-800 ring-1 ring-inset ring-warning-500/40" data-testid="deliver-pending-approvals">
      {proposal.pending} {proposal.pending === 1 ? "recommendation waits" : "recommendations wait"} for your approval. A version holds only approved recommendations.{" "}
      <Link href={`${sectionHref("proposal")}?step=approve`} className="font-medium text-navy-700 hover:underline">
        Approve them in Proposal
      </Link>
    </p>
  );
}

/**
 * Review of #150: under a version that still matches, newer work in the working proposal (Claude's question, a returned
 * draft, recommendations waiting for approval) is named here, and the version stays as it is until the next is approved.
 */
function WorkSinceVersion({ version, matches }: { version: number; matches: boolean }) {
  const { proposal } = useNextAction();
  const work = workInHand(proposal);
  if (!matches || !work) return null;
  return (
    <p role="note" className="mt-4 rounded-md bg-warning-50 px-4 py-3 text-[13px] text-ink-800 ring-1 ring-inset ring-warning-500/40" data-testid="work-underway">
      <span className="font-semibold">New work in Proposal: {work}.</span> Version {version} stays as it is until you approve version {version + 1}.{" "}
      <Link href={sectionHref("proposal")} className="font-medium text-navy-700 hover:underline">
        Open Proposal
      </Link>
    </p>
  );
}

/**
 * Task 8: Claude's access from Deliver. Review of #151: it covers every live connection to the engagement; with more
 * than one it offers Stop all, and the button pins the connections when its dialog opens.
 */
function ClaudeAccess() {
  const share = useProposalShare();
  const [stopped, setStopped] = React.useState<{ at: Date; remaining: number } | null>(null);
  const live = share?.engagement ?? [];
  const line = stopped ? (
    <p role="status" className="rounded-md bg-slatey-50 px-4 py-3 text-[13px] text-ink-700 ring-1 ring-inset ring-ink-100" data-testid="deliver-stopped">
      {stoppedLine(stopped.at, undefined, live.length ? stopped.remaining : 0)}
    </p>
  ) : null;
  if (!live.length) return line;
  const many = live.length > 1;
  return (
    <>
      {line}
      <Card data-testid="deliver-claude-access">
        <CardBody className="space-y-2">
          <p className="text-[14px] font-medium text-ink-900" data-testid="deliver-claude-access-count">
            {many ? `Claude can read this engagement through ${live.length} connections` : "Claude can still read this engagement"}
          </p>
          <p className="text-[12px] text-ink-600">Stop sharing when you no longer need Claude for it. Nothing you approved changes.</p>
          <StopSharingButton
            shareId={many ? undefined : live[0].id}
            shareIds={many ? live.map((s) => s.id) : undefined}
            label={many ? "Stop all sharing for this engagement" : "Stop sharing"}
            testId="deliver-stop-sharing"
            onStopped={(at, ids) => {
              setStopped({ at, remaining: Math.max(0, live.length - ids.length) });
              share?.list.refresh();
            }}
          />
        </CardBody>
      </Card>
    </>
  );
}
