"use client";

import * as React from "react";
import { Square } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { endShare } from "./shareStatus";
import { listShares, outboxDeps, stopSharing } from "./useConnector";

// Task 8: every Stop sharing control asks once and says what stopping does. Confirming uses the existing revocation
// (`stopSharing`: the server deletes the share with its tokens and draft, and this browser's waiting copies go), so no
// copy kept here can bring the share back. Stopping writes nothing to the workspace.
//
// Review of #151: the control pins the share (or shares) when its dialog opens, so a list refresh or another tab can't
// change what the advisor confirmed; an unanswered stop is checked against the server's list before the page claims
// either outcome; and stopping one of several connections never says Claude lost access to the engagement.

export const STOP_SHARING_CONSEQUENCES = [
  "Claude loses access to this engagement right away.",
  "The Claude conversation has to sign in to Stratovell again before it can reconnect.",
  "Recommendations you added and versions you approved stay in Stratovell.",
  "An update still waiting to be shared can't restore it.",
] as const;

/** What a dialog stops: one connection (and how many others stay open), or every connection to the engagement. */
export type StopTarget = { kind: "one"; others: number } | { kind: "all"; count: number };

export function stopDialogLines(target: StopTarget): string[] {
  const [, signIn, kept, waiting] = STOP_SHARING_CONSEQUENCES;
  if (target.kind === "all") return [`Claude loses all access to this engagement right away: ${target.count} connection${target.count === 1 ? "" : "s"} stop.`, signIn, kept, waiting];
  if (target.others === 0) return [...STOP_SHARING_CONSEQUENCES];
  const n = target.others;
  return ["Claude loses access through this connection right away.", `${n} other connection${n === 1 ? "" : "s"} to this engagement stay${n === 1 ? "s" : ""} open until you stop ${n === 1 ? "it" : "them"}.`, signIn, kept, waiting];
}

export const STOP_FAILED = "Stratovell couldn't stop sharing. Claude can still read this engagement; try again.";
export const STOP_UNKNOWN = "Stratovell couldn't confirm whether sharing stopped. Check again before you rely on it.";

export type StopResult = { ok: true; at: Date } | { ok: false; unknown: boolean; error: string };

export interface StopDeps {
  stop: (id: string) => Promise<boolean>;
  /** This browser's shares on the server; null when the list couldn't be read. */
  list: () => Promise<{ id: string }[] | null>;
  /** Clears this browser's waiting copies for a share the server confirmed gone. */
  ended: (id: string) => void | Promise<void>;
  now: () => Date;
}

const defaultDeps: StopDeps = {
  stop: stopSharing,
  list: listShares,
  ended: (id) => endShare(outboxDeps(), id),
  now: () => new Date(),
};

/**
 * Stops one share through the existing revocation. Unless the server answers that it stopped it, the share list decides:
 * gone is a confirmed stop (the answer was lost, or an earlier attempt already stopped it), listed means nothing
 * changed, and an unreadable list claims neither.
 */
export async function confirmStop(id: string, deps: StopDeps = defaultDeps): Promise<StopResult> {
  const ok = await deps.stop(id).catch(() => false);
  if (ok) return { ok: true, at: deps.now() };
  const listed = await deps.list().catch(() => null);
  if (listed === null) return { ok: false, unknown: true, error: STOP_UNKNOWN };
  if (listed.some((s) => s.id === id)) return { ok: false, unknown: false, error: STOP_FAILED };
  await Promise.resolve(deps.ended(id)).catch(() => {});
  return { ok: true, at: deps.now() };
}

export type StopAllResult = { ok: true; at: Date; stopped: string[] } | { ok: false; stopped: string[]; unknown: boolean; error: string };

/** Stops every share named, one after another, each with the verified stop. */
export async function confirmStopAll(ids: string[], deps: StopDeps = defaultDeps): Promise<StopAllResult> {
  const stopped: string[] = [];
  let unknown = false;
  for (const id of ids) {
    const r = await confirmStop(id, deps);
    if (r.ok) stopped.push(id);
    else unknown ||= r.unknown;
  }
  if (stopped.length === ids.length) return { ok: true, at: deps.now(), stopped };
  const left = ids.length - stopped.length;
  const of = `${left} of ${ids.length} connection${ids.length === 1 ? "" : "s"}`;
  return {
    ok: false,
    stopped,
    unknown,
    error: unknown ? `${of} couldn't be confirmed as stopped. Check again before you rely on it.` : `${of} didn't stop. Claude can still read this engagement; try again.`,
  };
}

export function stoppedLine(at: Date, format: (d: Date) => string = (d) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), remaining = 0): string {
  if (remaining > 0)
    return `This connection stopped at ${format(at)}. ${remaining} other connection${remaining === 1 ? "" : "s"} can still read this engagement. Your recommendations and approved versions are unchanged.`;
  return `Sharing stopped at ${format(at)}. Claude can't read this engagement. Your recommendations and approved versions are unchanged.`;
}

export function StopSharingDialog({
  open,
  busy,
  error,
  unknown = false,
  target = { kind: "one", others: 0 },
  onCancel,
  onConfirm,
}: {
  open: boolean;
  busy: boolean;
  error: string | null;
  /** The last attempt's outcome couldn't be established: the action checks again instead of claiming a retry. */
  unknown?: boolean;
  target?: StopTarget;
  onCancel: () => void;
  onConfirm: () => void;
}) {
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
          {target.kind === "all" ? "Stop all sharing with Claude?" : target.others > 0 ? "Stop this Claude connection?" : "Stop sharing with Claude?"}
        </h2>
        <ul id="stop-sharing-list" className="mt-3 list-disc space-y-1.5 pl-5 text-[14px] text-ink-800">
          {stopDialogLines(target).map((line) => (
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
            {unknown ? "Check again" : target.kind === "all" ? "Stop all sharing" : target.others > 0 ? "Stop this connection" : "Stop sharing"}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * A Stop sharing control: asks first, then stops through the verified revocation and reports the time. Review of #151:
 * what it stops is pinned when the dialog opens (`shareId`, or every id in `shareIds` for Stop all), so a list refresh
 * or another tab creating a share can't change it while the advisor reads the dialog.
 */
export function StopSharingButton({
  shareId,
  shareIds,
  others = 0,
  onStopped,
  label = "Stop sharing",
  size = "sm",
  variant = "secondary",
  testId = "use-in-claude-stop",
}: {
  /** One connection. */
  shareId?: string;
  /** Every connection to the engagement (Stop all). */
  shareIds?: string[];
  /** Other live connections to the engagement, when stopping one. */
  others?: number;
  /** The time, and the shares the server confirmed stopped. */
  onStopped: (at: Date, stopped: string[]) => void;
  label?: string;
  size?: "sm" | "md" | "lg";
  variant?: "primary" | "secondary" | "danger";
  testId?: string;
}) {
  const [pinned, setPinned] = React.useState<{ ids: string[]; target: StopTarget } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [unknown, setUnknown] = React.useState(false);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const close = React.useCallback(() => {
    setPinned(null);
    setError(null);
    setUnknown(false);
    trigger.current?.focus();
  }, []);
  function open() {
    const ids = shareIds ?? (shareId ? [shareId] : []);
    if (!ids.length) return;
    setPinned({ ids, target: shareIds ? { kind: "all", count: ids.length } : { kind: "one", others } });
  }
  async function confirm() {
    if (!pinned) return;
    setBusy(true);
    setError(null);
    const r = pinned.target.kind === "all" ? await confirmStopAll(pinned.ids) : await confirmStop(pinned.ids[0]).then((x) => (x.ok ? { ...x, stopped: pinned.ids } : { ...x, stopped: [] as string[] }));
    setBusy(false);
    if (!r.ok) {
      // Stop all: the ones that did stop are reported now; the dialog keeps only those left to stop.
      if (r.stopped.length) {
        onStopped(new Date(), r.stopped);
        setPinned({ ids: pinned.ids.filter((id) => !r.stopped.includes(id)), target: { kind: "all", count: pinned.ids.length - r.stopped.length } });
      }
      setUnknown(r.unknown);
      return setError(r.error);
    }
    setPinned(null);
    setUnknown(false);
    onStopped(r.at, r.stopped);
  }
  const ids = shareIds ?? (shareId ? [shareId] : []);
  return (
    <>
      <Button ref={trigger} size={size} variant={variant} iconLeft={size === "lg" ? <Square className="h-4 w-4" /> : undefined} onClick={open} disabled={!ids.length} data-testid={testId}>
        {label}
      </Button>
      <StopSharingDialog open={!!pinned} busy={busy} error={error} unknown={unknown} target={pinned?.target} onCancel={close} onConfirm={confirm} />
    </>
  );
}
