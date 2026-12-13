"use client";

import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import type { ShareView } from "@/server/connector/connector";
import { shareBlocked, shareChecks } from "@/engines/shareChecks";
import { useShareBuild } from "@/components/connector/SharePreview";
import { outboxDeps, ownerKey } from "@/components/connector/useConnector";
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
  type AuthorizedShare,
  type Consent,
  type ShareOutcome,
} from "@/components/connector/shareStatus";

// Task 6: the one way an update is shared from a page: exact-copy consent, the outbox, submit and retry with the
// revision-aware request (#145). Task 5's share control and the question card both use it, so there is one sending
// path and one status. Nothing is sent without the advisor's tick and click.

export interface ShareActionOptions {
  /** The page's own answer to "changed since shared" (currentShare); without it, the copy built now is compared with the share's. */
  changed?: boolean;
  refresh: () => void;
  /** The server said the share ended. */
  onEnded: (id: string) => void;
  /** The latest status request failed: the view shown is the last confirmed one. */
  unchecked?: boolean;
  /** Called with the copy the server saved (the question card remembers what Claude received). */
  onSaved?: (copy: AuthorizedShare) => void;
}

export function useShareAction(v: ShareView, o: ShareActionOptions) {
  const state = useAtlasStore();
  const build = useShareBuild(v.engagement.shareSalt ?? null);
  const checks = React.useMemo(() => shareChecks(state), [state]);
  const [sending, setSending] = React.useState<AuthorizedShare | null>(() => sendingNow(v.id));
  const [pending, setPending] = React.useState<AuthorizedShare | null>(null);
  const [failure, setFailure] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [consent, setConsent] = React.useState<Consent | null>(null);
  const seen = React.useRef(0);
  const opts = React.useRef(o);
  opts.current = o;

  // This tab's own waiting copy is read after mount (never during server rendering), and again when another tab changes
  // the outbox for this share (an answer there may have ended the share).
  React.useEffect(() => {
    const read = () => setPending(sendingNow(v.id) ? null : ownPending(outboxDeps(), v.id));
    read();
    const onStorage = (e: StorageEvent) => {
      if (e.key !== ENDED_PREFIX + v.id && !e.key?.startsWith(`${OUTBOX_PREFIX}${v.id}:`)) return;
      read();
      opts.current.refresh();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [v.id]);

  seen.current = Math.max(seen.current, v.revision ?? 0);
  const changed = o.changed ?? build.engagement.inputRevision !== v.engagement.inputRevision;
  const status = shareStatus({ view: v, known: true, ended: false, unchecked: !!o.unchecked, sending, pending, failure, inputRevision: changed ? build.engagement.inputRevision : v.engagement.inputRevision, seenRevision: seen.current });
  const base = v.revision ?? 1;
  const blocked = shareBlocked(checks);
  const confirmed = consentHolds(consent, v.id, build.body, base);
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
      opts.current.onSaved?.(copy);
    } else if (outcome.kind === "retry") {
      setPending(copy);
      setFailure(outcome.reason);
    } else {
      setPending(null);
      if (outcome.kind === "ended") opts.current.onEnded(v.id);
      else if (outcome.kind === "gone") setMessage("That update was already answered in another tab or window. Check the status, then share again if needed.");
      else setMessage(outcome.message);
    }
    opts.current.refresh();
  }

  return {
    build,
    checks,
    status,
    blocked,
    confirmed,
    reconfirm,
    message,
    sending,
    pending,
    /** The advisor's tick: it covers exactly the copy built now, for the share's current revision. */
    tick(on: boolean) {
      setConsent(on ? consentFor(v.id, build.body, base) : null);
    },
    /** Shares exactly the copy the advisor confirmed; nothing is sent when it changed after they ticked. */
    async share() {
      setMessage(null);
      setFailure(null);
      const copy = authorizeConsented(consent, v.id, build.body, base);
      if (!copy) return;
      setSending(copy);
      settle(copy, await submitShare(copy, deps()));
    },
    /** Sends again exactly the waiting copy, by its key. */
    async retry() {
      if (!pending) return;
      const copy = pending;
      setMessage(null);
      setFailure(null);
      setSending(copy);
      settle(copy, await retryShare(v.id, copy.key, deps()));
    },
  };
}

export type ShareAction = ReturnType<typeof useShareAction>;
