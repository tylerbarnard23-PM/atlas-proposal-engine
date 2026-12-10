"use client";

import * as React from "react";
import Link from "next/link";
import { FileText, Presentation, RotateCcw, ShieldOff } from "lucide-react";
import { useProto, type Proto } from "@/prototype/store";
import { deskOf, mixOf } from "@/prototype/engine";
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
  return (
    <section className="panel panel-pad" aria-labelledby="sum-h">
      <div className="text-[13px] muted">Approved proposal</div>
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

function DocPreview({ s, kind, onClose }: { s: Proto; kind: "client" | "record"; onClose: () => void }) {
  const desk = deskOf(s.ws);
  const strategy = s.ws.recommendations.find((r) => r.allocationStrategy);
  const mix = strategy ? mixOf(s.ws, [], strategy.allocationStrategy!.proposedWeights) : null;
  return (
    <Dialog title={kind === "client" ? "Client proposal" : "Advisor record"} onClose={onClose}>
      <div className="rounded-lg border p-6" style={{ borderColor: "var(--rule)", background: "#fdfdfb" }}>
        <div className="text-[12px] muted">Northfield Wealth Partners (fictional)</div>
        <div className="display mt-6 text-[26px] leading-tight">{kind === "client" ? "Investment proposal for the Okafor Household" : "Advisor record: Okafor Household"}</div>
        <div className="mt-1 text-[13px] muted">Prepared by Elena Reyes, {day(s.delivery.generatedAt)}</div>
        {kind === "client" && mix ? (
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
          </div>
        ) : (
          <ul className="mt-6 flex flex-col gap-1 text-[13px]">
            <li>Inputs: 2 statements dated 30 Nov 2026, {usd(desk.totals.current)} in 2 accounts</li>
            <li>Claude shares: update {s.share.revision}, read by Claude at {clock(s.share.readAt)}</li>
            <li>Approved: strategy and {s.ws.recommendations.filter((r) => r.relatedHoldingId && r.approvedByAdvisor).length} trades, {day(s.proposal.approvedAt)}</li>
            <li>Readiness: all checks passed at approval</li>
          </ul>
        )}
        <div className="mt-6 text-[11px] faint">Prototype preview. Fictional clients and figures.</div>
      </div>
    </Dialog>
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

export default function DeliverStage() {
  const s = useProto();
  const r = readiness(s);
  const [preview, setPreview] = React.useState<"client" | "record" | null>(null);
  const [presenting, setPresenting] = React.useState(false);
  const gen = s.delivery.status;
  return (
    <Shell stage="deliver">
      <StageHead title="Deliver" sub="Check the proposal is complete, approve this version, then generate the documents." />
      <div id="deliver" className="flex flex-col gap-5 scroll-mt-6">
        <Summary s={s} />
        <Readiness s={s} />
        <section className="panel panel-pad" aria-labelledby="gen-h">
          {!s.delivery.versionApprovedAt ? (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 id="gen-h" className="font-semibold">
                  Approve version 1
                </h2>
                <p className="text-[14px] muted">{r.ready ? "Freezes the figures, brief and approvals the documents will show." : "Available when every requirement above passes."}</p>
              </div>
              <Btn disabled={!r.ready} onClick={s.approveVersion} data-testid="approve-version">
                Approve version 1
              </Btn>
            </div>
          ) : gen === "done" ? (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="gen-h" className="font-semibold">
                  Documents for version 1
                </h2>
                <Pill tone="ok">Delivered {day(s.delivery.generatedAt)}</Pill>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {[
                  { k: "client" as const, t: "Client proposal", d: "14 pages" },
                  { k: "record" as const, t: "Advisor record", d: "6 pages" },
                ].map((doc) => (
                  <button key={doc.k} className="flex items-center gap-3 rounded-lg border p-4 text-left hover:border-[var(--slate-2)]" style={{ borderColor: "var(--rule)" }} onClick={() => setPreview(doc.k)} data-testid={`doc-${doc.k}`}>
                    <FileText size={22} style={{ color: "var(--navy)" }} aria-hidden />
                    <span>
                      <span className="block font-semibold text-[14.5px]">{doc.t}</span>
                      <span className="block text-[13px] muted">PDF, {doc.d}</span>
                    </span>
                  </button>
                ))}
                <button id="present" className="flex items-center gap-3 rounded-lg border p-4 text-left hover:border-[var(--slate-2)]" style={{ borderColor: "var(--rule)" }} onClick={() => setPresenting(true)}>
                  <Presentation size={22} style={{ color: "var(--navy)" }} aria-hidden />
                  <span>
                    <span className="block font-semibold text-[14.5px]">Present</span>
                    <span className="block text-[13px] muted">Full screen, for the meeting</span>
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 id="gen-h" className="font-semibold">
                  Generate the client proposal and advisor record
                </h2>
                <div className="mt-1">
                  {gen === "generating" ? (
                    <StatusLine tone="busy">Generating 2 documents from version 1</StatusLine>
                  ) : gen === "failed" ? (
                    <StatusLine tone="err">
                      <span data-testid="generate-failed">Documents not generated. {s.delivery.error}</span>
                    </StatusLine>
                  ) : (
                    <p className="text-[14px] muted">Version 1 approved at {clock(s.delivery.versionApprovedAt)}.</p>
                  )}
                </div>
              </div>
              <Btn size="lg" loading={gen === "generating"} onClick={() => void s.generate()} data-testid="generate">
                {gen === "failed" && <RotateCcw size={17} aria-hidden />}
                {gen === "failed" ? "Try again" : "Generate documents"}
              </Btn>
            </div>
          )}
        </section>
        <StopSharing s={s} />
      </div>
      {preview && <DocPreview s={s} kind={preview} onClose={() => setPreview(null)} />}
      {presenting && <Present s={s} onClose={() => setPresenting(false)} />}
    </Shell>
  );
}
