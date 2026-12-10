"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Copy, Link2, Lock, MessageSquare, RotateCcw, Send } from "lucide-react";
import { answerValue, describeAnswer, QUESTIONS } from "@/engines/clientDiscovery";
import { retainConflict, shareChecks, type ProtoWorkspace, type ShareCheck } from "@/prototype/engine";
import { continueAt } from "@/prototype/derive";
import { questionState, shareChanged, useProto, type Proto } from "@/prototype/store";
import { RetainPicker, WithdrawalFields } from "./ClientStage";
import { CostBasisCell } from "./PortfolioStage";
import { Btn, clock, Dialog, Pill, Seg, StatusLine, usd } from "./ui";

const LEVEL_TEXT: Record<ShareCheck["level"], { title: string; note: string }> = {
  required: { title: "Needed before sharing", note: "Claude can't prepare a sound proposal without these." },
  unknown_ok: { title: "Record now or mark unknown", note: "Unknown is a valid answer; Claude will treat it as unknown." },
  optional: { title: "Optional", note: "Answering now saves a round trip with Claude." },
};

function Fix({ c }: { c: ShareCheck }) {
  const s = useProto();
  switch (c.fix.kind) {
    case "withdrawal_currency":
      return (
        <select className="select input-warn w-[130px]" value="" onChange={(e) => e.target.value && s.setWithdrawalCurrency(e.target.value)} aria-label="Withdrawal currency" data-testid="check-currency">
          <option value="">Currency</option>
          <option value="USD">USD</option>
          <option value="EUR">EUR</option>
          <option value="GBP">GBP</option>
        </select>
      );
    case "withdrawal_timing":
    case "withdrawal_amount":
      return <WithdrawalFields compact />;
    case "tax_treatment": {
      const a = s.ws.accounts.find((x) => x.id === c.fix.id)!;
      return (
        <Seg
          label={`Tax treatment for ${a.name}`}
          value={null}
          options={[
            { value: a.type === "brokerage" ? "taxable" : "tax_deferred", label: a.type === "brokerage" ? "Taxable" : "Tax-deferred" },
            { value: "unknown", label: "Unknown" },
          ]}
          onChange={(v) => s.setTax(a.id, v as "taxable")}
        />
      );
    }
    case "cost_basis": {
      const missing = s.ws.holdings.filter((h) => h.accountId === "acc_p_okafor_joint" && h.assetClass !== "cash" && h.costBasis == null && !h.costBasisUnknown);
      return (
        <div className="flex w-full flex-col gap-2">
          {missing.map((h) => (
            <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 text-[14px]">
              <span>{h.assetName}</span>
              <CostBasisCell h={h} taxable />
            </div>
          ))}
          <button className="btn btn-quiet btn-sm self-start" onClick={() => missing.forEach((h) => s.setCostBasis(h.id, "unknown"))}>
            Mark all {missing.length} unknown
          </button>
        </div>
      );
    }
    case "retain_conflict":
      return <ConflictResolver s={s} />;
    case "discrepancy":
      return (
        <Link href="/prototype/okafor/portfolio#discrepancy" className="btn btn-secondary btn-sm no-underline">
          Resolve in Portfolio
        </Link>
      );
    case "discovery":
      if (c.fix.id === "securitiesToRetain") {
        const names = [...new Set(s.ws.holdings.filter((h) => h.assetClass !== "cash").map((h) => h.assetName))];
        return <RetainPicker names={names} value={null} onChange={(v) => s.answer("securitiesToRetain", { securities: v })} />;
      }
      return (
        <Link href="/prototype/okafor/client#discovery" className="btn btn-secondary btn-sm no-underline">
          Answer in Goals and risk
        </Link>
      );
  }
}

export function Checks({ s }: { s: Proto }) {
  const checks = shareChecks(s.ws, { discrepancyOpen: s.discrepancy === "open" });
  const levels: ShareCheck["level"][] = ["required", "unknown_ok", "optional"];
  const required = checks.filter((c) => c.level === "required").length;
  return (
    <section id="checks" className="panel scroll-mt-6" aria-labelledby="checks-h">
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5">
        <h2 id="checks-h" className="display text-[22px]">
          Before you share
        </h2>
        {required === 0 ? <Pill tone="ok">Ready to share</Pill> : <Pill tone="warn">{`${required} needed`}</Pill>}
      </div>
      {checks.length === 0 ? (
        <div className="px-6 pb-5 pt-2">
          <StatusLine tone="ok">The brief and portfolio are complete.</StatusLine>
        </div>
      ) : (
        <div className="px-6 pb-3">
          {levels.map((lvl) => {
            const items = checks.filter((c) => c.level === lvl);
            if (!items.length) return null;
            return (
              <div key={lvl} className="pt-3">
                <div className="flex items-baseline gap-2">
                  <h3 className="text-[13.5px] font-semibold" style={{ color: lvl === "required" ? "var(--amber)" : "var(--slate)" }}>
                    {LEVEL_TEXT[lvl].title}
                  </h3>
                  <span className="text-[12.5px] faint">{LEVEL_TEXT[lvl].note}</span>
                </div>
                <ul className="mt-1">
                  {items.map((c) => (
                    <li key={c.id} className={`rule-b flex flex-wrap items-center justify-between gap-3 py-3 last:border-b-0 ${c.fix.kind === "retain_conflict" ? "flex-col items-stretch" : ""}`} data-testid={`check-${c.id}`}>
                      {c.fix.kind !== "retain_conflict" && <span className="text-[14.5px]">{c.title}</span>}
                      <Fix c={c} />
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/**
 * What must be fixed before an update can be shared, each with its field, wherever the share action is offered. A share
 * button is never shown while one of these is open.
 */
export function RequiredFixes({ s, checks, lead }: { s: Proto; checks: ShareCheck[]; lead: string }) {
  const conflict = checks.some((c) => c.fix.kind === "retain_conflict");
  const others = checks.filter((c) => c.fix.kind !== "retain_conflict");
  return (
    <div className="flex flex-col gap-3" data-testid="required-fixes">
      {conflict && <ConflictResolver s={s} />}
      {others.length > 0 && (
        <div className="rounded-[10px] border p-4" style={{ borderColor: "#ecd9ae", background: "var(--amber-soft)" }} role="alert">
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" style={{ color: "var(--amber)" }} aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="text-[14.5px] font-semibold">{lead}</div>
              <ul className="mt-2 flex flex-col gap-3">
                {others.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2" data-testid={`fix-${c.id}`}>
                    <span className="text-[14px]">{c.title}</span>
                    <Fix c={c} />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const CONNECTOR_URL = "https://stratovell.example/mcp";

function ConnectDialog({ onClose }: { onClose: () => void }) {
  const s = useProto();
  const [copied, setCopied] = React.useState(false);
  const busy = s.connection.status === "connecting";
  return (
    <Dialog title="Connect Claude" onClose={onClose}>
      <ol className="flex flex-col gap-4 text-[14.5px]">
        <li className="flex gap-3">
          <span className="stage-num shrink-0">1</span>
          <div className="min-w-0 flex-1">
            In Claude, open Settings, then Connectors, and add Stratovell with this address.
            <div className="mt-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-md border px-3 py-2 text-[13px]" style={{ borderColor: "var(--rule)", background: "var(--mist)" }}>
                {CONNECTOR_URL}
              </code>
              <Btn variant="secondary" size="sm" onClick={() => setCopied(true)}>
                <Copy size={14} aria-hidden />
                {copied ? "Copied" : "Copy"}
              </Btn>
            </div>
          </div>
        </li>
        <li className="flex gap-3">
          <span className="stage-num shrink-0">2</span>
          <div>Sign in to Stratovell when Claude asks. This page updates when the connection is made.</div>
        </li>
      </ol>
      <div className="mt-5 rounded-lg p-3 text-[13.5px]" style={{ background: "var(--gold-soft)" }}>
        Prototype: Claude is simulated. The button below stands in for signing in from Claude.
      </div>
      <div className="mt-5 flex items-center justify-between gap-3">
        {busy ? <StatusLine tone="busy">Waiting for Claude to sign in</StatusLine> : <span />}
        <Btn
          onClick={async () => {
            await s.connect();
            onClose();
          }}
          loading={busy}
          data-testid="simulate-signin"
        >
          Sign in from Claude
        </Btn>
      </div>
    </Dialog>
  );
}

export function Connection({ s }: { s: Proto }) {
  const [open, setOpen] = React.useState(false);
  const c = s.connection.status;
  return (
    <section id="claude" className="panel panel-pad scroll-mt-6" aria-labelledby="conn-h">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Link2 size={20} className="mt-1 shrink-0" style={{ color: "var(--navy)" }} aria-hidden />
          <div>
            <h2 id="conn-h" className="font-semibold">
              {c === "connected" ? "Claude is connected" : c === "expired" ? "The Claude connection expired" : c === "stopped" ? "Sharing is stopped" : "Connect Claude"}
            </h2>
            <p className="text-[14px] muted">
              {c === "connected"
                ? `Since ${clock(s.connection.at)}. Claude reads only what you share.`
                : c === "expired"
                  ? "Your answers and shared updates are kept. Reconnect to continue the same conversation."
                  : c === "stopped"
                    ? "Claude can't read this engagement. Reconnect to share again."
                    : "Claude prepares the proposal from what you share. Names and account numbers are never shared."}
            </p>
          </div>
        </div>
        {c !== "connected" && (
          <Btn variant={c === "not_connected" ? "primary" : "secondary"} onClick={() => setOpen(true)} loading={c === "connecting"} data-testid="connect-claude">
            {c === "not_connected" ? "Connect Claude" : "Reconnect"}
          </Btn>
        )}
      </div>
      {open && <ConnectDialog onClose={() => setOpen(false)} />}
    </section>
  );
}

function SharedSummary({ s }: { s: Proto }) {
  const answered = QUESTIONS.filter((q) => describeAnswer(s.ws.client, q.id) != null);
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <div>
        <h3 className="text-[13.5px] font-semibold">Claude will see</h3>
        <ul className="mt-2 flex flex-col gap-1.5 text-[14px]">
          <li>2 accounts as Account 1 and Account 2, with tax treatment</li>
          <li>{s.ws.holdings.length} holdings: class, value and cost basis</li>
          <li>
            {answered.length} answers about goals and risk
            <details className="mt-1">
              <summary className="cursor-pointer text-[13px]" style={{ color: "var(--navy)" }}>
                Show answers
              </summary>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
                {answered.map((q) => (
                  <React.Fragment key={q.id}>
                    <dt className="muted">{q.label}</dt>
                    <dd>{describeAnswer(s.ws.client, q.id)}</dd>
                  </React.Fragment>
                ))}
              </dl>
            </details>
          </li>
        </ul>
      </div>
      <div>
        <h3 className="flex items-center gap-1.5 text-[13.5px] font-semibold">
          <Lock size={14} aria-hidden />
          Never shared
        </h3>
        <p className="mt-2 text-[14px] muted">Client names, account numbers, custodian, addresses and your private notes.</p>
      </div>
    </div>
  );
}

/** Finding A: every state of a share is visible, and there is one action at a time. */
export function ShareStatus({ s }: { s: Proto }) {
  const st = s.share.status;
  const changed = shareChanged(s);
  if (st === "sending") return <StatusLine tone="busy">Sending update {s.share.revision + 1} to Stratovell</StatusLine>;
  if (st === "failed")
    return (
      <StatusLine tone="err">
        <span data-testid="share-failed">Update not shared. {s.share.error}</span>
      </StatusLine>
    );
  if (st === "saved" && changed) return <StatusLine tone="warn">You changed the engagement after update {s.share.revision}. Claude still has the earlier version.</StatusLine>;
  if (st === "saved")
    return (
      <div className="flex flex-col gap-1.5" data-testid="share-saved">
        <StatusLine tone="ok">
          Update {s.share.revision} saved at {clock(s.share.sentAt)} and available to Claude.
        </StatusLine>
        {s.share.readRevision === s.share.revision ? (
          <StatusLine tone="ok">Claude read update {s.share.revision} at {clock(s.share.readAt)}.</StatusLine>
        ) : (
          <StatusLine tone="info">Claude hasn&rsquo;t read it yet. Continue in Claude.</StatusLine>
        )}
      </div>
    );
  return null;
}

export function Share({ s }: { s: Proto }) {
  const [reviewed, setReviewed] = React.useState(false);
  const required = shareChecks(s.ws, { discrepancyOpen: s.discrepancy === "open" }).filter((c) => c.level === "required").length;
  const first = s.share.revision === 0;
  const changed = shareChanged(s);
  const canSend = s.connection.status === "connected" && required === 0 && s.share.status !== "sending" && (first || changed || s.share.status === "failed") && (!first || reviewed);
  // Saved and unchanged: the Continue in Claude box and the timeline say so; nothing to repeat here.
  if (s.share.status === "saved" && !changed) return null;
  return (
    <section id="share" className="panel scroll-mt-6" aria-labelledby="share-h">
      <div className="px-6 pt-5">
        <h2 id="share-h" className="display text-[22px]">
          {first ? "Review and share with Claude" : "Share the update with Claude"}
        </h2>
      </div>
      <div className="px-6 pb-5 pt-3">
        {first ? <SharedSummary s={s} /> : <p className="text-[14.5px]">Claude gets the changed answers and keeps the same conversation.</p>}
        {first && (
          <label className="mt-5 flex items-start gap-2.5 text-[14.5px]">
            <input type="checkbox" className="mt-1" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} data-testid="consent" />
            <span>I reviewed these answers with Daniel and Priya and authorize sharing them with Claude.</span>
          </label>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <Btn size="lg" disabled={!canSend} loading={s.share.status === "sending"} onClick={() => void s.sendShare(first ? "the engagement" : "your changes")} data-testid="share-send">
            {s.share.status === "failed" ? <RotateCcw size={17} aria-hidden /> : <Send size={17} aria-hidden />}
            {s.share.status === "failed" ? "Share the update again" : first ? "Share with Claude" : "Share update"}
          </Btn>
          {s.connection.status !== "connected" && <span className="text-[14px] muted">Connect Claude first.</span>}
          {s.connection.status === "connected" && required > 0 && <span className="text-[14px] muted">Resolve the items above first.</span>}
        </div>
        <div className="mt-3">
          <ShareStatus s={s} />
        </div>
      </div>
    </section>
  );
}

const PROMPT_FIRST = "Please prepare the allocation proposal for the engagement I shared from Stratovell.";
const PROMPT_UPDATE = "I shared an update in Stratovell. Please continue the proposal.";

/** The one action once an update is saved: continue in the same Claude conversation (finding 1). */
export function ContinueInClaude({ s }: { s: Proto }) {
  const [copied, setCopied] = React.useState(false);
  const prompt = s.share.revision > 1 ? PROMPT_UPDATE : PROMPT_FIRST;
  if (s.claude.phase === "reading") return <StatusLine tone="busy">Claude is reading update {s.share.revision}</StatusLine>;
  return (
    <div id="continue" className="scroll-mt-6 rounded-lg border p-4" style={{ borderColor: "var(--rule)", background: "var(--paper)" }}>
      <div className="text-[13px] muted">Update {s.share.revision} is saved. Continue in the same Claude conversation with</div>
      <p className="mt-1 text-[14.5px]">&ldquo;{prompt}&rdquo;</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Btn onClick={() => void s.askClaude(prompt)} data-testid="ask-claude">
          <MessageSquare size={15} aria-hidden />
          Continue in Claude
        </Btn>
        <Btn variant="secondary" onClick={() => setCopied(true)}>
          <Copy size={14} aria-hidden />
          {copied ? "Copied" : "Copy message"}
        </Btn>
      </div>
    </div>
  );
}

/** The simulated Claude conversation, labelled as prototype data. */
export function ClaudePanel({ s }: { s: Proto }) {
  const reading = s.claude.phase === "reading";
  const q = questionState(s);
  // Continue in Claude appears once per screen: on the question's or change card when they carry it, otherwise here.
  const showContinue = continueAt(s) === "conversation";
  if (s.share.revision === 0 && s.messages.length === 0) return null;
  return (
    <section className="panel" aria-labelledby="claude-h">
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5">
        <h2 id="claude-h" className="flex items-center gap-2 font-semibold">
          <MessageSquare size={18} aria-hidden />
          Your conversation in Claude
        </h2>
        <span className="prototype-tag">Simulated Claude, prototype data</span>
      </div>
      {s.messages.length > 0 && (
        <ol className="flex flex-col gap-3 px-6 pt-4" aria-live="polite">
          {s.messages.map((m) => (
            <li key={m.id} className={`flex ${m.from === "advisor" ? "justify-end" : "justify-start"}`}>
              {m.from === "tool" ? (
                <span className="text-[13px]" style={{ color: m.tone === "error" ? "var(--brick)" : "var(--slate)" }}>
                  {m.text}
                </span>
              ) : (
                <div
                  className="max-w-[78%] rounded-xl px-4 py-2.5 text-[14.5px]"
                  style={m.from === "advisor" ? { background: "var(--ink)", color: "#fff" } : { background: m.tone === "error" ? "var(--brick-soft)" : "var(--mist)", color: m.tone === "error" ? "var(--brick)" : "var(--ink)" }}
                >
                  {m.text}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      <div className="px-6 pb-5 pt-4">{reading && q == null ? <StatusLine tone="busy">Claude is reading update {s.share.revision}</StatusLine> : showContinue ? <ContinueInClaude s={s} /> : null}</div>
    </section>
  );
}

const joinNames = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/**
 * Finding 2: the engine's "reduce concentration but retain" conflict, explained, with the two ways to resolve it
 * under today's rules. Every other answer stays as entered.
 */
export function ConflictResolver({ s }: { s: Proto }) {
  const c = retainConflict(s.ws);
  if (!c) return null;
  const obj = answerValue(s.ws.client, "objectives");
  const canDrop = !!obj && obj.primary !== "reduce_concentration";
  const them = c.names.length === 1 ? "it" : "them";
  return (
    <div className="rounded-[10px] border p-4" style={{ borderColor: "#ecd9ae", background: "var(--amber-soft)" }} role="alert" data-testid="retain-conflict">
      <div className="flex items-start gap-2.5">
        <AlertTriangle size={18} className="mt-0.5 shrink-0" style={{ color: "var(--amber)" }} aria-hidden />
        <div className="min-w-0">
          <div className="text-[14.5px] font-semibold">These answers conflict</div>
          <p className="mt-1 text-[14px]">
            {c.plain} Claude can&rsquo;t reduce concentration while keeping {them}, so Stratovell won&rsquo;t share the brief until you choose.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Btn variant="secondary" size="sm" className="btn-wrap" onClick={() => s.answer("securitiesToRetain", { securities: [] })} data-testid="conflict-keep-none">
              Keep none of {them}
            </Btn>
            {canDrop && (
              <Btn variant="secondary" size="sm" className="btn-wrap" onClick={() => s.answer("objectives", { ...obj!, secondary: obj!.secondary.filter((x) => x !== "reduce_concentration") })} data-testid="conflict-drop-goal">
                Keep {joinNames(c.names)}; stop reducing concentration
              </Btn>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const FIELD: Record<string, { label: string; saved: string }> = {
  securitiesToRetain: { label: "Positions the clients want to keep", saved: "Goals and risk" },
  liquidity: { label: "Planned withdrawal", saved: "Goals and risk" },
  costBasis: { label: "Cost basis", saved: "the holdings" },
};

function answerOf(ws: ProtoWorkspace, field: string): string {
  if (field === "costBasis")
    return ws.holdings
      .filter((h) => ["h_p_aapl", "h_p_nvda"].includes(h.id))
      .map((h) => `${h.assetName}: ${h.costBasisUnknown ? "unknown" : h.costBasis != null ? usd(h.costBasis) : "not recorded"}`)
      .join("; ");
  if (field === "securitiesToRetain") {
    const v = answerValue(ws.client, "securitiesToRetain");
    return v == null ? "Not recorded" : v.securities.length ? v.securities.join(", ") : "None: any position may be sold";
  }
  return describeAnswer(ws.client, field as "liquidity") ?? "Not recorded";
}

/**
 * Finding C: Claude's question answered here, into its one record, checked and shared in one action. Once the answer is
 * shared the card says so and its only action is to continue in Claude (finding 1).
 */
export function QuestionCard({ s }: { s: Proto }) {
  const q = s.claude.question!;
  const state = questionState(s);
  const f = FIELD[q.field];
  const [busy, setBusy] = React.useState(false);
  if (state === "answer_shared" || state === "answer_changed") return <AnsweredCard s={s} />;
  const names = [...new Set(s.ws.holdings.filter((h) => h.assetClass !== "cash").map((h) => h.assetName))];
  const retainNow = answerValue(s.ws.client, "securitiesToRetain");
  const liq = answerValue(s.ws.client, "liquidity");
  const basisMissing = s.ws.holdings.filter((h) => ["h_p_aapl", "h_p_nvda"].includes(h.id));
  const answered =
    q.field === "securitiesToRetain"
      ? retainNow != null
      : q.field === "liquidity"
        ? liq?.need === "none" || (liq?.need === "planned" && liq.amount != null && !!liq.currency && !!liq.timing)
        : basisMissing.every((h) => h.costBasis != null || h.costBasisUnknown);
  // The brief is recalculated on every change: a conflict or gap shows here, with its field, before anything is sent.
  const blocking = shareChecks(s.ws, { discrepancyOpen: s.discrepancy === "open" }).filter((c) => c.level === "required");
  const connected = s.connection.status === "connected";
  const canShare = answered && blocking.length === 0 && connected && s.share.status !== "sending";
  return (
    <section id="question" className="panel scroll-mt-6 arrive" style={{ borderColor: "#c9d7e8" }} aria-labelledby="q-h" data-testid="question-open">
      <div className="px-6 pt-5">
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone="warn">Additional information required</Pill>
          <span className="text-[13px] muted">Claude asked about update {q.askedRevision}</span>
        </div>
        <h2 id="q-h" className="display mt-3 text-[24px] leading-snug">
          {q.text}
        </h2>
        <p className="mt-2 text-[14.5px] muted">It decides {q.decides.charAt(0).toLowerCase() + q.decides.slice(1)}</p>
      </div>
      <div className="mt-4 rule-t px-6 py-5">
        <div className="text-[13.5px] font-semibold">{f.label}</div>
        <div className="mt-2">
          {q.field === "securitiesToRetain" ? (
            <RetainPicker names={names} value={retainNow?.securities ?? null} onChange={(v) => s.answer("securitiesToRetain", { securities: v })} />
          ) : q.field === "liquidity" ? (
            <WithdrawalFields compact />
          ) : (
            <div className="flex flex-col gap-2">
              {basisMissing.map((h) => (
                <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 text-[14px]">
                  <span>{h.assetName}</span>
                  <CostBasisCell h={h} taxable />
                </div>
              ))}
            </div>
          )}
        </div>
        <p className="mt-2 text-[13px] faint">Saved to {f.saved} as you answer.</p>
        {blocking.length > 0 && (
          <div className="mt-4">
            <RequiredFixes s={s} checks={blocking} lead="Before Claude can use this answer" />
          </div>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <Btn
            size="lg"
            disabled={!canShare}
            loading={busy || s.share.status === "sending"}
            onClick={async () => {
              setBusy(true);
              // Sent as the answer to this question, so confirming an answer already on record counts as answering it.
              await s.sendShare("your answer to Claude's question", { answering: q.id });
              setBusy(false);
            }}
            data-testid="answer-share"
          >
            {s.share.status === "failed" ? <RotateCcw size={17} aria-hidden /> : <Send size={17} aria-hidden />}
            {s.share.status === "failed" ? "Share the answer again" : "Share answer with Claude"}
          </Btn>
        </div>
        {(s.share.status === "sending" || s.share.status === "failed" || !connected) && (
          <div className="mt-3">{!connected ? <StatusLine tone="err">The Claude connection expired. Reconnect below; your answer is kept.</StatusLine> : <ShareStatus s={s} />}</div>
        )}
      </div>
    </section>
  );
}

/**
 * An answered question: what Claude received with the update, and any change made since that Claude hasn't received.
 * One action: continue in Claude, or share the change (with what is missing first, if anything).
 */
function AnsweredCard({ s }: { s: Proto }) {
  const q = s.claude.question!;
  const state = questionState(s);
  const shared = state === "answer_shared";
  const received = s.share.snapshot ? answerOf(s.share.snapshot, q.field) : "Not recorded";
  const current = answerOf(s.ws, q.field);
  const fieldChanged = received !== current;
  const blocking = shareChecks(s.ws, { discrepancyOpen: s.discrepancy === "open" }).filter((c) => c.level === "required");
  const connected = s.connection.status === "connected";
  const sending = s.share.status === "sending";
  return (
    <section id="question" className="panel scroll-mt-6" style={shared ? undefined : { borderColor: "#ecd9ae" }} aria-labelledby="q-h" data-testid={shared ? "question-answered" : "question-changed"}>
      <div className="px-6 pt-5">
        <div className="flex flex-wrap items-center gap-2">
          {shared ? <Pill tone="ok">Answer shared</Pill> : <Pill tone="warn">Changed since sharing</Pill>}
          <span className="text-[13px] muted">
            Claude received update {s.share.revision}, {clock(s.share.sentAt)}
          </span>
        </div>
        <h2 id="q-h" className="mt-3 text-[17px] font-semibold leading-snug">
          {q.text}
        </h2>
        <p className="mt-1 text-[14.5px]" data-testid="answer-received">
          <span className="muted">{shared ? "Your answer: " : "Claude received: "}</span>
          {received}
        </p>
        {!shared &&
          (fieldChanged ? (
            <p className="mt-1 text-[14.5px]" data-testid="answer-unshared">
              <span className="muted">Changed since, not shared: </span>
              {current}
            </p>
          ) : (
            <p className="mt-1 text-[14px] muted" data-testid="answer-unshared">
              You changed the engagement after update {s.share.revision}. Claude still has the earlier version.
            </p>
          ))}
      </div>
      <div className="px-6 pb-5 pt-4">
        {shared ? (
          <ContinueInClaude s={s} />
        ) : blocking.length > 0 ? (
          <RequiredFixes s={s} checks={blocking} lead="Before you share the change" />
        ) : !connected ? (
          <StatusLine tone="err">The Claude connection expired. Reconnect below; your change is kept.</StatusLine>
        ) : (
          <>
            <Btn size="lg" loading={sending} onClick={() => void s.sendShare("your change")} data-testid="answer-change-share">
              {s.share.status === "failed" ? <RotateCcw size={17} aria-hidden /> : <Send size={17} aria-hidden />}
              {s.share.status === "failed" ? "Share the change again" : "Share the change with Claude"}
            </Btn>
            {(sending || s.share.status === "failed") && (
              <div className="mt-3">
                <ShareStatus s={s} />
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export function AnsweredNote() {
  return (
    <div className="flex items-center gap-2 text-[14px]" style={{ color: "var(--pine)" }}>
      <CheckCircle2 size={16} aria-hidden />
      Answer saved and shared.
    </div>
  );
}

export { usd };
