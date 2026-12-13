"use client";

import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import { useFxNow } from "@/hooks/useFxNow";
import { useWorkspaceReadiness } from "@/hooks/useWorkspaceReadiness";
import { snapshotStatus } from "@/engines/approvedSnapshot";
import { nextAction } from "@/engines/nextAction";
import { proposalFactsOf, proposalStatus } from "@/engines/proposalStatus";
import { copilotRequest } from "@/copilot/request";
import { useProposalShare } from "@/components/proposal/ProposalShare";

// Task 3: the one next action, from the shared readiness view and the latest approved version (the same status
// Review shows for it, at the shared FX clock). Task 7: with the proposal's facts (the share's confirmed state, this
// tab's waiting update and the recommendations), and the one proposal status every surface shows.
const RE_REVIEW = new Set(["allocation_current", "allocation_eligible"]);

export function useNextAction() {
  const state = useAtlasStore();
  const { view } = useWorkspaceReadiness();
  const now = useFxNow();
  const share = useProposalShare();
  return React.useMemo(() => {
    const top = state.snapshots.reduce<(typeof state.snapshots)[number] | null>((a, s) => (!a || s.version > a.version ? s : a), null);
    const latest = top
      ? {
          id: top.id,
          version: top.version,
          current: snapshotStatus(top, state, now).kind === "matches",
          // The client's final PDF, not the advisor record (told apart by its file name, snapshotFileName).
          finalIssued: state.pdfHistory.some((j) => j.snapshotId === top.id && j.variant === "final" && j.status === "succeeded" && !/_Advisor_Record_/.test(j.filename ?? "")),
        }
      : null;
    const s = share?.current ?? null;
    const proposal = proposalFactsOf({
      share: s,
      // Only needed against a share: the same fingerprint the share control compares (it hashes the workspace).
      inputRevision: s ? copilotRequest(state, "").context.inputRevision : "",
      waitingCopy: !!share?.waitingCopy,
      recommendations: state.recommendations,
      memberIds: state.workingDraft.memberIds,
      returnedIds: share?.returnedIds ?? null,
      approvedNeedsReview: view.byStage.proposal.some((i) => RE_REVIEW.has(i.code)),
      latest,
    });
    return {
      action: nextAction({ holdings: state.holdings.length, view, latest, proposal }),
      view,
      latest,
      holdings: state.holdings.length,
      proposal,
      status: proposalStatus(proposal),
    };
  }, [state, view, now, share]);
}
