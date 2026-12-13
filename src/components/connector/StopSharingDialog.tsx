"use client";

import * as React from "react";
import { Square } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { stopSharing } from "./useConnector";

// Task 8: every Stop sharing control asks once and says what stopping does. Confirming uses the existing revocation
// (`stopSharing`: the server deletes the share with its tokens and draft, and this browser's waiting copies go), so no
// copy kept here can bring the share back. Stopping writes nothing to the workspace.

export const STOP_SHARING_CONSEQUENCES = [
  "Claude loses access to this engagement right away.",
  "The Claude conversation has to sign in to Stratovell again before it can reconnect.",
  "Recommendations you added and versions you approved stay in Stratovell.",
  "An update still waiting to be shared can't restore it.",
] as const;

export const STOP_FAILED = "Stratovell couldn't stop sharing. Nothing changed; try again.";

export type StopResult = { ok: true; at: Date } | { ok: false; error: string };

/** Stops one share through the existing revocation. A failure (or no answer) changes nothing. */
export async function confirmStop(id: string, deps: { stop: (id: string) => Promise<boolean>; now: () => Date } = { stop: stopSharing, now: () => new Date() }): Promise<StopResult> {
  const ok = await deps.stop(id).catch(() => false);
  return ok ? { ok: true, at: deps.now() } : { ok: false, error: STOP_FAILED };
}

export function stoppedLine(at: Date, format: (d: Date) => string = (d) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })): string {
  return `Sharing stopped at ${format(at)}. Claude can't read this engagement. Your recommendations and approved versions are unchanged.`;
}

export function StopSharingDialog({ open, busy, error, onCancel, onConfirm }: { open: boolean; busy: boolean; error: string | null; onCancel: () => void; onConfirm: () => void }) {
  const box = React.useRef<HTMLDivElement>(null);
  const keep = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    if (!open) return;
    keep.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        onCancel();
        return;
      }
      if (e.key !== "Tab" || !box.current) return;
      // Focus stays in the dialog.
      const items = Array.from(box.current.querySelectorAll<HTMLElement>("button:not([disabled])"));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink-900/40 p-4 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="stop-sharing-h" aria-describedby="stop-sharing-list" className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl ring-1 ring-ink-100" data-testid="stop-sharing-dialog">
        <h2 id="stop-sharing-h" className="font-serif text-xl text-ink-900">
          Stop sharing with Claude?
        </h2>
        <ul id="stop-sharing-list" className="mt-3 list-disc space-y-1.5 pl-5 text-[14px] text-ink-800">
          {STOP_SHARING_CONSEQUENCES.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        {error && (
          <p role="alert" className="mt-3 text-[13px] text-negative-600">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button ref={keep} variant="secondary" onClick={onCancel} disabled={busy} data-testid="stop-sharing-keep">
            Keep sharing
          </Button>
          <Button variant="danger" onClick={onConfirm} loading={busy} disabled={busy} data-testid="stop-sharing-confirm">
            Stop sharing
          </Button>
        </div>
      </div>
    </div>
  );
}

/** A Stop sharing control: asks first, then stops through the existing revocation and reports the time. */
export function StopSharingButton({
  shareId,
  onStopped,
  label = "Stop sharing",
  size = "sm",
  variant = "secondary",
  testId = "use-in-claude-stop",
}: {
  shareId: string;
  onStopped: (at: Date) => void;
  label?: string;
  size?: "sm" | "md" | "lg";
  variant?: "primary" | "secondary";
  testId?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const close = React.useCallback(() => {
    setOpen(false);
    setError(null);
    trigger.current?.focus();
  }, []);
  async function confirm() {
    setBusy(true);
    setError(null);
    const r = await confirmStop(shareId);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setOpen(false);
    onStopped(r.at);
  }
  return (
    <>
      <Button ref={trigger} size={size} variant={variant} iconLeft={size === "lg" ? <Square className="h-4 w-4" /> : undefined} onClick={() => setOpen(true)} data-testid={testId}>
        {label}
      </Button>
      <StopSharingDialog open={open} busy={busy} error={error} onCancel={close} onConfirm={confirm} />
    </>
  );
}
