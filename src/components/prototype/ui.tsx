"use client";

import * as React from "react";
import { Loader2, X } from "lucide-react";
import { useProto } from "@/prototype/store";

export const usd = (n: number | null | undefined, opts: { compact?: boolean; signed?: boolean } = {}) => {
  if (n == null || !Number.isFinite(n)) return "Not recorded";
  const abs = Math.abs(n);
  const body =
    opts.compact && abs >= 1_000_000
      ? `$${(abs / 1_000_000).toFixed(2)}M`
      : opts.compact && abs >= 10_000
        ? `$${Math.round(abs / 1_000).toLocaleString("en-US")}K`
        : `$${abs.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  const sign = n < 0 ? "−" : opts.signed && n > 0 ? "+" : "";
  return `${sign}${body}`;
};
export const pct = (n: number | null | undefined, digits = 1) => (n == null ? "—" : `${n.toFixed(digits)}%`);
export const clock = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "");
export const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "quiet" | "danger"; size?: "sm" | "lg"; loading?: boolean };
export function Btn({ variant = "primary", size, loading, children, className = "", disabled, ...rest }: BtnProps) {
  return (
    <button {...rest} disabled={disabled || loading} aria-busy={loading || undefined} className={`btn btn-${variant} ${size ? `btn-${size}` : ""} ${className}`}>
      {loading && <Loader2 size={16} className="spin" aria-hidden />}
      {children}
    </button>
  );
}

export function Pill({ tone = "neutral", dot, children }: { tone?: "neutral" | "ok" | "warn" | "err" | "info" | "gold"; dot?: boolean; children: React.ReactNode }) {
  return <span className={`pill ${tone === "neutral" ? "" : `pill-${tone}`} ${dot ? "pill-dot" : ""}`}>{children}</span>;
}

export function Dialog({ title, onClose, children, labelledBy = "proto-dialog-title" }: { title: string; onClose: () => void; children: React.ReactNode; labelledBy?: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("button, input, select, a")?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className="dialog arrive" role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
        <div className="flex items-start justify-between gap-4 px-6 pt-5">
          <h2 id={labelledBy} className="display text-[22px] leading-tight">
            {title}
          </h2>
          <button className="btn btn-quiet" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="px-6 pb-6 pt-3">{children}</div>
      </div>
    </div>
  );
}

export function Toast() {
  const toast = useProto((s) => s.toast);
  const [shown, setShown] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (!toast) return;
    // A toast belongs to the moment it was raised: a page opened later doesn't replay it.
    const left = 3200 - (Date.now() - toast.id);
    if (left <= 0) return;
    setShown(toast.id);
    const t = setTimeout(() => setShown(null), left);
    return () => clearTimeout(t);
  }, [toast]);
  if (!toast || shown !== toast.id) return null;
  return (
    <div role="status" aria-live="polite" className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 arrive">
      <div className="rounded-lg px-4 py-2.5 text-[14px] font-medium text-white shadow-lg" style={{ background: toast.tone === "error" ? "var(--brick)" : "var(--ink)" }}>
        {toast.text}
      </div>
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T | null; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A labelled stack of status lines: the visible states of one consequential action. */
export function StatusLine({ tone, children }: { tone: "ok" | "warn" | "err" | "info" | "busy"; children: React.ReactNode }) {
  const color = tone === "ok" ? "var(--pine)" : tone === "warn" ? "var(--amber)" : tone === "err" ? "var(--brick)" : "var(--navy)";
  return (
    <div className="flex items-start gap-2 text-[14px]" style={{ color }} role={tone === "err" ? "alert" : "status"}>
      {tone === "busy" ? <Loader2 size={16} className="spin mt-0.5 shrink-0" aria-hidden /> : <span className="mt-[7px] h-2 w-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />}
      <div>{children}</div>
    </div>
  );
}

export const CLASS_LABEL: Record<string, string> = { equity: "Equities", fixed_income: "Bonds", cash: "Cash" };
export const classColor = (c: string) => `var(--c-${c in CLASS_LABEL ? c : "other"})`;
