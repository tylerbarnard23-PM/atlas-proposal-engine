"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Check, Copy, ExternalLink, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/utils/cn";
import { useAtlasStore } from "@/store/useStore";
import type { ShareView } from "@/server/connector/connector";
import type { AccountTaxTreatmentAnswer, CurrencyCode } from "@/domain/types";
import { CURRENCIES } from "@/domain/currencyConfigs";
import { TIMING_LABEL, answerValue } from "@/engines/clientDiscovery";
import { TAX_TREATMENT_LABEL } from "@/engines/taxFacts";
import { applyFix } from "@/components/connector/shareFix";
import { shareBlocked, shareChecks, type ShareCheck, type ShareLevel } from "@/engines/shareChecks";
import { SharePreview, useShareBuild } from "@/components/connector/SharePreview";
import { CLAUDE_NEW_CHAT_URL, CONTINUE_PROMPT, copyText, outboxDeps, ownerKey } from "@/components/connector/useConnector";
import {
  ENDED_PREFIX,
  OUTBOX_PREFIX,
  authorizeConsented,
  consentFor,
  consentHolds,
  ownPending,
  retryShare,
  sendingNow,
  shareStatus,
  submitShare,
  timelineLines,
  type AuthorizedShare,
  type Consent,
  type ShareOutcome,
  type ShareStatusView,
} from "@/components/connector/shareStatus";

// Task 5: the one share control for the engagement open here. Its status, next action and history come only from what
// the server confirmed (shareStatus); pressing Share runs the pre-share checks on the copy that would be sent, then sends
// exactly that copy (authorizeShare). Required items are fixed in place with the fields the rest of Stratovell uses.
// Codex's review of 58c81df: the tick confirms exactly the copy reviewed (any change, here or in another tab, clears it),
// and Retry sends exactly the copy this tab authorized, by its key.

export interface ShareStatusProps {
  view: ShareView;
  /** The page's own answer to "changed since shared" (currentShare), so this control and the step above never disagree. */
  changed: boolean;
  grantHours: number;
  /** The prompt for Claude's first proposal (before any update was shared). */
  firstPrompt: string;
  refresh: () => void;
  /** The ?update=1 deep link or a link elsewhere asked for this control: scroll to it. */
  focus: boolean;
  onFocused: () => void;
  /** The server said the share ended. */
  onEnded: (id: string) => void;
  /** The latest status request failed: the view shown is the last confirmed one. */
  unchecked?: boolean;
}

export function ShareStatus(p: ShareStatusProps) {
  const v = p.view;
  const state = useAtlasStore();
  const build = useShareBuild(v.engagement.shareSalt ?? null);
  const checks = React.useMemo(() => shareChecks(state), [state]);
  const [sending, setSending] = React.useState<AuthorizedShare | null>(() => sendingNow(v.id));
  const [pending, setPending] = React.useState<AuthorizedShare | null>(null);
  const [failure, setFailure] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [consent, setConsent] = React.useState<Consent | null>(null);
  const [copied, setCopied] = React.useState(false);
  const seen = React.useRef(0);
  const box = React.useRef<HTMLElement>(null);

  // This tab's own waiting copy is read after mount (never during server rendering), and again when another tab changes
  // the outbox for this share (an answer there may have ended the share).
  React.useEffect(() => {
    const read = () => setPending(sendingNow(v.id) ? null : ownPending(outboxDeps(), v.id));
    read();
    const onStorage = (e: StorageEvent) => {
      if (e.key !== ENDED_PREFIX + v.id && !e.key?.startsWith(`${OUTBOX_PREFIX}${v.id}:`)) return;
      read();
      p.refresh();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
    // p.refresh is stable enough for this; the listener follows the share.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.id]);

  React.useEffect(() => {
    if (!p.focus || !box.current) return;
    box.current.scrollIntoView({ behavior: "smooth", block: "start" });
    box.current.focus({ preventScroll: true });
    p.onFocused();
  }, [p.focus, p]);

  seen.current = Math.max(seen.current, v.revision ?? 0);
  const status = shareStatus({ view: v, known: true, ended: false, unchecked: !!p.unchecked, sending, pending, failure, inputRevision: p.changed ? build.engagement.inputRevision : v.engagement.inputRevision, seenRevision: seen.current });
  const blocked = shareBlocked(checks);
  const prompt = (v.revision ?? 1) > 1 ? CONTINUE_PROMPT : p.firstPrompt;
  const confirmed = consentHolds(consent, v.id, build.body, v.revision ?? 1);
  // The advisor confirmed a copy that has since changed (here or in another tab): the tick is gone; say why.
  const reconfirm = consent !== null && !confirmed;

  const deps = () => ({ ...outboxDeps(), fetch: (u: string, i?: RequestInit) => window.fetch(u, i), ownerKey: ownerKey(false) });

  function settle(copy: AuthorizedShare, outcome: ShareOutcome | { kind: "busy" } | { kind: "gone" }) {
    setSending(null);
    if (outcome.kind === "busy") return;
    if (outcome.kind === "saved") {
      seen.current = Math.max(seen.current, outcome.latestRevision);
      setPending(null);
      setConsent(null);
    } else if (outcome.kind === "retry") {
      setPending(copy);
      setFailure(outcome.reason);
    } else {
      setPending(null);
      if (outcome.kind === "ended") p.onEnded(v.id);
      else if (outcome.kind === "gone") setMessage("That update was already answered in another tab or window. Check the status, then share again if needed.");
      else setMessage(outcome.message);
    }
    p.refresh();
  }

  /** Shares exactly the copy the advisor confirmed; nothing is sent when it changed after they ticked. */
  async function share() {
    setMessage(null);
    setFailure(null);
    const copy = authorizeConsented(consent, v.id, build.body, v.revision ?? 1);
    if (!copy) return;
    setSending(copy);
    settle(copy, await submitShare(copy, deps()));
  }

  /** Sends again exactly the waiting copy shown here, by its key. */
  async function retry() {
    if (!pending) return;
    const copy = pending;
    setMessage(null);
    setFailure(null);
    setSending(copy);
    settle(copy, await retryShare(v.id, copy.key, deps()));
  }

  return (
    <section ref={box} tabIndex={-1} id="share-control" aria-labelledby="share-status-h" className="rounded-md bg-white ring-1 ring-inset ring-ink-100 px-4 py-4 space-y-4 outline-none focus-visible:ring-2 focus-visible:ring-gold-300" data-testid="share-control" data-state={status.state}>
      <Headline status={status} />
      {message && (
        <p role="alert" className="text-[13px] text-ink-800 rounded-md bg-gold-50 ring-1 ring-inset ring-gold-200 px-3 py-2" data-testid="share-message">
          {message}
        </p>
      )}

      {status.state === "changed" && (
        <>
          <ShareChecks checks={checks} />
          <details className="text-[13px]" data-testid="share-preview-details">
            <summary className="cursor-pointer font-medium text-navy-700">What Claude will receive</summary>
            <div className="mt-3">
              <SharePreview build={build} recipient="Claude" grantHours={p.grantHours} />
            </div>
          </details>
          {build.preview.emptyScope && (
            <p className="text-[13px] text-negative-600" data-testid="connector-empty-scope">
              This proposal has no accounts in scope. Choose accounts on the allocation desk first.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <label className="flex items-start gap-2 text-[14px] text-ink-800">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-navy-800" checked={confirmed} onChange={(e) => setConsent(e.target.checked ? consentFor(v.id, build.body, v.revision ?? 1) : null)} disabled={blocked} data-testid="share-consent" />
              <span>I&apos;ve checked what Claude will receive</span>
            </label>
            <Button size="lg" onClick={share} disabled={blocked || !confirmed || build.preview.emptyScope} data-testid="proposal-primary">
              Share the update
            </Button>
          </div>
          {reconfirm && (
            <p className="text-[13px] text-ink-700" data-testid="share-consent-stale">
              What Claude would receive changed after you checked it, here or in another tab. Review it and confirm again.
            </p>
          )}
          {blocked && (
            <p className="text-[13px] text-ink-600" data-testid="share-blocked-note">
              Resolve the required items first.
            </p>
          )}
        </>
      )}

      {status.state === "sending" && (
        <Button size="lg" loading disabled data-testid="proposal-primary">
          {status.headline}
        </Button>
      )}

      {status.state === "failed" && (
        <Button size="lg" onClick={retry} iconLeft={<RotateCcw className="h-4 w-4" />} data-testid="proposal-primary">
          Retry
        </Button>
      )}

      {status.state === "unchecked" && (
        <Button size="lg" variant="secondary" onClick={p.refresh} iconLeft={<RotateCcw className="h-4 w-4" />} data-testid="share-check-again">
          Check again
        </Button>
      )}

      {(status.state === "saved" || status.state === "retrieved") && (
        <div className="space-y-2">
          <Button size="lg" iconLeft={copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} onClick={() => copyText(prompt).then(setCopied)} data-testid="proposal-primary">
            {copied ? "Copied: paste it in Claude" : "Continue in Claude"}
          </Button>
          <p className="text-[13px] text-ink-700 rounded-md bg-slatey-50 px-3 py-2" data-testid="proposal-prompt">
            <em className="not-italic">&ldquo;{prompt}&rdquo;</em>{" "}
            <a href={CLAUDE_NEW_CHAT_URL} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-navy-700 underline underline-offset-2 whitespace-nowrap">
              Open Claude <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          </p>
        </div>
      )}

      {status.state === "returned" && (
        <Link href={`/copilot?share=${encodeURIComponent(v.id)}`} className="inline-flex items-center justify-center gap-2 h-11 px-5 text-[15px] rounded-md font-medium bg-navy-900 text-white hover:bg-navy-800" data-testid="proposal-primary">
          <ArrowRight className="h-4 w-4" aria-hidden />
          Review the proposal
        </Link>
      )}

      <Timeline view={v} />
    </section>
  );
}

const DOT: Record<ShareStatusView["state"], string> = {
  ready: "bg-ink-300",
  sending: "bg-gold-400 animate-pulse motion-reduce:animate-none",
  saved: "bg-navy-500",
  retrieved: "bg-navy-700",
  returned: "bg-positive-500",
  changed: "bg-gold-400",
  failed: "bg-negative-500",
  unchecked: "bg-warning-500",
  expired: "bg-ink-400",
};

/** The status in one line, its revision beside it, and one more line when something needs saying. */
export function Headline({ status }: { status: ShareStatusView }) {
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span aria-hidden className={cn("h-2.5 w-2.5 shrink-0 rounded-full", DOT[status.state])} />
        <h3 id="share-status-h" className="font-serif text-[19px] leading-tight text-ink-900" role="status" data-testid="share-headline">
          {status.headline}
        </h3>
        {status.revision != null && status.state !== "sending" && (
          <span className="ml-auto rounded-full bg-slatey-100 px-2.5 py-0.5 text-[12px] tabular-nums text-ink-600" data-testid="share-revision">
            Claude has update {status.revision}
          </span>
        )}
      </div>
      {status.notice && (
        <p className={cn("text-[13px]", status.state === "failed" ? "text-negative-600" : "text-ink-700")} data-testid="share-notice">
          {status.notice}
        </p>
      )}
    </div>
  );
}

const LEVELS: { level: ShareLevel; title: string; note: string }[] = [
  { level: "required", title: "Required before sharing", note: "Claude can't propose without these." },
  { level: "unknown_ok", title: "Can be recorded as unknown", note: "Claude is told what isn't known." },
  { level: "optional", title: "Optional", note: "Claude may ask about these." },
];

/** The pre-share checks by level, each with its inline fix. The consent page shows the same list for the first share. */
export function ShareChecks({ checks }: { checks: ShareCheck[] }) {
  if (checks.length === 0)
    return (
      <p className="flex items-center gap-2 text-[13px] text-positive-600" data-testid="share-checks-clear">
        <Check className="h-4 w-4" aria-hidden /> Nothing missing. Review what Claude will receive, then share.
      </p>
    );
  return (
    <div className="space-y-3" data-testid="share-checks">
      {LEVELS.map(({ level, title, note }) => {
        const items = checks.filter((c) => c.level === level);
        if (!items.length) return null;
        const list = (
          <ul className="divide-y divide-ink-100">
            {items.map((c) => (
              <CheckItem key={c.id} c={c} />
            ))}
          </ul>
        );
        // Only required items are open by default; the rest are one line each, with the items on demand.
        if (level !== "required")
          return (
            <details key={level} className={cn("text-[13px] rounded-md px-3 py-2", level === "unknown_ok" ? "bg-slatey-50" : "")} data-testid={`share-checks-${level}`}>
              <summary className="cursor-pointer text-ink-700">
                {level === "unknown_ok" ? `${items.length} item${items.length === 1 ? "" : "s"} can be left unknown.` : `${items.length} optional item${items.length === 1 ? "" : "s"}.`} {note}
              </summary>
              <div className="mt-1">{list}</div>
            </details>
          );
        return (
          <div key={level} className="rounded-md px-3 py-2 bg-warning-50 ring-1 ring-inset ring-warning-500/40" data-testid={`share-checks-${level}`}>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <AlertTriangle className="h-4 w-4 self-center text-warning-600" aria-hidden />
              <h4 className="text-[13px] font-semibold text-ink-900">{title}</h4>
              <span className="text-[12px] text-ink-600">{note}</span>
            </div>
            {list}
          </div>
        );
      })}
    </div>
  );
}

const TIMINGS = Object.entries(TIMING_LABEL) as [keyof typeof TIMING_LABEL, string][];
const FIX_LINK: Partial<Record<ShareCheck["fix"]["kind"], (id?: string) => { href: string; label: string }>> = {
  discovery: (id) => ({ href: `/client-objectives${id ? `#dq-${id}` : ""}`, label: "Open in Client objectives" }),
  withdrawal_amount: () => ({ href: "/client-objectives#dq-liquidity", label: "Enter in Client objectives" }),
  holdings: () => ({ href: "/accounts-assets", label: "Open Accounts & Assets" }),
  imports: () => ({ href: "/import-center", label: "Open the import" }),
  fx: () => ({ href: "/market-data", label: "Open exchange rates" }),
  cost_basis: () => ({ href: "/accounts-assets", label: "Enter amounts" }),
};

function CheckItem({ c }: { c: ShareCheck }) {
  return (
    <li className="py-2.5 space-y-1.5" data-testid={`check-${c.id}`} data-level={c.level}>
      <p className="text-[14px] text-ink-900">{c.title}</p>
      {c.detail && (
        <details className="text-[12px] text-ink-600">
          <summary className="cursor-pointer">Details</summary>
          <p className="mt-1">{c.detail}</p>
        </details>
      )}
      <Fix c={c} />
    </li>
  );
}

/** The inline resolution: the field the rest of Stratovell uses (applyFix), or a link to it where it can't be done here. */
function Fix({ c }: { c: ShareCheck }) {
  const liquidity = useAtlasStore((s) => answerValue(s.client, "liquidity"));
  const control = "h-9 rounded-md bg-white px-2 text-[13px] ring-1 ring-inset ring-ink-200 focus:outline-none focus:ring-2 focus:ring-navy-400";
  const actions: React.ReactNode[] = [];
  c.resolutions?.forEach((r, i) =>
    actions.push(
      <Button key={r.label} size="sm" variant="secondary" onClick={() => applyFix(c, { resolution: i })} data-testid={`resolve-${c.id}`}>
        {r.label}
      </Button>
    )
  );
  if (c.fix.kind === "withdrawal_currency" && liquidity)
    actions.push(
      <select key="ccy" aria-label="Withdrawal currency" className={control} value="" onChange={(e) => e.target.value && applyFix(c, { currency: e.target.value as CurrencyCode })} data-testid="fix-withdrawal-currency">
        <option value="">Choose the currency</option>
        {CURRENCIES.map((x) => (
          <option key={x.code} value={x.code}>
            {x.code}
          </option>
        ))}
      </select>
    );
  if (c.fix.kind === "withdrawal_timing" && liquidity)
    actions.push(
      <select key="time" aria-label="When the withdrawal is needed" className={control} value="" onChange={(e) => e.target.value && applyFix(c, { timing: e.target.value as keyof typeof TIMING_LABEL })} data-testid="fix-withdrawal-timing">
        <option value="">Choose when</option>
        {TIMINGS.map(([k, label]) => (
          <option key={k} value={k}>
            {label}
          </option>
        ))}
      </select>
    );
  if (c.fix.kind === "review")
    actions.push(
      <Button key="review" size="sm" variant="secondary" onClick={() => applyFix(c, { review: true })} data-testid="fix-review">
        Record your review
      </Button>
    );
  if (c.fix.kind === "tax_treatment" && c.fix.id)
    actions.push(
      <select key="tax" aria-label="Tax treatment" className={control} value="" onChange={(e) => e.target.value && applyFix(c, { taxTreatment: e.target.value as AccountTaxTreatmentAnswer })} data-testid="fix-tax-treatment">
        <option value="">Choose the tax treatment</option>
        {(Object.entries(TAX_TREATMENT_LABEL) as [AccountTaxTreatmentAnswer, string][]).map(([k, label]) => (
          <option key={k} value={k}>
            {label}
          </option>
        ))}
      </select>
    );
  if (c.fix.kind === "cost_basis")
    actions.push(
      <Button key="basis" size="sm" variant="secondary" onClick={() => applyFix(c, { costBasisUnknown: true })} data-testid="fix-cost-basis-unknown">
        Record all as unknown
      </Button>
    );
  const link = FIX_LINK[c.fix.kind]?.(c.fix.id);
  if (link && !(c.fix.kind === "discovery" && c.resolutions))
    actions.push(
      <Link key="link" href={link.href} className="text-[13px] font-medium text-navy-700 underline underline-offset-2">
        {link.label}
      </Link>
    );
  if (!actions.length) return null;
  return <div className="flex flex-wrap items-center gap-2">{actions}</div>;
}

const clock = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The server's confirmed events for this share, newest first, on demand. */
function Timeline({ view }: { view: ShareView }) {
  const lines = timelineLines(view.timeline ?? []);
  if (!lines.length) return null;
  return (
    <details className="text-[13px]" data-testid="share-timeline">
      <summary className="cursor-pointer text-ink-700">Sharing history</summary>
      <ol className="mt-2 space-y-1.5 border-l border-gold-200 pl-4">
        {[...lines].reverse().map((l, i) => (
          <li key={`${l.at}-${i}`} className="relative">
            <span aria-hidden className="absolute -left-[21px] top-[7px] h-2 w-2 rounded-full bg-gold-300" />
            <span className="text-ink-800">{l.text}</span> <time className="text-[12px] text-ink-500 tabular-nums">{clock(l.at)}</time>
          </li>
        ))}
      </ol>
    </details>
  );
}
