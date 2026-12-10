"use client";

import * as React from "react";
import Link from "next/link";
import { FileText, Presentation, RotateCcw, ShieldOff } from "lucide-react";
import { latestVersion, proposalStale, proposalStatus, useProto, versionCurrent, type Proto, type Version } from "@/prototype/store";
import { deskOf, mixOf, type ProtoWorkspace } from "@/prototype/engine";
import { readiness, TASK_LABEL } from "@/prototype/derive";
import Shell, { StageHead } from "./Shell";
import { Ribbon } from "./ProposalReview";
import { Btn, clock, CLASS_LABEL, classColor, Dialog, Pill, StatusLine, day, pct, usd } from "./ui";

/** What each delivery check means for the advisor: why it matters and where it is fixed. Text only; the check is the engine's. */
const ADVICE: Record<string, { why: string; action: string; href: string }> = {
  unverified_holdings: { why: "The proposal states these values as the clients' holdings.", action: "Confirm holdings", href: "/prototype/okafor/portfolio#confirm" },
  approved_recs: { why: "The client proposal presents only what you approved.", action: "Review the proposal", href: "/prototype/okafor/proposal#review" },
  advisor_profile: { why: "Your name and firm appear on every page.", action: "Open firm settings", href: "/prototype/firm" },
  client_profile: { why: "The proposal is addressed to the clients.", action: "Open client details", href: "/prototype/okafor/client" },
  imports_complete: { why: "A statement that doesn't add up can't be presented.", action: "Resolve in Portfolio", href: "/prototype/okafor/portfolio#discrepancy" },
  allocation_current: { why: "The facts changed after you approved the proposal.", action: "Review what changed", href: "/prototype/okafor/proposal#changed" },
};

function Readiness({ s }: { s: Proto }) {
  const r = readiness(s);
  return (
    <section className="panel" aria-labelledby="ready-main-h">
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5">
        <h2 id="ready-main-h" className="display text-[22px]">
          Delivery requirements
        </h2>
        {r.ready ? <Pill tone="ok">All {r.items.length} checks pass</Pill> : <Pill tone="warn">{`${r.open.length} open of ${r.items.length}`}</Pill>}
      </div>
      {r.ready ? (
        <div className="px-6 pb-5 pt-3">
          <StatusLine tone="ok">Holdings, proposal, disclosures and firm details are complete.</StatusLine>
        </div>
      ) : (
        <div className="px-6 pb-4">
          {r.groups.map((g) => (
            <div key={g.task} className="pt-3">
              <h3 className="text-[13.5px] font-semibold muted">{TASK_LABEL[g.task]}</h3>
              <ul>
                {g.items.map((c) => {
                  const a = ADVICE[c.code];
                  return (
                    <li key={c.code} className="rule-b flex flex-wrap items-center justify-between gap-3 py-3 last:border-b-0" data-testid={`ready-${c.code}`}>
                      <div className="min-w-0">
                        <div className="text-[14.5px] font-medium">{c.label}</div>
                        <div className="text-[13.5px] muted">{a?.why ?? c.detail}</div>
                      </div>
                      {a && (
                        <Link href={a.href} className="btn btn-secondary btn-sm no-underline">
                          {a.action}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** What the clients will be shown: the approved mix beside today's, from the shared evaluator. */
function Summary({ s }: { s: Proto }) {
  const strategy = s.ws.recommendations.find((r) => r.allocationStrategy && r.approvedByAdvisor);
  if (!strategy) return null;
  const mix = mixOf(s.ws, [], strategy.allocationStrategy!.proposedWeights);
  const by = (k: "currentPct" | "resultPct") => Object.fromEntries(mix.rows.map((r) => [r.assetClass, r[k]]));
  const trades = s.ws.recommendations.filter((r) => r.relatedHoldingId && r.approvedByAdvisor);
  const sold = trades.filter((r) => r.type === "reduce").reduce((n, r) => n + (r.actionAmount ?? 0), 0);
  const stale = proposalStale(s);
  return (
    <section className="panel panel-pad" aria-labelledby="sum-h">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] muted">Current proposal</span>
        {stale ? <Pill tone="warn">Changed since approval</Pill> : proposalStatus(s) === "Delivered" ? <Pill tone="ok">Delivered</Pill> : <Pill tone="ok">Approved</Pill>}
      </div>
      <h2 id="sum-h" className="display mt-1 text-[24px] leading-tight">
        {strategy.title}
      </h2>
      <div className="mt-5 flex flex-col gap-3">
        <Ribbon label="Today" weights={by("currentPct")} />
        <Ribbon label="Proposed" weights={by("resultPct")} strong />
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <div>
          <dt className="text-[13px] muted">Household assets</dt>
          <dd className="display num text-[22px]">{usd(mix.totals.current, { compact: true })}</dd>
        </div>
        <div>
          <dt className="text-[13px] muted">Trades</dt>
          <dd className="display num text-[22px]">{trades.length}</dd>
        </div>
        <div>
          <dt className="text-[13px] muted">Sold to rebalance</dt>
          <dd className="display num text-[22px]">{usd(sold, { compact: true })}</dd>
        </div>
      </dl>
    </section>
  );
}

type DocKind = "client" | "record";

/** Opens the document that was clicked; the other is one tab away. */
function DocPreview({ ws, version, reprint, kind, onClose }: { ws: ProtoWorkspace; version: Version; reprint?: boolean; kind: DocKind; onClose: () => void }) {
  return <DocBody key={`${version.n}-${kind}`} ws={ws} version={version} reprint={reprint} kind={kind} onClose={onClose} />;
}

/** A version's documents, from its frozen copy: a reprint shows exactly what was approved, never later changes. */
function DocBody({ ws, version, reprint, onClose, kind }: { ws: ProtoWorkspace; version: Version; reprint?: boolean; onClose: () => void; kind: DocKind }) {
  const [tab, setTab] = React.useState<DocKind>(kind);
  const sharing = version.sharing;
  const desk = deskOf(ws);
  const strategy = ws.recommendations.find((r) => r.allocationStrategy && r.approvedByAdvisor);
  const mix = strategy ? mixOf(ws, [], strategy.allocationStrategy!.proposedWeights) : null;
  return (
    <Dialog title={`${reprint ? "Reprint of version" : "Version"} ${version.n}`} onClose={onClose}>
      {reprint && (
        <div className="mb-4 rounded-lg p-3 text-[13.5px]" style={{ background: "var(--gold-soft)" }} data-testid="reprint-note">
          Version {version.n} exactly as approved on {day(version.approvedAt)} at {clock(version.approvedAt)}. It doesn&rsquo;t include later changes; those need a new version.
        </div>
      )}
      <div className="mb-3 flex gap-2">
        <button className={`pill ${tab === "client" ? "pill-info" : ""}`} style={{ height: 30, cursor: "pointer" }} aria-pressed={tab === "client"} onClick={() => setTab("client")} data-testid="tab-client">
          Client proposal
        </button>
        <button className={`pill ${tab === "record" ? "pill-info" : ""}`} style={{ height: 30, cursor: "pointer" }} aria-pressed={tab === "record"} onClick={() => setTab("record")} data-testid="tab-record">
          Advisor record
        </button>
      </div>
      <div className="rounded-lg border p-6" style={{ borderColor: "var(--rule)", background: "#fdfdfb" }} data-testid={`doc-view-${tab}`}>
        <div className="text-[12px] muted">Northfield Wealth Partners (fictional)</div>
        <div className="display mt-6 text-[26px] leading-tight">{tab === "client" ? "Investment proposal for the Okafor Household" : "Advisor record: Okafor Household"}</div>
        <div className="mt-1 text-[13px] muted">
          Version {version.n}, prepared by Elena Reyes, {day(version.generatedAt ?? version.approvedAt)}
        </div>
        {tab === "client" && mix ? (
          <div className="mt-6 flex flex-col gap-2 text-[13px]">
            {mix.rows.map((r) => (
              <div key={r.assetClass} className="flex items-center gap-3">
                <span className="w-[88px]">{CLASS_LABEL[r.assetClass]}</span>
                <span className="num w-[44px] text-right muted">{pct(r.currentPct, 0)}</span>
                <span className="faint">to</span>
                <span className="num w-[44px] font-semibold">{pct(r.resultPct, 0)}</span>
                <span className="h-2 flex-1 rounded-full" style={{ background: "var(--rule-2)" }}>
                  <span className="block h-2 rounded-full" style={{ width: `${r.resultPct}%`, background: classColor(r.assetClass) }} />
                </span>
              </div>
            ))}
            <div className="mt-3 muted">Planned withdrawal: {version.withdrawal}</div>
          </div>
        ) : (
          <ul className="mt-6 flex flex-col gap-1 text-[13px]">
            <li>Inputs: 2 statements dated 30 Nov 2026, {usd(desk.totals.current)} in 2 accounts</li>
            <li>Planned withdrawal: {version.withdrawal}</li>
            <li>Approved: strategy and {version.trades} trades; version {version.n} approved {day(version.approvedAt)}, {clock(version.approvedAt)}</li>
            <li>Readiness: all checks passed when version {version.n} was approved</li>
            <li data-testid="record-sharing">
              Claude: {sharing.updates} update{sharing.updates === 1 ? "" : "s"} shared; proposal decided from update {sharing.decidedFrom ?? "none"}
            </li>
            <li className="mt-2 text-[12px] muted">Sharing history when version {version.n} was approved</li>
            {sharing.events.map((e) => (
              <li key={e.id} className="text-[12.5px]" data-testid="record-event">
                {clock(e.at)}: {e.text}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-6 text-[11px] faint">Prototype preview. Fictional clients and figures.</div>
      </div>
    </Dialog>
  );
}

/** Approved versions that no longer describe the workspace (or all of them, once a later one exists): each reprints as approved. */
function Versions({ s, onReprint }: { s: Proto; onReprint: (v: Version) => void }) {
  const current = versionCurrent(s);
  const earlier = s.versions.filter((v, i) => !(i === s.versions.length - 1 && current));
  if (!earlier.length) return null;
  return (
    <section className="panel" aria-labelledby="versions-h" data-testid="versions">
      <div className="px-6 pt-5">
        <h2 id="versions-h" className="font-semibold">
          Earlier versions
        </h2>
        <p className="text-[14px] muted">Kept exactly as approved. A reprint never includes later changes.</p>
      </div>
      <div className="overflow-x-auto px-6 pb-4 pt-2">
        <table className="w-full text-[14px]">
          <thead>
            <tr className="text-left text-[12.5px] muted">
              <th className="py-2 pr-3 font-normal">Version</th>
              <th className="py-2 pr-3 font-normal">Approved</th>
              <th className="hidden py-2 pr-3 font-normal sm:table-cell">Withdrawal</th>
              <th className="hidden py-2 pr-3 font-normal sm:table-cell">Mix</th>
              <th className="py-2 font-normal" />
            </tr>
          </thead>
          <tbody>
            {earlier.map((v) => (
              <tr key={v.n} className="rule-t" data-testid={`version-${v.n}`}>
                <td className="py-2.5 pr-3 font-semibold">{v.n}</td>
                <td className="py-2.5 pr-3 num">
                  {day(v.approvedAt)}, {clock(v.approvedAt)}
                  {v.generatedAt && <span className="block text-[12.5px] muted">Delivered</span>}
                </td>
                <td className="hidden py-2.5 pr-3 num sm:table-cell">{v.withdrawal}</td>
                <td className="hidden py-2.5 pr-3 num sm:table-cell">{v.mix}</td>
                <td className="py-2.5 text-right">
                  <Btn variant="secondary" size="sm" onClick={() => onReprint(v)} data-testid={`reprint-${v.n}`}>
                    <RotateCcw size={14} aria-hidden />
                    Reprint version {v.n}
                  </Btn>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Present({ s, onClose }: { s: Proto; onClose: () => void }) {
  const strategy = s.ws.recommendations.find((r) => r.allocationStrategy)!;
  const mix = mixOf(s.ws, [], strategy.allocationStrategy!.proposedWeights);
  return (
    <div className="fixed inset-0 z-[70] flex flex-col" style={{ background: "var(--ink)", color: "#fff" }} role="dialog" aria-modal="true" aria-label="Presentation">
      <div className="flex items-center justify-between px-6 py-4">
        <span className="display text-[18px]">Okafor Household</span>
        <Btn variant="secondary" size="sm" onClick={onClose}>
          End presentation
        </Btn>
      </div>
      <div className="mx-auto flex w-full max-w-[900px] flex-1 flex-col justify-center px-6">
        <div className="display text-[44px] leading-tight">{strategy.title}</div>
        <div className="mt-10 flex flex-col gap-5">
          {mix.rows.map((r) => (
            <div key={r.assetClass} className="grid grid-cols-[120px_1fr_120px] items-center gap-4">
              <span className="text-[17px]">{CLASS_LABEL[r.assetClass]}</span>
              <span className="relative h-3 rounded-full" style={{ background: "rgba(255,255,255,0.12)" }}>
                <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${r.currentPct}%`, background: "rgba(255,255,255,0.35)" }} />
                <span className="absolute -bottom-2 h-1 rounded-full" style={{ width: `${r.resultPct}%`, background: "var(--gold)" }} />
              </span>
              <span className="num text-right text-[17px]">
                {pct(r.currentPct, 0)} <span style={{ opacity: 0.6 }}>to</span> {pct(r.resultPct, 0)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function StopSharing({ s }: { s: Proto }) {
  const [confirming, setConfirming] = React.useState(false);
  if (s.connection.status === "stopped" && s.stoppedAt)
    return (
      <section id="stop" className="panel panel-pad scroll-mt-6 arrive" aria-labelledby="stop-h" data-testid="stopped">
        <h2 id="stop-h" className="font-semibold">
          Sharing stopped at {clock(s.stoppedAt)}
        </h2>
        <ul className="mt-2 flex flex-col gap-1 text-[14px]">
          <li>Claude can no longer read this engagement.</li>
          <li>Your approved proposal and documents are unchanged.</li>
          <li>To work with Claude again, reconnect and share.</li>
        </ul>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/prototype" className="btn btn-primary no-underline">
            Back to engagements
          </Link>
          <Link href="/prototype/okafor/proposal#claude" className="btn btn-secondary no-underline">
            Reconnect Claude
          </Link>
        </div>
      </section>
    );
  if (s.connection.status !== "connected") return null;
  return (
    <section id="stop" className="panel panel-pad scroll-mt-6" aria-labelledby="stop-h">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="stop-h" className="font-semibold">
            Claude can still read this engagement
          </h2>
          <p className="text-[14px] muted">Stop sharing when you no longer need Claude for it.</p>
        </div>
        <Btn variant="secondary" onClick={() => setConfirming(true)} data-testid="stop-sharing">
          <ShieldOff size={16} aria-hidden />
          Stop sharing
        </Btn>
      </div>
      {confirming && (
        <Dialog title="Stop sharing with Claude?" onClose={() => setConfirming(false)}>
          <ul className="flex flex-col gap-2.5 text-[14.5px]">
            <li>
              <span className="font-semibold">Claude loses access</span> to the Okafor engagement right away.
            </li>
            <li>What Claude already received may remain in that Claude conversation.</li>
            <li>To continue with Claude later, you reconnect and share again.</li>
            <li>Your approved proposal, documents and recommendations stay as they are.</li>
          </ul>
          <div className="mt-6 flex justify-end gap-2">
            <Btn variant="secondary" onClick={() => setConfirming(false)}>
              Keep sharing
            </Btn>
            <Btn
              variant="danger"
              onClick={() => {
                s.stopSharing();
                setConfirming(false);
              }}
              data-testid="stop-confirm"
            >
              Stop sharing
            </Btn>
          </div>
        </Dialog>
      )}
    </section>
  );
}

/** The current proposal's documents: approve a version of exactly these facts, generate, deliver. */
function Current({ s, onOpen, onPresent }: { s: Proto; onOpen: (v: Version, kind: DocKind) => void; onPresent: () => void }) {
  const r = readiness(s);
  const v = latestVersion(s);
  const current = versionCurrent(s);
  const gen = s.delivery.status;
  const n = (v?.n ?? 0) + 1;
  if (!current)
    return (
      <section className="panel panel-pad" aria-labelledby="gen-h">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 id="gen-h" className="font-semibold">
              Approve version {n}
            </h2>
            <p className="max-w-[56ch] text-[14px] muted">
              {!s.proposal.approvedAt
                ? "Available once you approve the proposal."
                : r.ready
                  ? `Freezes the figures, brief and approvals the documents will show.${v ? ` Version ${v.n} stays as it was.` : ""}`
                  : "Available when every requirement above passes."}
            </p>
          </div>
          <Btn disabled={!r.ready || !s.proposal.approvedAt} onClick={s.approveVersion} data-testid="approve-version">
            Approve version {n}
          </Btn>
        </div>
      </section>
    );
  if (v!.generatedAt && gen !== "generating")
    return (
      <section className="panel panel-pad" aria-labelledby="gen-h">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="gen-h" className="font-semibold">
            Documents for version {v!.n}
          </h2>
          <Pill tone="ok">Delivered {day(v!.generatedAt)}</Pill>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {[
            { k: "client", t: "Client proposal", d: "14 pages" },
            { k: "record", t: "Advisor record", d: "6 pages" },
          ].map((doc) => (
            <button key={doc.k} className="flex items-center gap-3 rounded-lg border p-4 text-left hover:border-[var(--slate-2)]" style={{ borderColor: "var(--rule)" }} onClick={() => onOpen(v!, doc.k as DocKind)} data-testid={`doc-${doc.k}`}>
              <FileText size={22} style={{ color: "var(--navy)" }} aria-hidden />
              <span>
                <span className="block font-semibold text-[14.5px]">{doc.t}</span>
                <span className="block text-[13px] muted">PDF, {doc.d}</span>
              </span>
            </button>
          ))}
          <button id="present" className="flex items-center gap-3 rounded-lg border p-4 text-left hover:border-[var(--slate-2)]" style={{ borderColor: "var(--rule)" }} onClick={onPresent}>
            <Presentation size={22} style={{ color: "var(--navy)" }} aria-hidden />
            <span>
              <span className="block font-semibold text-[14.5px]">Present</span>
              <span className="block text-[13px] muted">Full screen, for the meeting</span>
            </span>
          </button>
        </div>
      </section>
    );
  return (
    <section className="panel panel-pad" aria-labelledby="gen-h">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="gen-h" className="font-semibold">
            Generate version {v!.n} documents
          </h2>
          <div className="mt-1">
            {gen === "generating" ? (
              <StatusLine tone="busy">Generating the client proposal and advisor record</StatusLine>
            ) : gen === "failed" ? (
              <StatusLine tone="err">
                <span data-testid="generate-failed">Documents not generated. {s.delivery.error}</span>
              </StatusLine>
            ) : (
              <p className="text-[14px] muted">Version {v!.n} approved at {clock(v!.approvedAt)}.</p>
            )}
          </div>
        </div>
        <Btn size="lg" loading={gen === "generating"} onClick={() => void s.generate()} data-testid="generate">
          {gen === "failed" && <RotateCcw size={17} aria-hidden />}
          {gen === "failed" ? "Generate documents again" : "Generate documents"}
        </Btn>
      </div>
    </section>
  );
}

export default function DeliverStage() {
  const s = useProto();
  const [open, setOpen] = React.useState<{ v: Version; reprint: boolean; kind: DocKind } | null>(null);
  const [presenting, setPresenting] = React.useState(false);
  const status = proposalStatus(s);
  return (
    <Shell stage="deliver">
      <StageHead title="Deliver" sub="Check the proposal is complete, approve a version, then generate its documents." />
      <div id="deliver" className="flex flex-col gap-5 scroll-mt-6">
        <Summary s={s} />
        {status !== "Delivered" && <Readiness s={s} />}
        <Current s={s} onOpen={(v, kind) => setOpen({ v, reprint: false, kind })} onPresent={() => setPresenting(true)} />
        <Versions
          s={s}
          onReprint={(v) => {
            s.reprint(v.n);
            setOpen({ v, reprint: true, kind: "client" });
          }}
        />
        <StopSharing s={s} />
      </div>
      {open && <DocPreview ws={open.v.snapshot} version={open.v} reprint={open.reprint} kind={open.kind} onClose={() => setOpen(null)} />}
      {presenting && <Present s={s} onClose={() => setPresenting(false)} />}
    </Shell>
  );
}
