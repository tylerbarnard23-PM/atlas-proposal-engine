"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileText, Plus, Settings2 } from "lucide-react";
import { useProto } from "@/prototype/store";
import { deskOf } from "@/prototype/engine";
import { OTHER_ENGAGEMENTS } from "@/prototype/okafor";
import { nextAction, proposalStatus, STAGES } from "@/prototype/derive";
import { Btn, day, Dialog, Pill, Toast, usd } from "./ui";
import { Loading, useMounted, Wordmark } from "./Shell";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function NewEngagement({ onClose }: { onClose: () => void }) {
  const start = useProto((s) => s.startEngagement);
  const router = useRouter();
  const [household, setHousehold] = React.useState("Okafor Household");
  const [clients, setClients] = React.useState("Daniel & Priya Okafor");
  return (
    <Dialog title="New engagement" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(household.trim());
          router.push("/prototype/okafor/portfolio#upload");
        }}
      >
        <label className="field">
          <span className="label">Household</span>
          <input className="input" value={household} onChange={(e) => setHousehold(e.target.value)} required />
        </label>
        <label className="field">
          <span className="label">Clients</span>
          <input className="input" value={clients} onChange={(e) => setClients(e.target.value)} />
        </label>
        <p className="text-[14px] muted">You start with their statements. Stratovell reads the accounts and holdings, then you fill in goals and risk.</p>
        <div className="flex justify-end gap-2 pt-1">
          <Btn type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Btn>
          <Btn type="submit" data-testid="create-engagement">
            Create and upload statements
          </Btn>
        </div>
      </form>
    </Dialog>
  );
}

export default function Home() {
  const mounted = useMounted();
  const s = useProto();
  const [creating, setCreating] = React.useState(false);
  if (!mounted) return <Loading />;
  const okaforValue = s.started && s.imports.status === "done" ? deskOf(s.ws).totals.current : null;
  const next = s.started ? nextAction(s) : null;
  const stageLabel = next ? STAGES.find((x) => x.id === next.stage)!.label : "";
  const status = proposalStatus(s);
  const changed =
    s.claude.phase === "question" ? "Claude asked a question about the clients." : s.proposal.strategy && !s.proposal.approvedAt ? "Claude's proposal is ready for your review." : s.share.revision > 0 && !s.share.readRevision ? "Claude hasn't read the shared engagement yet." : null;

  return (
    <>
      <header className="border-b" style={{ background: "var(--paper)", borderColor: "var(--rule)" }}>
        <div className="mx-auto flex h-14 max-w-[1120px] items-center gap-4 px-4 sm:px-6">
          <Wordmark />
          <div className="ml-auto flex items-center gap-3">
            <Link href="/prototype/firm" className="btn btn-quiet" aria-label="Firm settings" title="Firm settings">
              <Settings2 size={18} aria-hidden />
            </Link>
            <span className="flex h-8 w-8 items-center justify-center rounded-full text-[12px] font-semibold text-white" style={{ background: "var(--navy)" }}>
              ER
            </span>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1120px] px-4 pb-24 pt-10 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="display text-[38px] leading-tight">
              {greeting()}, Elena
            </h1>
            <p className="mt-1 muted">{!s.started ? "Start a proposal from a prospect's statements." : status === "Delivered" ? "Your engagements are up to date." : "One engagement needs you today."}</p>
          </div>
          <Btn size="lg" onClick={() => setCreating(true)} data-testid="new-engagement">
            <Plus size={18} aria-hidden />
            New engagement
          </Btn>
        </div>

        {s.started && next && (
          <section className="panel mt-8 overflow-hidden arrive" aria-labelledby="resume-h" data-testid="resume">
            <div className="grid gap-6 p-6 sm:grid-cols-[1fr_auto] sm:items-center">
              <div>
                <div className="text-[13px] muted">{s.awaySince ? `Last worked on ${day(s.updatedAt)}` : "Continue where you left off"}</div>
                <h2 id="resume-h" className="display mt-1 text-[26px] leading-tight">
                  {s.ws.client.householdName}
                </h2>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Pill tone="info">{stageLabel}</Pill>
                  {status !== "Not started" && <Pill tone={status === "Additional information required" ? "warn" : "neutral"}>{status}</Pill>}
                </div>
                {changed && <p className="mt-3 text-[15px]">{changed}</p>}
              </div>
              <Link href={`/prototype/okafor/${next.stage}${next.anchor ? `#${next.anchor}` : ""}`} className="btn btn-primary btn-lg no-underline" data-testid="resume-go">
                {next.label}
              </Link>
            </div>
          </section>
        )}

        <section className="mt-8" aria-labelledby="eng-h">
          <h2 id="eng-h" className="mb-3 text-[15px] font-semibold">
            Engagements
          </h2>
          <div className="panel overflow-x-auto">
            <table className="fin min-w-[640px]">
              <thead>
                <tr>
                  <th>Household</th>
                  <th>Stage</th>
                  <th>Status</th>
                  <th className="r">Assets</th>
                  <th className="r">Updated</th>
                </tr>
              </thead>
              <tbody>
                {s.started && (
                  <tr>
                    <td>
                      <Link className="font-semibold no-underline hover:underline" href={s.lastPath ?? "/prototype/okafor/portfolio"}>
                        {s.ws.client.householdName}
                      </Link>
                    </td>
                    <td>{stageLabel}</td>
                    <td>{status === "Not started" ? next?.label : status}</td>
                    <td className="r">{okaforValue ? usd(okaforValue, { compact: true }) : "—"}</td>
                    <td className="r">{day(s.updatedAt)}</td>
                  </tr>
                )}
                {OTHER_ENGAGEMENTS.map((e) => (
                  <tr key={e.id}>
                    <td className="font-semibold" title="Display only in the prototype">
                      {e.household}
                    </td>
                    <td>{e.stage}</td>
                    <td>{e.status}</td>
                    <td className="r">{usd(e.value, { compact: true })}</td>
                    <td className="r">{day(e.updated)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!s.started && (
            <div className="mt-6 flex items-start gap-3 text-[14px] muted">
              <FileText size={18} className="mt-0.5 shrink-0" aria-hidden />
              <span>The Okafor household is fictional. Every statement, figure and Claude reply in this prototype is invented.</span>
            </div>
          )}
        </section>
      </main>
      {creating && <NewEngagement onClose={() => setCreating(false)} />}
      <Toast />
    </>
  );
}
