"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, Settings2 } from "lucide-react";
import { useProto, type ProtoState } from "@/prototype/store";
import { nextAction, path, proposalStatus, readiness, shareChanged, stageDone, STAGES, TASK_LABEL, type Stage } from "@/prototype/derive";
import { Btn, clock, Pill, Toast } from "./ui";

export function useMounted() {
  const [m, setM] = React.useState(false);
  React.useEffect(() => setM(true), []);
  return m;
}

export function Wordmark() {
  return (
    <Link href="/prototype" className="flex items-center gap-2.5 no-underline" aria-label="Stratovell engagements">
      <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden>
        <rect x="1" y="1" width="20" height="20" rx="5" fill="var(--ink)" />
        <path d="M6 14.5 L11 6.5 L16 14.5" stroke="var(--gold)" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="display text-[19px]" style={{ letterSpacing: "0.01em" }}>
        Stratovell
      </span>
    </Link>
  );
}

export function claudePill(s: ProtoState) {
  const c = s.connection.status;
  if (c === "connected") return shareChanged(s) ? <Pill tone="warn" dot>Claude has an older update</Pill> : <Pill tone="ok" dot>Claude connected</Pill>;
  if (c === "connecting") return <Pill tone="info" dot>Connecting Claude</Pill>;
  if (c === "expired") return <Pill tone="err" dot>Claude connection expired</Pill>;
  if (c === "stopped") return <Pill dot>Sharing stopped</Pill>;
  return <Pill dot>Claude not connected</Pill>;
}

function TopBar({ s }: { s: ProtoState }) {
  return (
    <header className="border-b" style={{ background: "var(--paper)", borderColor: "var(--rule)" }}>
      <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-4 px-4 sm:px-6">
        <Wordmark />
        <span className="hidden h-5 w-px sm:block" style={{ background: "var(--rule)" }} />
        <Link href="/prototype" className="hidden items-center gap-1 text-[14px] no-underline muted hover:text-[var(--ink)] sm:flex">
          <ChevronLeft size={16} aria-hidden />
          Engagements
        </Link>
        <div className="ml-auto flex items-center gap-3">
          <span className="hidden md:inline">{claudePill(s)}</span>
          <Link href="/prototype/firm" className="btn btn-quiet" aria-label="Firm settings" title="Firm settings">
            <Settings2 size={18} aria-hidden />
          </Link>
          <span className="flex h-8 w-8 items-center justify-center rounded-full text-[12px] font-semibold text-white" style={{ background: "var(--navy)" }} aria-label="Elena Reyes">
            ER
          </span>
        </div>
      </div>
    </header>
  );
}

function StageRail({ s, current }: { s: ProtoState; current: Stage }) {
  return (
    <nav aria-label="Engagement stages" className="border-b" style={{ background: "var(--paper)", borderColor: "var(--rule)" }}>
      <div className="mx-auto flex max-w-[1280px] items-end gap-1 overflow-x-auto px-4 sm:px-6">
        <div className="mr-6 hidden py-3 lg:block">
          <div className="display text-[22px] leading-tight">{s.ws.client.householdName}</div>
          <div className="text-[13px] muted">Daniel and Priya Okafor, prospects</div>
        </div>
        <ol className="flex items-center gap-2 sm:gap-5">
          {STAGES.map((st, i) => {
            const done = stageDone(s, st.id);
            return (
              <li key={st.id} className="flex items-center gap-2 sm:gap-5">
                {i > 0 && <span className="hidden h-px w-6 sm:block" style={{ background: "var(--rule)" }} aria-hidden />}
                <Link href={path(st.id)} aria-current={current === st.id ? "page" : undefined} className={`stage-link ${done ? "stage-done" : ""}`}>
                  <span className="stage-num" aria-hidden>
                    {done ? <Check size={13} strokeWidth={3} /> : i + 1}
                  </span>
                  {st.label}
                  {done && <span className="sr-only">(complete)</span>}
                </Link>
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}

function NextRail({ s, stage }: { s: ProtoState; stage: Stage }) {
  const router = useRouter();
  const next = nextAction(s);
  const r = readiness(s);
  const go = () => {
    if (next.stage === stage && next.anchor) document.getElementById(next.anchor)?.scrollIntoView({ behavior: "smooth", block: "start" });
    else router.push(`${path(next.stage)}${next.anchor ? `#${next.anchor}` : ""}`);
  };
  const status = proposalStatus(s);
  return (
    <aside className="flex flex-col gap-4" aria-label="Engagement status">
      <section className="panel panel-pad">
        <div className="text-[13px] muted">Next step</div>
        <div className="display mt-1 text-[20px] leading-snug">{next.label}</div>
        <Btn className="mt-4 w-full" onClick={go} data-testid="rail-next">
          {next.stage === stage ? "Show me" : `Open ${STAGES.find((x) => x.id === next.stage)!.label}`}
        </Btn>
      </section>
      <section className="panel">
        <div className="panel-pad pb-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] muted">Proposal</span>
            <Pill tone={status === "Delivered" || status === "Approved" || status === "Ready to deliver" ? "ok" : status === "Additional information required" ? "warn" : status === "Draft ready for review" || status === "Awaiting advisor approval" ? "info" : "neutral"}>{status}</Pill>
          </div>
        </div>
        <div className="rule-t px-[22px] py-3 text-[13.5px]">
          <div className="flex items-center justify-between gap-2">
            <span className="muted">Claude</span>
            {claudePill(s)}
          </div>
          {s.share.revision > 0 && (
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
              <dt className="muted">Shared</dt>
              <dd className="text-right num">
                Update {s.share.revision}, {clock(s.share.sentAt)}
              </dd>
              <dt className="muted">Claude read</dt>
              <dd className="text-right num">{s.share.readRevision ? `Update ${s.share.readRevision}, ${clock(s.share.readAt)}` : "Not yet"}</dd>
            </dl>
          )}
        </div>
      </section>
      <section className="panel panel-pad" aria-labelledby="ready-h">
        <div className="flex items-baseline justify-between">
          <h2 id="ready-h" className="text-[13px] muted font-normal">
            Before delivery
          </h2>
          <span className="num text-[13px] font-semibold" data-testid="readiness-count">
            {r.ready ? "Ready" : `${r.open.length} open`}
          </span>
        </div>
        {r.ready ? (
          <p className="mt-2 text-[14px]" style={{ color: "var(--pine)" }}>
            Every delivery check passes.
          </p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {r.groups.map((g) => (
              <li key={g.task} className="flex items-center justify-between text-[14px]">
                <Link className="no-underline hover:underline" href={g.task === "firm" ? "/prototype/firm" : path(g.task === "client" ? "client" : g.task === "portfolio" ? "portfolio" : "deliver")}>
                  {TASK_LABEL[g.task]}
                </Link>
                <span className="num muted">{g.items.length}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}

function MobileNext({ s, stage }: { s: ProtoState; stage: Stage }) {
  const router = useRouter();
  const next = nextAction(s);
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t px-4 py-3 lg:hidden" style={{ background: "var(--paper)", borderColor: "var(--rule)" }}>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[12px] muted">Next step</div>
          <div className="truncate text-[14px] font-semibold">{next.label}</div>
        </div>
        <Btn size="sm" onClick={() => (next.stage === stage && next.anchor ? document.getElementById(next.anchor)?.scrollIntoView({ behavior: "smooth" }) : router.push(path(next.stage)))}>
          Go
        </Btn>
      </div>
    </div>
  );
}

export function Loading() {
  return (
    <div className="flex min-h-screen items-center justify-center" aria-busy="true">
      <span className="muted text-[14px]">Opening the engagement…</span>
    </div>
  );
}

export default function Shell({ stage, children }: { stage: Stage; children: React.ReactNode }) {
  const mounted = useMounted();
  const s = useProto();
  const router = useRouter();
  const visit = useProto((x) => x.visit);
  React.useEffect(() => {
    if (mounted) visit(path(stage));
  }, [mounted, stage, visit]);
  React.useEffect(() => {
    if (mounted && !s.started) router.replace("/prototype");
  }, [mounted, s.started, router]);
  React.useEffect(() => {
    if (!mounted) return;
    const id = window.location.hash.slice(1);
    if (id) setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: "start" }), 50);
  }, [mounted, stage]);
  if (!mounted || !s.started) return <Loading />;
  return (
    <>
      <TopBar s={s} />
      <StageRail s={s} current={stage} />
      <div className="mx-auto grid max-w-[1280px] gap-6 px-4 pb-28 pt-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:pb-16">
        <main className="min-w-0">{children}</main>
        <div className="hidden lg:block">
          <div className="sticky top-6">
            <NextRail s={s} stage={stage} />
          </div>
        </div>
      </div>
      <MobileNext s={s} stage={stage} />
      <Toast />
    </>
  );
}

/** A stage's opening: its title and one line of context. No banners. */
export function StageHead({ title, sub, aside }: { title: string; sub?: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="display text-[32px] leading-[1.1] sm:text-[36px]">{title}</h1>
        {sub && <p className="mt-2 max-w-[62ch] text-[15px] muted">{sub}</p>}
      </div>
      {aside}
    </div>
  );
}
