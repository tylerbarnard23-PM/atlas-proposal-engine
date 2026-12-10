"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { SlidersHorizontal, X } from "lucide-react";
import { STEPS, useProto, type SimSettings } from "@/prototype/store";

/** The review cases, set up in one click (fictional data, simulated Claude). */
const CASES: { id: string; label: string; path: string; run: () => Promise<void> }[] = [
  {
    id: "incomplete-change-after-v1",
    label: "Version 1, then $150,000 with no currency",
    path: "/prototype/okafor/proposal#changed",
    run: async () => {
      const g = useProto.getState;
      await g().jumpTo(18);
      g().answer("liquidity", { need: "planned", amount: 150_000, timing: "within_1_year" });
    },
  },
  {
    id: "retain-three",
    label: "Keep Apple, NVIDIA and Microsoft",
    path: "/prototype/okafor/proposal#question",
    run: async () => {
      const g = useProto.getState;
      await g().jumpTo(11);
      g().answer("securitiesToRetain", { securities: ["Apple Inc.", "NVIDIA Corporation", "Microsoft Corporation"] });
    },
  },
  {
    id: "withdrawal-after-v1",
    label: "Withdrawal to $150,000 after version 1",
    path: "/prototype/okafor/deliver",
    run: async () => {
      const g = useProto.getState;
      await g().jumpTo(18);
      g().answer("liquidity", { need: "planned", amount: 150_000, timing: "within_1_year", currency: "USD" });
    },
  },
  {
    id: "currency-question",
    label: "Claude asks for the withdrawal currency",
    path: "/prototype/okafor/proposal#question",
    run: async () => {
      const g = useProto.getState;
      await g().jumpTo(13);
      g().setSim({ askCurrency: true });
      await g().askClaude();
    },
  },
];
import { useMounted } from "./Shell";
import { Seg } from "./ui";

const FAILURES: { key: keyof SimSettings; label: string }[] = [
  { key: "failNextExtraction", label: "Statement reading fails" },
  { key: "failNextShare", label: "Next share fails" },
  { key: "dropAck", label: "Next share saved, confirmation lost" },
  { key: "askCurrency", label: "Claude asks for the withdrawal currency" },
  { key: "expireConnection", label: "Connection expires before Claude reads" },
  { key: "secondQuestion", label: "Claude asks a second question" },
  { key: "failNextGeneration", label: "Document generation fails" },
  { key: "slow", label: "Slow network" },
];

/** Discreet prototype controls: hidden with one click or Shift+P, or ?walkthrough=1. Never part of the product. */
export default function ControlsPanel() {
  const mounted = useMounted();
  const s = useProto();
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [step, setStep] = React.useState(1);
  const [busy, setBusy] = React.useState(false);
  const setPanelHidden = useProto((x) => x.setPanelHidden);
  React.useEffect(() => {
    if (!mounted) return;
    if (new URLSearchParams(window.location.search).get("walkthrough") === "1") setPanelHidden(true);
    const key = (e: KeyboardEvent) => {
      if (e.shiftKey && (e.key === "P" || e.key === "p") && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement)) {
        setPanelHidden(!useProto.getState().panelHidden);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [mounted, setPanelHidden]);
  if (!mounted || s.panelHidden) return null;
  if (!open)
    return (
      <button className="fixed bottom-24 right-3 z-50 flex items-center gap-2 rounded-full border p-2.5 text-[12.5px] font-semibold shadow-sm lg:bottom-4 lg:left-4 lg:right-auto lg:px-3 lg:py-2" style={{ background: "var(--gold-soft)", borderColor: "#e6d6a8", color: "#6f5714" }} onClick={() => setOpen(true)} data-testid="controls-open" aria-label="Prototype controls">
        <SlidersHorizontal size={14} aria-hidden />
        <span className="hidden lg:inline">Prototype</span>
      </button>
    );
  const active = FAILURES.filter((f) => s.sim[f.key] === true).length;
  return (
    <aside className="fixed bottom-4 left-4 z-[65] w-[320px] max-w-[calc(100vw-32px)] rounded-xl border shadow-xl" style={{ background: "var(--paper)", borderColor: "var(--rule)" }} aria-label="Prototype controls">
      <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--rule)" }}>
        <div>
          <div className="text-[14px] font-semibold">Prototype controls</div>
          <div className="text-[12px] muted">Fictional data. Claude is simulated.</div>
        </div>
        <button className="btn btn-quiet" onClick={() => setOpen(false)} aria-label="Close controls">
          <X size={16} />
        </button>
      </div>
      <div className="flex max-h-[70vh] flex-col gap-4 overflow-auto px-4 py-4 text-[13.5px]">
        <div>
          <label className="label" htmlFor="jump">
            Jump to a step
          </label>
          <div className="mt-1.5 flex gap-2">
            <select id="jump" className="select h-9 min-w-0 flex-1 text-[13px]" value={step} onChange={(e) => setStep(Number(e.target.value))}>
              {STEPS.map((x) => (
                <option key={x.n} value={x.n}>
                  {x.n}. {x.label}
                </option>
              ))}
            </select>
            <button
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await s.jumpTo(step);
                setBusy(false);
                setOpen(false);
                router.push(STEPS.find((x) => x.n === step)!.path);
              }}
              data-testid="controls-jump"
            >
              {busy ? "Preparing" : "Go"}
            </button>
          </div>
        </div>
        <div>
          <div className="label">Review cases</div>
          <div className="mt-1.5 flex flex-col gap-1.5">
            {CASES.map((c) => (
              <button
                key={c.id}
                className="btn btn-secondary btn-sm justify-start"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await c.run();
                  setBusy(false);
                  setOpen(false);
                  router.push(c.path);
                }}
                data-testid={`case-${c.id}`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <fieldset>
          <legend className="label">Trigger {active ? `(${active} on)` : ""}</legend>
          <div className="mt-1.5 flex flex-col gap-1.5">
            {FAILURES.map((f) => (
              <label key={f.key} className="flex items-center gap-2">
                <input type="checkbox" checked={s.sim[f.key] === true} onChange={(e) => s.setSim({ [f.key]: e.target.checked })} data-testid={`sim-${f.key}`} />
                {f.label}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <div className="label">Trade-line limit</div>
          <div className="mt-1.5">
            <Seg
              label="Trade-line limit"
              value={s.sim.limitMode}
              options={[
                { value: "today", label: "Today: 4 trades" },
                { value: "proposed", label: "Proposed: 8 groups" },
              ]}
              onChange={(v) => s.setSim({ limitMode: v })}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2 border-t pt-3" style={{ borderColor: "var(--rule-2)" }}>
          <button
            className="btn btn-secondary btn-sm"
            disabled={!s.started}
            onClick={() => {
              s.simulateAway();
              setOpen(false);
              router.push("/prototype");
            }}
          >
            Return after 2 days
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => {
              s.reset();
              setOpen(false);
              router.push("/prototype");
            }}
          >
            Reset
          </button>
          <button className="btn btn-quiet btn-sm" onClick={() => setPanelHidden(true)}>
            Hide (Shift+P)
          </button>
        </div>
      </div>
    </aside>
  );
}
