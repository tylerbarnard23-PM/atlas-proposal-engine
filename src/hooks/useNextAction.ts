"use client";

import * as React from "react";
import { useAtlasStore } from "@/store/useStore";
import { useFxNow } from "@/hooks/useFxNow";
import { useWorkspaceReadiness } from "@/hooks/useWorkspaceReadiness";
import { snapshotStatus } from "@/engines/approvedSnapshot";
import { hasPortfolioEvidence, nextAction } from "@/engines/nextAction";
import { latestVersionFacts } from "@/engines/deliverState";
import { proposalFactsOf, proposalStatus } from "@/engines/proposalStatus";
import { copilotRequest } from "@/copilot/request";
import { useProposalShare } from "@/components/proposal/ProposalShare";
import { useFirmReturn } from "@/hooks/useFirmReturn";

// Task 3: the one next action, from the shared readiness view and the latest approved version (the same status
// Review shows for it, at the shared FX clock). Task 7: with the proposal's facts (the share's confirmed state, this
// tab's waiting update and the recommendations), and the one proposal status every surface shows.
const RE_REVIEW = new Set(["allocation_current", "allocation_eligible"]);

export function useNextAction() {
  const state = useAtlasStore();
  const { view } = useWorkspaceReadiness();
  const now = useFxNow();
  const share = useProposalShare();
  const firmReturn = useFirmReturn();
  return React.useMemo(() => {
    // Task 7b: the latest version from the typed PDF history; the advisor record never issues it.
    const latest = latestVersionFacts(state.snapshots, state.pdfHistory, (v) => snapshotStatus(v, state, now).kind === "matches");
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
    const action = nextAction({ holdings: state.holdings.length, accounts: state.accounts.length, view, latest, proposal });
    return {
      // Task 6: the firm-details step opens the Firm page with a way back here.
      action: { ...action, href: firmReturn(action.href) },
      view,
      latest,
      holdings: state.holdings.length,
      // Final usability task 7: any account or holding, however entered (the pill's "Start by adding a statement").
      evidence: hasPortfolioEvidence({ accounts: state.accounts.length, holdings: state.holdings.length }),
      proposal,
      status: proposalStatus(proposal),
    };
  }, [state, view, now, share, firmReturn]);
}
