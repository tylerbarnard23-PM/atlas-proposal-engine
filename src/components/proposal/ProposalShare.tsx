"use client";

import * as React from "react";
import { SAMPLE_MODE, useAtlasStore } from "@/store/useStore";
import { openShare, useConnectorStatus, useShares, outboxDeps, type ConnectorStatus } from "@/components/connector/useConnector";
import { unmaskShareResult } from "@/copilot/connectorMask";
import { copilotRequest } from "@/copilot/request";
import { returnedDraftOf, type ReturnedDraft } from "@/copilot/context";
import { OUTBOX_EVENT, hasWaitingCopy } from "@/components/connector/shareStatus";
import { currentShare, engagementShares } from "@/components/connector/shareState";
import type { ShareView } from "@/server/connector/connector";

// Task 7: the share's confirmed state, read once for the whole workstation (stage rail, next step, Proposal screen and
// Home), so every surface reports the same proposal status. It reads what the server lists for this browser and this
// tab's waiting update; nothing new is stored.

export interface ProposalShare {
  connector: ConnectorStatus | null;
  list: { shares: ShareView[] | null; failed: boolean; refresh: () => void };
  /** The share for the engagement and alternative open here (the newest), as the server listed it. */
  current: ShareView | null;
  /** Review of #151: every live share for this engagement (any proposal), newest first: all of Claude's access to it. */
  engagement: ShareView[];
  /** This tab's update to it failed (or a reload left it) and waits to be retried. */
  waitingCopy: boolean;
  /** The record IDs in Claude's returned proposal (held in memory only); null until read or when reading failed. */
  returnedIds: string[] | null;
  /** Codex review of #188: the same response's trades as returned (held in memory only); null with returnedIds. */
  returnedDraft: ReturnedDraft | null;
}

const Ctx = React.createContext<ProposalShare | null>(null);

export function ProposalShareProvider({ children }: { children: React.ReactNode }) {
  const connector = useConnectorStatus();
  const list = useShares(!!connector?.available);
  const clientId = useAtlasStore((s) => s.client.id);
  const alternativeId = useAtlasStore((s) => s.workingDraft.id);
  const current = React.useMemo(() => {
    const c = currentShare(list.shares, { clientId, alternativeId, sampleMode: SAMPLE_MODE, inputRevision: "" });
    return c ? (list.shares ?? []).find((s) => s.id === c.id) ?? null : null;
  }, [list.shares, clientId, alternativeId]);
  const engagement = React.useMemo(() => engagementShares(list.shares, { clientId, alternativeId, sampleMode: SAMPLE_MODE, inputRevision: "" }), [list.shares, clientId, alternativeId]);
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => {
    const again = () => setTick((t) => t + 1);
    window.addEventListener(OUTBOX_EVENT, again);
    window.addEventListener("storage", again);
    return () => {
      window.removeEventListener(OUTBOX_EVENT, again);
      window.removeEventListener("storage", again);
    };
  }, []);
  const id = current?.id ?? null;
  const [waitingCopy, setWaiting] = React.useState(false);
  React.useEffect(() => setWaiting(id ? hasWaitingCopy(outboxDeps(), id) : false), [id, tick]);
  // A returned proposal (not a question) is read once per response, to tell whether its records are in the open
  // alternative: the same IDs the Add button puts there. Nothing of it is stored.
  const responseKey = current?.hasDraft && current.decision?.kind !== "question" ? `${current.id}:${current.decision?.revision ?? 0}:${current.decision?.at ?? ""}` : null;
  const [returned, setReturned] = React.useState<{ key: string; ids: string[]; draft: ReturnedDraft } | null>(null);
  React.useEffect(() => {
    if (!responseKey || !current) return;
    let live = true;
    openShare(current.id).then((lookup) => {
      if (!live || lookup.kind !== "ok" || !lookup.share.result) return;
      const r = lookup.share;
      const mapped = unmaskShareResult(r.result!, r.engagement, copilotRequest(useAtlasStore.getState(), "").snapshot, r.index);
      if (mapped.ok) setReturned({ key: responseKey, ids: mapped.result.drafts.map((d) => d.id), draft: returnedDraftOf(mapped.result.drafts) });
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per response
  }, [responseKey]);
  const mine = returned && returned.key === responseKey ? returned : null;
  const returnedIds = mine?.ids ?? null;
  const returnedDraft = mine?.draft ?? null;
  const value = React.useMemo(() => ({ connector, list, current, engagement, waitingCopy, returnedIds, returnedDraft }), [connector, list, current, engagement, waitingCopy, returnedIds, returnedDraft]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The workstation's share facts; null outside it (the facts then come from the workspace alone). */
export function useProposalShare(): ProposalShare | null {
  return React.useContext(Ctx);
}
